'use strict';

/* Sticky Wings PH ordering app (customer side), "Honey Drip" design. No framework, no build step.
   Orders are not placed or stored on the server: the checkout works out the delivery fee and total
   (window.SWDelivery, /shared/delivery.js) and opens the store's Messenger chat with the whole order
   written in the message. The store confirms it there. Past orders are kept on this phone only. */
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

  const ICONS = {
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    arrow: '<path d="M9 5l7 7-7 7"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l-2-6H9M13 11l2-4h3M15 17l3-6"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    chat: '<path d="M12 3C7 3 3 6.7 3 11.2c0 2.5 1.2 4.6 3 6.1V21l3.4-1.9c.8.2 1.7.3 2.6.3 5 0 9-3.7 9-8.2S17 3 12 3z"/><path d="M7.5 13l3-3 2.5 2 3.5-3.5"/>',
    share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M7 10H5v11h14V10h-2"/>',
    addsq: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    phoneapp: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    flame: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 1 1 1.5 2 1.5 3 1-2 1.5-5 1.5-8z"/>',
    checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    xc: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    fb: '<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v2H7v4h3v7h4v-7h3l1-4h-4V8z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    shuffle: '<path d="M3 7h3c2.2 0 3.4 1.2 4.6 3.2l2.8 4.6C14.6 16.8 15.8 18 18 18h3M3 18h3c1.3 0 2.2-.4 3-1.2M14.9 8.2C15.8 7.4 16.7 7 18 7h3"/><path d="M18 4l3 3-3 3M18 15l3 3-3 3"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>',
    wallet: '<path d="M3 8h15a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z"/><path d="M3 8V7a3 3 0 0 1 3-3h10v4"/><circle cx="16.5" cy="14" r="1.1"/>',
    wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1"/>',
  };

  function icon(name) {
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return t.content.firstChild;
  }

  /* Placeholder artwork for items without a photo. */
  const DRUMSTICK =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(33 32) rotate(-45) scale(.165)" fill="currentColor"><path d="M-100 -70A100 100 0 0 1 100 -70C100 0 40 40 24 78H-24C-40 40 -100 0 -100 -70Z"/><g opacity=".85"><rect x="-17" y="55" width="34" height="92" rx="10"/><circle cx="-21" cy="150" r="27"/><circle cx="21" cy="150" r="27"/></g></g></svg>';
  const GLYPHS = {
    wings: DRUMSTICK,
    bites:
      '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><rect x="10" y="30" width="22" height="18" rx="9" transform="rotate(-12 21 39)"/><rect x="32" y="32" width="22" height="18" rx="9" transform="rotate(10 43 41)"/><rect x="20" y="14" width="22" height="18" rx="9" transform="rotate(4 31 23)"/></svg>',
    'rice-bowls':
      '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><path d="M14 30c1-9 9-15 18-15s17 6 18 15z" opacity=".85"/><path d="M8 32h48c0 11-8 20-18 21v3H26v-3C16 52 8 43 8 32z"/></svg>',
  };
  const glyphFor = (categoryId) => GLYPHS[categoryId] || DRUMSTICK;

  /* Motion + haptics. The playful extras are skipped when the phone asks for reduced motion. */
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => REDUCED.matches;
  function buzz(pattern = 12) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {}
  }
  function shuffled(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const rgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  /** Mix a #hex color with white (amount > 0) or black (amount < 0). */
  function shade(hex, amount) {
    const mix = (c) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
    return `rgb(${rgb(hex).map(mix).join(', ')})`;
  }
  const isLight = (hex) => {
    const [r, g, b] = rgb(hex);
    return (r * 299 + g * 587 + b * 114) / 1000 > 170;
  };
  const HEAT = ['', 'mild', 'spicy', 'very spicy'];

  const uid = () =>
    (self.crypto && crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  const S = {
    store: null,
    menu: null,
    profile: LS.get('sw_profile', null),
    cart: LS.get('sw_cart', []),
    orders: LS.get('sw_orders', []),
    checkout: LS.get('sw_checkout', { orderType: 'delivery', payment: 'cash', notes: '' }),
    page: null,
    pageKey: null,
    pageArg: '',
    menuScroll: 0,
    sheet: null,
    deferredPrompt: null,
    depth: 0,
    trail: [],
    offline: false,
    // The order just sent on Messenger: { id, text, total, copied } for the "Finish in Messenger" page.
    sent: null,
  };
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

  const FIELDS = ['name', 'phone', 'street', 'barangay', 'city', 'landmark'];
  const PH_MOBILE = /^(?:\+?63|0)?9\d{9}$/;

  const money = (n) =>
    `${(S.store && S.store.currencySymbol) || '₱'}${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  }
  function fmtWhen(iso) {
    const d = new Date(iso);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    return `${sameDay ? 'Today' : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}, ${fmtTime(iso)}`;
  }
  const telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
  const shortAddress = (p) => [p.street, p.barangay, p.city].filter(Boolean).join(', ');
  const firstName = (p) => (p && p.name ? p.name.split(' ')[0] : '');
  const showVariant = (name) => name && name !== 'Regular';

  function greeting() {
    const hr = new Date().getHours();
    if (hr >= 5 && hr < 11) return ['Good morning', "Wings for breakfast? We won't judge."];
    if (hr >= 11 && hr < 14) return ['Lunch time', 'What are you craving today?'];
    if (hr >= 14 && hr < 17) return ['Merienda time', 'Something sticky for the afternoon?'];
    if (hr >= 17 && hr < 21) return ['Good evening', 'Dinner tastes better with wings.'];
    return ['Hey night owl', 'Late-night cravings? We got you.'];
  }

  function formatPhone(raw) {
    const digits = raw.replace(/[^\d]/g, '');
    const local = digits.startsWith('63') ? `0${digits.slice(2)}` : digits.startsWith('9') ? `0${digits}` : digits;
    return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : raw;
  }

  let probing = null;
  function probeConnection() {
    probing =
      probing ||
      fetch('/api/bootstrap', { cache: 'no-store' })
        .then((res) => setOffline(!!res.headers.get('X-Offline')))
        .catch(() => setOffline(true))
        .finally(() => (probing = null));
    return probing;
  }

  async function api(url, opts = {}) {
    let res;
    try {
      res = await fetch(url, {
        method: opts.method || 'GET',
        headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      // One failed request on a working connection shouldn't block ordering: check before calling it offline.
      if (navigator.onLine === false) setOffline(true);
      else probeConnection();
      const err = new Error("We can't reach Sticky Wings right now. Check your internet connection and try again.");
      err.offline = true;
      throw err;
    }
    // The service worker marks answers that came from its saved copy because the phone is offline.
    if (res.headers.get('X-Offline')) setOffline(true);
    else if (S.offline && navigator.onLine !== false) setOffline(false);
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
  /* Menu + cart logic                                                   */
  /* ------------------------------------------------------------------ */

  function findItem(id) {
    for (const cat of S.menu.categories) {
      for (const item of cat.items) if (item.id === id) return { ...item, categoryId: cat.id };
    }
    return null;
  }
  const findFlavor = (id) => S.menu.flavors.find((f) => f.id === id);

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
      if (!item || !variant) problem = 'No longer on the menu';
      else if (item.soldOut) problem = 'Sold out right now';
      else if (flavors.some((f) => !f)) problem = 'A flavor is no longer available';
      else if (flavors.some((f) => f.soldOut)) problem = `${flavors.find((f) => f.soldOut).name} is sold out`;
      return {
        ...line,
        // Only a sold-out flavor can be fixed by choosing again; a missing or sold-out item can only be removed.
        fixable: !!problem && !!item && !!variant && !item.soldOut && flavors.every(Boolean),
        item,
        variant,
        flavorNames: flavors.filter(Boolean).map((f) => f.name),
        problem,
        lineTotal: problem ? 0 : variant.price * line.qty,
      };
    });
  }
  const cartCount = () => S.cart.reduce((sum, l) => sum + l.qty, 0);
  const cartSubtotal = () => cartLines().reduce((sum, l) => sum + l.lineTotal, 0);

  function saveCart() {
    LS.set('sw_cart', S.cart);
    updateCartBar();
  }
  function saveCheckout() {
    LS.set('sw_checkout', S.checkout);
  }

  const lineKey = (line) => [line.itemId, line.variantId, [...line.flavors].sort().join(','), line.note].join('|');

  /** Adds a line, or more of the same line. `at` puts a new line at that spot (used when a line is edited). */
  function addToCart(line, at = -1) {
    const key = lineKey(line);
    const existing = S.cart.find((l) => l.key === key);
    if (existing) existing.qty = Math.min(99, existing.qty + line.qty);
    else if (at > -1) S.cart.splice(at, 0, { ...line, key });
    else S.cart.push({ ...line, key });
    saveCart();
  }

  /** "1 × A, 1 × B, 1 × C + 2 more": short enough to show in full. */
  const shortSummary = (text) => {
    const parts = String(text)
      .split(', ')
      .map((part) => part.replace(/ /g, '\u00a0'));
    return parts.length > 3 ? `${parts.slice(0, 3).join(', ')}\u00a0+\u00a0${parts.length - 3}\u00a0more` : parts.join(', ');
  };

  /** Put a past order back in the cart, skipping anything that's sold out or gone, then go to checkout. */
  function orderAgain(lines, row) {
    let added = 0;
    const leftOut = new Set();
    const toSwap = new Set();
    for (const l of lines || []) {
      const item = findItem(l.itemId);
      const variant = item && item.variants.find((v) => v.id === l.variantId);
      const flavors = (l.flavors || []).map((id) => id && findFlavor(id));
      if (!item || !variant || flavors.some((f) => !f) || item.soldOut) leftOut.add(item ? item.name : 'one item');
      else {
        // A sold-out flavor doesn't lose the whole item: it goes in the cart, marked, with "Change flavor".
        flavors.filter((f) => f.soldOut).forEach((f) => toSwap.add(f.name));
        addToCart({ itemId: item.id, variantId: variant.id, qty: Math.max(1, Math.min(99, l.qty || 1)), flavors: flavors.map((f) => f.id), note: l.note || '' });
        added += 1;
      }
    }
    buzz(15);
    // Names stay whole: "Beef Tapa Rice Bowl" never breaks across two lines.
    const whole = (text) => text.replace(/ /g, '\u00a0');
    const list = (set) => [...set].map(whole).join(', ').replace(/, ([^,]*)$/, ' and $1');
    if (!added) {
      const sorry = leftOut.size === 1 ? `Sorry, ${list(leftOut)} is not available right now.` : 'Sorry, nothing from that order is available right now.';
      if (!row) return toast(sorry);
      const old = row.querySelector('.again-msg');
      const msg = h('p', { class: 'again-msg', role: 'alert' }, icon('alert'), h('span', null, sorry));
      return old ? old.replaceWith(msg) : row.append(msg);
    }
    if (leftOut.size) S.cartNote = `Added to your cart. Left out: ${list(leftOut)} (${whole('not available')}).`;
    else if (toSwap.size) S.cartNote = `Added to your cart. ${list(toSwap)} ${toSwap.size > 1 ? 'are' : 'is'} sold out: ${whole('pick another flavor.')}`;
    else toast('Your usual is back in the cart!');
    location.hash = '#/cart';
  }

  function ensureCheckoutDefaults() {
    const st = S.store;
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes && st.orderTypes[t]);
    if (!types.includes(S.checkout.orderType)) S.checkout.orderType = types[0] || 'delivery';
    const pays = (st.payments || []).map((p) => p.id);
    if (!pays.includes(S.checkout.payment)) S.checkout.payment = pays[0];
  }

  /* ------------------------------------------------------------------ */
  /* Sending the order on Messenger                                      */
  /* ------------------------------------------------------------------ */

  /** Everything the checkout and the message need: lines, the delivery quote (distance and fee) and totals. */
  function orderNow() {
    const lines = cartLines();
    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    const quote = SWDelivery.quote(S.store, S.profile, S.checkout.orderType);
    return { lines, subtotal, quote, total: subtotal + (quote.fee || 0) };
  }

  function paymentText() {
    const pay = (S.store.payments || []).find((p) => p.id === S.checkout.payment);
    if (!pay) return '';
    if (pay.id === 'cash') return S.checkout.orderType === 'pickup' ? 'Cash at pickup' : 'Cash on delivery';
    if (pay.id === 'gcash') return 'GCash (please send your GCash details)';
    return pay.label;
  }

  /** The message the store receives in Messenger. */
  function orderMessage(o) {
    return SWDelivery.message({
      store: S.store,
      profile: S.profile,
      lines: o.lines.map((l) => ({ qty: l.qty, name: l.item.name, variant: showVariant(l.variant.name) ? l.variant.name : '', flavors: l.flavorNames, note: l.note, lineTotal: l.lineTotal })),
      orderType: S.checkout.orderType,
      payment: paymentText(),
      notes: (S.checkout.notes || '').trim(),
      quote: o.quote,
      subtotal: o.subtotal,
      total: o.total,
      ref: SWDelivery.orderRef(S.checkout.ref),
    });
  }

  /**
   * "Send order on Messenger": keep the order in Past orders, save a copy in the store's records, copy it,
   * open the store's Messenger chat with it written in, then show how to finish. Browsers only allow copying
   * and opening a new tab inside the tap, so nothing is awaited before SWDelivery.send.
   */
  function sendOrder() {
    if (!S.profile) return route(true);
    // The second half of a double tap (or a held-down Enter) sends nothing more.
    if (Date.now() - (S.sendAt || 0) < 1000) return;
    S.sendAt = Date.now();
    const o = orderNow();
    // One id per cart, however many times it is sent: sending it again replaces its Past-orders entry.
    if (!S.checkout.ref) {
      S.checkout.ref = uid();
      saveCheckout();
    }
    const text = orderMessage(o);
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
    buzz([20, 60, 30]);
    // A copy also goes to the store's records (order history on the store page); Messenger opens either way.
    SWDelivery.send(S.store, text, SWDelivery.orderPayload({ ref: S.checkout.ref, cart: S.cart, checkout: S.checkout, profile: S.profile })).then((res) => {
      sent.copied = res.copied;
      paintCopied();
    });
    location.hash = '#/sent';
  }

  /** After the customer has sent it: an empty cart for the next order. The order stays in Past orders. */
  function finishOrder() {
    S.cart = [];
    saveCart();
    S.checkout.notes = '';
    delete S.checkout.ref;
    saveCheckout();
    S.sent = null;
  }

  /* ------------------------------------------------------------------ */
  /* "Add to Home Screen"                                                */
  /* ------------------------------------------------------------------ */

  const UA = navigator.userAgent;
  const IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\//i.test(UA);
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  function installMode() {
    if (isStandalone()) return null;
    if (S.deferredPrompt) return 'prompt';
    if (IN_APP) return 'inapp';
    if (IS_IOS) return 'ios';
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

  function installCard() {
    const mode = installMode();
    if (!mode || LS.get('sw_install_hide_until', 0) > Date.now()) return null;
    const text = {
      prompt: 'Order in one tap next time.',
      ios: 'Order in one tap next time.',
      inapp: 'Open this page in Chrome or Safari first.',
    }[mode];
    return h(
      'div',
      { class: 'install-card' },
      h('img', { src: '/icons/icon-192.png', alt: '', width: 46, height: 46 }),
      h('div', { class: 'install-text' }, h('strong', null, 'Add to Home Screen'), h('span', null, text)),
      h(
        'div',
        { class: 'install-actions' },
        h('button', { class: 'btn btn-honey btn-sm', type: 'button', onclick: doInstall }, mode === 'prompt' ? 'Add' : 'How?'),
        h(
          'button',
          {
            class: 'icon-btn icon-btn-sm on-light install-hide',
            type: 'button',
            'aria-label': 'Hide',
            onclick: () => {
              LS.set('sw_install_hide_until', Date.now() + 7 * 24 * 60 * 60 * 1000);
              refreshInstallSlot();
            },
          },
          icon('x')
        )
      )
    );
  }

  function refreshInstallSlot() {
    const slot = $('#install-slot');
    if (slot) slot.replaceChildren(installCard() || '');
  }

  function openInstallSheet() {
    const mode = installMode() || (isStandalone() ? 'done' : 'manual');
    let content;
    if (mode === 'prompt') {
      content = [h('p', null, 'Tap the button below, then confirm.')];
    } else if (mode === 'ios') {
      content = [
        h(
          'ol',
          { class: 'how-steps' },
          h('li', null, h('span', null, 'In Safari, tap ', h('strong', null, 'Share'), ' ', icon('share'), '. No Share button? Tap ', h('strong', null, '⋯'), ' first, then ', h('strong', null, 'Share'), '.')),
          h('li', null, h('span', null, 'Scroll down and tap ', h('strong', null, 'Add to Home\u00a0Screen'), '\u00a0', icon('addsq'), '.')),
          h('li', null, h('span', null, 'Tap ', h('strong', null, 'Add'), '. Sticky Wings now opens like an app.'))
        ),
      ];
    } else if (mode === 'inapp') {
      content = [
        h('p', { class: 'muted' }, "You're inside Facebook or Messenger, which can't add apps to your home screen."),
        h(
          'ol',
          { class: 'how-steps' },
          h('li', null, h('span', null, 'Tap the ', h('strong', null, '⋯'), ' menu (top or bottom right of this screen).')),
          h('li', null, h('span', null, 'Choose ', h('strong', null, IS_IOS ? 'Open in Safari' : 'Open in Chrome'), ' (it may say "Open in external browser").')),
          IS_IOS
            ? h('li', null, h('span', null, 'In Safari, tap ', h('strong', null, 'Share'), ' ', icon('share'), ' (or ', h('strong', null, '⋯'), ' then Share), then ', h('strong', null, 'Add to Home Screen'), ' ', icon('addsq'), '.'))
            : h('li', null, h('span', null, 'In Chrome, tap ', h('strong', null, '⋮'), ' then ', h('strong', null, 'Add to Home screen'), ' or ', h('strong', null, 'Install app'), '.'))
        ),
      ];
    } else if (mode === 'done') {
      content = [h('p', null, "You're already using the home screen app. Nice!")];
    } else {
      content = [
        h(
          'ol',
          { class: 'how-steps' },
          h('li', null, h('span', null, 'Open your browser menu (', h('strong', null, '⋮'), ' or ', h('strong', null, '⋯'), ').')),
          h('li', null, h('span', null, 'Tap ', h('strong', null, 'Install app'), ' or ', h('strong', null, 'Add to Home screen'), '.')),
          h('li', null, h('span', null, 'Confirm. Sticky Wings now opens like an app.'))
        ),
      ];
    }

    const footer =
      mode === 'prompt'
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { back(); doInstall(); } }, 'Add to Home Screen')
        : mode === 'inapp'
          ? h(
              'button',
              {
                class: 'btn btn-dark',
                type: 'button',
                onclick: () => {
                  copyText(`${location.origin}/`).then((ok) => toast(ok ? 'Link copied. Paste it in Chrome or Safari.' : location.origin));
                },
              },
              icon('copy'),
              'Copy link'
            )
          : h('button', { class: 'btn btn-dark', type: 'button', onclick: () => back() }, 'Got it');

    openSheet({ title: 'Add to Home Screen', content: h('div', { class: 'stack' }, content), footer, onClose: () => back() });
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  function parseRoute() {
    const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
    return { name: name || 'menu', arg: decodeURIComponent(arg || '') };
  }

  function back(fallback = '#/') {
    if (S.depth > 0) history.back();
    else replaceRoute(fallback);
  }

  /** Back to the menu: step back in history if the menu is underneath, otherwise swap this screen for it. */
  function goMenu(e) {
    if (e) e.preventDefault();
    for (let d = S.depth - 1; d >= 0; d--) {
      if (S.trail[d] === 'menu') return history.go(d - S.depth);
    }
    replaceRoute('#/');
  }

  /** Swap the current screen without adding a history entry (so Back skips it). */
  function replaceRoute(hash) {
    history.replaceState({ depth: S.depth }, '', hash);
    route();
  }

  const VIEWS = { menu: viewMenu, cart: viewCart, details: viewDetails, sent: viewSent, orders: viewOrders, profile: viewProfile };

  function mount(el) {
    $('#app').replaceChildren(el);
    if (S.page === 'menu') {
      setupScrollSpy();
      const nav = $('.chips');
      if (nav) nav.addEventListener('scroll', paintChips, { passive: true });
      paintChips();
    }
  }

  function route(force) {
    if (!S.menu) return;
    let r = parseRoute();
    // Orders used to be tracked here: an old link to an order (#/order/<id>) opens Past orders instead.
    if (r.name === 'order') {
      history.replaceState({ depth: S.depth }, '', '#/orders');
      r = parseRoute();
    }

    const overlay = r.name === 'item' || r.name === 'install';
    // However the chooser was closed (X, Back, a link), its picks and any "editing this cart line" marker go with it.
    if (r.name !== 'item') SS.remove('sw_pick');
    // "Edit" on a cart line opens the chooser over the checkout page it was called from.
    // The home-screen help does the same from any page.
    const overCart = !!S.page && ((r.name === 'item' && S.page === 'cart' && !!(SS.get('sw_pick') || {}).editKey) || r.name === 'install');
    let pageName = overCart ? S.page : overlay ? 'menu' : VIEWS[r.name] ? r.name : 'menu';
    // Name, number and address are required before ordering: checkout asks for them first.
    if (pageName === 'cart' && !S.profile && S.cart.length) pageName = 'details';
    const key = overCart ? S.pageKey : overlay ? 'menu:menu:' : `${pageName}:${r.name}:${r.arg}`;
    S.trail[S.depth] = overlay ? 'overlay' : pageName;
    S.trail.length = S.depth + 1;

    if (force || key !== S.pageKey) {
      if (S.page === 'menu') S.menuScroll = window.scrollY;
      const draft = SS.get('sw_details_draft');
      let unsaved = false;
      // A first-time customer's half-typed details are kept while they look around (there is nothing saved to fall back on).
      // An edit of saved details that was abandoned is dropped, and we say so.
      if (draft && draft.page !== key && S.profile) {
        const same = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
        unsaved = S.page === 'profile' && FIELDS.some((k) => !same(draft[k], S.profile[k]));
        SS.remove('sw_details_draft');
      }
      if (pageName !== 'cart') S.undo = null;
      if (pageName !== 'cart' && pageName !== 'details') S.cartNote = '';
      closeSheet(true);
      // A message from the previous screen shouldn't cover the new one.
      const t = $('#toast');
      if (t && Date.now() - (S.toastAt || 0) > 400) t.classList.remove('show');
      S.page = pageName;
      S.pageKey = key;
      S.pageArg = r.arg;
      mount(VIEWS[pageName](r.arg));
      armGuard();
      placeToast();
      // The second half of a double-click can land on the new page: for a moment nothing on it can be
      // selected, and anything that was is cleared now and again once the moment has passed.
      const clearSelection = () => {
        const picked = window.getSelection && window.getSelection();
        if (picked && picked.rangeCount && !picked.isCollapsed) picked.removeAllRanges();
      };
      clearSelection();
      document.body.classList.add('settling');
      clearTimeout(S.settleTimer);
      S.settleTimer = setTimeout(() => {
        document.body.classList.remove('settling');
        clearSelection();
      }, 500);
      if (unsaved) toast('Your changes were not saved.');
      window.scrollTo(0, pageName === 'menu' ? S.menuScroll : 0);
      document.body.classList.toggle('scrolled', window.scrollY > 8);
    } else if (!overlay) {
      const hadSheet = !!S.sheet;
      if (hadSheet && S.sheet.editKey && !S.focusAfter) S.focusAfter = `edit-${S.sheet.editKey}`;
      closeSheet(false, hadSheet && S.page === 'cart');
      // Back on the checkout page after editing a line: show the cart as it is now.
      if (hadSheet && S.page === 'cart') renderCurrent();
      placeToast();
    }
    // Back from editing a cart line: keyboard focus returns to that line.
    if (S.focusAfter && r.name !== 'item') {
      const k = S.focusAfter;
      S.focusAfter = null;
      const target = document.querySelector(`[data-key="${CSS.escape(k)}"]`) || document.querySelector(`[data-key="${CSS.escape(k.replace(/^edit-/, 'fix-'))}"]`);
      if (target) target.focus({ preventScroll: true });
    }

    if (r.name === 'item') openItemSheet(r.arg);
    else if (r.name === 'install') openInstallSheet();
    updateCartBar();
  }

  function renderCurrent() {
    if (!S.page) return;
    const y = window.scrollY;
    const key = focusKey();
    mount(VIEWS[S.page](S.pageArg));
    window.scrollTo(0, y);
    refocus(key);
    updateCartBar();
  }

  /* Controls that redraw their screen carry a data-key, so keyboard and screen-reader focus can come back to them. */
  function focusKey() {
    const el = document.activeElement;
    return el && el.dataset && el.dataset.key ? el.dataset.key : null;
  }
  function refocus(key, root = document) {
    if (!key) return;
    const el = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (el) el.focus({ preventScroll: true });
  }

  /** Arrow keys move between options in a radio group, like native radio buttons. */
  function radioKeys(e) {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!dir || !e.target.closest) return;
    const current = e.target.closest('[role="radio"]');
    const group = current && current.closest('[role="radiogroup"]');
    if (!group) return;
    const radios = [...group.querySelectorAll('[role="radio"]:not(:disabled)')];
    const next = radios[(radios.indexOf(current) + dir + radios.length) % radios.length];
    e.preventDefault();
    next.focus();
    next.click();
  }

  /** A small bar while the phone is offline. */
  function setOffline(off) {
    const was = S.offline;
    S.offline = off;
    if (was !== off && S.page === 'cart' && !S.sheet) setTimeout(renderCurrent);
    let bar = $('#offline-bar');
    document.body.classList.toggle('is-offline', off);
    if (!off) {
      clearInterval(S.offlineTimer);
      S.offlineTimer = null;
      if (bar) bar.remove();
      return;
    }
    // A failed request can mark us offline while the phone still has signal: keep checking quietly.
    if (!S.offlineTimer) S.offlineTimer = setInterval(() => navigator.onLine !== false && refreshBootstrap(), 8000);
    if (!bar) {
      // A strip across the top that pushes the page down, so it never covers a heading.
      bar = h('div', { id: 'offline-bar', class: 'offline-bar', role: 'status' }, icon('wifi'), h('span', null, "You're offline · we'll keep trying"));
      document.body.prepend(bar);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shared UI pieces                                                    */
  /* ------------------------------------------------------------------ */

  /** A short message. `action` adds one button to it, e.g. { label: 'Undo', run() {…} }. */
  function toast(message, kind = '', action = null) {
    let el = $('#toast');
    if (!el) {
      el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite', onclick: () => el.classList.remove('show') });
      document.body.append(el);
      // A message with a button waits while a pointer or keyboard focus is on it.
      const hold = () => clearTimeout(S.toastTimer);
      const release = () => {
        clearTimeout(S.toastTimer);
        S.toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
      };
      el.addEventListener('pointerenter', hold);
      el.addEventListener('focusin', hold);
      el.addEventListener('pointerleave', release);
      el.addEventListener('focusout', release);
    }
    const parts = [h('span', null, message)];
    if (action) {
      parts.push(
        h(
          'button',
          {
            type: 'button',
            onclick: (e) => {
              e.stopPropagation();
              el.classList.remove('show');
              action.run();
            },
          },
          action.label
        )
      );
    }
    el.replaceChildren(...parts);
    if (action && action.focus) setTimeout(() => parts[1].isConnected && parts[1].focus({ preventScroll: true }));
    el.className = `toast show ${kind}${action ? ' has-action' : ''}`;
    placeToast(el);
    S.toastAt = Date.now();
    // Long messages stay up long enough to read; a tap dismisses any of them.
    const life = action ? 8000 : Math.min(7000, 2600 + message.length * 45);
    const hideLater = (ms) => {
      clearTimeout(S.toastTimer);
      S.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
    };
    hideLater(life);
  }

  /** A toast sits just above whatever bar is at the bottom of the screen, so it never covers a heading or a button. */
  function placeToast(el = $('#toast')) {
    if (!el) return;
    const vh = window.innerHeight;
    let top = vh;
    const bar = S.sheet ? S.sheet.querySelector('.sheet-foot') : $('.page-foot');
    if (bar) top = bar.getBoundingClientRect().top;
    // The cart bar may still be sliding in, so use where it ends up.
    else if (cartCount() > 0 && S.page === 'menu' && S.cartbar) top = vh - S.cartbar.offsetHeight - 16;
    el.style.bottom = top < vh ? `${Math.round(vh - top + 12)}px` : '';
  }

  /** Say something to screen readers without showing a toast. */
  function announce(message) {
    let el = $('#sr-live');
    if (!el) {
      el = h('div', { id: 'sr-live', class: 'sr-only', 'aria-live': 'polite' });
      document.body.append(el);
    }
    el.textContent = '';
    setTimeout(() => (el.textContent = message), 60);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  function setInert(on) {
    const app = $('#app');
    if (app) app.inert = on;
    if (S.cartbar) S.cartbar.inert = on;
  }

  function openSheet({ title, content, footer, onClose, returnKey }) {
    const returnTo = S.sheet ? S.sheet.returnTo : document.activeElement;
    closeSheet(true, true);
    // Close once: a second tap on the X or the backdrop while it is going away must not step back again.
    let closing = false;
    const close = () => {
      if (closing) return;
      closing = true;
      onClose();
    };
    const heading = h('h2', { tabindex: '-1' }, title);
    const grab = h('div', { class: 'sheet-grab', 'aria-hidden': 'true' });
    const head = h(
      'div',
      { class: 'sheet-head' },
      heading,
      h('button', { class: 'icon-btn on-light', type: 'button', 'aria-label': 'Close', onclick: close }, icon('x'))
    );
    const sheet = h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      grab,
      head,
      h('div', { class: 'sheet-body' }, content),
      footer ? h('div', { class: 'sheet-foot' }, footer) : null
    );
    const wrap = h('div', { class: 'sheet-wrap' }, h('div', { class: 'sheet-backdrop', onclick: close }), sheet);
    wrap.onClose = close;
    wrap.markClosing = () => (closing = true);
    wrap.returnTo = returnTo;
    wrap.returnKey = returnKey;
    const t = $('#toast');
    if (t) t.classList.remove('show');
    document.body.append(wrap);
    armGuard(500);
    document.body.classList.add('no-scroll');
    setInert(true);
    dragToClose(sheet, [grab, head], close);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        wrap.classList.add('open');
        heading.focus({ preventScroll: true });
      })
    );
    S.sheet = wrap;
  }

  /** "Are you sure?" in the app's own sheet instead of the browser's box. */
  function confirmSheet({ title, text, confirmLabel, onConfirm }) {
    // Its own step in the phone's history: Back closes just this sheet.
    let finished = false;
    const done = (then) => {
      if (finished) return;
      finished = true;
      S.afterPop = then || null;
      history.back();
    };
    S.depth += 1;
    history.pushState({ depth: S.depth, modal: true }, '');
    openSheet({
      title,
      content: h('p', { class: 'confirm-text' }, text),
      footer: h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => done() }, 'Cancel'),
        h('button', { class: 'btn btn-primary', type: 'button', 'data-commit': true, onclick: () => done(onConfirm) }, confirmLabel)
      ),
      onClose: () => done(),
    });
    S.sheet.modal = true;
  }

  /** See the tap guard in start(): called whenever what is under the finger has just changed. */
  function armGuard(ms = 600) {
    // Only a tap from just now can have a second half: a tap from seconds ago (then Back) is not a double tap.
    S.guardSpot = S.lastTap && Date.now() - S.lastTap.t < 1200 ? { ...S.lastTap } : null;
    S.guardAt = Date.now();
    S.guardMs = ms;
  }

  function closeSheet(immediate, keepFocus) {
    const wrap = S.sheet;
    if (!wrap) return;
    S.sheet = null;
    wrap.markClosing();
    armGuard();
    document.body.classList.remove('no-scroll');
    setInert(false);
    if (!keepFocus) {
      // Opened from a reload or a link: fall back to the card that opens this sheet.
      let target = wrap.returnTo && wrap.returnTo.isConnected && wrap.returnTo !== document.body ? wrap.returnTo : null;
      if (target) target.focus({ preventScroll: true });
      else if (wrap.returnKey) {
        const card = document.querySelector(`[data-key="${CSS.escape(wrap.returnKey)}"]`);
        if (card) card.focus();
      }
    }
    if (immediate) return wrap.remove();
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 280);
  }

  /** Pull a bottom sheet down by its handle or title to close it. */
  function dragToClose(sheet, handles, close) {
    let startY = null;
    let dy = 0;
    let t0 = 0;
    const down = (e) => {
      if (e.button > 0 || e.target.closest('button')) return;
      startY = e.clientY;
      dy = 0;
      t0 = performance.now();
      sheet.classList.add('dragging');
      e.currentTarget.setPointerCapture(e.pointerId);
    };
    const move = (e) => {
      if (startY == null) return;
      dy = Math.max(0, e.clientY - startY);
      sheet.style.transform = `translateY(${dy}px)`;
    };
    const up = () => {
      if (startY == null) return;
      startY = null;
      sheet.classList.remove('dragging');
      const fast = dy / Math.max(1, performance.now() - t0) > 0.5;
      if (dy > 110 || (fast && dy > 30)) {
        sheet.style.transform = 'translateY(100%)';
        close();
      } else {
        sheet.style.transform = '';
      }
    };
    for (const el of handles) {
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    }
  }

  function updateCartBar() {
    if (!S.cartbar) {
      S.cartbar = h('a', { class: 'cartbar', href: '#/cart' });
      document.body.append(S.cartbar);
    }
    const count = cartCount();
    const show = count > 0 && S.page === 'menu' && !!S.menu;
    S.cartbar.classList.toggle('show', show);
    document.body.classList.toggle('has-cart', show);
    S.cartbar.setAttribute('aria-hidden', String(!show));
    S.cartbar.tabIndex = show ? 0 : -1;
    if (!S.menu) return;
    const lines = cartLines();
    const good = lines.filter((l) => !l.problem);
    const bad = lines.length - good.length;
    const goodCount = good.reduce((n, l) => n + l.qty, 0);
    S.cartbar.classList.toggle('warn', bad > 0);
    S.cartbar.setAttribute('aria-label', bad ? `Check your cart: ${bad} to fix` : `View cart, ${goodCount} ${goodCount === 1 ? 'item' : 'items'}, ${money(cartSubtotal())}`);
    S.cartbar.replaceChildren(
      h('span', { class: 'cartbar-count' }, bad ? icon('alert') : goodCount),
      h('span', { class: 'cartbar-label' }, bad ? 'Check your cart' : 'View cart'),
      good.length ? h('span', { class: 'cartbar-total' }, money(cartSubtotal())) : h('span', { class: 'cartbar-fix' }, `${bad} to fix`)
    );
  }

  function bumpCartBar() {
    if (!S.cartbar) return;
    S.cartbar.classList.remove('bump');
    void S.cartbar.offsetWidth;
    S.cartbar.classList.add('bump');
    const count = S.cartbar.querySelector('.cartbar-count');
    if (count && !calm()) count.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
  }

  /** A glazed drumstick flies from the "Add" button into the cart bar. */
  function flyToCart(from) {
    const bar = S.cartbar;
    const target = bar && bar.querySelector('.cartbar-count');
    if (calm() || !target || !from || !bar.classList.contains('show')) return setTimeout(bumpCartBar, 300);
    // Measure where the cart bar ends up, not where its slide-in animation is right now.
    bar.style.transition = 'none';
    const to = target.getBoundingClientRect();
    void bar.offsetWidth;
    bar.style.transition = '';

    const size = 46;
    const fx = from.left + from.width / 2;
    const fy = from.top + from.height / 2;
    const dx = to.left + to.width / 2 - fx;
    const dy = to.top + to.height / 2 - fy;
    const fly = h('span', { class: 'flyer', html: DRUMSTICK, 'aria-hidden': 'true' });
    fly.style.left = `${fx - size / 2}px`;
    fly.style.top = `${fy - size / 2}px`;
    document.body.append(fly);
    const anim = fly.animate(
      [
        { transform: 'translate(0, 0) scale(.5) rotate(0deg)', opacity: 0 },
        { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 150}px) scale(1.15) rotate(-160deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(.35) rotate(-340deg)`, opacity: 0.9 },
      ],
      { duration: 780, easing: 'cubic-bezier(.4, 0, .3, 1)' }
    );
    const done = () => {
      fly.remove();
      bumpCartBar();
    };
    anim.onfinish = done;
    anim.oncancel = done;
  }

  /** Honey drops and drumsticks rain down. Used when the customer has sent their order on Messenger. */
  function celebrate() {
    if (calm()) return;
    const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    document.body.append(layer);
    const colors = ['#F5A623', '#FFC94D', '#D13D12', '#FFF1D6', '#8A4A22'];
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    for (let i = 0; i < 44; i++) {
      const drum = i % 6 === 0;
      const piece = h('i', drum ? { class: 'drum', html: DRUMSTICK } : { class: i % 3 ? 'drop' : '' });
      if (!drum) piece.style.background = colors[i % colors.length];
      piece.style.left = `${Math.random() * w}px`;
      layer.append(piece);
      const drift = (Math.random() - 0.5) * 160;
      const spin = (Math.random() - 0.5) * 900;
      piece.animate(
        [
          { transform: 'translate(0, -30px) rotate(0deg)', opacity: 1 },
          { transform: `translate(${drift}px, ${hgt + 60}px) rotate(${spin}deg)`, opacity: 0.9 },
        ],
        { duration: 1500 + Math.random() * 1300, delay: Math.random() * 350, easing: 'cubic-bezier(.25, .6, .45, 1)', fill: 'both' }
      );
    }
    setTimeout(() => layer.remove(), 3400);
  }

  function media(item, big) {
    if (item.image) return h('img', { src: item.image, alt: '', loading: 'lazy', class: big ? 'ph-big' : '' });
    return h('span', { class: `ph ph-${item.categoryId}${big ? ' ph-big' : ''}`, html: glyphFor(item.categoryId) });
  }

  function subpage(title, body, footer, fallback = '#/') {
    return h(
      'div',
      { class: 'page' },
      h(
        'header',
        { class: 'subbar' },
        h('button', { class: 'icon-btn on-light', type: 'button', 'aria-label': 'Back', onclick: () => back(fallback) }, icon('back')),
        h('h1', null, title)
      ),
      body,
      footer ? h('div', { class: 'page-foot' }, footer) : null
    );
  }

  /** "Message us" and "Call us": the same pair wherever the customer may need the store. */
  function contactButtons() {
    const st = S.store;
    if (!st.messengerUrl && !st.phone) return null;
    return h(
      'div',
      { class: 'btn-row' },
      st.messengerUrl ? h('a', { class: 'btn btn-dark', href: st.messengerUrl, target: '_blank', rel: 'noopener' }, icon('chat'), 'Message us') : null,
      st.phone ? h('a', { class: 'btn btn-ghost', href: telHref(st.phone) }, icon('phone'), 'Call us') : null
    );
  }

  /** One sentence for "closed", used everywhere. */
  const closedLine = () => (S.store.hours ? `We're open ${S.store.hours}.` : "Ordering opens again when we're back.");

  /** The same picture, title, line and button for every "nothing here" and "something went wrong" screen. */
  function emptyState({ art, title, text, action }) {
    return h(
      'div',
      { class: 'empty' },
      art === 'food' ? h('span', { class: 'ph', html: DRUMSTICK }) : h('span', { class: 'tile' }, icon(art || 'alert')),
      h('h2', null, title),
      h('p', null, text),
      action
    );
  }

  function closedNotice() {
    return h(
      'div',
      { class: 'notice notice-closed' },
      icon('clock'),
      h(
        'div',
        null,
        h('strong', null, "We're closed right now"),
        h('span', null, closedLine())
      )
    );
  }

  /* ------------------------------------------------------------------ */
  /* Your details (required before ordering)                             */
  /* ------------------------------------------------------------------ */

  function validateDetails(data) {
    const errors = {};
    if (data.name.length < 2) errors.name = 'Please enter your name.';
    if (!PH_MOBILE.test(data.phone.replace(/[\s\-().]/g, ''))) errors.phone = 'Enter an 11-digit mobile number, like 0917\u00a0123\u00a04567.';
    if (data.street.length < 3) errors.street = 'Please enter your house number and street.';
    if (data.barangay.length < 2) errors.barangay = 'Please enter your barangay.';
    if (data.city.length < 2) errors.city = 'Please enter your town or city.';
    // In Orani the barangay sets the delivery fee, so it has to be one of the store's list.
    if (!errors.barangay && !errors.city && S.store && SWDelivery.inHomeTown(S.store, data.city) && !SWDelivery.placeFor(S.store, data)) {
      errors.barangay = `Choose your barangay from the list (${S.store.branch || 'Orani'} has ${SWDelivery.barangayNames(S.store).length}).`;
    }
    return errors;
  }

  function profileForm(submitLabel, onSaved) {
    // A half-typed form survives a reload (Facebook's browser often reloads when you switch apps).
    // For a first-time customer the half-typed details also come back after looking around the menu.
    // An edit of details that are already saved comes back only after a reload of this same screen.
    const saved = SS.get('sw_details_draft');
    const draft = saved && (saved.page === S.pageKey || !S.profile) ? saved : null;
    if (draft) delete draft.page;
    const p = { ...(S.profile || {}), ...(draft || {}) };
    let location = p.location || null;
    let locNote = '';
    const field = (name, label, attrs, hint) =>
      h(
        'label',
        { class: 'field', 'data-name': name },
        h('span', { class: 'field-label' }, label, attrs.required ? null : h('em', null, ' (optional)')),
        h('input', { name, ...attrs, value: p[name] || attrs.value || '' }),
        hint ? h('span', { class: 'field-hint' }, hint) : null,
        h('span', { class: 'field-error', id: `err-${name}`, role: 'alert' })
      );

    const locSlot = h('div', { class: 'loc-row' });
    const locMsg = h('span', { class: 'loc-msg', role: 'status' });
    const pinnedWhen = () => {
      if (!location || !location.at) return '';
      const d = new Date(location.at);
      return d.toDateString() === new Date().toDateString() ? ' today' : ` on ${d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}`;
    };
    function paintLocation() {
      locSlot.replaceChildren(
        ...(location
          ? [
              h('span', { class: 'loc-on' }, icon('checkc'), `Map pin saved${pinnedWhen()}`),
              h('button', { class: 'btn-link', type: 'button', onclick: (e) => (locate(e), undefined) }, 'Update'),
              h(
                'button',
                {
                  class: 'btn-link',
                  type: 'button',
                  onclick: () => {
                    location = null;
                    locNote = '';
                    paintLocation();
                    saveDraft();
                  },
                },
                'Remove'
              ),
            ]
          : [h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: locate }, icon('locate'), 'Pin my location')]),
        locMsg
      );
      locMsg.textContent = locNote;
    }
    function locate(e) {
      const btn = e.currentTarget;
      if (!navigator.geolocation) {
        locNote = "This phone can't share its location. Your address is enough.";
        return paintLocation();
      }
      btn.disabled = true;
      btn.replaceChildren(icon('locate'), 'Finding you…');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          location = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() };
          locNote = 'Got it! The rider will see your pin on a\u00a0map.';
          paintLocation();
          saveDraft();
          buzz(10);
        },
        (err) => {
          locNote = err.code === 1 ? 'Location is turned off for this site. Your address is enough.' : "We couldn't find your location. Your address is enough.";
          paintLocation();
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    }
    paintLocation();

    const form = h(
      'form',
      { class: 'form', id: 'details-form', novalidate: true },
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'About you'),
        h(
          'div',
          { class: 'fields' },
          field('name', 'Full name', { required: true, autocomplete: 'name', maxlength: 60, placeholder: 'e.g. Juan Dela Cruz', enterkeyhint: 'next' }),
          field(
            'phone',
            'Mobile number',
            { required: true, type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 16, placeholder: 'e.g. 0917 123 4567', enterkeyhint: 'next' },
            'So we or the rider can call you about your order.'
          )
        )
      ),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'Delivery address'),
        h(
          'div',
          { class: 'fields' },
          field('street', 'House no. & street', {
            required: true,
            autocomplete: 'address-line1',
            maxlength: 120,
            placeholder: 'e.g. 123 Rizal St., Purok 2',
            enterkeyhint: 'next',
          }),
          h(
            'div',
            { class: 'field-row' },
            field('barangay', 'Barangay', { required: true, autocomplete: 'address-line2', maxlength: 60, placeholder: 'e.g. Centro I', enterkeyhint: 'next', list: 'barangay-list' }),
            field('city', 'Town / city', {
              required: true,
              autocomplete: 'address-level2',
              maxlength: 60,
              value: (S.store && S.store.defaultCity) || '',
              enterkeyhint: 'next',
            })
          ),
          // Barangay suggestions while typing (any other barangay can still be typed).
          h('datalist', { id: 'barangay-list' }, ((S.store && S.store.barangays) || []).map((b) => h('option', { value: b }))),
          field('landmark', 'Landmark', { maxlength: 120, placeholder: 'e.g. Green gate', enterkeyhint: 'done' }, 'Helps the rider find your house faster.'),
          h(
            'div',
            { class: 'field' },
            h('span', { class: 'field-label' }, 'Map pin', h('em', null, ' (optional)')),
            locSlot,
            h('span', { class: 'field-hint' }, 'At the delivery address now? Share your location: the delivery fee is worked out from it exactly, and the rider gets the pin.')
          )
        )
      )
    );
    // The button sits in the page's bottom bar, like "Send order on Messenger" on the checkout page.
    form.submitButton = h('button', { class: 'btn btn-primary btn-block', type: 'submit', form: 'details-form' }, submitLabel);

    const read = () => {
      const data = {};
      for (const k of FIELDS) data[k] = String(form.elements[k].value || '').replace(/\s+/g, ' ').trim();
      return data;
    };
    function saveDraft() {
      SS.set('sw_details_draft', { ...Object.fromEntries(FIELDS.map((k) => [k, form.elements[k].value])), location, page: S.pageKey });
    }

    function showError(name, msg) {
      const f = form.querySelector(`.field[data-name="${name}"]`);
      if (!f) return;
      const input = f.querySelector('input');
      f.classList.toggle('invalid', !!msg);
      f.querySelector('.field-error').textContent = msg || '';
      if (msg) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', `err-${name}`);
      } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }
    }

    form.addEventListener('input', (e) => {
      const f = e.target.closest('.field');
      if (f && f.classList.contains('invalid')) showError(f.dataset.name, '');
      saveDraft();
    });

    // Check a field when you leave it (only if you typed something), not before.
    form.addEventListener('focusout', (e) => {
      const name = e.target.name;
      if (!name || !e.target.value.trim()) return;
      const errors = validateDetails(read());
      const problem = errors[name];
      showError(name, problem);
      if (name === 'phone' && !problem) e.target.value = formatPhone(e.target.value);
      // Whether the barangay must be one of the list depends on the town: a new town can settle its message.
      const brgy = form.querySelector('.field[data-name="barangay"]');
      if (name === 'city' && brgy.classList.contains('invalid')) showError('barangay', errors.barangay);
    });

    // Enter / "Next" on the keyboard moves to the next box instead of submitting the form early.
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      const inputs = [...form.querySelectorAll('input')];
      const i = inputs.indexOf(e.target);
      if (i > -1 && i < inputs.length - 1) {
        e.preventDefault();
        inputs[i + 1].focus();
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = read();
      const errors = validateDetails(data);
      for (const k of FIELDS) showError(k, errors[k]);
      const firstBad = FIELDS.find((k) => errors[k]);
      if (firstBad) {
        form.elements[firstBad].focus();
        buzz(40);
        return;
      }
      data.phone = formatPhone(data.phone);
      // "tapulao" is saved as "Tapulao", as the store writes it, so the address reads right in the message.
      const place = SWDelivery.placeFor(S.store, data);
      if (place && place.kind === 'barangay') data.barangay = place.name;
      if (location) data.location = location;
      S.profile = data;
      LS.set('sw_profile', data);
      SS.remove('sw_details_draft');
      onSaved();
    });

    return form;
  }

  /** A honey bar that fills up as the required details are filled in. */
  function detailsProgress(form) {
    const MSG = [
      "5 quick details and you're in",
      '1 of 5 · good start',
      '2 of 5 · keep going',
      '3 of 5 · more than halfway',
      '4 of 5 · almost there',
      "All set! Tap the button and let's eat",
    ];
    const fill = h('span', { class: 'jar-fill' });
    const label = h('span', { class: 'jar-label' });
    const bar = h('div', { class: 'jar-track', role: 'progressbar', 'aria-label': 'Your details', 'aria-valuemin': '0', 'aria-valuemax': '5' }, fill);
    const el = h('div', { class: 'jar' }, bar, label);
    let last = -1;
    let typed = false;
    const check = () => {
      const errors = validateDetails(
        Object.fromEntries(FIELDS.map((k) => [k, String(form.elements[k].value || '').replace(/\s+/g, ' ').trim()]))
      );
      const done = 5 - Object.keys(errors).length;
      const text = !typed && done === 1 && !errors.city ? "Your town is filled in, 4 quick ones to go" : MSG[done];
      if (done > last && last >= 0) buzz(6);
      last = done;
      fill.style.width = `${(done / 5) * 100}%`;
      bar.setAttribute('aria-valuenow', String(done));
      bar.setAttribute('aria-valuetext', text);
      label.textContent = text;
      el.classList.toggle('full', done === 5);
    };
    form.addEventListener('input', () => {
      typed = true;
      check();
    });
    check();
    return el;
  }

  /** Name, number and address: asked once, before the first checkout (or from "Deliver to" on the menu). */
  function viewDetails() {
    const st = S.store;
    const toCheckout = parseRoute().name === 'cart';
    const form = profileForm(toCheckout ? 'Save and go to checkout' : 'Save my details', () => {
      if (toCheckout) route(true);
      else back();
      toast(`Thanks, ${firstName(S.profile)}! We'll remember this.`);
    });
    const body = h(
      'div',
      { class: 'page-body' },
      h(
        'section',
        { class: 'card' },
        h(
          'div',
          { class: 'details-intro' },
          h('img', { src: '/icons/logo.svg', alt: '', width: 56, height: 56 }),
          h(
            'div',
            null,
            h('h2', null, toCheckout ? 'Almost there! Where should we deliver?' : 'Where should we deliver?'),
            h('p', null, "We ask once and remember it on this phone.")
          )
        ),
        detailsProgress(form)
      ),
      form,
      h('p', { class: 'privacy' }, icon('lock'), h('span', null, `Saved only on this phone. ${st.shortName || st.name} sees it in the order you send on Messenger.`))
    );
    return subpage('Your details', body, form.submitButton);
  }

  function viewProfile() {
    const st = S.store;
    const form = profileForm('Save my details', () => {
      back();
      toast('Your details are saved.');
    });
    const body = h(
      'div',
      { class: 'page-body' },
      form,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'More'),
        h(
          'div',
          { class: 'settings-list' },
          isStandalone() ? null : h('button', { type: 'button', onclick: doInstall }, icon('phoneapp'), h('span', null, 'Add to Home Screen'), icon('arrow')),
          st.facebookUrl
            ? h('a', { href: st.facebookUrl, target: '_blank', rel: 'noopener' }, icon('fb'), h('span', null, `${st.name} on Facebook`), icon('arrow'))
            : null,
          st.phone ? h('a', { href: telHref(st.phone) }, icon('phone'), h('span', null, `Call ${st.phone}`), icon('arrow')) : null,
          S.profile ? h(
            'button',
            {
              type: 'button',
              class: 'danger',
              onclick: () =>
                confirmSheet({
                  title: 'Remove your details?',
                  text: 'Your name, number and address will be removed from this phone. Your past orders stay.',
                  confirmLabel: 'Remove',
                  onConfirm: () => {
                    S.profile = null;
                    LS.remove('sw_profile');
                    history.replaceState({ depth: S.depth }, '', '#/');
                    route(true);
                    toast('Your details were removed from this phone.');
                  },
                }),
            },
            icon('trash'),
            h('span', null, 'Remove my details from this phone')
          ) : null
        )
      )
    );
    return subpage('Your details', body, form.submitButton);
  }

  /* ------------------------------------------------------------------ */
  /* Menu                                                                */
  /* ------------------------------------------------------------------ */

  function viewMenu() {
    const st = S.store;
    const [hello, line] = greeting();
    const firstVisit = !S.menuShown;
    S.menuShown = true;
    let n = 0;

    return h(
      'div',
      { class: `page page-menu${firstVisit && !calm() ? ' enter' : ''}` },
      h(
        'header',
        { class: 'topbar' },
        h(
          'a',
          { class: 'brand', href: '#/' },
          h('img', { src: '/icons/logo.svg', alt: '', width: 40, height: 40 }),
          h(
            'span',
            { class: 'brand-text' },
            h('strong', null, st.name),
            h('small', null, h('i', { class: `dot ${st.open ? 'on' : 'off'}` }), `${st.branch ? `${st.branch} · ` : ''}${st.open ? 'Open now' : 'Closed'}`)
          )
        ),
        h(
          'nav',
          { class: 'topbar-actions' },
          h('a', { class: 'icon-btn', href: '#/orders', 'aria-label': 'Past orders' }, icon('receipt')),
          h('a', { class: 'icon-btn', href: '#/profile', 'aria-label': 'Your details' }, icon('user'))
        )
      ),
      h(
        'section',
        { class: 'hero' },
        h('span', { class: 'droplets', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('p', { class: 'hero-hi' }, S.profile ? `${hello}, ${firstName(S.profile)}!` : `${hello}! Welcome to ${st.shortName || st.name}`),
        h('h1', { class: 'hero-title' }, st.open ? line : "We're closed right now"),
        st.open ? null : h('p', { class: 'hero-closed' }, `${closedLine()} You can still look at the menu.`),
        S.profile
          ? h(
              'a',
              { class: 'deliver-to', href: '#/profile' },
              icon('pin'),
              h('span', null, h('small', null, 'Deliver to'), h('strong', null, [S.profile.street, S.profile.barangay].filter(Boolean).join(', '))),
              h('span', { class: 'link' }, 'Edit')
            )
          : h(
              'a',
              { class: 'deliver-to', href: '#/details' },
              icon('pin'),
              h('span', null, h('small', null, 'Deliver to'), h('strong', null, 'Add your address')),
              h('span', { class: 'link' }, 'Add')
            )
      ),
      h('div', { class: 'menu-top' }, menuHelpers()),
      h(
        'nav',
        { class: 'chips-bar', 'aria-label': 'Menu categories' },
        h(
          'div',
          { class: 'chips' },
          S.menu.categories.map((c, i) =>
            h('button', { class: `chip${i === 0 ? ' active' : ''}`, type: 'button', 'data-cat': c.id, onclick: () => scrollToCategory(c.id) }, c.name)
          )
        )
      ),
      S.menu.categories.map((c, i) => [
        h(
          'section',
          { class: 'menu-section', id: `cat-${c.id}`, 'data-cat': c.id },
          h('h2', null, c.name),
          h('div', { class: 'items' }, c.items.map((item) => itemCard({ ...item, categoryId: c.id }, n++)))
        ),
        i === 0 && S.orders.length ? h('div', { id: 'install-slot', class: 'menu-install' }, installCard()) : null,
      ]),
      h(
        'footer',
        { class: 'site-foot' },
        h(
          'section',
          { class: 'card' },
          h('h2', { class: 'card-title' }, `${st.name}${st.branch ? ` · ${st.branch}` : ''}`),
          h(
            'div',
            { class: 'store-rows' },
            st.address ? h('div', null, icon('pin'), h('span', null, st.address)) : null,
            st.hours ? h('div', null, icon('clock'), h('span', null, `Open ${st.hours}`)) : null,
            st.phone ? h('div', null, icon('phone'), h('span', null, st.phone)) : null
          ),
          contactButtons()
        ),
        st.facebookUrl
          ? h('p', { class: 'foot-note' }, h('a', { href: st.facebookUrl, target: '_blank', rel: 'noopener' }, icon('fb'), `Follow ${st.shortName || st.name} on Facebook`))
          : null
      )
    );
  }

  /** Above the menu: how ordering works (first visit), or the last order sent from this phone to repeat. */
  function menuHelpers() {
    const st = S.store;
    const latest = S.orders.find((o) => o.lines && o.lines.length);
    if (!S.orders.length) {
      const pays = (st.payments || []).map((p) => p.label);
      const pay = pays.length ? `Pay ${pays.join(' or ')}` : 'Pay when it arrives';
      return h(
        'ol',
        { class: 'how', 'aria-label': 'How to order' },
        [['Choose your wings', 1], [S.profile ? 'Address saved' : 'Add your address', 2, !!S.profile], [pay, 3]].map(([text, n, done]) =>
          h('li', { class: done ? 'done' : null }, h('span', { class: 'num', 'aria-hidden': 'true' }, done ? icon('check') : n), h('span', null, text))
        )
      );
    }
    if (!latest) return null;
    // Short enough to stay on one line: the first item, and how many more.
    const first = findItem(latest.lines[0].itemId);
    const more = latest.lines.length - 1;
    const what = first ? `${first.name}${more ? ` + ${more} more` : ''}` : latest.summary || 'Your last order';
    return h(
      'div',
      { class: 'card quick' },
      h('span', { class: 'quick-icon' }, icon('receipt')),
      h('span', { class: 'quick-text' }, h('strong', null, 'Your usual?'), h('span', { title: latest.summary || '' }, what)),
      h('button', { class: 'btn btn-honey btn-sm', type: 'button', 'data-key': 'usual', onclick: () => orderAgain(latest.lines) }, 'Order again')
    );
  }

  function itemCard(item, index = 0) {
    return h(
      'button',
      {
        class: `item${item.soldOut ? ' is-soldout' : ''}`,
        type: 'button',
        style: `--i:${index}`,
        'data-key': `item-${item.id}`,
        onclick: () => (item.soldOut ? toast(`${item.name} is sold out right now.`) : (location.hash = `#/item/${encodeURIComponent(item.id)}`)),
      },
      h(
        'span',
        { class: 'item-body' },
        item.badge ? h('span', { class: 'badge' }, item.badge) : null,
        h('span', { class: 'item-name' }, item.name),
        item.description ? h('span', { class: 'item-desc' }, item.description) : null,
        h('span', { class: 'item-price' }, item.soldOut ? h('span', { class: 'soldout-tag' }, 'Sold out') : priceLabel(item))
      ),
      h('span', { class: 'item-media' }, media(item), item.soldOut ? null : h('span', { class: 'item-add', 'aria-hidden': 'true' }, icon('plus')))
    );
  }

  /** The category bar gets a hairline once it sticks under the header, and fades at the right while more chips are off-screen. */
  function paintChips() {
    const nav = $('.chips');
    const holder = $('.chips-bar');
    if (!nav || !holder) return;
    const bar = $('.topbar');
    holder.classList.toggle('stuck', window.scrollY > 8 && holder.getBoundingClientRect().top <= (bar ? bar.getBoundingClientRect().bottom : 0) + 1);
    holder.classList.toggle('more', nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 8);
  }

  function setActiveChip(id) {
    document.querySelectorAll('.chip').forEach((chip) => {
      const on = chip.dataset.cat === id;
      chip.classList.toggle('active', on);
      if (on) {
        const nav = chip.parentElement;
        if (chip.offsetLeft < nav.scrollLeft || chip.offsetLeft + chip.offsetWidth > nav.scrollLeft + nav.clientWidth) {
          nav.scrollTo({ left: chip.offsetLeft - 16, behavior: calm() ? 'auto' : 'smooth' });
        }
      }
    });
  }

  function scrollToCategory(id) {
    const el = document.getElementById(`cat-${id}`);
    if (!el) return;
    S.spyHold = Date.now() + 1000;
    setActiveChip(id);
    const offset = ($('.topbar') ? $('.topbar').getBoundingClientRect().bottom : 0) + ($('.chips-bar') ? $('.chips-bar').offsetHeight : 0);
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset + 4, behavior: 'smooth' });
  }

  /** The chip for the section you are reading lights up as you scroll. */
  function setupScrollSpy() {
    const spy = () => {
      S.spyFrame = 0;
      if (S.page !== 'menu' || Date.now() < (S.spyHold || 0)) return;
      const cats = S.menu.categories;
      if (!cats.length) return;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let current = cats[0].id;
      // The section whose heading has passed the upper part of the screen; the first one until then.
      document.querySelectorAll('.menu-section').forEach((sec) => {
        if (sec.getBoundingClientRect().top <= window.innerHeight * 0.4) current = sec.dataset.cat;
      });
      setActiveChip(atBottom && window.scrollY > 8 ? cats[cats.length - 1].id : current);
    };
    if (!S.spyScroll) {
      S.spyScroll = true;
      window.addEventListener(
        'scroll',
        () => {
          if (!S.spyFrame) S.spyFrame = requestAnimationFrame(spy);
        },
        { passive: true }
      );
    }
    spy();
  }

  /* ------------------------------------------------------------------ */
  /* Item sheet: size, flavors, quantity                                 */
  /* ------------------------------------------------------------------ */

  function heatMarks(level) {
    if (!level) return null;
    return h(
      'span',
      { class: 'heat', title: HEAT[level] },
      Array.from({ length: level }, () => icon('flame')),
      h('span', { class: 'sr-only' }, `, ${HEAT[level]}`)
    );
  }

  function openItemSheet(id) {
    const item = findItem(id);
    if (!item) {
      toast('That item is no longer on the menu.');
      return back();
    }
    if (item.soldOut) {
      toast(`${item.name} is sold out right now.`);
      return back();
    }

    const sel = { variant: item.variants[0], flavors: [], qty: 1, note: '', pop: null, spinning: false, limitHit: false, editKey: null, done: false };
    // Keep the picks if the page is reloaded with this sheet open. "Edit" on the checkout page starts from a cart line the same way.
    const saved = SS.get('sw_pick');
    if (saved && saved.itemId === item.id) {
      sel.variant = item.variants.find((v) => v.id === saved.variantId) || sel.variant;
      sel.flavors = (saved.flavors || []).filter((fid) => S.menu.flavors.some((f) => f.id === fid && !f.soldOut)).slice(0, sel.variant.flavors);
      sel.qty = Math.max(1, Math.min(99, Number(saved.qty) || 1));
      sel.note = String(saved.note || '').slice(0, 140);
      sel.editKey = saved.editKey && S.cart.some((l) => l.key === saved.editKey) ? saved.editKey : null;
    }
    const remember = () => SS.set('sw_pick', { itemId: item.id, variantId: sel.variant.id, flavors: sel.flavors, qty: sel.qty, note: sel.note, editKey: sel.editKey });
    const hasFlavors = item.variants.some((v) => v.flavors > 0);
    const variantBox = h('div');
    const flavorBox = h('div');
    const qtyOut = h('output', { 'aria-live': 'polite' }, '1');
    const minus = h('button', { type: 'button', 'aria-label': 'One less', onclick: () => setQty(sel.qty - 1) }, icon('minus'));
    const plus = h('button', { type: 'button', 'aria-label': 'One more', onclick: () => setQty(sel.qty + 1) }, icon('plus'));
    const addBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: add });
    const pic = media(item, true);
    // A caption under the picture: the size and the flavors it's glazed in.
    const glazeTag = h('span', { class: 'glaze-tag' });
    const glazeLayer = h('span', { class: 'glaze-layer', 'aria-hidden': 'true' });
    const picWrap = h('div', { class: `sheet-media${hasFlavors ? ' sticky' : ''}` }, h('div', { class: 'media-frame' }, pic, glazeLayer), glazeTag);
    let lastGlaze = '';

    function setQty(n) {
      sel.qty = Math.max(1, Math.min(99, n));
      update();
    }

    function group(title, status, done, content, hint) {
      return h(
        'div',
        { class: 'opt-group' },
        h('div', { class: 'opt-head' }, h('h3', null, title), status ? h('span', { class: `req${done ? ' done' : ''}${hint ? ' nudge' : ''}` }, status) : null),
        hint ? h('p', { class: 'opt-hint', role: 'status' }, hint) : null,
        content
      );
    }

    function toggleFlavor(f) {
      if (sel.spinning) return;
      const max = sel.variant.flavors;
      const on = sel.flavors.includes(f.id);
      if (on) sel.flavors = sel.flavors.filter((x) => x !== f.id);
      else if (max === 1) sel.flavors = [f.id];
      else if (sel.flavors.length < max) sel.flavors = [...sel.flavors, f.id];
      else {
        // Say it right where they are looking, instead of a pop-up message.
        sel.limitHit = true;
        buzz(30);
        return update();
      }
      sel.limitHit = false;
      if (!on) {
        sel.pop = new Set([f.id]);
        buzz(8);
      }
      update();
    }

    /** "Surprise me": the flavor chips light up one after another, then land on random flavors. */
    function surprise() {
      if (sel.spinning) return;
      const pool = S.menu.flavors.filter((f) => !f.soldOut);
      if (!pool.length) return toast('All flavors are sold out right now.');
      const pick = shuffled(pool)
        .slice(0, sel.variant.flavors)
        .map((f) => f.id);
      const land = () => {
        sel.spinning = false;
        if (!picWrap.isConnected) return;
        sel.flavors = pick;
        sel.limitHit = false;
        sel.pop = new Set(pick);
        update();
        buzz([10, 40, 18]);
        glazeTag.classList.remove('reveal');
        void glazeTag.offsetWidth;
        glazeTag.classList.add('reveal');
        announce(`Surprise! ${pick.map((fid) => findFlavor(fid).name).join(' and ')}`);
      };
      if (calm()) return land();
      // Clear the current picks so every flavor can light up during the shuffle.
      sel.flavors = [];
      sel.limitHit = false;
      update();
      sel.spinning = true;
      const chips = [...flavorBox.querySelectorAll('.flavor[data-id]:not(:disabled)')];
      if (!chips.length) return land();
      let ticks = 0;
      const spin = () => {
        chips.forEach((c) => c.classList.remove('flash'));
        if (ticks++ >= 11) return land();
        chips[Math.floor(Math.random() * chips.length)].classList.add('flash');
        setTimeout(spin, 45 + ticks * 11);
      };
      spin();
    }

    /** The picture takes on the colors of the sauces you pick (placeholder art and real photos alike). */
    function paintGlaze() {
      const picked = sel.flavors.map(findFlavor).filter(Boolean);
      const colors = picked.filter((f) => f.color).map((f) => f.color);
      const key = picked.map((f) => f.id).join();
      const glaze = !colors.length
        ? ''
        : colors.length === 1
          ? `radial-gradient(circle at 30% 25%, ${shade(colors[0], 0.45)}, ${colors[0]} 55%, ${shade(colors[0], -0.4)})`
          : `linear-gradient(120deg, ${colors.map((c, i) => `${c} ${Math.round((i / (colors.length - 1)) * 100)}%`).join(', ')})`;
      if (pic.tagName === 'IMG') {
        glazeLayer.style.background = glaze;
        glazeLayer.classList.toggle('on', !!glaze);
      } else {
        pic.style.background = glaze;
        // The drumstick itself picks up a light coat of the first sauce.
        pic.style.color = colors.length ? shade(colors[0], 0.8) : '';
      }
      // Name the size too: when the sheet is scrolled, the preview is all that stays on screen.
      // The caption always stays on one line, so the list below never moves while you tap it.
      const size = item.variants.length > 1 ? sel.variant.name : '';
      const names = picked.map((f) => f.name);
      const say = (glazed) => (glazeTag.textContent = [size, glazed].filter(Boolean).join(' · '));
      const tooWide = () => glazeTag.scrollWidth > glazeTag.clientWidth + 1;
      if (names.length) {
        say(`Glazed in ${names.join(' + ')}`);
        if (!glazeTag.isConnected) requestAnimationFrame(() => picWrap.isConnected && paintGlaze());
        else if (tooWide()) {
          // Too long for one line: a colour dot and a short name for each flavor, and only then a plain count.
          const dots = (withSize) =>
            glazeTag.replaceChildren(
              withSize && size ? h('span', { class: 'cap-size' }, `${size} ·`) : '',
              ...picked.map((f) => h('span', { class: 'cap-flavor' }, h('i', { style: f.color ? `background:${f.color}` : null }), f.short || f.name))
            );
          dots(true);
          if (tooWide()) dots(false);
          glazeTag.setAttribute('aria-label', `${size ? `${size}, ` : ''}glazed in ${names.join(', ')}`);
          if (tooWide()) say(`Glazed in ${names.length} flavors`);
        }
        if (!glazeTag.querySelector('.cap-flavor')) glazeTag.removeAttribute('aria-label');
      } else {
        glazeTag.removeAttribute('aria-label');
        say(sel.variant.flavors > 0 ? `Pick ${sel.variant.flavors === 1 ? 'a flavor' : 'your flavors'} to glaze it` : '');
      }
      glazeTag.classList.toggle('hint', !names.length);
      glazeTag.classList.toggle('show', !!glazeTag.textContent);
      if (key !== lastGlaze && !calm()) {
        pic.classList.remove('splash');
        void pic.offsetWidth;
        if (key) pic.classList.add('splash');
      }
      lastGlaze = key;
    }

    function update() {
      const focused = focusKey();
      remember();
      qtyOut.textContent = String(sel.qty);
      minus.disabled = sel.qty <= 1;
      plus.disabled = sel.qty >= 99;

      variantBox.replaceChildren(
        item.variants.length > 1
          ? group(
              'Choose a size',
              'Done',
              true,
              h(
                'div',
                { class: 'variants', role: 'radiogroup', 'aria-label': 'Size', style: `--n:${Math.min(3, item.variants.length)}` },
                item.variants.map((v) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'radio',
                      'data-key': `v-${v.id}`,
                      tabindex: v === sel.variant ? '0' : '-1',
                      class: `variant${v === sel.variant ? ' selected' : ''}`,
                      'aria-checked': String(v === sel.variant),
                      onclick: () => {
                        if (sel.spinning) return;
                        sel.variant = v;
                        sel.flavors = sel.flavors.slice(0, v.flavors);
                        sel.limitHit = false;
                        update();
                      },
                    },
                    h('strong', null, v.name),
                    h('span', null, money(v.price))
                  )
                )
              )
            )
          : ''
      );

      const max = sel.variant.flavors;
      const picked = sel.flavors.length;
      flavorBox.replaceChildren(
        max > 0
          ? group(
              max === 1 ? 'Choose a flavor' : `Choose up to ${max} flavors`,
              max === 1 ? (picked ? 'Done' : 'Required') : `${picked} of ${max}`,
              picked > 0,
              h(
                'div',
                { class: 'opts flavors' },
                S.menu.flavors.map((f) => {
                  const on = sel.flavors.includes(f.id);
                  return h(
                    'button',
                    {
                      type: 'button',
                      'data-id': f.id,
                      'data-key': `f-${f.id}`,
                      class: `opt flavor${on ? ' selected' : ''}${!on && max > 1 && picked >= max ? ' maxed' : ''}${sel.pop && sel.pop.has(f.id) ? ' pop' : ''}`,
                      'aria-pressed': String(on),
                      disabled: f.soldOut,
                      onclick: () => toggleFlavor(f),
                    },
                    h(
                      'span',
                      { class: `sauce-dot${f.color && isLight(f.color) ? ' light' : ''}`, style: f.color ? `--c:${f.color}` : null },
                      icon('check')
                    ),
                    h(
                      'span',
                      { class: 'opt-text' },
                      h('strong', null, h('span', { class: 'fname' }, f.name), f.soldOut ? null : heatMarks(f.heat)),
                      f.note ? h('small', null, f.note) : null
                    ),
                    f.soldOut ? h('span', { class: 'so-tag' }, 'Sold out') : null
                  );
                }),
                h(
                  'button',
                  { class: 'btn btn-soft btn-sm btn-block surprise', type: 'button', 'data-key': 'surprise', onclick: surprise, 'aria-label': `Surprise me: pick ${max === 1 ? 'a random flavor' : `${max} random flavors`}` },
                  icon('shuffle'),
                  'Surprise me'
                )
              ),
              sel.limitHit ? `That's ${max} of ${max}. Tap a flavor you picked to swap it out.` : ''
            )
          : ''
      );
      if (sel.limitHit) announce(`You can pick up to ${max} flavors. Remove one first.`);
      sel.pop = null;
      paintGlaze();
      if (focused) refocus(focused, content);

      const needsFlavor = max > 0 && picked === 0;
      addBtn.disabled = needsFlavor;
      // Narrow phones get the short word, so the price always has room.
      addBtn.replaceChildren(
        ...(needsFlavor
          ? [max === 1 ? 'Choose a flavor' : 'Choose your flavors']
          : [
              // One run of text (a single child), so the button's gap never lands inside the label.
              h(
                'span',
                { class: 'lbl' },
                h('span', { class: 'lbl-long' }, sel.editKey ? 'Save changes' : 'Add to cart'),
                h('span', { class: 'lbl-short' }, sel.editKey ? 'Save' : 'Add'),
                ` · ${money(sel.variant.price * sel.qty)}`
              ),
            ])
      );
    }

    /** Close the chooser. An edit steps back to the checkout page it came from (also after a reload); with no history at all it opens checkout. */
    const leave = () => (sel.editKey && S.page !== 'cart' && S.depth === 0 ? replaceRoute('#/cart') : back());

    function add() {
      if (sel.spinning || sel.done) return;
      sel.done = true;
      SS.remove('sw_pick');
      // Editing a line from the checkout page: the new picks take its place.
      const at = sel.editKey ? S.cart.findIndex((l) => l.key === sel.editKey) : -1;
      if (at > -1) S.cart.splice(at, 1);
      const line = { itemId: item.id, variantId: sel.variant.id, qty: sel.qty, flavors: sel.flavors, note: sel.note.trim() };
      addToCart(line, at);
      buzz(15);
      if (sel.editKey) {
        S.focusAfter = `edit-${lineKey(line)}`;
        leave();
        return toast(`${item.name} updated`);
      }
      toast(`Added ${sel.qty} × ${item.name}${showVariant(sel.variant.name) ? ` (${sel.variant.name})` : ''}`);
      const from = addBtn.getBoundingClientRect();
      back();
      flyToCart(from);
    }

    const content = h(
      'div',
      null,
      picWrap,
      S.store.open ? null : h('div', { class: 'notice notice-closed' }, icon('clock'), h('div', null, h('strong', null, "We're closed right now"), h('span', null, `${closedLine()} You can still add this to your cart for later.`))),
      item.description ? h('p', { class: 'sheet-desc' }, item.description) : null,
      variantBox,
      flavorBox,
      h(
        'label',
        { class: 'field opt-group' },
        h('span', { class: 'field-label' }, 'Special instructions', h('em', null, ' (optional)')),
        h('textarea', {
          maxlength: 140,
          rows: 2,
          value: sel.note,
          placeholder: hasFlavors ? 'e.g. extra crispy, sauce on the side' : 'e.g. no onions, extra egg',
          oninput: (e) => {
            sel.note = e.target.value;
            remember();
          },
        })
      )
    );

    update();
    openSheet({
      title: sel.editKey ? `Edit ${item.name}` : item.name,
      content,
      returnKey: `item-${item.id}`,
      footer: [h('div', { class: 'stepper' }, minus, qtyOut, plus), addBtn],
      onClose: () => {
        SS.remove('sw_pick');
        if (sel.editKey) S.focusAfter = `edit-${sel.editKey}`;
        leave();
      },
    });
    S.sheet.editKey = sel.editKey;
  }

  /* ------------------------------------------------------------------ */
  /* Cart + checkout                                                     */
  /* ------------------------------------------------------------------ */

  function viewCart() {
    const lines = cartLines();
    if (!lines.length) {
      return subpage(
        'Your cart',
        emptyState({
          art: 'food',
          title: 'Your cart is empty',
          text: 'Add some wings, then come back here to check out.',
          action: h('a', { class: 'btn btn-primary', href: '#/', onclick: goMenu }, 'See the menu'),
        })
      );
    }

    const st = S.store;
    ensureCheckoutDefaults();
    const co = S.checkout;
    const isDelivery = co.orderType === 'delivery';
    // The delivery fee comes from the distance to the customer's map pin, barangay or town (/shared/delivery.js).
    const { subtotal, quote: q, total } = orderNow();
    const maxKm = SWDelivery.rules(st).maxKm;
    const hasProblem = lines.some((l) => l.problem);
    const belowMin = st.minimumOrder && subtotal < st.minimumOrder;
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes && st.orderTypes[t]);
    const setType = (t) => {
      if (co.orderType === t) return;
      co.orderType = t;
      saveCheckout();
      renderCurrent();
    };

    /* Under "Deliver to": the fee and where it comes from, and the customer's location for an exact one. */
    let feeBox = null;
    if (isDelivery) {
      const bad = q.tooFar || q.km == null;
      feeBox = h(
        'div',
        { class: 'fee' },
        h('div', { class: `notice fee-note${q.tooFar ? ' far' : ''}` }, icon(bad ? 'alert' : 'bike'), h('span', null, SWDelivery.explain(q, money, st))),
        q.source && q.source !== 'pin' && !q.tooFar ? h('p', { class: 'fee-hint' }, 'At the delivery address now? Share your location for an exact fee.') : null,
        h(
          'div',
          { class: 'fee-acts' },
          q.tooFar && types.includes('pickup')
            ? h('button', { class: 'btn btn-honey btn-sm', type: 'button', 'data-key': 'to-pickup', onclick: () => setType('pickup') }, icon('bag'), 'Switch to pickup')
            : null,
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': 'locate', onclick: (e) => locateForFee(e.currentTarget) }, icon('locate'), q.source === 'pin' ? 'Update my location' : 'Use my location')
        )
      );
    }

    const changeQty = (line, n, byKeyboard) => {
      const at = S.cart.findIndex((l) => l.key === line.key);
      if (at < 0) return;
      const target = S.cart[at];
      // Lines removed in the last few seconds come back together with one Undo.
      const recent = n < 1 && S.undo && S.undo.items && Date.now() - S.undo.at < 8000 ? S.undo.items : [];
      if (n < 1) S.cart.splice(at, 1);
      else target.qty = Math.min(99, n);
      // Taking a line out is one tap, so putting it back is one tap too. Changing another line's quantity
      // keeps that offer; only using it or its timeout ends it.
      if (n < 1) {
        // The next line slides up under the finger: a second tap there is a double tap, not another removal.
        armGuard(1000);
        const items = [...recent, { target, at, name: line.item ? line.item.name : 'item' }];
        const label = items.length === 1 ? items[0].name : `${items.length} items`;
        const put = () => {
          S.undo = null;
          for (const it of [...items].reverse()) {
            if (!S.cart.some((l) => l.key === it.target.key)) S.cart.splice(Math.min(it.at, S.cart.length), 0, it.target);
          }
          saveCart();
          if (S.page === 'cart') renderCurrent();
          else location.hash = '#/cart';
        };
        if (S.cart.length) S.undo = { name: label, put, focus: !!byKeyboard, at: Date.now(), items };
        else toast(`Removed ${label}`, '', { label: 'Undo', run: put, focus: !!byKeyboard });
      }
      saveCart();
      renderCurrent();
    };

    const lineRow = (l) =>
      h(
        'div',
        { class: `line no-badge${l.problem ? (l.fixable ? ' needs-fix' : ' unavailable') : ''}` },
        h(
          'div',
          null,
          h('div', { class: 'line-name' }, l.item ? l.item.name : 'Item'),
          l.variant && showVariant(l.variant.name) ? h('div', { class: 'line-meta' }, l.variant.name) : null,
          l.flavorNames.length ? h('div', { class: 'line-meta' }, l.flavorNames.join(', ')) : null,
          l.note ? h('div', { class: 'line-meta' }, `“${l.note}”`) : null,
          l.problem
            ? h(
                'div',
                { class: 'line-problem' },
                h('span', { class: 'warn' }, l.problem),
                h(
                  'div',
                  { class: 'line-actions' },
                  l.fixable
                    ? h(
                        'button',
                        {
                          class: 'btn-link',
                          type: 'button',
                          'data-key': `fix-${l.key}`,
                          'aria-label': `Change flavor for ${l.item.name}`,
                          onclick: () => {
                            // The chooser opens with this line's picks, minus the flavor that ran out.
                            SS.set('sw_pick', { itemId: l.itemId, variantId: l.variantId, flavors: l.flavors, qty: l.qty, note: l.note, editKey: l.key });
                            location.hash = `#/item/${encodeURIComponent(l.itemId)}`;
                          },
                        },
                        'Change flavor'
                      )
                    : null,
                  h(
                    'button',
                    { class: 'btn-link', type: 'button', 'data-key': `drop-${l.key}`, 'data-commit': true, 'aria-label': `Remove ${l.item ? l.item.name : 'item'}`, onclick: (e) => changeQty(l, 0, e.detail === 0) },
                    'Remove'
                  )
                )
              )
            : h(
                'div',
                { class: 'line-actions' },
                h(
                'div',
                { class: 'stepper sm' },
                h(
                  'button',
                  {
                    type: 'button',
                    'data-key': `less-${l.key}`,
                    'data-commit': l.qty === 1 ? true : null,
                    'aria-label': l.qty === 1 ? `Remove ${l.item.name}` : `One less ${l.item.name}`,
                    // A click with no pointer behind it came from the keyboard: focus goes to Undo afterwards.
                    onclick: (e) => changeQty(l, l.qty - 1, e.detail === 0),
                  },
                  icon(l.qty === 1 ? 'trash' : 'minus')
                ),
                h('output', { 'aria-label': `Quantity: ${l.qty}` }, l.qty),
                h(
                  'button',
                  {
                    type: 'button',
                    'data-key': `more-${l.key}`,
                    'aria-label': `One more ${l.item.name}`,
                    disabled: l.qty >= 99,
                    onclick: () => changeQty(l, l.qty + 1),
                  },
                  icon('plus')
                )
                ),
                h(
                  'button',
                  {
                    class: 'btn-link',
                    type: 'button',
                    'data-key': `edit-${l.key}`,
                    'aria-label': `Edit ${l.item.name}`,
                    onclick: () => {
                      SS.set('sw_pick', { itemId: l.itemId, variantId: l.variantId, flavors: l.flavors, qty: l.qty, note: l.note, editKey: l.key });
                      location.hash = `#/item/${encodeURIComponent(l.itemId)}`;
                    },
                  },
                  'Edit'
                )
              )
        ),
        h('div', { class: 'line-price' }, l.problem ? '—' : money(l.lineTotal))
      );

    const body = h(
      'div',
      { class: 'page-body' },
      st.open ? null : closedNotice(),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'Your order', h('a', { class: 'btn-link', href: '#/', onclick: goMenu }, icon('plus'), 'Add more')),
        h('div', { class: 'lines' }, lines.map(lineRow))
      ),
      types.length > 1
        ? h(
            'section',
            { class: 'card' },
            h('div', { class: 'card-title' }, 'Delivery or pickup?'),
            h(
              'div',
              { class: 'seg', role: 'radiogroup', 'aria-label': 'Delivery or pickup' },
              types.map((t) =>
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'radio',
                    'data-key': `type-${t}`,
                    tabindex: co.orderType === t ? '0' : '-1',
                    class: co.orderType === t ? 'selected' : '',
                    'aria-checked': String(co.orderType === t),
                    onclick: () => setType(t),
                  },
                  icon(t === 'delivery' ? 'bike' : 'bag'),
                  t === 'delivery' ? 'Delivery' : 'Pickup'
                )
              )
            )
          )
        : null,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, isDelivery ? 'Deliver to' : 'Pick up at', h('a', { class: 'btn-link', href: '#/profile', 'aria-label': 'Edit my details' }, 'Edit')),
        isDelivery
          ? h(
              'div',
              { class: 'addr' },
              h('strong', null, S.profile.name),
              h('span', null, S.profile.phone),
              h('span', null, shortAddress(S.profile)),
              S.profile.landmark ? h('span', { class: 'muted small' }, `Landmark: ${S.profile.landmark}`) : null,
              S.profile.location ? h('span', { class: 'pin-note' }, icon('locate'), 'Map pin attached for the rider') : null
            )
          : h(
              'div',
              { class: 'addr' },
              h('strong', null, `${st.name}${st.branch ? ` · ${st.branch}` : ''}`),
              h('span', null, st.address),
              h('span', { class: 'muted small' }, `Under ${S.profile.name} · ${S.profile.phone}`)
            ),
        feeBox
      ),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'How will you pay?'),
        h(
          'div',
          { class: 'opts', role: 'radiogroup', 'aria-label': 'Payment' },
          (st.payments || []).map((p) =>
            h(
              'button',
              {
                type: 'button',
                role: 'radio',
                'data-key': `pay-${p.id}`,
                tabindex: co.payment === p.id ? '0' : '-1',
                class: `opt${co.payment === p.id ? ' selected' : ''}`,
                'aria-checked': String(co.payment === p.id),
                onclick: () => {
                  co.payment = p.id;
                  saveCheckout();
                  renderCurrent();
                },
              },
              h('span', { class: 'ring' }),
              h('span', { class: 'opt-text' }, h('strong', null, p.label), p.hint ? h('small', null, p.hint) : null)
            )
          )
        )
      ),
      h(
        'section',
        { class: 'card' },
        h(
          'label',
          { class: 'field plain' },
          h('span', { class: 'card-title' }, h('span', null, 'Notes for the store', h('em', null, '(optional)'))),
          h('textarea', {
            class: 'input',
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
      subtotal > 0 ? h(
        'section',
        { class: 'card sum' },
        h('div', { class: 'sum-row' }, h('span', null, 'Subtotal'), h('span', null, money(subtotal))),
        isDelivery
          ? h(
              'div',
              { class: 'sum-row' },
              h('span', null, q.km != null && !q.tooFar ? `Delivery · ${q.km} km` : 'Delivery'),
              q.fee != null ? h('span', null, money(q.fee)) : h('span', { class: 'muted' }, q.tooFar ? `Over ${maxKm} km` : 'Add your area')
            )
          : h('div', { class: 'sum-row' }, h('span', null, 'Pickup'), h('span', null, 'Free')),
        h('div', { class: 'sum-row total' }, h('span', null, 'Total'), h('span', null, money(total)))
      ) : null,
      h('p', { class: 'privacy' }, icon('chat'), h('span', null, "Your order opens in our Messenger chat. Tap Send there, and we'll reply to confirm it."))
    );

    // One label for each reason the order can't go yet. The long label loses "order" on narrow phones, so the total always shows.
    let label = h('span', { class: 'lbl' }, h('span', { class: 'lbl-long' }, 'Send order on Messenger'), h('span', { class: 'lbl-short' }, 'Send on Messenger'), ` · ${money(total)}`);
    let disabled = false;
    let act = sendOrder;
    if (!st.open) [label, disabled] = ["We're closed right now", true];
    else if (hasProblem) [label, disabled] = ['Fix the items marked above first', true];
    else if (belowMin) [label, disabled] = [`Minimum order is ${money(st.minimumOrder)}`, true];
    else if (S.offline) [label, disabled] = ['Waiting for a connection…', true];
    else if (isDelivery && q.tooFar) [label, disabled] = [`Too far for delivery (over ${maxKm} km)`, true];
    else if (isDelivery && q.km == null) [label, act] = ['Add your barangay to see the fee', () => (location.hash = '#/profile')];

    const sendBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-commit': true, disabled, onclick: () => act() }, disabled || act !== sendOrder ? null : icon('chat'), label);
    const offline = S.offline ? h('p', { class: 'foot-offline', role: 'status' }, icon('wifi'), "Your cart is safe. The button comes back when you're online.") : null;
    return subpage('Checkout', body, [cartNote(), undoNote(), offline, sendBtn]);
  }

  /** "Use my location" at checkout: the customer is usually at the delivery address, so the pin gives the exact fee. */
  function locateForFee(btn) {
    if (S.locating) return;
    if (!navigator.geolocation) return toast("This phone can't share its location. We'll use your barangay instead.");
    S.locating = true;
    btn.replaceChildren(icon('locate'), 'Finding you…');
    const done = () => {
      S.locating = false;
      if (S.page === 'cart' && !S.sheet) renderCurrent();
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        S.profile = { ...S.profile, location: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() } };
        LS.set('sw_profile', S.profile);
        buzz(12);
        done();
        const q = SWDelivery.quote(S.store, S.profile, 'delivery');
        toast(q.tooFar ? `You're about ${q.km}\u00a0km away: too far for delivery.` : `Got it: ${q.km}\u00a0km from the store.`);
      },
      (err) => {
        done();
        toast(err.code === 1 ? "Location is turned off for this page. We'll use your barangay instead." : "We couldn't find your location. We'll use your barangay instead.");
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  /** What "Order again" left out, as a note in the checkout's bottom bar (it covers nothing and goes away by itself). */
  function cartNote() {
    const text = S.cartNote;
    if (!text) return null;
    const note = h('p', { class: 'foot-offline', role: 'status' }, icon('alert'), h('span', null, text));
    clearTimeout(S.cartNoteTimer);
    S.cartNoteTimer = setTimeout(() => {
      if (S.cartNote === text) S.cartNote = '';
      note.remove();
    }, 12000);
    return note;
  }

  /** "Removed Sticky Wings · Undo" in the checkout's bottom bar. It goes away by itself, but waits while it is being pointed at or focused. */
  function undoNote() {
    const u = S.undo;
    if (!u) return null;
    const btn = h('button', { class: 'btn-link', type: 'button', onclick: u.put }, 'Undo');
    const note = h('p', { class: 'foot-undo', role: 'status' }, icon('trash'), h('span', null, `Removed ${u.name}`), btn);
    const leave = (ms) => {
      clearTimeout(S.undoTimer);
      S.undoTimer = setTimeout(() => {
        if (S.undo === u) S.undo = null;
        note.remove();
        placeToast();
      }, ms);
    };
    const hold = () => clearTimeout(S.undoTimer);
    note.addEventListener('pointerenter', hold);
    note.addEventListener('focusin', hold);
    note.addEventListener('pointerleave', () => leave(3000));
    note.addEventListener('focusout', () => leave(3000));
    leave(8000);
    if (u.focus) {
      u.focus = false;
      setTimeout(() => btn.isConnected && btn.focus({ preventScroll: true }));
    }
    return note;
  }

  /* ------------------------------------------------------------------ */
  /* Finish in Messenger                                                 */
  /* ------------------------------------------------------------------ */

  /** The line under the message: it is also copied (in case Messenger leaves the box empty), or how to copy it. */
  function paintCopied(el = $('#copy-note')) {
    const sent = S.sent;
    if (!el || !sent) return;
    const failed = sent.copied === false;
    el.classList.toggle('bad', failed);
    el.replaceChildren(
      icon(failed ? 'alert' : 'checkc'),
      h('span', null, failed ? "Copying didn't work on this phone: press and hold the order above to copy it." : 'Your order is also copied. If the message box in Messenger is empty, press and hold it and tap Paste.')
    );
  }

  /** After "Send order on Messenger": how to finish there, the message itself, and an empty cart once it's sent. */
  function viewSent() {
    // After a reload: the order sent from this cart is the Past-orders entry with this cart's id.
    if (!S.sent && S.checkout.ref) {
      const o = S.orders.find((x) => x.id === S.checkout.ref && x.text);
      if (o) S.sent = { id: o.id, text: o.text, total: o.total, copied: null };
    }
    const sent = S.sent;
    if (!sent || !S.cart.length) {
      return subpage(
        'Finish in Messenger',
        emptyState({
          art: 'chat',
          title: 'Nothing waiting to be sent',
          text: 'Your cart is empty. Pick something from the menu to start an order.',
          action: h('a', { class: 'btn btn-primary', href: '#/', onclick: goMenu }, 'See the menu'),
        })
      );
    }

    const copy = () =>
      SWDelivery.copy(sent.text).then((ok) => {
        sent.copied = ok;
        paintCopied();
        toast(ok ? 'Order copied.' : "Copying didn't work: press and hold the order to copy it.");
      });
    const open = () =>
      SWDelivery.send(S.store, sent.text).then((res) => {
        sent.copied = res.copied;
        paintCopied();
      });
    const done = () => {
      finishOrder();
      goMenu();
      toast("Thanks! We'll reply in Messenger.");
      celebrate();
    };

    const note = h('p', { class: 'copy-note', id: 'copy-note', role: 'status' });
    paintCopied(note);
    const body = h(
      'div',
      { class: 'page-body' },
      h(
        'section',
        { class: 'card sent-hero' },
        h('span', { class: 'sent-icon' }, icon('chat')),
        h('h2', { class: 'sent-title' }, 'Tap Send in Messenger'),
        h('p', { class: 'sent-sub' }, "We opened our Messenger chat with your order in it. Send it, and we'll reply to confirm your order and total.")
      ),
      h(
        'section',
        { class: 'card' },
        h(
          'ol',
          { class: 'how-steps sent-steps' },
          h('li', null, h('span', null, 'Check the message in Messenger.')),
          h('li', null, h('span', null, 'Tap ', h('strong', null, 'Send'), '.')),
          h('li', null, h('span', null, 'Wait for our reply: we confirm the order, the delivery fee and the time.'))
        )
      ),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'Your order', h('span', { class: 'muted small' }, money(sent.total))),
        h('pre', { class: 'msg', tabindex: '0', 'aria-label': 'The message for the store' }, sent.text),
        note,
        h(
          'div',
          { class: 'msg-acts' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': 'copy', onclick: copy }, icon('copy'), 'Copy order'),
          h('button', { class: 'btn btn-dark btn-sm', type: 'button', 'data-key': 'open', onclick: open }, icon('chat'), 'Open Messenger')
        )
      )
    );
    // Right where "Send order on Messenger" was: data-commit makes the second half of a double tap there do nothing.
    const doneBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-commit': true, 'data-key': 'done', onclick: done }, icon('check'), 'I sent it · Start a new order');
    return subpage('Finish in Messenger', body, doneBtn, '#/cart');
  }

  /* ------------------------------------------------------------------ */
  /* Past orders                                                         */
  /* ------------------------------------------------------------------ */

  /** Orders sent from this phone, newest first: the message as it was sent, and "Order again". */
  function viewOrders() {
    if (!S.orders.length) {
      return subpage(
        'Past orders',
        emptyState({
          art: 'receipt',
          title: 'No orders yet',
          text: 'Orders you send from this phone show up here, so you can order the same again in one tap.',
          action: h('a', { class: 'btn btn-primary', href: '#/', onclick: goMenu }, 'See the menu'),
        })
      );
    }

    const rows = S.orders.map((o, i) => {
      const when = fmtWhen(o.createdAt);
      const msg = o.text ? h('pre', { class: 'msg', id: `msg-${i}`, tabindex: '0', hidden: true, 'aria-label': `The message sent ${when}` }, o.text) : null;
      const toggleLabel = h('span', null, 'See the message');
      const toggle = msg
        ? h(
            'button',
            {
              class: 'btn-link msg-toggle',
              type: 'button',
              'aria-expanded': 'false',
              'aria-controls': `msg-${i}`,
              onclick: (e) => {
                const show = msg.hidden;
                msg.hidden = !show;
                e.currentTarget.setAttribute('aria-expanded', String(show));
                toggleLabel.textContent = show ? 'Hide the message' : 'See the message';
              },
            },
            toggleLabel,
            icon('arrow')
          )
        : null;
      const again =
        o.lines && o.lines.length
          ? h('button', { class: 'btn btn-sm btn-honey again-btn', type: 'button', 'aria-label': `Order again: ${when}`, onclick: (e) => orderAgain(o.lines, e.currentTarget.closest('.order-item')) }, 'Order again')
          : null;
      // The message opens right under its link; "Order again" stays at the bottom of the card.
      return h(
        'div',
        { class: 'card order-item' },
        h(
          'div',
          { class: 'order-row' },
          h('span', { class: 'when' }, when),
          h('span', { class: 'amt' }, money(o.total)),
          h('span', { class: 'kind' }, o.orderType === 'pickup' ? 'Pickup' : 'Delivery'),
          o.summary ? h('span', { class: 'what' }, shortSummary(o.summary)) : null,
          toggle
        ),
        msg,
        again
      );
    });

    return subpage('Past orders', h('div', { class: 'page-body' }, h('p', { class: 'page-note' }, 'Orders you sent from this phone. We confirm each one in Messenger.'), rows));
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
    if ((changed || forceRender) && (S.page === 'menu' || S.page === 'cart') && !S.sheet && !S.locating) renderCurrent();
  }

  function showBootError(err) {
    $('#app').replaceChildren(
      h(
        'div',
        { class: 'page' },
        emptyState({
          art: err.offline ? 'wifi' : 'alert',
          title: err.offline ? "You're offline" : "We couldn't load the menu",
          text: err.message,
          action: h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, 'Try again'),
        })
      )
    );
  }

  async function start() {
    try {
      await loadBootstrap();
    } catch (err) {
      showBootError(err);
      return;
    }
    if (!S.started) {
      S.started = true;
      // After a reload the browser still has the pages before this one: keep counting from there.
      S.depth = history.state && typeof history.state.depth === 'number' ? history.state.depth : 0;
      history.replaceState({ depth: S.depth }, '');
      // A confirm sheet adds a history step without changing the address: Back (or its own buttons) lands here.
      window.addEventListener('popstate', () => {
        if (!S.sheet || !S.sheet.modal) return;
        if (history.state && typeof history.state.depth === 'number') S.depth = history.state.depth;
        const then = S.afterPop;
        S.afterPop = null;
        closeSheet(!!then, !!then);
        if (then) then();
      });
      window.addEventListener('hashchange', () => {
        if (history.state && typeof history.state.depth === 'number') {
          S.depth = history.state.depth;
        } else {
          S.depth += 1;
          history.replaceState({ depth: S.depth }, '');
        }
        route();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && S.sheet) S.sheet.onClose();
        radioKeys(e);
      });
      // Whenever the screen changes under the finger (a new page, a pop-up opening or closing), the next thing at
      // that spot is often a different button: "View cart" becomes "Send order on Messenger", which becomes
      // "I sent it · Start a new order"; "Save changes" sits over it too.
      // So for a moment after such a change, a second pointer tap on the same spot is ignored: it is the second
      // half of a double tap, not a decision. Taps anywhere else, and the keyboard, work at once.
      document.addEventListener(
        'pointerdown',
        (e) => {
          S.lastTap = { x: e.clientX, y: e.clientY, t: Date.now() };
        },
        true
      );
      // Sending an order, finishing it, removing a line or clearing details can't be taken back by accident (data-commit),
      // so those wait a full second before they trust a tap on the same spot; everything else only 0.6s.
      const echo = (e) => {
        const spot = S.guardSpot;
        const ms = e.target.closest && e.target.closest('[data-commit]') ? Math.max(S.guardMs || 0, 1000) : S.guardMs || 0;
        return e.detail > 0 && spot && Date.now() < (S.guardAt || 0) + ms && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) < 36;
      };
      // The second half of a double tap must not even move the focus (it would open the keyboard on a field).
      document.addEventListener('mousedown', (e) => echo(e) && e.preventDefault(), true);
      document.addEventListener(
        'click',
        (e) => {
          if (echo(e)) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true
      );
      window.addEventListener('offline', () => setOffline(true));
      window.addEventListener('online', () => {
        setOffline(false);
        refreshBootstrap();
      });
      if (navigator.onLine === false) setOffline(true);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') refreshBootstrap();
      });
      setInterval(() => document.visibilityState === 'visible' && refreshBootstrap(), 120000);
      // The sub-page bar's honey drip hides once you scroll, so it never covers content.
      window.addEventListener(
        'scroll',
        () => {
          document.body.classList.toggle('scrolled', window.scrollY > 8);
          paintChips();
        },
        { passive: true }
      );
      window.addEventListener('resize', () => {
        paintChips();
        placeToast();
      });
    }
    route(true);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  start();
})();
