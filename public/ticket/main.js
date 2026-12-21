'use strict';

/* Kitchen Ticket: the shell (top rail, tab bar, dock), the router and the double-tap guard. */
(() => {
  const { h, S, $, icon, money } = TK;
  const VIEWS = () => {
    TK.views.ticket = TK.views.ticket || TK.views.cart; // old links to #/ticket
    return TK.views;
  };

  /* ------------------------------------------------------------------ */
  /* Shell                                                               */
  /* ------------------------------------------------------------------ */

  const tabsNav = h(
    'nav',
    { class: 'tabs', 'aria-label': 'Main' },
    [
      ['menu', '#/', 'Menu'],
      ['ticket', '#/cart', 'Cart'],
      ['orders', '#/orders', 'Orders'],
      ['me', '#/me', 'Me'],
    ].map(([id, href, label]) =>
      h('a', { class: 'tab', href, 'data-tab': id, 'data-key': `tab-${id}` }, h('span', { class: 'tab-ico' }, icon(id === 'menu' ? 'menu' : id === 'ticket' ? 'ticket' : id === 'orders' ? 'receipt' : 'me'), h('b', { class: 'tab-badge', hidden: true })), h('span', { class: 'tab-label' }, label), h('span', { class: 'tab-sub' }))
    )
  );

  function updateTabs() {
    const count = TK.cartCount();
    const tab = $('.tab[data-tab="ticket"]', tabsNav);
    const badge = $('.tab-badge', tab);
    const grew = count > (updateTabs.last || 0);
    updateTabs.last = count;
    badge.hidden = !count;
    badge.textContent = count > 99 ? '99+' : String(count);
    if (grew && !TK.calm()) {
      badge.classList.remove('pop');
      void badge.offsetWidth;
      badge.classList.add('pop');
    }
    $('.tab-sub', tab).textContent = count ? money(TK.cartSubtotal()) : '';
    tab.classList.toggle('has', !!count);
    tab.setAttribute('aria-label', count ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}, ${money(TK.cartSubtotal())}` : 'Cart, empty');
  }
  TK.hooks.cart = updateTabs;

  function paintRail(rail = {}) {
    const el = $('#rail');
    const st = S.store || { name: 'Sticky Wings PH', shortName: 'Sticky Wings', branch: 'Orani', phone: document.body.dataset.phone || '' };
    if (rail.kind === 'home') {
      el.className = 'rail home';
      el.replaceChildren(
        h('a', { class: 'brand', href: '#/', 'aria-label': `${st.name}: menu` }, h('img', { src: '/icons/logo.svg', alt: '', width: 40, height: 40 }), h('span', { class: 'brand-text' }, h('strong', null, st.name), h('small', null, st.branch ? `${st.branch}, Bataan` : ''))),
        h('a', { class: 'icon-btn', href: TK.telHref(st.phone), 'aria-label': `Call ${st.shortName || st.name}` }, icon('phone'))
      );
    } else {
      el.className = 'rail sub';
      el.replaceChildren(
        h('a', { class: 'icon-btn', href: rail.back || '#/', 'aria-label': 'Back', 'data-key': 'back', onclick: (e) => { e.preventDefault(); back(rail.back || '#/'); } }, icon('back')),
        h('span', { class: 'rail-title' }, rail.title || ''),
        h('span', { class: 'rail-gap', 'aria-hidden': 'true' })
      );
    }
  }

  TK.hooks.offline = (off) => {
    const bar = $('#offline');
    bar.hidden = !off;
    bar.replaceChildren(...(off ? [icon('wifi'), h('span', null, "You’re offline. The menu is saved; ordering waits for a connection.")] : []));
    if (S.page === 'cart') render();
  };

  /* ------------------------------------------------------------------ */
  /* Router                                                              */
  /* ------------------------------------------------------------------ */

  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, qs = ''] = raw.split('?');
    const [name, arg] = path.split('/');
    return { name: name || 'menu', arg: decodeURIComponent(arg || ''), query: Object.fromEntries(new URLSearchParams(qs)) };
  }

  function back(fallback = '#/') {
    if (S.depth > 0) history.back();
    else replace(fallback);
  }
  /** Swap the current screen without adding a history entry (so Back skips it). */
  function replace(hash) {
    history.replaceState({ depth: S.depth }, '', hash);
    route(true);
  }
  const go = (hash) => {
    if (location.hash === hash) return route(true);
    location.hash = hash;
  };
  TK.hooks.go = go;
  TK.hooks.back = back;
  TK.hooks.replace = replace;
  TK.afterRoute = (fn) => (S.after = fn);

  let current = null;
  function mount({ keepScroll, focusKey } = {}) {
    const r = parseRoute();
    const name = VIEWS()[r.name] ? r.name : 'menu';
    if (current && current.onLeave) current.onLeave(keepScroll === 'same');
    if (S.page === 'menu' && keepScroll !== 'same') S.menuScroll = window.scrollY;
    if (name !== 'item') TK.SS.remove('sw_pick');
    S.page = name;
    S.shownKey = location.hash || '#/';
    const v = VIEWS()[name](r.arg, r.query);
    current = v;
    $('#view').replaceChildren(v.el);
    const dock = $('#dock');
    dock.replaceChildren(...(v.foot ? [v.foot] : v.tab ? [tabsNav] : []));
    document.body.dataset.dock = v.foot ? 'foot' : v.tab ? 'tabs' : 'none';
    document.body.dataset.page = name;
    tabsNav.querySelectorAll('.tab').forEach((t) => {
      const on = v.tab === t.dataset.tab;
      t.classList.toggle('on', on);
      if (on) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    paintRail(v.rail);
    updateTabs();
    sizeDock();
    if (!keepScroll) window.scrollTo(0, name === 'menu' ? S.menuScroll || 0 : 0);
    if (focusKey) {
      const el = v.el.querySelector(`[data-key="${focusKey}"]`) || document.querySelector(`[data-key="${focusKey}"]`);
      if (el) el.focus({ preventScroll: true });
    } else if (!keepScroll) {
      const hd = v.el.querySelector('h1');
      if (hd) hd.focus({ preventScroll: true });
    }
    if (keepScroll !== 'same') {
      armGuard();
      $('#toast').classList.remove('show');
    }
    const after = S.after;
    S.after = null;
    if (after) setTimeout(after, 30);
  }

  function route(force) {
    if (!S.menu) return;
    if (!force && S.shownKey === (location.hash || '#/')) return;
    mount();
  }
  /** Redraw this page in place (the cart changed, the connection came back…). */
  function render(focusKey) {
    if (!S.menu) return;
    mount({ keepScroll: 'same', focusKey: typeof focusKey === 'string' ? focusKey : '' });
  }
  TK.hooks.render = render;

  function sizeDock() {
    const dock = $('#dock');
    document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`);
  }

  /* ------------------------------------------------------------------ */
  /* Double-tap guard                                                    */
  /* ------------------------------------------------------------------ */

  // When a tap changes what is under the finger (a new page opens), the next thing at that spot is often a
  // different button: "Edit" sits where "Place order" will be. For a moment after such a change, a second pointer
  // tap on the same spot is ignored: it is the second half of a double tap, not a decision. Taps anywhere else,
  // and the keyboard, work at once.
  function armGuard(ms = 900) {
    S.guardSpot = S.lastTap ? { ...S.lastTap } : null;
    S.guardAt = Date.now();
    S.guardMs = ms;
  }

  TK.hooks.guard = () => armGuard();

  /* ------------------------------------------------------------------ */
  /* Start                                                               */
  /* ------------------------------------------------------------------ */

  async function refreshBootstrap() {
    const before = JSON.stringify([S.store, S.menu]);
    try {
      await TK.loadBootstrap();
    } catch {
      return;
    }
    if (before !== JSON.stringify([S.store, S.menu])) {
      if (S.page === 'menu' || S.page === 'cart') render();
    }
  }

  function showBootError(err) {
    paintRail({ kind: 'home' });
    $('#view').replaceChildren(
      h('div', { class: 'page' }, TK.emptyState({ art: err.offline ? 'wifi' : 'alert', title: err.offline ? "You’re offline" : "We couldn’t load the menu", text: err.message, action: h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, 'Try again') }))
    );
  }

  async function start() {
    try {
      await TK.loadBootstrap();
    } catch (err) {
      showBootError(err);
      return;
    }
    if (!S.started) {
      S.started = true;
      // After a reload the browser still has the pages before this one: keep counting from there.
      S.depth = history.state && typeof history.state.depth === 'number' ? history.state.depth : 0;
      history.replaceState({ depth: S.depth }, '');
      window.addEventListener('hashchange', () => {
        if (history.state && typeof history.state.depth === 'number') S.depth = history.state.depth;
        else {
          S.depth += 1;
          history.replaceState({ depth: S.depth }, '');
        }
        route();
      });
      window.addEventListener('popstate', () => {
        if (history.state && typeof history.state.depth === 'number') S.depth = history.state.depth;
        route();
      });
      document.addEventListener('pointerdown', (e) => (S.lastTap = { x: e.clientX, y: e.clientY }), true);
      document.addEventListener(
        'click',
        (e) => {
          const spot = S.guardSpot;
          // Placing an order can't be undone, so that button waits longer before it trusts a tap on the same spot.
          const ms = e.target.closest && e.target.closest('[data-commit]') ? Math.max(S.guardMs || 0, 1000) : S.guardMs || 0;
          if (e.detail > 0 && spot && Date.now() < (S.guardAt || 0) + ms && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) < 36) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true
      );
      window.addEventListener('offline', () => TK.setOffline(true));
      window.addEventListener('online', () => {
        TK.setOffline(false);
        refreshBootstrap();
        if (S.refreshCurrent) S.refreshCurrent();
      });
      if (navigator.onLine === false) TK.setOffline(true);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        refreshBootstrap();
        if (S.refreshCurrent) S.refreshCurrent();
      });
      setInterval(() => document.visibilityState === 'visible' && refreshBootstrap(), 120000);
      window.addEventListener('resize', sizeDock);
      if (window.ResizeObserver) new ResizeObserver(sizeDock).observe($('#dock'));
    }
    route(true);
  }

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  start();
})();
