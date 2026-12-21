'use strict';

/* Where the store's changing data lives.

   Two things are stored, each with its own driver, picked from the environment
   so they can be mixed:

   State - open/closed, sold out, design, prices, photo URLs, session secret:
   - json (default): data/state.json. Works on any server with a disk (laptop,
     VPS). Not on Vercel, where the running site cannot write to its own files.
   - supabase: one row in the app_state table over the REST API with the service
     role key. Designed for Vercel; see supabase/schema.sql.

   Photos:
   - local (default): public/images/uploads/, served at /images/uploads/...
   - supabase: the menu-photos Storage bucket (used when Supabase is set up for
     state and ImageKit is not).
   - imagekit: ImageKit.io, sent with IMAGEKIT_PRIVATE_KEY + IMAGEKIT_URL_ENDPOINT
     and served from its CDN. Works with either state driver.

   Both state drivers keep the same object:
   { storeOpen, soldOut[], soldOutFlavors[], design, prices{}, photos{},
     photoRefs{}, sessionSecret }
   photoRefs holds the photo storage's own id (ImageKit's fileId) per item, so a
   photo the store page uploaded can be deleted later. */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

// Outbound calls give up instead of leaving the store page waiting forever.
const API_TIMEOUT_MS = 10000; // Supabase state reads/writes, ImageKit deletes
const UPLOAD_TIMEOUT_MS = 20000; // ImageKit upload (the photo goes over the server's connection)

/* ------------------------------------------------------------------ */
/* State: JSON file on disk                                            */
/* ------------------------------------------------------------------ */

class JsonStateStore {
  constructor({ dataDir, readOnly = false }) {
    this.kind = 'json';
    this.readOnly = readOnly;
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'state.json');
    this.queue = Promise.resolve();
  }

  get persistent() {
    return !this.readOnly;
  }

  async load() {
    try {
      this.data = JSON.parse(await fsp.readFile(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.data = {};
    }
    return this.data;
  }

  /** One server, one file: nothing to refresh. */
  async refresh() {
    return null;
  }

  save(data = this.data) {
    if (this.readOnly) {
      const err = new Error('Changes cannot be saved here: this site runs on Vercel, where its own files cannot be written. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY so changes are kept.');
      err.code = 'READONLY';
      return Promise.reject(err);
    }
    const snapshot = JSON.stringify(data, null, 2);
    const write = async () => {
      await fsp.mkdir(this.dataDir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, snapshot);
      await fsp.rename(tmp, this.file);
    };
    this.queue = this.queue.catch(() => {}).then(write);
    return this.queue;
  }
}

/* ------------------------------------------------------------------ */
/* State: Supabase (REST, no SDK)                                      */
/* ------------------------------------------------------------------ */

const STATE_ROW = 'main';

class SupabaseStateStore {
  constructor({ url, key }) {
    this.kind = 'supabase';
    this.url = url.replace(/\/+$/, '');
    this.key = key;
    this.data = {};
    this.loadedAt = 0;
  }

  get persistent() {
    return true;
  }

  async request(pathname, opts = {}) {
    const label = `Supabase ${opts.method || 'GET'} ${pathname.split('?')[0]}`;
    let res;
    try {
      res = await fetch(this.url + pathname, {
        ...opts,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, ...(opts.headers || {}) },
      });
    } catch (err) {
      throw new Error(`${label} failed: ${err.message}`);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`${label} failed (${res.status})${detail ? `: ${detail}` : ''}`);
    }
    return res;
  }

  async load() {
    const res = await this.request(`/rest/v1/app_state?id=eq.${STATE_ROW}&select=data`);
    const rows = await res.json();
    this.data = (rows[0] && rows[0].data) || {};
    this.loadedAt = Date.now();
    return this.data;
  }

  /** Another serverless instance may have saved a change: pick it up (at most every few seconds). Returns the new state, or null. */
  async refresh(maxAgeMs = 3000) {
    if (Date.now() - this.loadedAt < maxAgeMs) return null;
    try {
      return await this.load();
    } catch (err) {
      // Keep serving the last known state if Supabase hiccups; writes will report the problem.
      console.error(`[storage] Could not refresh from Supabase: ${err.message}`);
      return null;
    }
  }

  async save(data = this.data) {
    const body = JSON.stringify([{ id: STATE_ROW, data }]);
    await this.request('/rest/v1/app_state?on_conflict=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body,
    });
    this.loadedAt = Date.now();
  }
}

const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/* ------------------------------------------------------------------ */
/* Photos: local disk                                                  */
/* ------------------------------------------------------------------ */

