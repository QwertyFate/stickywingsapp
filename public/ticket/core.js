'use strict';

/* Sticky Wings PH · "Kitchen Ticket" design: state, storage, menu + cart rules, and the order sent on Messenger.
   No framework, no build step. The other files (ui.js, views.js, main.js) add to the same window.TK. */
(() => {
  const TK = (window.TK = { hooks: {} });
  const $ = (sel, root = document) => root.querySelector(sel);
  TK.$ = $;

  /* ------------------------------------------------------------------ */
  /* Storage (same keys as the other designs: customers keep everything)  */
  /* ------------------------------------------------------------------ */

  const store = (area) => ({
    get(key, fallback) {
      try {
        const v = area.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        area.setItem(key, JSON.stringify(value));
      } catch {
        /* storage full or blocked: the app still works for this visit */
      }
    },
    remove(key) {
      try {
        area.removeItem(key);
      } catch {}
    },
  });
  const LS = store(localStorage);
  const SS = store(sessionStorage);
  TK.LS = LS;
  TK.SS = SS;

  /** Build DOM safely. Text children are always inserted as text, never as HTML. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key === 'html') el.innerHTML = value; // only ever our own static SVG strings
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
  TK.h = h;

  const uid = () => (self.crypto && crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  TK.uid = uid;
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
  TK.calm = () => REDUCED.matches;
  TK.buzz = (pattern = 12) => {
    if (!TK.calm() && navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {}
    }
  };

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  const S = (TK.S = {
    store: null,
    menu: null,
    profile: LS.get('sw_profile', null),
    cart: LS.get('sw_cart', []),
    orders: LS.get('sw_orders', []),
    checkout: LS.get('sw_checkout', { orderType: 'delivery', payment: 'cash', notes: '' }),
    page: null,
    pollTimer: null,
    refreshCurrent: null,
    deferredPrompt: null,
    placing: false,
    depth: 0,
    offline: false,
    cartNote: '',
    undo: null,
    sent: null,
  });

  const PH_MOBILE = /^(?:\+?63|0)?9\d{9}$/;

  /* ------------------------------------------------------------------ */
  /* Formatting                                                          */
  /* ------------------------------------------------------------------ */

  TK.money = (n) => `${(S.store && S.store.currencySymbol) || '₱'}${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
  TK.fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  TK.fmtWhen = (iso) => {
    const d = new Date(iso);
    const same = d.toDateString() === new Date().toDateString();
    return `${same ? 'Today' : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}, ${TK.fmtTime(iso)}`;
  };
  TK.telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
  TK.shortAddress = (p) => [p.street, p.barangay, p.city].filter(Boolean).join(', ');
  TK.firstName = (p) => (p && p.name ? p.name.split(' ')[0] : '');
  TK.showVariant = (name) => !!name && name !== 'Regular';
  /** Keep a name or number from breaking across two lines. */
  TK.whole = (text) => String(text).replace(/ /g, ' ');

  TK.greeting = () => {
    const hr = new Date().getHours();
    if (hr >= 5 && hr < 11) return ['Good morning', "Wings for breakfast? We won’t judge."];
    if (hr >= 11 && hr < 14) return ['Lunch time', 'What are you craving today?'];
    if (hr >= 14 && hr < 17) return ['Merienda time', 'Something sticky for the afternoon?'];
    if (hr >= 17 && hr < 21) return ['Good evening', 'Dinner tastes better with wings.'];
    return ['Hey, night owl', 'Late-night cravings? We got you.'];
  };

  /** A phone number for display: never split across two lines. */
  TK.phoneText = (raw) => TK.whole(TK.formatPhone(raw || ''));
  /** "Near the chapel" stays as typed; "blue gate" becomes "Near blue gate". */
  TK.landmarkText = (l) => (/^near\b/i.test(l) ? l : `Near ${l}`);

  TK.formatPhone = (raw) => {
    const digits = String(raw).replace(/[^\d]/g, '');
    const local = digits.startsWith('63') ? `0${digits.slice(2)}` : digits.startsWith('9') ? `0${digits}` : digits;
    return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : raw;
  };

  TK.validateDetails = (data) => {
    const errors = {};
    if (data.name.length < 2) errors.name = 'Please enter your name.';
    if (!PH_MOBILE.test(data.phone.replace(/[\s\-().]/g, ''))) errors.phone = 'Enter an 11-digit mobile number, like 0917 123 4567.';
    if (data.street.length < 3) errors.street = 'Please enter your house number and street.';
    if (data.barangay.length < 2) errors.barangay = 'Please enter your barangay.';
    if (data.city.length < 2) errors.city = 'Please enter your town or city.';
    // In Orani the barangay sets the delivery fee, so it has to be one of the 29.
    if (!errors.barangay && !errors.city && S.store && SWDelivery.inHomeTown(S.store, data.city) && !SWDelivery.placeFor(S.store, data)) {
      errors.barangay = `Choose your barangay from the list (Orani has ${SWDelivery.barangayNames(S.store).length}).`;
    }
    return errors;
  };

  /* ------------------------------------------------------------------ */
  /* Network                                                             */
  /* ------------------------------------------------------------------ */

  let probing = null;
  TK.setOffline = (off) => {
    if (S.offline === off) return;
    S.offline = off;
    document.body.classList.toggle('is-offline', off);
    if (TK.hooks.offline) TK.hooks.offline(off);
  };
  function probeConnection() {
    probing =
      probing ||
      fetch('/api/bootstrap', { cache: 'no-store' })
        .then((res) => TK.setOffline(!!res.headers.get('X-Offline')))
        .catch(() => TK.setOffline(true))
        .finally(() => (probing = null));
    return probing;
  }

  TK.api = async (url, opts = {}) => {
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
      if (navigator.onLine === false) TK.setOffline(true);
      else probeConnection();
      const err = new Error("We can’t reach Sticky Wings right now. Check your internet connection and try again.");
      err.offline = true;
      throw err;
    }
    // The service worker marks answers that came from its saved copy because the phone is offline.
    if (res.headers.get('X-Offline')) TK.setOffline(true);
    else if (S.offline && navigator.onLine !== false) TK.setOffline(false);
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
  };

  /** The store's own words (hints, notes, descriptions) get the same curly apostrophes as the rest of the app. */
  const TEXT_KEYS = new Set(['hint', 'deliveryFeeNote', 'description', 'note', 'label', 'hours']);
  const typeset = (v, key) => {
    if (typeof v === 'string') return TEXT_KEYS.has(key) ? v.replace(/(\w)'(\w)/g, '$1’$2') : v;
    if (Array.isArray(v)) return v.map((x) => typeset(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeset(x, k)]));
    return v;
  };

  TK.loadBootstrap = async () => {
    const data = typeset(await TK.api('/api/bootstrap'));
    S.store = data.store;
    S.menu = data.menu;
    TK.ensureCheckoutDefaults();
  };

  /* ------------------------------------------------------------------ */
  /* Menu + cart rules                                                   */
  /* ------------------------------------------------------------------ */

  TK.findItem = (id) => {
    for (const cat of S.menu.categories) {
      for (const item of cat.items) if (item.id === id) return { ...item, categoryId: cat.id };
    }
    return null;
  };
  TK.findFlavor = (id) => S.menu.flavors.find((f) => f.id === id);

  TK.fromPrice = (item) => Math.min(...item.variants.map((v) => v.price));
  TK.hasRange = (item) => item.variants.some((v) => v.price !== TK.fromPrice(item));

  TK.cartLines = () =>
    S.cart.map((line) => {
      const item = TK.findItem(line.itemId);
      const variant = item && item.variants.find((v) => v.id === line.variantId);
      const flavors = line.flavors.map(TK.findFlavor);
      let problem = '';
      if (!item || !variant) problem = 'No longer on the menu';
      else if (item.soldOut) problem = 'Sold out right now';
      else if (flavors.some((f) => !f)) problem = 'A sauce is no longer available';
      else if (flavors.some((f) => f.soldOut)) problem = `${flavors.find((f) => f.soldOut).name} is sold out`;
      return {
        ...line,
        // Only a sold-out sauce can be fixed by choosing again; a missing or sold-out item can only be removed.
        fixable: !!problem && !!item && !!variant && !item.soldOut && flavors.every(Boolean),
        item,
        variant,
        flavorNames: flavors.filter(Boolean).map((f) => f.name),
        problem,
        lineTotal: problem ? 0 : variant.price * line.qty,
      };
    });
  TK.cartCount = () => S.cart.reduce((sum, l) => sum + l.qty, 0);
  TK.cartSubtotal = () => TK.cartLines().reduce((sum, l) => sum + l.lineTotal, 0);

  TK.saveCart = () => {
    LS.set('sw_cart', S.cart);
    if (TK.hooks.cart) TK.hooks.cart();
  };
  TK.saveCheckout = () => LS.set('sw_checkout', S.checkout);
  TK.saveProfile = () => LS.set('sw_profile', S.profile);
  TK.saveOrders = () => LS.set('sw_orders', S.orders);

  TK.lineKey = (line) => [line.itemId, line.variantId, [...line.flavors].sort().join(','), line.note].join('|');

  /** Adds a line, or more of the same line. `at` puts a new line at that spot (used when a line is edited). */
  TK.addToCart = (line, at = -1) => {
    const key = TK.lineKey(line);
    const existing = S.cart.find((l) => l.key === key);
    if (existing) existing.qty = Math.min(99, existing.qty + line.qty);
    else if (at > -1) S.cart.splice(at, 0, { ...line, key });
    else S.cart.push({ ...line, key });
    TK.saveCart();
  };

  /** Cart lines from a placed order (the server keeps sauce names, the cart keeps ids). */
  TK.linesFromOrder = (o) =>
    (o.items || []).map((it) => ({
      itemId: it.itemId,
      variantId: it.variantId,
      qty: it.qty,
      note: it.note || '',
      flavors: (it.flavors || []).map((name) => (S.menu.flavors.find((f) => f.id === name || f.name === name) || {}).id || null),
    }));

  /** "1 × A, 1 × B, 1 × C + 2 more": short enough to show in full. */
  TK.shortSummary = (text) => {
    const parts = String(text)
      .split(', ')
      .map(TK.whole);
    return parts.length > 3 ? `${parts.slice(0, 3).join(', ')} + ${parts.length - 3} more` : parts.join(', ');
  };
  TK.orderSummary = (o) => (o.items || []).map((it) => `${it.qty} × ${it.name}${TK.showVariant(it.variant) ? ` (${it.variant})` : ''}`).join(', ');

  /** Puts a past order's lines back in the cart. Returns what happened so the page can say it in its own words. */
  TK.reorder = (lines) => {
    let added = 0;
    const leftOut = new Set();
    const toSwap = new Set();
    for (const l of lines || []) {
      const item = TK.findItem(l.itemId);
      const variant = item && item.variants.find((v) => v.id === l.variantId);
      const flavors = (l.flavors || []).map((id) => id && TK.findFlavor(id));
      if (!item || !variant || flavors.some((f) => !f) || item.soldOut) leftOut.add(item ? item.name : 'one item');
      else {
        // A sold-out sauce doesn't lose the whole item: it goes in the cart, marked, with "Change sauce".
        flavors.filter((f) => f.soldOut).forEach((f) => toSwap.add(f.name));
        TK.addToCart({ itemId: item.id, variantId: variant.id, qty: Math.max(1, Math.min(99, l.qty || 1)), flavors: flavors.map((f) => f.id), note: l.note || '' });
        added += 1;
      }
    }
    TK.buzz(15);
    return { added, leftOut: [...leftOut], toSwap: [...toSwap] };
  };
  TK.listOf = (names) => names.map(TK.whole).join(', ').replace(/, ([^,]*)$/, ' and $1');

  TK.ensureCheckoutDefaults = () => {
    const st = S.store;
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes && st.orderTypes[t]);
    if (!types.includes(S.checkout.orderType)) S.checkout.orderType = types[0] || 'delivery';
    const pays = (st.payments || []).map((p) => p.id);
    if (!pays.includes(S.checkout.payment)) S.checkout.payment = pays[0];
  };

  /* ------------------------------------------------------------------ */
  /* Sending the order on Messenger                                      */
  /* ------------------------------------------------------------------ */

  /** Everything the cart page and the message need: lines, delivery quote, totals. */
  TK.orderNow = () => {
    const lines = TK.cartLines();
    const subtotal = TK.cartSubtotal();
    const quote = SWDelivery.quote(S.store, S.profile, S.checkout.orderType);
    const total = subtotal + (quote.fee || 0);
    return { lines, subtotal, quote, total };
  };

  const paymentText = () => {
    const pay = (S.store.payments || []).find((p) => p.id === S.checkout.payment);
    if (!pay) return '';
    if (pay.id === 'cash') return S.checkout.orderType === 'pickup' ? 'Cash at pickup' : 'Cash on delivery';
    if (pay.id === 'gcash') return 'GCash (please send your GCash details)';
    return pay.label;
  };

  /** The message the store receives in Messenger. */
  TK.orderText = () => {
    const o = TK.orderNow();
    return SWDelivery.message({
      store: S.store,
      profile: S.profile,
      lines: o.lines.map((l) => ({ qty: l.qty, name: l.item.name, variant: TK.showVariant(l.variant.name) ? l.variant.name : '', flavors: l.flavorNames, note: l.note, lineTotal: l.lineTotal })),
      orderType: S.checkout.orderType,
      payment: paymentText(),
      notes: (S.checkout.notes || '').trim(),
      quote: o.quote,
      subtotal: o.subtotal,
      total: o.total,
      ref: SWDelivery.orderRef(S.checkout.ref),
    });
  };

  /** Opens the store's Messenger chat with the order filled in (and copied, in case the box stays empty). */
  TK.sendOrder = () => {
    if (!S.profile) return TK.hooks.go('#/details');
    const o = TK.orderNow();
    if (!S.checkout.ref) {
      S.checkout.ref = uid();
      TK.saveCheckout();
    }
    const text = TK.orderText();
    // Kept on this phone for "Order again": one entry per cart, however many times it is sent.
    const entry = {
      id: S.checkout.ref,
      createdAt: new Date().toISOString(),
      total: o.total,
      orderType: S.checkout.orderType,
      summary: o.lines.map((l) => `${l.qty} × ${l.item.name}${TK.showVariant(l.variant.name) ? ` (${l.variant.name})` : ''}`).join(', '),
      lines: S.cart.map((l) => ({ itemId: l.itemId, variantId: l.variantId, qty: l.qty, flavors: l.flavors, note: l.note })),
      text,
    };
    S.orders = [entry, ...S.orders.filter((x) => x.id !== entry.id)].slice(0, 30);
    TK.saveOrders();
    S.sent = { id: entry.id, text, total: o.total, copied: null };
    TK.buzz([15, 40, 15]);
    // A copy also goes to the store's records (order history on the store page); Messenger opens either way.
    SWDelivery.send(S.store, text, SWDelivery.orderPayload({ ref: S.checkout.ref, cart: S.cart, checkout: S.checkout, profile: S.profile })).then((res) => {
      S.sent.copied = res.copied;
      if (TK.hooks.sentUpdate) TK.hooks.sentUpdate();
    });
    TK.hooks.go('#/sent');
  };

  /** After the customer has sent it: empty the cart for the next order (the order stays in Past orders). */
  TK.finishOrder = () => {
    S.cart = [];
    TK.saveCart();
    S.checkout.notes = '';
    delete S.checkout.ref;
    TK.saveCheckout();
    S.sent = null;
  };

  /* ------------------------------------------------------------------ */
  /* "Add to Home Screen"                                                */
  /* ------------------------------------------------------------------ */

  const UA = navigator.userAgent;
  TK.IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  TK.IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\//i.test(UA);
  TK.isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  TK.installMode = () => {
    if (TK.isStandalone()) return null;
    if (S.deferredPrompt) return 'prompt';
    if (TK.IN_APP) return 'inapp';
    if (TK.IS_IOS) return 'ios';
    return null;
  };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    S.deferredPrompt = e;
    if (TK.hooks.install) TK.hooks.install();
  });
  window.addEventListener('appinstalled', () => {
    S.deferredPrompt = null;
    if (TK.hooks.install) TK.hooks.install();
    if (TK.hooks.toast) TK.hooks.toast('Sticky Wings is on your home screen!');
  });
  TK.doInstall = async () => {
    if (S.deferredPrompt) {
      const prompt = S.deferredPrompt;
      S.deferredPrompt = null;
      prompt.prompt();
      try {
        await prompt.userChoice;
      } catch {}
      if (TK.hooks.install) TK.hooks.install();
      return;
    }
    TK.hooks.go('#/install');
  };
})();
