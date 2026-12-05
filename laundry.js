/* Athulyam Homes Guest Manager — Laundry tracker screens (version 2.1.6). Rules: laundry-logic.js (AHLaundryRules).
   Screens: #/laundry (overview), #/laundrysend, #/laundryrecv/<id>, #/laundrybatch/<id>, #/laundrypay/<id>,
   #/laundrycollect, #/laundrystock, #/laundrysetup. Data is in Settings (see laundry-logic.js). */
(function () {
  'use strict';
  var H = window.AHApp && window.AHApp.ext, L = window.AHLaundryRules;
  if (!H || !L) return;
  var routes = H.routes, esc = H.esc, field = H.field, options = H.options, tile = H.tile, empty = H.empty, inr = H.inr;
  var PAY = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function S() { return L.ensure(H.S()); }
  function row(l, v, cls) { return '<div class="row ' + (cls || '') + '"><span>' + esc(l) + '</span><b>' + v + '</b></div>'; }
  function itemName(id) { var i = L.items(S(), true).filter(function (x) { return x.id === id; })[0]; return i ? i.name : id; }
  function batch(id) { return S().laundryBatches.filter(function (b) { return b.id === id; })[0]; }
  function pcs(n) { return n + ' pc' + (n === 1 ? '' : 's'); }
  function errBox(list) { return list && list.length ? '<div class="warn">' + list.map(esc).join('<br>') + '</div>' : ''; }
  function done(msg, to) { H.save().then(function () { H.toast(msg); if (to) H.go(to); else H.render(); }); }
  function bad(m) { H.toast(m, true); }
  function badge(b) {
    if (b.cancelled) return '<span class="lvtag lv-u">Cancelled</span>';
    if (L.batchOpen(b)) return '<span class="lvtag lv-h">At laundry</span>';
    if (b.bill == null) return '<span class="lvtag lv-h">Bill to enter</span>';
    return L.due(b) > 0 ? '<span class="lvtag lv-u">Unpaid ' + inr(L.due(b)) + '</span>' : '<span class="lvtag lv-p">Paid</span>';
  }
  function batchLine(b) {
    var out = L.batchPieces(b, function (k) { return L.outstanding(b, k); }), sent = L.batchPieces(b, function (k) { return Number(b.items[k]) || 0; });
    return '<a class="card linkcard" href="#/laundrybatch/' + esc(b.id) + '"><div class="lvrow"><div><b>' + esc(b.no) + '</b> · ' + esc(b.vendor || 'Laundry') + '<br><small>Sent ' + H.fmtDate(b.sentDate) + ' · ' + pcs(sent) + (out ? ' · ' + out + ' still out' : '') + '</small></div>' + badge(b) + '</div></a>';
  }
  function unpaidTotal(s) { return s.laundryBatches.reduce(function (t, b) { return t + L.due(b); }, 0); }

  /* small card for the Housekeeping board */
  function hkCard() {
    var s = S(); if (!L.items(s).length && !s.laundryBatches.length) return '<a class="card linkcard" href="#/laundry"><div class="lvrow"><div><b>Laundry</b><br><small>Track linen sent to the laundry, what came back and the bill. Tap to set up.</small></div><span>›</span></div></a>';
    var out = L.items(s).reduce(function (t, i) { return t + L.atLaundry(s, i.id); }, 0), dir = L.items(s).reduce(function (t, i) { return t + L.dirty(s, i.id); }, 0), al = L.alerts(s, H.today());
    return '<a class="card linkcard' + (al.some(function (a) { return a.cls === 'red'; }) ? ' alertcard' : '') + '" href="#/laundry"><div class="lvrow"><div><b>Laundry</b><br><small>' + pcs(out) + ' at laundry · ' + pcs(dir) + ' dirty · ' + inr(unpaidTotal(s)) + ' unpaid' + (al.length ? ' · <span style="color:var(--red)">' + al.length + ' alert' + (al.length > 1 ? 's' : '') + '</span>' : '') + '</small></div><span>›</span></div></a>';
  }

  routes.laundry = function () {
    var s = S(), its = L.items(s), t = H.today();
    if (!its.length) return { title: 'Laundry', back: '#/housekeeping', tab: 'calendar', html: empty('Set up your linen first: items, rate per piece and what each room uses.', '<a class="btn primary" href="#/laundrysetup">Set up linen</a>') };
    var al = L.alerts(s, t), open = s.laundryBatches.filter(L.batchOpen), rest = s.laundryBatches.filter(function (b) { return !L.batchOpen(b); }).slice(-15).reverse();
    var tot = { l: 0, d: 0 }; its.forEach(function (i) { tot.l += L.atLaundry(s, i.id); tot.d += L.dirty(s, i.id); });
    var html = (al.length ? '<div class="card alertcard"><h3>Needs attention</h3>' + al.map(function (a) { return '<p><a href="' + a.href + '" style="color:' + (a.cls === 'red' ? 'var(--red)' : 'inherit') + '">' + esc(a.text) + ' ›</a></p>'; }).join('') + '</div>' : '') +
      '<div class="tiles">' + tile('At laundry', String(tot.l), open.length + ' batch' + (open.length === 1 ? '' : 'es')) + tile('Dirty pile', String(tot.d), 'waiting to send') + tile('Unpaid to laundry', inr(unpaidTotal(s)), '', unpaidTotal(s) > 0 ? 'bad' : '') + '</div>' +
      '<div class="actions"><a class="btn primary" href="#/laundrysend">Send to laundry</a><a class="btn" href="#/laundrycollect">Add dirty linen</a></div>' +
      '<div class="card"><h3>Linen position</h3><div style="overflow-x:auto"><table class="tbl"><tr><th>Item</th><th>Owned</th><th>Rooms</th><th>Store</th><th>Dirty</th><th>Laundry</th></tr>' + its.map(function (i) {
        var p = L.position(s, i.id);
        return '<tr><td>' + esc(i.name) + '</td><td>' + p.owned + '</td><td>' + p.inRooms + '</td><td' + (p.store < 0 || (p.need && p.store < p.need) ? ' class="due"' : '') + '>' + p.store + '</td><td>' + p.dirty + '</td><td>' + p.laundry + '</td></tr>';
      }).join('') + '</table></div><p class="small">Rooms = linen on beds in rooms that are not Dirty. Store = clean pieces left (owned − rooms − dirty − laundry). Check-out puts the room’s linen on the dirty pile by itself.</p></div>' +
      '<h2>At the laundry</h2>' + (open.length ? open.map(batchLine).join('') : '<p class="small">Nothing at the laundry.</p>') +
      (rest.length ? '<h2>Earlier batches</h2>' + rest.map(batchLine).join('') : '') +
      '<div class="actions"><a class="btn" href="#/laundrystock">Stock: add / discard / count</a><a class="btn" href="#/laundrysetup">Linen setup & rates</a></div>';
    return { title: 'Laundry', back: '#/housekeeping', tab: 'calendar', html: html };
  };

  function countInputs(prefix, vals, hint) {
    return L.items(S()).map(function (i) { return field(i.name + (hint ? hint(i) : ''), '<input name="' + prefix + i.id + '" type="number" inputmode="numeric" min="0" step="1" value="' + esc(vals[i.id] || '') + '">'); }).join('');
  }
  function readCounts(f, prefix) { var o = {}; L.items(S()).forEach(function (i) { var el = f.elements[prefix + i.id]; if (el) o[i.id] = el.value.trim(); }); return o; }

  routes.laundrysend = function () {
    var s = S(), pre = {}; L.items(s).forEach(function (i) { var d = L.dirty(s, i.id); if (d) pre[i.id] = d; });
    var html = '<form id="lsf" novalidate><div class="card"><h3>Send to laundry</h3>' +
      '<div class="two">' + field('Laundry / dhobi', '<input name="vendor" value="' + esc(s.laundryVendor || '') + '" placeholder="Name">') + field('Date sent', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
      '<p class="small">Filled with the dirty pile. Change to the pieces you actually hand over — count them in front of the laundry person.</p>' +
      countInputs('c_', pre, function (i) { return ' (dirty ' + L.dirty(s, i.id) + (Number(i.rate) > 0 ? ' · ₹' + i.rate + '/pc' : ' · rate not set') + ')'; }) +
      field('Note', '<input name="note" placeholder="e.g. slip no. 145">') + '<div id="lserr"></div>' +
      '<button class="btn primary big" type="submit">Save batch</button></div></form>';
    return {
      title: 'Send to laundry', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        $('#lsf').onsubmit = function (ev) {
          ev.preventDefault(); var f = this;
          var r = L.createBatch(S(), { vendor: f.elements.vendor.value, date: f.elements.date.value, note: f.elements.note.value, items: readCounts(f, 'c_') }, { id: H.uid(), at: H.nowISO() });
          if (r.errors) return ($('#lserr').innerHTML = errBox(r.errors));
          done(r.batch.no + ' saved: ' + pcs(L.batchPieces(r.batch, function (k) { return r.batch.items[k]; })) + ' sent', '#/laundrybatch/' + r.batch.id);
        };
      }
    };
  };

  routes.laundrybatch = function (id) {
    var s = S(), b = batch(id); if (!b) return { title: 'Not found', back: '#/laundry', html: empty('This batch does not exist.') };
    var ids = L.batchItemIds(b), miss = L.missingRates(b);
    var html = '<div class="card hero"><div class="lvrow"><b class="name">' + esc(b.no) + '</b>' + badge(b) + '</div><div class="bk-mid">' + esc(b.vendor || 'Laundry') + ' · sent ' + H.fmtDate(b.sentDate) + (b.closed ? ' · closed ' + H.fmtDate(b.closedDate) : '') + '</div>' + (b.note ? '<div class="bk-mid">' + esc(b.note) + '</div>' : '') +
      (b.cancelled ? '<div class="flag fl-overdue">Cancelled' + (b.cancelReason ? ': ' + esc(b.cancelReason) : '') + '</div>' : '') + '</div>' +
      '<div class="actions">' + (L.batchOpen(b) ? '<a class="btn primary" href="#/laundryrecv/' + esc(b.id) + '">Receive back</a>' : '') +
      (L.batchDone(b) ? '<a class="btn' + (b.bill == null || L.due(b) > 0 ? ' primary' : '') + '" href="#/laundrypay/' + esc(b.id) + '">' + (b.bill == null ? 'Enter bill' : L.due(b) > 0 ? 'Pay ' + inr(L.due(b)) : 'Bill & payments') + '</a>' : '') +
      (!b.cancelled && !(b.receipts || []).length && L.paid(b) === 0 ? '<button class="btn danger" id="lbcancel">Cancel batch</button>' : '') + '</div>' +
      '<div class="card"><h3>Pieces</h3><table class="tbl"><tr><th>Item</th><th>Sent</th><th>Back OK</th><th>Damaged</th><th>' + (b.closed ? 'Lost' : 'Still out') + '</th></tr>' + ids.map(function (k) {
        var r = L.received(b, k); return '<tr><td>' + esc(itemName(k)) + '</td><td>' + b.items[k] + '</td><td>' + r.ok + '</td><td>' + (r.dmg ? '<span class="due">' + r.dmg + '</span>' : 0) + '</td><td>' + (b.closed ? (L.lostOnClose(b, k) ? '<span class="due">' + L.lostOnClose(b, k) + '</span>' : 0) : L.outstanding(b, k)) + '</td></tr>';
      }).join('') + '</table>' + (miss.length ? '<p class="small">No rate was set for ' + esc(miss.map(itemName).join(', ')) + ' when this batch was sent: enter the bill as per the laundry slip.</p>' : '') + '</div>' +
      ((b.receipts || []).length ? '<div class="card"><h3>Received</h3>' + b.receipts.map(function (r) { return '<p><b>' + H.fmtDate(r.date) + '</b> · ' + esc(Object.keys(r.items).map(function (k) { var x = r.items[k]; return itemName(k) + ' ' + x.ok + (x.dmg ? ' (+' + x.dmg + ' damaged)' : ''); }).join(', ')) + '</p>'; }).join('') + '</div>' : '') +
      (b.bill != null ? '<div class="card"><h3>Bill</h3>' + row('Bill', inr(b.bill), 'strong') + row('Paid', inr(L.paid(b))) + row('Still to pay', inr(L.due(b)), L.due(b) > 0 ? 'strong' : 'muted') + '</div>' : '');
    return {
      title: 'Laundry batch', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        var c = $('#lbcancel'); if (c) c.onclick = function () {
          var why = prompt('Cancel ' + b.no + '? It stays in the list, crossed out, and the pieces go back on the dirty pile. Reason (optional):'); if (why === null) return;
          var r = L.cancelBatch(S(), b, why.trim(), H.nowISO()); if (r.errors) return bad(r.errors[0]); done(b.no + ' cancelled');
        };
      }
    };
  };

  routes.laundryrecv = function (id) {
    var s = S(), b = batch(id); if (!b || !L.batchOpen(b)) return { title: 'Receive', back: '#/laundry', html: empty('This batch is not at the laundry.') };
    var ids = L.batchItemIds(b).filter(function (k) { return L.outstanding(b, k) > 0; });
    var html = '<form id="lrf" novalidate><div class="card"><h3>' + esc(b.no) + ' · receive back</h3>' + field('Date received', '<input name="date" type="date" value="' + H.today() + '">') +
      '<p class="small">Count what came back. Leave a piece out if it is still at the laundry.</p>' +
      ids.map(function (k) { var o = L.outstanding(b, k); return '<div class="two">' + field(itemName(k) + ' · back OK (of ' + o + ')', '<input name="ok_' + k + '" type="number" inputmode="numeric" min="0" max="' + o + '" step="1" value="' + o + '">') + field('Damaged / stained', '<input name="dm_' + k + '" type="number" inputmode="numeric" min="0" step="1" value="">') + '</div>'; }).join('') +
      '<label class="chk"><input type="checkbox" name="close"> Nothing more is coming — close this batch (pieces still out are marked lost)</label>' +
      '<div id="lrbill">' + field('Bill amount ₹ (as per laundry slip)', '<input name="bill" type="number" inputmode="decimal" min="0" step="any" value="">', '', 'Shown when the batch is complete. Suggested: pieces back OK × rate.') + '</div>' +
      '<div id="lrerr"></div><button class="btn primary big" type="submit">Save</button></div></form>';
    return {
      title: 'Receive laundry', back: '#/laundrybatch/' + b.id, tab: 'calendar', html: html, after: function () {
        var f = $('#lrf');
        function rec() { var it = {}; ids.forEach(function (k) { it[k] = { ok: f.elements['ok_' + k].value.trim() || 0, dmg: f.elements['dm_' + k].value.trim() || 0 }; }); return it; }
        function complete() {
          var it = rec(); if (f.elements.close.checked) return true;
          return ids.every(function (k) { return Number(it[k].ok) + Number(it[k].dmg) >= L.outstanding(b, k); });
        }
        function suggest() {
          var it = rec(), sum = L.suggestedBill(b) + ids.reduce(function (t, k) { return t + (Number(it[k].ok) || 0) * (Number((b.rates || {})[k]) || 0); }, 0);
          return Math.round(sum * 100) / 100;
        }
        function upd() { var c = complete(); $('#lrbill').style.display = c ? '' : 'none'; if (c && !f.elements.bill._edited) f.elements.bill.value = suggest() || ''; }
        f.elements.bill.oninput = function () { f.elements.bill._edited = true; };
        f.oninput = function (e) { if (e.target.name !== 'bill') upd(); }; f.elements.close.onchange = upd; upd();
        f.onsubmit = function (ev) {
          ev.preventDefault();
          if (f.elements.close.checked && !confirm('Close ' + b.no + '? Pieces not entered are marked lost and taken off your stock.')) return;
          var r = L.receive(S(), b, { date: f.elements.date.value, items: rec(), close: f.elements.close.checked, bill: complete() ? f.elements.bill.value.trim() : '' }, { id: H.uid(), at: H.nowISO() });
          if (r.errors) return ($('#lrerr').innerHTML = errBox(r.errors));
          done(L.batchOpen(b) ? 'Saved — some pieces still at the laundry' : (b.bill == null ? 'Batch complete — enter the bill' : 'Batch complete · bill ' + inr(b.bill)), '#/laundrybatch/' + b.id);
        };
      }
    };
  };

  /* Bill and payments. Paying adds an expense (Laundry, laundryRef); cancelling adds a negative reversal. */
  function addExpense(b, p, amount, note, reversal) {
    var now = H.nowISO(), e = { id: H.uid(), amount: amount, date: reversal ? H.today() : p.date, category: 'Laundry', method: p.method, note: note, laundryRef: b.id, createdAt: now, updatedAt: now };
    if (reversal) e.reversal = true; H.expenses().push(e); return e.id;
  }
  routes.laundrypay = function (id) {
    var b = batch(id); if (!b || !L.batchDone(b)) return { title: 'Bill', back: '#/laundry', html: empty('Receive the batch back first.') };
    var hasPay = (b.payments || []).some(function (p) { return !p.cancelled; });
    var html = '<div class="card"><h3>' + esc(b.no) + ' · bill</h3>' +
      (hasPay ? row('Bill', inr(b.bill), 'strong') + '<p class="small">Payments are recorded, so the bill is fixed. Cancel the payments to change it.</p>'
        : '<form id="lbf" novalidate>' + field('Bill amount ₹', '<input name="bill" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.bill == null ? L.suggestedBill(b) || '' : b.bill) + '">', '', 'As per the laundry slip. Suggested: pieces back OK × rate when sent = ' + inr(L.suggestedBill(b)) + '.') + '<button class="btn" type="submit">Save bill</button></form>') + '</div>' +
      (b.bill != null && L.due(b) > 0 ? '<form id="lpf" novalidate><div class="card"><h3>Pay laundry</h3>' + row('Still to pay', inr(L.due(b)), 'strong') +
        '<div class="two">' + field('Amount ₹', '<input name="amount" type="number" inputmode="decimal" min="0" step="any" value="' + L.due(b) + '">') + field('Date', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
        field('Paid by', '<select name="method">' + options(PAY, 'Cash') + '</select>') + field('Reference', '<input name="ref" placeholder="UPI ref / slip no.">') +
        '<div id="lperr"></div><button class="btn primary big" type="submit">Record payment</button><p class="small">Adds a Laundry expense, so it shows in Expenses, cash close and profit.</p></div></form>' : '') +
      ((b.payments || []).length ? '<div class="card"><h3>Payments</h3>' + b.payments.map(function (p) {
        return '<div class="lvrow"><div class="' + (p.cancelled ? 'lvx' : '') + '"><b>' + inr(p.amount) + '</b> · ' + H.fmtDate(p.date) + ' · ' + esc(p.method) + (p.ref ? ' · ' + esc(p.ref) : '') + (p.cancelled ? '<br><small>Cancelled' + (p.cancelReason ? ': ' + esc(p.cancelReason) : '') + '</small>' : '') + '</div>' + (p.cancelled ? '' : '<button class="btn sm" data-lpc="' + esc(p.id) + '">Cancel</button>') + '</div>';
      }).join('') + '</div>' : '');
    return {
      title: 'Laundry bill', back: '#/laundrybatch/' + b.id, tab: 'calendar', html: html, after: function () {
        var bf = $('#lbf'); if (bf) bf.onsubmit = function (ev) { ev.preventDefault(); var v = Number(this.elements.bill.value); if (!(v >= 0) || this.elements.bill.value === '') return bad('Enter the bill amount.'); b.bill = Math.round(v * 100) / 100; b.updatedAt = H.nowISO(); done('Bill saved: ' + inr(b.bill)); };
        var pf = $('#lpf'); if (pf) pf.onsubmit = function (ev) {
          ev.preventDefault(); var f = this, amt = Math.round(Number(f.elements.amount.value) * 100) / 100;
          if (!(amt > 0)) return ($('#lperr').innerHTML = errBox(['Enter an amount greater than ₹0.']));
          if (amt > L.due(b) + 0.001) return ($('#lperr').innerHTML = errBox(['More than the ' + inr(L.due(b)) + ' still to pay.']));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(f.elements.date.value)) return ($('#lperr').innerHTML = errBox(['Pick the date.']));
          var now = H.nowISO(), p = { id: H.uid(), amount: amt, date: f.elements.date.value, method: f.elements.method.value, ref: f.elements.ref.value.trim(), createdAt: now };
          p.expenseId = addExpense(b, p, amt, 'Laundry ' + b.no + ' · ' + (b.vendor || '') + (p.ref ? ' · ' + p.ref : ''));
          b.payments.push(p); b.updatedAt = now; done('Paid ' + inr(amt) + ' — added to Expenses');
        };
        $$('[data-lpc]').forEach(function (btn) {
          btn.onclick = function () {
            var p = b.payments.filter(function (x) { return x.id === btn.dataset.lpc; })[0]; if (!p || p.cancelled) return;
            var why = prompt('Cancel this payment of ' + inr(p.amount) + '? It stays in the list, crossed out, and a reversal is added to Expenses. Reason (optional):'); if (why === null) return;
            var now = H.nowISO(); p.cancelled = true; p.cancelledAt = now; p.cancelReason = why.trim(); b.updatedAt = now;
            addExpense(b, p, -p.amount, 'Reversal: laundry ' + b.no + ' payment', true); done('Payment cancelled');
          };
        });
      }
    };
  };

  routes.laundrycollect = function () {
    var s = S();
    var html = '<form id="lcf" novalidate><div class="card"><h3>Dirty linen</h3><p class="small">Check-out adds the room’s linen by itself. Use this for linen changed during a stay, kitchen or staff linen, or to correct the pile after counting.</p>' +
      '<label class="chk"><input type="radio" name="mode" value="add" checked> Add to the dirty pile</label><label class="chk"><input type="radio" name="mode" value="set"> Set the exact dirty count (after counting)</label>' +
      countInputs('d_', {}, function (i) { return ' (now ' + L.dirty(s, i.id) + ')'; }) + '<div id="lcerr"></div><button class="btn primary big" type="submit">Save</button></div></form>';
    return {
      title: 'Dirty linen', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        $('#lcf').onsubmit = function (ev) {
          ev.preventDefault(); var f = this, mode = f.elements.mode.value, c = readCounts(f, 'd_'), err = [], ch = 0, at = H.nowISO();
          Object.keys(c).forEach(function (k) { if (c[k] !== '' && (!(Number(c[k]) >= 0) || Math.floor(Number(c[k])) !== Number(c[k]))) err.push(itemName(k) + ': whole number'); });
          if (err.length) return ($('#lcerr').innerHTML = errBox(err));
          Object.keys(c).forEach(function (k) { if (c[k] === '') return; var q = Number(c[k]); ch += Math.abs(L.changeDirty(S(), k, mode === 'set' ? q - L.dirty(S(), k) : q, mode === 'set' ? 'Counted' : 'Added by hand', at)); });
          if (!ch) return ($('#lcerr').innerHTML = errBox(['Nothing changed.']));
          done('Dirty pile updated', '#/laundry');
        };
      }
    };
  };

  routes.laundrystock = function () {
    var s = S(), its = L.items(s), mv = s.linenMoves.slice().reverse().slice(0, 40);
    var html = '<form id="lkf" novalidate><div class="card"><h3>Stock change</h3>' +
      field('Item', '<select name="itemId">' + options(its.map(function (i) { return { id: i.id, name: i.name + ' (owned ' + L.owned(s, i.id) + ')' }; }), '') + '</select>') +
      field('What happened', '<select name="type">' + options(Object.keys(L.MOVE_TYPES).map(function (k) { return { id: k, name: L.MOVE_TYPES[k] }; }), 'add') + '</select>', '', 'Stock count correction: enter the total you own after counting (rooms + store + dirty + laundry).') +
      '<div class="two">' + field('Pieces', '<input name="qty" type="number" inputmode="numeric" min="0" step="1">') + field('Date', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
      field('Note', '<input name="note" placeholder="e.g. bought 10 from market, bill ₹…">') + '<div id="lkerr"></div><button class="btn primary big" type="submit">Save</button>' +
      '<p class="small">Buying linen is not added to Expenses here: add the purchase in Expenses as usual.</p></div></form>' +
      '<h2>History</h2>' + (mv.length ? '<div class="card">' + mv.map(function (m) {
        return '<div class="lvrow"><div class="' + (m.cancelled ? 'lvx' : '') + '"><b>' + (m.qty > 0 ? '+' : '') + m.qty + '</b> ' + esc(itemName(m.itemId)) + ' · ' + esc(m.type) + '<br><small>' + H.fmtDate(m.date) + (m.note ? ' · ' + esc(m.note) : '') + (m.cancelled ? ' · cancelled' : '') + '</small></div>' + (m.cancelled || m.batchId ? '' : '<button class="btn sm" data-lmc="' + esc(m.id) + '">Cancel</button>') + '</div>';
      }).join('') + '</div>' : '<p class="small">No stock entered yet. Start with an opening count of each item.</p>');
    return {
      title: 'Linen stock', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        var f = $('#lkf'); if (f) f.onsubmit = function (ev) {
          ev.preventDefault(); if (!f.elements.itemId.value) return bad('Add linen items in setup first.');
          var r = L.moveQty(S(), { type: f.elements.type.value, itemId: f.elements.itemId.value, qty: f.elements.qty.value });
          if (r.error) return ($('#lkerr').innerHTML = errBox([r.error]));
          var now = H.nowISO(); S().linenMoves.push({ id: H.uid(), date: f.elements.date.value || H.today(), itemId: f.elements.itemId.value, qty: r.qty, type: r.label, note: f.elements.note.value.trim(), createdAt: now });
          done('Stock saved: ' + (r.qty > 0 ? '+' : '') + r.qty + ' ' + itemName(f.elements.itemId.value));
        };
        $$('[data-lmc]').forEach(function (btn) { btn.onclick = function () { var m = S().linenMoves.filter(function (x) { return x.id === btn.dataset.lmc; })[0]; if (!m || !confirm('Cancel this stock entry? It stays in the history, crossed out.')) return; m.cancelled = true; m.cancelledAt = H.nowISO(); done('Stock entry cancelled'); }; });
      }
    };
  };

  routes.laundrysetup = function () {
    var s = S(), all = L.items(s, true), rooms = L.physicalRooms(s);
    if (!all.length) all = L.DEFAULT_ITEMS.map(function (n) { return { id: '', name: n, rate: '', active: true }; });
    var html = '<form id="lsu" novalidate><div class="card"><h3>Linen items & laundry rate</h3><p class="small">Rate = what the laundry charges per piece. Leave blank if you do not know yet; the bill can always be typed in.</p>' +
      all.map(function (i, x) { return '<div class="two" data-it="' + x + '"><input type="hidden" name="id' + x + '" value="' + esc(i.id) + '">' + field('Item', '<input name="nm' + x + '" value="' + esc(i.name) + '">') + field('₹ per piece', '<input name="rt' + x + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(i.rate) + '">') + '<label class="chk"><input type="checkbox" name="ac' + x + '"' + (i.active !== false ? ' checked' : '') + '> In use</label></div>'; }).join('') +
      '<div class="two">' + field('New item', '<input name="nmN" placeholder="e.g. Kitchen napkin">') + field('₹ per piece', '<input name="rtN" type="number" inputmode="decimal" min="0" step="any">') + '</div></div>' +
      '<div class="card"><h3>Linen per room</h3><p class="small">What one made-up room uses. Check-out puts this on the dirty pile.</p>' + (rooms.length ? '<div style="overflow-x:auto"><table class="tbl"><tr><th>Room</th>' + all.map(function (i) { return '<th>' + esc(i.name) + '</th>'; }).join('') + '</tr>' + rooms.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td>' + all.map(function (i, x) { return '<td><input name="p_' + esc(r.id) + '_' + x + '" type="number" inputmode="numeric" min="0" step="1" style="width:56px" value="' + esc(i.id ? (s.linenPar[r.id] || {})[i.id] || '' : '') + '"></td>'; }).join('') + '</tr>';
      }).join('') + '</table></div>' : '<p class="small">Add rooms in Settings first.</p>') + '</div>' +
      '<div class="card">' + field('Alert when a batch is out for (days)', '<input name="days" type="number" inputmode="numeric" min="1" step="1" value="' + esc(s.laundryAlertDays) + '">') + '</div>' +
      '<div id="lsuerr"></div><button class="btn primary big" type="submit">Save setup</button></form>';
    return {
      title: 'Linen setup', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        $('#lsu').onsubmit = function (ev) {
          ev.preventDefault(); var f = this, st = S(), err = [], list = [], names = {};
          all.forEach(function (i, x) {
            var nm = f.elements['nm' + x].value.trim(), rt = f.elements['rt' + x].value.trim();
            if (!nm) { if (i.id) err.push('Item ' + (x + 1) + ' needs a name (untick In use instead of clearing it).'); return; }
            if (rt !== '' && !(Number(rt) >= 0)) err.push(nm + ': rate must be a number');
            list.push({ x: x, id: f.elements['id' + x].value || H.uid(), name: nm, rate: rt === '' ? '' : Math.round(Number(rt) * 100) / 100, active: f.elements['ac' + x].checked });
          });
          var nN = f.elements.nmN.value.trim(); if (nN) list.push({ x: -1, id: H.uid(), name: nN, rate: f.elements.rtN.value.trim() === '' ? '' : Math.round(Number(f.elements.rtN.value) * 100) / 100, active: true });
          list.forEach(function (i) { var k = i.name.toLowerCase(); if (names[k]) err.push('Two items are called ' + i.name); names[k] = 1; });
          var days = Number(f.elements.days.value); if (!(days >= 1) || Math.floor(days) !== days) err.push('Alert days: whole number, 1 or more');
          if (err.length) return ($('#lsuerr').innerHTML = errBox(err));
          var keep = {}; st.linenItems.forEach(function (i) { keep[i.id] = i; });
          st.linenItems = list.map(function (i) { var o = keep[i.id] || {}; o.id = i.id; o.name = i.name; o.rate = i.rate; o.active = i.active; return o; });
          rooms.forEach(function (r) { var m = st.linenPar[r.id] = st.linenPar[r.id] || {}; list.forEach(function (i) { if (i.x < 0) return; var el = f.elements['p_' + r.id + '_' + i.x]; if (!el) return; var q = Math.floor(Number(el.value)); if (q > 0) m[i.id] = q; else delete m[i.id]; }); });
          st.laundryAlertDays = days;
          done('Linen setup saved', '#/laundry');
        };
      }
    };
  };

  window.AHLaundry = {
    hkCard: hkCard,
    onCheckout: function (roomIds, b) { return L.onCheckout(S(), roomIds, 'Check-out ' + ((b && (b.no || b.guestName)) || ''), H.nowISO()); },
    alerts: function () { return L.alerts(S(), H.today()); }
  };
})();
