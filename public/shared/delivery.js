'use strict';

/* Sticky Wings PH: delivery distance, fee and the Messenger order message.
   Shared by every design, so all of them work out the same total and send the same message.

   Distance: from the store's map pin (config/store.json "location") to the customer.
   - With the customer's location pin: straight line × road factor (1.3), to 0.1 km.
   - Without it: the same from the centre of their barangay in Orani, or of their town.
   Fee: ₱40 for the first 2 km, then ₱10 for every km after that (a started km counts in full).
   Over 20 km: no delivery (pickup only). All numbers come from config/store.json "delivery". */
(() => {
  const D = {};

  const rad = (d) => (d * Math.PI) / 180;
  /** Straight-line distance in km between two {lat, lng}. */
  D.straightKm = (a, b) => {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(x));
  };

  D.rules = (store) => {
    const d = (store && store.delivery) || {};
    const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    return { firstKm: num(d.firstKm, 2), firstFee: num(d.firstFee, 40), perKm: num(d.perKm, 10), maxKm: num(d.maxKm, 20), roadFactor: num(d.roadFactor, 1.3) };
  };

  /** Road distance estimate in km (one decimal) from the store to a point. */
  D.roadKm = (store, point) => {
    if (!store || !store.location || !point) return null;
    const r = D.rules(store);
    return Math.round(D.straightKm(store.location, point) * r.roadFactor * 10) / 10;
  };

  /** ₱40 for the first 2 km, then ₱10 per started km. null when it is too far to deliver. */
  D.fee = (store, km) => {
    const r = D.rules(store);
    if (km == null || km > r.maxKm) return null;
    if (km <= r.firstKm) return r.firstFee;
    return r.firstFee + Math.ceil(km - r.firstKm - 1e-9) * r.perKm;
  };

  // "Doña", "dona", "Paking-Carbonero", "paking carbonero" all match.
  const norm = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\b(city of|city|municipality of|brgy\.?|barangay|bataan|province)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  /** True when the address is in the store's own town (an empty town counts as the store's town). */
  D.inHomeTown = (store, city) => {
    const c = norm(city);
    const home = norm((store && store.branch) || 'Orani');
    return !c || c === home || c.split(' ').includes(home);
  };

  /** The centre of the customer's barangay (in Orani) or town, from the store's list. */
  D.placeFor = (store, profile) => {
    if (!store || !profile) return null;
    const places = store.places || {};
    const brgys = places.barangays || {};
    const towns = places.towns || {};
    const city = norm(profile.city);
    const home = norm(store.branch || 'Orani');
    const inHomeTown = !city || city === home || city.split(' ').includes(home);
    if (inHomeTown) {
      const b = norm(profile.barangay);
      for (const [name, ll] of Object.entries(brgys)) if (norm(name) === b) return { name, kind: 'barangay', lat: ll[0], lng: ll[1] };
      return null;
    }
    for (const [name, ll] of Object.entries(towns)) if (city === norm(name) || city.split(' ').includes(norm(name))) return { name, kind: 'town', lat: ll[0], lng: ll[1] };
    return null;
  };

  /** Barangay names for suggestions, in the order of the store's list. */
  D.barangayNames = (store) => Object.keys((store && store.places && store.places.barangays) || {});

  /**
   * The delivery part of an order:
   * { type: 'pickup' } or
   * { type: 'delivery', km, fee, source: 'pin' | 'barangay' | 'town' | null, place, tooFar, maxKm }
   */
  D.quote = (store, profile, orderType) => {
    if (orderType === 'pickup') return { type: 'pickup', fee: 0, km: null, source: null };
    const r = D.rules(store);
    let km = null;
    let source = null;
    let place = null;
    const pin = profile && profile.location;
    if (pin && Number.isFinite(pin.lat) && Number.isFinite(pin.lng)) {
      km = D.roadKm(store, pin);
      source = 'pin';
    } else {
      place = D.placeFor(store, profile);
      if (place) {
        km = D.roadKm(store, place);
        source = place.kind;
      }
    }
    const tooFar = km != null && km > r.maxKm;
    return { type: 'delivery', km, source, place, tooFar, maxKm: r.maxKm, fee: tooFar ? null : D.fee(store, km) };
  };

  /** One line that explains where the fee comes from, for the checkout. */
  D.explain = (q, money, store) => {
    const r = D.rules(store);
    if (q.type === 'pickup') return 'Pickup: no delivery fee.';
    if (q.km == null) return 'Share your location or choose your barangay so we can work out the delivery fee.';
    if (q.tooFar) return `You are about ${q.km} km away. We deliver up to ${q.maxKm} km, so this order can only be picked up.`;
    const from = q.source === 'pin' ? 'from your map pin' : q.source === 'barangay' ? `estimated from ${q.place.name}` : `estimated from ${q.place.name} town centre`;
    return `${q.km} km by road (${from}): ${money(q.fee)}. ${money(r.firstFee)} covers the first ${r.firstKm} km, then ${money(r.perKm)} per km.`;
  };

  /* ------------------------------------------------------------------ */
  /* The Messenger message                                               */
  /* ------------------------------------------------------------------ */

  const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

  /** Short code for an order: shown in the Messenger message and next to the order on the store page. */
  D.orderRef = (ref) => String(ref || '').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();

  /** How the customer pays, in the message's words (the same on every design and on the server). */
  D.paymentText = (store, orderType, paymentId) => {
    const pay = ((store && store.payments) || []).find((p) => p.id === paymentId);
    if (!pay) return '';
    if (pay.id === 'cash') return orderType === 'pickup' ? 'Cash at pickup' : 'Cash on delivery';
    if (pay.id === 'gcash') return 'GCash (please send your GCash details)';
    return pay.label;
  };

  /**
   * order = { store, profile, lines: [{ qty, name, variant, flavors: [names], note, lineTotal }],
   *           orderType, payment (label), notes, quote, subtotal, total, ref (short code, optional) }
   */
  D.message = (order) => {
    const { store, profile: p, lines, quote: q } = order;
    const out = [];
    out.push(`NEW ORDER · ${store.name}${store.branch ? ` (${store.branch})` : ''}`);
    if (order.ref) out.push(`Ref: ${order.ref}`);
    out.push('');
    for (const l of lines) {
      out.push(`${l.qty}× ${l.name}${l.variant ? ` (${l.variant})` : ''}: ${peso(l.lineTotal)}`);
      if (l.flavors && l.flavors.length) out.push(`   Sauce: ${l.flavors.join(', ')}`);
      if (l.note) out.push(`   Note: ${l.note}`);
    }
    out.push('');
    out.push(`Subtotal: ${peso(order.subtotal)}`);
    if (q.type === 'pickup') out.push('Pickup at the store: no delivery fee');
    else out.push(`Delivery fee (${q.km} km): ${peso(q.fee)}`);
    out.push(`TOTAL: ${peso(order.total)}`);
    out.push(`Payment: ${order.payment}`);
    out.push('');
    out.push(`Name: ${p.name}`);
    out.push(`Mobile: ${p.phone}`);
    if (q.type === 'delivery') {
      out.push(`Address: ${[p.street, p.barangay, p.city].filter(Boolean).join(', ')}`);
      if (p.landmark) out.push(`Landmark: ${p.landmark}`);
      if (p.location) out.push(`Map pin: https://maps.google.com/?q=${p.location.lat},${p.location.lng}`);
      out.push(q.source === 'pin' ? `Distance: ${q.km} km by road (from the map pin)` : `Distance: about ${q.km} km (estimated from ${q.place.kind === 'town' ? `${q.place.name} town centre` : q.place.name})`);
    } else {
      out.push(`Pickup at: ${store.address}`);
    }
    if (order.notes) {
      out.push('');
      out.push(`Note for the store: ${order.notes}`);
    }
    out.push('');
    out.push('Please confirm my order. (Sent from the Sticky Wings order page)');
    return out.join('\n');
  };

  /** The m.me link, with the message pre-filled when it is short enough for the link. */
  D.messengerLink = (store, text) => {
    const base = String((store && store.messengerUrl) || '').replace(/\?.*$/, '');
    if (!base) return '';
    const q = encodeURIComponent(text);
    return q.length <= 2000 ? `${base}?text=${q}` : base;
  };

  // Starts copying at once (still inside the tap, which browsers require), finishes later.
  D.copy = async (text) => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  };

  /* ------------------------------------------------------------------ */
  /* The store's copy of the order                                        */
  /* ------------------------------------------------------------------ */

  /** What the server needs to save an order: ids only. It looks up names, prices and the delivery fee itself. */
  D.orderPayload = ({ ref, cart, checkout, profile }) => ({
    ref: ref || '',
    orderType: checkout.orderType,
    payment: checkout.payment,
    notes: checkout.notes || '',
    profile,
    lines: (cart || []).map((l) => ({ itemId: l.itemId, variantId: l.variantId, qty: l.qty, flavors: l.flavors || [], note: l.note || '' })),
  });

  /** Send the order to the store's records (saved in Supabase or data/orders.json). Never throws: Messenger still works offline. */
  D.saveOrder = (payload) =>
    fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then((res) =>
        res
          .json()
          .catch(() => ({}))
          .then((data) => ({ ok: res.ok, status: res.status, ...data }))
      )
      .catch(() => ({ ok: false, offline: true }));

  /** Copy the order (in case Messenger leaves the box empty), then open the store's Messenger chat. */
  // Both steps start inside the customer's tap: browsers only allow copying and opening a new tab from a tap.
  // With `order` (D.orderPayload) a copy is sent to the store's records straight away as well.
  D.send = async (store, text, order) => {
    const saved = order ? D.saveOrder(order) : null;
    const copying = D.copy(text);
    const link = D.messengerLink(store, text);
    if (link) {
      // A new tab or the Messenger app; if the browser blocks that, go there in this tab.
      const w = window.open(link, '_blank');
      if (w) w.opener = null;
      else window.location.href = link;
    }
    return { copied: await copying, link, saved };
  };

  // Browser: window.SWDelivery. Node (the server): require() gives the same helpers, for the delivery fee and the order message.
  if (typeof module === 'object' && module.exports) module.exports = D;
  if (typeof window !== 'undefined') window.SWDelivery = D;
})();
