'use strict';

/* Kitchen Ticket: past orders, "Me" and home-screen help. */
(() => {
  const { h, S, $, icon, money, LS } = TK;
  TK.views = TK.views || {};

  /* ------------------------------------------------------------------ */
  /* Home-screen card                                                    */
  /* ------------------------------------------------------------------ */

  TK.installCard = (opts = {}) => {
    const mode = TK.installMode();
    if (!mode) return null;
    if (Date.now() < LS.get('sw_install_hide_until', 0)) return null;
    const dismiss = (e) => {
      LS.set('sw_install_hide_until', Date.now() + 7 * 864e5);
      e.currentTarget.closest('.install').remove();
    };
    if (opts.strip) {
      // On the menu: one slim line, so the dishes stay near the top.
      return h(
        'section',
        { class: 'card install strip', 'data-install': '' },
        h('div', { class: 'install-text' }, h('strong', null, 'Add to Home Screen'), h('span', null, 'Order in one tap next time.')),
        h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => TK.doInstall() }, mode === 'prompt' ? 'Install' : 'How?'),
        h('button', { class: 'btn btn-ghost btn-sm install-x', type: 'button', 'aria-label': 'Not now', onclick: dismiss }, icon('x'))
      );
    }
    const text = mode === 'prompt' ? 'One tap to open Sticky Wings, like any other app.' : 'Add it to your home screen to order in one tap.';
    return h(
      'section',
      { class: 'card install', 'data-install': '' },
      h('span', { class: 'install-art' }, icon('dl')),
      h('div', { class: 'install-text' }, h('strong', null, 'Add to Home Screen'), h('span', null, text)),
      h(
        'div',
        { class: 'install-acts' },
        h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => TK.doInstall() }, mode === 'prompt' ? 'Install' : 'Show me how'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: dismiss }, 'Not now')
      )
    );
  };
  // The browser can say "installable" (or "installed") at any time: redraw the pages that offer it.
  TK.hooks.install = () => {
    if ((S.page === 'menu' || S.page === 'me') && TK.hooks.render) return TK.hooks.render();
    const card = $('[data-install]');
    if (card && !TK.installMode()) card.remove();
  };

  /* ------------------------------------------------------------------ */
  /* My orders                                                           */
  /* ------------------------------------------------------------------ */

  TK.views.orders = () => {
    const page = h('div', { class: 'page page-orders' }, h('section', { class: 'intro' }, h('h1', { tabindex: '-1' }, 'Past orders'), h('p', null, 'Orders you sent from this phone. The store confirms each one in Messenger.')));
    if (!S.orders.length) {
      page.append(TK.emptyState({ art: 'receipt', title: 'No orders yet', text: 'Orders you send are kept here, so you can order the same again in one tap.', action: h('a', { class: 'btn btn-primary', href: '#/' }, 'See the menu') }));
      return { el: page, tab: 'orders', rail: { kind: 'home' } };
    }
    const list = h('ul', { class: 'order-list' });
    S.orders.forEach((o) => {
      const msg = o.text ? h('pre', { class: 'msg-preview', tabindex: '0', 'aria-label': 'The message sent to the store' }, o.text) : null;
      const more = msg ? h('details', { class: 'msg-more' }, h('summary', null, 'See the message'), msg) : null;
      list.append(
        h(
          'li',
          { class: 'card order-card' },
          h('div', { class: 'helper-top' }, h('strong', null, TK.fmtWhen(o.createdAt)), h('span', { class: 'stamp-chip' }, o.orderType === 'pickup' ? 'PICKUP' : 'DELIVERY')),
          h('p', { class: 'helper-line' }, TK.shortSummary(o.summary || '')),
          more,
          h('div', { class: 'order-foot' }, h('strong', { class: 'price' }, money(o.total)), h('div', { class: 'order-acts' }, o.lines && o.lines.length ? h('button', { class: 'btn btn-soft btn-sm', type: 'button', 'data-key': `again-${o.id}`, onclick: () => TK.reorderFrom(o.lines) }, icon('refresh'), 'Order again') : null))
        )
      );
    });
    page.append(list);
    return { el: page, tab: 'orders', rail: { kind: 'home' } };
  };

  /* ------------------------------------------------------------------ */
  /* Me                                                                  */
  /* ------------------------------------------------------------------ */

  TK.views.me = () => {
    const st = S.store;
    const p = S.profile;
    const page = h('div', { class: 'page page-me' }, h('section', { class: 'intro' }, h('h1', { tabindex: '-1' }, 'Me'), h('p', null, 'Your saved details and the store.')));
    page.append(
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-title' }, h('h2', { class: 'card-h' }, 'My details'), h('a', { class: 'btn btn-ghost btn-sm', href: '#/details', 'data-key': 'edit-details' }, p ? 'Edit' : 'Add')),
        p
          ? h('div', { class: 'where-body' }, h('strong', null, p.name), h('span', null, TK.phoneText(p.phone)), h('span', null, TK.shortAddress(p)), p.landmark ? h('span', { class: 'mute' }, TK.landmarkText(p.landmark)) : null, p.location ? h('span', { class: 'pinned' }, icon('pin'), 'Map pin saved') : null)
          : h('div', { class: 'where-body' }, h('span', null, 'Save your name and address once and ordering takes a few taps.'))
      )
    );
    const inst = TK.installCard();
    if (inst) page.append(inst);
    page.append(
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card-h' }, 'The store'),
        h('div', { class: 'where-body' }, h('strong', null, st.name), h('span', null, st.address), h('span', { class: st.open ? 'open-line' : 'shut-line' }, st.open ? 'Open now' : 'Closed right now'), st.hours ? h('span', { class: 'mute' }, `Open ${st.hours}`) : null),
        h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-ghost', href: TK.telHref(st.phone) }, icon('phone'), 'Call us'), st.messengerUrl ? h('a', { class: 'btn btn-ghost', href: st.messengerUrl, target: '_blank', rel: 'noopener' }, icon('chat'), 'Message us') : null),
        st.facebookUrl ? h('a', { class: 'btn btn-ghost btn-sm btn-block', href: st.facebookUrl, target: '_blank', rel: 'noopener' }, 'Our Facebook page') : null
      )
    );

    const danger = h('section', { class: 'card' });
    const paintDanger = (confirming) => {
      danger.replaceChildren(
        h('h2', { class: 'card-h' }, 'Privacy'),
        h('p', { class: 'fine' }, 'Everything is saved on this phone only. You can wipe it any time.'),
        confirming
          ? h(
              'div',
              { class: 'confirm', role: 'alert' },
              h('p', null, h('strong', null, 'Clear your details, cart and past orders?'), ' This cannot be undone.'),
              h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-ghost', type: 'button', 'data-key': 'cancel-clear', onclick: () => paintDanger(false) }, 'Keep them'), h('button', { class: 'btn btn-danger', type: 'button', onclick: clearAll }, 'Yes, clear'))
            )
          : h('button', { class: 'btn btn-ghost btn-sm btn-block danger', type: 'button', 'data-key': 'clear', onclick: () => { paintDanger(true); const k = $('[data-key="cancel-clear"]'); if (k) k.focus(); } }, icon('trash'), 'Clear my details and history')
      );
    };
    function clearAll() {
      ['sw_profile', 'sw_cart', 'sw_orders', 'sw_checkout', 'sw_install_hide_until'].forEach((k) => LS.remove(k));
      TK.SS.remove('sw_details_draft');
      TK.SS.remove('sw_pick');
      S.profile = null;
      S.cart = [];
      S.orders = [];
      S.checkout = { orderType: 'delivery', payment: 'cash', notes: '' };
      TK.ensureCheckoutDefaults();
      TK.hooks.cart();
      TK.afterRoute(() => TK.toast('All cleared.'));
      TK.hooks.replace('#/');
    }
    paintDanger(false);
    page.append(danger);
    return { el: page, tab: 'me', rail: { kind: 'home' } };
  };

  /* ------------------------------------------------------------------ */
  /* How to add to the home screen                                       */
  /* ------------------------------------------------------------------ */

  TK.views.install = () => {
    const ios = TK.IS_IOS;
    const steps = TK.IN_APP
      ? [
          ['Tap the', h('strong', null, ' ⋯ '), 'or ', h('strong', null, 'share'), ' button at the top or bottom of this screen.'],
          ['Choose ', h('strong', null, ios ? 'Open in Safari' : 'Open in Chrome'), ' (it may say “Open in external browser”).'],
          [ios ? 'In Safari: tap the Share button, then ' : 'In Chrome: tap ⋮, then ', h('strong', null, 'Add to Home Screen'), '.'],
        ]
      : ios
        ? [
            ['Tap the ', h('strong', null, 'Share'), ' button in Safari (the square with an arrow).'],
            ['Scroll down and tap ', h('strong', null, 'Add to Home Screen'), '.'],
            ['Tap ', h('strong', null, 'Add'), '. Sticky Wings is now on your home screen.'],
          ]
        : [
            ['Tap the ', h('strong', null, '⋮ menu'), ' at the top right of Chrome.'],
            ['Tap ', h('strong', null, 'Install app'), ' or ', h('strong', null, 'Add to Home screen'), '.'],
            ['Tap ', h('strong', null, 'Install'), '. Sticky Wings is now on your home screen.'],
          ];
    const page = h(
      'div',
      { class: 'page page-install' },
      h('section', { class: 'intro' }, h('h1', { tabindex: '-1' }, 'Add to Home Screen'), h('p', null, 'Open Sticky Wings in one tap, like any other app.')),
      h('ol', { class: 'howto' }, steps.map((s, i) => h('li', { class: 'card' }, h('span', { class: 'how-n', 'aria-hidden': 'true' }, String(i + 1)), h('p', null, s)))),
      h('a', { class: 'btn btn-primary btn-block', href: '#/' }, 'Back to the menu')
    );
    return { el: page, rail: { title: 'Home screen', back: '#/me' } };
  };
})();
