'use strict';

/* Where the store's changing data lives.

   Four things are stored, each with its own driver, picked from the environment
   so they can be mixed:

   State - open/closed, sold out, design, prices, photo URLs, session secret:
   - json (default): data/state.json. Works on any server with a disk (laptop,
     VPS). Not on Vercel, where the running site cannot write to its own files.
   - supabase: one row in the app_state table over the REST API with the service
     role key. Designed for Vercel; see supabase/schema.sql.

   Menu - every category and food on the menu (seeded once from config/menu.json):
   - json (default): data/menu.json.
   - supabase: the menu_categories and menu_items tables.

   Orders - every order a customer sends from the ordering page:
   - json (default): data/orders.json.
   - supabase: the orders table.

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

/* ------------------------------------------------------------------ */
/* Supabase REST helper (menu and orders)                              */
/* ------------------------------------------------------------------ */

async function supabaseFetch(baseUrl, key, pathname, opts = {}) {
  const label = `Supabase ${opts.method || 'GET'} ${pathname.split('?')[0]}`;
  let res;
  try {
    res = await fetch(baseUrl + pathname, {
      ...opts,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
      headers: { apikey: key, Authorization: `Bearer ${key}`, ...(opts.headers || {}) },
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

const readonlyError = (what) => {
  const err = new Error(`${what}: this site runs on Vercel, where its own files cannot be written. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY so changes are kept.`);
  err.code = 'READONLY';
  return err;
};

/* ------------------------------------------------------------------ */
/* Supabase schema: create the tables on a fresh project               */
/* ------------------------------------------------------------------ */

// The tables the site writes to, in the order supabase/schema.sql creates them.
const SCHEMA_TABLES = ['app_state', 'menu_categories', 'menu_items', 'orders'];
const MANAGEMENT_API = 'https://api.supabase.com';
const SCHEMA_TIMEOUT_MS = 30000; // running supabase/schema.sql in one go

/** The project ref in https://<ref>.supabase.co, or '' for any other address. */
function projectRefFromUrl(url) {
  const m = /^https?:\/\/([a-z0-9]{10,})\.supabase\.(?:co|in)$/i.exec(String(url || '').replace(/\/+$/, ''));
  return m ? m[1] : '';
}

/** Where the tables are defined: supabase/schema.sql (also bundled with the Vercel function, see vercel.json). */
function schemaSqlFile() {
  return path.join(__dirname, '..', 'supabase', 'schema.sql');
}

/** The tables that are not in the project yet. PostgREST answers 404 (code PGRST205) when one does not exist. */
async function missingSchemaTables(url, key) {
  // Asked in parallel so a cold start (Vercel) waits one round trip, not four. The order of the answer stays fixed.
  const answers = await Promise.all(
    SCHEMA_TABLES.map(async (table) => {
      let res;
      try {
        res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, {
          method: 'HEAD',
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        });
      } catch (err) {
        throw new Error(`Supabase could not be asked about the ${table} table: ${err.message}`);
      }
      if (res.ok) return null;
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      if (res.status === 404 || /PGRST205|42P01/.test(detail)) return table;
      throw new Error(`Supabase answered ${res.status} for the ${table} table${detail ? `: ${detail}` : ''}`);
    })
  );
  return answers.filter(Boolean);
}

/**
 * Make sure the Supabase project has the tables and bucket from supabase/schema.sql.
 *
 * The REST API the site talks to (even with the service role key) cannot run CREATE TABLE. Running SQL from code
 * needs a Supabase personal access token (SUPABASE_ACCESS_TOKEN, starts with "sbp_") through the Management API.
 * Without one this only reports what is missing and supabase/schema.sql has to be run by hand.
 *
 * Never throws. Resolves to:
 *   ok       every table is there (after creating them when it could)
 *   missing  the tables still not there
 *   created  true when this call ran supabase/schema.sql
 *   reason   why ok is false: 'no-token', 'no-ref', 'run-failed', 'still-missing' ('' when ok)
 *   error    what the failed call answered ('' otherwise)
 */
async function ensureSupabaseSchema({ url, key, token, projectRef }) {
  const base = String(url || '').replace(/\/+$/, '');
  const status = { ok: false, missing: [], created: false, reason: '', error: '' };
  try {
    status.missing = await missingSchemaTables(base, key);
  } catch (err) {
    status.error = err.message;
    return status;
  }
  if (!status.missing.length) {
    status.ok = true;
    return status;
  }
  const ref = String(projectRef || projectRefFromUrl(base) || '').trim();
  if (!token) {
    status.reason = 'no-token';
    return status;
  }
  if (!ref) {
    status.reason = 'no-ref';
    return status;
  }
  try {
    const sql = await fsp.readFile(schemaSqlFile(), 'utf8');
    const res = await fetch(`${MANAGEMENT_API}/v1/projects/${ref}/database/query`, {
      method: 'POST',
      signal: AbortSignal.timeout(SCHEMA_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: sql }),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      status.reason = 'run-failed';
      status.error = `the Supabase Management API answered ${res.status}${detail ? `: ${detail}` : ''}`;
      return status;
    }
    status.created = true;
  } catch (err) {
    status.reason = 'run-failed';
    status.error = err.message;
    return status;
  }
  // PostgREST reloads its schema cache when tables are created; give it a moment and look again.
  try {
    status.missing = await missingSchemaTables(base, key);
    if (status.missing.length) {
      await new Promise((done) => setTimeout(done, 1500));
      status.missing = await missingSchemaTables(base, key);
    }
  } catch (err) {
    status.error = err.message;
    return status;
  }
  status.ok = !status.missing.length;
  if (!status.ok) status.reason = 'still-missing';
  return status;
}

/* ------------------------------------------------------------------ */
/* Menu: categories and foods                                          */
/* ------------------------------------------------------------------ */

/** Local disk: data/menu.json holds every category and food { categories: [{ id, name, items: [...] }] }. */
class JsonMenuStore {
  constructor({ dataDir, readOnly = false }) {
    this.kind = 'json';
    this.readOnly = readOnly;
    this.file = path.join(dataDir, 'menu.json');
    this.queue = Promise.resolve();
  }

  get persistent() {
    return !this.readOnly;
  }

  /** null when the file does not exist yet (the server then seeds it from config/menu.json). */
  async load() {
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      return raw && Array.isArray(raw.categories) && raw.categories.length ? raw : null;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      return null;
    }
  }

  /** One server, one file: nothing to refresh. */
  async refresh() {
    return null;
  }

  save(menu) {
    if (this.readOnly) return Promise.reject(readonlyError('The menu cannot be saved here'));
    const snapshot = JSON.stringify({ categories: (menu && menu.categories) || [] }, null, 2);
    const write = async () => {
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, snapshot);
      await fsp.rename(tmp, this.file);
    };
    this.queue = this.queue.catch(() => {}).then(write);
    return this.queue;
  }
}

/** Supabase: one row per category in menu_categories and one row per food in menu_items. */
class SupabaseMenuStore {
  constructor({ url, key }) {
    this.kind = 'supabase';
    this.url = url.replace(/\/+$/, '');
    this.key = key;
    this.loadedAt = 0;
    this.queue = Promise.resolve();
  }

  get persistent() {
    return true;
  }

  /** null when the tables have no categories yet (the server then seeds them from config/menu.json). */
  async load() {
    const cats = await (await supabaseFetch(this.url, this.key, '/rest/v1/menu_categories?select=id,name,position&order=position.asc,id.asc')).json();
    const items = await (
      await supabaseFetch(this.url, this.key, '/rest/v1/menu_items?select=id,category_id,name,description,badge,image,confirmed,variants,position&order=position.asc,id.asc')
    ).json();
    this.loadedAt = Date.now();
    if (!Array.isArray(cats) || !cats.length) return null;
    const byId = new Map(cats.map((c) => [c.id, { id: c.id, name: c.name || c.id, items: [] }]));
    for (const row of Array.isArray(items) ? items : []) {
      const cat = byId.get(row.category_id);
      if (!cat) continue;
      cat.items.push({
        id: row.id,
        name: row.name || row.id,
        description: row.description || '',
        badge: row.badge || '',
        image: row.image || '',
        confirmed: row.confirmed === true,
        variants: Array.isArray(row.variants) ? row.variants : [],
      });
    }
    return { categories: [...byId.values()] };
  }

  /** Another serverless instance may have saved a menu change: pick it up (at most every few seconds). */
  async refresh(maxAgeMs = 3000) {
    if (Date.now() - this.loadedAt < maxAgeMs) return null;
    try {
      return await this.load();
    } catch (err) {
      console.error(`[storage] Could not refresh the menu from Supabase: ${err.message}`);
      return null;
    }
  }

  /** Save the whole menu: categories first, then foods, then drop the rows that are no longer on it. */
  save(menu) {
    const write = async () => {
      const categories = (menu && menu.categories) || [];
      const catRows = [];
      const itemRows = [];
      categories.forEach((c, ci) => {
        catRows.push({ id: c.id, name: c.name || c.id, position: ci });
        (c.items || []).forEach((item, ii) =>
          itemRows.push({
            id: item.id,
            category_id: c.id,
            name: item.name || item.id,
            description: item.description || '',
            badge: item.badge || '',
            image: item.image || '',
            confirmed: item.confirmed === true,
            variants: item.variants || [],
            position: ii,
          })
        );
      });
      const json = { 'Content-Type': 'application/json' };
      const upsert = { ...json, Prefer: 'resolution=merge-duplicates,return=minimal' };
      const notIn = (column, ids) => (ids.length ? `${column}=not.in.(${ids.map((x) => encodeURIComponent(x)).join(',')})` : `${column}=not.is.null`);
      await supabaseFetch(this.url, this.key, '/rest/v1/menu_categories?on_conflict=id', { method: 'POST', headers: upsert, body: JSON.stringify(catRows) });
      await supabaseFetch(this.url, this.key, `/rest/v1/menu_items?${notIn('id', itemRows.map((i) => i.id))}`, { method: 'DELETE' });
      if (itemRows.length) {
        await supabaseFetch(this.url, this.key, '/rest/v1/menu_items?on_conflict=id', { method: 'POST', headers: upsert, body: JSON.stringify(itemRows) });
      }
      await supabaseFetch(this.url, this.key, `/rest/v1/menu_categories?${notIn('id', catRows.map((c) => c.id))}`, { method: 'DELETE' });
      this.loadedAt = Date.now();
    };
    this.queue = this.queue.catch(() => {}).then(write);
    return this.queue;
  }
}

/* ------------------------------------------------------------------ */
/* Orders: every order sent from the ordering page                     */
/* ------------------------------------------------------------------ */

const ORDER_COLUMNS = 'id,code,client_ref,created_at,status,order_type,payment,customer,notes,lines,subtotal,delivery_fee,total,distance_km,distance_source,message';
const MAX_LOCAL_ORDERS = 2000;

function orderFromRow(row) {
  return {
    id: row.id,
    code: row.code || '',
    clientRef: row.client_ref || '',
    createdAt: row.created_at,
    status: row.status || 'new',
    orderType: row.order_type || 'delivery',
    payment: row.payment || '',
    customer: row.customer || {},
    notes: row.notes || '',
    lines: Array.isArray(row.lines) ? row.lines : [],
    subtotal: Number(row.subtotal) || 0,
    deliveryFee: Number(row.delivery_fee) || 0,
    total: Number(row.total) || 0,
    distanceKm: row.distance_km == null ? null : Number(row.distance_km),
    distanceSource: row.distance_source || '',
    message: row.message || '',
  };
}

function orderToRow(order) {
  return {
    id: order.id,
    code: order.code || '',
    client_ref: order.clientRef || '',
    created_at: order.createdAt,
    status: order.status || 'new',
    order_type: order.orderType,
    payment: order.payment || '',
    customer: order.customer || {},
    notes: order.notes || '',
    lines: order.lines || [],
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    total: order.total,
    distance_km: order.distanceKm,
    distance_source: order.distanceSource || '',
    message: order.message || '',
  };
}

/** Local disk: data/orders.json holds { orders: [...] }, newest first. */
class JsonOrdersStore {
  constructor({ dataDir, readOnly = false }) {
    this.kind = 'json';
    this.readOnly = readOnly;
    this.file = path.join(dataDir, 'orders.json');
    this.queue = Promise.resolve();
  }

  get persistent() {
    return !this.readOnly;
  }

  async read() {
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      return Array.isArray(raw && raw.orders) ? raw.orders : [];
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      return [];
    }
  }

  /** Run a change against the saved orders and write the result back; one change at a time. */
  change(fn) {
    const run = async () => {
      if (this.readOnly) throw readonlyError('Orders cannot be saved here');
      const orders = await this.read();
      const result = await fn(orders);
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify({ orders }, null, 2));
      await fsp.rename(tmp, this.file);
      return result;
    };
    this.queue = this.queue.catch(() => {}).then(run);
    return this.queue;
  }

  async list({ limit = 100, status = '' } = {}) {
    const orders = await this.read();
    const sorted = [...orders].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return (status ? sorted.filter((o) => o.status === status) : sorted).slice(0, limit);
  }

  async counts() {
    const orders = await this.read();
    const counts = { new: 0, done: 0, cancelled: 0, total: orders.length };
    for (const o of orders) if (counts[o.status] !== undefined) counts[o.status] += 1;
    return counts;
  }

  async findByRef(ref) {
    if (!ref) return null;
    return (await this.read()).find((o) => o.clientRef === ref) || null;
  }

  /** Save an order; the same ref again (a double tap or a retry) gives back the order already saved. */
  async add(order) {
    const existing = await this.findByRef(order.clientRef);
    if (existing) return existing;
    return this.change((orders) => {
      orders.unshift(order);
      if (orders.length > MAX_LOCAL_ORDERS) orders.length = MAX_LOCAL_ORDERS;
      return order;
    });
  }

  async update(id, patch) {
    return this.change((orders) => {
      const order = orders.find((o) => o.id === id);
      if (!order) return null;
      Object.assign(order, patch);
      return order;
    });
  }

  async remove(id) {
    return this.change((orders) => {
      const at = orders.findIndex((o) => o.id === id);
      if (at === -1) return false;
      orders.splice(at, 1);
      return true;
    });
  }
}

