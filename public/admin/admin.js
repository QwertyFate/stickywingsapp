'use strict';

/* Sticky Wings PH: store page. Open or close ordering, mark items and flavors sold out, pick the ordering page design.
   Orders arrive in the store's Facebook Messenger; this page does not receive them. */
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
  };

  const money = (n) => `${(A.state && A.state.store.currencySymbol) || '₱'}${Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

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
    A.timers.forEach(clearInterval);
    A.timers = [setInterval(() => loadState().then(() => render()).catch(() => {}), 60000)];
  }

  async function loadState() {
    A.state = await api('/api/admin/state');
  }

  function signature() {
    return JSON.stringify([A.state && A.state.storeOpen, A.state && [A.state.soldOut, A.state.soldOutFlavors, A.state.design, A.state.overrides]]);
  }

  function render(force) {
    if (!A.state || !A.token) return;
    const sig = signature();
    if (!force && sig === A.sig) return;
    A.sig = sig;
    const y = window.scrollY;
    $('#app').replaceChildren(h('div', { class: 'admin-page' }, topBar(), alerts(), h('main', { class: 'board' }, menuAdmin())));
    window.scrollTo(0, y);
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
          'This site runs on Vercel, where its own files cannot be changed. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (and run supabase/schema.sql once), or price and photo changes will be lost.'
        )
      );
    }
    if (w.unconfirmedItems && w.unconfirmedItems.length) {
      setup.push(
        h(
          'li',
          null,
          h('strong', null, `Confirm ${w.unconfirmedItems.length} menu item${w.unconfirmedItems.length > 1 ? 's' : ''}. `),
          `Check names, pieces and prices in config/menu.json, then set "confirmed": true: ${w.unconfirmedItems.join(', ')}.`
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
  /* Prices & photos: saved through the server (JSON file or Supabase)    */
  /* ------------------------------------------------------------------ */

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
    if (!st.persistent) return 'This site runs on Vercel, where its own files cannot be changed: price and photo changes cannot be saved until Supabase is set up.';
    const photos =
      {
        imagekit: 'photos are saved in ImageKit and served from its CDN',
        supabase: 'photos are saved in Supabase Storage',
        local: 'photos are saved in public/images/uploads/ on the server',
      }[st.photos] || 'photos are saved on the server';
    if (st.state === 'supabase') return `Sold-out switches and price changes are saved in Supabase; ${photos}.`;
    return `Sold-out switches and price changes are saved in data/state.json; ${photos}.`;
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
      h('p', { class: 'muted small' }, 'Orders arrive as messages in the store\'s Facebook Messenger, with the items, the address, the distance and the total. Reply there to confirm.'),
      h('p', { class: 'muted small' }, savedWhereText()),
      h('p', { class: 'muted small' }, 'Names, descriptions, flavors and sizes are in config/menu.json on the server. Changes show up right away.')
    );
  }

  /* ------------------------------------------------------------------ */

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && A.token) loadState().then(() => render()).catch(() => {});
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  if (A.token) startDashboard();
  else showLogin();
})();
