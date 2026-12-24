'use strict';

/* Sticky Wings PH ordering app, design 2: "Sauce Lab". Dark, bold, build-your-box. No framework, no build step.
   Uses the same saved data (localStorage keys) and routes as the other designs, so customers can switch designs freely.
   Orders are not placed or kept by the server: the tray works out the delivery fee and total (shared/delivery.js),
   then sliding opens the store's Messenger chat with the whole order typed in, for the store to confirm there. */
(() => {
  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  const $ = (sel, root = document) => root.querySelector(sel);

  const LS = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* storage full or blocked: the app still works for this visit */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {}
    },
  };

  /** Per-tab storage: an unfinished box survives a reload, but not closing the tab. */
  const SS = {
    get(key) {
      try {
        return JSON.parse(sessionStorage.getItem(key) || 'null');
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch {}
    },
    remove(key) {
      try {
        sessionStorage.removeItem(key);
      } catch {}
    },
  };

  /** Build DOM safely. Text children are always inserted as text, never as HTML. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key === 'html') el.innerHTML = value; // only ever used with our own static SVG strings
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'value' || key === 'checked' || key === 'disabled') el[key] = value;
        else el.setAttribute(key, value === true ? '' : value);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === '') continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }

  /** Same idea for SVG elements (the sauce wheel is built from menu data, so it never uses innerHTML). */
  const NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
    for (const kid of kids.flat(Infinity)) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
  }

  const ICONS = {
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    tray: '<path d="M4 13l2.2-7.2A2 2 0 0 1 8.1 4.4h7.8a2 2 0 0 1 1.9 1.4L20 13"/><path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5h-4.5a3.5 3.5 0 0 1-7 0z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    arrow: '<path d="M9 5l7 7-7 7"/>',
    next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l-2-6H9M13 11l2-4h3M15 17l3-6"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    chat: '<path d="M12 3C7 3 3 6.7 3 11.2c0 2.5 1.2 4.6 3 6.1V21l3.4-1.9c.8.2 1.7.3 2.6.3 5 0 9-3.7 9-8.2S17 3 12 3z"/><path d="M7.5 13l3-3 2.5 2 3.5-3.5"/>',
    share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M7 10H5v11h14V10h-2"/>',
    addsq: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    phoneapp: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    flame: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 1 1 1.5 2 1.5 3 1-2 1.5-5 1.5-8z"/>',
    fb: '<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v2H7v4h3v7h4v-7h3l1-4h-4V8z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1"/>',
    wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7M5.6 5.6l5 5M13.4 13.4l5 5M18.4 5.6l-5 5M10.6 13.4l-5 5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    again: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7"/><path d="M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3"/><path d="M4 20v-4.7h4.7"/>',
    messenger: '<path d="M12 3C7 3 3 6.7 3 11.3c0 2.6 1.3 4.9 3.3 6.4V21l3-1.7c.9.3 1.8.4 2.7.4 5 0 9-3.7 9-8.4S17 3 12 3z"/><path d="M7 13.6l3.3-3.5 2.2 2.1 4.4-2.6-3.3 3.5-2.2-2.1z" fill="currentColor" stroke-width="1.4"/>',
    more: '<circle cx="12" cy="12" r="9.5"/><circle cx="8" cy="12" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="16" cy="12" r=".6"/>',
    alert: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  };

  function icon(name) {
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return t.content.firstChild;
  }

  /* ---------- Static artwork (our own SVG; never contains menu data) ---------- */

  const MEAT = 'M-100 -70A100 100 0 0 1 100 -70C100 0 40 40 24 78H-24C-40 40 -100 0 -100 -70Z';
  const BONE = '<rect x="-17" y="55" width="34" height="92" rx="10"/><circle cx="-21" cy="150" r="27"/><circle cx="21" cy="150" r="27"/>';

  const DRUMSTICK = `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(33 32) rotate(-45) scale(.165)" fill="currentColor"><path d="${MEAT}"/><g opacity=".85">${BONE}</g></g></svg>`;

  // A drumstick slot in the box: the meat takes the sauce color, the bone stays cream.
  const DRUM_SLOT = `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(33 32) rotate(-45) scale(.165)"><path d="${MEAT}" fill="currentColor"/><path d="M-62 -118A80 60 0 0 1 14 -152" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="20" stroke-linecap="round"/><g fill="#FFF1D6">${BONE}</g></g></svg>`;
  const BITE_SLOT =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="9" y="15" width="46" height="36" rx="17" fill="currentColor"/><path d="M20 24c6-4 15-5 21-3" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></svg>';

  const GLYPHS = {
    wings: DRUMSTICK,
    bites:
      '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><rect x="10" y="30" width="22" height="18" rx="9" transform="rotate(-12 21 39)"/><rect x="32" y="32" width="22" height="18" rx="9" transform="rotate(10 43 41)"/><rect x="20" y="14" width="22" height="18" rx="9" transform="rotate(4 31 23)"/></svg>',
    'rice-bowls':
      '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><path d="M14 30c1-9 9-15 18-15s17 6 18 15z" opacity=".85"/><path d="M8 32h48c0 11-8 20-18 21v3H26v-3C16 52 8 43 8 32z"/></svg>',
  };
  const glyphFor = (categoryId) => GLYPHS[categoryId] || DRUMSTICK;

  /* Glossy menu art (gradients live in one shared <defs>, added at start-up). */
  const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
    <linearGradient id="sw-meat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD35C"/><stop offset=".55" stop-color="#F7931E"/><stop offset="1" stop-color="#DB4116"/></linearGradient>
    <linearGradient id="sw-bowl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0582A"/><stop offset="1" stop-color="#A92A0A"/></linearGradient>
  </defs></svg>`;
  const glossyDrum = (x, y, r, s) =>
    `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><g fill="#2B1309" stroke="#2B1309" stroke-width="22">${BONE}</g><g fill="#FFF1D6">${BONE}</g><path d="${MEAT}" fill="url(#sw-meat)" stroke="#2B1309" stroke-width="14" stroke-linejoin="round"/><path d="M-62 -118A80 60 0 0 1 14 -152" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="20" stroke-linecap="round"/><circle cx="-66" cy="-62" r="10" fill="#fff" opacity=".45"/></g>`;
  const nugget = (x, y, r) =>
    `<g transform="rotate(${r} ${x} ${y})"><rect x="${x - 21}" y="${y - 15}" width="42" height="30" rx="14" fill="url(#sw-meat)" stroke="#2B1309" stroke-width="3"/><path d="M${x - 12} ${y - 7}q9-6 20-4" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3.5" stroke-linecap="round"/><circle cx="${x + 9}" cy="${y + 6}" r="2" fill="#B8300C" opacity=".6"/><circle cx="${x - 6}" cy="${y + 5}" r="1.6" fill="#B8300C" opacity=".6"/></g>`;
  const ART = {
    wings: `<svg viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="90" rx="36" ry="6" fill="#000" opacity=".35"/>${glossyDrum(45, 47, -38, 0.2)}${glossyDrum(76, 49, 32, 0.2)}</svg>`,
    bites: `<svg viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="88" rx="42" ry="6" fill="#000" opacity=".35"/>${nugget(40, 66, -12)}${nugget(80, 68, 10)}${nugget(60, 42, 4)}</svg>`,
    'rice-bowls': `<svg viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="92" rx="38" ry="6" fill="#000" opacity=".35"/>
      <path d="M26 52c0-17 15-29 34-29s34 12 34 29z" fill="#FFF8EC" stroke="#2B1309" stroke-width="3"/>
      <g fill="#7A2E12" stroke="#2B1309" stroke-width="2.5" stroke-linejoin="round"><path d="M32 46c8-11 23-13 31-9-6 7-19 11-31 9z"/><path d="M57 41c9-9 24-9 30-2-8 6-21 7-30 2z"/></g>
      <path d="M44 34q4-3 8 0M66 30q4-3 8 0" stroke="#3DB86B" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M18 52h84c0 18-16 32-36 34v4H54v-4c-20-2-36-16-36-34z" fill="url(#sw-bowl)" stroke="#2B1309" stroke-width="3" stroke-linejoin="round"/>
      <path d="M25 58c4 11 12 19 24 23" stroke="#fff" stroke-opacity=".45" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`,
  };
  const artFor = (categoryId) => ART[categoryId] || ART.wings;

  const heroWing = (x, y, r) =>
    `<g transform="translate(${x} ${y}) rotate(${r}) scale(.3)"><g fill="#FFF1D6">${BONE}</g><path d="${MEAT}" fill="url(#hx-meat)" stroke="#2B1309" stroke-width="14" stroke-linejoin="round"/><ellipse cx="-40" cy="-112" rx="30" ry="14" transform="rotate(-30 -40 -112)" fill="#fff" opacity=".55"/></g>`;

  const HERO_BOX = `<svg viewBox="0 0 240 200" aria-hidden="true">
    <defs>
      <linearGradient id="hx-meat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD35C"/><stop offset=".55" stop-color="#F7931E"/><stop offset="1" stop-color="#DB4116"/></linearGradient>
      <linearGradient id="hx-box" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0582A"/><stop offset="1" stop-color="#A92A0A"/></linearGradient>
    </defs>
    <ellipse cx="120" cy="188" rx="88" ry="9" fill="#000" opacity=".4"/>
    <g class="hx-steam" fill="none" stroke="#FFF3E0" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"><path d="M88 40c-7-9 7-14 0-24"/><path d="M122 30c-7-9 7-14 0-24"/><path d="M156 40c-7-9 7-14 0-24"/></g>
    <g class="hx-wings">${heroWing(78, 92, -26)}${heroWing(164, 92, 26)}${heroWing(121, 80, 0)}</g>
    <path d="M44 104h152l-16 80H60z" fill="url(#hx-box)"/>
    <path d="M38 98h164a7 7 0 0 1 0 14H38a7 7 0 0 1 0-14z" fill="#8E2408"/>
    <path d="M40 106h160v6c-4 0-6 3-6 8a6 6 0 0 1-12 0c0-5-2-8-6-8h-30c-3 0-5 3-5 13a7 7 0 0 1-14 0c0-10-2-13-5-13h-40c-3 0-5 2-5 7a5 5 0 0 1-10 0c0-5-2-7-5-7H52c-3 0-4 2-4 4a4 4 0 0 1-8 0z" fill="#F5A623"/>
    <text x="120" y="152" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="22" letter-spacing="3" fill="#FFF3E0">STICKY</text>
    <text x="120" y="172" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="13" letter-spacing="5" fill="#FFC94D">WINGS</text>
  </svg>`;

  /* Heat gauge: 4 bands from Chill to Fire, needle rotates. */
  const GAUGE = (() => {
    const cx = 100;
    const cy = 98;
    const r = 74;
    const pt = (deg) => {
      const a = (deg * Math.PI) / 180;
      return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy - r * Math.sin(a)).toFixed(2)}`;
    };
    const colors = ['#F3D9A4', '#F5A623', '#F06B23', '#E0261F'];
    const segs = colors
      .map((c, i) => {
        const a0 = 180 - i * 45 - (i ? 1.5 : 0);
        const a1 = 180 - (i + 1) * 45 + (i < 3 ? 1.5 : 0);
        return `<path d="M${pt(a0)} A${r} ${r} 0 0 1 ${pt(a1)}" stroke="${c}"/>`;
      })
      .join('');
    return `<svg viewBox="0 0 200 110" aria-hidden="true"><g fill="none" stroke-width="16">${segs}</g><g class="g-needle"><path d="M${cx} ${cy}L${cx - 6} ${cy - 5}L${cx} ${cy - 64}L${cx + 6} ${cy - 5}Z" fill="#FFF3E0"/></g><circle cx="${cx}" cy="${cy}" r="10" fill="#FFF3E0"/><circle cx="${cx}" cy="${cy}" r="4" fill="#2B1309"/></svg>`;
  })();

  const wingArt = (x, y, r, s, fill) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><g fill="#FFF1D6">${BONE}</g><path d="${MEAT}" fill="${fill}"/></g>`;

  /* Past orders, empty: a chat bubble with a wing in it (orders go to the store on Messenger). */
  const CHAT_ART = `<svg viewBox="0 0 200 140" aria-hidden="true"><circle cx="100" cy="70" r="58" fill="#F5A623" opacity=".12"/>
      <path d="M100 18c-30 0-54 21-54 47 0 15 7.5 28 19 36.5V120l17-9.5c5.6 1.5 11.8 2.3 18 2.3 30 0 54-21 54-47S130 18 100 18z" fill="#F5A623"/>
      <path d="M68 52c4-12 15-20 28-22" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="6" stroke-linecap="round"/>
      ${wingArt(103, 62, -35, 0.15, '#E2471A')}</svg>`;

  /** How wide a text would be in an element's font (scrollWidth misses ellipsis-clipped text). */
  function textWidth(el, text) {
    const c = textWidth.c || (textWidth.c = document.createElement('canvas').getContext('2d'));
    const cs = getComputedStyle(el);
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return c.measureText(text).width + (parseFloat(cs.letterSpacing) || 0) * text.length;
  }

  const uid = () =>
    (self.crypto && crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const vibrate = (ms) => {
    try {
      // Browsers block (and log) a vibration before the first tap, e.g. the wheel opened by a reload.
      if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(ms);
    } catch {}
  };

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  const savedCart = LS.get('sw_cart', []);
  const S = {
    store: null,
    menu: null,
    profile: LS.get('sw_profile', null),
    cart: Array.isArray(savedCart) ? savedCart.filter((l) => l && typeof l.itemId === 'string' && Array.isArray(l.flavors)) : [],
    orders: Array.isArray(LS.get('sw_orders', [])) ? LS.get('sw_orders', []) : [],
    checkout: LS.get('sw_checkout', { orderType: 'delivery', payment: 'cash', notes: '' }),
    page: null,
    pageKey: null,
    pageArg: '',
    menuScroll: 0,
    menuCat: 'all',
    sheet: null,
    wheel: null,
    deferredPrompt: null,
    // The order just sent on Messenger: { id, text, total, copied } (copied: null until the copy is known).
    sent: null,
    sentAt: 0,
    offline: false,
    offlineTimer: null,
    toastAt: 0,
    pendingRender: false,
    editIntent: null,
    buildInit: null,
    holdTotal: null,
    depth: 0,
    hash: null,
    prevHash: null,
    onboard: null,
    builder: null,
    buildBase: null,
    afterRoute: null,
    holdBadge: null,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', (e) => (S.reduced = e.matches));

  const FIELDS = ['name', 'phone', 'street', 'barangay', 'city', 'landmark'];
  const PH_MOBILE = /^(?:\+?63|0)?9\d{9}$/;
  const HEAT = ['No heat', 'Warm', 'Hot', 'Fire'];

  const money = (n) =>
    `${(S.store && S.store.currencySymbol) || '₱'}${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  }
  function fmtWhen(iso) {
    const d = new Date(iso);
    const sameDay = d.toDateString() === new Date().toDateString();
    return `${sameDay ? 'Today' : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}, ${fmtTime(iso)}`;
  }
  /** "today", "yesterday" or "Dec 5": the day only, for a line with no room for the time. */
  function fmtDay(iso) {
    const d = new Date(iso);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    return days === 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  }
  const telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
  const shortAddress = (p) => [p.street, p.barangay, p.city].filter(Boolean).join(', ');
  const firstName = (p) => (p && p.name ? p.name.split(' ')[0] : '');
  const showVariant = (name) => name && name !== 'Regular';
  const pieces = (name) => {
    const m = /(\d+)\s*(?:pcs?|pieces?)\b/i.exec(name || '');
    return m ? Number(m[1]) : 0;
  };

  function formatPhone(raw) {
    const digits = raw.replace(/[^\d]/g, '');
    const local = digits.startsWith('63') ? `0${digits.slice(2)}` : digits.startsWith('9') ? `0${digits}` : digits;
    return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : raw;
  }

  function greeting() {
    const hr = new Date().getHours();
    if (hr < 11) return 'Wings for breakfast? No judgment.';
    if (hr < 14) return 'Lunch is calling.';
    if (hr < 17) return 'Merienda o’clock.';
    if (hr < 21) return 'Dinner, sorted.';
    return 'Late-night cravings hit different.';
  }

  /** Is the network really down? Ask once (a check already in flight is shared). */
  function probeNetwork() {
    if (navigator.onLine === false) {
      setOffline(true);
      return Promise.resolve(false);
    }
    if (S.probe) return S.probe;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    S.probe = fetch('/api/bootstrap', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then((res) => res.ok && res.headers.get('X-Offline') !== '1')
      .catch(() => false)
      .then((ok) => {
        clearTimeout(t);
        S.probe = null;
        setOffline(!ok);
        return ok;
      });
    return S.probe;
  }

  async function api(url, opts = {}) {
    let res;
    // A request that hangs (weak signal) gives up after a while instead of spinning forever.
    const ctrl = opts.timeout && typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeout) : null;
    try {
      res = await fetch(url, {
        method: opts.method || 'GET',
        headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined,
      });
    } catch {
      const timedOut = !!(ctrl && ctrl.signal.aborted);
      // One failed request isn't "offline": check right away, and only say so if that fails too.
      probeNetwork();
      const err = new Error("We can't reach Sticky Wings right now. Check your internet connection and try again.");
      err.offline = true;
      err.timeout = timedOut;
      throw err;
    } finally {
      clearTimeout(timer);
    }
    // The service worker marks a saved copy it served because the network was down.
    setOffline(res.headers.get('X-Offline') === '1');
    let data = {};
    try {
      data = await res.json();
    } catch {}
    if (!res.ok) {
      const err = new Error(data.error || 'Something went wrong. Please try again.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ------------------------------------------------------------------ */
  /* Menu + cart logic (same data as design 1)                           */
  /* ------------------------------------------------------------------ */

  function findItem(id) {
    for (const cat of S.menu.categories) {
      for (const item of cat.items) if (item.id === id) return { ...item, categoryId: cat.id };
    }
    return null;
  }
  const findFlavor = (id) => S.menu.flavors.find((f) => f.id === id);
  const sauceColor = (f) => (f && f.color) || '#E9A23B';

  function heatOf(ids) {
    const fl = ids.map(findFlavor).filter(Boolean);
    if (!fl.length) return null;
    return fl.reduce((sum, f) => sum + (f.heat || 0), 0) / fl.length;
  }

  function priceLabel(item) {
    const prices = item.variants.map((v) => v.price);
    const min = Math.min(...prices);
    return prices.some((p) => p !== min) ? h('span', null, h('small', null, 'from '), money(min)) : money(min);
  }

  function cartLines() {
    return S.cart.map((line) => {
      const item = findItem(line.itemId);
      const variant = item && item.variants.find((v) => v.id === line.variantId);
      const flavors = line.flavors.map(findFlavor);
      let problem = '';
      let sauceProblem = false;
      if (!item || !variant) problem = 'No longer on the menu';
      else if (item.soldOut) problem = 'Sold out right now';
      else if (flavors.some((f) => !f)) (problem = 'A sauce is no longer available'), (sauceProblem = true);
      else if (flavors.some((f) => f.soldOut)) (problem = `${flavors.find((f) => f.soldOut).name} is sold out`), (sauceProblem = true);
      return {
        ...line,
        item,
        variant,
        flavorList: flavors.filter(Boolean),
        problem,
        sauceProblem,
        lineTotal: problem ? 0 : variant.price * line.qty,
      };
    });
  }
  const cartCount = () => S.cart.reduce((sum, l) => sum + (Number(l.qty) || 0), 0);

  function saveCart() {
    LS.set('sw_cart', S.cart);
    // Nothing left to order: a half-typed first-time details draft goes too, and so does the tray's
    // reference (the next tray is a new order, with its own Past-orders entry).
    if (!S.cart.length) {
      SS.remove('sw_onboard');
      if (S.checkout && S.checkout.ref) {
        delete S.checkout.ref;
        saveCheckout();
      }
    }
    updateChrome();
  }
  function saveCheckout() {
    LS.set('sw_checkout', S.checkout);
  }

  const lineKey = (line) => [line.itemId, line.variantId, [...line.flavors].sort().join(','), line.note].join('|');
  function addToCart(line) {
    const key = lineKey(line);
    const existing = S.cart.find((l) => l.key === key);
    if (existing) existing.qty = Math.min(99, existing.qty + line.qty);
    else S.cart.push({ ...line, key });
    saveCart();
  }
  /** Saving an edited tray line: it takes the old line's place (or joins an identical one). */
  // Back in the tray after "Save changes": bring the edited line into view, clear of the slider.
  function revealFlashLine() {
    const el = $('.tline.flash');
    if (!el) return;
    const r = el.getBoundingClientRect();
    const floor = Math.min(innerHeight, ...[...document.querySelectorAll('.dock, .tabbar.show')].map((b) => b.getBoundingClientRect().top));
    const top = (($('.subbar') || {}).offsetHeight || 0) + 12;
    if (r.top >= top && r.bottom <= floor - 12) return;
    const y = window.scrollY + r.top - Math.max(top, (floor - r.height) / 2);
    window.scrollTo({ top: Math.max(0, y), behavior: S.reduced ? 'auto' : 'smooth' });
  }

  function replaceCartLine(oldKey, line) {
    const key = lineKey(line);
    const at = S.cart.findIndex((l) => l.key === oldKey);
    if (at < 0) return addToCart(line);
    const twin = S.cart.find((l, i) => l.key === key && i !== at);
    if (twin) {
      twin.qty = Math.min(99, twin.qty + line.qty);
      S.cart.splice(at, 1);
    } else S.cart[at] = { ...line, key };
    saveCart();
    return key;
  }

  function ensureCheckoutDefaults() {
    const st = S.store;
    if (!S.checkout || typeof S.checkout !== 'object') S.checkout = { orderType: 'delivery', payment: 'cash', notes: '' };
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes && st.orderTypes[t]);
    if (!types.includes(S.checkout.orderType)) S.checkout.orderType = types[0] || 'delivery';
    const pays = (st.payments || []).map((p) => p.id);
    if (!pays.includes(S.checkout.payment)) S.checkout.payment = pays[0];
  }

  /* ------------------------------------------------------------------ */
  /* "Add to Home Screen"                                                */
  /* ------------------------------------------------------------------ */

  const UA = navigator.userAgent;
  const IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\//i.test(UA);
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const IS_ANDROID = /android/i.test(UA);
  const MENU_DOTS = IS_ANDROID ? '⋮' : '⋯';

  function installMode() {
    if (isStandalone()) return null;
    if (S.deferredPrompt) return 'prompt';
    if (IN_APP) return 'inapp';
    if (IS_IOS) return 'ios';
    // Android browsers that never offer the install prompt still have "Add to Home screen" in their menu.
    if (IS_ANDROID) return 'manual';
    return null;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    S.deferredPrompt = e;
    refreshInstallSlot();
  });
  window.addEventListener('appinstalled', () => {
    S.deferredPrompt = null;
    refreshInstallSlot();
    toast('Sticky Wings is on your home screen!');
  });

  async function doInstall() {
    if (S.deferredPrompt) {
      const prompt = S.deferredPrompt;
      S.deferredPrompt = null;
      prompt.prompt();
      try {
        await prompt.userChoice;
      } catch {}
      refreshInstallSlot();
      return;
    }
    location.hash = '#/install';
  }

  /**
   * "Put us on your home screen". Only offered once someone has sent an order from this phone: on the
   * menu when they come back.
   */
  function installCard() {
    const mode = installMode();
    if (!mode || LS.get('sw_install_hide_until', 0) > Date.now()) return null;
    if (!S.orders.length) return null;
    const hide = h(
      'button',
      {
        class: 'icon-btn icon-btn-sm',
        type: 'button',
        'aria-label': 'Hide this for a week',
        onclick: () => {
          LS.set('sw_install_hide_until', Date.now() + 7 * 24 * 60 * 60 * 1000);
          refreshInstallSlot();
        },
      },
      icon('x')
    );
    // Short: the steps themselves are in the sheet behind "How?".
    const text = mode === 'inapp' ? `Open in ${IS_ANDROID ? 'Chrome' : 'Safari'} first.` : 'Order in one tap.';
    return h(
      'div',
      { class: 'install' },
      h('img', { src: '/icons/icon-192.png', alt: '', width: 36, height: 36 }),
      h('div', { class: 'install-text' }, h('strong', null, 'Add to Home\u00a0Screen'), h('span', null, text)),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: doInstall }, mode === 'prompt' ? 'Add' : 'How?'),
      hide
    );
  }

  function refreshInstallSlot() {
    const slot = $('#install-slot');
    if (slot) slot.replaceChildren(installCard() || '');
  }

  const chromeIntent = () => `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;

  /** "Remove my details?": Cancel or Remove. Back, Escape, the X and the backdrop all cancel. */
  function openForgetSheet() {
    const remove = () => {
      S.profile = null;
      LS.remove('sw_profile');
      S.removedAt = Date.now();
      say('Your details were removed from this phone.');
      // Step back off the sheet's own entry first, then swap Me for the menu.
      S.afterRoute = () => replaceRoute('#/');
      back();
    };
    openSheet({
      title: 'Remove your details?',
      content: h('p', null, 'Your name, number and address will be removed from this phone. You can add them again any time.'),
      footer: h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => back() }, 'Cancel'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: remove }, 'Remove')
      ),
      onClose: () => back(),
    });
  }

  function openInstallSheet() {
    const mode = installMode() || (isStandalone() ? 'done' : 'manual');
    const step = (...kids) => h('li', null, h('span', null, ...kids));
    let content;
    if (mode === 'prompt') {
      content = [h('p', null, 'Tap the button below, then confirm. Sticky Wings opens like an app from then on.')];
    } else if (mode === 'ios') {
      content = [
        h(
          'ol',
          { class: 'how' },
          step('Tap ', h('strong', null, '⋯'), ' ', icon('more'), ' at the bottom of Safari, or the ', h('strong', null, 'Share'), ' button ', icon('share'), '.'),
          step('Tap ', h('strong', null, 'Add to Home Screen'), ' ', icon('addsq'), '. (No luck? Tap ', h('strong', null, 'More'), ' first.)'),
          step('Tap ', h('strong', null, 'Add'), '. Sticky Wings now opens like an app.')
        ),
      ];
    } else if (mode === 'inapp') {
      content = [
        h('p', { class: 'muted' }, "You're inside Facebook or Messenger, which can't add apps to your home screen."),
        h(
          'ol',
          { class: 'how' },
          IS_ANDROID
            ? [
                step('Tap ', h('strong', null, 'Open in Chrome'), ' below, or tap ', h('strong', null, '⋮'), ' at the top right and choose ', h('strong', null, 'Open in Chrome'), '.'),
                step('In Chrome, tap ', h('strong', null, '⋮'), ' and then ', h('strong', null, 'Add to Home Screen'), '.'),
              ]
            : [
                step('Tap ', h('strong', null, '⋯'), ' at the top right of this screen.'),
                step('Choose ', h('strong', null, 'Open in browser'), ' (or Open in Safari).'),
                step('In Safari, tap ', h('strong', null, '⋯'), ' or ', icon('share'), ', then ', h('strong', null, 'Add to Home Screen'), '.'),
              ]
        ),
      ];
    } else if (mode === 'done') {
      content = [h('p', null, "You're already using the home screen app. Nice!")];
    } else {
      content = [
        h(
          'ol',
          { class: 'how' },
          step('Tap ', h('strong', null, MENU_DOTS), ' at the top right of your browser.'),
          step('Tap ', h('strong', null, 'Add to Home Screen'), ' (or ', h('strong', null, 'Install app'), ').'),
          step('Tap ', h('strong', null, 'Add'), '. Sticky Wings now opens like an app.')
        ),
      ];
    }

    const copyBtn = (cls) =>
      h(
        'button',
        {
          class: `btn ${cls} btn-block`,
          type: 'button',
          onclick: (e) => {
            const btn = e.currentTarget;
            copyText(`${location.origin}/`).then((ok) => flashLabel(btn, ok ? 'Link copied' : location.host, ok ? 2200 : 6000));
          },
        },
        icon('copy'),
        'Copy link'
      );
    let footer;
    if (mode === 'prompt') {
      footer = h('button', { class: 'btn btn-honey btn-block', type: 'button', onclick: () => { back(); doInstall(); } }, 'Add to Home Screen');
    } else if (mode === 'inapp' && IS_ANDROID) {
      footer = h('div', { class: 'stack-sm' }, h('a', { class: 'btn btn-honey btn-block', href: chromeIntent() }, icon('next'), 'Open in Chrome'), copyBtn('btn-ghost'));
    } else if (mode === 'inapp') {
      footer = copyBtn('btn-honey');
    } else {
      footer = h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => back() }, 'Got it');
    }

    openSheet({ title: 'Add to Home Screen', content: h('div', { class: 'stack' }, content), footer, onClose: () => back() });
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  function parseRoute() {
    const [name, arg, sub, extra] = location.hash.replace(/^#\/?/, '').split('/');
    const dec = (s) => {
      try {
        return decodeURIComponent(s || '');
      } catch {
        return '';
      }
    };
    return { name: name || 'menu', arg: dec(arg), sub: dec(sub), extra: dec(extra) };
  }

  /**
   * Double taps. A tap that closes or replaces what is under the finger ("Add to tray", "Use these",
   * Next, a tab…) is often followed by a second, unintended one a moment later, which would land on
   * whatever has just appeared in that spot. So a pointer tap is ignored when all three are true: it
   * comes within 800ms of the previous tap, within 64px of it, and the screen changed in between
   * (route, builder or details step, the wheel or a sheet opening or closing). Taps that change
   * nothing on screen (a stepper, a sauce tile, a category) can be repeated as fast as you like, and
   * so can taps elsewhere. Keyboard and switch activations (no pointer) are never ignored.
   */
  const TAP_GUARD_MS = 800;
  const TAP_GUARD_PX = 64;
  /** True for a pointer that comes down where a tap has just closed or replaced the screen. */
  const isEchoTap = (x, y) => {
    const last = S.lastTap;
    return !!last && Date.now() - last.t < TAP_GUARD_MS && Math.hypot(x - last.x, y - last.y) <= TAP_GUARD_PX && screenSig() !== last.sig;
  };
  const screenSig = () => `${S.navSeq || 0}|${location.hash}|${S.pageKey}|${S.wheel ? 1 : 0}|${S.sheet ? 1 : 0}|${S.onboard ? S.onboard.step : ''}`;
  function guardTaps() {
    document.addEventListener(
      'click',
      (e) => {
        if (!e.detail) return;
        const now = Date.now();
        const last = S.lastTap;
        const inTabs = !!(e.target.closest && e.target.closest('.tabbar'));
        if (
          last &&
          now - last.t < TAP_GUARD_MS &&
          Math.hypot(e.clientX - last.x, e.clientY - last.y) <= TAP_GUARD_PX &&
          screenSig() !== last.sig &&
          // going from tab to tab is deliberate: the tab bar was there all along
          !(inTabs && last.inTabs)
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          // Not a dead tap: the control shows it is settling, and takes taps again a moment later.
          const ctl = e.target.closest && e.target.closest('button, a, [role="radio"]');
          if (ctl) {
            ctl.classList.add('tap-held');
            setTimeout(() => ctl.classList.remove('tap-held'), Math.max(150, TAP_GUARD_MS - (now - last.t)));
          }
          return;
        }
        // Noted before this tap's own handlers run: what the screen was when the finger came down.
        S.lastTap = { x: e.clientX, y: e.clientY, t: now, sig: screenSig(), inTabs };
      },
      true
    );
  }
  /** History steps are asynchronous: counting them here marks the screen as changing straight away. */
  function histBack() {
    S.navSeq = (S.navSeq || 0) + 1;
    history.back();
  }
  function histGo(n) {
    S.navSeq = (S.navSeq || 0) + 1;
    history.go(n);
  }

  function back(fallback = '#/') {
    if (S.depth > 0) histBack();
    else replaceRoute(fallback);
  }

  /** Point the current history entry at another screen, keeping its place in the stack. */
  function setEntry(hash) {
    history.replaceState({ depth: S.depth, prev: S.prevHash }, '', hash);
  }

  /** Swap the current screen without adding a history entry (so Back skips it). */
  function replaceRoute(hash) {
    setEntry(hash);
    route();
  }

  /** "#/", "#", "" are all the menu; "#/item/x" is the same screen as "#/build/x". */
  const normHash = (hash) =>
    String(hash || '')
      .replace(/^#\/?/, '')
      .replace(/\/$/, '')
      .replace(/^item\//, 'build/');

  const VIEWS = { menu: viewMenu, build: viewBuild, cart: viewCart, sent: viewSent, orders: viewOrders, profile: viewProfile, onboard: viewOnboard };
  const TAB_PAGES = ['menu', 'cart', 'sent', 'orders', 'profile'];
  const BASE_TITLE = 'Sticky Wings PH';

  function mount(el) {
    $('#app').replaceChildren(el);
  }

  function titleFor(page, r) {
    if (page === 'build') {
      const it = findItem(r.arg);
      return `${it ? it.name : 'Build your box'} · ${BASE_TITLE}`;
    }
    const named = { cart: 'Tray', sent: 'Finish in Messenger', orders: 'Past orders', profile: 'Me', onboard: 'Your details' }[page];
    return named ? `${named} · ${BASE_TITLE}` : `${BASE_TITLE} · Order online`;
  }

  /** Put focus on the new screen's heading, so screen readers say where you are. */
  function focusHeading() {
    const hd = $('#app .b-step h2') || $('#app h1');
    if (!hd) return;
    if (!hd.hasAttribute('tabindex')) hd.setAttribute('tabindex', '-1');
    hd.focus({ preventScroll: true });
  }

  /* ---------- "Your details" steps: one history entry each (#/cart, #/cart/2, #/cart/3) ---------- */

  const OB_STEPS = 3;
  const obHash = (mode, step) => `#/${mode === 'cart' ? 'cart' : 'details'}${step ? `/${step + 1}` : ''}`;
  const obAsked = (r) => Math.max(1, Math.min(OB_STEPS, parseInt(r.arg, 10) || 1)) - 1;
  /** The step a link asks for, but never past the first one that isn't filled in yet. */
  function obStepFor(r, data) {
    return Math.min(obAsked(r), obGap(data));
  }
  /** The first step that isn't filled in yet. */
  function obGap(data) {
    const ok = (k) => !validate({ [k]: cleanText(data[k]) }, [k])[k];
    return !ok('name') ? 0 : !ok('phone') ? 1 : 2;
  }
  /** What's typed so far survives a reload of the same screen (this tab only). */
  // The first-time details draft (this tab only). It lasts until the details are saved, the tray is
  // emptied or two hours pass, so "Add more" and back doesn't wipe what was typed.
  const OB_DRAFT_MS = 2 * 60 * 60 * 1000;
  function saveObDraft() {
    if (S.onboard && S.page === 'onboard' && !S.profile) SS.set('sw_onboard', { key: S.pageKey, step: S.onboard.step, base: S.onboard.base, data: S.onboard.data, at: Date.now() });
  }
  function loadObDraft() {
    const d = SS.get('sw_onboard');
    if (!d) return null;
    if (S.profile || !d.data || typeof d.data !== 'object' || !(Date.now() - (Number(d.at) || 0) < OB_DRAFT_MS)) {
      SS.remove('sw_onboard');
      return null;
    }
    return d;
  }

  function route(force) {
    if (!S.menu) return;
    const r = parseRoute();
    const initial = S.page == null;
    let name = r.name === 'item' ? 'build' : r.name;
    // The sauce wheel has its own history entry (#/build/<id>/sauce/wheel), so Back closes just the wheel.
    const wantWheel = name === 'build' && r.sub === 'sauce' && r.extra === 'wheel';
    if (S.wheel && !wantWheel) closeWheel();

    if (name === 'details' && S.profile) {
      setEntry('#/profile');
      name = 'profile';
    }
    // Orders used to be tracked in the app (#/order/<id>). They are confirmed in Messenger now: an old
    // link (a bookmark, the home-screen app's last page) opens Past orders.
    if (name === 'order') {
      setEntry('#/orders');
      name = 'orders';
    }
    // "Finish in Messenger" is for the tray that was sent. A tray that hasn't been sent (or was changed
    // since) opens as the tray; an empty one shows the finish page's empty state.
    if (name === 'sent' && S.cart.length && !sentOrder()) {
      setEntry('#/cart');
      name = 'cart';
    }
    // "#/forget" is the confirm sheet over the Me page. It only opens from that page: a reload or a
    // link straight to it shows Me with nothing armed.
    if (name === 'forget' && (S.page !== 'profile' || !S.profile)) {
      setEntry('#/profile');
      name = 'profile';
    }
    const overlay = name === 'install' || name === 'forget';
    // Browsing is open to everyone. Your details are asked for when you go to order
    // (the tray with something in it), or when you tap "Add your name and address".
    const gate = name === 'details' || (name === 'cart' && !S.profile && S.cart.length > 0);
    // Back on the tray after the details steps: its link loses the step number.
    if (name === 'cart' && !gate && r.arg) setEntry('#/cart');
    let pageName;
    let key;
    if (overlay) {
      pageName = S.page && VIEWS[S.page] && S.page !== 'onboard' ? S.page : 'menu';
      key = S.page === pageName && S.pageKey ? S.pageKey : 'menu:';
    } else if (gate) {
      pageName = 'onboard';
      key = `onboard:${name}`;
    } else {
      pageName = VIEWS[name] && name !== 'onboard' ? name : 'menu';
      key = `${pageName}:${pageName === 'menu' || pageName === 'cart' ? '' : r.arg}`;
    }

    if (force || key !== S.pageKey) {
      // Messages belong to the screen they were shown on; one fired right before this move stays.
      if (Date.now() - S.toastAt > 400) hideToast();
      if (S.page === 'menu') S.menuScroll = window.scrollY;
      if (pageName === 'build' && S.page !== 'build') {
        // Picks to start from: the saved draft after a reload, or a tray line being edited.
        const d = initial ? SS.get('sw_build') : null;
        const fromReload = d && d.itemId === r.arg ? d : null;
        const intent = S.editIntent && S.editIntent.itemId === r.arg ? S.editIntent : null;
        S.editIntent = null;
        S.buildInit = fromReload || intent;
        // Where the builder started, so "Add" and "Close" can step back past all of its steps.
        S.buildBase = fromReload && Number.isInteger(d.base) && d.base < S.depth ? d.base : S.depth > 0 ? S.depth - 1 : null;
      }
      if (pageName === 'onboard') {
        const mode = name === 'cart' ? 'cart' : 'details';
        // What was typed comes back: after a reload, or after "Add more" and back to the tray.
        const saved = loadObDraft();
        const sameEntry = !!(initial && saved && saved.key === key);
        S.onboard = saved
          ? { data: saved.data, base: sameEntry && Number.isInteger(saved.base) && saved.base <= S.depth ? saved.base : S.depth }
          : { data: { city: S.store.defaultCity || '' }, base: S.depth };
        S.onboard.mode = mode;
        // A reload keeps the step in the link; coming back later picks up at the step you were on.
        const asked = saved && !sameEntry ? Math.max(0, Math.min(OB_STEPS - 1, Number(saved.step) || 0)) : obAsked(r);
        const n = Math.min(asked, obGap(S.onboard.data));
        if (saved && !sameEntry && n > 0) {
          // Picked up at a later step: the earlier steps get their history entries back, so the
          // phone's Back button walks through them, exactly as if they had just been filled in.
          setEntry(obHash(mode, 0));
          for (let i = 1; i <= n; i++) {
            S.prevHash = obHash(mode, i - 1);
            S.depth += 1;
            history.pushState({ depth: S.depth, prev: S.prevHash }, '', obHash(mode, i));
          }
        } else if (n !== obAsked(r)) setEntry(obHash(mode, n));
        S.onboard.step = S.onboard.prevStep = n;
      } else if (S.page === 'onboard') {
        // Left without finishing. The draft stays while there's a tray to order; with an empty
        // tray (details from the menu) it's dropped, so it can't pop up again later.
        S.onboard = null;
        if (!S.cart.length) SS.remove('sw_onboard');
      }
      closeSheet(true);
      S.builder = null;
      S.page = pageName;
      S.pageKey = key;
      S.pageArg = r.arg;
      S.pendingRender = false;
      mount(VIEWS[pageName](r.arg, r.sub));
      const y = pageName === 'menu' ? S.menuScroll : 0;
      window.scrollTo(0, y);
      document.title = titleFor(pageName, r);
      if (pageName === 'onboard') saveObDraft();
      if (!initial && !(pageName === 'menu' && y > 0)) focusHeading();
    } else if (!overlay) {
      closeSheet();
      if (pageName === 'build' && S.builder) S.builder.go(r.sub);
      if (pageName === 'onboard' && S.onboard) {
        const n = obStepFor(r, S.onboard.data);
        if (n !== obAsked(r)) setEntry(obHash(S.onboard.mode, n));
        if (n !== S.onboard.step) {
          S.onboard.prevStep = S.onboard.step;
          S.onboard.step = n;
          S.onboard.focus = true;
          mount(viewOnboard());
          window.scrollTo(0, 0);
          saveObDraft();
        }
      }
    }

    if (wantWheel && !S.wheel && S.builder) S.builder.spin();
    if (overlay) (name === 'forget' ? openForgetSheet : openInstallSheet)();
    S.hash = location.hash || '#/';
    updateChrome();
    if (S.afterRoute) {
      const fn = S.afterRoute;
      S.afterRoute = null;
      requestAnimationFrame(fn);
    }
  }

  const isTyping = () => {
    const a = document.activeElement;
    return !!a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit', 'range'].includes(a.type)));
  };
  /** A redraw now wouldn't interrupt typing, a drag, a dialog or an order being sent. */
  const canRender = () => !S.sheet && !S.wheel && !isTyping() && !document.querySelector('.slide.dragging, .slide.sending');

  function renderCurrent() {
    if (!S.page || S.page === 'onboard' || S.page === 'build') return;
    S.pendingRender = false;
    const y = window.scrollY;
    const a = document.activeElement;
    const fk = a && a.dataset ? a.dataset.fk : null;
    const caret = fk && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
    mount(VIEWS[S.page](S.pageArg));
    window.scrollTo(0, y);
    updateChrome();
    // Keep keyboard focus (and the caret) on the same control after a re-render.
    const again = fk && document.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (again) {
      again.focus({ preventScroll: true });
      if (caret && again.setSelectionRange) again.setSelectionRange(caret[0], caret[1]);
    }
  }

  /** Redraws from the background (menu changes, coming back online) wait for a quiet moment. */
  function softRender() {
    if (S.page !== 'menu' && S.page !== 'cart') return;
    if (canRender()) renderCurrent();
    else S.pendingRender = true;
  }
  function flushRender() {
    if (S.pendingRender && canRender()) renderCurrent();
  }
  /** While typing, the tab bar, tray bar and order dock step aside so the field has room. */
  function syncTyping() {
    const vv = window.visualViewport;
    const squeezed = !!vv && window.innerHeight - vv.height > 120;
    const on = isTyping() || (squeezed && !!document.activeElement && document.activeElement.matches('input, textarea, select'));
    if (document.body.classList.contains('typing') === on) return;
    document.body.classList.toggle('typing', on);
    updateChrome();
  }

  /** A slim bar across the top while we can't reach the store. */
  function setOffline(off) {
    if (off === S.offline) return;
    S.offline = off;
    document.body.classList.toggle('is-offline', off);
    clearInterval(S.offlineTimer);
    S.offlineTimer = null;
    let bar = $('#offline-bar');
    if (!off) {
      if (bar) bar.remove();
    } else {
      if (!bar) {
        bar = h('div', { id: 'offline-bar', class: 'offline-bar', role: 'status' }, icon('wifi'), h('span', null, "You're offline"));
        document.body.append(bar);
      }
      // Keep checking, so one failed request can't leave the page stuck "offline".
      S.offlineTimer = setInterval(() => {
        if (S.menu) refreshBootstrap();
        else start();
      }, 8000);
    }
    // The header and the slider say whether ordering works right now.
    if (S.menu) softRender();
  }

  /* ---------- Overlays: the page behind can't be reached while one is open ---------- */

  function setOverlay(on) {
    const app = $('#app');
    if (app) app.inert = on;
    updateChrome();
  }

  const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

  /** Tab and Shift+Tab cycle inside the dialog. */
  function trapTab(dialog) {
    dialog.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = dialog.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  function returnFocus(el) {
    if (el && document.contains(el) && !el.closest('[inert]')) el.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------ */
  /* Shared UI pieces                                                    */
  /* ------------------------------------------------------------------ */

  /**
   * A short message. It sits just above the bottom bars, unless that spot would cover a button
   * or field, then at the top. It stays longer for longer messages; tap it to dismiss.
   */
  function toast(message, kind = '') {
    let el = $('#toast');
    if (!el) {
      el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite', onclick: hideToast });
      document.body.append(el);
    }
    el.replaceChildren(...(kind === 'ok' ? [h('span', { class: 'toast-ic', 'aria-hidden': 'true' }, icon('check'))] : []), h('span', null, message));
    el.className = `toast ${kind}`;
    placeToast(el);
    void el.offsetWidth;
    el.classList.add('show');
    S.toastAt = Date.now();
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(hideToast, Math.min(7000, 2600 + 45 * String(message).length));
  }

  /** Said to screen readers only: for changes the screen already shows (a glow, a new label). */
  function say(message) {
    let el = $('#sr-live');
    if (!el) {
      el = h('p', { id: 'sr-live', class: 'sr-only', role: 'status', 'aria-live': 'polite' });
      document.body.append(el);
    }
    el.textContent = '';
    setTimeout(() => (el.textContent = message), 60);
  }

  /** A button says what it just did ("Copied") for a moment, in place, instead of a message elsewhere. */
  function flashLabel(btn, text, ms = 2200) {
    if (btn._flash) return;
    const kids = [...btn.childNodes];
    btn._flash = true;
    btn.replaceChildren(icon('check'), text);
    say(text);
    setTimeout(() => {
      btn._flash = false;
      if (btn.isConnected) btn.replaceChildren(...kids);
    }, ms);
  }

  /** A confirmation on the tray itself, under its heading, so it never sits on the choices below. */
  function trayNote(text, kind = 'ok') {
    S.trayNote = { text, kind, at: Date.now() };
    hideToast();
    paintTrayNote();
  }
  function paintTrayNote(slot = $('#tray-note')) {
    if (!slot) return;
    const n = S.trayNote;
    const left = n ? Math.min(9000, 4000 + 40 * n.text.length) - (Date.now() - n.at) : 0;
    clearTimeout(S.trayNoteT);
    if (left <= 0) {
      slot.replaceChildren();
      slot.className = 'tray-note sr-only';
      return;
    }
    slot.className = `tray-note sr-only show ${n.kind}`;
    slot.replaceChildren(h('span', { class: 'tn-ic', 'aria-hidden': 'true' }, icon(n.kind === 'ok' ? 'check' : 'alert')), h('span', null, n.text));
    const track = document.querySelector('.slide');
    if (track && track.showNote) track.showNote(n.text, n.kind, left);
    S.trayNoteT = setTimeout(() => {
      if (S.trayNote === n) S.trayNote = null;
      slot.replaceChildren();
      slot.className = 'tray-note sr-only';
    }, left);
  }

  function hideToast() {
    clearTimeout(S.toastTimer);
    const el = $('#toast');
    if (el) el.classList.remove('show');
  }

  function placeToast(el) {
    // Where the bars sit once they've slid in (offsetTop ignores the slide-in transform).
    const typing = document.body.classList.contains('typing');
    const bars = (typing ? ['.b-bar'] : ['.tabbar.show', '.traybar.show', '.dock', '.b-bar'])
      .map((sel) => $(sel))
      .filter((b) => b && b.getClientRects().length)
      .map((b) => b.offsetTop)
      .filter((top) => top < innerHeight - 1);
    // Just above the bottom bars (tab bar, tray bar, order dock or builder bar). If that would cover
    // buttons, it goes up under the sticky header instead, whichever covers less. Titles and step
    // pills count too, so it never sits on "Checkout" or the builder steps. Typing or a sheet: top.
    const floor = bars.length ? Math.min(...bars) : innerHeight;
    el.style.setProperty('--toast-bottom', `${Math.max(12, innerHeight - floor + 12)}px`);
    const vv = window.visualViewport;
    let ceil = $('#offline-bar')?.getBoundingClientRect().bottom || 0;
    for (const hd of document.querySelectorAll('#app .b-top, #app .subbar, #app .cats-wrap')) {
      const r = hd.getBoundingClientRect();
      if (r.height && r.top <= ceil + 1 && r.bottom > ceil) ceil = r.bottom;
    }
    const topAt = ceil + 8;
    el.style.setProperty('--toast-top', `${topAt + (vv ? vv.offsetTop : 0)}px`);
    let top = !!S.sheet || typing;
    if (!top) {
      const w = el.offsetWidth;
      const ht = el.offsetHeight;
      const left = (innerWidth - w) / 2;
      const boxes = (sel) =>
        [...document.querySelectorAll(sel)]
          .filter((c) => !c.closest('[hidden]'))
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.width && r.bottom > 0 && r.top < floor);
      const controls = boxes('#app a[href], #app button, #app input, #app textarea, #app [role=radio]');
      const titles = boxes('#app h1, #app .b-dots, #app .b-step h2, #app .b-sub, #app .ob-title, #app .ob-sub');
      const hits = (list, y) => list.filter((r) => r.left < left + w && r.right > left && r.top < y + ht && r.bottom > y).length;
      const low = hits(controls, floor - 12 - ht);
      // Up top only if that covers fewer buttons and no title or step pills at all.
      top = low > 0 && !hits(titles, topAt) && hits(controls, topAt) < low;
    }
    el.classList.toggle('at-top', top);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  function openSheet({ title, content, footer, onClose }) {
    const opener = S.sheet ? S.sheet.returnFocus : document.activeElement;
    closeSheet(true);
    const close = () => onClose();
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, icon('x'));
    const dialog = h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
      h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }),
      h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title', tabindex: '-1' }, title), closeBtn),
      h('div', { class: 'sheet-body' }, content),
      footer ? h('div', { class: 'sheet-foot' }, footer) : null
    );
    const wrap = h('div', { class: 'sheet-wrap' }, h('div', { class: 'sheet-backdrop', onclick: close }), dialog);
    trapTab(dialog);
    wrap.onClose = close;
    wrap.returnFocus = opener;
    document.body.append(wrap);
    document.body.classList.add('no-scroll');
    S.sheet = wrap;
    setOverlay(true);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
    closeBtn.focus({ preventScroll: true });
  }

  function closeSheet(immediate) {
    const wrap = S.sheet;
    if (!wrap) return;
    S.sheet = null;
    document.body.classList.remove('no-scroll');
    setOverlay(!!S.wheel);
    returnFocus(wrap.returnFocus);
    if (immediate) return wrap.remove();
    wrap.inert = true;
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 280);
  }

  /* ---------- Bottom tab bar ---------- */

  function buildTabs() {
    const tab = (key, href, ic, label) =>
      h(
        'a',
        { class: 'tab', href, 'data-tab': key },
        h('span', { class: 'tab-ic' }, icon(ic), key === 'cart' ? h('span', { class: 'tab-badge', 'aria-hidden': 'true' }) : null),
        h('span', { class: 'tab-label' }, label)
      );
    S.tabs = h(
      'nav',
      { class: 'tabbar', 'aria-label': 'Main' },
      tab('menu', '#/', 'grid', 'Menu'),
      tab('cart', '#/cart', 'tray', 'Tray'),
      tab('orders', '#/orders', 'receipt', 'Orders'),
      tab('profile', '#/profile', 'user', 'Me')
    );
    // "View tray" within thumb reach on the menu, once there's something in it.
    S.traybar = h(
      'a',
      { class: 'traybar', href: '#/cart' },
      h('span', { class: 'tb-ic', 'aria-hidden': 'true' }, icon('tray'), h('span', { class: 'tb-n' })),
      h('span', { class: 'tb-text' }, h('strong', null, 'View tray'), h('small', { class: 'tb-sum' })),
      h('span', { class: 'tb-go', 'aria-hidden': 'true' }, icon('next'))
    );
    document.body.append(S.traybar, S.tabs);
  }

  const traySubtotal = () => cartLines().reduce((sum, l) => sum + l.lineTotal, 0);

  function updateChrome() {
    if (!S.tabs) buildTabs();
    const show = TAB_PAGES.includes(S.page);
    const covered = !!(S.sheet || S.wheel);
    const typing = document.body.classList.contains('typing');
    S.tabs.classList.toggle('show', show);
    S.tabs.inert = !show || covered || typing;
    document.body.classList.toggle('has-tabs', show);
    document.body.classList.toggle('on-build', S.page === 'build');
    document.body.classList.toggle('on-tray', S.page === 'cart');
    // "Finish in Messenger" belongs to the tray: the order stays there until it is sent.
    const active = S.page === 'sent' ? 'cart' : S.page;
    for (const a of S.tabs.children) {
      const on = a.dataset.tab === active;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    // One count everywhere (tab badge, tray bar badge, tray bar text): what can be ordered.
    // Lines that need attention are flagged in words, and by "!" when nothing else is left.
    const count = S.holdBadge != null ? S.holdBadge : cartCount();
    const lines = S.menu ? cartLines() : [];
    const okLines = lines.filter((l) => !l.problem);
    const okCount = S.holdBadge != null ? S.holdBadge : okLines.reduce((sum, l) => sum + (Number(l.qty) || 0), 0);
    const flagged = lines.length - okLines.length;
    const items = (n) => `${n} item${n === 1 ? '' : 's'}`;
    const attention = flagged ? `${flagged} need${flagged === 1 ? 's' : ''} attention` : '';
    const badgeText = okCount > 99 ? '99+' : okCount ? String(okCount) : flagged ? '!' : '';
    const badge = S.tabs.querySelector('.tab-badge');
    badge.textContent = badgeText;
    badge.hidden = !badgeText;
    S.tabs.querySelector('[data-tab=cart]').setAttribute('aria-label', count ? `Tray, ${[okCount ? items(okCount) : '', attention].filter(Boolean).join(', ')}` : 'Tray, empty');

    // Only what can be ordered counts toward the bar; sold-out or missing lines are flagged instead.
    const bar = S.traybar;
    const onMenu = S.page === 'menu' && count > 0;
    const total = S.holdTotal != null ? S.holdTotal : traySubtotal();
    const summary = okCount ? [items(okCount), money(total), attention].filter(Boolean).join(' · ') : `${items(flagged)} need${flagged === 1 ? 's' : ''} attention`;
    bar.classList.toggle('show', onMenu);
    bar.classList.toggle('warn', !!flagged);
    bar.inert = !onMenu || covered || typing;
    document.body.classList.toggle('has-traybar', onMenu);
    bar.querySelector('.tb-n').textContent = badgeText;
    // Narrow screens: "1 to fix" instead of a cut-off "1 needs atte…" (the label keeps the full text).
    // The summary is a grid item, so its width does not depend on its text: measure it right away.
    const sumOut = bar.querySelector('.tb-sum');
    // Three lengths, the first that fits: "… · 1 needs attention", "… · 1 to fix", then without the price.
    const fits = (text) => !sumOut.clientWidth || textWidth(sumOut, text) <= sumOut.clientWidth;
    const shorter = okCount && flagged && onMenu ? [[items(okCount), money(total), `${flagged} to fix`].join(' · '), `${items(okCount)} · ${flagged} to fix`] : [];
    sumOut.textContent = [summary, ...shorter].find(fits) || shorter[shorter.length - 1] || summary;
    bar.setAttribute('aria-label', `View tray: ${summary}`);
    const offText = $('#offline-bar span');
    if (offText) offText.textContent = S.page === 'menu' ? "You're offline · showing the saved menu" : "You're offline";
    // A message on screen moves with the bars, so the tray bar never slides over it.
    const t = $('#toast.show');
    if (t) placeToast(t);
  }

  /** "Added to your tray", said by the tray bar's own title for a moment: it covers nothing. */
  function trayBarNote(text, spoken) {
    const title = S.traybar && S.traybar.querySelector('.tb-text strong');
    if (!title) return;
    clearTimeout(S.trayBarT);
    title.replaceChildren(icon('check'), text);
    S.traybar.classList.add('said');
    say(spoken || text);
    S.trayBarT = setTimeout(() => {
      title.textContent = 'View tray';
      S.traybar.classList.remove('said');
    }, 2600);
  }

  function bounceBadge() {
    for (const el of [S.tabs && S.tabs.querySelector('.tab-badge'), S.traybar]) {
      if (!el) continue;
      el.classList.remove('bounce');
      void el.offsetWidth;
      el.classList.add('bounce');
    }
  }

  /** A drumstick arcs from where the customer tapped "Add" into the Tray tab. */
  function flyToTray(from) {
    const release = () => {
      S.holdBadge = null;
      S.holdTotal = null;
      updateChrome();
      bounceBadge();
    };
    const target = S.traybar && S.traybar.classList.contains('show') ? S.traybar.querySelector('.tb-ic') : S.tabs && S.tabs.querySelector('[data-tab=cart] .tab-ic');
    if (!target || !from || S.reduced || !Element.prototype.animate) return release();
    const to = target.getBoundingClientRect();
    const fly = h('span', { class: 'flyer', html: DRUMSTICK, 'aria-hidden': 'true' });
    document.body.append(fly);
    const sx = from.left + from.width / 2 - 26;
    const sy = from.top + from.height / 2 - 26;
    const ex = to.left + to.width / 2 - 26;
    const ey = to.top + to.height / 2 - 26;
    const anim = fly.animate(
      [
        { transform: `translate(${sx}px, ${sy}px) scale(1) rotate(0deg)` },
        { transform: `translate(${(sx + ex) / 2}px, ${Math.min(sy, ey) - 170}px) scale(1.3) rotate(220deg)`, offset: 0.45 },
        { transform: `translate(${ex}px, ${ey}px) scale(.35) rotate(420deg)` },
      ],
      { duration: 820, easing: 'cubic-bezier(.45,0,.3,1)' }
    );
    anim.onfinish = () => {
      fly.remove();
      release();
    };
    anim.oncancel = anim.onfinish;
  }

  /** Honey-and-sauce confetti, for finishing your details. */
  function confetti(count = 70) {
    if (S.reduced || !Element.prototype.animate) return;
    const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    document.body.append(layer);
    const colors = ['#F5A623', '#FFC94D', '#E2471A', '#FFF3E0', '#FF7A4D'];
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = 0; i < count; i++) {
      const drum = i % 7 === 0;
      const p = h('i', { class: drum ? 'c-drum' : i % 2 ? 'c-dot' : 'c-bar', html: drum ? DRUMSTICK : null });
      p.style.color = colors[i % colors.length];
      if (!drum) p.style.background = colors[i % colors.length];
      layer.append(p);
      const x0 = W / 2 + (Math.random() - 0.5) * 80;
      const y0 = H * 0.32;
      const a = Math.random() * Math.PI * 2;
      const v = 120 + Math.random() * 240;
      const x1 = x0 + Math.cos(a) * v;
      const y1 = y0 + Math.sin(a) * v - 110;
      const rot = (Math.random() - 0.5) * 900;
      p.animate(
        [
          { transform: `translate(${x0}px, ${y0}px) rotate(0deg) scale(.6)`, opacity: 1 },
          { transform: `translate(${x1}px, ${y1}px) rotate(${rot / 2}deg) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${x1 + (Math.random() - 0.5) * 90}px, ${y1 + 320 + Math.random() * 220}px) rotate(${rot}deg) scale(1)`, opacity: 0 },
        ],
        { duration: 1500 + Math.random() * 900, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' }
      );
    }
    setTimeout(() => layer.remove(), 2600);
  }

  function art(item, cls = '') {
    if (item.image) return h('img', { class: `art art-img ${cls}`, src: item.image, alt: '', loading: 'lazy' });
    return h('span', { class: `art art-${item.categoryId} ${cls}`, html: artFor(item.categoryId) });
  }

  function heatMarks(heat) {
    const n = Math.max(0, Math.min(3, heat || 0));
    return h(
      'span',
      { class: `heat heat-${n}` },
      n ? Array.from({ length: n }, () => icon('flame')) : null,
      h('span', null, n ? HEAT[n] : 'No heat')
    );
  }

  function closedBanner() {
    const hours = S.store && typeof S.store.hours === 'string' ? S.store.hours.trim() : '';
    return h(
      'div',
      { class: 'banner banner-closed', role: 'status' },
      icon('clock'),
      h(
        'div',
        null,
        h('strong', null, "We're closed right now"),
        h('span', null, hours ? `We're open ${hours}. Look around and build a box in the meantime.` : 'Look around and build a box. Ordering opens again when the store opens.')
      )
    );
  }

  function topbar(title, { backTo = '#/', backLabel = 'Back', right } = {}) {
    return h(
      'header',
      { class: 'subbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': backLabel, onclick: () => back(backTo) }, icon('back')),
      h('h1', null, title),
      right || h('span', { class: 'subbar-gap' })
    );
  }

  /* ------------------------------------------------------------------ */
  /* Your details                                                        */
  /* ------------------------------------------------------------------ */

  function validate(data, keys) {
    const errors = {};
    if (keys.includes('name') && data.name.length < 2) errors.name = 'Please enter your name.';
    if (keys.includes('phone') && !PH_MOBILE.test(data.phone.replace(/[\s\-().]/g, ''))) errors.phone = 'Enter an 11-digit mobile number, like 0917\u00a0123\u00a04567.';
    if (keys.includes('street') && data.street.length < 3) errors.street = 'Please enter your house number and street.';
    if (keys.includes('barangay') && data.barangay.length < 2) errors.barangay = 'Please enter your barangay.';
    if (keys.includes('city') && data.city.length < 2) errors.city = 'Please enter your town or city.';
    // In the store's own town the barangay sets the delivery fee, so it has to be one from the list.
    const st = S.store;
    if (keys.includes('barangay') && keys.includes('city') && !errors.barangay && !errors.city && st && SWDelivery.barangayNames(st).length) {
      if (SWDelivery.inHomeTown(st, data.city) && !SWDelivery.placeFor(st, data)) {
        errors.barangay = `Choose your barangay from the list (${st.branch || 'Orani'} has ${SWDelivery.barangayNames(st).length}).`;
      }
    }
    return errors;
  }

  const cleanText = (v) => String(v || '').replace(/\s+/g, ' ').trim();

  function field(name, label, attrs, { value = '', hint, big } = {}) {
    return h(
      'label',
      { class: `field${big ? ' field-big' : ''}`, 'data-name': name },
      h('span', { class: 'field-label' }, label, attrs.required ? null : h('em', null, ' (optional)')),
      h('input', { name, id: `f-${name}`, ...attrs, value, 'aria-describedby': hint ? `hint-${name}` : null }),
      hint ? h('span', { class: 'field-hint', id: `hint-${name}` }, hint) : null,
      h('span', { class: 'field-error', id: `err-${name}`, 'aria-live': 'polite' })
    );
  }

  function setFieldError(f, msg) {
    f.classList.toggle('invalid', !!msg);
    const out = f.querySelector('.field-error');
    if (out) out.textContent = msg || '';
    const input = f.querySelector('input');
    if (!input) return;
    const hint = f.querySelector('.field-hint');
    const describedBy = [msg ? `err-${f.dataset.name}` : '', hint ? hint.id : ''].filter(Boolean).join(' ');
    if (msg) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (describedBy) input.setAttribute('aria-describedby', describedBy);
    else input.removeAttribute('aria-describedby');
  }

  function showErrors(form, errors) {
    form.querySelectorAll('.field[data-name]').forEach((f) => setFieldError(f, errors[f.dataset.name]));
  }

  /**
   * Enter (or the keyboard's "Next") on a field moves to the next one; only the last field submits.
   * A field is checked when you leave it with something typed, or when the form is sent.
   * Never all at once on an early Enter.
   */
  function enterMovesOn(form) {
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      const inputs = [...form.querySelectorAll('input')];
      const i = inputs.indexOf(e.target);
      if (i > -1 && i < inputs.length - 1) {
        e.preventDefault();
        inputs[i + 1].focus();
      }
    });
    form.addEventListener('input', (e) => {
      const f = e.target.closest('.field');
      if (f && f.classList.contains('invalid')) setFieldError(f, '');
    });
    form.addEventListener('focusout', (e) => {
      const input = e.target;
      if (input.tagName !== 'INPUT' || !input.name || !FIELDS.includes(input.name)) return;
      const value = cleanText(input.value);
      const f = input.closest('.field');
      if (!f || !value) return;
      // Barangay and town are checked together: in the store's town the barangay must be on the list.
      const els = form.elements;
      const pair = (input.name === 'barangay' || input.name === 'city') && els.barangay && els.city;
      if (!pair) return setFieldError(f, validate({ [input.name]: value }, [input.name])[input.name]);
      const errors = validate({ barangay: cleanText(els.barangay.value), city: cleanText(els.city.value) }, ['barangay', 'city']);
      setFieldError(f, errors[input.name]);
      // A new town can make the barangay right (or wrong): its message follows, once it has been typed.
      const brgy = els.barangay.closest('.field');
      if (input.name === 'city' && brgy && cleanText(els.barangay.value)) setFieldError(brgy, errors.barangay);
    });
  }

  /**
   * "Pin my location (optional)": the exact GPS spot, saved with your details. The delivery fee is then
   * worked out from it exactly (not estimated from the barangay), and the rider gets the pin.
   */
  function pinControl(get, set) {
    const slot = h('div', { class: 'pin-row' });
    // What happened is said right under the control, not in a message somewhere else. Until then, the
    // same line says what the pin is for.
    const HINT = 'At the delivery address now? Pin it for an exact delivery fee.';
    const msg = h('p', { class: 'field-hint', role: 'status' });
    let told = '';
    const tell = (text) => {
      told = text;
      msg.textContent = told || (get() ? '' : HINT);
      msg.hidden = !msg.textContent;
    };
    const paint = (focus) => {
      const loc = get();
      slot.replaceChildren(
        ...(loc
          ? [
              h('span', { class: 'pin-on' }, icon('check'), 'Pinned for an exact delivery fee'),
              h(
                'button',
                {
                  class: 'btn-link',
                  type: 'button',
                  'aria-label': 'Remove the pinned location',
                  onclick: () => {
                    S.navSeq = (S.navSeq || 0) + 1;
                    set(null);
                    paint(true);
                    tell('Pin removed. The delivery fee will be estimated from your address.');
                  },
                },
                'Remove'
              ),
            ]
          : [h('button', { class: 'btn btn-ghost btn-pin', type: 'button', onclick: locate }, icon('locate'), h('span', null, 'Pin my location', h('em', null, ' (optional)')))])
      );
      if (focus) slot.querySelector('button')?.focus({ preventScroll: true });
    };
    function locate(e) {
      const btn = e.currentTarget;
      if (!navigator.geolocation) return tell("This phone can't share its location. Your address is enough.");
      tell('');
      btn.disabled = true;
      btn.replaceChildren(h('span', { class: 'spinner spinner-sm', 'aria-hidden': 'true' }), h('span', null, 'Finding you…'));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          set({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() });
          paint(true);
          vibrate(12);
          tell('Pinned. The delivery fee is worked out from this spot, and the rider sees it.');
        },
        (err) => {
          paint(true);
          tell(
            err && err.code === 1
              ? "Location is blocked for this site. No problem: we'll estimate the fee from your address."
              : "We couldn't find you just now. No problem: we'll estimate the fee from your address."
          );
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    }
    paint(false);
    tell('');
    return h('div', { class: 'stack-sm' }, slot, msg);
  }

  const validLocation = (loc) =>
    loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng) && Math.abs(loc.lat) <= 90 && Math.abs(loc.lng) <= 180
      ? { lat: Number(loc.lat.toFixed(6)), lng: Number(loc.lng.toFixed(6)), ...(typeof loc.at === 'string' ? { at: loc.at } : {}) }
      : null;

  const PHONE_HINT = 'So we or the rider can call you about your order';
  const ATTRS = {
    name: { required: true, autocomplete: 'name', maxlength: 60, placeholder: 'e.g. Juan Dela Cruz', enterkeyhint: 'next', autocapitalize: 'words' },
    phone: { required: true, type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 16, placeholder: 'e.g. 0917 123 4567', enterkeyhint: 'next' },
    street: { required: true, autocomplete: 'address-line1', maxlength: 120, placeholder: 'e.g. 123 Rizal St., Purok 2', enterkeyhint: 'next' },
    barangay: { required: true, autocomplete: 'address-line2', maxlength: 60, placeholder: 'e.g. Centro', enterkeyhint: 'next' },
    city: { required: true, autocomplete: 'address-level2', maxlength: 60, enterkeyhint: 'next' },
    landmark: { maxlength: 120, placeholder: 'e.g. Blue gate', enterkeyhint: 'done' },
  };

  /** Barangay: type freely, or pick from the store's list (it filters as you type). */
  function barangayField(value) {
    const list = Array.isArray(S.store.barangays) ? S.store.barangays.filter((b) => typeof b === 'string' && b.trim()) : [];
    if (!list.length) return field('barangay', 'Barangay', ATTRS.barangay, { value });
    const f = field('barangay', 'Barangay', { ...ATTRS.barangay, list: 'brgy-list', placeholder: 'e.g. Centro I' }, { value });
    f.append(h('datalist', { id: 'brgy-list' }, list.map((b) => h('option', { value: b }))));
    return f;
  }

  function saveProfile(data) {
    const p = {};
    for (const k of FIELDS) p[k] = cleanText(data[k]);
    p.phone = formatPhone(p.phone);
    const loc = validLocation(data.location);
    if (loc) p.location = loc;
    S.profile = p;
    LS.set('sw_profile', p);
    SS.remove('sw_onboard');
  }

  /* ---------- Onboarding: "Who's hungry?" (required before ordering) ---------- */

  function viewOnboard() {
    const st = S.store;
    if (!S.onboard) S.onboard = { step: 0, prevStep: 0, data: { city: st.defaultCity || '' }, mode: 'details', base: S.depth };
    const ob = S.onboard;
    const d = ob.data;
    const forTray = ob.mode === 'cart';
    const first = cleanText(d.name).split(' ')[0];
    const STEPS = [
      {
        keys: ['name'],
        title: "Who's hungry?",
        sub: forTray
          ? 'Your tray is ready. Tell us who these wings are for, then slide to send it on Messenger. You only do this once.'
          : 'Tell us who these wings are for, so ordering takes one slide. You only do this once.',
        fields: () => [field('name', 'Full name', ATTRS.name, { value: d.name || '' })],
      },
      {
        keys: ['phone'],
        title: first ? `Nice to meet you, ${first}!` : 'Nice to meet you!',
        sub: "What's your mobile number?",
        fields: () => [field('phone', 'Mobile number', ATTRS.phone, { value: d.phone || '', hint: PHONE_HINT })],
      },
      {
        keys: ['street', 'barangay', 'city'],
        title: 'Where do we drop the wings?',
        sub: 'Your delivery address: it sets the delivery fee. You can still choose pickup at checkout.',
        fields: () => [
          field('street', 'House no. & street', ATTRS.street, { value: d.street || '' }),
          h(
            'div',
            { class: 'field-row' },
            barangayField(d.barangay || ''),
            field('city', 'Town / city', ATTRS.city, { value: d.city || '' })
          ),
          field('landmark', 'Landmark', ATTRS.landmark, { value: d.landmark || '' }),
          pinControl(
            () => d.location || null,
            (loc) => {
              d.location = loc || undefined;
              saveObDraft();
            }
          ),
        ],
      },
    ];
    if (ob.step >= STEPS.length) ob.step = STEPS.length - 1;
    const step = STEPS[ob.step];
    const last = ob.step === STEPS.length - 1;

    const fill = h('span', { class: 'ob-fill' }, h('span', { class: 'ob-drop' }));
    const pct = (i) => ((i + 1) / STEPS.length) * 100;
    fill.style.width = `${pct(ob.prevStep)}%`;
    requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = `${pct(ob.step)}%`)));

    // Each step is its own history entry, so the phone's Back button goes to the previous step.
    const go = (n) => {
      location.hash = obHash(ob.mode, n);
    };
    const prevStep = () => {
      if (S.depth > ob.base) histBack();
      else replaceRoute(obHash(ob.mode, ob.step - 1));
    };
    /** Leave the details flow entirely: back to the screen before its first step. */
    const leave = () => {
      const steps = S.depth - ob.base + 1;
      if (ob.base > 0 && steps > 0) histGo(-steps);
      else replaceRoute('#/');
    };

    const form = h(
      'form',
      { class: 'ob-form', novalidate: true },
      step.fields(),
      h(
        'div',
        { class: 'ob-actions' },
        ob.step > 0 ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: prevStep }, icon('back'), 'Back') : null,
        h('button', { class: `btn btn-honey btn-grow${last ? ' btn-eat' : ''}`, type: 'submit' }, last ? "Let's eat" : 'Next', icon(last ? 'flame' : 'next'))
      )
    );
    enterMovesOn(form);
    form.addEventListener('input', (e) => {
      if (e.target.name) d[e.target.name] = e.target.value;
      saveObDraft();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      for (const input of form.querySelectorAll('input')) d[input.name] = input.value;
      const data = {};
      for (const k of FIELDS) data[k] = cleanText(d[k]);
      const errors = validate(data, step.keys);
      showErrors(form, errors);
      const firstBad = step.keys.find((k) => errors[k]);
      if (firstBad) {
        form.elements[firstBad].focus();
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
        return;
      }
      if (step.keys.includes('phone')) d.phone = formatPhone(data.phone);
      saveObDraft();
      if (!last) return go(ob.step + 1);
      saveProfile(d);
      S.onboard = null;
      SS.remove('sw_onboard');
      confetti(46);
      if (forTray) {
        // Back to the tray's own entry (#/cart), past the step entries, now with your details on it.
        say(`All set, ${firstName(S.profile)}! Slide to send your order on Messenger.`);
        trayNote('All set! Slide to send.');
        const steps = S.depth - ob.base;
        if (steps > 0) histGo(-steps);
        else replaceRoute('#/cart');
      } else {
        S.savedAt = Date.now();
        say(`All set, ${firstName(S.profile)}! Let's build your box.`);
        leave();
      }
    });

    const count = cartCount();
    const subtotal = cartLines().reduce((sum, l) => sum + l.lineTotal, 0);
    const page = h(
      'main',
      { class: 'onboard' },
      h(
        'header',
        { class: 'ob-top' },
        h('img', { src: '/icons/logo.svg', alt: '', width: 44, height: 44 }),
        h('div', { class: 'ob-brand' }, h('strong', null, st.name), h('span', null, st.branch ? `${st.branch} branch` : 'Order online')),
        h('button', { class: 'icon-btn ob-close', type: 'button', 'aria-label': forTray ? 'Not now, back to the menu' : 'Close', onclick: leave }, icon('x'))
      ),
      forTray && count
        ? h(
            'a',
            {
              class: 'ob-tray',
              href: '#/',
              onclick: (e) => {
                e.preventDefault();
                leave();
              },
            },
            icon('tray'),
            h('span', null, h('small', null, 'Your tray'), h('strong', null, `${count} item${count === 1 ? '' : 's'} · ${money(subtotal)}`)),
            h('span', { class: 'link' }, 'Add more')
          )
        : null,
      h(
        'div',
        { class: 'ob-progress', role: 'progressbar', 'aria-label': 'Your details', 'aria-valuemin': '1', 'aria-valuemax': String(STEPS.length), 'aria-valuenow': String(ob.step + 1), 'aria-valuetext': `Step ${ob.step + 1} of ${STEPS.length}` },
        fill
      ),
      h('p', { class: 'kicker' }, `Step ${ob.step + 1} of ${STEPS.length}`),
      h('h1', { class: 'ob-title', tabindex: '-1' }, step.title),
      h('p', { class: 'ob-sub' }, step.sub),
      st.open ? null : closedBanner(),
      form,
      h('p', { class: 'privacy' }, icon('lock'), h('span', null, `Saved only on this phone. ${st.shortName || st.name} sees it only when you send an order.`))
    );

    if (ob.focus) {
      ob.focus = false;
      setTimeout(() => {
        const input = form.querySelector('input');
        if (input) input.focus({ preventScroll: true });
      }, 30);
    }
    return page;
  }

  /* ---------- Me tab ---------- */

  function viewProfile(arg) {
    const st = S.store;
    const has = !!S.profile;
    const p = S.profile || { city: st.defaultCity || '' };
    let pin = p.location || null;
    // "#/profile/edit" is Me opened from a link on another screen ("Change" on the menu, "Edit" on
    // the tray): saving goes back there. Opened from the tab bar ("#/profile"), saving stays here.
    const viaLink = arg === 'edit';
    // Just saved while staying on this page: the button itself says so for a few seconds. Nothing is
    // added to the page and nothing is taken away, so nothing under the thumb moves.
    const justSaved = !!S.savedHere && Date.now() - (S.savedAt || 0) < 5000;
    S.savedHere = false;
    const saveBtn = h('button', { class: `btn btn-honey btn-block${justSaved ? ' said' : ''}`, type: 'submit' }, justSaved ? [icon('check'), 'Details saved'] : 'Save my details');
    // "Details saved" is only true until something changes: it goes after 5 seconds, as soon as any
    // field is edited (or the pin changes), and when a check fails.
    const resetSaved = () => {
      if (!saveBtn.classList.contains('said')) return;
      saveBtn.classList.remove('said');
      saveBtn.replaceChildren('Save my details');
    };
    if (justSaved) setTimeout(resetSaved, Math.max(0, 5000 - (Date.now() - S.savedAt)));
    const form = h(
      'form',
      { class: 'form', novalidate: true },
      field('name', 'Full name', ATTRS.name, { value: p.name || '' }),
      field('phone', 'Mobile number', ATTRS.phone, { value: p.phone || '', hint: PHONE_HINT }),
      field('street', 'House no. & street', ATTRS.street, { value: p.street || '' }),
      h('div', { class: 'field-row' }, barangayField(p.barangay || ''), field('city', 'Town / city', ATTRS.city, { value: p.city || '' })),
      field('landmark', 'Landmark', ATTRS.landmark, { value: p.landmark || '' }),
      pinControl(
        () => pin,
        (loc) => {
          pin = loc;
          resetSaved();
        }
      ),
      saveBtn
    );
    form.addEventListener('input', resetSaved);
    enterMovesOn(form);
    // From "Choose my barangay" on the tray: the address says what's missing for the delivery fee straight away.
    if (S.checkArea) {
      S.checkArea = false;
      const errors = validate({ barangay: cleanText(p.barangay), city: cleanText(p.city) }, ['barangay', 'city']);
      showErrors(form, errors);
      const fix = errors.city || (!errors.barangay && !SWDelivery.inHomeTown(st, p.city)) ? 'city' : 'barangay';
      S.afterRoute = () => form.elements[fix] && form.elements[fix].focus();
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {};
      for (const k of FIELDS) data[k] = cleanText(form.elements[k].value);
      const errors = validate(data, FIELDS);
      showErrors(form, errors);
      const firstBad = FIELDS.find((k) => errors[k]);
      if (firstBad) {
        resetSaved();
        return form.elements[firstBad].focus();
      }
      data.location = pin;
      saveProfile(data);
      const text = has ? 'Your details are saved.' : `You're all set, ${firstName(S.profile)}!`;
      S.savedAt = Date.now();
      say(text);
      if (viaLink) {
        // Back where the link was: the tray says it above its slider, the menu on its "Deliver to" row.
        S.trayNote = { text: 'Your details are saved.', kind: 'ok', at: Date.now() };
        return back();
      }
      S.savedHere = true;
      renderCurrent();
      $('.form button[type=submit]')?.focus({ preventScroll: true });
    });

    const list = h(
      'div',
      { class: 'list' },
      isStandalone() ? null : h('button', { type: 'button', onclick: doInstall }, icon('phoneapp'), h('span', null, 'Add to Home Screen'), icon('arrow')),
      st.facebookUrl ? h('a', { href: st.facebookUrl, target: '_blank', rel: 'noopener' }, icon('fb'), h('span', null, `${st.name} on Facebook`), icon('arrow')) : null,
      st.phone ? h('a', { href: telHref(st.phone) }, icon('phone'), h('span', null, `Call ${st.phone}`), icon('arrow')) : null,
      has
        ? h(
            'button',
            {
              type: 'button',
              class: 'danger',
              onclick: () => (location.hash = '#/forget'),
            },
            icon('trash'),
            h('span', null, 'Remove my details from this phone')
          )
        : null
    );

    return h(
      'div',
      { class: 'page' },
      h(
        'header',
        { class: 'pagehead' },
        h('p', { class: 'kicker' }, 'Me'),
        h('h1', null, has ? `Hey ${firstName(p)}` : 'Your details'),
        h('p', { class: 'muted' }, has ? 'Where we send your wings.' : 'Add them once and ordering takes one slide. Saved only on this phone.')
      ),
      h('section', { class: 'panel' }, form),
      h('section', { class: 'panel flush' }, list),
      h('p', { class: 'privacy' }, icon('lock'), h('span', null, `Saved only on this phone. ${st.shortName || st.name} sees it only when you send an order.`))
    );
  }

  /* ------------------------------------------------------------------ */
  /* Menu                                                                */
  /* ------------------------------------------------------------------ */

  function featuredItem() {
    const all = S.menu.categories.flatMap((c) => c.items.map((i) => ({ ...i, categoryId: c.id })));
    return (
      all.find((i) => !i.soldOut && i.variants.length > 1 && i.variants.some((v) => v.flavors > 0)) ||
      all.find((i) => !i.soldOut && i.variants.some((v) => v.flavors > 0)) ||
      all.find((i) => !i.soldOut)
    );
  }

  /** First visit: how ordering works, in three steps. Gone once an order has been sent from this phone. */
  function howItWorks() {
    const st = S.store;
    const types = st.orderTypes || {};
    const steps = [
      ['Build your box', 'pick a size and sauces'],
      ['Tell us where', types.delivery === false ? 'your name and number' : 'we work out the delivery fee'],
      ['Send it on Messenger', 'we reply to confirm'],
    ];
    return h(
      'section',
      { class: 'steps', 'aria-labelledby': 'steps-label' },
      h('p', { class: 'kicker', id: 'steps-label' }, 'How it works'),
      h(
        'ol',
        null,
        steps.map(([title, sub], i) => h('li', null, h('span', { class: 'steps-n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'steps-t' }, h('strong', null, title), h('small', null, sub))))
      )
    );
  }

  /** Returning customers: the last order sent from this phone (Past orders), one tap from the tray. */
  function usualCard() {
    const o = S.orders.find((x) => Array.isArray(x.lines) && x.lines.length && x.summary);
    if (!o) return null;
    return h(
      'section',
      { class: 'usual', 'aria-labelledby': 'usual-label' },
      h(
        'div',
        { class: 'usual-text' },
        h('p', { class: 'kicker', id: 'usual-label' }, 'Your usual'),
        h('p', { class: 'usual-sum' }, shortSummary(o.summary)),
        h('p', { class: 'usual-meta' }, [o.total != null ? money(o.total) : '', `ordered ${fmtDay(o.createdAt)}`].filter(Boolean).join(' · '))
      ),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Order again: ${o.summary}`, onclick: () => reorder(o.lines) }, icon('again'), 'Order again')
    );
  }

  function viewMenu() {
    const st = S.store;
    // Details just saved: the "Deliver to" row says so for a moment, where the address now shows.
    const justSaved = S.profile && Date.now() - (S.savedAt || 0) < 5000;
    const justRemoved = !S.profile && Date.now() - (S.removedAt || 0) < 5000;
    if (justSaved || justRemoved) {
      setTimeout(() => {
        const row = $('.drop-to.saved');
        if (!row) return;
        row.classList.remove('saved');
        row.querySelector('svg').replaceWith(icon('pin'));
        row.querySelector('small').textContent = 'Deliver to';
      }, Math.max(0, 5000 - (Date.now() - (justSaved ? S.savedAt : S.removedAt))));
    }
    // The address on the menu is a reminder, not the whole thing: two lines at most (see fitAddress).
    if (S.profile) requestAnimationFrame(() => fitAddress($('.drop-to .addr2'), S.profile));
    const cats = S.menu.categories.filter((c) => c.items.length);
    if (S.menuCat !== 'all' && !cats.some((c) => c.id === S.menuCat)) S.menuCat = 'all';
    const feat = featuredItem();

    const grid = h('div', { class: 'grid-wrap' });
    const tabs = h('div', { class: 'cats', role: 'group', 'aria-label': 'Filter the menu' });
    const renderTabs = () =>
      tabs.replaceChildren(
        ...[{ id: 'all', name: 'Everything' }, ...cats].map((c) =>
          h(
            'button',
            {
              type: 'button',
              class: `cat${S.menuCat === c.id ? ' active' : ''}`,
              'aria-pressed': String(S.menuCat === c.id),
              onclick: () => {
                if (S.menuCat === c.id) return;
                S.menuCat = c.id;
                renderTabs();
                renderGrid(true);
                const chip = tabs.querySelector('.cat.active');
                const left = chip.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft;
                tabs.scrollTo({ left: left - (tabs.clientWidth - chip.offsetWidth) / 2, behavior: S.reduced ? 'auto' : 'smooth' });
              },
            },
            c.name
          )
        )
      );
    const renderGrid = (animate) => {
      const shown = S.menuCat === 'all' ? cats : cats.filter((c) => c.id === S.menuCat);
      grid.replaceChildren(
        ...shown.map((c) =>
          h(
            'section',
            { class: 'menu-sec', 'aria-labelledby': `sec-${c.id}` },
            h('h2', { id: `sec-${c.id}` }, c.name, h('span', { class: 'count' }, `${c.items.length}`)),
            h('div', { class: `grid${c.items.length === 1 ? ' single' : ''}` }, c.items.map((item, i) => itemCard({ ...item, categoryId: c.id }, i, c.items.length > 1 && c.items.length % 2 === 1 && i === c.items.length - 1)))
          )
        )
      );
      if (animate) {
        grid.classList.remove('pop');
        void grid.offsetWidth;
        grid.classList.add('pop');
      }
    };
    renderTabs();
    renderGrid();
    // The fade on the right edge says "more to scroll"; it goes away at the end of the row.
    // Once the bar sticks, it gets a solid backing and a hairline, so the cards pass cleanly under it.
    const catsMark = h('div', { class: 'cats-mark', 'aria-hidden': 'true' });
    const catsWrap = h('div', { class: 'cats-wrap' }, tabs);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => catsWrap.classList.toggle('stuck', !e.isIntersecting && e.boundingClientRect.top < innerHeight / 2)).observe(catsMark);
    }
    const edge = () => tabs.classList.toggle('at-end', tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 2);
    tabs.addEventListener('scroll', edge, { passive: true });
    requestAnimationFrame(edge);

    return h(
      'div',
      { class: 'page page-menu' },
      h(
        'header',
        { class: 'top' },
        h(
          'a',
          { class: 'brand', href: '#/' },
          h('img', { src: '/icons/logo.svg', alt: '', width: 40, height: 40 }),
          h(
            'span',
            null,
            h('strong', null, st.name),
            S.offline
              ? h('small', null, h('i', { class: 'dot off', 'aria-hidden': 'true' }), "Offline · can't order right now")
              : h('small', null, h('i', { class: `dot ${st.open ? 'on' : 'off'}`, 'aria-hidden': 'true' }), `${st.branch ? `${st.branch} · ` : ''}${st.open ? 'Open for orders' : 'Closed right now'}`)
          )
        )
      ),
      h(
        'section',
        { class: 'hero' },
        h(
          'div',
          { class: 'hero-head' },
          h(
            'div',
            null,
            h('p', { class: 'kicker' }, S.profile ? `Hey ${firstName(S.profile)}` : st.branch ? `Fresh in ${st.branch}` : 'Fresh and sticky'),
            h('h1', null, h('span', null, 'Build'), h('span', { class: 'glaze' }, 'your'), h('span', { class: 'glaze' }, 'box'))
          ),
          h('div', { class: 'hero-art', html: HERO_BOX })
        ),
        h('p', { class: 'hero-sub' }, `${greeting()} Pick a size, drench it in sauce, we fry it fresh.`),
        feat ? h('a', { class: 'btn btn-honey hero-cta', href: `#/build/${encodeURIComponent(feat.id)}` }, 'Start building', icon('next')) : null,
        S.profile
          ? h(
              'a',
              { class: `drop-to${justSaved ? ' saved' : ''}`, href: '#/profile/edit' },
              icon(justSaved ? 'check' : 'pin'),
              h('span', null, h('small', null, justSaved ? 'Saved · deliver to' : 'Deliver to'), h('strong', { class: 'addr2' }, addressLine(S.profile))),
              h('span', { class: 'link' }, 'Change')
            )
          : h(
              'a',
              { class: `drop-to drop-add${justRemoved ? ' saved' : ''}`, href: '#/details' },
              icon(justRemoved ? 'check' : 'pin'),
              h('span', null, h('small', null, justRemoved ? 'Details removed' : 'Deliver to'), h('strong', null, 'Add your name and address')),
              h('span', { class: 'link' }, 'Add')
            )
      ),
      st.open ? null : closedBanner(),
      S.orders.length ? usualCard() : howItWorks(),
      h('div', { id: 'install-slot' }, installCard()),
      catsMark,
      catsWrap,
      grid,
      h(
        'footer',
        { class: 'foot' },
        st.address ? h('div', { class: 'row' }, icon('pin'), h('span', null, st.address)) : null,
        st.phone ? h('div', { class: 'row' }, icon('phone'), h('a', { href: telHref(st.phone) }, st.phone)) : null,
        st.facebookUrl ? h('div', { class: 'row' }, icon('fb'), h('a', { href: st.facebookUrl, target: '_blank', rel: 'noopener' }, 'Follow us on Facebook')) : null
      )
    );
  }

  function itemCard(item, i, wide) {
    const sauces = Math.max(0, ...item.variants.map((v) => v.flavors));
    const pcs = item.variants.map((v) => pieces(v.name)).filter(Boolean);
    // "6 · 12 · 24 pcs" stays in one piece, and a separator always starts a line, never ends one.
    const meta = nbsp(pcs.length > 1 ? `${pcs.join(' · ')} pcs` : pcs.length ? `${pcs[0]} pcs` : '');
    const tags = [meta, sauces ? nbsp(`${sauces > 1 ? `up to ${sauces}` : '1'} sauce${sauces > 1 ? 's' : ''}`) : ''].filter(Boolean).join(' ·\u00a0');
    return h(
      'button',
      {
        class: `card${item.soldOut ? ' soldout' : ''}${wide ? ' wide' : ''}`,
        type: 'button',
        style: `--i:${i}`,
        'aria-disabled': item.soldOut ? 'true' : null,
        onclick: (e) => {
          if (!item.soldOut) return (location.hash = `#/build/${encodeURIComponent(item.id)}`);
          // The card already says "Sold out": a shake is the answer, nothing pops up over the menu.
          const card = e.currentTarget;
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
          say(`${item.name} is sold out right now.`);
        },
      },
      h(
        'span',
        { class: 'card-art' },
        art(item),
        item.badge ? h('span', { class: 'card-badge' }, item.badge) : null,
        item.soldOut ? h('span', { class: 'card-sold' }, 'Sold out') : null
      ),
      h(
        'span',
        { class: 'card-body' },
        h('span', { class: 'card-name' }, item.name),
        tags ? h('span', { class: 'card-tags' }, tags) : item.description ? h('span', { class: 'card-tags' }, item.description) : null,
        h('span', { class: 'card-foot' }, h('span', { class: 'card-price' }, priceLabel(item)), item.soldOut ? null : h('span', { class: 'card-plus', 'aria-hidden': 'true' }, icon('plus')))
      )
    );
  }

  /* ------------------------------------------------------------------ */
  /* Builder: size → sauces → finish                                     */
  /* ------------------------------------------------------------------ */

  function exitBuilder(after, fallback = '#/') {
    S.afterRoute = after || null;
    const steps = S.buildBase == null ? 0 : S.depth - S.buildBase;
    if (steps > 0) histGo(-steps);
    else replaceRoute(fallback);
  }

  /** The takeout box: its wing slots fill with the picked sauce colors, split evenly. */
  function boxVisual(item, variant, small) {
    const pcs = pieces(variant.name);
    const bites = item.categoryId === 'bites';
    // One drumstick per piece (a 24-piece box draws 24, smaller), up to 48.
    const n = bites ? 8 : Math.min(Math.max(pcs || 6, 6), 48);
    const cols = n <= 6 ? 3 : n <= 12 ? 4 : n <= 24 ? 6 : 8;
    const slots = Array.from({ length: n }, (_, i) => h('span', { class: `slot${bites ? ' bite' : ''}`, style: `--d:${Math.round((i * 480) / n)}ms`, html: bites ? BITE_SLOT : DRUM_SLOT }));
    const el = h(
      'div',
      { class: `box${small ? ' box-sm' : ''}`, role: 'img' },
      h('span', { class: 'box-flap' }),
      h('div', { class: `box-grid${n > 12 ? ' dense' : ''}`, style: `--cols:${bites ? 4 : cols}` }, slots),
      // "12 pcs", or the item's last word ("Bites"): the box is only 96px wide on a small phone.
      h('span', { class: 'box-label' }, pcs ? `${pcs} pcs` : item.name.trim().split(/\s+/).pop())
    );
    function paint(ids, splash = true) {
      const fl = ids.map(findFlavor).filter(Boolean);
      slots.forEach((s, i) => {
        const f = fl.length ? fl[Math.floor((i * fl.length) / n)] : null;
        const c = f ? sauceColor(f) : '';
        if (s._c === c) return;
        s._c = c;
        if (c) s.style.setProperty('--sc', c);
        else s.style.removeProperty('--sc');
        s.classList.toggle('sauced', !!c);
        if (splash && !S.reduced) {
          s.classList.remove('splash');
          void s.offsetWidth;
          s.classList.add('splash');
        }
      });
      el.setAttribute('aria-label', fl.length ? `Your box: ${fl.map((f) => f.name).join(', ')}` : 'Your box, no sauce yet');
    }
    paint([], false);
    return { el, paint };
  }

  function heatGauge() {
    const label = h('strong', { class: 'g-label' });
    const sub = h('small', { class: 'g-sub' });
    const el = h('div', { class: 'gauge', role: 'img' }, h('div', { class: 'g-dial', html: GAUGE }), h('div', { class: 'g-read' }, h('span', { class: 'g-cap' }, 'Heat'), label, sub));
    const needle = el.querySelector('.g-needle');
    function set(mean) {
      let angle = -90;
      if (mean == null) {
        label.textContent = '—';
        sub.textContent = 'Pick a sauce';
        el.dataset.level = 'none';
        el.setAttribute('aria-label', 'Heat meter: no sauce picked yet');
      } else {
        const level = Math.min(3, Math.round(mean));
        angle = -67.5 + level * 45 + Math.max(-18, Math.min(18, (mean - level) * 36));
        label.textContent = HEAT[level];
        sub.textContent = ['Sweet & savory', 'A little kick', 'Bring water', 'Danger zone'][level];
        el.dataset.level = String(level);
        el.setAttribute('aria-label', `Heat meter: ${HEAT[level]}`);
      }
      needle.style.transform = `rotate(${angle}deg)`;
    }
    set(null);
    return { el, set };
  }

  function viewBuild(id, sub) {
    const item = findItem(id);
    if (!item || item.soldOut) {
      return h(
        'div',
        { class: 'page build' },
        topbar('Not available', { backLabel: 'Back to the menu' }),
        h(
          'div',
          { class: 'empty' },
          h('span', { class: 'art art-wings empty-art', html: DRUMSTICK }),
          h('h2', null, item ? `${item.name} is sold out` : "That item isn't on the menu"),
          h('p', null, 'Pick something else. We have plenty of wings.'),
          h('a', { class: 'btn btn-honey', href: '#/' }, 'Back to the menu')
        )
      );
    }

    const sel = { variant: item.variants[0], flavors: [], qty: 1, note: '' };
    // Picks to start from: the draft from before a reload (this tab only), or the tray line being edited.
    const draft = S.buildInit && S.buildInit.itemId === item.id ? S.buildInit : null;
    S.buildInit = null;
    const editKey = draft && typeof draft.editKey === 'string' && S.cart.some((l) => l.key === draft.editKey) ? draft.editKey : null;
    if (draft) {
      sel.variant = item.variants.find((v) => v.id === draft.variantId) || sel.variant;
      sel.flavors = (Array.isArray(draft.flavors) ? draft.flavors : [])
        .filter((fid, i, all) => {
          const f = findFlavor(fid);
          return f && !f.soldOut && all.indexOf(fid) === i;
        })
        .slice(0, sel.variant.flavors);
      sel.qty = Math.max(1, Math.min(99, Math.round(Number(draft.qty)) || 1));
      sel.note = String(draft.note || '').slice(0, 140);
    }
    const saveDraft = () => SS.set('sw_build', { itemId: item.id, variantId: sel.variant.id, flavors: sel.flavors, qty: sel.qty, note: sel.note, base: S.buildBase, editKey });
    const dropDraft = () => SS.remove('sw_build');
    const stepsFor = () => [item.variants.length > 1 && 'size', sel.variant.flavors > 0 && 'sauce', 'finish'].filter(Boolean);
    const LABELS = { size: 'Size', sauce: 'Sauce', finish: 'Finish' };
    let step = null;
    let stepUi = null;

    const stage = h('div', { class: 'b-stage' });
    const dots = h('ol', { class: 'b-dots', 'aria-label': 'Steps' });
    const priceOut = h('strong', { class: 'b-price' });
    const metaOut = h('small', { class: 'b-meta' });
    const nextBtn = h('button', { class: 'btn btn-honey b-next', type: 'button', onclick: next });

    const page = h(
      'div',
      { class: 'page build' },
      h(
        'header',
        { class: 'b-top' },
        h(
          'button',
          {
            class: 'icon-btn',
            type: 'button',
            'aria-label': 'Back',
            onclick: () => {
              if (stepsFor().indexOf(step) <= 0) dropDraft();
              back(editKey ? '#/cart' : '#/');
            },
          },
          icon('back')
        ),
        h('div', { class: 'b-title' }, h('strong', null, editKey ? h('span', null, h('small', { class: 'b-edit' }, 'Editing '), item.name) : item.name), dots),
        h(
          'button',
          {
            class: 'icon-btn',
            type: 'button',
            'aria-label': 'Close the builder',
            onclick: () => {
              dropDraft();
              exitBuilder(null, editKey ? '#/cart' : '#/');
            },
          },
          icon('x')
        )
      ),
      stage,
      h('div', { class: 'b-bar' }, h('div', { class: 'b-sum', 'aria-live': 'polite' }, priceOut, metaOut), nextBtn)
    );

    function go(name) {
      const steps = stepsFor();
      let want = steps.includes(name) ? name : steps[0];
      // A link (or reload) straight to "finish" without a sauce goes to the sauce step instead.
      if (steps.includes('sauce') && steps.indexOf(want) > steps.indexOf('sauce') && !sel.flavors.length) {
        want = 'sauce';
        setEntry(`#/build/${encodeURIComponent(item.id)}/sauce`);
      }
      if (want === step && stepUi) return;
      // A message from the last step (like the wheel's "good choice!") doesn't follow you to the next.
      if (step && Date.now() - S.toastAt > 400) hideToast();
      step = want;
      stepUi = { size: sizeStep, sauce: sauceStep, finish: finishStep }[step]();
      stage.replaceChildren(stepUi.el);
      stage.classList.remove('enter');
      void stage.offsetWidth;
      stage.classList.add('enter');
      window.scrollTo(0, 0);
      refresh();
      const heading = stage.querySelector('h2');
      if (heading && S.builderFocus) heading.focus({ preventScroll: true });
      S.builderFocus = true;
    }

    function refresh() {
      const steps = stepsFor();
      const idx = steps.indexOf(step);
      dots.hidden = steps.length < 2;
      dots.replaceChildren(
        ...steps.map((s, i) =>
          h('li', { class: i < idx ? 'done' : i === idx ? 'current' : '', 'aria-current': i === idx ? 'step' : null }, h('span', { class: 'sr-only' }, `Step ${i + 1}: `), LABELS[s])
        )
      );
      priceOut.textContent = money(sel.variant.price * sel.qty);
      priceOut.classList.toggle('long', priceOut.textContent.length > 7);
      // With a size: "× 2 · 12 pcs · 2 sauces". Without one: "2 orders · 1 sauce", "1 bowl". The first
      // part never changes between steps; the sauces are added to it.
      const unit = item.categoryId === 'rice-bowls' ? 'bowl' : item.categoryId === 'bites' ? 'order' : 'box';
      const sized = showVariant(sel.variant.name);
      const bits = [
        sized && sel.qty > 1 ? `× ${sel.qty}` : '',
        sized ? sel.variant.name : `${sel.qty} ${unit}${sel.qty > 1 ? (unit === 'box' ? 'es' : 's') : ''}`,
        sel.flavors.length ? `${sel.flavors.length} sauce${sel.flavors.length > 1 ? 's' : ''}` : '',
      ];
      // "× 2 · 12 pcs · 2 sauces", or just "× 2 · 12 pcs" when that doesn't fit on one line.
      const full = bits.filter(Boolean).join(' · ');
      // The price block has a fixed width, so this can be measured straight away (no flash of a cut line).
      // (Right after a reload the bar isn't laid out yet: then it's measured on the next frame.)
      const short = (sized ? bits.slice(0, 2) : bits.slice(1, 2)).filter(Boolean).join(' · ');
      const fit = () => {
        if (metaOut._full === full && short && metaOut.clientWidth && textWidth(metaOut, full) > metaOut.clientWidth) metaOut.textContent = short;
      };
      metaOut._full = full;
      metaOut.textContent = full;
      fit();
      if (!metaOut.clientWidth) requestAnimationFrame(fit);
      const last = idx === steps.length - 1;
      const blocked = step === 'sauce' && !sel.flavors.length;
      nextBtn.classList.toggle('is-off', blocked);
      nextBtn.setAttribute('aria-disabled', String(blocked));
      const total = money(sel.variant.price * sel.qty);
      const finalLabel = editKey ? 'Save changes' : 'Add to tray';
      nextBtn.replaceChildren(
        h('span', { class: 'b-next-label' }, blocked ? 'Pick a sauce' : last ? finalLabel : `Next: ${LABELS[steps[idx + 1]]}`)
      );
      if (last) nextBtn.setAttribute('aria-label', `${finalLabel}, ${total}`);
      else nextBtn.removeAttribute('aria-label');
      if (!blocked) nextBtn.append(icon(last ? (editKey ? 'check' : 'plus') : 'next'));
      saveDraft();
    }

    let added = false;
    function next() {
      const steps = stepsFor();
      const idx = steps.indexOf(step);
      if (step === 'sauce' && !sel.flavors.length) {
        if (stepUi && stepUi.hint) stepUi.hint(sel.variant.flavors === 1 ? 'Pick 1 sauce' : 'Pick 1 or more');
        return;
      }
      if (idx < steps.length - 1) location.hash = `#/build/${encodeURIComponent(item.id)}/${steps[idx + 1]}`;
      else add();
    }

    function add() {
      // Acts once: a second activation (a double tap, Enter held down) adds nothing more.
      if (added) return;
      added = true;
      const line = { itemId: item.id, variantId: sel.variant.id, qty: sel.qty, flavors: [...sel.flavors], note: sel.note.trim() };
      dropDraft();
      vibrate(15);
      if (editKey) {
        // The tray comes back where the user was, so the edited line itself says "Updated" too.
        S.flashLine = { key: replaceCartLine(editKey, line), at: Date.now() };
        trayNote('Tray updated');
        exitBuilder(null, '#/cart');
        return;
      }
      const from = nextBtn.getBoundingClientRect();
      S.holdBadge = cartCount();
      S.holdTotal = traySubtotal();
      addToCart(line);
      const label = `${sel.qty} × ${item.name}${showVariant(sel.variant.name) ? ` (${sel.variant.name})` : ''}`;
      exitBuilder(() => {
        flyToTray(from);
        trayBarNote('Added to tray', `Added ${label} to your tray`);
      });
    }

    /* Step 1: size */
    function sizeStep() {
      // The size with the lowest price per piece is marked, when the sizes really differ.
      const perPiece = item.variants.map((v) => (pieces(v.name) ? v.price / pieces(v.name) : null));
      const known = perPiece.filter((x) => x != null);
      const best = known.length > 1 && Math.max(...known) - Math.min(...known) >= 1 ? perPiece.indexOf(Math.min(...known)) : -1;
      const cards = item.variants.map((v, vi) => {
        const pcs = pieces(v.name);
        const minis = Math.min(pcs || 4, 24);
        return h(
          'button',
          {
            type: 'button',
            role: 'radio',
            tabindex: v === sel.variant ? '0' : '-1',
            class: `size${v === sel.variant ? ' selected' : ''}`,
            'aria-checked': String(v === sel.variant),
            onclick: () => {
              sel.variant = v;
              sel.flavors = sel.flavors.slice(0, v.flavors);
              for (const c of cards) {
                const on = c._v === v;
                c.classList.toggle('selected', on);
                c.setAttribute('aria-checked', String(on));
                c.tabIndex = on ? 0 : -1;
              }
              vibrate(8);
              refresh();
            },
          },
          h('span', { class: `minis m${minis > 12 ? 'l' : 's'}`, 'aria-hidden': 'true' }, Array.from({ length: minis }, (_, i) => h('i', { style: `--d:${i * 18}ms` }))),
          h(
            'span',
            { class: 'size-info' },
            h('strong', null, v.name),
            h('span', null, v.flavors ? `${v.flavors === 1 ? '1 sauce' : `Up to ${v.flavors} sauces`}` : 'No sauce needed')
          ),
          h('span', { class: 'size-price' }, money(v.price)),
          vi === best ? h('small', { class: 'size-tag' }, 'Best value') : null
        );
      });
      // A look at what comes next, so the size can be picked with the sauces in mind.
      const sauces = item.variants.some((v) => v.flavors > 0) ? S.menu.flavors.filter((f) => !f.soldOut) : [];
      cards.forEach((c, i) => (c._v = item.variants[i]));
      return {
        el: h(
          'section',
          { class: 'b-step' },
          h('h2', { tabindex: '-1' }, 'How hungry are you?'),
          h('p', { class: 'b-sub' }, 'Pick a size. Bigger boxes get more sauces.'),
          h('div', { class: 'sizes', role: 'radiogroup', 'aria-label': 'Size' }, cards),
          sauces.length
            ? h(
                'div',
                { class: 'peek' },
                h('p', { class: 'kicker' }, 'Up next: your sauces'),
                h('div', { class: 'tline-sauces' }, sauces.map((f) => h('span', null, h('i', { class: 'sdot', style: `--c:${sauceColor(f)}` }), f.name)))
              )
            : null
        ),
      };
    }

    /* Step 2: sauces */
    function sauceStep() {
      const max = sel.variant.flavors;
      const box = boxVisual(item, sel.variant);
      const gauge = heatGauge();
      const counter = h('span', { class: 'b-count', 'aria-live': 'polite' });
      const maxNote = h('span', { class: 'sr-only', id: 'max-note' }, 'Limit reached, remove one first');
      const bottles = S.menu.flavors.map((f) => {
        const b = h(
          'button',
          { type: 'button', class: 'bottle', 'aria-pressed': 'false', disabled: f.soldOut, style: `--c:${sauceColor(f)}`, onclick: () => toggle(f) },
          h('span', { class: 'bottle-art', 'aria-hidden': 'true' }, h('span', { class: 'bottle-cap' }), h('span', { class: 'bottle-body' }), h('span', { class: 'bottle-n' })),
          h('span', { class: 'bottle-name' }, f.name),
          f.note ? h('span', { class: 'bottle-note' }, f.note) : null,
          f.soldOut ? h('span', { class: 'bottle-sold' }, 'Sold out') : heatMarks(f.heat)
        );
        b._f = f;
        return b;
      });
      const available = S.menu.flavors.filter((f) => !f.soldOut);
      // The wheel gets its own history entry, so Back closes just the wheel.
      const spinBtn = h(
        'button',
        { class: 'btn btn-sm btn-spin', type: 'button', 'aria-label': "Can't decide? Spin the sauce wheel", disabled: !available.length, onclick: () => (location.hash = `#/build/${encodeURIComponent(item.id)}/sauce/wheel`) },
        icon('wheel'),
        h('span', null, 'Surprise me')
      );
      const spin = () =>
        available.length &&
        openWheel({
          max,
          available,
          returnFocus: spinBtn,
          onKeep: (ids) => {
            sel.flavors = ids;
            update();
          },
        });

      function toggle(f) {
        const on = sel.flavors.includes(f.id);
        if (on) sel.flavors = sel.flavors.filter((x) => x !== f.id);
        else if (max === 1) sel.flavors = [f.id];
        else if (sel.flavors.length < max) sel.flavors = [...sel.flavors, f.id];
        else return hint(`Max ${max} sauces`);
        vibrate(8);
        update();
      }

      // Said by the counter chip itself (it shakes and reads the hint for a moment), so nothing
      // pops up over the bottles.
      let hintT = 0;
      function hint(text) {
        clearTimeout(hintT);
        counter.textContent = text;
        counter.classList.add('warn');
        counter.classList.remove('shake');
        void counter.offsetWidth;
        counter.classList.add('shake');
        vibrate(20);
        hintT = setTimeout(update, 2600);
      }

      function update() {
        clearTimeout(hintT);
        counter.classList.remove('warn');
        const picked = sel.flavors.length;
        for (const b of bottles) {
          const i = sel.flavors.indexOf(b._f.id);
          const on = i > -1;
          const maxed = !on && max > 1 && picked >= max;
          b.classList.toggle('selected', on);
          b.classList.toggle('maxed', maxed);
          b.setAttribute('aria-pressed', String(on));
          if (maxed) {
            b.setAttribute('aria-disabled', 'true');
            b.setAttribute('aria-describedby', 'max-note');
          } else if (!b._f.soldOut) {
            b.removeAttribute('aria-disabled');
            b.removeAttribute('aria-describedby');
          }
          b.querySelector('.bottle-n').textContent = on && max > 1 ? String(i + 1) : on ? '✓' : '';
        }
        // The "limit reached" note exists only while the limit is reached (never on 1-sauce items).
        if (max > 1 && picked >= max) {
          if (!maxNote.isConnected) el.append(maxNote);
        } else maxNote.remove();
        counter.textContent = max === 1 ? (picked ? '1 of 1 sauce' : 'Pick 1 sauce') : `${picked} of ${max} sauces`;
        counter.classList.toggle('full', picked > 0 && (max === 1 || picked === max));
        box.paint(sel.flavors);
        gauge.set(heatOf(sel.flavors));
        refresh();
      }

      const el = h(
        'section',
        { class: 'b-step' },
        h('h2', { tabindex: '-1' }, 'Sauce it up'),
        h('p', { class: 'b-sub b-sub-sauce' }, max === 1 ? `Pick one sauce for your ${/bite/i.test(item.name) ? 'bites' : 'wings'}.` : `Pick up to ${max} sauces, split evenly.`),
        h('div', { class: 'b-visual' }, box.el, gauge.el),
        h('div', { class: 'b-row' }, h('h3', { class: 'sr-only' }, 'Sauces'), counter, spinBtn),
        h('div', { class: 'bottles' }, bottles)
      );
      update();
      return { el, spin, hint };
    }

    /* Step 3: quantity + note */
    function finishCopy() {
      const what = item.categoryId === 'rice-bowls' ? 'your bowl' : item.categoryId === 'bites' ? 'your bites' : 'your box';
      return `Check ${what}, then ${editKey ? 'save your changes' : `add ${what === 'your bites' ? 'them' : 'it'} to your tray`}.`;
    }
    function finishStep() {
      const qtyOut = h('output', { 'aria-live': 'polite' }, String(sel.qty));
      const minus = h('button', { type: 'button', 'aria-label': 'One less', onclick: () => setQty(sel.qty - 1) }, icon('minus'));
      const plus = h('button', { type: 'button', 'aria-label': 'One more', onclick: () => setQty(sel.qty + 1) }, icon('plus'));
      const setQty = (n) => {
        sel.qty = Math.max(1, Math.min(99, n));
        qtyOut.textContent = String(sel.qty);
        minus.disabled = sel.qty <= 1;
        plus.disabled = sel.qty >= 99;
        qtyOut.classList.remove('tick');
        void qtyOut.offsetWidth;
        qtyOut.classList.add('tick');
        refresh();
      };
      minus.disabled = sel.qty <= 1;

      let visual;
      if (sel.variant.flavors > 0) {
        const box = boxVisual(item, sel.variant, true);
        box.paint(sel.flavors, false);
        visual = box.el;
      } else {
        visual = art(item, 'art-big');
      }
      const fl = sel.flavors.map(findFlavor).filter(Boolean);
      const mean = heatOf(sel.flavors);

      return {
        el: h(
          'section',
          { class: 'b-step' },
          h('h2', { tabindex: '-1' }, 'Looking good'),
          h('p', { class: 'b-sub' }, finishCopy()),
          h(
            'div',
            { class: 'panel summary' },
            visual,
            h(
              'dl',
              { class: 'spec' },
              showVariant(sel.variant.name) ? [h('dt', null, 'Size'), h('dd', null, sel.variant.name)] : null,
              fl.length
                ? [h('dt', null, fl.length > 1 ? 'Sauces' : 'Sauce'), h('dd', { class: 'sauce-list' }, fl.map((f) => h('span', null, h('i', { class: 'sdot', style: `--c:${sauceColor(f)}` }), f.name)))]
                : null,
              mean != null ? [h('dt', null, 'Heat'), h('dd', null, HEAT[Math.min(3, Math.round(mean))])] : null,
              !fl.length && item.description ? [h('dt', null, "What's in it"), h('dd', { class: 'wrap' }, item.description)] : null,
              [h('dt', null, 'Price'), h('dd', null, `${money(sel.variant.price)} each`)]
            )
          ),
          h('div', { class: 'b-row' }, h('h3', { id: 'qty-label' }, 'How many?'), h('div', { class: 'stepper big', role: 'group', 'aria-labelledby': 'qty-label' }, minus, qtyOut, plus)),
          h('div', { class: 'b-row' }, h('h3', { id: 'note-label' }, 'Special instructions', h('span', { class: 'opt' }, ' (optional)'))),
          h(
            'div',
            { class: 'field' },
            h('textarea', {
              'aria-labelledby': 'note-label',
              maxlength: 140,
              rows: 2,
              placeholder: 'e.g. extra crispy, sauce on the side',
              value: sel.note,
              oninput: (e) => {
                sel.note = e.target.value;
                saveDraft();
              },
            })
          )
        ),
      };
    }

    S.builder = {
      go,
      // Opened from its own hash (#/build/<id>/sauce/wheel), on a tap or a reload.
      spin: () => step === 'sauce' && stepUi && stepUi.spin && stepUi.spin(),
    };
    S.builderFocus = false;
    go(sub);
    return page;
  }

  /* ---------- Sauce wheel ---------- */

  function closeWheel() {
    const w = S.wheel;
    if (!w) return;
    S.wheel = null;
    w.closed = true;
    document.body.classList.remove('no-scroll');
    w.el.inert = true;
    w.el.classList.remove('open');
    setOverlay(!!S.sheet);
    returnFocus(w.returnFocus);
    setTimeout(() => w.el.remove(), 250);
  }

  function openWheel({ max, available, onKeep, returnFocus }) {
    closeWheel();
    hideToast();
    const m = available.length;
    const k = Math.min(max, m);
    const C = 150;
    const R = 138;
    const pt = (deg, r) => {
      const a = (deg * Math.PI) / 180;
      return [C + r * Math.sin(a), C - r * Math.cos(a)];
    };
    // Label color: whichever of dark or light text has more contrast on that sauce.
    const luminance = (hex) => {
      const n = parseInt(String(hex).replace('#', ''), 16);
      const ch = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
    };
    const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const inkFor = (hex) => {
      const L = luminance(hex);
      return ratio(L, luminance('#1A0B05')) >= ratio(L, luminance('#FFF3E0')) ? '#1A0B05' : '#FFF3E0';
    };

    const rot = svg('g', { class: 'w-rot' });
    const labels = [];
    const shrink = m > 6 ? Math.sqrt(6 / m) : 1;
    available.forEach((f, i) => {
      const a0 = (i * 360) / m;
      const a1 = ((i + 1) * 360) / m;
      const color = sauceColor(f);
      const slice =
        m === 1
          ? svg('circle', { cx: C, cy: C, r: R, fill: color })
          : svg('path', {
              d: `M${C} ${C}L${pt(a0, R).join(' ')}A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(a1, R).join(' ')}Z`,
              fill: color,
              stroke: '#1A0B05',
              'stroke-width': 3,
            });
      slice.classList.add('w-slice');
      slice.dataset.id = f.id;
      const mid = (a0 + a1) / 2;
      // Labels stay upright while the wheel turns (each one counter-rotates around its own center).
      // Names with a space go on two lines so they fit inside the slice.
      let lines = [f.name];
      if (f.name.length > 8 && f.name.includes(' ')) {
        const spaces = [...f.name].map((ch, i) => (ch === ' ' ? i : -1)).filter((i) => i > -1);
        const cut = spaces.reduce((best, i) => (Math.abs(i - f.name.length / 2) < Math.abs(best - f.name.length / 2) ? i : best), spaces[0]);
        lines = [f.name.slice(0, cut), f.name.slice(cut + 1)];
      }
      const longest = Math.max(...lines.map((l) => l.length));
      const [lx, ly] = pt(m === 1 ? 0 : mid, m === 1 ? 70 : 86);
      const label = svg('text', {
        x: lx.toFixed(1),
        y: ly.toFixed(1),
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        fill: inkFor(color),
        class: 'w-text',
        'font-size': ((longest <= 7 ? 12.5 : longest <= 9 ? 11.5 : 10.5) * shrink).toFixed(1),
      });
      lines.forEach((ln, i) => label.append(svg('tspan', { x: lx.toFixed(1), dy: i === 0 ? (lines.length > 1 ? '-0.55em' : '0') : '1.15em' }, ln)));
      labels.push(label);
      rot.append(svg('g', null, slice, label));
    });
    const bulbs = svg('g', { class: 'w-bulbs' });
    for (let i = 0; i < 18; i++) {
      const [x, y] = pt(i * 20, R + 8);
      bulbs.append(svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 4, class: i % 2 ? 'b1' : 'b2' }));
    }
    const wheelSvg = svg(
      'svg',
      { viewBox: '-12 -16 324 330', class: 'w-svg', 'aria-hidden': 'true' },
      svg('circle', { cx: C, cy: C, r: R + 12, fill: '#2B1309', stroke: '#F5A623', 'stroke-width': 6 }),
      rot,
      bulbs,
      svg('circle', { cx: C, cy: C, r: 28, fill: '#1A0B05', stroke: '#F5A623', 'stroke-width': 5 }),
      svg('path', { d: `M${C - 14} ${C + 6}a14 14 0 1 1 28 0z`, fill: '#F5A623' }),
      svg('path', { class: 'w-pointer', d: `M${C - 15} -12H${C + 15}L${C} 22Z`, fill: '#FFC94D', stroke: '#1A0B05', 'stroke-width': 3, 'stroke-linejoin': 'round' })
    );

    const result = h('div', { class: `w-result r${Math.min(k, 4)}`, 'aria-live': 'polite' });
    const keepBtn = h('button', { class: 'btn btn-honey btn-grow', type: 'button', disabled: true }, 'Use these');
    const againBtn = h('button', { class: 'btn btn-ghost', type: 'button', disabled: true }, icon('wheel'), 'Spin again');
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the sauce wheel' }, icon('x'));
    const dialog = h(
      'div',
      { class: 'w-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'w-title' },
      h('div', { class: 'w-head' }, h('h2', { id: 'w-title' }, 'Sauce wheel'), closeBtn),
      h('p', { class: 'w-sub', 'aria-live': 'polite' }),
      h('button', { class: 'w-stage', type: 'button', 'aria-label': 'Skip to the result' }, wheelSvg),
      result,
      h('div', { class: 'w-actions' }, againBtn, keepBtn)
    );
    const el = h('div', { class: 'w-wrap' }, h('div', { class: 'w-backdrop' }), dialog);
    const w = { el, closed: false, returnFocus: returnFocus || document.activeElement, picks: [] };
    const stageBtn = dialog.querySelector('.w-stage');
    // Close by stepping back off the wheel's history entry, so Back and the X do the same thing.
    w.dismiss = () => {
      if (w.closed) return;
      if (/\/wheel$/.test(location.hash)) {
        if (S.depth > 0) histBack();
        else replaceRoute(location.hash.replace(/\/wheel$/, ''));
      } else closeWheel();
    };
    S.wheel = w;
    document.body.append(el);
    document.body.classList.add('no-scroll');
    setOverlay(true);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));

    closeBtn.onclick = w.dismiss;
    el.querySelector('.w-backdrop').onclick = w.dismiss;
    keepBtn.onclick = () => {
      if (w.kept) return; // acts once
      w.kept = true;
      const names = w.picks.map((f) => f.name).join(' + ');
      onKeep(w.picks.map((f) => f.id));
      w.dismiss();
      say(`${names}: good choice!`);
    };
    againBtn.onclick = () => spin();
    // A tap on the wheel skips straight to the result.
    let skip = false;
    let wake = null;
    stageBtn.onclick = () => {
      if (stageBtn.disabled) return;
      skip = true;
      if (wake) wake();
    };
    trapTab(dialog);
    closeBtn.focus({ preventScroll: true });

    let angle = 0;
    const setTurn = (ease) => {
      rot.style.transition = ease;
      rot.style.transform = `rotate(${angle}deg)`;
      for (const l of labels) {
        l.style.transition = ease;
        l.style.transform = `rotate(${-angle}deg)`;
      }
    };
    // A pause that a tap on the wheel cuts short.
    const pause = (ms) =>
      new Promise((resolve) => {
        const t = setTimeout(done, ms);
        function done() {
          clearTimeout(t);
          wake = null;
          resolve();
        }
        wake = done;
      });
    async function spinTo(index, turns, ms) {
      const slice = 360 / m;
      const center = (index + 0.5) * slice + (Math.random() - 0.5) * slice * 0.5;
      const delta = ((-center - angle) % 360 + 360) % 360;
      angle += turns * 360 + delta;
      const instant = S.reduced || skip;
      setTurn(instant ? 'none' : `transform ${ms}ms cubic-bezier(.12,.72,.16,1)`);
      dialog.classList.toggle('spinning', !instant);
      if (!instant) await pause(ms + 60);
      if (skip) setTurn('none');
      dialog.classList.remove('spinning');
    }

    async function spin() {
      keepBtn.disabled = true;
      againBtn.disabled = true;
      w.picks = [];
      skip = false;
      stageBtn.disabled = false;
      result.replaceChildren(h('span', { class: 'muted' }, 'Spinning…'));
      dialog.querySelector('.w-sub').textContent = `${k > 1 ? `Spinning for ${k} sauces` : 'Spinning for your sauce'}. Tap the wheel to skip.`;
      rot.querySelectorAll('.w-slice').forEach((s) => s.classList.remove('hit'));
      const pool = [...available];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const picks = pool.slice(0, k);
      for (let j = 0; j < picks.length; j++) {
        if (w.closed) return;
        // The first pick gets the full show; the rest land quickly.
        await spinTo(available.indexOf(picks[j]), j === 0 ? 5 : 1, j === 0 ? 2300 : 600);
        if (w.closed) return;
        w.picks.push(picks[j]);
        rot.querySelector(`.w-slice[data-id="${CSS.escape(picks[j].id)}"]`)?.classList.add('hit');
        vibrate(12);
        result.replaceChildren(
          h('span', { class: 'w-got' }, 'You got'),
          ...w.picks.map((f) => h('span', { class: 'chip-sauce', style: `--c:${sauceColor(f)}` }, h('i', { class: 'sdot' }), f.name))
        );
      }
      keepBtn.disabled = false;
      againBtn.disabled = false;
      stageBtn.disabled = true;
      dialog.querySelector('.w-sub').textContent = 'The wheel has spoken!';
      keepBtn.textContent = w.picks.length > 1 ? 'Use these' : 'Use this one';
      keepBtn.focus({ preventScroll: true });
    }
    spin();
  }

  /* ------------------------------------------------------------------ */
  /* Tray + checkout                                                     */
  /* ------------------------------------------------------------------ */

  /** "Removed Sticky Wings · Undo", in the place the line was, for a few seconds. */
  function undoRow() {
    const u = S.removedLine;
    // Shown until the tray is next redrawn by something the customer does, then gone: it never vanishes by itself.
    if (!u || Date.now() - u.t > 8000) return null;
    return h(
      'div',
      { class: 'tline tline-removed', role: 'status' },
      h('span', null, u.items.length === 1 ? `Removed ${u.items[0].name}` : `Removed ${u.items.length} items`),
      h(
        'button',
        {
          class: 'btn-link',
          type: 'button',
          'data-fk': 'undo-remove',
          onclick: () => {
            S.removedLine = null;
            for (const it of [...u.items].reverse()) S.cart.splice(Math.min(it.at, S.cart.length), 0, it.line);
            S.navSeq = (S.navSeq || 0) + 1;
            saveCart();
            renderCurrent();
          },
        },
        'Undo'
      )
    );
  }
  function withUndo(rows) {
    const row = undoRow();
    if (row) rows.splice(Math.min(S.removedLine.at, rows.length), 0, row);
    return rows;
  }

  function viewCart() {
    const lines = cartLines();
    if (!lines.length) {
      const undo = undoRow();
      return h(
        'div',
        { class: 'page' },
        h('header', { class: 'pagehead' }, h('p', { class: 'kicker' }, 'Tray'), h('h1', null, 'Your tray')),
        undo ? h('section', { class: 'panel' }, h('div', { class: 'tlines' }, undo)) : null,
        h(
          'div',
          { class: 'empty' },
          h('span', { class: 'empty-tray', html: HERO_BOX }),
          h('h2', null, 'Nothing here yet'),
          h('p', null, 'Build a box of wings and it will land right here.'),
          h('a', { class: 'btn btn-honey', href: '#/' }, 'Build a box', icon('next'))
        )
      );
    }

    const st = S.store;
    ensureCheckoutDefaults();
    const co = S.checkout;
    const isDelivery = co.orderType === 'delivery';
    // The delivery fee is worked out here, from the distance (shared/delivery.js): no "to be confirmed".
    const o = orderNow(lines);
    const { subtotal, quote: q, total } = o;
    const rules = SWDelivery.rules(st);
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes && st.orderTypes[t]);
    const count = cartCount();
    const p = S.profile;
    const setType = (t) => {
      if (co.orderType === t) return;
      co.orderType = t;
      saveCheckout();
      vibrate(8);
      renderCurrent();
    };

    const changeQty = (line, n, byKeyboard) => {
      const target = S.cart.find((l) => l.key === line.key);
      if (!target) return;
      if (n < 1) {
        const at = S.cart.indexOf(target);
        S.cart.splice(at, 1);
        // Lines removed within a few seconds of each other come back together with one Undo.
        const prev = S.removedLine && Date.now() - S.removedLine.t < 8000 ? S.removedLine.items : [];
        const items = [...prev, { line: { ...target }, at, name: line.item ? line.item.name : 'Item' }];
        S.removedLine = { items, at: items[0].at, t: Date.now(), byKeyboard: !!byKeyboard };
        // The next line would slide up under the finger: a second tap here is a double tap, not another removal.
        S.navSeq = (S.navSeq || 0) + 1;
      } else {
        // At 1 the minus becomes a bin: a quick second tap on it is the end of a double tap, not "remove".
        if (n === 1 && target.qty > 1) S.navSeq = (S.navSeq || 0) + 1;
        target.qty = Math.min(99, n);
      }
      saveCart();
      renderCurrent();
      if (n < 1 && byKeyboard) setTimeout(() => $('[data-fk="undo-remove"]')?.focus({ preventScroll: true }), 0);
    };

    // Edit opens the builder with this line's picks; saving puts it back in the same place.
    const editLine = (l, step) => {
      S.editIntent = { itemId: l.itemId, variantId: l.variantId, flavors: l.flavors, qty: l.qty, note: l.note, editKey: l.key };
      location.hash = `#/build/${encodeURIComponent(l.itemId)}${step ? `/${step}` : ''}`;
    };
    const flash = S.flashLine && Date.now() - S.flashLine.at < 5000 ? S.flashLine.key : null;
    const lineRow = (l) =>
      h(
        'div',
        { class: `tline${l.problem ? ' unavailable' : ''}${l.key === flash ? ' flash' : ''}` },
        h(
          'span',
          { class: 'tline-art' },
          l.item ? art(l.item) : h('span', { class: 'art art-wings', html: DRUMSTICK }),
          h('span', { class: 'tline-q' }, `${l.qty}×`),
          // "Updated": a tick on the picture, over nothing else, so the line keeps its height when it fades.
          l.key === flash ? h('span', { class: 'tline-done', 'aria-hidden': 'true' }, icon('check')) : null
        ),
        h(
          'div',
          { class: 'tline-main' },
          h('div', { class: 'tline-top' }, h('div', { class: 'tline-name' }, l.item ? l.item.name : 'Item'), h('div', { class: 'tline-price' }, l.problem ? '—' : money(l.lineTotal))),
          l.variant && showVariant(l.variant.name) ? h('div', { class: 'tline-meta' }, l.variant.name) : null,
          l.flavorList.length
            ? h('div', { class: 'tline-sauces' }, l.flavorList.map((f) => h('span', null, h('i', { class: 'sdot', style: `--c:${sauceColor(f)}` }), f.name)))
            : null,
          l.note ? h('div', { class: 'tline-meta' }, `“${l.note}”`) : null,
          l.problem ? h('span', { class: 'tline-warn' }, l.problem) : null
        ),
        // Controls get their own full-width row, so every line lines up whatever the price width.
        l.problem
          ? h(
              'div',
              { class: 'tline-fix' },
              l.sauceProblem ? h('button', { class: 'btn-link', type: 'button', 'data-fk': `fix-${l.key}`, onclick: () => editLine(l, 'sauce') }, 'Change sauce') : null,
              h('button', { class: 'btn-link warn', type: 'button', 'data-fk': `rm-${l.key}`, 'aria-label': `Remove ${l.item ? l.item.name : 'this item'}`, onclick: (e) => changeQty(l, 0, e.detail === 0) }, 'Remove')
            )
          : h(
              'div',
              { class: 'tline-ctl' },
              h(
                'div',
                { class: 'stepper' },
                h(
                  'button',
                  { type: 'button', 'data-fk': `minus-${l.key}`, 'aria-label': l.qty === 1 ? `Remove ${l.item.name}` : `One less ${l.item.name}`, onclick: (e) => changeQty(l, l.qty - 1, e.detail === 0) },
                  icon(l.qty === 1 ? 'trash' : 'minus')
                ),
                h('output', { 'aria-label': `Quantity of ${l.item.name}` }, l.qty),
                h('button', { type: 'button', 'data-fk': `plus-${l.key}`, 'aria-label': `One more ${l.item.name}`, disabled: l.qty >= 99, onclick: () => changeQty(l, l.qty + 1) }, icon('plus'))
              ),
              h('button', { class: 'btn-link', type: 'button', 'data-fk': `edit-${l.key}`, 'aria-label': `Edit ${l.item.name}`, onclick: () => editLine(l) }, icon('edit'), 'Edit')
            )
      );

    const choice = (fk, selected, onPick, ...kids) =>
      h('button', { type: 'button', role: 'radio', 'data-fk': fk, tabindex: selected ? '0' : '-1', class: `choice${selected ? ' selected' : ''}`, 'aria-checked': String(selected), onclick: onPick }, ...kids);

    // Too far to deliver: one tap to pickup, said in the slider's second line (focus goes to Pickup).
    const toPickup = () => {
      setType('pickup');
      $('[data-fk="type-pickup"]')?.focus({ preventScroll: true });
      trayNote('Pickup it is: no delivery fee.');
    };

    // Where the delivery fee comes from, and how to make it exact (or what to do when it can't be worked out).
    let fee = null;
    if (isDelivery) {
      const acts = [];
      if (q.tooFar && types.includes('pickup')) acts.push(h('button', { class: 'btn btn-honey btn-sm', type: 'button', 'data-fk': 'to-pickup', onclick: toPickup }, icon('bag'), 'Switch to pickup'));
      acts.push(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-fk': 'locate', onclick: locateForFee }, icon('locate'), q.source === 'pin' ? 'Update my location' : 'Use my location'));
      if (q.km == null) {
        // Back here after saving, with the fee worked out.
        acts.push(
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/profile/edit', 'data-fk': 'fix-area', onclick: () => (S.checkArea = true) }, icon('edit'), SWDelivery.inHomeTown(st, p.city) ? 'Choose my barangay' : 'Edit my address')
        );
      }
      fee = h(
        'div',
        { class: `fee${q.tooFar ? ' bad' : q.km == null ? ' warn' : ''}` },
        h('p', { class: 'fee-line' }, icon(q.tooFar || q.km == null ? 'alert' : 'bike'), h('span', null, SWDelivery.explain(q, money, st))),
        q.source && q.source !== 'pin' && !q.tooFar ? h('p', { class: 'fee-hint' }, 'At the delivery address now? Share your location for an exact fee.') : null,
        h('div', { class: 'fee-acts' }, acts)
      );
    }
    const feeText = !isDelivery ? 'Free' : q.km == null ? 'Add your area' : q.tooFar ? `Over ${rules.maxKm}\u00a0km` : money(q.fee);

    const body = h(
      'div',
      { class: 'stack-lg' },
      st.open ? null : closedBanner(),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-title' }, h('h2', null, 'In your tray'), h('a', { class: 'btn-link', href: '#/' }, '+ Add more')),
        h('div', { class: 'tlines' }, withUndo(lines.map(lineRow)))
      ),
      types.length > 1
        ? h(
            'section',
            { class: 'panel' },
            h('div', { class: 'panel-title' }, h('h2', { id: 'type-label' }, 'Delivery or pickup?')),
            h(
              'div',
              { class: 'choices two', role: 'radiogroup', 'aria-labelledby': 'type-label' },
              types.map((t) =>
                choice(
                  `type-${t}`,
                  co.orderType === t,
                  () => setType(t),
                  h('span', { class: 'choice-ic' }, icon(t === 'delivery' ? 'bike' : 'bag')),
                  h('strong', null, t === 'delivery' ? 'Delivery' : 'Pickup'),
                  h('span', null, t === 'delivery' ? 'To your door' : st.branch ? `${st.branch} branch` : 'At the store')
                )
              )
            )
          )
        : null,
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-title' }, h('h2', null, isDelivery ? 'Deliver to' : 'Pick up at'), h('a', { class: 'btn-link', href: '#/profile/edit' }, icon('edit'), 'Edit')),
        isDelivery
          ? h(
              'div',
              { class: 'addr' },
              h('strong', null, p.name),
              h('span', null, formatPhone(p.phone)),
              h('span', null, shortAddress(p)),
              p.landmark ? h('span', { class: 'muted small' }, `Landmark: ${p.landmark}`) : null,
              p.location ? h('span', { class: 'pin-on small' }, icon('check'), 'Location pinned for the rider') : null
            )
          : h(
              'div',
              { class: 'addr' },
              h('strong', null, `${st.name}${st.branch ? ` · ${st.branch}` : ''}`),
              h('span', null, st.address),
              h('span', { class: 'muted small' }, `Under ${p.name} · ${formatPhone(p.phone)}`)
            ),
        fee
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-title' }, h('h2', { id: 'pay-label' }, 'How will you pay?')),
        h(
          'div',
          { class: 'choices', role: 'radiogroup', 'aria-labelledby': 'pay-label' },
          (st.payments || []).map((pay) =>
            choice(
              `pay-${pay.id}`,
              co.payment === pay.id,
              () => {
                co.payment = pay.id;
                saveCheckout();
                vibrate(8);
                renderCurrent();
              },
              h('span', { class: 'ring', 'aria-hidden': 'true' }),
              h('span', { class: 'choice-txt' }, h('strong', null, pay.label), pay.hint ? h('span', null, pay.hint) : null)
            )
          )
        )
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-title' }, h('h2', { id: 'notes-label' }, 'Notes for the store', h('span', { class: 'opt' }, ' (optional)'))),
        h(
          'div',
          { class: 'field' },
          h('textarea', {
            'aria-labelledby': 'notes-label',
            'data-fk': 'notes',
            maxlength: 300,
            rows: 3,
            placeholder: 'e.g. extra dip, please call when you arrive',
            value: co.notes || '',
            oninput: (e) => {
              co.notes = e.target.value;
              saveCheckout();
            },
          })
        )
      ),
      h(
        'section',
        { class: 'panel sum' },
        h('div', { class: 'sum-row' }, h('span', null, `Subtotal (${count} item${count === 1 ? '' : 's'})`), h('span', null, money(subtotal))),
        h(
          'div',
          { class: 'sum-row' },
          h('span', null, isDelivery ? (q.km != null && !q.tooFar ? `Delivery · ${q.km}\u00a0km` : 'Delivery') : 'Pickup'),
          h('span', { class: isDelivery && q.fee != null ? null : 'muted' }, feeText)
        ),
        h('div', { class: 'sum-row total' }, h('span', null, 'Total'), h('span', null, money(total)))
      )
    );

    const slider = slideToOrder({
      label: 'Slide to send on Messenger',
      sub: money(total),
      short: { label: 'Slide to send', sub: `on Messenger · ${money(total)}` },
      blocked: sendBlock(o),
      onConfirm: (ui) => sendOrder(ui),
    });

    // "All set", "Tray updated", "Your usual is back": said in the slider's second line, in the dock,
    // which floats over the page. It takes no room in the page itself, so nothing moves when it appears
    // or goes. The live region exists first and is filled a moment later, so screen readers announce it.
    const note = h('p', { id: 'tray-note', class: 'tray-note sr-only', role: 'status', 'aria-live': 'polite' });
    // The note takes room as it appears, so the edited line is brought into view after it.
    setTimeout(() => {
      paintTrayNote(note);
      revealFlashLine();
      // The "Updated" tag goes away entirely after a few seconds; it leaves no gap behind.
      const tag = $('.tline-done');
      if (tag) setTimeout(() => tag.remove(), 4200);
      const lit = $('.tline.flash');
      if (lit) setTimeout(() => lit.classList.remove('flash'), 2000);
    }, 120);

    return h(
      'div',
      { class: 'page page-tray' },
      h('header', { class: 'pagehead' }, h('p', { class: 'kicker' }, 'Tray'), h('h1', { tabindex: '-1' }, 'Checkout')),
      body,
      h('p', { class: 'privacy' }, icon('messenger'), h('span', null, "Sliding opens our Messenger chat with your order typed in. Tap Send there, and we'll reply to confirm it.")),
      h('div', { class: 'dock' }, note, slider)
    );
  }

  /** Why the order can't be sent right now (shown in the slider), or '' when it can. */
  function sendBlock(o) {
    const st = S.store;
    const q = o.quote;
    if (S.offline) return "You're offline · you can send your order once you're back online";
    if (!st.open) return "We're closed right now";
    if (o.lines.some((l) => l.problem)) return 'Fix the items marked above first';
    if (st.minimumOrder > 0 && o.subtotal < st.minimumOrder) return `Minimum order is ${money(st.minimumOrder)} · add ${money(st.minimumOrder - o.subtotal)} more to send it`;
    if (q.type === 'delivery' && q.tooFar) return `Too far for delivery (over ${q.maxKm}\u00a0km) · ${st.orderTypes && st.orderTypes.pickup ? 'switch to pickup to send your order' : `we deliver up to ${q.maxKm}\u00a0km`}`;
    if (q.type === 'delivery' && q.km == null) {
      return `${S.profile && !SWDelivery.inHomeTown(st, S.profile.city) ? 'Share your location first' : 'Choose your barangay first'} · so we can work out the delivery fee`;
    }
    return '';
  }

  /**
   * "Use my location" on the tray: the phone's GPS spot (the customer should be at the delivery
   * address) is saved with their details, and the delivery fee is worked out from it exactly.
   */
  function locateForFee(e) {
    const btn = e.currentTarget;
    if (!navigator.geolocation) return trayNote("This phone can't share its location. We'll use your barangay.", 'warn');
    const hadFocus = document.activeElement === btn;
    btn.disabled = true;
    btn.replaceChildren(h('span', { class: 'spinner spinner-sm', 'aria-hidden': 'true' }), h('span', null, 'Finding you…'));
    const done = () => {
      if (S.page !== 'cart') return;
      if (canRender()) renderCurrent();
      else S.pendingRender = true;
      if (hadFocus) $('[data-fk="locate"]')?.focus({ preventScroll: true });
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!S.profile) return done();
        S.profile = { ...S.profile, location: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() } };
        LS.set('sw_profile', S.profile);
        vibrate(12);
        const q = SWDelivery.quote(S.store, S.profile, 'delivery');
        done();
        trayNote(q.tooFar ? `You're about ${q.km} km away: too far for delivery.` : `Got it: ${q.km} km from the store.`, q.tooFar ? 'warn' : 'ok');
      },
      (err) => {
        done();
        trayNote(err && err.code === 1 ? "Location is blocked for this site. We'll use your barangay." : "We couldn't find you just now. We'll use your barangay.", 'warn');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  /**
   * Slide the wing to the end to send the order on Messenger. Keyboard: Enter or Space on the knob.
   * Two lines: `label` and `sub` (the total). Where the slider is too narrow for `label` on one line,
   * `short` takes over ({ label, sub }: "Slide to send" over "on Messenger · ₱1,227").
   */
  function slideToOrder({ label, sub, short, blocked, onConfirm }) {
    const knob = h('button', { class: 'slide-knob', type: 'button', html: DRUMSTICK });
    const fill = h('span', { class: 'slide-fill', 'aria-hidden': 'true' });
    const text = h('span', { class: 'slide-label', 'aria-hidden': 'true' });
    let shown = ['', ''];
    const setText = (main, small) => {
      shown = [main, small || ''];
      text.replaceChildren(h('span', { class: 'sl-main' }, main), small ? h('span', { class: 'sl-sub' }, small) : '');
    };
    let noted = false;
    let main = label;
    let small = sub;
    if (blocked) {
      const [first, ...rest] = blocked.split(' · ');
      setText(first, rest.join(' · '));
    } else setText(label, sub);
    const track = h('div', { class: `slide${blocked ? ' blocked' : ''}${blocked && blocked.includes(' · ') ? ' two' : ''}` }, fill, h('span', { class: 'slide-arrows', 'aria-hidden': 'true' }, icon('arrow'), icon('arrow'), icon('arrow')), text, knob);
    knob.setAttribute('aria-label', blocked ? `${blocked}. Sending is not available.` : `${label} · ${sub}`);
    if (blocked) {
      knob.disabled = true;
      return track;
    }
    // The long label where it fits on one line, else the short one; checked again if the slider's width changes.
    if (short && typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        const out = text.querySelector('.sl-main');
        if (!out || !text.clientWidth) return;
        const cs = getComputedStyle(text);
        const room = text.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const next = textWidth(out, label.toUpperCase()) <= room ? { label, sub } : short;
        if (next.label === main) return;
        const was = [main, small];
        [main, small] = [next.label, next.sub];
        // Only the resting text changes; "Tap again to send" or a note keep their place until they go.
        if (shown[0] === was[0]) setText(main, shown[1] === was[1] ? small : shown[1]);
      }).observe(track);
    }
    // "Tray updated", "All set!": said for a few seconds in place of the slider's second line, so nothing
    // floats over the page and nothing moves. The total comes back afterwards.
    track.showNote = (msg, kind, ms) => {
      if (busy || track.classList.contains('armed')) return;
      noted = true;
      track.classList.add('noted');
      track.classList.toggle('warn', kind === 'warn');
      setText(main, msg);
      clearTimeout(track._noteT);
      track._noteT = setTimeout(() => {
        noted = false;
        track.classList.remove('noted', 'warn');
        if (!busy && !track.classList.contains('armed')) setText(main, small);
      }, ms);
    };

    let startX = 0;
    let dx = 0;
    let max = 0;
    let dragging = false;
    let moved = false;
    let busy = false;
    const PAD = 6;

    const set = (x, animate) => {
      const t = animate ? '' : 'none';
      knob.style.transition = t;
      fill.style.transition = t;
      knob.style.transform = `translateX(${x}px)`;
      fill.style.width = `${x + knob.offsetWidth + PAD * 2}px`;
      text.style.opacity = String(Math.max(0, 1 - (x / (max || 1)) * 1.6));
    };

    const reset = (msg) => {
      busy = false;
      track.classList.remove('sending', 'done');
      dx = 0;
      set(0, true);
      setText(msg || main, small);
      text.style.opacity = '1';
    };

    const confirm = () => {
      if (busy) return;
      busy = true;
      clearTimeout(track._armT);
      track.classList.remove('armed', 'nudge');
      max = track.clientWidth - knob.offsetWidth - PAD * 2;
      dx = max;
      set(max, true);
      track.classList.add('sending');
      setText('Opening Messenger…', '');
      text.style.opacity = '1';
      vibrate(20);
      onConfirm({ reset });
    };

    // A tap without a slide shows how it works; a second tap within 4 seconds also sends
    // (so it works with screen readers and for anyone who can't drag).
    let armed = 0;
    const nudge = () => {
      const since = Date.now() - armed;
      if (since < 4000) {
        // A habitual double tap must not send before "Tap again to send" can be read.
        if (since < 600) {
          track.classList.add('held');
          clearTimeout(track._heldT);
          track._heldT = setTimeout(() => track.classList.remove('held'), 600 - since);
          return;
        }
        armed = 0;
        return confirm();
      }
      armed = Date.now();
      track.classList.remove('nudge');
      void track.offsetWidth;
      track.classList.add('nudge', 'armed');
      setText('Tap again to send', small);
      say('Slide the wing to the right to send your order on Messenger, or tap it again.');
      clearTimeout(track._armT);
      track._armT = setTimeout(() => {
        track.classList.remove('armed');
        if (!busy) setText(main, small);
      }, 4000);
    };

    let pressedAt = 0;
    knob.addEventListener('pointerdown', (e) => {
      pressedAt = Date.now();
      // The second half of a double tap on "View tray" lands here (same band of the screen): ignore it.
      if (isEchoTap(e.clientX, e.clientY)) return;
      if (busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
      dragging = true;
      moved = false;
      max = track.clientWidth - knob.offsetWidth - PAD * 2;
      startX = e.clientX - dx;
      try {
        knob.setPointerCapture(e.pointerId);
      } catch {}
      track.classList.add('dragging');
    });
    knob.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const x = Math.max(0, Math.min(max, e.clientX - startX));
      if (Math.abs(x - dx) > 0 && x > 4) moved = true;
      dx = x;
      set(x);
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('dragging');
      // Where the finger lifts is where "Finish in Messenger" appears: noted as the last tap now, so a
      // second tap there a moment later is ignored (this tap's own click comes after the screen changed).
      if (e && e.type === 'pointerup') S.lastTap = { x: e.clientX, y: e.clientY, t: Date.now(), sig: screenSig(), inTabs: false };
      if (dx >= max * 0.86) return confirm();
      if (!moved) nudge();
      dx = 0;
      set(0, true);
    };
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
    knob.addEventListener('lostpointercapture', end);
    // Keyboard and screen readers: a click with no pointer (detail 0) sends the order.
    // Switch access and other assistive taps send a click without a pointerdown: they get the
    // same two-tap confirm as a plain tap.
    knob.addEventListener('click', (e) => {
      if (e.detail === 0) return confirm();
      if (Date.now() - pressedAt > 1500) nudge();
    });
    return track;
  }

  /** Each whole item ("2 × Sticky Wings (12 pcs)") stays in one piece: lines break only after commas. */
  const glue = (text) =>
    String(text || '')
      .split(', ')
      .map((item) => item.replace(/ /g, '\u00a0'))
      .join(', ');
  const nbsp = (text) => String(text || '').replace(/ /g, '\u00a0');
  /** Street and barangay for the menu: each part between commas stays in one piece (when it is short
   *  enough to fit a line), so the address only ever breaks after a comma. */
  const addressParts = (p) => ({
    street: String(p.street || '')
      .split(/,\s*/)
      .map((x) => x.trim())
      .filter(Boolean),
    barangay: String(p.barangay || '').trim(),
  });
  // A short part stays in one piece; a long one may wrap, but never between a word and its number ("Lot 34").
  const joinAddress = (parts) => parts.map((part) => (part.length <= 18 ? nbsp(part) : part.replace(/(\S+) (\d+\b)/g, '$1\u00a0$2'))).join(', ');
  const addressLine = (p) => {
    const a = addressParts(p);
    return joinAddress([...a.street, a.barangay].filter(Boolean));
  };
  /**
   * Fits the menu's address into two lines by dropping whole parts: first the middle ones ("Purok 2",
   * "Phase 2"), from the end, keeping the house/street part and the barangay; then the barangay.
   * A first part too long for two lines by itself is shortened by whole words (see the end).
   */
  function fitAddress(el, p) {
    if (!el || !p) return;
    const a = addressParts(p);
    const tries = [];
    for (let keep = a.street.length; keep >= 1; keep--) tries.push([...a.street.slice(0, keep), a.barangay].filter(Boolean));
    if (a.barangay && a.street.length) tries.push(a.street.slice(0, 1));
    for (const parts of tries) {
      el.textContent = joinAddress(parts);
      if (el.scrollHeight <= el.clientHeight + 1) return;
    }
    // Even the first part alone is too long ("Unit 4-C Dona Remedios Trinidad Building"): drop whole
    // words from its end until it fits, so it stops after a word and never inside a name.
    const words = (a.street[0] || a.barangay).split(' ');
    for (let n = words.length - 1; n >= 1; n--) {
      el.textContent = `${words.slice(0, n).join(' ').replace(/[,;:\-]+$/, '')}…`;
      if (el.scrollHeight <= el.clientHeight + 1) return;
    }
  }
  /** "2 × Sticky Wings (12 pcs), 1 × Coop Box and 1 more": whole items only, never cut mid-word. */
  const shortSummary = (text, max = 2) => {
    const parts = String(text || '').split(', ');
    return parts.length > max ? `${glue(parts.slice(0, max).join(', '))} and\u00a0${parts.length - max}\u00a0more` : glue(parts.join(', '));
  };

  /** Refill the tray from an earlier order, skipping anything that's sold out or gone. */
  function reorder(lines) {
    const skipped = [];
    const toFix = [];
    let added = 0;
    let gone = 0;
    for (const l of lines || []) {
      const item = findItem(l.itemId);
      const variant = item && item.variants.find((v) => v.id === l.variantId);
      const flavors = (l.flavors || []).map((id) => id && findFlavor(id));
      const name = item ? item.name : 'An item';
      // Only items that are gone or sold out themselves are skipped. A sold-out sauce still comes
      // along, flagged in the tray with "Change sauce".
      if (!item || !variant) {
        skipped.push(`${name} (not on the menu)`);
        gone++;
      } else if (item.soldOut) skipped.push(`${name} (sold out)`);
      else {
        for (const f of flavors) if (!f || f.soldOut) toFix.push((f && f.name) || 'a sauce');
        addToCart({ itemId: item.id, variantId: variant.id, qty: Math.max(1, Math.min(99, Number(l.qty) || 1)), flavors: (l.flavors || []).map((id) => id || 'gone'), note: String(l.note || '').slice(0, 140) });
        added++;
      }
    }
    if (!added) return toast(`Sorry, we can't repeat that order right now: ${skipped.join(', ') || 'nothing to add'}.`, 'bad');
    vibrate(15);
    // One short line that always fits the note's slot above the slider, whatever the item names:
    // counts, not names. The tray itself shows which lines need another sauce (marked, with "Change
    // sauce"), and the slider says what to do about them.
    const fix = new Set(toFix).size;
    const n = skipped.length;
    const one = n === 1 ? `${skipped[0].replace(/ \((not on the menu|sold out)\)$/, '')} is ${gone ? 'gone' : 'sold out'}.` : '';
    const second = n ? one || `Skipped ${n} ${gone ? 'unavailable' : 'sold-out'} items.` : fix ? `${fix === 1 ? '1 sauce is' : `${fix} sauces are`} sold out.` : '';
    trayNote(second ? `Added. ${second}` : 'Your usual is back in the tray!', second ? 'warn' : 'ok');
    location.hash = '#/cart';
  }

  /* ------------------------------------------------------------------ */
  /* Sending the order on Messenger                                      */
  /* ------------------------------------------------------------------ */

  /** Everything the tray and the message need: lines, delivery quote (distance and fee), totals. */
  function orderNow(lines = cartLines()) {
    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    const quote = SWDelivery.quote(S.store, S.profile, S.checkout.orderType);
    return { lines, subtotal, quote, total: subtotal + (quote.fee || 0) };
  }

  /** How the customer pays, in the message's words. */
  function paymentText() {
    const pay = (S.store.payments || []).find((x) => x.id === S.checkout.payment);
    if (!pay) return '';
    if (pay.id === 'cash') return S.checkout.orderType === 'pickup' ? 'Cash at pickup' : 'Cash on delivery';
    if (pay.id === 'gcash') return 'GCash (please send your GCash details)';
    return pay.label;
  }

  /** The message the store receives in Messenger (written by shared/delivery.js, the same for every design). */
  function orderText(o) {
    return SWDelivery.message({
      store: S.store,
      profile: S.profile,
      lines: o.lines.map((l) => ({ qty: l.qty, name: l.item.name, variant: showVariant(l.variant.name) ? l.variant.name : '', flavors: l.flavorList.map((f) => f.name), note: l.note, lineTotal: l.lineTotal })),
      orderType: S.checkout.orderType,
      payment: paymentText(),
      notes: cleanText(S.checkout.notes),
      quote: o.quote,
      subtotal: o.subtotal,
      total: o.total,
      ref: SWDelivery.orderRef(S.checkout.ref),
    });
  }

  /**
   * The slide is done: the order goes to the store's Messenger chat, typed in (and copied, in case
   * Messenger leaves the box empty). Browsers only allow copying and opening Messenger inside the
   * customer's own slide or tap, so all of this runs straight away: nothing is waited for first.
   */
  function sendOrder(ui) {
    if (!S.profile) {
      // Details were removed in another tab: ask for them first, then come back here.
      ui.reset();
      return route(true);
    }
    const o = orderNow();
    // Closed, sold out or offline since the tray was drawn (it can't redraw mid-slide): show why instead.
    if (sendBlock(o)) {
      ui.reset();
      return renderCurrent();
    }
    // One order per slide, even if a slide and a tap land together.
    if (Date.now() - S.sentAt < 1500) return ui.reset();
    S.sentAt = Date.now();
    // One reference per tray, kept until "I sent it" (or the tray is emptied): sending the same tray again
    // replaces its Past-orders entry instead of adding another.
    if (!S.checkout.ref) {
      S.checkout.ref = uid();
      saveCheckout();
    }
    const text = orderText(o);
    const entry = {
      id: S.checkout.ref,
      createdAt: new Date().toISOString(),
      total: o.total,
      orderType: S.checkout.orderType,
      summary: o.lines.map((l) => `${l.qty} × ${l.item.name}${showVariant(l.variant.name) ? ` (${l.variant.name})` : ''}`).join(', '),
      lines: S.cart.map((l) => ({ itemId: l.itemId, variantId: l.variantId, qty: l.qty, flavors: l.flavors, note: l.note })),
      text,
    };
    S.orders = [entry, ...S.orders.filter((x) => x.id !== entry.id)].slice(0, 30);
    LS.set('sw_orders', S.orders);
    const sent = (S.sent = { id: entry.id, text, total: o.total, copied: null });
    vibrate(20);
    // The finish page's entry goes in first: if the browser won't open a new tab, Messenger opens in
    // this one, and the phone's Back button comes back to "Finish in Messenger".
    location.hash = '#/sent';
    // A copy also goes to the store's records (order history on the store page); Messenger opens either way.
    SWDelivery.send(S.store, text, SWDelivery.orderPayload({ ref: S.checkout.ref, cart: S.cart, checkout: S.checkout, profile: S.profile })).then((res) => {
      sent.copied = res.copied;
      if (S.sent === sent && S.paintSent) S.paintSent();
    });
  }

  const lineSig = (lines) => JSON.stringify((lines || []).map((l) => [l.itemId, l.variantId, Number(l.qty), l.flavors || [], l.note || '']));
  /**
   * The order sent from this tray (its Past-orders entry, found by the tray's reference), while the tray
   * still holds what was sent; null otherwise. After a reload it comes back from Past orders.
   */
  function sentOrder() {
    const ref = S.checkout && S.checkout.ref;
    const entry = ref && S.cart.length ? S.orders.find((x) => x.id === ref && x.text) : null;
    if (!entry || lineSig(entry.lines) !== lineSig(S.cart)) return null;
    if (!S.sent || S.sent.id !== entry.id || S.sent.text !== entry.text) S.sent = { id: entry.id, text: entry.text, total: entry.total, copied: null };
    return S.sent;
  }

  /** "I sent it": the tray is emptied for the next order. The order stays in Past orders. */
  function finishOrder() {
    S.cart = [];
    saveCart();
    S.checkout.notes = '';
    delete S.checkout.ref;
    saveCheckout();
    S.sent = null;
    S.removedLine = null;
    S.trayNote = null;
  }

  /* ------------------------------------------------------------------ */
  /* Finish in Messenger                                                 */
  /* ------------------------------------------------------------------ */

  function viewSent() {
    const st = S.store;
    const last = sentOrder();
    if (!last) {
      return h(
        'div',
        { class: 'page' },
        h('header', { class: 'pagehead' }, h('p', { class: 'kicker' }, 'Tray'), h('h1', null, 'Finish in Messenger')),
        h(
          'div',
          { class: 'empty' },
          h('span', { class: 'empty-tray', html: CHAT_ART }),
          h('h2', null, 'Nothing waiting to be sent'),
          h('p', null, 'Your tray is empty. Build a box, then slide to send it on Messenger.'),
          h('a', { class: 'btn btn-honey', href: '#/' }, 'See the menu', icon('next'))
        )
      );
    }
    const pickup = S.checkout.orderType === 'pickup';
    const shownAt = Date.now();

    // Copied or not: said right under the message, and kept up to date.
    const status = h('p', { class: 'sent-status', role: 'status' });
    const paint = () => {
      const failed = last.copied === false;
      status.classList.toggle('warn', failed);
      status.replaceChildren(
        icon(failed ? 'alert' : 'check'),
        h('span', null, failed ? "Copying didn't work on this phone: press and hold the message above to copy it." : 'Your order is also copied. If the message box in Messenger is empty, press and hold it and tap Paste.')
      );
    };
    paint();
    S.paintSent = () => status.isConnected && paint();

    const copy = (e) => {
      const btn = e.currentTarget;
      SWDelivery.copy(last.text).then((ok) => {
        last.copied = ok;
        paint();
        if (ok) flashLabel(btn, 'Copied');
      });
    };
    const open = () =>
      SWDelivery.send(st, last.text).then((res) => {
        last.copied = res.copied;
        paint();
      });
    const done = (e) => {
      // It empties the tray, so it takes no stray taps: for a moment after the page appears (where the
      // slide ended), a pointer tap only shows that it is settling. The keyboard always works.
      if (e.detail && Date.now() - shownAt < 1500) {
        const b = e.currentTarget;
        b.classList.add('tap-held');
        return setTimeout(() => b.classList.remove('tap-held'), 300);
      }
      finishOrder();
      S.menuScroll = 0;
      S.afterRoute = () => toast("Thanks! We'll reply in Messenger.", 'ok');
      replaceRoute('#/');
    };

    const steps = [
      ['Check the message', 'your order is typed in'],
      ['Tap Send', 'it goes straight to the store'],
      ['Wait for our reply', pickup ? 'we confirm the order and the pickup time' : 'we confirm the order, the delivery fee and the time'],
    ];
    return h(
      'div',
      { class: 'page page-sent' },
      h(
        'header',
        { class: 'pagehead' },
        h('p', { class: 'kicker' }, 'Almost done'),
        h('h1', { tabindex: '-1' }, 'Tap Send in Messenger'),
        h('p', { class: 'muted' }, "We opened our Messenger chat with your order typed in. Send it there, and we'll reply to confirm your order and total.")
      ),
      h(
        'div',
        { class: 'stack-lg' },
        h(
          'section',
          { class: 'steps', 'aria-label': 'In Messenger' },
          h('ol', null, steps.map(([title, small], i) => h('li', null, h('span', { class: 'steps-n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'steps-t' }, h('strong', null, title), h('small', null, small)))))
        ),
        h(
          'section',
          { class: 'panel receipt' },
          h('div', { class: 'panel-title' }, h('h2', null, 'Your order'), h('span', { class: 'r-total' }, money(last.total))),
          h('pre', { class: 'msg', tabindex: '0', 'aria-label': 'Your order, as sent to the store' }, last.text)
        ),
        status,
        h(
          'div',
          { class: 'sent-acts' },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: copy }, icon('copy'), 'Copy order'),
          st.messengerUrl ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: open }, icon('messenger'), 'Open Messenger') : null
        )
      ),
      h('div', { class: 'dock' }, h('button', { class: 'btn btn-honey btn-block', type: 'button', onclick: done }, icon('check'), 'I sent it · Start a new order'))
    );
  }

  /* ------------------------------------------------------------------ */
  /* Past orders                                                         */
  /* ------------------------------------------------------------------ */

  /** Orders sent from this phone (kept here only: the store has them in Messenger). */
  function viewOrders() {
    const head = h(
      'header',
      { class: 'pagehead' },
      h('p', { class: 'kicker' }, 'Orders'),
      h('h1', null, 'Past orders'),
      h('p', { class: 'muted' }, 'Orders sent from this phone. The store confirms each one in Messenger.')
    );
    if (!S.orders.length) {
      return h(
        'div',
        { class: 'page' },
        head,
        h(
          'div',
          { class: 'empty' },
          h('span', { class: 'empty-tray', html: CHAT_ART }),
          h('h2', null, 'No orders yet'),
          h('p', null, 'Orders you send on Messenger are kept here, so you can order the same again in one tap.'),
          h('a', { class: 'btn btn-honey', href: '#/' }, 'Build a box', icon('next'))
        )
      );
    }

    const rows = S.orders.map((o, i) => {
      const id = `msg-${i}`;
      const msg = o.text ? h('pre', { class: 'msg', id, tabindex: '0', hidden: true, 'aria-label': 'The message sent to the store' }, o.text) : null;
      const toggle = msg
        ? h(
            'button',
            {
              class: 'btn-link',
              type: 'button',
              'aria-expanded': 'false',
              'aria-controls': id,
              onclick: (e) => {
                const b = e.currentTarget;
                const show = msg.hidden;
                msg.hidden = !show;
                b.setAttribute('aria-expanded', String(show));
                b.textContent = show ? 'Hide the message' : 'See the message';
              },
            },
            'See the message'
          )
        : null;
      const again =
        Array.isArray(o.lines) && o.lines.length
          ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Order again: ${o.summary || 'this order'}`, onclick: () => reorder(o.lines) }, icon('again'), 'Order again')
          : null;
      return h(
        'div',
        { class: 'orow' },
        h('span', { class: 'orow-ic', html: DRUMSTICK }),
        h(
          'div',
          { class: 'orow-main' },
          h('div', { class: 'orow-top' }, h('strong', null, fmtWhen(o.createdAt)), o.total != null ? h('span', { class: 'orow-amt' }, money(o.total)) : null),
          h('span', { class: 'orow-pill' }, h('span', { class: 'pill tag' }, o.orderType === 'pickup' ? 'Pickup' : 'Delivery')),
          o.summary ? h('span', { class: 'orow-sum' }, shortSummary(o.summary)) : null,
          again || toggle ? h('div', { class: 'orow-acts' }, again, toggle) : null,
          msg
        )
      );
    });

    return h('div', { class: 'page' }, head, h('section', { class: 'panel flush orows' }, rows));
  }

  /* ------------------------------------------------------------------ */
  /* Start-up                                                            */
  /* ------------------------------------------------------------------ */

  async function loadBootstrap() {
    const data = await api('/api/bootstrap');
    S.store = data.store;
    S.menu = data.menu;
    ensureCheckoutDefaults();
  }

  async function refreshBootstrap(forceRender) {
    const before = JSON.stringify([S.store, S.menu]);
    try {
      await loadBootstrap();
    } catch {
      return;
    }
    const changed = before !== JSON.stringify([S.store, S.menu]);
    // Never mid-typing, mid-drag or under a dialog: it waits for the next quiet moment instead.
    if (changed || forceRender) softRender();
  }

  function showBootError(err) {
    // The menu didn't load, so the store details come from the page itself.
    const d = document.body.dataset;
    const phone = (S.store && S.store.phone) || d.phone;
    const messenger = (S.store && S.store.messengerUrl) || d.messenger;
    $('#app').replaceChildren(
      h(
        'div',
        { class: 'boot' },
        h('span', { class: `boot-ic${err.offline ? '' : ' warn'}` }, icon(err.offline ? 'wifi' : 'alert')),
        h('h1', null, err.offline ? "You're offline" : 'The menu did not load'),
        h('p', null, err.offline ? err.message : `${err.message} You can still order by message or phone.`),
        h('button', { class: 'btn btn-honey', type: 'button', onclick: start }, 'Try again'),
        phone || messenger
          ? h(
              'div',
              { class: 'btn-row' },
              messenger ? h('a', { class: 'btn btn-ghost', href: messenger, target: '_blank', rel: 'noopener' }, icon('messenger'), 'Message us') : null,
              phone ? h('a', { class: 'btn btn-ghost', href: telHref(phone) }, icon('phone'), 'Call us') : null
            )
          : null
      )
    );
  }

  async function start() {
    // Each screen sets its own scroll (the menu where you left it, the rest at the top); the
    // browser's own restoring on Back would race with that.
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    if (!document.getElementById('sw-defs')) document.body.prepend(h('div', { id: 'sw-defs', html: DEFS }));
    try {
      await loadBootstrap();
    } catch (err) {
      showBootError(err);
      return;
    }
    if (!S.started) {
      S.started = true;
      // Keep our place in the history stack across a reload.
      const st0 = history.state;
      S.depth = st0 && typeof st0.depth === 'number' ? st0.depth : 0;
      S.prevHash = (st0 && st0.prev) || null;
      setEntry(location.hash || '#/');
      window.addEventListener('hashchange', () => {
        if (history.state && typeof history.state.depth === 'number') {
          S.depth = history.state.depth;
          S.prevHash = history.state.prev || null;
        } else {
          S.depth += 1;
          S.prevHash = S.hash;
          setEntry(location.hash);
        }
        route();
      });
      guardTaps();
      // A link to the screen right underneath (usually "back to the menu") steps back instead of
      // stacking a new copy, so the phone's Back button doesn't walk through the same screens twice.
      document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest && e.target.closest('a[href^="#"]');
        if (!a || a.target) return;
        const to = normHash(a.getAttribute('href'));
        if (to === normHash(location.hash)) {
          // Tapping the tab you're on scrolls back to the top.
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: S.reduced ? 'auto' : 'smooth' });
          return;
        }
        if (S.depth > 0 && S.prevHash != null && normHash(S.prevHash) === to) {
          e.preventDefault();
          histBack();
        }
      });
      window.addEventListener('offline', () => setOffline(true));
      window.addEventListener('online', () => {
        setOffline(false);
        refreshBootstrap();
      });
      if (navigator.onLine === false) setOffline(true);
      // Arrow keys move between options in a radio group, like native radio buttons.
      document.addEventListener('keydown', (e) => {
        const r = e.target.closest && e.target.closest('[role=radio]');
        if (!r || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
        const group = r.closest('[role=radiogroup]');
        if (!group) return;
        const radios = [...group.querySelectorAll('[role=radio]:not(:disabled)')];
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const nextRadio = radios[(radios.indexOf(r) + step + radios.length) % radios.length];
        e.preventDefault();
        nextRadio.focus();
        nextRadio.click();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (S.wheel) S.wheel.dismiss();
        else if (S.sheet) S.sheet.onClose();
      });
      document.addEventListener('focusin', syncTyping);
      document.addEventListener('focusout', () => {
        setTimeout(() => {
          syncTyping();
          flushRender();
        }, 450);
      });
      if (window.visualViewport) window.visualViewport.addEventListener('resize', syncTyping);
      // A redraw that had to wait (typing, a drag, a dialog) happens once things are quiet again.
      setInterval(flushRender, 1500);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        refreshBootstrap();
      });
      setInterval(() => document.visibilityState === 'visible' && refreshBootstrap(), 120000);
    }
    route(true);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  start();
})();