/** Supabase: one row per order in the orders table. */
class SupabaseOrdersStore {
  constructor({ url, key }) {
    this.kind = 'supabase';
    this.url = url.replace(/\/+$/, '');
    this.key = key;
  }

  get persistent() {
    return true;
  }

  async list({ limit = 100, status = '' } = {}) {
    const max = Math.max(1, Math.min(500, Number(limit) || 100));
    const query = `select=${ORDER_COLUMNS}&order=created_at.desc&limit=${max}${status ? `&status=eq.${encodeURIComponent(status)}` : ''}`;
    const rows = await (await supabaseFetch(this.url, this.key, `/rest/v1/orders?${query}`)).json();
    return (Array.isArray(rows) ? rows : []).map(orderFromRow);
  }

  /** How many orders are new, done, cancelled and in total (counted by Supabase, not downloaded). */
  async counts() {
    const one = async (status) => {
      const res = await supabaseFetch(this.url, this.key, `/rest/v1/orders?select=id&limit=1${status ? `&status=eq.${status}` : ''}`, {
        method: 'HEAD',
        headers: { Prefer: 'count=exact' },
      });
      const total = Number(String(res.headers.get('content-range') || '').split('/')[1]);
      return Number.isFinite(total) ? total : 0;
    };
    const [pending, done, cancelled, total] = await Promise.all([one('new'), one('done'), one('cancelled'), one('')]);
    return { new: pending, done, cancelled, total };
  }

