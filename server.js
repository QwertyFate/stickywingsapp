'use strict';

require('./lib/env').load();

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { createStorage } = require('./lib/storage');
// The same delivery-fee and order-message code the ordering pages use, so the store's copy of an order matches the Messenger message.
const delivery = require('./public/shared/delivery.js');

const PORT = Number(process.env.PORT) || 8080;
const ADMIN_PIN = String(process.env.ADMIN_PIN || '1234');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const CONFIG_DIR = path.join(__dirname, 'config');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_DAYS = 30;
const ON_VERCEL = Boolean(process.env.VERCEL);
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const PHOTO_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
// How much the store page can add to the menu (keeps the state small and the menu sane).
const MENU_LIMITS = { categories: 20, items: 100, sizes: 6, sauces: 6 };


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
  // customMenu: the old list of foods added on the store page; it now lives on the menu, so it is dropped here.
  const { customMenu: _oldCustomMenu, ...src } = raw && typeof raw === 'object' ? raw : {};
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

/* ------------------------------------------------------------------ */
/* Menu: every category and food on the ordering page                    */
/* The menu is kept on its own (Supabase menu_categories + menu_items,   */
/* or data/menu.json), starting from config/menu.json on the first run.  */
/* The store page can then change anything on it: names, descriptions,   */
/* badges, sizes, prices and categories. Flavors still come from         */
/* config/menu.json.                                                     */
/* ------------------------------------------------------------------ */

/** "Salted Egg Rice Bowl" → "salted-egg-rice-bowl" (ids of categories, foods and sizes). */
function slugify(text, fallback) {
  const slug = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || fallback;
}

const roundPrice = (n) => Math.round(n * 100) / 100;
const cleanText = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** The menu in memory: { categories: [{ id, name, items: [{ id, name, description, badge, image, confirmed, variants: [{ id, name, price, flavors }] }] }] }. */
const menu = { data: { categories: [] } };

/** config/menu.json as categories and foods (its _notes dropped; a food there counts as confirmed only when it says "confirmed": true). */
function configCategories() {
  const raw = readConfig('menu.json');
  return (raw.categories || []).map((c, ci) => ({
    id: cleanText(c.id, 40) || `category-${ci + 1}`,
    name: cleanText(c.name, 40) || cleanText(c.id, 40) || `Category ${ci + 1}`,
    items: (c.items || [])
      .map((i, ii) => ({
        id: cleanText(i.id, 60) || `food-${ci + 1}-${ii + 1}`,
        name: cleanText(i.name, 60) || cleanText(i.id, 60),
        description: cleanText(i.description, 200),
        badge: cleanText(i.badge, 20),
        image: cleanText(i.image, 500),
        confirmed: i.confirmed === true,
        variants: (i.variants || [])
          .filter((v) => v && Number.isFinite(Number(v.price)) && Number(v.price) >= 0)
          .map((v, vi) => ({
            id: cleanText(v.id, 40) || `size-${vi + 1}`,
            name: cleanText(v.name, 30) || 'Regular',
            price: roundPrice(Math.min(100000, Number(v.price))),
            flavors: Math.max(0, Math.min(MENU_LIMITS.sauces, Math.round(Number(v.flavors) || 0))),
          })),
      }))
      .filter((i) => i.name && i.variants.length),
  }));
}

/**
 * The old state.customMenu (foods and categories added on the store page before menus were kept on their own):
 *   { categories: [{ id, name, items: [{ id, name, description, badge, variants: [{ id, name, price, flavors }] }] }] }
 * Read once, on the first run after the update, to seed the menu with whatever was added there; never saved again.
 */
function cleanCustomMenu(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const categories = [];
  const seenCats = new Set();
  for (const entry of Array.isArray(src.categories) ? src.categories : []) {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(entry.id) || seenCats.has(entry.id)) continue;
    seenCats.add(entry.id);
    const items = [];
    const seenItems = new Set();
    for (const item of Array.isArray(entry.items) ? entry.items : []) {
      if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(item.id) || seenItems.has(item.id)) continue;
      const variants = [];
      const seenSizes = new Set();
      for (const v of Array.isArray(item.variants) ? item.variants : []) {
        if (!v || typeof v.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v.id) || seenSizes.has(v.id)) continue;
        const price = Number(v.price);
        if (!Number.isFinite(price) || price < 0 || price > 100000) continue;
        seenSizes.add(v.id);
        variants.push({
          id: v.id,
          name: cleanText(v.name, 30) || v.id,
          price: roundPrice(price),
          flavors: Math.max(0, Math.min(MENU_LIMITS.sauces, Math.round(Number(v.flavors) || 0))),
        });
      }
      if (!variants.length) continue;
      seenItems.add(item.id);
      items.push({ id: item.id, name: cleanText(item.name, 60) || item.id, description: cleanText(item.description, 200), badge: cleanText(item.badge, 20), variants });
    }
    categories.push({ id: entry.id, name: cleanText(entry.name, 40), items });
  }
  return { categories };
}

