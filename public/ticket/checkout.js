'use strict';

/* Kitchen Ticket: the cart (checkout, sent on Messenger) and the "your details" form. */
(() => {
  const { h, S, $, icon, money, LS, SS } = TK;
  TK.views = TK.views || {};

  /* ------------------------------------------------------------------ */
  /* The cart                                                            */
  /* ------------------------------------------------------------------ */

  function removeLine(line) {
    const at = S.cart.findIndex((l) => l.key === line.key);
    if (at < 0) return;
    const [gone] = S.cart.splice(at, 1);
    S.undo = { line: gone, at, name: line.item ? line.item.name : 'Item' };
    TK.saveCart();
    TK.buzz(12);
    // The next line slides up under the finger: a second tap on this spot is a double tap, not another removal.
    TK.hooks.guard();
    TK.hooks.render('undo');
  }
  function undoRemove() {
    if (!S.undo) return;
    const { line, at } = S.undo;
    S.undo = null;
    TK.addToCart({ itemId: line.itemId, variantId: line.variantId, qty: line.qty, flavors: line.flavors, note: line.note }, at);
    TK.hooks.guard();
    TK.hooks.render('tab-ticket');
  }

  function lineRow(line) {
    const bad = !!line.problem;
    const sauces = line.flavorNames.length ? line.flavorNames.map(TK.whole).join(', ') : '';
    const note = line.note ? `“${line.note}”` : '';
    const edit = `#/item/${line.itemId}?edit=${encodeURIComponent(line.key)}`;
    return h(
      'li',
      { class: `rline${bad ? ' bad' : ''}` },
      h(
        'div',
        { class: 'rline-top' },
        h('span', { class: 'rline-name' }, h('b', null, `${line.qty}×`), ' ', line.item ? line.item.name : 'Unknown item', line.variant && TK.showVariant(line.variant.name) ? h('small', null, ` ${TK.whole(line.variant.name)}`) : null),
        h('span', { class: 'rline-dots', 'aria-hidden': 'true' }),
        h('span', { class: 'rline-price' }, bad ? '—' : money(line.lineTotal))
      ),
      sauces ? h('p', { class: 'rline-meta' }, sauces) : null,
      note ? h('p', { class: 'rline-meta' }, note) : null,
      bad ? h('p', { class: 'rline-problem', role: 'alert' }, icon('alert'), h('span', null, line.problem)) : null,
      // One row: how many, then change it or take it off. A line that can't be fixed can only be removed.
      h(
        'div',
        { class: 'rline-foot' },
        bad
          ? null
          : TK.stepper({
              value: line.qty,
              label: line.item.name,
              keyPrefix: `qty-${line.key}`,
              onChange: (n, dir) => {
                const l = S.cart.find((x) => x.key === line.key);
                if (l) l.qty = n;
                TK.saveCart();
                TK.hooks.render(`qty-${line.key}-${dir}`);
              },
            }),
        h(
          'div',
          { class: 'rline-acts' },
          !bad || line.fixable ? h('a', { class: 'btn btn-ghost btn-sm', href: edit, 'data-key': `edit-${line.key}`, 'aria-label': `${line.fixable ? 'Change sauce for' : 'Edit'} ${line.item.name}` }, line.fixable ? 'Change sauce' : 'Edit') : null,
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': `rm-${line.key}`, 'aria-label': `Remove ${line.item ? line.item.name : 'item'}`, onclick: () => removeLine(line) }, 'Remove')
        )
      )
    );
  }

  /** Ask the phone where the customer is (they should be at the delivery address), for an exact delivery fee. */
  function locate(focusKey) {
    if (!navigator.geolocation) return TK.toast('This phone can’t share its location. We’ll use your barangay instead.');
    TK.toast('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        S.profile = { ...S.profile, location: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() } };
        TK.saveProfile();
        TK.buzz(12);
        TK.hooks.render(focusKey);
        const q = SWDelivery.quote(S.store, S.profile, 'delivery');
        TK.toast(q.tooFar ? `You’re about ${q.km} km away: too far for delivery.` : `Got it: ${q.km} km from the store.`);
      },
      (err) => TK.toast(err.code === 1 ? 'Location is turned off for this page. We’ll use your barangay instead.' : 'We couldn’t find your location. We’ll use your barangay instead.'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  TK.views.cart = () => {
    const st = S.store;
    const page = h('div', { class: 'page page-ticket' });
    const back = { title: 'Your cart', back: '#/' };

    if (!S.cart.length) {
      if (S.undo) {
        page.append(
          h('section', { class: 'card undo-note' }, icon('trash'), h('span', null, `Removed ${S.undo.name}.`), h('button', { class: 'btn btn-soft btn-sm', type: 'button', 'data-key': 'undo', onclick: undoRemove }, icon('undo'), 'Undo'))
        );
      }
      page.append(TK.emptyState({ art: 'ticket', title: 'Your cart is empty', text: 'Pick something sticky from the menu and it will show up here.', action: h('a', { class: 'btn btn-primary', href: '#/' }, 'See the menu') }));
      return { el: page, rail: back, onLeave: (same) => { if (!same) S.undo = null; } };
    }

    const o = TK.orderNow();
    const { lines, subtotal, quote: q, total } = o;
    const isDelivery = S.checkout.orderType === 'delivery';
    const hasProblem = lines.some((l) => l.problem);
    const belowMin = st.minimumOrder > 0 && subtotal < st.minimumOrder;
    const rules = SWDelivery.rules(st);

    if (!st.open) page.append(h('section', { class: 'card notice' }, icon('clock'), h('div', null, h('strong', null, 'We’re closed right now'), h('span', null, `${TK.closedLine()} Your cart is saved.`))));
    if (S.cartNote) page.append(h('section', { class: 'card notice good' }, icon('check'), h('div', null, h('span', null, S.cartNote))));
    if (S.undo) {
      page.append(h('section', { class: 'card undo-note' }, icon('trash'), h('span', null, `Removed ${S.undo.name}.`), h('button', { class: 'btn btn-soft btn-sm', type: 'button', 'data-key': 'undo', onclick: undoRemove }, icon('undo'), 'Undo')));
    }

    /* The order, as a receipt */
    const feeCell = !isDelivery ? 'Free' : q.km == null ? 'Add your area' : q.tooFar ? `Over ${rules.maxKm} km` : money(q.fee);
    page.append(
      h(
        'section',
        { class: 'receipt', 'aria-label': 'Your order' },
        h('div', { class: 'receipt-head' }, h('h1', { tabindex: '-1' }, 'YOUR ORDER'), h('p', null, `${st.name} · ${st.branch || ''}`.replace(/ · $/, '')), h('p', { class: 'mute' }, 'Sent to the store on Messenger')),
        h('ul', { class: 'rlines' }, lines.map(lineRow)),
        h(
          'dl',
          { class: 'totals' },
          h('div', null, h('dt', null, 'Subtotal'), h('dd', null, money(subtotal))),
          h('div', null, h('dt', null, isDelivery ? (q.km != null && !q.tooFar ? `Delivery · ${q.km} km` : 'Delivery') : 'Pickup'), h('dd', { class: isDelivery && q.fee != null ? '' : 'soft' }, feeCell)),
          h('div', { class: 'grand' }, h('dt', null, 'Total'), h('dd', null, money(total)))
        )
      )
    );
    if (belowMin) page.append(h('section', { class: 'card notice' }, icon('alert'), h('div', null, h('strong', null, `Minimum order is ${money(st.minimumOrder)}`), h('span', null, `Add ${money(st.minimumOrder - subtotal)} more to send your order.`))));

    /* Delivery or pickup */
    const types = ['delivery', 'pickup'].filter((t) => st.orderTypes[t]);
    const setType = (t) => {
      if (S.checkout.orderType === t) return;
      S.checkout.orderType = t;
      TK.saveCheckout();
      TK.buzz(8);
      TK.hooks.render(`type-${t}`);
    };
    if (types.length > 1) {
      page.append(
        h(
          'section',
          { class: 'card' },
          h('h2', { class: 'card-h' }, 'How do you want it?'),
          h(
            'div',
            { class: 'seg', role: 'radiogroup', 'aria-label': 'Delivery or pickup' },
            types.map((t) =>
              h(
                'button',
                { class: `seg-btn${S.checkout.orderType === t ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': S.checkout.orderType === t ? 'true' : 'false', 'data-key': `type-${t}`, onclick: () => setType(t) },
                icon(t === 'delivery' ? 'bike' : 'bag'),
                t === 'delivery' ? 'Delivery' : 'Pickup'
              )
            )
          )
        )
      );
    }

    /* Where to, and the delivery fee */
    const p = S.profile;
    let feeBox = null;
    if (isDelivery && p) {
      const acts = [];
      if (q.tooFar) acts.push(h('button', { class: 'btn btn-soft btn-sm', type: 'button', 'data-key': 'to-pickup', onclick: () => setType('pickup') }, icon('bag'), 'Switch to pickup'));
      acts.push(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': 'locate', onclick: () => locate('locate') }, icon('pin'), q.source === 'pin' ? 'Update my location' : 'Use my location'));
      feeBox = h(
        'div',
        { class: `fee-box${q.tooFar ? ' bad' : q.km == null ? ' warn' : ''}` },
        h('p', { class: 'fee-line' }, icon(q.tooFar || q.km == null ? 'alert' : 'bike'), h('span', null, SWDelivery.explain(q, money, st))),
        q.source && q.source !== 'pin' && !q.tooFar ? h('p', { class: 'fine' }, 'At the delivery address now? Share your location for an exact fee.') : null,
        h('div', { class: 'fee-acts' }, acts)
      );
    }
    page.append(
      h(
        'section',
        { class: 'card where' },
        h('div', { class: 'card-title' }, h('h2', { class: 'card-h' }, isDelivery ? 'Deliver to' : 'Pick up at'), p ? h('a', { class: 'btn btn-ghost btn-sm', href: '#/details', 'aria-label': 'Edit my details', 'data-key': 'edit-details' }, 'Edit') : null),
        p
          ? h(
              'div',
              { class: 'where-body' },
              isDelivery
                ? [h('strong', null, p.name), h('span', null, TK.phoneText(p.phone)), h('span', null, TK.shortAddress(p)), p.landmark ? h('span', { class: 'mute' }, TK.landmarkText(p.landmark)) : null, p.location ? h('span', { class: 'pinned' }, icon('pin'), 'Map pin shared') : null]
                : [h('strong', null, st.name), h('span', null, st.address), h('span', { class: 'mute' }, `Under the name ${TK.whole(p.name)}`), h('span', { class: 'mute' }, TK.phoneText(p.phone))]
            )
          : h('div', { class: 'where-body' }, h('span', null, isDelivery ? 'Add your name and address so we can work out the delivery fee.' : 'Add your name and number so we know who to hand it to.'), h('a', { class: 'btn btn-soft', href: '#/details', 'data-key': 'add-details' }, icon('plus'), 'Add my details')),
        feeBox
      )
    );

    /* Payment */
    if ((st.payments || []).length) {
      page.append(
        h(
          'section',
          { class: 'card' },
          h('h2', { class: 'card-h' }, 'How will you pay?'),
          h(
            'div',
            { class: 'choices', role: 'radiogroup', 'aria-label': 'Payment' },
            st.payments.map((pay) =>
              h(
                'button',
                {
                  class: `choice${S.checkout.payment === pay.id ? ' on' : ''}`,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': S.checkout.payment === pay.id ? 'true' : 'false',
                  'data-key': `pay-${pay.id}`,
                  onclick: () => {
                    S.checkout.payment = pay.id;
                    TK.saveCheckout();
                    TK.buzz(8);
                    TK.hooks.render(`pay-${pay.id}`);
                  },
                },
                h('span', { class: 'radio', 'aria-hidden': 'true' }),
                h('span', { class: 'choice-text' }, h('strong', null, pay.label), pay.hint ? h('small', null, pay.hint) : null)
              )
            )
          )
        )
      );
    }

    /* Notes */
    const notes = h('textarea', {
      id: 'order-notes',
      rows: '2',
      maxlength: '300',
      placeholder: 'Gate color, call first, cut the wings…',
      'aria-label': 'Note for the store (optional)',
      oninput: () => {
        S.checkout.notes = notes.value;
        TK.saveCheckout();
      },
    });
    notes.value = S.checkout.notes || '';
    page.append(h('section', { class: 'card' }, h('div', { class: 'head-row' }, h('h2', { class: 'card-h' }, 'Note for the store'), h('span', { class: 'opt' }, 'Optional')), notes));
    page.append(h('p', { class: 'fine center' }, icon('chat'), 'Your order opens in our Messenger chat. Tap Send there, and we’ll reply to confirm it.'));

    /* Send it on Messenger */
    let label = `Send order on Messenger · ${money(total)}`;
    let disabled = false;
    let act = () => TK.sendOrder();
    if (!st.open) [label, disabled] = ['We’re closed right now', true];
    else if (hasProblem) [label, disabled] = ['Fix the items marked above first', true];
    else if (belowMin) [label, disabled] = [`Minimum order is ${money(st.minimumOrder)}`, true];
    else if (S.offline) [label, disabled] = ['Waiting for a connection…', true];
    else if (!p) [label, act] = ['Add my details to order', () => TK.hooks.go('#/details')];
    else if (isDelivery && q.tooFar) [label, disabled] = [`Too far for delivery (over ${rules.maxKm} km)`, true];
    else if (isDelivery && q.km == null) [label, act] = ['Add your barangay to see the fee', () => TK.hooks.go('#/details')];

    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-commit': true, disabled, onclick: act }, disabled ? null : icon('chat'), label);
    const foot = h('div', { class: 'page-foot' }, btn);
    return { el: page, foot, rail: back, onLeave: (same) => { if (!same) { S.cartNote = ''; S.undo = null; } } };
  };

  /* ------------------------------------------------------------------ */
  /* Finish in Messenger                                                 */
  /* ------------------------------------------------------------------ */

  TK.views.sent = () => {
    const last = S.sent || (S.orders[0] && S.checkout.ref === S.orders[0].id ? { id: S.orders[0].id, text: S.orders[0].text, total: S.orders[0].total, copied: null } : null);
    if (!last || !S.cart.length) {
      const page = h('div', { class: 'page' }, TK.emptyState({ art: 'chat', title: 'Nothing waiting to be sent', text: 'Your cart is empty. Pick something from the menu to start an order.', action: h('a', { class: 'btn btn-primary', href: '#/' }, 'See the menu') }));
      return { el: page, rail: { title: 'Order', back: '#/' } };
    }
    const copiedNote = h('p', { class: 'fine', role: 'status' });
    const paintCopied = () => {
      copiedNote.replaceChildren(icon(last.copied === false ? 'alert' : 'check'), last.copied === false ? 'Copying didn’t work on this phone: press and hold the order below to copy it.' : 'Your order is also copied. If the message box in Messenger is empty, press and hold it and tap Paste.');
    };
    paintCopied();
    TK.hooks.sentUpdate = paintCopied;
    const again = () => SWDelivery.send(S.store, last.text).then((r) => { last.copied = r.copied; paintCopied(); });
    const copy = () => SWDelivery.copy(last.text).then((ok) => { last.copied = ok; paintCopied(); TK.toast(ok ? 'Order copied.' : 'Copying didn’t work: press and hold the order to copy it.'); });
    const page = h(
      'div',
      { class: 'page page-sent' },
      h('section', { class: 'intro' }, h('h1', { tabindex: '-1' }, 'Tap Send in Messenger'), h('p', null, 'We opened our Messenger chat with your order in it. Send it, and the store will reply to confirm your order and total.')),
      h(
        'ol',
        { class: 'howto' },
        [
          ['Check the message in Messenger.', 1],
          ['Tap Send.', 2],
          ['Wait for our reply: we confirm the order, the delivery fee and the time.', 3],
        ].map(([t, n]) => h('li', { class: 'card' }, h('span', { class: 'how-n', 'aria-hidden': 'true' }, String(n)), h('p', null, t)))
      ),
      h('section', { class: 'card' }, h('div', { class: 'head-row' }, h('h2', { class: 'card-h' }, 'Your order'), h('span', { class: 'opt' }, money(last.total))), h('pre', { class: 'msg-preview', tabindex: '0', 'aria-label': 'The message sent to the store' }, last.text), copiedNote, h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': 'copy', onclick: copy }, 'Copy order'), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'data-key': 'again', onclick: again }, icon('chat'), 'Open Messenger')))
    );
    const done = () => {
      TK.finishOrder();
      TK.afterRoute(() => TK.toast('Thanks! We’ll reply in Messenger.'));
      TK.hooks.replace('#/');
    };
    const foot = h('div', { class: 'page-foot' }, h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-key': 'done', onclick: done }, icon('check'), 'I sent it · Start a new order'));
    return { el: page, foot, rail: { title: 'Finish in Messenger', back: '#/cart' }, onLeave: () => { TK.hooks.sentUpdate = null; } };
  };

  /* ------------------------------------------------------------------ */
  /* Your details                                                        */
  /* ------------------------------------------------------------------ */

  const FIELDS = ['name', 'phone', 'street', 'barangay', 'city', 'landmark'];

  TK.views.details = () => {
    const st = S.store;
    const first = !S.profile;
    const draft = first ? SS.get('sw_details_draft') : null;
    const start = { name: '', phone: '', street: '', barangay: '', city: st.defaultCity || '', landmark: '', ...(S.profile || {}), ...(draft && draft.values ? draft.values : {}) };
    let location = (S.profile && S.profile.location) || (draft && draft.location) || null;
    let locNote = '';
    const touched = new Set();
    const inputs = {};
    const msgs = {};
    const saveDraft = () => {
      if (first) SS.set('sw_details_draft', { values: Object.fromEntries(FIELDS.map((f) => [f, inputs[f].value])), location });
    };
    const read = () => Object.fromEntries(FIELDS.map((f) => [f, inputs[f].value.replace(/\s+/g, ' ').trim()]));
    const paintErrors = () => {
      const errors = TK.validateDetails(read());
      FIELDS.forEach((f) => {
        const show = touched.has(f) && errors[f];
        msgs[f].textContent = show ? errors[f] : '';
        inputs[f].setAttribute('aria-invalid', show ? 'true' : 'false');
        inputs[f].closest('.field').classList.toggle('bad', !!show);
      });
      return errors;
    };

    const field = (key, label, attrs, hint, optional) => {
      const input = h('input', { id: `f-${key}`, name: key, type: 'text', autocomplete: 'off', enterkeyhint: 'next', ...attrs });
      input.value = start[key] || '';
      inputs[key] = input;
      msgs[key] = h('p', { class: 'field-msg', id: `m-${key}`, role: 'alert' });
      input.setAttribute('aria-describedby', `m-${key}${hint ? ` h-${key}` : ''}`);
      input.addEventListener('input', () => {
        if (touched.has(key)) paintErrors();
        saveDraft();
      });
      input.addEventListener('blur', () => {
        if (key === 'phone' && input.value.trim()) input.value = TK.formatPhone(input.value.trim());
        if (input.value.trim() || touched.has(key)) touched.add(key);
        paintErrors();
        saveDraft();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const order = FIELDS.map((f) => inputs[f]);
        const next = order[order.indexOf(input) + 1];
        if (next) next.focus();
        else form.requestSubmit();
      });
      return h('div', { class: 'field' }, h('label', { for: `f-${key}` }, label, optional ? h('span', { class: 'opt' }, 'Optional') : null), input, hint ? h('p', { class: 'field-hint', id: `h-${key}` }, hint) : null, msgs[key]);
    };

    const pinNote = h('p', { class: 'field-hint', role: 'status' });
    const pinBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: askLocation });
    const clearBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { location = null; locNote = ''; paintPin(); saveDraft(); } }, 'Remove pin');
    function paintPin() {
      pinBtn.replaceChildren(icon('pin'), location ? 'Update my pin' : 'Share my location');
      pinNote.textContent = locNote || (location ? 'Pin saved. The rider will see it on a map.' : 'At the delivery address now? Share your location: the delivery fee is worked out from it exactly, and the rider gets the pin.');
      clearBtn.hidden = !location;
    }
    function askLocation() {
      if (!navigator.geolocation) {
        locNote = "This phone can’t share a location. Your address is enough.";
        return paintPin();
      }
      locNote = 'Finding you…';
      paintPin();
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          location = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), at: new Date().toISOString() };
          locNote = 'Got it! The rider will see your pin on a map.';
          paintPin();
          saveDraft();
          TK.buzz(10);
        },
        (err) => {
          locNote = err.code === 1 ? 'Location is turned off for this site. Your address is enough.' : "We couldn’t find your location. Your address is enough.";
          paintPin();
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    }

    const list = h('datalist', { id: 'barangays' }, (st.barangays || []).map((b) => h('option', { value: b })));
    const form = h(
      'form',
      { class: 'form', id: 'details-form', novalidate: true },
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card-h' }, 'About you'),
        field('name', 'Your name', { autocomplete: 'name', autocapitalize: 'words', maxlength: '60', placeholder: 'Juan Dela Cruz' }),
        field('phone', 'Mobile number', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: '20', placeholder: '0917 123 4567' }, 'We call or message you if there is a question about your order.')
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card-h' }, 'Where to find you'),
        field('street', 'House no. and street', { autocomplete: 'address-line1', autocapitalize: 'words', maxlength: '120', placeholder: '12 Rizal St., Purok 3' }),
        field('barangay', 'Barangay', { list: 'barangays', autocapitalize: 'words', maxlength: '60', placeholder: 'Start typing, like Centro I' }),
        field('city', 'Town or city', { autocomplete: 'address-level2', autocapitalize: 'words', maxlength: '60' }),
        field('landmark', 'Landmark', { autocapitalize: 'sentences', maxlength: '120', placeholder: 'Blue gate, near the chapel…', enterkeyhint: 'done' }, null, true),
        list
      ),
      h('section', { class: 'card' }, h('div', { class: 'head-row' }, h('h2', { class: 'card-h' }, 'Map pin'), h('span', { class: 'opt' }, 'Optional')), pinNote, h('div', { class: 'pin-acts' }, pinBtn, clearBtn))
    );
    paintPin();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      FIELDS.forEach((f) => touched.add(f));
      const errors = paintErrors();
      const bad = FIELDS.find((f) => errors[f]);
      if (bad) {
        inputs[bad].focus();
        TK.buzz(40);
        return;
      }
      S.profile = { ...read(), ...(location ? { location } : {}) };
      TK.saveProfile();
      SS.remove('sw_details_draft');
      TK.buzz(15);
      TK.afterRoute(() => TK.toast(first ? `Thanks, ${TK.firstName(S.profile)}! Your details are saved.` : 'Your details are saved.'));
      TK.hooks.back(S.cart.length ? '#/cart' : '#/me');
    });

    const page = h('div', { class: 'page page-details' }, h('section', { class: 'intro' }, h('h1', { tabindex: '-1' }, first ? 'Where should we bring it?' : 'Your details'), h('p', null, 'We only ask once. Your details stay on this phone.')), form);
    const foot = h('div', { class: 'page-foot' }, h('button', { class: 'btn btn-primary btn-block', type: 'submit', form: 'details-form' }, first ? 'Save and continue' : 'Save changes'));
    return { el: page, foot, rail: { title: first ? 'Your details' : 'Edit details', back: S.cart.length ? '#/cart' : '#/me' } };
  };
})();
