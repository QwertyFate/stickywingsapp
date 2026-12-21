'use strict';

require('./lib/env').load();

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { createStorage } = require('./lib/storage');

const PORT = Number(process.env.PORT) || 8080;
const ADMIN_PIN = String(process.env.ADMIN_PIN || '1234');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const CONFIG_DIR = path.join(__dirname, 'config');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_DAYS = 30;
const ON_VERCEL = Boolean(process.env.VERCEL);
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const PHOTO_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };


/* The customer-app designs. The store picks one on /designs/ (or set "design" in config/store.json). */
const DESIGNS = {
  honey: {
    name: 'Honey Drip',
    file: path.join(PUBLIC_DIR, 'index.html'),
    manifest: { background_color: '#FFF7EA', theme_color: '#2B1309' },
    screenshots: [
      { src: '/icons/screens/honey-menu.png', label: 'Browse the Sticky Wings menu' },
      { src: '/icons/screens/honey-sauces.png', label: 'Pick your size and sauces' },
    ],
  },
  ticket: {
    name: 'Kitchen Ticket',
    file: path.join(PUBLIC_DIR, 'ticket', 'index.html'),
    manifest: { background_color: '#EFE5CF', theme_color: '#26201B' },
    screenshots: [
      { src: '/icons/screens/ticket-menu.png', label: 'Browse the Sticky Wings menu' },
      { src: '/icons/screens/ticket-sauces.png', label: 'Stamp your sauces on the punch card' },
    ],
  },
  lab: {
    name: 'Sauce Lab',
    file: path.join(PUBLIC_DIR, 'lab', 'index.html'),
    manifest: { background_color: '#1A0B05', theme_color: '#1A0B05' },
    screenshots: [
      { src: '/icons/screens/lab-menu.png', label: 'Browse the Sticky Wings menu' },
      { src: '/icons/screens/lab-sauces.png', label: 'Build your box of wings' },
    ],
  },
};

/* ------------------------------------------------------------------ */
/* Config files (re-read automatically when they change on disk)       */
/* ------------------------------------------------------------------ */

const configCache = new Map();

function readConfig(name) {
  const file = path.join(CONFIG_DIR, name);
  const { mtimeMs } = fs.statSync(file);
  const cached = configCache.get(file);
  if (cached && cached.mtimeMs === mtimeMs) return cached.value;
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    configCache.set(file, { mtimeMs, value });
    if (name === 'menu.json') checkMenu(value);
    return value;
  } catch (err) {
    if (cached) {
      if (cached.badMtimeMs !== mtimeMs) {
        console.error(`[config] config/${name} has a mistake, still using the previous version: ${err.message}`);
        cached.badMtimeMs = mtimeMs;
      }
      return cached.value;
    }
    throw new Error(`config/${name} could not be read: ${err.message}`);
  }
}

function checkMenu(menu) {
  const problems = [];
  const ids = new Set();
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) {
      if (ids.has(item.id)) problems.push(`duplicate item id "${item.id}"`);
      ids.add(item.id);
      if (!Array.isArray(item.variants) || !item.variants.length) problems.push(`"${item.id}" has no variants`);
      for (const v of item.variants || []) {
        if (!Number.isFinite(v.price) || v.price < 0) problems.push(`"${item.id}" / "${v.id}" has an invalid price`);
      }
    }
  }
  if (problems.length) console.warn(`[menu] Problems in config/menu.json:\n  - ${problems.join('\n  - ')}`);
}

/* ------------------------------------------------------------------ */
/* Store state: open/closed, sold out, design, price and photo changes  */
/* State: data/state.json, or Supabase with SUPABASE_URL and            */
/* SUPABASE_SERVICE_ROLE_KEY. Photos: public/images/uploads/, Supabase  */
/* Storage, or ImageKit with IMAGEKIT_PRIVATE_KEY and                   */
/* IMAGEKIT_URL_ENDPOINT (see lib/storage.js).                          */
/* ------------------------------------------------------------------ */

const storage = createStorage({ dataDir: DATA_DIR, publicDir: PUBLIC_DIR, onVercel: ON_VERCEL });
const state = { data: {} };

/** Fill in anything missing from an older or hand-edited state file. */
function normalizeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const numbers = (value) =>
    Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0));
  const strings = (value) => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).filter(([, v]) => typeof v === 'string' && v));
  return {
    ...src,
    storeOpen: src.storeOpen !== false,
    soldOut: Array.isArray(src.soldOut) ? src.soldOut.filter((x) => typeof x === 'string') : [],
    soldOutFlavors: Array.isArray(src.soldOutFlavors) ? src.soldOutFlavors.filter((x) => typeof x === 'string') : [],
    design: typeof src.design === 'string' ? src.design : '',
    prices: numbers(src.prices),
    photos: strings(src.photos),
    photoRefs: strings(src.photoRefs),
  };
}