/** Anything odd dropped from a saved menu (data/menu.json or Supabase), so the pages can trust every field. */
function normalizeMenu(raw) {
  const categories = [];
  const catIds = new Set();
  const itemIds = new Set();
  for (const c of raw && Array.isArray(raw.categories) ? raw.categories : []) {
    const id = cleanText(c && c.id, 40);
    if (!id || catIds.has(id)) continue;
    catIds.add(id);
    const items = [];
    for (const i of c && Array.isArray(c.items) ? c.items : []) {
      const itemId = cleanText(i && i.id, 60);
      if (!itemId || itemIds.has(itemId)) continue;
      const variants = [];
      const sizeIds = new Set();
      for (const v of i && Array.isArray(i.variants) ? i.variants : []) {
        const price = Number(v && v.price);
        const sizeId = cleanText(v && v.id, 40) || `size-${variants.length + 1}`;
        if (!Number.isFinite(price) || price < 0 || sizeIds.has(sizeId)) continue;
        sizeIds.add(sizeId);
        variants.push({
          id: sizeId,
          name: cleanText(v.name, 30) || sizeId,
          price: roundPrice(Math.min(price, 100000)),
          flavors: Math.max(0, Math.min(MENU_LIMITS.sauces, Math.round(Number(v.flavors) || 0))),
        });
      }
      if (!variants.length) continue;
      itemIds.add(itemId);
      items.push({
        id: itemId,
        name: cleanText(i.name, 60) || itemId,
        description: cleanText(i.description, 200),
        badge: cleanText(i.badge, 20),
        image: cleanText(i.image, 500),
        confirmed: i.confirmed === true,
        variants,
      });
    }
    categories.push({ id, name: cleanText(c.name, 40) || id, items });
  }
  return { categories };
}

/** The starting menu: config/menu.json, with foods and categories added on the store page the old way merged in. */
function seedMenu(legacy) {
  const categories = configCategories();
  const byId = new Map(categories.map((c) => [c.id, c]));
  for (const entry of (legacy && legacy.categories) || []) {
    if (byId.has(entry.id)) continue;
    const added = { id: entry.id, name: entry.name || entry.id, items: [] };
    categories.push(added);
    byId.set(added.id, added);
  }
  for (const entry of (legacy && legacy.categories) || []) {
    const cat = byId.get(entry.id);
    for (const item of entry.items || []) if (!cat.items.some((i) => i.id === item.id)) cat.items.push({ ...item, confirmed: true });
  }
  return normalizeMenu({ categories });
}

