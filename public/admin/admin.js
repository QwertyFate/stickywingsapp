'use strict';

/* Sticky Wings PH: store page. Open or close ordering, see every order sent from the ordering page, edit the menu
   (categories, foods, sizes and prices), mark items and flavors sold out, add photos and pick the ordering page design. */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'value' || key === 'disabled') el[key] = value;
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
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    belloff: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H4"/><path d="M10 20a2 2 0 0 0 4 0M3 3l18 18"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    sms: '<path d="M4 5h16v11H9l-5 4z"/>',
    map: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l-2-6H9M13 11l2-4h3M15 17l3-6"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
    warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    camera: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    refresh: '<path d="M20 5v5h-5M4 19v-5h5"/><path d="M19 10a7 7 0 0 0-12-3M5 14a7 7 0 0 0 12 3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };
  function icon(name) {
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return t.content.firstChild;
  }

  const A = {
    token: localStorage.getItem('sw_admin_token'),
    state: null,
    sig: '',
    timers: [],
    // Which menu form is open: null, { kind: 'category' }, { kind: 'category', id } or { kind: 'item', categoryId, itemId? }.
    editing: null,
    // Orders: the history from GET /api/admin/orders. Kept out of the state signature so a new order never wipes an open form.
    orders: {
      status: '',
      list: [],
      counts: { new: 0, done: 0, cancelled: 0, total: 0 },
      loaded: false,
      loading: false,
      error: '',
      updatedAt: 0,
    },
  };

  const money = (n) => `${(A.state && A.state.store.currencySymbol) || '₱'}${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

  /** "just now", "5 min ago", "2 h ago", then the day and time. */
  function timeAgo(iso) {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return '';
    const mins = Math.floor((Date.now() - t) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(t).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  const ORDER_STATUS_TEXT = { new: 'New', done: 'Done', cancelled: 'Cancelled' };

  function toast(message, kind = '') {
    let el = $('#toast');
    if (!el) {
      el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
      document.body.append(el);
    }
    el.textContent = message;
    el.className = `toast show ${kind}`;
    clearTimeout(A.toastTimer);
    A.toastTimer = setTimeout(() => (el.className = `toast ${kind}`), 3000);
  }

  async function api(url, opts = {}) {
    let res;
    try {
      res = await fetch(url, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${A.token || ''}` },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      const err = new Error('No internet connection. Retrying…');
      err.offline = true;
      throw err;
    }
    let data = {};
    try {
      data = await res.json();
    } catch {}
    if (res.status === 401 && url !== '/api/admin/login') {
      logout();
      throw new Error('Please log in again.');
    }
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  /** Who serves a saved photo, in plain words: ImageKit's CDN, Supabase Storage, or this site's own files. */
  function photoHost(url) {
    if (!url || url.startsWith('/')) return 'this site';
    if (/\/storage\/v1\/object\/public\//.test(url)) return 'Supabase Storage';
    try {
      return /(^|\.)ik\.imagekit\.io$/i.test(new URL(url).hostname) ? 'ImageKit' : new URL(url).hostname;
    } catch {
      return 'its host';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Alerts: sound, vibration, notifications, screen awake               */
  /* ------------------------------------------------------------------ */

  function logout() {
    A.token = null;
    localStorage.removeItem('sw_admin_token');
    A.timers.forEach(clearInterval);
    A.timers = [];
    showLogin();
  }

  function showLogin() {
    document.title = 'Store · Sticky Wings PH';
    const error = h('p', { class: 'error', role: 'alert' });
    const input = h('input', {
      type: 'password',
      inputmode: 'numeric',
      autocomplete: 'current-password',
      'aria-label': 'PIN',
      placeholder: '••••',
      maxlength: 12,
    });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Log in');
    const form = h('form', null, input, btn, error);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      error.textContent = '';
      try {
        const { token } = await api('/api/admin/login', { method: 'POST', body: { pin: input.value } });
        A.token = token;
        localStorage.setItem('sw_admin_token', token);
        startDashboard();
      } catch (err) {
        error.textContent = err.message;
        input.select();
      } finally {
        btn.disabled = false;
      }
    });
    $('#app').replaceChildren(
      h(
        'main',
        { class: 'login' },
        h('img', { src: '/icons/logo.svg', alt: '' }),
        h('h1', null, 'Sticky Wings Store'),
        h('p', { class: 'muted' }, 'Enter the store PIN to open or close ordering and mark items sold out.'),
        form
      )
    );
    input.focus();
  }

  /* ------------------------------------------------------------------ */
  /* Dashboard                                                           */
  /* ------------------------------------------------------------------ */

  async function startDashboard() {
    $('#app').replaceChildren(h('div', { class: 'boot' }, h('p', null, 'Loading…')));
    try {
      await loadState();
    } catch (err) {
      if (!A.token) return;
      $('#app').replaceChildren(
        h('div', { class: 'boot' }, h('p', null, err.message), h('button', { class: 'btn btn-primary', type: 'button', onclick: startDashboard }, 'Try again'))
      );
      return;
    }
    render(true);
    loadOrders(true);
    A.timers.forEach(clearInterval);
    A.timers = [
      setInterval(() => loadState().then(() => render()).catch(() => {}), 60000),
      // New orders every 20 s; paused while a menu form is being typed in, so typing is never lost.
      setInterval(() => {
        if (A.token && !A.editing && document.visibilityState === 'visible') loadOrders(true);
      }, 20000),
    ];
  }

  async function loadState() {
    A.state = await api('/api/admin/state');
  }

  function signature() {
    return JSON.stringify([A.state && A.state.storeOpen, A.state && [A.state.soldOut, A.state.soldOutFlavors, A.state.design, A.state.overrides, A.state.menu]]);
  }

  function render(force) {
    if (!A.state || !A.token) return;
    const sig = signature();
    if (!force && sig === A.sig) return;
    A.sig = sig;
    const y = window.scrollY;
    $('#app').replaceChildren(h('div', { class: 'admin-page' }, topBar(), alerts(), h('main', { class: 'board' }, ordersCard(), menuAdmin())));
    window.scrollTo(0, y);
    updateTitle();
  }

  function topBar() {
    const st = A.state.store;
    const open = A.state.storeOpen;
    return h(
      'header',
      { class: 'admin-top' },
      h(
        'a',
        { class: 'brand', href: '/admin/' },
        h('img', { src: '/icons/logo.svg', alt: '', width: 40, height: 40 }),
        h('span', { class: 'brand-text' }, h('strong', null, 'Store'), h('small', null, `${st.name}${st.branch ? ` · ${st.branch}` : ''}`))
      ),
      h(
        'div',
        { class: 'admin-top-actions' },
        h(
          'button',
          { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(open), onclick: () => setOpen(!open) },
          h('span', { class: 'track' }),
          open ? 'Taking orders' : 'Closed'
        ),
        h(
          'button',
          { class: 'icon-btn', type: 'button', 'aria-label': 'Log out', title: 'Log out', onclick: () => confirm('Log out of the store page?') && logout() },
          icon('logout')
        )
      )
    );
  }

  function alerts() {
    const w = A.state.warnings || {};
    const list = [];
    const setup = [];
    if (w.approximatePin) {
      setup.push(h('li', null, h('strong', null, "Set the shop's map pin. "), 'Delivery fees are measured from it; it is now Orani town centre. Put the exact spot in config/store.json ("location").'));
    }
    if (w.defaultPin) {
      setup.push(h('li', null, h('strong', null, 'Change the PIN. '), 'This page still uses 1234. Set ADMIN_PIN on the server.'));
    }
    if (w.readOnlyStorage) {
      setup.push(
        h(
          'li',
          null,
          h('strong', null, 'Add Supabase so changes are kept. '),
          'This site runs on Vercel, where its own files cannot be changed. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (and run supabase/schema.sql once), or price, photo, menu and order changes will be lost.'
        )
      );
    }
    if (w.schemaProblem) {
      setup.push(h('li', null, h('strong', null, 'Finish the Supabase setup. '), w.schemaProblem));
    }
    if (w.unconfirmedItems && w.unconfirmedItems.length) {
      setup.push(
        h(
          'li',
          null,
          h('strong', null, `Confirm ${w.unconfirmedItems.length} menu item${w.unconfirmedItems.length > 1 ? 's' : ''}. `),
          `Check the sizes and prices of ${w.unconfirmedItems.join(', ')}, then open each food's Edit in "Menu & categories" below and tick "Prices are final".`
        )
      );
    }
    if (w.placeholderFlavors) {
      setup.push(h('li', null, h('strong', null, 'Replace the flavor list. '), 'The flavors in config/menu.json are placeholders.'));
    }
    if (setup.length) {
      const box = h(
        'details',
        { class: `notice setup ${w.defaultPin ? 'notice-closed' : 'notice-warn'}` },
        h('summary', null, icon('warn'), h('strong', null, `Before going live: ${setup.length} thing${setup.length > 1 ? 's' : ''} to finish`)),
        h('ul', null, setup)
      );
      box.open = sessionStorage.getItem('sw_setup_open') === '1';
      box.addEventListener('toggle', () => sessionStorage.setItem('sw_setup_open', box.open ? '1' : '0'));
      list.push(box);
    }
    return list.length ? h('div', { class: 'alerts' }, list) : null;
  }

  async function saveState(body, msg) {
    try {
      A.state = await api('/api/admin/state', { method: 'PUT', body });
      if (msg) toast(msg);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function setOpen(open) {
    if (!open && !confirm('Stop taking orders? Customers can still see the menu, but cannot send an order.')) return;
    saveState({ storeOpen: open }, open ? 'Store is open. Taking orders.' : 'Store is closed. No new orders.');
  }

  /* ------------------------------------------------------------------ */
  /* Orders: every order the ordering page sent                           */
  /* (Supabase orders table, or data/orders.json, through the server)     */
  /* ------------------------------------------------------------------ */

  /** The tab title shows how many orders are waiting. */
  function updateTitle() {
    if (!A.token) return;
    const waiting = (A.orders.counts || {}).new || 0;
    document.title = waiting ? `(${waiting}) Orders · Sticky Wings PH` : 'Store · Sticky Wings PH';
  }

  /** Replace just the orders card, so refreshing orders never wipes a menu form that is being typed in. */
  function paintOrders() {
    updateTitle();
    const old = $('#app .orders-card');
    if (old) old.replaceWith(ordersCard());
  }

  /** Load the order history. Never throws: a failure is shown inside the card. */
  async function loadOrders(quiet = false) {
    const o = A.orders;
    if (o.loading) {
      o.again = true;
      return;
    }
    o.loading = true;
    try {
      const data = await api(`/api/admin/orders?limit=60${o.status ? `&status=${encodeURIComponent(o.status)}` : ''}`);
      const before = o.loaded ? o.counts.new : null;
      o.list = Array.isArray(data.orders) ? data.orders : [];
      o.counts = data.counts || o.counts;
      o.error = '';
      o.loaded = true;
      o.updatedAt = Date.now();
      if (before !== null && o.counts.new > before) {
        const fresh = o.list.find((x) => x.status === 'new');
        toast(fresh ? `New order #${fresh.code}` : 'New order');
      }
    } catch (err) {
      o.error = err.message;
      if (!quiet && A.token) toast(err.message, 'error');
    } finally {
      o.loading = false;
    }
    paintOrders();
    if (o.again) {
      o.again = false;
      loadOrders(quiet);
    }
  }

  function filterOrders(status) {
    if (A.orders.status === status) return;
    A.orders.status = status;
    A.orders.loaded = false;
    paintOrders();
    loadOrders(true);
  }

  /** Mark an order done, cancelled, or new again (reopen). */
  async function setOrderStatus(order, status) {
    try {
      await api(`/api/admin/orders/${encodeURIComponent(order.id)}`, { method: 'PUT', body: { status } });
      toast(status === 'new' ? `Order #${order.code} is back in New` : `Order #${order.code} marked ${ORDER_STATUS_TEXT[status] || status}`);
    } catch (err) {
      toast(err.message, 'error');
    }
    await loadOrders(true);
  }

  async function removeOrder(order) {
    if (!confirm(`Delete order #${order.code}? The customer's message in Messenger stays; only this copy is removed.`)) return;
    try {
      await api(`/api/admin/orders/${encodeURIComponent(order.id)}`, { method: 'DELETE' });
      toast(`Order #${order.code} deleted`);
    } catch (err) {
      toast(err.message, 'error');
    }
    await loadOrders(true);
  }

  async function copyOrderMessage(order) {
    const ok = await copyText(order.message || '');
    toast(ok ? `Order #${order.code} message copied` : 'Could not copy the message.', ok ? '' : 'error');
  }

  /* ------------------------------------------------------------------ */
  /* Prices & photos: saved through the server (JSON file or Supabase)    */
  /* ------------------------------------------------------------------ */

  /** One order: who, what, how much, and the buttons the store needs. */
  function orderCard(order) {
    const c = order.customer || {};
    const address = [c.street, c.barangay, c.city].filter(Boolean).join(', ');
    const dial = c.phone ? String(c.phone).replace(/[^\d+]/g, '') : '';
    const loc = c.location && Number.isFinite(Number(c.location.lat)) && Number.isFinite(Number(c.location.lng)) ? c.location : null;
    const links = [];
    if (dial) links.push(h('a', { href: `tel:${dial}` }, icon('phone'), c.phone));
    if (dial) links.push(h('a', { href: `sms:${dial}` }, icon('sms'), 'Text'));
    if (loc) links.push(h('a', { href: `https://www.google.com/maps?q=${loc.lat},${loc.lng}`, target: '_blank', rel: 'noopener' }, icon('map'), 'Map pin'));
    else if (address) links.push(h('a', { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, target: '_blank', rel: 'noopener' }, icon('map'), 'Map'));
    const isPickup = order.orderType === 'pickup';
    const flavorNames = new Map(((A.state.menu && A.state.menu.flavors) || []).map((f) => [f.id, f.name]));
    const lines = (order.lines || []).map((l) =>
      h(
        'li',
        null,
        h('span', { class: 'q' }, `${l.qty}×`),
        h(
          'div',
          null,
          h('div', { class: 'n' }, l.variant && l.variant !== 'Regular' ? `${l.name} · ${l.variant}` : l.name),
          l.flavors && l.flavors.length ? h('div', { class: 'm' }, `Sauces: ${l.flavors.map((id) => flavorNames.get(id) || id).join(', ')}`) : null,
          l.note ? h('div', { class: 'm' }, `Note: ${l.note}`) : null
        ),
        h('span', { class: 'p' }, money(l.lineTotal))
      )
    );
    const actions = [];
    if (order.status === 'new') {
      actions.push(h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => setOrderStatus(order, 'done') }, 'Mark done'));
      actions.push(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => setOrderStatus(order, 'cancelled') }, 'Cancel order'));
    } else {
      actions.push(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => setOrderStatus(order, 'new') }, icon('refresh'), 'Reopen'));
    }
    actions.push(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copyOrderMessage(order) }, icon('copy'), 'Copy message'));
    actions.push(h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: () => removeOrder(order) }, icon('trash'), 'Delete'));
    return h(
      'article',
      { class: `ocard${order.status === 'new' ? ' is-pending' : order.status === 'done' ? ' is-done' : ' is-cancelled'}` },
      h(
        'div',
        { class: 'ocard-head' },
        h('span', { class: 'code' }, `#${order.code || '····'}`),
        h('span', { class: `tag ${order.status}` }, ORDER_STATUS_TEXT[order.status] || order.status),
        h('span', { class: 'ago', title: order.createdAt ? new Date(order.createdAt).toLocaleString('en-PH') : '' }, timeAgo(order.createdAt))
      ),
      h(
        'div',
        { class: 'tags' },
        h('span', { class: `tag ${isPickup ? 'pickup' : 'delivery'}` }, icon(isPickup ? 'bag' : 'bike'), isPickup ? 'Pickup' : 'Delivery'),
        order.payment ? h('span', { class: `tag${/gcash/i.test(order.payment) ? ' gcash' : ''}` }, order.payment) : null
      ),
      h(
        'div',
        { class: 'cust' },
        h('strong', null, c.name || 'Customer'),
        c.phone ? h('span', null, c.phone) : null,
        address ? h('span', null, address) : null,
        c.landmark ? h('span', { class: 'muted small' }, `Landmark: ${c.landmark}`) : null,
        links.length ? h('div', { class: 'links' }, links) : null
      ),
      lines.length ? h('ul', { class: 'oitems' }, lines) : null,
      order.notes ? h('div', { class: 'onotes' }, h('strong', null, 'Note: '), order.notes) : null,
      h(
        'div',
        { class: 'otot' },
        h('div', { class: 'sum-row' }, h('span', null, 'Subtotal'), h('span', null, money(order.subtotal))),
        isPickup
          ? null
          : h(
              'div',
              { class: 'sum-row' },
              h('span', null, `Delivery${order.distanceKm != null ? ` (${order.distanceKm} km)` : ''}`),
              h('span', null, money(order.deliveryFee))
            ),
        h('div', { class: 'sum-row total' }, h('span', null, 'Total'), h('span', null, money(order.total)))
      ),
      h('div', { class: 'oactions' }, actions)
    );
  }

  /** The orders card: tabs with counts, the list, and a refresh button. */
  function ordersCard() {
    const o = A.orders;
    const counts = o.counts || {};
    const tabs = [
      { id: '', label: 'All', n: counts.total || 0 },
      { id: 'new', label: 'New', n: counts.new || 0 },
      { id: 'done', label: 'Done', n: counts.done || 0 },
      { id: 'cancelled', label: 'Cancelled', n: counts.cancelled || 0 },
    ];
    let body;
    if (o.error && !o.loaded) {
      body = h('p', { class: 'muted small' }, `Could not load orders: ${o.error}`);
    } else if (!o.loaded) {
      body = h('p', { class: 'muted small' }, 'Loading orders…');
    } else if (!o.list.length) {
      body = h(
        'div',
        { class: 'empty-board' },
        icon('inbox'),
        h('strong', null, o.status ? `No ${ORDER_STATUS_TEXT[o.status].toLowerCase()} orders` : 'No orders yet'),
        h('p', null, 'Every order sent from the ordering page shows up here, with the total and the message the customer sends on Messenger.')
      );
    } else {
      body = h('div', { class: 'ocards' }, o.list.map((order) => orderCard(order)));
    }
    return h(
      'section',
      { class: 'card orders-card' },
      h(
        'div',
        { class: 'card-title' },
        h('span', null, 'Orders'),
        h(
          'div',
          { class: 'order-tools' },
          h('span', { class: 'muted small' }, o.updatedAt ? `Updated ${timeAgo(new Date(o.updatedAt).toISOString())}` : ''),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => loadOrders() }, icon('refresh'), 'Refresh')
        )
      ),
      h(
        'div',
        { class: 'tabs order-tabs', role: 'tablist' },
        tabs.map((t) =>
          h(
            'button',
            {
              class: `tab${o.status === t.id ? ' active' : ''}`,
              type: 'button',
              role: 'tab',
              'aria-selected': String(o.status === t.id),
              onclick: () => filterOrders(t.id),
            },
            t.label,
            h('span', { class: `n${t.id === 'new' && t.n ? ' hot' : ''}` }, String(t.n))
          )
        )
      ),
      o.error && o.loaded ? h('p', { class: 'muted small' }, `Could not refresh orders: ${o.error}`) : null,
      body
    );
  }

  let uploading = false;

  /** Shrink a chosen photo to at most maxSide pixels and hand it back as a JPEG data URL. */
  function shrinkPhoto(file, maxSide = 1200) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch {
          reject(new Error('That photo could not be prepared. Try a JPEG or PNG.'));
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('That file could not be read as a photo.'));
      };
      img.src = url;
    });
  }

  async function uploadPhoto(item, file) {
    if (!file || uploading) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Please choose a JPEG, PNG or WebP photo.', 'error');
    uploading = true;
    toast(`Saving the photo for ${item.name}…`);
    try {
      const dataUrl = await shrinkPhoto(file);
      A.state = await api('/api/admin/photos', { method: 'POST', body: { itemId: item.id, dataUrl } });
      const url = ((A.state.overrides || {}).photos || {})[item.id];
      toast(`Photo saved for ${item.name} · served from ${photoHost(url)}`);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      uploading = false;
    }
  }

  async function removePhoto(item) {
    if (!confirm(`Remove the photo for ${item.name}?`)) return;
    try {
      A.state = await api(`/api/admin/photos/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      toast(`Photo removed for ${item.name}`);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function copyPhotoLink(url) {
    const ok = await copyText(url);
    toast(ok ? 'Photo link copied' : 'Could not copy the link. Press and hold it instead.', ok ? '' : 'error');
  }

  async function savePrices(item, inputs) {
    const overrides = (A.state.overrides && A.state.overrides.prices) || {};
    const prices = {};
    for (const input of inputs) {
      const key = input.dataset.key;
      const base = A.state.basePrices[key];
      if (input.value.trim() === '') {
        toast('Enter a price for each size.', 'error');
        input.focus();
        return;
      }
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0 || value > 100000) {
        toast('Enter a price from 0 to 100,000.', 'error');
        input.focus();
        return;
      }
      if (value === base) {
        if (overrides[key] !== undefined) prices[key] = null; // back to the menu.json price
      } else if (overrides[key] !== value) {
        prices[key] = value;
      }
    }
    if (!Object.keys(prices).length) return toast('No price changes.');
    try {
      A.state = await api('/api/admin/prices', { method: 'PUT', body: { prices } });
      toast(`${item.name} prices saved`);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function resetPrices(item) {
    const overrides = (A.state.overrides && A.state.overrides.prices) || {};
    const prices = {};
    for (const v of item.variants) if (overrides[`${item.id}:${v.id}`] !== undefined) prices[`${item.id}:${v.id}`] = null;
    if (!Object.keys(prices).length) return;
    try {
      A.state = await api('/api/admin/prices', { method: 'PUT', body: { prices } });
      toast(`${item.name} prices are back to the menu`);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Menu & categories: foods and categories added on the store page      */
  /* ------------------------------------------------------------------ */

  function edit(next) {
    A.editing = next;
    render(true);
    const form = $('.menu-editor .menu-form');
    if (form) form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /** Send a menu change; the answer is the fresh store-page state. */
  async function menuAction(url, opts, msg) {
    try {
      A.state = await api(url, opts);
      A.editing = null;
      if (msg) toast(msg);
      render(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /** Add a new category, or rename one that was added here. */
  function categoryForm(existing) {
    const input = h('input', { type: 'text', maxlength: '40', required: true, value: existing ? existing.name : '', placeholder: 'e.g. Drinks, Sides, Desserts', 'aria-label': 'Category name' });
    const form = h(
      'form',
      { class: 'menu-form' },
      h('h3', { class: 'menu-form-title' }, existing ? `Rename ${existing.name}` : 'Add a category'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Category name'), input),
      h(
        'div',
        { class: 'form-actions' },
        h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, existing ? 'Save name' : 'Add category'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => edit(null) }, 'Cancel')
      )
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) {
        toast('Enter a category name.', 'error');
        input.focus();
        return;
      }
      if (existing) menuAction(`/api/admin/menu/categories/${encodeURIComponent(existing.id)}`, { method: 'PUT', body: { name } }, `Category renamed to ${name}`);
      else menuAction('/api/admin/menu/categories', { method: 'POST', body: { name } }, `Category "${name}" added`);
    });
    return form;
  }

  /** One size row of the food form: name, price, and how many sauces a customer can pick with it. */
  function sizeRow(fields = {}) {
    const name = h('input', { type: 'text', maxlength: '30', required: true, value: fields.name || '', placeholder: 'e.g. Regular', 'aria-label': 'Size name' });
    const price = h('input', { type: 'number', min: '0', step: '1', inputmode: 'decimal', required: true, value: fields.price == null ? '' : String(fields.price), placeholder: '0', 'aria-label': 'Price' });
    const sauces = h('input', { type: 'number', min: '0', max: '6', step: '1', inputmode: 'numeric', value: String(fields.flavors || 0), 'aria-label': 'Sauces' });
    const row = h(
      'div',
      { class: 'size-row' },
      name,
      h('span', { class: 'price-box' }, h('i', { 'aria-hidden': 'true' }, (A.state.store && A.state.store.currencySymbol) || '₱'), price),
      sauces,
      h('button', { class: 'btn btn-ghost btn-sm size-remove', type: 'button', 'aria-label': `Remove the ${fields.name || 'new'} size`, title: 'Remove this size', onclick: () => row.remove() }, icon('trash'))
    );
    row.values = () => ({ id: fields.id || undefined, name: name.value.trim(), price: price.value, flavors: sauces.value });
    return row;
  }

  /** Add a food, or edit one that was added here: name, category, description, badge, sizes with prices and sauces. */
  function itemForm({ item, categoryId }) {
    const name = h('input', { type: 'text', maxlength: '60', required: true, value: item ? item.name : '', placeholder: 'e.g. Lemonade', 'aria-label': 'Food name' });
    const category = h('select', { 'aria-label': 'Category' }, A.state.menu.categories.map((c) => h('option', { value: c.id }, c.name)));
    category.value = categoryId || (A.state.menu.categories[0] || {}).id || '';
    const description = h('textarea', { maxlength: '200', placeholder: 'A short line under the name (optional)', 'aria-label': 'Description' });
    description.value = item ? item.description || '' : '';
    const badge = h('input', { type: 'text', maxlength: '20', value: item ? item.badge || '' : '', placeholder: 'e.g. New, Bestseller (optional)', 'aria-label': 'Badge' });
    // Foods whose sizes and prices are still placeholders: tick this once they have been checked.
    const checkFinal = item && item.confirmed === false ? h('input', { type: 'checkbox' }) : null;
    const sizes = h('div', { class: 'sizes' }, (item ? item.variants : [{}]).map((v) => sizeRow(v)));
    const form = h(
      'form',
      { class: 'menu-form' },
      h('h3', { class: 'menu-form-title' }, item ? `Edit ${item.name}` : 'Add a food'),
      h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Name'), name), h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Category'), category)),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Description ', h('em', null, '(optional)')), description),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Badge ', h('em', null, '(optional — shown next to the name)')), badge),
      checkFinal
        ? h('label', { class: 'check-field' }, checkFinal, h('span', null, 'Prices are final — hide the "check sizes and prices" reminder'))
        : null,
      h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label' }, 'Sizes & prices'),
        h('div', { class: 'sizes-head', 'aria-hidden': 'true' }, h('span', null, 'Size'), h('span', null, 'Price'), h('span', null, 'Sauces'), h('span', null, '')),
        sizes,
        h('button', { class: 'btn btn-ghost btn-sm add-size', type: 'button', onclick: () => sizes.append(sizeRow()) }, icon('plus'), 'Add another size'),
        h('span', { class: 'field-hint' }, 'Sauces = how many flavors a customer can pick with this size (0 = no sauce choice). Prices saved here become this food\'s own menu prices; a price change saved under "Prices & photos" is cleared.')
      ),
      h(
        'div',
        { class: 'form-actions' },
        h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, item ? 'Save changes' : 'Add food'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => edit(null) }, 'Cancel')
      )
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const foodName = name.value.trim();
      if (!foodName) {
        toast('Enter a name for the food.', 'error');
        name.focus();
        return;
      }
      const rows = [...sizes.querySelectorAll('.size-row')];
      if (!rows.length) {
        toast('Add at least one size.', 'error');
        return;
      }
      const variants = [];
      for (const row of rows) {
        const v = row.values();
        if (!v.name) {
          toast('Give every size a name.', 'error');
          row.querySelector('input').focus();
          return;
        }
        if (v.price === '' || !Number.isFinite(Number(v.price)) || Number(v.price) < 0 || Number(v.price) > 100000) {
          toast('Enter a price from 0 to 100,000 for every size.', 'error');
          row.querySelector('input[type="number"]').focus();
          return;
        }
        const flavors = Number(v.flavors || 0);
        if (!Number.isInteger(flavors) || flavors < 0 || flavors > 6) {
          toast('Sauces must be a whole number from 0 to 6.', 'error');
          row.querySelectorAll('input[type="number"]')[1].focus();
          return;
        }
        variants.push({ id: v.id, name: v.name, price: Number(v.price), flavors });
      }
      const body = { categoryId: category.value, name: foodName, description: description.value.trim(), badge: badge.value.trim(), variants };
      if (checkFinal && checkFinal.checked) body.confirmed = true;
      if (item) menuAction(`/api/admin/menu/items/${encodeURIComponent(item.id)}`, { method: 'PUT', body }, `${foodName} saved`);
      else menuAction('/api/admin/menu/items', { method: 'POST', body }, `${foodName} added to the menu`);
    });
    return form;
  }

  function removeItem(item) {
    const photo = ((A.state.overrides || {}).photos || {})[item.id];
    if (!confirm(`Remove "${item.name}" from the menu?${photo ? ' Its photo is removed too.' : ''}`)) return;
    menuAction(`/api/admin/menu/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' }, `${item.name} removed from the menu`);
  }

  function removeCategory(cat) {
    const count = cat.items.length;
    const what = count ? `the category "${cat.name}" and its ${count} ${count === 1 ? 'food' : 'foods'}` : `the category "${cat.name}"`;
    if (!confirm(`Remove ${what}?${count ? ' Their photos are removed too.' : ''}`)) return;
    menuAction(`/api/admin/menu/categories/${encodeURIComponent(cat.id)}`, { method: 'DELETE' }, `Category "${cat.name}" removed`);
  }

  /** Menu & categories: every category and food can be added, edited, moved to another category or removed here. */
  function menuEditorCard() {
    const { menu } = A.state;
    const e = A.editing || null;
    const addingCategory = e && e.kind === 'category' && !e.id;
    const renamingId = e && e.kind === 'category' && e.id ? e.id : '';
    let itemFormNode = null;
    if (e && e.kind === 'item') {
      // The food can be anywhere on the menu (it may have been moved to another category).
      const home = e.itemId ? menu.categories.find((c) => c.items.some((i) => i.id === e.itemId)) : null;
      const existing = home ? home.items.find((i) => i.id === e.itemId) : null;
      itemFormNode = itemForm({ item: existing || null, categoryId: e.categoryId || (home && home.id) || '' });
    }
    const addFood = (categoryId) => edit({ kind: 'item', categoryId });
    return h(
      'section',
      { class: 'card menu-editor' },
      h(
        'div',
        { class: 'card-title' },
        h('span', null, 'Menu & categories'),
        h(
          'div',
          { class: 'menu-editor-add' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => edit({ kind: 'category' }) }, icon('plus'), 'Add category'),
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => addFood((menu.categories[0] || {}).id || '') }, icon('plus'), 'Add food')
        )
      ),
      h(
        'p',
        { class: 'muted small' },
        'Everything on the menu can be changed, moved or removed here, config/menu.json foods included. Changes show on the ordering page right away, in every design. Photos and quick price changes are under "Prices & photos" below.'
      ),
      addingCategory ? categoryForm(null) : null,
      itemFormNode,
      menu.categories.length
        ? menu.categories.map((cat) =>
            h(
              'div',
              { class: 'cat-admin' },
              h(
                'div',
                { class: 'cat-admin-head' },
                h('strong', null, cat.name),
                h('span', { class: 'tag' }, `${cat.items.length} ${cat.items.length === 1 ? 'food' : 'foods'}`),
                h(
                  'div',
                  { class: 'cat-admin-actions' },
                  h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => edit({ kind: 'category', id: cat.id }) }, 'Rename'),
                  h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: () => removeCategory(cat) }, icon('trash'), 'Remove category')
                )
              ),
              renamingId === cat.id ? categoryForm(cat) : null,
              cat.items.length
                ? h(
                    'div',
                    { class: 'cat-admin-items' },
                    cat.items.map((item) =>
                      h(
                        'div',
                        { class: 'cat-admin-item' },
                        h(
                          'div',
                          { class: 'cat-admin-item-name' },
                          h('strong', null, item.name),
                          h(
                            'small',
                            null,
                            `${item.variants.map((v) => `${v.name} ${money(v.price)}`).join(' · ')}${item.soldOut ? ' · sold out' : ''}${item.image ? ' · has a photo' : ''}${item.confirmed === false ? ' · prices to check' : ''}`
                          )
                        ),
                        h(
                          'div',
                          { class: 'cat-admin-actions' },
                          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => edit({ kind: 'item', categoryId: cat.id, itemId: item.id }) }, 'Edit'),
                          h('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', onclick: () => removeItem(item) }, icon('trash'), 'Remove')
                        )
                      )
                    )
                  )
                : h('p', { class: 'muted small cat-admin-empty' }, 'No foods in this category yet.'),
              h('button', { class: 'btn btn-ghost btn-sm cat-add-item', type: 'button', onclick: () => addFood(cat.id) }, icon('plus'), `Add food to ${cat.name}`)
            )
          )
        : h('p', { class: 'muted small' }, 'No categories yet. Add a category first.')
    );
  }

  function itemEditor(item) {
    const overrides = A.state.overrides || { prices: {}, photos: {} };
    const prices = overrides.prices || {};
    const ownPhoto = (overrides.photos || {})[item.id];
    const symbol = (A.state.store && A.state.store.currencySymbol) || '₱';
    const inputs = item.variants.map((v) => {
      const key = `${item.id}:${v.id}`;
      const changed = prices[key] !== undefined;
      const input = h('input', {
        type: 'number',
        inputmode: 'decimal',
        min: '0',
        step: '1',
        value: String(v.price),
        class: changed ? 'changed' : null,
        'aria-label': `${item.name} ${v.name} price`,
      });
      input.dataset.key = key;
      return h(
        'label',
        { class: 'price-field' },
        h('span', null, v.name, changed ? h('em', null, `was ${money(A.state.basePrices[key])}`) : null),
        h('span', { class: 'price-box' }, h('i', { 'aria-hidden': 'true' }, symbol), input)
      );
    });
    const anyChanged = item.variants.some((v) => prices[`${item.id}:${v.id}`] !== undefined);
    const file = h('input', {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp',
      'aria-label': `Choose a photo for ${item.name}`,
      onchange: (e) => uploadPhoto(item, e.currentTarget.files[0]),
    });
    return h(
      'div',
      { class: 'item-edit' },
      h(
        'div',
        { class: 'item-edit-head' },
        h('span', { class: 'item-thumb' }, item.image ? h('img', { src: item.image, alt: '' }) : h('span', { class: 'item-thumb-empty' }, 'No photo')),
        h('div', { class: 'item-edit-name' }, h('strong', null, item.name), h('small', null, item.soldOut ? 'Sold out right now' : item.description || '')),
        h(
          'div',
          { class: 'item-edit-actions' },
          h('label', { class: 'btn btn-ghost btn-sm' }, icon('camera'), item.image ? 'Change photo' : 'Add photo', file),
          ownPhoto ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => removePhoto(item) }, icon('trash'), 'Remove') : null
        )
      ),
      // Photos added here live in ImageKit / Supabase Storage / this server; show where, and the link to share.
      ownPhoto
        ? h(
            'div',
            { class: 'item-photo-url muted small' },
            h('span', null, `Served from ${photoHost(ownPhoto)}:`),
            h('a', { href: ownPhoto, target: '_blank', rel: 'noopener' }, ownPhoto),
            h(
              'button',
              { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copyPhotoLink(ownPhoto) },
              icon('copy'),
              'Copy link'
            )
          )
        : null,
      h(
        'div',
        { class: 'price-edit' },
        inputs,
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => savePrices(item, inputs.map((field) => field.querySelector('input'))) }, 'Save prices'),
        anyChanged ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => resetPrices(item) }, icon('refresh'), 'Reset') : null
      )
    );
  }

  /** Where the store page's changes are kept, in plain words. */
  function savedWhereText() {
    const st = A.state.storage || {};
    if (!st.persistent) return 'This site runs on Vercel, where its own files cannot be changed: price, photo, menu and order changes cannot be saved until Supabase is set up.';
    const photos =
      {
        imagekit: 'photos are saved in ImageKit and served from its CDN',
        supabase: 'photos are saved in Supabase Storage',
        local: 'photos are saved in public/images/uploads/ on the server',
      }[st.photos] || 'photos are saved on the server';
    const stateWhere = st.state === 'supabase' ? 'Supabase' : 'data/state.json';
    const menuWhere = st.menu === 'supabase' ? 'Supabase' : 'data/menu.json';
    const ordersWhere = st.orders === 'supabase' ? 'Supabase' : 'data/orders.json';
    // Same place for all three: say it once ("saved in Supabase"), the way the README describes.
    if (stateWhere === menuWhere && menuWhere === ordersWhere) {
      const what = st.state === 'supabase' ? 'saved in Supabase' : 'saved in data/ (state.json, menu.json, orders.json)';
      return `Sold-out switches, price changes, the menu and orders are ${what}; ${photos}.`;
    }
    return `Sold-out switches and price changes are saved in ${stateWhere}; the menu in ${menuWhere}; orders in ${ordersWhere}; ${photos}.`;
  }

  function menuAdmin() {
    const { menu, soldOut, soldOutFlavors, storeOpen } = A.state;
    const toggle = (on, label, onClick) =>
      h('button', { class: 'switch light', type: 'button', role: 'switch', 'aria-checked': String(on), onclick: onClick }, h('span', { class: 'track' }), label);

    return h(
      'div',
      { class: 'menu-admin' },
      h(
        'section',
        { class: 'card' },
        h(
          'div',
          { class: 'row' },
          h('div', null, h('strong', null, 'Taking orders'), h('small', null, storeOpen ? 'Customers can order now.' : 'Customers can only browse.')),
          toggle(storeOpen, storeOpen ? 'Open' : 'Closed', () => setOpen(!storeOpen))
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'div',
            null,
            h('strong', null, 'Ordering page design'),
            h('small', null, { lab: 'Sauce Lab (dark & playful)', ticket: 'Kitchen Ticket (paper & bold)' }[A.state.design] || 'Honey Drip (light & classic)')
          ),
          h('a', { class: 'btn btn-ghost btn-sm', href: '/designs/' }, 'Change')
        )
      ),
      menuEditorCard(),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'Items'),
        menu.categories.flatMap((c) =>
          c.items.map((item) => {
            const available = !soldOut.includes(item.id);
            return h(
              'div',
              { class: 'row' },
              h(
                'div',
                null,
                h('strong', null, item.name),
                h('small', null, item.variants.map((v) => `${v.name} ${money(v.price)}`).join(' · '))
              ),
              toggle(available, available ? 'Available' : 'Sold out', () =>
                saveState(
                  { soldOut: available ? [...soldOut, item.id] : soldOut.filter((x) => x !== item.id) },
                  `${item.name} is ${available ? 'sold out' : 'available again'}`
                )
              )
            );
          })
        )
      ),
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, 'Prices & photos'),
        h('p', { class: 'muted small' }, 'Change a price or add a photo here and the ordering page shows it right away.'),
        menu.categories.flatMap((c) => c.items.map((item) => itemEditor(item)))
      ),
      menu.flavors.length
        ? h(
            'section',
            { class: 'card' },
            h('div', { class: 'card-title' }, 'Flavors'),
            menu.flavors.map((f) => {
              const available = !soldOutFlavors.includes(f.id);
              return h(
                'div',
                { class: 'row' },
                h('div', null, h('strong', null, f.name)),
                toggle(available, available ? 'Available' : 'Sold out', () =>
                  saveState(
                    { soldOutFlavors: available ? [...soldOutFlavors, f.id] : soldOutFlavors.filter((x) => x !== f.id) },
                    `${f.name} is ${available ? 'sold out' : 'available again'}`
                  )
                )
              );
            })
          )
        : null,
      h('p', { class: 'muted small' }, 'Orders sent from the ordering page are saved in Orders above, with the total worked out here from the menu. The customer also sends the order as a message in the store\'s Facebook Messenger; reply there to confirm.'),
      h('p', { class: 'muted small' }, savedWhereText()),
      h('p', { class: 'muted small' }, 'Categories, foods, sizes, prices and sauces edited above are saved with your other store changes and show on the ordering page right away. The flavor list still comes from config/menu.json; a food\'s price, photo, sold-out switch and "Prices are final" tick can be changed here.')
    );
  }

  /* ------------------------------------------------------------------ */

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !A.token) return;
    loadState().then(() => render()).catch(() => {});
    if (!A.editing) loadOrders(true);
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  if (A.token) startDashboard();
  else showLogin();
})();