  async findByRef(ref) {
    if (!ref) return null;
    const rows = await (await supabaseFetch(this.url, this.key, `/rest/v1/orders?select=${ORDER_COLUMNS}&client_ref=eq.${encodeURIComponent(ref)}&limit=1`)).json();
    return rows && rows[0] ? orderFromRow(rows[0]) : null;
  }

  /** Save an order; the same ref again (a double tap or a retry) gives back the order already saved. */
  async add(order) {
    const existing = await this.findByRef(order.clientRef);
    if (existing) return existing;
    try {
      const res = await supabaseFetch(this.url, this.key, '/rest/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(orderToRow(order)),
      });
      const rows = await res.json().catch(() => []);
      return rows && rows[0] ? orderFromRow(rows[0]) : order;
    } catch (err) {
      // Two taps at the same moment: the other request won the unique client_ref and saved it first.
      const won = await this.findByRef(order.clientRef).catch(() => null);
      if (won) return won;
      throw err;
    }
  }

  async update(id, patch) {
    const row = {};
    if (patch.status) row.status = patch.status;
    if (patch.updatedAt) row.updated_at = patch.updatedAt;
    const res = await supabaseFetch(this.url, this.key, `/rest/v1/orders?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    const rows = await res.json().catch(() => []);
    return rows && rows[0] ? orderFromRow(rows[0]) : null;
  }

  async remove(id) {
    const res = await supabaseFetch(this.url, this.key, `/rest/v1/orders?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    });
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) && rows.length > 0;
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
  constructor({ stateStore, photoStore, menuStore, ordersStore, supabaseToken = '', supabaseProjectRef = '' }) {
    this.stateStore = stateStore;
    this.photoStore = photoStore;
    this.menuStore = menuStore;
    this.ordersStore = ordersStore;
    // Optionally a Supabase personal access token, so a fresh project can be given its tables (see ensureSchema).
    this.supabaseToken = supabaseToken;
    this.supabaseProjectRef = supabaseProjectRef;
    /** Result of ensureSchema(): null until it has run (and always with the JSON files). */
    this.schema = null;
  }

  get stateKind() {
    return this.stateStore.kind;
  }

  get photoKind() {
    return this.photoStore.kind;
  }

  get menuKind() {
    return this.menuStore.kind;
  }

  get ordersKind() {
    return this.ordersStore.kind;
  }

  /** "json+local", "supabase+imagekit", or just "supabase" when both halves are Supabase. */
  get kind() {
    return this.stateKind === this.photoKind ? this.stateKind : `${this.stateKind}+${this.photoKind}`;
  }

  /** Can changes be kept? (The state is the part that has to be written; photos follow.) */
  get persistent() {
    return this.stateStore.persistent;
  }

  /**
   * Supabase only: make sure the project has the tables and bucket from supabase/schema.sql, creating them when
   * SUPABASE_ACCESS_TOKEN is set. Resolves to the status (see ensureSupabaseSchema), or null with the JSON files.
   */
  async ensureSchema() {
    if (this.stateStore.kind !== 'supabase') return null;
    this.schema = await ensureSupabaseSchema({
      url: this.stateStore.url,
      key: this.stateStore.key,
      token: this.supabaseToken,
      projectRef: this.supabaseProjectRef,
    });
    return this.schema;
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
  // Optional: a personal access token ("sbp_...") lets a fresh project be given the tables from supabase/schema.sql.
  const supabaseToken = clean(env.SUPABASE_ACCESS_TOKEN);
  const supabaseProjectRef = clean(env.SUPABASE_PROJECT_REF);
  const bucket = clean(env.SUPABASE_BUCKET) || 'menu-photos';
  const imagekitKey = clean(env.IMAGEKIT_PRIVATE_KEY);
  const imagekitEndpoint = clean(env.IMAGEKIT_URL_ENDPOINT);
  const imagekitFolder = clean(env.IMAGEKIT_FOLDER) || '/menu';

  const hasSupabase = Boolean(supabaseUrl && supabaseKey);
  if (!hasSupabase && (supabaseUrl || supabaseKey)) {
    console.warn('[storage] Supabase is half set up: set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Using JSON files for the state instead.');
  }
  if (supabaseToken && !hasSupabase) {
    console.warn('[storage] SUPABASE_ACCESS_TOKEN is set but SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not: it is only used when Supabase is the storage, so it is ignored.');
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

  // The menu and the orders follow the state: Supabase tables when Supabase is set up, JSON files next to state.json otherwise.
  let menuStore;
  let ordersStore;
  if (hasSupabase) {
    menuStore = new SupabaseMenuStore({ url: supabaseUrl, key: supabaseKey });
    ordersStore = new SupabaseOrdersStore({ url: supabaseUrl, key: supabaseKey });
  } else {
    const readOnly = !stateStore.persistent;
    menuStore = new JsonMenuStore({ dataDir, readOnly });
    ordersStore = new JsonOrdersStore({ dataDir, readOnly });
  }

  const storage = new Storage({ stateStore, photoStore, menuStore, ordersStore, supabaseToken, supabaseProjectRef });
  const stateWhere =
    stateStore.kind === 'supabase' ? 'Supabase (app_state row)' : stateStore.persistent ? `the JSON file ${stateStore.file}` : 'nowhere (read-only)';
  const photoWhere =
    photoStore.kind === 'imagekit'
      ? `ImageKit (folder "${imagekitFolder}")`
      : photoStore.kind === 'supabase'
        ? `the Supabase Storage bucket "${bucket}"`
        : 'public/images/uploads/';
  const menuWhere = menuStore.kind === 'supabase' ? 'Supabase (menu_categories, menu_items)' : menuStore.persistent ? `the JSON file ${menuStore.file}` : 'nowhere (read-only)';
  const ordersWhere = ordersStore.kind === 'supabase' ? 'Supabase (orders)' : ordersStore.persistent ? `the JSON file ${ordersStore.file}` : 'nowhere (read-only)';
  console.log(`[storage] State in ${stateWhere}; photos in ${photoWhere}.`);
  console.log(`[storage] Menu in ${menuWhere}; orders in ${ordersWhere}.`);
  return storage;
}

module.exports = {
  createStorage,
  ensureSupabaseSchema,
  projectRefFromUrl,
  Storage,
  JsonStateStore,
  SupabaseStateStore,
  LocalPhotos,
  SupabasePhotos,
  ImageKitPhotos,
  JsonMenuStore,
  SupabaseMenuStore,
  JsonOrdersStore,
  SupabaseOrdersStore,
};