/** A free id like "lemonade" ("lemonade-2" when that is taken). */
function freeId(base, taken) {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const id = `${base.slice(0, 40 - suffix.length)}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

/** Keep the ids of sizes that were already there; give new sizes an id from their name. */
function assignVariantIds(variants, existingIds = []) {
  const keep = new Set(existingIds);
  const taken = new Set(existingIds);
  return variants.map((v) => {
    if (v.id && keep.has(v.id)) return { ...v, id: v.id };
    const id = freeId(slugify(v.name, 'size'), taken);
    taken.add(id);
    return { ...v, id };
  });
}

/** The parts of the store a menu change can touch, so a failed save can put them all back. */
function menuSnapshot() {
  return JSON.parse(JSON.stringify({ menu: menu.data, prices: state.data.prices || {}, photos: state.data.photos || {}, photoRefs: state.data.photoRefs || {}, soldOut: state.data.soldOut || [] }));
}

/** Where the menu is kept, for messages: "Supabase" or the file's path. */
function menuWhere() {
  return storage.menuKind === 'supabase' ? 'Supabase' : storage.menuStore.file || 'disk';
}

/**
 * Read the saved menu; on the very first run (nothing saved yet) start it from config/menu.json plus whatever had
 * been added the old way, and save it so the store page can change it from then on.
 */
async function bootMenu(legacy) {
  const where = menuWhere();
  let stored = null;
  try {
    stored = await storage.menuStore.load();
  } catch (err) {
    console.error(`[menu] Could not read the saved menu from ${where}: ${err.message}`);
  }
  let kept = true; // the menu the pages use is saved where it can be read again next boot
  if (stored) {
    menu.data = normalizeMenu(stored);
  } else {
    menu.data = seedMenu(legacy);
    try {
      await storage.menuStore.save(menu.data);
      const foods = menu.data.categories.reduce((n, c) => n + c.items.length, 0);
      console.log(`[menu] Started the menu from config/menu.json: ${menu.data.categories.length} categories, ${foods} foods (saved in ${where}).`);
    } catch (err) {
      kept = false;
      const hint = storage.menuKind === 'supabase' ? ' Run supabase/schema.sql in Supabase first, or set SUPABASE_ACCESS_TOKEN so the site creates the tables on boot.' : '';
      console.error(`[menu] Could not save the starting menu to ${where}: ${err.message}${hint}`);
    }
  }
  // The old state.customMenu list now lives in the menu: drop it from the state once the menu is safely saved.
  const hadLegacy = Boolean(legacy && legacy.categories.length);
  if (hadLegacy && kept) await storage.save(state.data).catch((err) => console.warn(`[menu] Could not clear the old added-foods list from the state: ${err.message}`));
}

/**
 * What to tell a person when the Supabase project is missing its tables: what is missing and how to fix it.
 * Empty when the tables are there (or the JSON files are used).
 */
function schemaProblemText(schema) {
  if (!schema || schema.ok) return '';
  if (!schema.missing.length) return schema.error || 'Supabase could not be checked for its tables.';
  const tables = schema.missing.join(', ');
  if (schema.reason === 'no-token') {
    return `The Supabase project is missing the ${tables} table(s). Run supabase/schema.sql in the Supabase SQL Editor (New query → paste → Run), or set SUPABASE_ACCESS_TOKEN so the site creates them on boot.`;
  }
  if (schema.reason === 'no-ref') {
    return `The Supabase project is missing the ${tables} table(s), and the project ref could not be read from SUPABASE_URL: run supabase/schema.sql in the Supabase SQL Editor, or set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.`;
  }
  if (schema.reason === 'run-failed') {
    return `The Supabase project is missing the ${tables} table(s), and creating them failed: ${schema.error}. Run supabase/schema.sql in the Supabase SQL Editor.`;
  }
  return `The Supabase project is still missing the ${tables} table(s) after supabase/schema.sql ran: check the Supabase logs for the cause.`;
}

let stateReady = false;
const booted = (async () => {
  // Supabase only: give a fresh project its tables from supabase/schema.sql when SUPABASE_ACCESS_TOKEN is set,
  // and say plainly what is missing when it is not.
  const schema = await storage.ensureSchema().catch((err) => ({ ok: false, missing: [], created: false, reason: 'run-failed', error: err.message }));
  if (schema && schema.created && schema.ok) {
    console.log('[storage] Created the Supabase tables and the menu-photos bucket from supabase/schema.sql.');
  } else if (schema && !schema.ok) {
    console.error(`[storage] ${schemaProblemText(schema)}`);
  }
  const data = await storage.load().catch((err) => {
    if (!schema || schema.ok) throw err;
    // The tables are not there yet: start with an empty state so the pages still load (the menu comes from
    // config/menu.json) and the store page can show what to do. Nothing can be saved until the tables exist.
    console.warn(`[storage] Starting without the saved state: ${err.message}`);
    return {};
  });
  const legacy = cleanCustomMenu(data && data.customMenu);
  state.data = normalizeState(data);
  if (!state.data.sessionSecret) {
    state.data.sessionSecret = crypto.randomBytes(32).toString('hex');
    // No point writing it back while the tables are still missing: nothing else could be saved either.
    if (!schema || schema.ok) {
      await storage.save(state.data).catch((err) => console.warn(`[storage] Could not save a new session secret: ${err.message}`));
    }
  }
  await bootMenu(legacy);
})();

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));


/** The key a price change is saved under: "itemId:variantId". */
const priceKey = (itemId, variantId) => `${itemId}:${variantId}`;

/** A food on the menu, or null. */
function findMenuItem(id) {
  for (const cat of menu.data.categories) {
    for (const item of cat.items) if (item.id === id) return item;
  }
  return null;
}

/** Where a food sits on the menu: { cat, index } or null. */
function findItemAt(id) {
  for (const cat of menu.data.categories) {
    const index = cat.items.findIndex((i) => i.id === id);
    if (index > -1) return { cat, index };
  }
  return null;
}

/** Every id on the menu, so a new food or category never takes an id that is already there. */
function menuIds() {
  const cats = new Set();
  const items = new Set();
  for (const c of menu.data.categories) {
    cats.add(c.id);
    for (const i of c.items) items.add(i.id);
  }
  return { cats, items };
}

/** Prices and photos as the menu has them, before any store-page price change or uploaded photo. */
function menuBase() {
  const prices = {};
  const photos = {};
  for (const cat of menu.data.categories) {
    for (const item of cat.items) {
      if (item.image) photos[item.id] = item.image;
      for (const v of item.variants) if (Number.isFinite(v.price) && v.price >= 0) prices[priceKey(item.id, v.id)] = v.price;
    }
  }
  return { prices, photos };
}

/** The price a customer pays for a size: the store page's price change when there is one, else the menu's price. */
function effectivePrice(item, variant) {
  const changed = (state.data.prices || {})[priceKey(item.id, variant.id)];
  return Number.isFinite(changed) ? changed : variant.price;
}

/** The menu the pages get. With { admin: true } (the store page): empty categories are kept so foods can be added to them. */
function publicMenu(opts = {}) {
  const menuFile = readConfig('menu.json');
  const soldItems = new Set(state.data.soldOut);
  const soldFlavors = new Set(state.data.soldOutFlavors);
  const photos = state.data.photos || {};
  const categories = menu.data.categories.map((c) => ({
    id: c.id,
    name: c.name || c.id,
    items: c.items
      .filter((i) => Array.isArray(i.variants) && i.variants.length)
      .map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description || '',
        image: photos[i.id] || i.image || '',
        badge: i.badge || '',
        soldOut: soldItems.has(i.id),
        confirmed: i.confirmed === true,
        variants: i.variants
          .filter((v) => Number.isFinite(v.price) && v.price >= 0)
          .map((v) => ({ id: v.id, name: v.name, price: effectivePrice(i, v), flavors: Number(v.flavors) || 0 })),
      })),
  }));
  return {
    flavors: (menuFile.flavors || []).map((f) => ({
      id: f.id,
      name: f.name,
      note: typeof f.note === 'string' ? f.note.slice(0, 60) : '',
      short: typeof f.short === 'string' ? f.short.slice(0, 16) : '',
      heat: Math.max(0, Math.min(3, Math.round(Number(f.heat) || 0))),
      color: /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '',
      soldOut: soldFlavors.has(f.id),
    })),
    categories: opts.admin ? categories : categories.filter((c) => c.items.length),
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
      const freshMenu = await storage.menuStore.refresh();
      if (freshMenu) menu.data = normalizeMenu(freshMenu);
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

/* ---------- Orders: the store's copy of what the customer sends on Messenger ---------- */

/**
 * Check an order coming from the ordering page. It carries ids only (food, size, sauces, quantity), so the store
 * works out the names, prices, delivery fee and message itself and never trusts numbers from the phone.
 * Returns { error } or { order }.
 */
function readOrderInput(body, store) {
  const src = body && typeof body === 'object' ? body : {};
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const ref = text(src.ref, 64);
  if (!/^[A-Za-z0-9-]{6,64}$/.test(ref)) return { error: 'Bad request.' };
  const orderType = src.orderType === 'delivery' || src.orderType === 'pickup' ? src.orderType : '';
  if (!orderType || (store.orderTypes && store.orderTypes[orderType] === false)) return { error: 'That order type is not available right now.' };
  const paymentId = text(src.payment, 40);
  if (!(store.payments || []).some((p) => p.id === paymentId)) return { error: 'Please choose how you want to pay.' };
  const notes = text(src.notes, 300);

  const p = src.profile && typeof src.profile === 'object' ? src.profile : {};
  const profile = {
    name: text(p.name, 60),
    phone: text(p.phone, 20),
    street: text(p.street, 120),
    barangay: text(p.barangay, 60),
    city: text(p.city, 60),
    landmark: text(p.landmark, 120),
  };
  if (!profile.name) return { error: 'Please enter your name.' };
  if (!profile.phone) return { error: 'Please enter your mobile number.' };
  const loc = p.location && typeof p.location === 'object' ? p.location : null;
  const lat = loc ? Number(loc.lat) : NaN;
  const lng = loc ? Number(loc.lng) : NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) profile.location = { lat, lng };
  if (orderType === 'delivery' && (!profile.street || !profile.barangay || !profile.city)) return { error: 'Please complete your delivery address.' };

  const flavors = readConfig('menu.json').flavors || [];
  const flavorName = new Map(flavors.map((f) => [f.id, f.name]));
  const rawLines = Array.isArray(src.lines) ? src.lines : [];
  if (!rawLines.length) return { error: 'Your cart is empty.' };
  if (rawLines.length > 40) return { error: 'That is too many items in one order. Please order in two parts.' };
  const lines = [];
  let subtotal = 0;
  for (const entry of rawLines) {
    const l = entry && typeof entry === 'object' ? entry : {};
    const item = findMenuItem(String(l.itemId || ''));
    const variant = item && item.variants.find((v) => v.id === String(l.variantId || ''));
    if (!item || !variant) return { error: 'The menu has changed. Please refresh the page and send your order again.' };
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: 'Please check the quantity of every item in your cart.' };
    const maxFlavors = Math.max(0, Math.min(MENU_LIMITS.sauces, Number(variant.flavors) || 0));
    const picked = [...new Set((Array.isArray(l.flavors) ? l.flavors : []).map((id) => String(id)))]
      .filter((id) => flavorName.has(id))
      .slice(0, maxFlavors);
    const unitPrice = effectivePrice(item, variant);
    const lineTotal = roundPrice(unitPrice * qty);
    subtotal += lineTotal;
    lines.push({
      itemId: item.id,
      variantId: variant.id,
      name: item.name,
      variant: variant.name,
      qty,
      unitPrice,
      flavors: picked,
      note: text(l.note, 140),
      lineTotal,
    });
  }
  subtotal = roundPrice(subtotal);
  if (store.minimumOrder > 0 && subtotal < store.minimumOrder) {
    return { error: `The minimum order is ${store.currencySymbol || '₱'}${store.minimumOrder}.` };
  }
  return finishOrderInput({ ref, orderType, paymentId, notes, profile, lines, subtotal, flavorName, store });
}

/** The second half of readOrderInput: the delivery fee from the store's pin, the total, and the Messenger message. */
function finishOrderInput({ ref, orderType, paymentId, notes, profile, lines, subtotal, flavorName, store }) {
  const quote = delivery.quote(store, profile, orderType);
  if (quote.type === 'delivery') {
    if (quote.km == null) return { error: 'Please share your location or choose your barangay so we can work out the delivery fee.' };
    if (quote.tooFar) return { error: `You are about ${quote.km} km away. We deliver up to ${quote.maxKm} km, so this order can only be picked up.` };
  }
  const deliveryFee = quote.type === 'pickup' ? 0 : quote.fee;
  const total = roundPrice(subtotal + deliveryFee);
  const payment = delivery.paymentText(store, orderType, paymentId);
  const code = delivery.orderRef(ref);
  // The same message the customer sends on Messenger, worked out here from the menu (the admin page can copy it).
  const message = delivery.message({
    store,
    profile,
    lines: lines.map((l) => ({
      qty: l.qty,
      name: l.name,
      variant: l.variant === 'Regular' ? '' : l.variant,
      flavors: l.flavors.map((id) => flavorName.get(id)),
      note: l.note,
      lineTotal: l.lineTotal,
    })),
    orderType,
    payment,
    notes,
    quote,
    subtotal,
    total,
    ref: code,
  });
  return {
    order: {
      id: crypto.randomUUID(),
      code,
      clientRef: ref,
      createdAt: new Date().toISOString(),
      status: 'new',
      orderType,
      payment,
      customer: profile,
      notes,
      lines,
      subtotal,
      deliveryFee,
      total,
      distanceKm: quote.type === 'delivery' ? quote.km : null,
      distanceSource: quote.type === 'delivery' ? quote.source || '' : '',
      message,
    },
  };
}

app.post('/api/orders', rateLimit(30, 10 * 60 * 1000), async (req, res, next) => {
  try {
    const input = readOrderInput(req.body, readConfig('store.json'));
    if (input.error) return res.status(400).json({ error: input.error });
    const { order } = input;
    // The same ref again (a double tap, or the customer sending the same cart twice) keeps the first copy.
    const existing = await storage.ordersStore.findByRef(order.clientRef);
    if (existing) return res.json({ ok: true, duplicate: true, id: existing.id, code: existing.code, status: existing.status, total: existing.total });
    const saved = await storage.ordersStore.add(order);
    console.log(`[orders] Order ${saved.code} saved: ${saved.lines.length} line(s), ${saved.payment}, ${saved.orderType}, total ${saved.total}.`);
    res.status(201).json({ ok: true, id: saved.id, code: saved.code, status: saved.status, total: saved.total });
  } catch (err) {
    next(err);
  }
});

/* ---------- Admin API ---------- */

app.post('/api/admin/login', rateLimit(10, 15 * 60 * 1000), (req, res) => {
  const pin = String((req.body && req.body.pin) || '');
  if (!pin || !safeEqual(pin, ADMIN_PIN)) return res.status(401).json({ error: 'Wrong PIN.' });
  res.json({ token: makeSession() });
});

function adminState() {
  const menuFile = readConfig('menu.json');
  const base = menuBase();
  // Foods whose sizes and prices are still placeholders (marked "confirmed": false on the menu).
  const unconfirmed = [];
  for (const cat of menu.data.categories) {
    for (const item of cat.items) if (!item.confirmed) unconfirmed.push(item.name);
  }
  return {
    storeOpen: Boolean(state.data.storeOpen),
    design: liveDesign(),
    soldOut: state.data.soldOut,
    soldOutFlavors: state.data.soldOutFlavors,
    menu: publicMenu({ admin: true }),
    store: publicStore(),
    // What the store page has changed on top of the menu, and the menu's own values behind it.
    overrides: { prices: state.data.prices || {}, photos: state.data.photos || {} },
    basePrices: base.prices,
    basePhotos: base.photos,
    storage: {
      kind: storage.kind,
      persistent: storage.persistent,
      state: storage.stateKind,
      photos: storage.photoKind,
      menu: storage.menuKind,
      orders: storage.ordersKind,
    },
    warnings: {
      unconfirmedItems: unconfirmed,
      placeholderFlavors: /PLACEHOLDER/i.test(menuFile._flavorsSource || ''),
      defaultPin: ADMIN_PIN === '1234',
      readOnlyStorage: !storage.persistent,
      schemaProblem: schemaProblemText(storage.schema),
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

/* ---------- The menu on the store page ---------- */
/* Every category and food can be changed, removed or added here, config/menu.json ones included:      */
/* the menu lives in menu.data and is saved in Supabase (menu_categories, menu_items) or data/menu.json. */

/** Check the store page's food form: { name, description, badge, variants, confirmed }. Returns { error } or the cleaned fields. */
function readItemInput(body) {
  const src = body && typeof body === 'object' ? body : {};
  const name = typeof src.name === 'string' ? src.name.trim() : '';
  if (!name) return { error: 'Enter a name for the food.' };
  if (name.length > 60) return { error: 'Keep the name under 60 characters.' };
  const description = typeof src.description === 'string' ? src.description.trim() : '';
  if (description.length > 200) return { error: 'Keep the description under 200 characters.' };
  const badge = typeof src.badge === 'string' ? src.badge.trim() : '';
  if (badge.length > 20) return { error: 'Keep the badge under 20 characters.' };
  const raw = Array.isArray(src.variants) ? src.variants : [];
  if (!raw.length) return { error: 'Add at least one size.' };
  if (raw.length > MENU_LIMITS.sizes) return { error: `A food can have up to ${MENU_LIMITS.sizes} sizes.` };
  const variants = [];
  for (const entry of raw) {
    const v = entry && typeof entry === 'object' ? entry : {};
    const sizeName = typeof v.name === 'string' ? v.name.trim() : '';
    if (!sizeName) return { error: 'Give every size a name.' };
    if (sizeName.length > 30) return { error: 'Keep size names under 30 characters.' };
    const price = Number(v.price);
    if (v.price === '' || v.price === null || v.price === undefined || !Number.isFinite(price) || price < 0 || price > 100000) {
      return { error: 'Enter a price from 0 to 100,000 for every size.' };
    }
    const flavors = v.flavors === '' || v.flavors === null || v.flavors === undefined ? 0 : Number(v.flavors);
    if (!Number.isInteger(flavors) || flavors < 0 || flavors > MENU_LIMITS.sauces) return { error: `Sauces must be a whole number from 0 to ${MENU_LIMITS.sauces}.` };
    variants.push({ id: typeof v.id === 'string' ? v.id : '', name: sizeName, price: roundPrice(price), flavors });
  }
  // confirmed: the store checked the sizes and prices ("Prices are final"); left out of the form, it stays as it was.
  const confirmed = typeof src.confirmed === 'boolean' ? src.confirmed : undefined;
  return { name, description, badge, variants, confirmed };
}

/** Save the menu (and the state when the change touched it), or put everything back the way it was and pass the error on. */
async function saveMenuChange(before, { touchState = false } = {}) {
  try {
    await storage.menuStore.save(menu.data);
    if (touchState) await storage.save(state.data);
  } catch (err) {
    menu.data = before.menu;
    Object.assign(state.data, { prices: before.prices, photos: before.photos, photoRefs: before.photoRefs, soldOut: before.soldOut });
    throw err;
  }
}

app.post('/api/admin/menu/categories', requireAdmin, async (req, res, next) => {
  try {
    const name = typeof (req.body || {}).name === 'string' ? req.body.name.trim() : '';
    if (!name) return res.status(400).json({ error: 'Enter a category name.' });
    if (name.length > 40) return res.status(400).json({ error: 'Keep the category name under 40 characters.' });
    if (menu.data.categories.length >= MENU_LIMITS.categories) return res.status(400).json({ error: `The menu can have up to ${MENU_LIMITS.categories} categories.` });
    const before = menuSnapshot();
    menu.data.categories.push({ id: freeId(slugify(name, 'category'), menuIds().cats), name, items: [] });
    await saveMenuChange(before);
    console.log(`[menu] The store page added the category "${name}".`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/menu/categories/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const category = menu.data.categories.find((c) => c.id === id);
    if (!category) return res.status(400).json({ error: 'That category is not on the menu.' });
    const name = typeof (req.body || {}).name === 'string' ? req.body.name.trim() : '';
    if (!name) return res.status(400).json({ error: 'Enter a category name.' });
    if (name.length > 40) return res.status(400).json({ error: 'Keep the category name under 40 characters.' });
    const before = menuSnapshot();
    category.name = name;
    await saveMenuChange(before);
    console.log(`[menu] The store page renamed a category to "${name}".`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});


app.delete('/api/admin/menu/categories/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const at = menu.data.categories.findIndex((c) => c.id === id);
    if (at === -1) return res.status(400).json({ error: 'That category is not on the menu.' });
    const before = menuSnapshot();
    const [entry] = menu.data.categories.splice(at, 1);
    // Its foods go with it, along with their photos, price changes and sold-out marks.
    const photos = { ...(state.data.photos || {}) };
    const photoRefs = { ...(state.data.photoRefs || {}) };
    const prices = { ...(state.data.prices || {}) };
    const ids = new Set(entry.items.map((i) => i.id));
    const removedPhotos = [];
    for (const item of entry.items) {
      if (photos[item.id]) removedPhotos.push({ url: photos[item.id], ref: photoRefs[item.id] });
      delete photos[item.id];
      delete photoRefs[item.id];
      for (const key of Object.keys(prices)) if (key.startsWith(`${item.id}:`)) delete prices[key];
    }
    state.data.photos = photos;
    state.data.photoRefs = photoRefs;
    state.data.prices = prices;
    state.data.soldOut = (state.data.soldOut || []).filter((x) => !ids.has(x));
    await saveMenuChange(before, { touchState: true });
    for (const photo of removedPhotos) {
      await storage.removePhoto(photo.url, photo.ref).catch((err) => console.warn(`[menu] Could not delete a photo of a removed food: ${err.message}`));
    }
    console.log(`[menu] The store page removed the category "${entry.name}"${entry.items.length ? ` and its ${entry.items.length} food(s)` : ''}.`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/menu/items', requireAdmin, async (req, res, next) => {
  try {
    const body = req.body || {};
    const categoryId = typeof body.categoryId === 'string' ? body.categoryId : '';
    const category = menu.data.categories.find((c) => c.id === categoryId);
    if (!category) return res.status(400).json({ error: 'Pick the category the food goes in.' });
    const input = readItemInput(body);
    if (input.error) return res.status(400).json({ error: input.error });
    const count = menu.data.categories.reduce((n, c) => n + c.items.length, 0);
    if (count >= MENU_LIMITS.items) return res.status(400).json({ error: `The menu can have up to ${MENU_LIMITS.items} foods.` });
    const before = menuSnapshot();
    const item = {
      id: freeId(slugify(input.name, 'food'), menuIds().items),
      name: input.name,
      description: input.description,
      badge: input.badge,
      image: '',
      // A food typed in on the store page has the store's own sizes and prices.
      confirmed: input.confirmed !== false,
      variants: assignVariantIds(input.variants),
    };
    category.items.push(item);
    await saveMenuChange(before);
    console.log(`[menu] The store page added "${item.name}" to ${category.name}.`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});


app.put('/api/admin/menu/items/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const at = findItemAt(id);
    if (!at) return res.status(400).json({ error: 'That food is not on the menu.' });
    const body = req.body || {};
    const categoryId = typeof body.categoryId === 'string' && body.categoryId ? body.categoryId : at.cat.id;
    const category = menu.data.categories.find((c) => c.id === categoryId);
    if (!category) return res.status(400).json({ error: 'Pick the category the food goes in.' });
    const input = readItemInput(body);
    if (input.error) return res.status(400).json({ error: input.error });
    const before = menuSnapshot();
    const entry = at.cat;
    const current = entry.items[at.index];
    const updated = {
      ...current,
      name: input.name,
      description: input.description,
      badge: input.badge,
      confirmed: input.confirmed === undefined ? current.confirmed === true : input.confirmed,
      variants: assignVariantIds(input.variants, (current.variants || []).map((v) => v.id)),
    };
    if (categoryId !== at.cat.id) {
      // Moved to another category: take it out of the old one. The old category stays on the menu.
      entry.items.splice(at.index, 1);
      category.items.push(updated);
    } else {
      entry.items[at.index] = updated;
    }
    // The prices typed here become the food's own prices; a price change kept in the state for it is no longer needed.
    const prices = { ...(state.data.prices || {}) };
    let touchedState = false;
    for (const key of Object.keys(prices)) {
      if (key.startsWith(`${id}:`)) {
        delete prices[key];
        touchedState = true;
      }
    }
    state.data.prices = prices;
    await saveMenuChange(before, { touchState: touchedState });
    console.log(`[menu] The store page changed "${updated.name}".`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});


app.delete('/api/admin/menu/items/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const at = findItemAt(id);
    if (!at) return res.status(400).json({ error: 'That food is not on the menu.' });
    const before = menuSnapshot();
    const [item] = at.cat.items.splice(at.index, 1);
    // Its photo, price changes and sold-out mark go with it.
    const photos = { ...(state.data.photos || {}) };
    const photoRefs = { ...(state.data.photoRefs || {}) };
    const prices = { ...(state.data.prices || {}) };
    const removedPhoto = photos[id] ? { url: photos[id], ref: photoRefs[id] } : null;
    delete photos[id];
    delete photoRefs[id];
    for (const key of Object.keys(prices)) if (key.startsWith(`${id}:`)) delete prices[key];
    state.data.photos = photos;
    state.data.photoRefs = photoRefs;
    state.data.prices = prices;
    state.data.soldOut = (state.data.soldOut || []).filter((x) => x !== id);
    await saveMenuChange(before, { touchState: true });
    if (removedPhoto) {
      await storage.removePhoto(removedPhoto.url, removedPhoto.ref).catch((err) => console.warn(`[menu] Could not delete the photo of "${item.name}": ${err.message}`));
    }
    console.log(`[menu] The store page removed "${item.name}".`);
    res.json(adminState());
  } catch (err) {
    next(err);
  }
});

/* ---------- Orders on the store page ---------- */
/* Every order the ordering page sent is kept here: Supabase (orders table) or data/orders.json. */

const ORDER_STATUSES = ['new', 'done', 'cancelled'];

app.get('/api/admin/orders', requireAdmin, async (req, res, next) => {
  try {
    const status = ORDER_STATUSES.includes(String(req.query.status || '')) ? String(req.query.status) : '';
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
    const [orders, counts] = await Promise.all([
      storage.ordersStore.list({ limit, status }),
      storage.ordersStore.counts(),
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ orders, counts, status, limit });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/orders/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const status = String((req.body || {}).status || '');
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Pick new, done or cancelled.' });
    const order = await storage.ordersStore.update(id, { status, updatedAt: new Date().toISOString() });
    if (!order) return res.status(404).json({ error: 'That order is no longer in the list. Refresh to see the latest orders.' });
    console.log(`[orders] Order ${order.code} marked ${status}.`);
    res.json({ ok: true, order, counts: await storage.ordersStore.counts() });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/admin/orders/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const removed = await storage.ordersStore.remove(id);
    if (!removed) return res.status(404).json({ error: 'That order is no longer in the list. Refresh to see the latest orders.' });
    console.log('[orders] The store page deleted an order.');
    res.json({ ok: true, counts: await storage.ordersStore.counts() });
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
  // The Supabase tables are missing: the pages load, but nothing can be saved. Say what to do about it.
  if (storage.schema && !storage.schema.ok && /^Supabase /.test(err.message || '')) {
    return res.status(503).json({ error: schemaProblemText(storage.schema) });
  }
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
      if (warnings.schemaProblem) console.warn(`  ! ${warnings.schemaProblem}`);
      if (warnings.approximatePin) console.warn(`  ! The store's map pin is Orani town centre. Set the shop's exact pin in config/store.json ("location") so delivery fees are right.`);
      if (warnings.unconfirmedItems.length) {
        console.warn(`  ! ${warnings.unconfirmedItems.length} menu item(s) still have placeholder prices: tick "Prices are final" in each food's Edit form on the store page.`);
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