let stateReady = false;
const booted = storage.load().then(async (data) => {
  state.data = normalizeState(data);
  if (!state.data.sessionSecret) {
    state.data.sessionSecret = crypto.randomBytes(32).toString('hex');
    await storage.save(state.data).catch((err) => console.warn(`[storage] Could not save a new session secret: ${err.message}`));
  }
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));


/** The key a price change is saved under: "itemId:variantId". */
const priceKey = (itemId, variantId) => `${itemId}:${variantId}`;

/** A menu item as written in config/menu.json (for validating admin changes). */
function findMenuItem(id) {
  const menu = readConfig('menu.json');
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) if (item.id === id) return item;
  }
  return null;
}

/** Prices and photos as set in config/menu.json, before any store-page changes. */
function menuBase() {
  const menu = readConfig('menu.json');
  const prices = {};
  const photos = {};
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) {
      if (item.image) photos[item.id] = item.image;
      for (const v of item.variants || []) if (Number.isFinite(v.price) && v.price >= 0) prices[priceKey(item.id, v.id)] = v.price;
    }
  }
  return { prices, photos };
}

function publicMenu() {
  const menu = readConfig('menu.json');
  const soldItems = new Set(state.data.soldOut);
  const soldFlavors = new Set(state.data.soldOutFlavors);
  const prices = state.data.prices || {};
  const photos = state.data.photos || {};
  return {
    flavors: (menu.flavors || []).map((f) => ({
      id: f.id,
      name: f.name,
      note: typeof f.note === 'string' ? f.note.slice(0, 60) : '',
      short: typeof f.short === 'string' ? f.short.slice(0, 16) : '',
      heat: Math.max(0, Math.min(3, Math.round(Number(f.heat) || 0))),
      color: /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '',
      soldOut: soldFlavors.has(f.id),
    })),
    categories: (menu.categories || []).map((c) => ({
      id: c.id,
      name: c.name,
      items: (c.items || [])
        .filter((i) => Array.isArray(i.variants) && i.variants.length)
        .map((i) => ({
          id: i.id,
          name: i.name,
          description: i.description || '',
          image: photos[i.id] || i.image || '',
          badge: i.badge || '',
          soldOut: soldItems.has(i.id),
          variants: i.variants
            .filter((v) => Number.isFinite(v.price) && v.price >= 0)
            .map((v) => {
              const changed = prices[priceKey(i.id, v.id)];
              return { id: v.id, name: v.name, price: Number.isFinite(changed) ? changed : v.price, flavors: Number(v.flavors) || 0 };
            }),
        })),
    })),
  };
}

function publicStore() {
  const store = readConfig('store.json');
  const places = store.places || {};
  // Orders are sent to the store on Messenger, so the page needs the store's pin, fee rules and places.
  return { ...store, barangays: Object.keys(places.barangays || {}), open: Boolean(state.data.storeOpen) };
}

/** Which design to serve: ?design=… (for previews), then the store's choice, then config, then Honey Drip. */
function liveDesign() {
  if (DESIGNS[state.data.design]) return state.data.design;
  let configured = '';
  try {
    configured = readConfig('store.json').design;
  } catch {}
  return DESIGNS[configured] ? configured : 'honey';
}

function designFor(req) {
  const asked = typeof req.query.design === 'string' ? req.query.design : '';
  return DESIGNS[asked] ? asked : liveDesign();
}

function rateLimit(max, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, times] of hits) {
      const recent = times.filter((t) => now - t < windowMs);
      if (recent.length) hits.set(key, recent);
      else hits.delete(key);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      return res.status(429).json({ error: 'Too many tries. Please wait a few minutes and try again.' });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    next();
  };
}

/* Admin sessions: signed tokens, so they survive restarts. Changing ADMIN_PIN logs everyone out. */
function signSession(expires) {
  return crypto.createHmac('sha256', state.data.sessionSecret).update(`${expires}:${ADMIN_PIN}`).digest('hex');
}

function makeSession() {
  const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  return `${expires}.${signSession(expires)}`;
}