class LocalPhotos {
  constructor({ publicDir, readOnly = false }) {
    this.kind = 'local';
    this.readOnly = readOnly;
    this.uploadDir = path.join(publicDir, 'images', 'uploads');
  }

  async savePhoto({ name, ext, buffer }) {
    if (this.readOnly) {
      const err = new Error('Photos cannot be saved here: this site runs on Vercel, where its own files cannot be written. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or set IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT, so photos are kept.');
      err.code = 'READONLY';
      throw err;
    }
    await fsp.mkdir(this.uploadDir, { recursive: true });
    await fsp.writeFile(path.join(this.uploadDir, `${name}.${ext}`), buffer);
    return { url: `/images/uploads/${name}.${ext}`, ref: null };
  }

  /** Only files this app uploaded are ever deleted; anything else under /images/ stays put. */
  async removePhoto(url) {
    const prefix = '/images/uploads/';
    if (typeof url !== 'string' || !url.startsWith(prefix)) return;
    await fsp.rm(path.join(this.uploadDir, path.basename(url)), { force: true }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Photos: Supabase Storage bucket                                     */
/* ------------------------------------------------------------------ */

class SupabasePhotos {
  constructor({ url, key, bucket }) {
    this.kind = 'supabase';
    this.url = url.replace(/\/+$/, '');
    this.key = key;
    this.bucket = bucket;
  }

  async request(pathname, opts = {}) {
    const label = `Supabase ${opts.method || 'GET'} ${pathname.split('?')[0]}`;
    let res;
    try {
      res = await fetch(this.url + pathname, {
        ...opts,
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, ...(opts.headers || {}) },
      });
    } catch (err) {
      throw new Error(`${label} failed: ${err.message}`);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`${label} failed (${res.status})${detail ? `: ${detail}` : ''}`);
    }
    return res;
  }

  async savePhoto({ name, ext, buffer }) {
    const objectPath = `menu/${name}.${ext}`;
    await this.request(`/storage/v1/object/${this.bucket}/${objectPath}`, {
      method: 'POST',
      headers: { 'Content-Type': MIME[ext] || 'image/jpeg', 'x-upsert': 'true' },
      body: buffer,
    });
    return { url: `${this.url}/storage/v1/object/public/${this.bucket}/${objectPath}`, ref: null };
  }

  /** Deletes only objects in our own bucket; menu.json images and other sites' URLs are left alone. */
  async removePhoto(url) {
    const marker = `/storage/v1/object/public/${this.bucket}/`;
    const at = typeof url === 'string' ? url.indexOf(marker) : -1;
    if (at === -1) return;
    await this.request(`/storage/v1/object/${this.bucket}/${url.slice(at + marker.length)}`, { method: 'DELETE' }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Photos: ImageKit.io (upload API + media API, Basic private key)     */
/* ------------------------------------------------------------------ */

const IMAGEKIT_UPLOAD = 'https://upload.imagekit.io/api/v1/files/upload';
const IMAGEKIT_API = 'https://api.imagekit.io/v1';

class ImageKitPhotos {
  constructor({ privateKey, urlEndpoint, folder }) {
    this.kind = 'imagekit';
    this.privateKey = privateKey;
    this.urlEndpoint = urlEndpoint.replace(/\/+$/, '');
    this.folder = folder;
  }

  auth() {
    return `Basic ${Buffer.from(`${this.privateKey}:`).toString('base64')}`;
  }

  /** Uploads the photo (the store page already shrank it) and returns its CDN URL plus the fileId needed to delete it later. */
  async savePhoto({ name, ext, buffer }) {
    const fileName = `${name}.${ext}`;
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: MIME[ext] || 'image/jpeg' }), fileName);
    form.append('fileName', fileName);
    form.append('folder', this.folder);
    form.append('useUniqueFileName', 'true');
    let res;
    try {
      res = await fetch(IMAGEKIT_UPLOAD, {
        method: 'POST',
        headers: { Authorization: this.auth() },
        body: form,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
    } catch (err) {
      throw new Error(`ImageKit upload failed: ${err.message}`);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`ImageKit upload failed (${res.status})${detail ? `: ${detail}` : ''}`);
    }
    const file = await res.json().catch(() => null);
    if (!file || typeof file.url !== 'string' || !file.url) throw new Error('ImageKit upload did not return a URL.');
    return { url: file.url, ref: typeof file.fileId === 'string' && file.fileId ? file.fileId : null };
  }

  /** Only photos this app uploaded are ever deleted: it needs the fileId saved with the photo. Older photos without one are left in ImageKit. */
  async removePhoto(url, ref) {
    if (typeof ref !== 'string' || !ref) return;
    try {
      const res = await fetch(`${IMAGEKIT_API}/files/${encodeURIComponent(ref)}`, {
        method: 'DELETE',
        headers: { Authorization: this.auth() },
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok && res.status !== 404) {
        const detail = (await res.text().catch(() => '')).slice(0, 200);
        console.warn(`[storage] ImageKit could not delete ${ref} (${res.status})${detail ? `: ${detail}` : ''}`);
      }
    } catch (err) {
      console.warn(`[storage] ImageKit could not delete ${ref}: ${err.message}`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* One object in front of a state store and a photo store              */
/* ------------------------------------------------------------------ */

class Storage {
  constructor({ stateStore, photoStore }) {
    this.stateStore = stateStore;
    this.photoStore = photoStore;
  }

  get stateKind() {
    return this.stateStore.kind;
  }

  get photoKind() {
    return this.photoStore.kind;
  }

  /** "json+local", "supabase+imagekit", or just "supabase" when both halves are Supabase. */
  get kind() {
    return this.stateKind === this.photoKind ? this.stateKind : `${this.stateKind}+${this.photoKind}`;
  }

  /** Can changes be kept? (The state is the part that has to be written; photos follow.) */
  get persistent() {
    return this.stateStore.persistent;
  }

  load() {
    return this.stateStore.load();
  }

  refresh(maxAgeMs) {
    return this.stateStore.refresh(maxAgeMs);
  }

  save(data) {
    return this.stateStore.save(data);
  }

  savePhoto(photo) {
    return this.photoStore.savePhoto(photo);
  }

  removePhoto(url, ref) {
    return this.photoStore.removePhoto(url, ref);
  }
}

/* ------------------------------------------------------------------ */

function createStorage({ dataDir, publicDir, env = process.env, onVercel = false }) {
  const clean = (value) => String(value || '').trim();
  const supabaseUrl = clean(env.SUPABASE_URL);
  const supabaseKey = clean(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY);
  const bucket = clean(env.SUPABASE_BUCKET) || 'menu-photos';
  const imagekitKey = clean(env.IMAGEKIT_PRIVATE_KEY);
  const imagekitEndpoint = clean(env.IMAGEKIT_URL_ENDPOINT);
  const imagekitFolder = clean(env.IMAGEKIT_FOLDER) || '/menu';

  const hasSupabase = Boolean(supabaseUrl && supabaseKey);
  if (!hasSupabase && (supabaseUrl || supabaseKey)) {
    console.warn('[storage] Supabase is half set up: set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Using JSON files for the state instead.');
  }
  const hasImageKit = Boolean(imagekitKey && imagekitEndpoint);
  if (!hasImageKit && (imagekitKey || imagekitEndpoint)) {
    console.warn('[storage] ImageKit is half set up: set both IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT. Photos stay on this server / in Supabase Storage instead.');
  }

  let stateStore;
  if (hasSupabase) {
    stateStore = new SupabaseStateStore({ url: supabaseUrl, key: supabaseKey });
  } else {
    const readOnly = onVercel || Boolean(env.VERCEL);
    if (readOnly) {
      console.warn('[storage] Running on Vercel without Supabase: price and photo changes will not be kept. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    } else {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    stateStore = new JsonStateStore({ dataDir, readOnly });
  }

  let photoStore;
  if (hasImageKit) {
    photoStore = new ImageKitPhotos({ privateKey: imagekitKey, urlEndpoint: imagekitEndpoint, folder: imagekitFolder });
  } else if (hasSupabase) {
    photoStore = new SupabasePhotos({ url: supabaseUrl, key: supabaseKey, bucket });
  } else {
    photoStore = new LocalPhotos({ publicDir, readOnly: !stateStore.persistent });
  }

  const storage = new Storage({ stateStore, photoStore });
  const stateWhere =
    stateStore.kind === 'supabase' ? 'Supabase (app_state row)' : stateStore.persistent ? `the JSON file ${stateStore.file}` : 'nowhere (read-only)';
  const photoWhere =
    photoStore.kind === 'imagekit'
      ? `ImageKit (folder "${imagekitFolder}")`
      : photoStore.kind === 'supabase'
        ? `the Supabase Storage bucket "${bucket}"`
        : 'public/images/uploads/';
  console.log(`[storage] State in ${stateWhere}; photos in ${photoWhere}.`);
  return storage;
}

module.exports = { createStorage, Storage, JsonStateStore, SupabaseStateStore, LocalPhotos, SupabasePhotos, ImageKitPhotos };
