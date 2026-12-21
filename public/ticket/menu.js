'use strict';

/* Kitchen Ticket: the menu page and the "build your line" page (size, sauce punch card, notes). */
(() => {
  const { h, S, $, icon, money, LS, SS } = TK;
  TK.views = TK.views || {};

  /* ------------------------------------------------------------------ */
  /* Menu                                                                */
  /* ------------------------------------------------------------------ */

  /** The block under the greeting: "your usual?" (the last order sent), or how ordering works on a first visit. */
  function helperCard() {
    const usual = S.orders.find((o) => o.lines && o.lines.length);
    if (usual) {
      return h(
        'section',
        { class: 'card helper', 'aria-label': 'Your usual' },
        h('div', { class: 'helper-top' }, h('h2', { class: 'card-h' }, 'Your usual?'), h('span', { class: 'helper-total' }, money(usual.total))),
        h('p', { class: 'helper-line' }, TK.shortSummary(usual.summary || '')),
        h('button', { class: 'btn btn-soft btn-block', type: 'button', 'data-key': 'usual', onclick: () => reorderFrom(usual.lines) }, icon('refresh'), 'Order again')
      );
    }
    if (!S.store.open) return null; // the closed notice says what matters; no "how to order" while you can't
    if (S.profile && S.cart.length) return null; // two of three steps done: the customer knows the way
    const pay = (S.store.payments || []).length > 1 ? 'Pay by cash or GCash' : 'We cook it fresh';
    return h(
      'ol',
      { class: 'how', 'aria-label': 'How it works' },
      [
        ['Pick your wings', 1, S.cart.length > 0],
        [S.profile ? 'Address saved' : 'Add your address', 2, !!S.profile],
        [pay, 3, false],
      ].map(([text, n, done]) => h('li', { class: done ? 'done' : '' }, h('span', { class: 'how-n', 'aria-hidden': 'true' }, done ? icon('check') : String(n)), h('span', null, text)))
    );
  }

  function reorderFrom(lines) {
    const res = TK.reorder(lines);
    if (!res.added) {
      TK.toast(res.leftOut.length === 1 ? `Sorry, ${TK.listOf(res.leftOut)} is not available right now.` : 'Sorry, nothing from that order is available right now.', 'error');
      return;
    }
    if (res.leftOut.length) S.cartNote = `Added to your cart. Left out: ${TK.listOf(res.leftOut)} (${TK.whole('not available')}).`;
    else if (res.toSwap.length) S.cartNote = `Added to your cart. ${TK.listOf(res.toSwap)} ${res.toSwap.length > 1 ? 'are' : 'is'} sold out: ${TK.whole('pick another sauce.')}`;
    else TK.toast('Your usual is in your cart!');
    TK.hooks.go('#/cart');
  }
  TK.reorderFrom = reorderFrom;

  /** An ink "+1" thumps onto the dish's picture when it lands in the cart. */
  TK.stampRow = (id) => {
    const row = document.querySelector(`.row[data-item="${id}"]`);
    if (!row || TK.calm()) return;
    const tile = row.querySelector('.tile');
    row.classList.remove('bump');
    void row.offsetWidth;
    row.classList.add('bump');
    tile.querySelectorAll('.added-stamp').forEach((x) => x.remove());
    const mark = h('span', { class: 'added-stamp', 'aria-hidden': 'true' }, '+1');
    tile.append(mark);
    setTimeout(() => mark.remove(), 1700);
  };
  TK.itemCard = (item) => itemCard(item);

  function quickAdd(item, variant, btn) {
    // A quick second tap on the same button is a double tap, not "two please": the ticket's + button is for that.
    const now = Date.now();
    if (btn.__addedAt && now - btn.__addedAt < 900) return;
    btn.__addedAt = now;
    TK.addToCart({ itemId: item.id, variantId: variant.id, qty: 1, flavors: [], note: '' });
    TK.flySlip(btn);
    TK.stampRow(item.id);
    TK.toast(`Added 1 × ${item.name}`, '', { label: 'View cart', run: () => TK.hooks.go('#/cart') });
  }

  function itemCard(item) {
    const open = S.store.open;
    const quick = open && !item.soldOut && item.variants.length === 1 && !item.variants[0].flavors;
    const most = Math.max(...item.variants.map((v) => v.flavors || 0));
    const opts = item.variants.length > 1 ? `${item.variants.length} sizes` : most ? (most === 1 ? '1 sauce' : `Up to ${most} sauces`) : 'Ready to add';
    const price = h(
      'span',
      { class: 'row-price' },
      TK.hasRange(item) ? h('span', { class: 'price' }, h('small', null, 'from '), money(TK.fromPrice(item))) : h('span', { class: 'price' }, money(TK.fromPrice(item))),
      opts ? h('span', { class: 'row-opts' }, opts) : null
    );
    let action;
    if (item.soldOut) action = h('span', { class: 'btn btn-quiet', 'aria-disabled': 'true' }, 'Sold out');
    else if (!open) action = h('a', { class: 'btn btn-ghost btn-sm', href: `#/item/${item.id}`, 'data-key': `add-${item.id}`, 'aria-label': `View ${item.name}` }, 'View');
    else if (quick) action = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': `add-${item.id}`, 'aria-label': `Add ${item.name} to your cart`, onclick: (e) => quickAdd(item, item.variants[0], e.currentTarget) }, icon('plus'), 'Add');
    else action = h('a', { class: 'btn btn-ghost btn-sm', href: `#/item/${item.id}`, 'data-key': `add-${item.id}`, 'aria-label': `Choose ${item.name}` }, icon('plus'), 'Choose');
    return h(
      'li',
      { class: `row${item.soldOut ? ' sold' : ''}`, 'data-item': item.id },
      h(
        'a',
        { class: 'row-main', href: `#/item/${item.id}`, 'aria-label': `${item.name}. ${item.description || ''}` },
        h('span', { class: 'tile' }, TK.tileArt(item, 40)),
        h('span', { class: 'row-text' }, h('strong', { class: 'row-name' }, item.name, item.badge ? h('span', { class: 'badge' }, item.badge) : null), h('span', { class: 'row-desc' }, item.description || ''))
      ),
      h('div', { class: 'row-foot' }, price, action)
    );
  }

  TK.views.menu = () => {
    const st = S.store;
    const [greet, sub] = TK.greeting();
    const name = TK.firstName(S.profile);
    const cats = S.menu.categories.filter((c) => c.items.length);
    const page = h('div', { class: 'page page-menu' });

    page.append(
      h(
        'section',
        { class: 'hello' },
        h('h1', { tabindex: '-1' }, name ? `${greet}, ${name}` : greet),
        h('p', null, sub),
        h(
          'ul',
          { class: 'facts' },
          h('li', { class: st.open ? 'open' : 'shut' }, h('i', { 'aria-hidden': 'true' }), st.open ? 'Open now' : 'Closed'),
          h('li', null, icon('bike'), [st.orderTypes.delivery && 'Delivery', st.orderTypes.pickup && 'Pickup'].filter(Boolean).join(' · '))
        )
      )
    );
    if (!st.open) {
      page.append(h('section', { class: 'card notice' }, icon('clock'), h('div', null, h('strong', null, "We’re closed right now"), h('span', null, `${TK.closedLine()} You can look around, but orders open later.`))));
    }
    const helper = helperCard();
    if (helper) page.append(helper);
    const returning = S.orders.length || S.cart.length;
    const inst = returning ? TK.installCard({ strip: true }) : null;
    if (inst) page.append(inst);

    const tabs = h('div', { class: 'cats', role: 'tablist', 'aria-label': 'Menu sections' });
    const bar = h('nav', { class: 'cats-bar', 'aria-label': 'Menu sections' }, tabs);
    const sections = [];
    cats.forEach((cat, i) => {
      const id = `cat-${cat.id}`;
      tabs.append(h('button', { class: `cat-tab${i ? '' : ' on'}`, type: 'button', 'data-cat': id, 'aria-current': i ? null : 'true', onclick: () => scrollToSection(id) }, cat.name));
      const sec = h(
        'section',
        { class: 'menu-section', id },
        h('h2', { class: 'section-title' }, cat.name, h('span', null, `${cat.items.length} ${cat.items.length === 1 ? 'item' : 'items'}`)),
        h('ul', { class: 'rows' }, cat.items.map((item) => itemCard({ ...item, categoryId: cat.id })))
      );
      sections.push(sec);
    });
    page.append(bar, ...sections);
    if (!returning) {
      const later = TK.installCard({ strip: true });
      if (later && sections[0]) sections[0].after(later);
    }
    page.append(
      h(
        'footer',
        { class: 'site-foot' },
        h('strong', null, st.name),
        h('span', null, st.address),
        h('span', null, 'Prices are in pesos. Delivery fees are confirmed by the store.'),
        TK.installMode() ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => TK.doInstall() }, icon('dl'), 'Add to Home Screen') : null
      )
    );

    function scrollToSection(id) {
      const sec = document.getElementById(id);
      if (!sec) return;
      lockUntil = Date.now() + 900;
      sec.scrollIntoView({ behavior: TK.calm() ? 'auto' : 'smooth', block: 'start' });
      setActive(id);
    }
    function setActive(id) {
      tabs.querySelectorAll('.cat-tab').forEach((b) => {
        const on = b.dataset.cat === id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-current', on ? 'true' : 'false');
        if (on) {
          const left = b.offsetLeft - 16;
          if (b.offsetLeft < tabs.scrollLeft + 8 || b.offsetLeft + b.offsetWidth > tabs.scrollLeft + tabs.clientWidth - 8) tabs.scrollTo({ left, behavior: TK.calm() ? 'auto' : 'smooth' });
        }
      });
    }
    let ticking = false;
    let lockUntil = 0;
    const spy = () => {
      ticking = false;
      if (S.page !== 'menu' || Date.now() < lockUntil) return;
      const line = (document.querySelector('.rail')?.offsetHeight || 60) + (bar.offsetHeight || 48) + 24;
      let current = sections[0] && sections[0].id;
      for (const sec of sections) if (sec.getBoundingClientRect().top <= line) current = sec.id;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && sections.length) current = sections[sections.length - 1].id;
      setActive(current);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(spy);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    return { el: page, tab: 'menu', rail: { kind: 'home' }, onLeave: () => window.removeEventListener('scroll', onScroll) };
  };

  /* ------------------------------------------------------------------ */
  /* Build your line                                                     */
  /* ------------------------------------------------------------------ */

  TK.views.item = (id, query) => {
    const item = TK.findItem(id);
    if (!item) {
      return {
        el: h('div', { class: 'page' }, TK.emptyState({ art: 'receipt', title: "That isn’t on the menu", text: 'It may have been taken off. Have a look at what we have today.', action: h('a', { class: 'btn btn-primary', href: '#/' }, 'See the menu') })),
        rail: { title: 'Menu', back: '#/' },
      };
    }
    const editKey = query.edit || '';
    const editIdx = editKey ? S.cart.findIndex((l) => l.key === editKey) : -1;
    const editing = editIdx > -1 ? S.cart[editIdx] : null;
    const saved = SS.get('sw_pick');
    const resume = saved && saved.itemId === id && (saved.editKey || '') === (editing ? editKey : '') ? saved : null;
    const first = item.variants[0];
    const sel = {
      variantId: (resume && resume.variantId) || (editing && editing.variantId) || (item.variants.find((v) => v.id !== undefined && item.variants.length === 1) || first).id,
      flavors: ((resume && resume.flavors) || (editing && editing.flavors) || []).filter((f) => TK.findFlavor(f) && !TK.findFlavor(f).soldOut),
      qty: (resume && resume.qty) || (editing && editing.qty) || 1,
      note: (resume && resume.note) || (editing && editing.note) || '',
    };
    if (!item.variants.some((v) => v.id === sel.variantId)) sel.variantId = first.id;
    const variant = () => item.variants.find((v) => v.id === sel.variantId);
    const max = () => variant().flavors;
    const persist = () => SS.set('sw_pick', { itemId: id, editKey: editing ? editKey : '', ...sel });
    if (max() > 0 && sel.flavors.length > max()) sel.flavors = sel.flavors.slice(0, max());

    const steps = h('div', { class: 'steps' });
    const addBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: submit });
    const qty = TK.stepper({ value: sel.qty, label: item.name, onChange: (n) => { sel.qty = n; persist(); paintFoot(); } });
    const foot = h('div', { class: 'page-foot' }, h('div', { class: 'foot-row' }, qty, addBtn));
    let justFilled = -1;

    function sizeStep() {
      if (item.variants.length < 2) return null;
      return h(
        'section',
        { class: 'card step' },
        h('div', { class: 'step-head' }, h('span', { class: 'step-n', 'aria-hidden': 'true' }, '1'), h('h2', null, 'Choose a size')),
        h(
          'div',
          { class: 'choices', role: 'radiogroup', 'aria-label': 'Size' },
          item.variants.map((v) =>
            h(
              'button',
              {
                class: `choice${v.id === sel.variantId ? ' on' : ''}`,
                type: 'button',
                role: 'radio',
                'aria-checked': v.id === sel.variantId ? 'true' : 'false',
                'data-key': `v-${v.id}`,
                onclick: () => {
                  sel.variantId = v.id;
                  if (sel.flavors.length > v.flavors) sel.flavors = sel.flavors.slice(0, v.flavors);
                  TK.buzz(8);
                  persist();
                  paint('v-' + v.id);
                },
              },
              h('span', { class: 'radio', 'aria-hidden': 'true' }),
              h('span', { class: 'choice-text' }, h('strong', null, v.name), v.flavors ? h('small', null, v.flavors === 1 ? '1 sauce' : `Up to ${v.flavors} sauces`) : null),
              h('span', { class: 'price' }, money(v.price))
            )
          )
        )
      );
    }

    function sauceStep(n) {
      const m = max();
      if (!m) return null;
      const avail = S.menu.flavors.filter((f) => !f.soldOut);
      const slots = [];
      for (let i = 0; i < m; i++) {
        const fid = sel.flavors[i];
        const f = fid && TK.findFlavor(fid);
        slots.push(
          f
            ? h(
                'button',
                { class: `slot filled${i === justFilled ? ' stamped' : ''}`, type: 'button', 'data-key': `slot-${i}`, 'aria-label': `${f.name}. Tap to take it off`, onclick: () => toggleSauce(f.id) },
                h('i', { class: 'dot', style: `--c:${f.color || '#D8341C'}` }),
                h('span', null, f.short || f.name),
                h('b', { 'aria-hidden': 'true' }, '×')
              )
            : h('span', { class: 'slot empty' }, h('em', { 'aria-hidden': 'true' }, String(i + 1)), h('span', null, 'Empty'))
        );
      }
      return h(
        'section',
        { class: 'card step' },
        h('div', { class: 'step-head' }, h('span', { class: 'step-n', 'aria-hidden': 'true' }, n), h('h2', null, m === 1 ? 'Choose a sauce' : `Choose up to ${m} sauces`), h('span', { class: 'count', 'aria-live': 'polite' }, `${sel.flavors.length} of ${m}`)),
        h('div', { class: 'punch', 'aria-label': 'Your sauces' }, slots),
        h(
          'div',
          { class: 'sauces' },
          S.menu.flavors.map((f) => {
            const on = sel.flavors.includes(f.id);
            const full = !on && sel.flavors.length >= m;
            return h(
              'button',
              {
                class: `sauce${on ? ' on' : ''}${f.soldOut ? ' out' : ''}${full ? ' full' : ''}`,
                type: 'button',
                'aria-pressed': on ? 'true' : 'false',
                'aria-disabled': f.soldOut ? 'true' : null,
                'data-key': `f-${f.id}`,
                onclick: () => (f.soldOut ? TK.toast(`${f.name} is sold out right now.`) : toggleSauce(f.id)),
              },
              h('i', { class: 'dot', style: `--c:${f.color || '#D8341C'}`, 'aria-hidden': 'true' }, on ? icon('check') : null),
              h('span', { class: 'sauce-text' }, h('strong', null, f.name), h('small', null, f.soldOut ? 'Sold out' : [f.note, f.heat ? ` · ${TK.heatWords[f.heat]}` : ''].filter(Boolean).join(''))),
              f.heat && !f.soldOut ? h('span', { class: 'heat', 'aria-hidden': 'true' }, Array.from({ length: f.heat }, () => icon('flame'))) : h('span', { 'aria-hidden': 'true' })
            );
          })
        ),
        avail.length > 1
          ? h('button', { class: 'btn btn-soft btn-block', type: 'button', 'data-key': 'surprise', onclick: surprise }, icon('dice'), m === 1 ? 'Surprise me' : `Surprise me with ${m}`)
          : null
      );
    }

    function noteStep(n) {
      const area = h('textarea', {
        id: 'line-note',
        rows: '2',
        maxlength: '140',
        placeholder: 'No skin, extra sauce, less spicy…',
        'aria-label': 'Note for the kitchen (optional)',
        oninput: () => {
          sel.note = area.value;
          persist();
        },
      });
      area.value = sel.note;
      return h('section', { class: 'card step' }, h('div', { class: 'step-head' }, h('span', { class: 'step-n', 'aria-hidden': 'true' }, n), h('h2', null, 'Anything we should know?'), h('span', { class: 'opt' }, 'Optional')), area);
    }

    function toggleSauce(fid) {
      const m = max();
      const at = sel.flavors.indexOf(fid);
      if (at > -1) sel.flavors.splice(at, 1);
      else if (sel.flavors.length >= m) {
        TK.toast(m === 1 ? 'Tap your sauce to take it off first.' : `Up to ${m} sauces. Tap one in your punch card to take it off first.`);
        TK.buzz(30);
        return;
      } else {
        sel.flavors.push(fid);
        justFilled = sel.flavors.length - 1;
      }
      TK.buzz(10);
      persist();
      paint(`f-${fid}`);
      justFilled = -1;
      if (at === -1 && sel.flavors.length === m) TK.announce(`Your ${m === 1 ? 'sauce is' : 'sauces are'} picked.`);
    }

    function surprise() {
      const pool = S.menu.flavors.filter((f) => !f.soldOut).map((f) => f.id);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      sel.flavors = pool.slice(0, max());
      justFilled = 0;
      TK.buzz([12, 40, 12]);
      persist();
      paint('surprise');
      justFilled = -1;
      TK.announce(`Surprise! ${sel.flavors.map((f) => TK.findFlavor(f).name).join(' and ')}.`);
    }

    function paintFoot() {
      const v = variant();
      const total = v.price * sel.qty;
      const need = max() > 0 && sel.flavors.length < 1;
      addBtn.disabled = need;
      addBtn.replaceChildren(
        need
          ? 'Pick a sauce first'
          : h('span', null, h('span', { class: 'lbl-full' }, editing ? 'Save changes' : 'Add to cart'), h('span', { class: 'lbl-short' }, editing ? 'Save' : 'Add'), ` · ${money(total)}`)
      );
      // The short label is only for when the long one does not fit (small phones, big totals).
      addBtn.classList.remove('short');
      requestAnimationFrame(() => {
        const inner = addBtn.firstElementChild;
        if (!inner || !addBtn.isConnected) return;
        const pad = parseFloat(getComputedStyle(addBtn).paddingLeft) * 2 || 0;
        if (inner.offsetWidth > addBtn.clientWidth - pad + 0.5) addBtn.classList.add('short');
      });
    }

    function paint(focusKey) {
      const kids = [];
      let n = 1;
      const size = sizeStep();
      if (size) kids.push(size), (n += 1);
      const sauce = sauceStep(String(n));
      if (sauce) kids.push(sauce), (n += 1);
      const note = noteStep(String(n));
      kids.push(note);
      const had = steps.querySelector('#line-note');
      const typed = had ? had.value : null;
      steps.replaceChildren(...kids);
      if (typed != null && had) $('#line-note', steps).value = typed;
      if (focusKey) {
        const el = steps.querySelector(`[data-key="${focusKey}"]`);
        if (el) el.focus({ preventScroll: true });
      }
      paintFoot();
    }

    function submit() {
      if (addBtn.disabled || addBtn.dataset.done) return;
      addBtn.dataset.done = '1';
      const v = variant();
      const line = { itemId: id, variantId: v.id, qty: sel.qty, flavors: v.flavors ? [...sel.flavors] : [], note: sel.note.trim().slice(0, 140) };
      const rect = addBtn.getBoundingClientRect();
      SS.remove('sw_pick');
      TK.buzz(15);
      if (editing) {
        S.cart.splice(editIdx, 1);
        TK.addToCart(line, editIdx);
        TK.afterRoute(() => TK.toast('Your changes are saved.'));
        TK.hooks.back('#/cart');
      } else {
        TK.addToCart(line);
        TK.afterRoute(() => {
          TK.flySlip({ getBoundingClientRect: () => rect });
          TK.stampRow(id);
          TK.toast(`Added ${line.qty} × ${item.name}`, '', { label: 'View cart', run: () => TK.hooks.go('#/cart') });
        });
        TK.hooks.back('#/');
      }
    }

    const head = h(
      'section',
      { class: 'item-head' },
      h('span', { class: 'tile big' }, TK.tileArt(item, 52)),
      h('div', null, h('h1', { tabindex: '-1' }, item.name, item.badge ? h('span', { class: 'badge' }, item.badge) : null), h('p', null, item.description || ''))
    );
    const page = h('div', { class: 'page page-item' }, head, steps);
    let outFoot = null;
    if (item.soldOut) {
      const pool = S.menu.categories.flatMap((c) => c.items.map((it) => ({ ...it, categoryId: c.id }))).filter((it) => !it.soldOut && it.id !== id);
      const alts = [...pool.filter((it) => it.categoryId === item.categoryId), ...pool.filter((it) => it.categoryId !== item.categoryId)].slice(0, 3);
      page.replaceChildren(
        head,
        h('section', { class: 'card notice bad' }, icon('alert'), h('div', null, h('strong', null, 'Sold out right now'), h('span', null, 'Pick something else for today.'))),
        alts.length ? h('section', { class: 'menu-section' }, h('h2', { class: 'section-title' }, 'Try these instead'), h('ul', { class: 'rows' }, alts.map(itemCard))) : null
      );
      outFoot = h('div', { class: 'page-foot' }, h('a', { class: 'btn btn-ghost btn-block', href: '#/' }, 'Sold out today. See the menu'));
    } else {
      paint();
      persist();
    }
    return { el: page, foot: outFoot || foot, rail: { title: editing ? 'Change your line' : 'Build your line', back: editing ? '#/cart' : '#/' }, onLeave: () => {} };
  };
})();