function requireAdmin(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [expires, sig] = token.split('.');
  if (!expires || !sig || Number(expires) < Date.now() || !safeEqual(sig, signSession(expires))) {
    return res.status(401).json({ error: 'Please log in again.' });
  }
  next();
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? true : process.env.TRUST_PROXY);
else if (ON_VERCEL) app.set('trust proxy', 1); // Vercel puts the visitor's address in X-Forwarded-For, so rate limits see real IPs

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
  });
  next();
});

// The store's state lives outside this process (file or Supabase): wait for it, and pick up changes from other instances.
app.use(async (req, res, next) => {
  try {
    if (!stateReady) {
      await booted;
      stateReady = true;
    } else {
      const fresh = await storage.refresh();
      if (fresh) state.data = normalizeState(fresh);
    }
    next();
  } catch (err) {
    next(err);
  }
});

/* A photo upload arrives as a base64 data URL in JSON, so that one route gets a bigger body. */
const smallJson = express.json({ limit: '50kb' });
const photoJson = express.json({ limit: '8mb' });
app.use((req, res, next) => (req.method === 'POST' && req.path === '/api/admin/photos' ? photoJson : smallJson)(req, res, next));

/* ---------- Customer API ---------- */

app.get('/api/bootstrap', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ store: publicStore(), menu: publicMenu() });
});

app.get('/api/designs', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ live: liveDesign(), designs: Object.entries(DESIGNS).map(([id, d]) => ({ id, name: d.name })) });
});

/* ---------- Admin API ---------- */

app.post('/api/admin/login', rateLimit(10, 15 * 60 * 1000), (req, res) => {
  const pin = String((req.body && req.body.pin) || '');
  if (!pin || !safeEqual(pin, ADMIN_PIN)) return res.status(401).json({ error: 'Wrong PIN.' });
  res.json({ token: makeSession() });
});

function adminState() {
  const menu = readConfig('menu.json');
  const base = menuBase();
  const unconfirmed = [];
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) if (item.confirmed !== true) unconfirmed.push(item.name);
  }
  return {
    storeOpen: Boolean(state.data.storeOpen),
    design: liveDesign(),
    soldOut: state.data.soldOut,
    soldOutFlavors: state.data.soldOutFlavors,
    menu: publicMenu(),
    store: publicStore(),
    // What the store page has changed on top of config/menu.json, and the menu.json values behind it.
    overrides: { prices: state.data.prices || {}, photos: state.data.photos || {} },
    basePrices: base.prices,
    basePhotos: base.photos,
    storage: { kind: storage.kind, persistent: storage.persistent, state: storage.stateKind, photos: storage.photoKind },
    warnings: {
      unconfirmedItems: unconfirmed,
      placeholderFlavors: /PLACEHOLDER/i.test(menu._flavorsSource || ''),
      defaultPin: ADMIN_PIN === '1234',
      readOnlyStorage: !storage.persistent,
      approximatePin: (() => {
        const loc = readConfig('store.json').location || {};
        return !loc.lat || (loc.lat === 14.8007 && loc.lng === 120.5367);
      })(),
    },
  };
}

app.get('/api/admin/state', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(adminState());
});

