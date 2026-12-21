'use strict';

/* Kitchen Ticket: small interface pieces (icons, art, toast, stepper, empty states, little animations). */
(() => {
  const { h, S, $ } = TK;

  /* ------------------------------------------------------------------ */
  /* Icons: one 24px grid, 2px round strokes                              */
  /* ------------------------------------------------------------------ */

  const ICONS = {
    menu: '<path d="M7 3v7a3 3 0 0 0 0 .1M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2.2 1.8-3 4.5-3 8h3v10"/>',
    ticket: '<path d="M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6z"/><path d="M14 6v2.5M14 10.75v2.5M14 15.5V18"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    bike: '<circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M6 16l3-7h5l4 7M9 9l5 7M13 6h3"/>',
    wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M4 4l16 16"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18.2v.3"/>',
    share: '<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/>',
    trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    pencil: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>',
    wallet: '<path d="M4 7h15a1 1 0 0 1 1 1v11H5a1 1 0 0 1-1-1z"/><path d="M4 7l3-3h10v3M16 13h2"/>',
    store: '<path d="M4 10l1-5h14l1 5M4 10a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0M5 12v8h14v-8"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01M12 12h.01"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/>',
    dl: '<path d="M12 3v12M8 11l4 4 4-4"/><path d="M5 20h14"/>',
    refresh: '<path d="M20 5v5h-5M4 19v-5h5"/><path d="M19 10a7 7 0 0 0-12-3M5 14a7 7 0 0 0 12 3"/>',
  };
  TK.icon = (name, cls = '') => h('span', { class: `ico ${cls}`.trim(), 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>` });
  const { icon } = TK;

  /** Little heat meter: 0 to 3 flames, always readable as words too. */
  TK.heatWords = ['Mild', 'Warm', 'Hot', 'Very hot'];

  /* ------------------------------------------------------------------ */
  /* Food art for the menu tiles: ink outline, flat color                 */
  /* ------------------------------------------------------------------ */

  const ART = {
    wings:
      '<path d="M30 34L16 48" stroke-width="9"/><path d="M30 34L16 48" stroke="#FFFCF3" stroke-width="3.5"/>' +
      '<circle cx="13" cy="45" r="5" fill="#FFFCF3"/><circle cx="20" cy="52" r="5" fill="#FFFCF3"/>' +
      '<path d="M22 32c-4-9 0-20 10-24 10-3 21 3 22 14 1 10-8 18-18 17-6-.5-11-3-14-7z" fill="#E9953A"/>' +
      '<path d="M35 16c3-2 7-1 9 2M40 30c3 0 6-1 8-4" fill="none"/>',
    bites:
      '<circle cx="22" cy="25" r="11" fill="#E9953A"/><circle cx="44" cy="22" r="9" fill="#E9953A"/><circle cx="34" cy="44" r="12" fill="#E9953A"/>' +
      '<path d="M18 22c2-2 5-2 7 0M41 19c1.500-1 4-1 5.500 0M30 42c2-2.500 6-2.500 8 0" fill="none"/>',
    bowl:
      '<path d="M9 34h46a23 23 0 0 1-46 0z" fill="#D8341C"/><path d="M14 34c1-10 8-16 18-16s17 6 18 16z" fill="#FFFCF3"/>' +
      '<path d="M22 27l9-4M28 32l11-4" stroke="#8A4B1F" stroke-width="4"/><path d="M24 9c-2 3 2 4 0 7M34 7c-2 3 2 4 0 8" fill="none"/>',
  };
  TK.art = (categoryId, size = 40) =>
    h('span', { class: `art art-${ART[categoryId] ? categoryId : 'wings'}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="none" stroke="#1E1612" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${ART[categoryId] || ART.wings}</svg>` });

  /** The dish's photo when the store has added one, otherwise the drawn tile art. */
  TK.tileArt = (item, size = 40) =>
    item.image
      ? h('img', { class: 'tile-photo', src: item.image, alt: '', loading: 'lazy', decoding: 'async' })
      : TK.art(item.categoryId, size);

  /* ------------------------------------------------------------------ */
  /* Toast, announcements                                                */
  /* ------------------------------------------------------------------ */

  let toastTimer = null;
  TK.toast = (message, kind = '', action = null) => {
    const el = $('#toast');
    clearTimeout(toastTimer);
    el.className = `toast ${kind}`.trim();
    const parts = [h('span', { class: 'toast-text' }, message)];
    if (action) parts.push(h('button', { class: 'toast-act', type: 'button', onclick: () => { clearTimeout(toastTimer); el.classList.remove('show'); action.run(); } }, action.label));
    el.replaceChildren(...parts);
    el.onclick = (e) => {
      if (!e.target.closest('.toast-act')) el.classList.remove('show');
    };
    requestAnimationFrame(() => el.classList.add('show'));
    TK.announce(message);
    toastTimer = setTimeout(() => el.classList.remove('show'), Math.max(3800, Math.min(9000, 2400 + message.length * 55)) + (action ? 2500 : 0));
  };
  TK.hooks.toast = TK.toast;
  TK.announce = (message) => {
    const live = $('#live');
    if (!live) return;
    live.textContent = '';
    setTimeout(() => (live.textContent = message), 60);
  };

  /* ------------------------------------------------------------------ */
  /* Components                                                          */
  /* ------------------------------------------------------------------ */

  /** − 2 + : 44px targets, bounded, announces the new number. */
  TK.stepper = ({ value, min = 1, max = 99, label = 'Quantity', keyPrefix = '', onChange }) => {
    const num = h('output', { class: 'step-num', 'aria-live': 'polite' }, String(value));
    const minus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `Less: ${label}`, 'data-key': keyPrefix ? `${keyPrefix}-less` : null }, icon('minus'));
    const plus = h('button', { class: 'step-btn', type: 'button', 'aria-label': `More: ${label}`, 'data-key': keyPrefix ? `${keyPrefix}-more` : null }, icon('plus'));
    let v = value;
    const set = (n, dir) => {
      if (n < min || n > max) return;
      v = n;
      num.textContent = String(v);
      minus.disabled = v <= min;
      plus.disabled = v >= max;
      TK.buzz(8);
      onChange(v, dir);
    };
    minus.onclick = () => set(v - 1, 'less');
    plus.onclick = () => set(v + 1, 'more');
    minus.disabled = v <= min;
    plus.disabled = v >= max;
    return h('div', { class: 'stepper', role: 'group', 'aria-label': label }, minus, num, plus);
  };

  TK.emptyState = ({ art, title, text, action }) =>
    h('div', { class: 'empty' }, h('span', { class: 'empty-art' }, icon(art || 'receipt')), h('h2', null, title), h('p', null, text), action || null);

  TK.closedLine = () => (S.store.hours ? `We’re open ${S.store.hours}.` : "Ordering opens again when we’re back.");

  /** Call and message buttons for the store (or for one order). */
  TK.contactButtons = (order) => {
    const st = S.store;
    return h(
      'div',
      { class: 'btn-row' },
      h('a', { class: 'btn btn-ghost', href: TK.telHref(st.phone) }, icon('phone'), h('span', null, 'Call us')),
      st.messengerUrl ? h('a', { class: 'btn btn-ghost', href: st.messengerUrl, target: '_blank', rel: 'noopener', }, icon('chat'), h('span', null, 'Message us')) : null
    );
  };

  /* A slip of paper hops from the tapped button to the Cart tab. */
  TK.flySlip = (fromEl) => {
    const tab = $('.tab[data-tab="ticket"] .ico');
    if (!fromEl || !tab || TK.calm()) return pulseTab();
    const a = fromEl.getBoundingClientRect();
    const b = tab.getBoundingClientRect();
    const slip = h('span', { class: 'slip', 'aria-hidden': 'true' });
    document.body.append(slip);
    const x0 = a.left + a.width / 2 - 11;
    const y0 = a.top + a.height / 2 - 14;
    const x1 = b.left + b.width / 2 - 11;
    const y1 = b.top + b.height / 2 - 14;
    const anim = slip.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(1) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 70}px) scale(1.15) rotate(-8deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x1}px, ${y1}px) scale(.6) rotate(6deg)`, opacity: 0.2 },
      ],
      { duration: 620, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' }
    );
    const done = () => {
      slip.remove();
      pulseTab();
    };
    anim.onfinish = done;
    anim.oncancel = done;
  };
  function pulseTab() {
    const tab = $('.tab[data-tab="ticket"]');
    if (!tab || TK.calm()) return;
    tab.classList.remove('pulse');
    void tab.offsetWidth;
    tab.classList.add('pulse');
  }

  /* Paper confetti for a finished order: squares in sauce red, honey yellow and ink. */
  TK.confetti = () => {
    if (TK.calm()) return;
    const colors = ['#D8341C', '#FFD83D', '#1E1612', '#F29B1E'];
    const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    document.body.append(layer);
    for (let i = 0; i < 46; i++) {
      const bit = h('i');
      bit.style.background = colors[i % colors.length];
      bit.style.left = `${8 + Math.random() * 84}%`;
      layer.append(bit);
      bit.animate(
        [
          { transform: 'translate(0,-20px) rotate(0deg)', opacity: 1 },
          { transform: `translate(${(Math.random() - 0.5) * 100}px, ${window.innerHeight * (0.4 + Math.random() * 0.3)}px) rotate(${(Math.random() - 0.5) * 540}deg)`, opacity: 1, offset: 0.8 },
          { transform: `translate(${(Math.random() - 0.5) * 120}px, ${window.innerHeight * (0.5 + Math.random() * 0.4)}px) rotate(${(Math.random() - 0.5) * 720}deg)`, opacity: 0 },
        ],
        { duration: 1500 + Math.random() * 1100, delay: Math.random() * 300, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'both' }
      );
    }
    setTimeout(() => layer.remove(), 3300);
  };
})();
