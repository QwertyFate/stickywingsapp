'use strict';

/* "Pick a design": try the ordering-page designs, read the rater's scorecards, rate them yourself, make one live. */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);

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
      } catch {}
    },
  };

  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => REDUCED.matches;
  const buzz = (p) => {
    try {
      if (navigator.vibrate) navigator.vibrate(p);
    } catch {}
  };

  const DRUMSTICK =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(33 32) rotate(-45) scale(.165)" fill="currentColor"><path d="M-100 -70A100 100 0 0 1 100 -70C100 0 40 40 24 78H-24C-40 40 -100 0 -100 -70Z"/><g opacity=".85"><rect x="-17" y="55" width="34" height="92" rx="10"/><circle cx="-21" cy="150" r="27"/><circle cx="21" cy="150" r="27"/></g></g></svg>';

  const DESIGNS = [
    {
      id: 'honey',
      n: '1',
      name: 'Honey Drip',
      look: 'Light & classic',
      blurb:
        'A warm, cream-colored menu that scrolls like a food delivery app. Tap a dish, choose the size and sauces in a pop-up sheet, then send your order on Messenger from one checkout page.',
      fun: [
        'The food picture takes on the colors of the sauces you pick',
        'Every sauce comes with a short taste note and chili marks',
        '"Surprise me" shuffles the flavors for you',
        'A drumstick flies into your cart',
        'A honey bar fills up as you type your details',
        'Honey-drop confetti when the order is sent',
      ],
    },
    {
      id: 'lab',
      n: '2',
      name: 'Sauce Lab',
      look: 'Dark & playful',
      blurb:
        'A bold, dark app where ordering feels like a game: build your box step by step, fill it with sauces, and slide to place the order.',
      fun: [
        'The wing slots in your box fill up with your sauce colors',
        'Spin the sauce wheel for a random combo',
        'A heat meter reacts to how spicy your picks are',
        'Slide the wing across to send your order on Messenger',
      ],
    },
    {
      id: 'ticket',
      n: '3',
      name: 'Kitchen Ticket',
      look: 'Paper & bold',
      blurb:
        'A paper-receipt app: white thermal paper on kraft, thick ink outlines and a tomato-red button. Pick a dish, stamp your sauces onto a punch card, then send your order on Messenger.',
      fun: [
        'Stamp your sauces onto a punch card: each pick thumps into a slot',
        '"Surprise me" fills the whole card for you',
        'A paper slip hops into your Cart tab when you add something',
        'Your total sits on the tab bar the whole time',
        'Your order is laid out like a receipt, with dotted price lines and torn edges',
      ],
    },
  ];

  const COMPARE = [
    ['Look', 'Light cream with a dark-brown header and a honey drip', 'Dark brown and black with glowing honey and sauce accents', 'White paper on kraft, thick ink outlines, tomato red and highlighter yellow'],
    ['Menu', 'One scrolling list with category chips', 'Category tabs and a grid of big cards', 'Cards with a dashed tear line and a section bar that follows you'],
    ['Picking sauces', 'Pop-up with a list of sauces, taste notes and a live glaze preview', 'Full-screen box builder with a heat meter and a sauce wheel', 'Full page with a size list, a sauce punch card and Surprise me'],
    ['Cart & sending', 'Floating cart bar, then one checkout page with the delivery fee and a Send on Messenger button', 'Tray tab in the bottom bar, then slide to send on Messenger', 'Cart tab with your total in the bottom bar, then a receipt-style order you send on Messenger'],
    ['Name & address', 'One short form with a progress bar', 'One question at a time ("Who\'s hungry?")', 'One page with friendly messages and an optional map pin'],
    ['Coming back', '"Your usual?" on the menu and Past orders, order again in one tap', '"Your usual" on the menu, order again from Past orders', '"Your usual?" on the menu and Past orders, order again in one tap'],
    ['Best for', 'Fast, familiar ordering for every age', 'A fun look that stands out when shared on Facebook', 'A bold, tidy look that feels like a real kitchen ticket'],
  ];

  const DEFAULT_RUBRIC = [
    { id: 'brand', name: 'Brand & theme' },
    { id: 'polish', name: 'Visual polish' },
    { id: 'mobile', name: 'Mobile & thumbs' },
    { id: 'flow', name: 'Ordering flow' },
    { id: 'details', name: 'Name & address step' },
    { id: 'fun', name: 'Interactive & fun' },
    { id: 'states', name: 'Feedback & states' },
    { id: 'a11y', name: 'Accessibility' },
    { id: 'pwa', name: 'Home screen app' },
    { id: 'robust', name: 'Speed & reliability' },
  ];

  const MOODS = [
    [95, "Chef's kiss!", '🏆'],
    [85, 'Sticky-licious', '🔥'],
    [75, "Finger-lickin' good", '🤤'],
    [60, 'Pretty tasty', '😋'],
    [40, 'Not bad', '🙂'],
    [0, 'Needs more sauce', '😐'],
  ];
  const mood = (v) => MOODS.find(([min]) => v >= min);

  const S = {
    live: null,
    ratings: null,
    mine: LS.get('sw_design_ratings', {}),
    active: ['#lab', '#ticket'].includes(location.hash) ? location.hash.slice(1) : 'honey',
    ui: {},
  };

  /* ------------------------------------------------------------------ */

  async function api(url, opts = {}) {
    let res;
    try {
      res = await fetch(url, {
        method: opts.method || 'GET',
        headers: {
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
          ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new Error("Can't reach the server. Check your internet connection.");
    }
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

  function toast(message, kind = '') {
    let el = $('#toast');
    if (!el) {
      el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
      document.body.append(el);
    }
    el.textContent = message;
    el.className = `toast show ${kind}`;
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(() => (el.className = `toast ${kind}`), 3200);
  }

  /** Honey drops and drumsticks burst out of a point on the screen. */
  function burst(x, y, count = 26) {
    if (calm()) return;
    const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    document.body.append(layer);
    const colors = ['#F5A623', '#FFC94D', '#D13D12', '#FFF1D6', '#8A4A22'];
    for (let i = 0; i < count; i++) {
      const drum = i % 5 === 0;
      const piece = h('i', drum ? { class: 'drum', html: DRUMSTICK } : { class: i % 2 ? 'drop' : '' });
      if (!drum) piece.style.background = colors[i % colors.length];
      piece.style.left = `${x}px`;
      piece.style.top = `${y}px`;
      layer.append(piece);
      const angle = Math.random() * Math.PI * 2;
      const dist = 70 + Math.random() * 150;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 60;
      piece.animate(
        [
          { transform: 'translate(-50%, -50%) scale(.4) rotate(0deg)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${(Math.random() - 0.5) * 540}deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + 220}px)) scale(.9) rotate(${(Math.random() - 0.5) * 900}deg)`, opacity: 0 },
        ],
        { duration: 1300 + Math.random() * 700, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both' }
      );
    }
    setTimeout(() => layer.remove(), 2300);
  }

  const rubric = () => (S.ratings && Array.isArray(S.ratings.rubric) && S.ratings.rubric.length ? S.ratings.rubric : DEFAULT_RUBRIC);
  const ratingFor = (id) => (S.ratings && S.ratings.designs && S.ratings.designs[id]) || null;
  const fmtScore = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const isWide = () => matchMedia('(min-width: 1300px)').matches;

  /* ------------------------------------------------------------------ */
  /* Pieces                                                              */
  /* ------------------------------------------------------------------ */

  function scoreRing(score) {
    const R = 52;
    const C = 2 * Math.PI * R;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => {
      const node = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    };
    const svg = el('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
    const defs = el('defs', {});
    const grad = el('linearGradient', { id: `g${Math.random().toString(36).slice(2, 7)}`, x1: '0', y1: '0', x2: '1', y2: '1' });
    grad.append(el('stop', { offset: '0', 'stop-color': '#FFC94D' }), el('stop', { offset: '1', 'stop-color': '#D13D12' }));
    defs.append(grad);
    const track = el('circle', { cx: 60, cy: 60, r: R, class: 'ring-track' });
    const arc = el('circle', { cx: 60, cy: 60, r: R, class: 'ring-arc', stroke: `url(#${grad.id})`, 'stroke-dasharray': C, 'stroke-dashoffset': C });
    svg.append(defs, track, arc);
    const num = h('strong', { class: 'ring-num' }, '0');
    const wrap = h('div', { class: 'ring', role: 'img', 'aria-label': `Rater score ${fmtScore(score)} out of 100` }, svg, h('span', { class: 'ring-text' }, num, h('small', null, '/100')));
    wrap.reveal = () => {
      if (wrap.revealed) return;
      wrap.revealed = true;
      const target = C * (1 - score / 100);
      if (calm()) {
        arc.setAttribute('stroke-dashoffset', target);
        num.textContent = fmtScore(score);
        return;
      }
      arc.style.transition = 'stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)';
      requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', target));
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / 1400);
        const eased = 1 - Math.pow(1 - p, 3);
        num.textContent = p < 1 ? String(Math.round(score * eased)) : fmtScore(score);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    return wrap;
  }

  function raterCard(d) {
    const r = ratingFor(d.id);
    if (!r) {
      return h(
        'div',
        { class: 'rater pending' },
        h('h3', null, 'Rater score'),
        h('p', { class: 'muted' }, 'The rater has not scored this design yet.')
      );
    }
    const ring = scoreRing(r.score);
    const rounds = Array.isArray(r.rounds) && r.rounds.length > 1 ? r.rounds : null;
    const card = h(
      'div',
      { class: 'rater' },
      h(
        'div',
        { class: 'rater-head' },
        ring,
        h(
          'div',
          null,
          h('h3', null, 'Rater score'),
          r.verdict ? h('p', { class: 'verdict' }, r.verdict) : null,
          rounds
            ? h(
                'p',
                { class: 'rounds' },
                // Long histories show the first round, then the last three: "Round 1: 79 → … → Round 9 → 10 → 11".
                rounds
                  .map((x, i) => ({ x, i }))
                  .filter(({ i }) => rounds.length <= 5 || i === 0 || i >= rounds.length - 3)
                  .map(({ x, i }, k) => [
                    k ? h('span', { class: 'arrow', 'aria-hidden': 'true' }, i - 1 > 0 && k === 1 && rounds.length > 5 ? '→ … →' : '→') : null,
                    h('span', { class: 'round' }, `Round ${i + 1}: `, h('b', null, fmtScore(x))),
                  ])
              )
            : null
        )
      ),
      h(
        'div',
        { class: 'cats' },
        rubric().map((c) => {
          const cat = (r.categories && r.categories[c.id]) || null;
          if (!cat) return null;
          const max = c.max || 10;
          return h(
            'details',
            { class: 'cat' },
            h(
              'summary',
              null,
              h('span', { class: 'cat-name' }, c.name),
              h('span', { class: 'cat-bar', 'aria-hidden': 'true' }, h('i', { style: `--w:${(Math.max(0, Math.min(max, cat.score)) / max) * 100}%` })),
              h('span', { class: 'cat-score' }, `${fmtScore(cat.score)}/${max}`)
            ),
            h('p', null, cat.note || '')
          );
        })
      ),
      r.strengths && r.strengths.length
        ? h('div', { class: 'notes good' }, h('h4', null, 'What the rater liked'), h('ul', null, r.strengths.map((x) => h('li', null, x))))
        : null,
      r.fixed && r.fixed.length
        ? h(
            'details',
            { class: 'notes fixed' },
            h('summary', null, `Fixed after the rater's notes (${r.fixed.length})`),
            h('ul', null, r.fixed.map((x) => h('li', null, x)))
          )
        : null,
      r.remaining && r.remaining.length
        ? h('div', { class: 'notes nit' }, h('h4', null, 'Small things the rater still noticed'), h('ul', null, r.remaining.map((x) => h('li', null, x))))
        : null
    );
    card.reveal = () => {
      ring.reveal();
      card.classList.add('in');
    };
    return card;
  }

  function myRating(d) {
    const saved = S.mine[d.id];
    let value = typeof saved === 'number' ? saved : null;
    const face = h('span', { class: 'meter-face', 'aria-hidden': 'true' });
    const num = h('strong', { class: 'meter-num' });
    const label = h('span', { class: 'meter-label' });
    const input = h('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      class: 'meter',
      value: String(value == null ? 50 : value),
      'aria-label': `Your rating for ${d.name}, from 0 to 100`,
    });
    const box = h(
      'div',
      { class: `mine${value == null ? ' unset' : ''}` },
      h('div', { class: 'mine-head' }, h('h3', null, 'Your rating'), h('span', { class: 'hint' }, 'Drag the drumstick')),
      h('div', { class: 'meter-top' }, face, h('div', { class: 'meter-read' }, num, label)),
      input,
      h('div', { class: 'meter-scale', 'aria-hidden': 'true' }, h('span', null, '0'), h('span', null, '50'), h('span', null, '100'))
    );

    const paint = () => {
      const v = Number(input.value);
      input.style.setProperty('--p', `${v}%`);
      if (value == null) {
        face.textContent = '🍗';
        num.textContent = '–';
        label.textContent = 'Not rated yet';
        input.setAttribute('aria-valuetext', 'Not rated yet');
        return;
      }
      const [, text, emoji] = mood(v);
      face.textContent = emoji;
      num.textContent = String(v);
      label.textContent = text;
      input.setAttribute('aria-valuetext', `${v}, ${text}`);
      box.classList.toggle('is-top', v >= 95);
    };

    input.addEventListener('input', () => {
      const before = value;
      value = Number(input.value);
      box.classList.remove('unset');
      if ((before == null || before < 95) && value >= 95) {
        const r = input.getBoundingClientRect();
        burst(r.left + (r.width * value) / 100, r.top + r.height / 2);
        buzz([12, 40, 20]);
      } else if (before != null && mood(before)[0] !== mood(value)[0]) {
        buzz(6);
        face.animate && !calm() && face.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35) rotate(-8deg)' }, { transform: 'scale(1)' }], { duration: 320 });
      }
      paint();
    });
    input.addEventListener('change', () => {
      S.mine[d.id] = value;
      LS.set('sw_design_ratings', S.mine);
      refresh();
    });
    paint();
    return box;
  }

  function phone(d) {
    const frame = h('iframe', { src: `/?design=${d.id}`, title: `${d.name} design, live preview`, id: `frame-${d.id}` });
    S.ui[d.id].frame = frame;
    return h('div', { class: 'phone' }, h('span', { class: 'phone-notch', 'aria-hidden': 'true' }), frame);
  }

  function restart(d) {
    const frame = S.ui[d.id].frame;
    if (frame) frame.src = `/?design=${d.id}&t=${Date.now()}`;
  }

  function panel(d) {
    const ui = S.ui[d.id] || (S.ui[d.id] = {});
    ui.badge = h('span', { class: 'live-badge', hidden: true }, h('i', { 'aria-hidden': 'true' }), 'Live now');
    ui.pick = h('button', { class: 'btn btn-pick', type: 'button', onclick: () => choose(d) });
    ui.rater = raterCard(d);
    const el = h(
      'section',
      { class: `panel panel-${d.id}`, id: `panel-${d.id}`, 'aria-labelledby': `t-${d.id}` },
      h(
        'div',
        { class: 'panel-head' },
        h('span', { class: 'num', 'aria-hidden': 'true' }, d.n),
        h('div', { class: 'panel-title' }, h('h2', { id: `t-${d.id}` }, d.name), h('p', { class: 'look' }, d.look)),
        ui.badge
      ),
      h('p', { class: 'blurb' }, d.blurb),
      phone(d),
      h(
        'div',
        { class: 'phone-actions' },
        h('a', { class: 'btn btn-ghost', href: `/?design=${d.id}`, target: '_blank', rel: 'noopener' }, 'Open full screen'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => restart(d) }, 'Restart demo')
      ),
      h('div', { class: 'fun' }, h('h3', null, 'What makes it fun'), h('ul', null, d.fun.map((f) => h('li', null, f)))),
      ui.rater,
      myRating(d),
      ui.pick
    );
    ui.panel = el;
    return el;
  }

  function scoreboard() {
    return h(
      'div',
      { class: 'board', role: 'tablist', 'aria-label': 'Designs' },
      DESIGNS.map((d) => {
        const ui = S.ui[d.id] || (S.ui[d.id] = {});
        ui.raterNum = h('b');
        ui.mineNum = h('b');
        ui.liveTag = h('em', { hidden: true }, 'Live');
        ui.tab = h(
          'button',
          {
            class: 'board-card',
            type: 'button',
            role: 'tab',
            'aria-controls': `panel-${d.id}`,
            onclick: () => setActive(d.id, true),
          },
          h('span', { class: 'board-name' }, h('span', { class: 'num', 'aria-hidden': 'true' }, d.n), d.name, ui.liveTag),
          h('span', { class: 'board-scores' }, h('span', null, 'Rater ', ui.raterNum), h('span', null, 'You ', ui.mineNum))
        );
        return ui.tab;
      })
    );
  }

  function compareTable() {
    return h(
      'section',
      { class: 'compare', 'aria-labelledby': 'compare-t' },
      h('h2', { id: 'compare-t' }, 'Side by side'),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          null,
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Feature')), DESIGNS.map((d) => h('th', { scope: 'col' }, d.name)))),
          h(
            'tbody',
            null,
            COMPARE.map(([k, ...cells]) =>
              h('tr', null, h('th', { scope: 'row' }, k), cells.map((cell, i) => h('td', { 'data-label': DESIGNS[i].name }, cell)))
            )
          )
        )
      ),
      h(
        'p',
        { class: 'muted small' },
        'All three designs use the same menu, prices, orders and store page. Customers keep their saved details and orders when you switch, and you can switch back at any time.'
      )
    );
  }

  /* ------------------------------------------------------------------ */
  /* State updates                                                       */
  /* ------------------------------------------------------------------ */

  function setActive(id, scroll) {
    S.active = id;
    history.replaceState(null, '', `#${id}`);
    refresh();
    const ui = S.ui[id];
    if (ui.rater.reveal && !isWide()) setTimeout(() => ui.rater.reveal(), 250);
    if (scroll && !isWide()) {
      const top = ui.panel.getBoundingClientRect().top + window.scrollY - ($('.board') ? $('.board').offsetHeight + 8 : 0);
      if (window.scrollY > top) window.scrollTo({ top, behavior: calm() ? 'auto' : 'smooth' });
    } else if (scroll) {
      ui.panel.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function refresh() {
    for (const d of DESIGNS) {
      const ui = S.ui[d.id];
      const live = S.live === d.id;
      const r = ratingFor(d.id);
      ui.badge.hidden = !live;
      ui.liveTag.hidden = !live;
      ui.pick.disabled = live;
      ui.pick.classList.toggle('is-live', live);
      ui.pick.textContent = live ? `${d.name} is live for customers` : `Use ${d.name} for customers`;
      ui.raterNum.textContent = r ? fmtScore(r.score) : '–';
      ui.mineNum.textContent = typeof S.mine[d.id] === 'number' ? String(S.mine[d.id]) : '–';
      const active = S.active === d.id;
      ui.panel.classList.toggle('active', active);
      ui.tab.classList.toggle('active', active);
      ui.tab.setAttribute('aria-selected', String(active));
      ui.tab.classList.toggle('live', live);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Making a design live (needs the store PIN)                          */
  /* ------------------------------------------------------------------ */

  async function choose(d) {
    const token = localStorage.getItem('sw_admin_token');
    if (token) {
      try {
        await setLive(d, token);
        return;
      } catch (err) {
        if (err.status !== 401) return toast(err.message, 'error');
        localStorage.removeItem('sw_admin_token');
      }
    }
    askPin(d);
  }

  async function setLive(d, token) {
    const res = await api('/api/admin/state', { method: 'PUT', token, body: { design: d.id } });
    S.live = res.design;
    refresh();
    const r = S.ui[d.id].pick.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 34);
    buzz([20, 60, 30]);
    toast(`${d.name} is now live. Customers see it the next time they open the ordering page.`);
  }

  function askPin(d) {
    const input = h('input', {
      type: 'password',
      inputmode: 'numeric',
      autocomplete: 'current-password',
      maxlength: '12',
      required: true,
      'aria-label': 'Store PIN',
      'aria-describedby': 'pin-err',
    });
    const err = h('p', { class: 'pin-err', id: 'pin-err', role: 'alert' });
    const submit = h('button', { class: 'btn btn-pick', type: 'submit' }, `Make ${d.name} live`);
    const cancel = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel');
    const form = h(
      'form',
      { method: 'dialog', class: 'pin-form' },
      h('img', { src: '/icons/logo.svg', alt: '', width: 56, height: 56 }),
      h('h2', null, 'Enter the store PIN'),
      h('p', { class: 'muted' }, `Only the store can change the ordering page. This switches every customer to ${d.name}.`),
      input,
      err,
      h('div', { class: 'pin-actions' }, cancel, submit)
    );
    const dlg = h('dialog', { class: 'pin-dialog', 'aria-label': 'Enter the store PIN' }, form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value) {
        err.textContent = 'Please enter the PIN.';
        input.focus();
        return;
      }
      submit.disabled = true;
      submit.textContent = 'Checking…';
      err.textContent = '';
      try {
        const { token } = await api('/api/admin/login', { method: 'POST', body: { pin: input.value } });
        localStorage.setItem('sw_admin_token', token);
        dlg.close();
        await setLive(d, token);
      } catch (ex) {
        err.textContent = ex.status === 401 ? 'That PIN is not right. Try again.' : ex.message;
        input.select();
        submit.disabled = false;
        submit.textContent = `Make ${d.name} live`;
      }
    });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
  }

  /* ------------------------------------------------------------------ */
  /* Start                                                               */
  /* ------------------------------------------------------------------ */

  function render() {
    const page = h(
      'div',
      { class: 'page' },
      h(
        'header',
        { class: 'top' },
        h(
          'div',
          { class: 'top-in' },
          h('img', { src: '/icons/logo.svg', alt: '', width: 64, height: 64, class: 'logo' }),
          h(
            'div',
            null,
            h('p', { class: 'eyebrow' }, 'Sticky Wings PH · Ordering page'),
            h('h1', null, 'Pick your look'),
            h(
              'p',
              { class: 'lead' },
              "Three designs, same menu, same delivery fees, and every order goes to the store's Messenger. Play with each phone, check the rater's scores, give your own, then make one live."
            )
          )
        )
      ),
      h('nav', { class: 'board-wrap' }, scoreboard()),
      h('main', { class: 'panels' }, DESIGNS.map(panel)),
      compareTable(),
      h(
        'footer',
        { class: 'foot' },
        h('a', { href: '/admin/' }, 'Store order page'),
        h('span', { 'aria-hidden': 'true' }, '·'),
        h('a', { href: '/' }, 'Ordering page (live design)')
      )
    );
    $('#app').replaceChildren(page);
    refresh();

    // Animate each scorecard the first time it scrolls into view.
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const d = DESIGNS.find((x) => S.ui[x.id].rater === e.target);
            if (d && e.target.reveal && (isWide() || S.active === d.id)) e.target.reveal();
          }
        },
        { threshold: 0.25 }
      );
      DESIGNS.forEach((d) => io.observe(S.ui[d.id].rater));
    } else {
      DESIGNS.forEach((d) => S.ui[d.id].rater.reveal && S.ui[d.id].rater.reveal());
    }
  }

  // When the customer details are saved in one preview, reload the other one so it skips its welcome step too.
  window.addEventListener('storage', (e) => {
    if (e.key !== 'sw_profile') return;
    for (const d of DESIGNS) {
      const frame = S.ui[d.id] && S.ui[d.id].frame;
      if (frame && document.activeElement !== frame) restart(d);
    }
  });

  async function start() {
    const [designs, ratings] = await Promise.all([
      api('/api/designs').catch(() => null),
      fetch('/designs/ratings.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    S.live = designs ? designs.live : null;
    S.ratings = ratings;
    render();
  }

  start();
})();