app.put('/api/admin/state', requireAdmin, async (req, res, next) => {
  try {
    const body = req.body || {};
    const strings = (list) => list.filter((x) => typeof x === 'string').slice(0, 500);
    if (typeof body.storeOpen === 'boolean') state.data.storeOpen = body.storeOpen;
    if (Array.isArray(body.soldOut)) state.data.soldOut = strings(body.soldOut);
    if (Array.isArray(body.soldOutFlavors)) state.data.soldOutFlavors = strings(body.soldOutFlavors);
    if (body.design !== undefined) {
      if (!DESIGNS[body.design]) return res.status(400).json({ error: 'Unknown design.' });
      state.data.design = body.design;
      console.log(`[design] The store switched the ordering page to ${DESIGNS[body.design].name}.`);
    }
    await storage.save(state.data);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

/* Price changes: { prices: { "itemId:variantId": number | null } }. null (or the menu.json price) clears the change. */
app.put('/api/admin/prices', requireAdmin, async (req, res, next) => {
  try {
    const base = menuBase().prices;
    const updates = (req.body && req.body.prices) || {};
    if (typeof updates !== 'object' || Array.isArray(updates)) return res.status(400).json({ error: 'Bad request.' });
    const prices = { ...(state.data.prices || {}) };
    let changed = 0;
    for (const [key, value] of Object.entries(updates)) {
      if (!(key in base)) return res.status(400).json({ error: `That size is not on the menu: ${key}` });
      if (value === null || value === '') {
        delete prices[key];
        changed += 1;
        continue;
      }
      const price = Number(value);
      if (!Number.isFinite(price) || price < 0 || price > 100000) return res.status(400).json({ error: 'Enter a price from 0 to 100,000.' });
      const rounded = Math.round(price * 100) / 100;
      if (rounded === base[key]) delete prices[key];
      else prices[key] = rounded;
      changed += 1;
    }
    if (!changed) return res.json(adminState());
    state.data.prices = prices;
    await storage.save(state.data);
    console.log(`[prices] The store page changed ${changed} price(s).`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

/* A photo for a menu item: { itemId, dataUrl: "data:image/jpeg;base64,…" } (the store page shrinks it first). */
app.post('/api/admin/photos', requireAdmin, async (req, res, next) => {
  try {
    const body = req.body || {};
    const item = findMenuItem(String(body.itemId || ''));
    if (!item) return res.status(400).json({ error: 'That item is not on the menu.' });
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(body.dataUrl || ''));
    if (!match) return res.status(400).json({ error: 'Please choose a JPEG, PNG or WebP photo.' });
    const ext = PHOTO_EXT[match[1]];
    const buffer = Buffer.from(match[2], 'base64');
    if (!buffer.length) return res.status(400).json({ error: 'That photo is empty.' });
    if (buffer.length > MAX_PHOTO_BYTES) return res.status(413).json({ error: 'That photo is too big. Please choose one under 4 MB.' });
    const name = `${item.id.replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'item'}-${Date.now().toString(36)}`;
    const saved = await storage.savePhoto({ name, ext, buffer }).catch((err) => {
      if (!err.code) err.code = 'PHOTO_STORE';
      throw err;
    });
    const previous = (state.data.photos || {})[item.id];
    const previousRef = (state.data.photoRefs || {})[item.id];
    state.data.photos = { ...(state.data.photos || {}), [item.id]: saved.url };
    // photoRefs: the storage's own id for the photo (ImageKit's fileId), needed to delete it later.
    const photoRefs = { ...(state.data.photoRefs || {}) };
    if (saved.ref) photoRefs[item.id] = saved.ref;
    else delete photoRefs[item.id];
    state.data.photoRefs = photoRefs;
    try {
      await storage.save(state.data);
    } catch (err) {
      // The state could not be saved: take the new photo back out of memory and out of the photo storage,
      // so the running site still shows the photo that is actually saved.
      state.data.photos = { ...(state.data.photos || {}) };
      if (previous) state.data.photos[item.id] = previous;
      else delete state.data.photos[item.id];
      state.data.photoRefs = { ...(state.data.photoRefs || {}) };
      if (previousRef) state.data.photoRefs[item.id] = previousRef;
      else delete state.data.photoRefs[item.id];
      await storage.removePhoto(saved.url, saved.ref);
      throw err;
    }
    if (previous && previous !== saved.url) await storage.removePhoto(previous, previousRef);
    console.log(`[photos] The store page changed the photo for ${item.name}.`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

/* Back to the photo in config/menu.json (or the drawn tile art when there is none). */
app.delete('/api/admin/photos/:itemId', requireAdmin, async (req, res, next) => {
  try {
    const item = findMenuItem(String(req.params.itemId || ''));
    if (!item) return res.status(400).json({ error: 'That item is not on the menu.' });
    const photos = { ...(state.data.photos || {}) };
    const previous = photos[item.id];
    const previousRef = (state.data.photoRefs || {})[item.id];
    if (!previous) return res.json(adminState());
    delete photos[item.id];
    const photoRefs = { ...(state.data.photoRefs || {}) };
    delete photoRefs[item.id];
    state.data.photos = photos;
    state.data.photoRefs = photoRefs;
    try {
      await storage.save(state.data);
    } catch (err) {
      // The state could not be saved: put the photo back in memory so the site keeps showing it.
      state.data.photos = { ...photos, [item.id]: previous };
      state.data.photoRefs = previousRef ? { ...photoRefs, [item.id]: previousRef } : photoRefs;
      throw err;
    }
    await storage.removePhoto(previous, previousRef);
    console.log(`[photos] The store page removed the photo for ${item.name}.`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

/* ---------- Static files (customer app + admin page) ---------- */

app.get('/sw.js', (req, res) => {
  res.set({ 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
  res.sendFile(path.join(PUBLIC_DIR, 'sw.js'));
});

// The customer app's page: whichever design is live (or the one asked for with ?design=).
function sendApp(req, res, status = 200) {
  res.set('Cache-Control', 'no-cache');
  res.status(status).sendFile(DESIGNS[designFor(req)].file);
}
app.get(['/', '/index.html'], (req, res) => sendApp(req, res));

// The install manifest follows the live design (its colors and its store screenshots).
app.get('/manifest.webmanifest', (req, res, next) => {
  try {
    const base = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
    const design = DESIGNS[liveDesign()];
    const screenshots = design.screenshots
      .filter((shot) => fs.existsSync(path.join(PUBLIC_DIR, shot.src)))
      .map((shot) => ({ ...shot, sizes: '780x1688', type: 'image/png', form_factor: 'narrow' }));
    res.set('Cache-Control', 'no-cache');
    res.type('application/manifest+json').send(JSON.stringify({ ...base, ...design.manifest, ...(screenshots.length ? { screenshots } : {}) }, null, 2));
  } catch (err) {
    next(err);
  }
});

// Scripts, styles and SVGs go out gzipped: about a quarter of the size on mobile data.
// Each file is compressed once and kept in memory until it changes on disk.
const gzipped = new Map();
app.use((req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !/\.(js|css|svg)$/.test(req.path)) return next();
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '') || req.path.split('/').some((part) => part.startsWith('.'))) return next();
  let file;
  try {
    file = path.join(PUBLIC_DIR, decodeURIComponent(req.path));
  } catch {
    return next();
  }
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return next();
  fs.stat(file, (statErr, st) => {
    if (statErr || !st.isFile()) return next();
    const etag = `W/"gz-${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    const send = (buf) => {
      res.set({ 'Cache-Control': 'no-cache', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', ETag: etag, 'Content-Length': String(buf.length) });
      res.type(path.extname(file));
      if (req.method === 'HEAD') return res.end();
      res.end(buf);
    };
    if (req.headers['if-none-match'] === etag) {
      res.set({ 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ETag: etag });
      return res.status(304).end();
    }
    const hit = gzipped.get(file);
    if (hit && hit.etag === etag) return send(hit.buf);
    fs.readFile(file, (readErr, raw) => {
      if (readErr) return next();
      zlib.gzip(raw, { level: 9 }, (zipErr, buf) => {
        if (zipErr) return next();
        gzipped.set(file, { etag, buf });
        send(buf);
      });
    });
  });
});

app.use(
  express.static(PUBLIC_DIR, {
    extensions: ['html'],
    setHeaders(res, file) {
      if (/\.(html|webmanifest|js|css)$/.test(file)) res.set('Cache-Control', 'no-cache');
    },
  })
);

// Unknown pages get the app (it shows the menu); a missing file (script, image…) gets a plain 404.
app.use((req, res) => (path.extname(req.path) ? res.status(404).type('text').send('Not found') : sendApp(req, res, 404)));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request.' });
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: req.path === '/api/admin/photos' ? 'That photo is too big. Please choose one under 4 MB.' : 'That order is too large.' });
  }
  if (err.code === 'READONLY') return res.status(503).json({ error: err.message });
  // A photo could not be sent to the photo storage (ImageKit, Supabase Storage): tell the store page why.
  if (err.code === 'PHOTO_STORE') return res.status(502).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

/* ------------------------------------------------------------------ */

function start() {
  app.listen(PORT, () => {
    const lan = Object.values(os.networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal);
    console.log(`\nSticky Wings ordering is running`);
    console.log(`  Customers:  http://localhost:${PORT}/`);
    console.log(`  Store page: http://localhost:${PORT}/admin/`);
    console.log(`  Pick a design: http://localhost:${PORT}/designs/  (live now: ${DESIGNS[liveDesign()].name})`);
    if (lan) console.log(`  On your Wi-Fi: http://${lan.address}:${PORT}/`);
    if (ADMIN_PIN === '1234') console.warn(`\n  ! The admin PIN is the default "1234". Set ADMIN_PIN before going live.`);
    try {
      const { warnings } = adminState();
      if (warnings.approximatePin) console.warn(`  ! The store's map pin is Orani town centre. Set the shop's exact pin in config/store.json ("location") so delivery fees are right.`);
      if (warnings.unconfirmedItems.length) {
        console.warn(`  ! ${warnings.unconfirmedItems.length} menu item(s) are not confirmed yet in config/menu.json.`);
      }
      if (warnings.placeholderFlavors) console.warn('  ! The flavor list in config/menu.json is still a placeholder.');
    } catch (err) {
      console.error(`  ! ${err.message}`);
    }
    console.log('');
  });
}

// Vercel runs this file as a function: it wants the Express app, not a listening server.
module.exports = app;
if (require.main === module) booted.then(start).catch((err) => {
  console.error(err);
  process.exit(1);
});

