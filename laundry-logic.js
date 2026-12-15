/* Athulyam Homes Guest Manager — Laundry tracker rules (version 2.3.1). Screens are in laundry.js.
   Outside laundry, paid per piece. Everything lives in Settings (synced, backed up, no Code.gs change):
     linenItems   [{id, name, rate, active}]             rate = ₹ per piece washed (owner enters; never assumed)
     linenPar     {roomId: {itemId: qty}}                linen that makes up one room
     linenMoves   [{id, date, itemId, qty, type, note, batchId, cancelled}]   owned stock = sum of qty (traceable)
     linenDirty   {itemId: count}                        dirty pile waiting to go to the laundry
     linenDirtyLog [{at, itemId, delta, why}]            last 300 changes of the dirty pile
     linenOnPile  {roomId: true}                        room's linen already on the dirty pile (cleared when the room is Ready)
     linenCountAt 'YYYY-MM-DD'                           last monthly linen count (Home reminder after linenCountDays, default 30)
     laundryBatches [{id, no, vendor, sentDate, items:{itemId:n}, fromPile:{itemId:n}, slip:{fileId}, rates:{itemId:₹}, receipts:[{id,date,items:{itemId:{ok,dmg}}}],
                      closed, closedDate, bill, payments:[{id,amount,date,method,expenseId,cancelled,cancelReason}], cancelled, note}]
   Nothing is deleted: batches, stock moves and payments are cancelled and stay visible. Paying a bill adds an
   expense (category Laundry, linked by laundryRef); cancelling a payment adds a negative reversal expense. */
(function () {
  'use strict';

  /* ---------- rules (no screen code; tested in node) ---------- */
  var DEFAULT_ITEMS = ['Double bedsheet', 'Pillow cover (big)', 'Double duvet cover', 'Single bedsheet', 'Small pillow cover', 'Single duvet cover', 'Bath towel', 'Hand towel', 'Bath mat'];
  /* 2.3.1: single-bed linen. Owner (15-12-2026): single beds fixed in Deluxe Double 1, Deluxe King Suite 1, Family Suite 2
     (the 4BHK's 4 = these three rooms). Per single bed: 1 sheet, 1 small pillow cover, 1 duvet cover (proposed — editable in setup). */
  var RENAME = { 'bedsheet': 'Double bedsheet', 'pillow cover': 'Pillow cover (big)', 'duvet / blanket cover': 'Double duvet cover' };
  var SINGLE_ITEMS = ['Single bedsheet', 'Small pillow cover', 'Single duvet cover'];
  function singleBeds(roomName) {
    var n = String(roomName || '').toLowerCase();
    if (/family/.test(n)) return 2;
    if (/king/.test(n)) return 1;
    if (/deluxe/.test(n)) return 1;
    return 0;
  }
  var MOVE_TYPES = { add: 'Opening count / purchase', discard: 'Discarded / torn', lost: 'Lost', count: 'Stock count correction' };
  function n0(v) { v = Math.floor(Number(v)); return isFinite(v) && v > 0 ? v : 0; }
  function money(v) { v = Math.round(Number(v) * 100) / 100; return isFinite(v) ? v : 0; }
  function ensure(s) {
    if (!Array.isArray(s.linenItems)) s.linenItems = [];
    if (!s.linenPar || typeof s.linenPar !== 'object') s.linenPar = {};
    if (!Array.isArray(s.linenMoves)) s.linenMoves = [];
    if (!s.linenDirty || typeof s.linenDirty !== 'object') s.linenDirty = {};
    if (!Array.isArray(s.linenDirtyLog)) s.linenDirtyLog = [];
    if (!Array.isArray(s.laundryBatches)) s.laundryBatches = [];
    if (!(Number(s.laundryAlertDays) > 0)) s.laundryAlertDays = 3;
    if (!s.linenOnPile || typeof s.linenOnPile !== 'object') s.linenOnPile = {};
    if (!(Number(s.linenCountDays) > 0)) s.linenCountDays = 30;
    return s;
  }
  function items(s, all) { return ensure(s).linenItems.filter(function (i) { return all || i.active !== false; }); }
  function physicalRooms(s) { return (s.rooms || []).filter(function (r) { return r.active !== false && !(r.includes || []).length; }); }
  function roomDirty(r) { return r.clean === false && r.hk !== 'cleaning'; }
  function par(s, roomId, itemId) { return n0(((ensure(s).linenPar[roomId]) || {})[itemId]); }
  function owned(s, itemId) { return ensure(s).linenMoves.reduce(function (t, m) { return t + (!m.cancelled && m.itemId === itemId ? Math.round(Number(m.qty) || 0) : 0); }, 0); }
  function received(b, itemId) {
    var ok = 0, dmg = 0;
    (b.receipts || []).forEach(function (r) { var x = (r.items || {})[itemId]; if (x) { ok += n0(x.ok); dmg += n0(x.dmg); } });
    return { ok: ok, dmg: dmg };
  }
  function outstanding(b, itemId) { if (b.cancelled || b.closed) return 0; var r = received(b, itemId); return Math.max(n0((b.items || {})[itemId]) - r.ok - r.dmg, 0); }
  function lostOnClose(b, itemId) { if (!b.closed || b.cancelled) return 0; var r = received(b, itemId); return Math.max(n0((b.items || {})[itemId]) - r.ok - r.dmg, 0); }
  function batchItemIds(b) { return Object.keys(b.items || {}).filter(function (k) { return n0(b.items[k]) > 0; }); }
  function batchOpen(b) { return !b.cancelled && !b.closed && batchItemIds(b).some(function (k) { return outstanding(b, k) > 0; }); }
  function batchPieces(b, fn) { return batchItemIds(b).reduce(function (t, k) { return t + fn(k); }, 0); }
  function atLaundry(s, itemId) { return ensure(s).laundryBatches.reduce(function (t, b) { return t + outstanding(b, itemId); }, 0); }
  function dirty(s, itemId) { return n0(ensure(s).linenDirty[itemId]); }
  function inRooms(s, itemId) { return physicalRooms(s).reduce(function (t, r) { return t + (roomDirty(r) ? 0 : par(s, r.id, itemId)); }, 0); }
  function neededForDirtyRooms(s, itemId) { return physicalRooms(s).reduce(function (t, r) { return t + (roomDirty(r) ? par(s, r.id, itemId) : 0); }, 0); }
  function position(s, itemId) {
    var o = owned(s, itemId), l = atLaundry(s, itemId), d = dirty(s, itemId), ir = inRooms(s, itemId);
    return { owned: o, laundry: l, dirty: d, inRooms: ir, store: o - l - d - ir, need: neededForDirtyRooms(s, itemId) };
  }
  /* bill suggestion: pieces that came back washed (OK) × rate at the time the batch was sent */
  function suggestedBill(b) { return money(batchItemIds(b).reduce(function (t, k) { return t + received(b, k).ok * money((b.rates || {})[k]); }, 0)); }
  function missingRates(b) { return batchItemIds(b).filter(function (k) { return !(money((b.rates || {})[k]) > 0); }); }
  function paid(b) { return money((b.payments || []).reduce(function (t, p) { return t + (p.cancelled ? 0 : money(p.amount)); }, 0)); }
  function due(b) { return b.cancelled || b.bill == null ? 0 : money(money(b.bill) - paid(b)); }
  function batchDone(b) { return !b.cancelled && (b.closed || !batchOpen(b)); }
  function nextNo(s) {
    var mx = ensure(s).laundryBatches.reduce(function (m, b) { var x = Number(String(b.no || '').replace(/\D/g, '')); return x > m ? x : m; }, 0);
    return 'LB-' + String(mx + 1).padStart(4, '0');
  }
  function addDays(ds, d) { var t = new Date(ds + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
  function alerts(s, today) {
    var out = [], days = Number(ensure(s).laundryAlertDays) || 3;
    s.laundryBatches.forEach(function (b) {
      if (batchOpen(b) && b.sentDate && addDays(b.sentDate, days) <= today) out.push({ cls: 'red', text: b.no + ' at ' + (b.vendor || 'laundry') + ' since ' + b.sentDate + ' (' + batchPieces(b, function (k) { return outstanding(b, k); }) + ' pieces not back)', href: '#/laundrybatch/' + b.id });
      if (batchDone(b) && b.bill == null) out.push({ cls: 'amber', text: b.no + ': enter the laundry bill', href: '#/laundrybatch/' + b.id });
    });
    items(s).forEach(function (i) {
      var p = position(s, i.id);
      if (p.need > 0 && p.store < p.need) out.push({ cls: 'red', text: 'Not enough clean ' + i.name.toLowerCase() + ' to make up dirty rooms: need ' + p.need + ', in store ' + Math.max(p.store, 0), href: '#/laundry' });
      else if (p.store < 0) out.push({ cls: 'amber', text: i.name + ': counts do not add up (store ' + p.store + '). Do a linen count.', href: '#/laundrycount' });
    });
    if (countDue(s, today)) out.push({ cls: 'amber', home: true, text: s.linenCountAt ? 'Monthly linen count due (last ' + s.linenCountAt + ')' : 'Count your linen once, so the laundry numbers start right', href: '#/laundrycount' });
    return out;
  }
  /* One-time 2.3.1 upgrade of an existing setup: rename the three old items to their Double names, add the three
     single items (no rate — owner enters it) and fill single-bed linen per room where the owner has not set it. */
  function upgrade231(s, newId) {
    ensure(s); if (s.linenV231) return false; s.linenV231 = true;
    if (!s.linenItems.length) return false;          /* not set up yet: setup screen offers the full list */
    s.linenItems.forEach(function (i) { var k = String(i.name || '').trim().toLowerCase(); if (RENAME[k]) i.name = RENAME[k]; });
    var have = {}; s.linenItems.forEach(function (i) { have[String(i.name).toLowerCase()] = i; });
    var added = SINGLE_ITEMS.map(function (nm) { var i = have[nm.toLowerCase()]; if (!i) { i = { id: newId(), name: nm, rate: '', active: true }; s.linenItems.push(i); } return i; });
    physicalRooms(s).forEach(function (r) {
      var q = singleBeds(r.name); if (!q) return; var m = s.linenPar[r.id] = s.linenPar[r.id] || {};
      added.forEach(function (i) { if (m[i.id] == null) m[i.id] = q; });
    });
    return true;
  }
  function countDue(s, today) {
    ensure(s); if (!items(s).length) return false;
    if (!s.linenCountAt) return true;
    return addDays(s.linenCountAt, Number(s.linenCountDays) || 30) <= today;
  }
  /* Monthly count: staff count the clean pieces in the cupboard and the dirty pile; rooms and laundry come from the app.
     counts: {itemId: {store, dirty}}. Corrects the dirty pile and owned stock (traceable moves). */
  function applyCount(s, counts, ids) {
    ensure(s); var err = [], ch = [];
    items(s).forEach(function (i) {
      var c = counts[i.id]; if (!c) return; var st = Number(c.store), dr = Number(c.dirty);
      if (!(st >= 0) || !(dr >= 0) || Math.floor(st) !== st || Math.floor(dr) !== dr) err.push(i.name + ': whole numbers only');
    });
    if (err.length) return { errors: err };
    items(s).forEach(function (i) {
      var c = counts[i.id]; if (!c) return; var st = Number(c.store), dr = Number(c.dirty);
      var dd = changeDirty(s, i.id, dr - dirty(s, i.id), 'Monthly count', ids.at);
      var total = st + dr + inRooms(s, i.id) + atLaundry(s, i.id), diff = total - owned(s, i.id);
      if (diff) s.linenMoves.push({ id: ids.id + '-c-' + i.id, date: ids.date, itemId: i.id, qty: diff, type: 'Monthly count (owned ' + total + ')', note: 'cupboard ' + st + ', dirty ' + dr, createdAt: ids.at });
      if (dd || diff) ch.push({ itemId: i.id, dirty: dd, owned: diff });
    });
    s.linenCountAt = ids.date;
    return { ok: true, changes: ch };
  }
  function logDirty(s, itemId, delta, why, at) { if (!delta) return; s.linenDirtyLog.push({ at: at, itemId: itemId, delta: delta, why: why }); if (s.linenDirtyLog.length > 300) s.linenDirtyLog.splice(0, s.linenDirtyLog.length - 300); }
  function changeDirty(s, itemId, delta, why, at) {
    ensure(s); var cur = dirty(s, itemId), nv = Math.max(cur + delta, 0);
    s.linenDirty[itemId] = nv; logDirty(s, itemId, nv - cur, why, at); return nv - cur;
  }
  /* Check-out: the linen of each room that just became dirty goes onto the dirty pile. */
  /* 2.3.1 fix: every room of the stay is passed, also one already marked Dirty during the stay. A room's linen goes on
     the pile once per dirty spell (linenOnPile), cleared when the room is made Ready again (roomReady). */
  function onCheckout(s, roomIds, why, at) {
    ensure(s); var added = 0;
    (roomIds || []).forEach(function (rid) {
      if (s.linenOnPile[rid]) return;
      var any = 0; items(s).forEach(function (i) { var q = par(s, rid, i.id); if (q) { added += changeDirty(s, i.id, q, why, at); any++; } });
      if (any) s.linenOnPile[rid] = true;
    });
    return added;
  }
  function roomReady(s, roomId) { ensure(s); if (s.linenOnPile[roomId]) { delete s.linenOnPile[roomId]; return true; } return false; }
  function validateSend(s, f) {
    var err = [], cnt = {}, total = 0;
    items(s).forEach(function (i) { var v = f.items[i.id]; if (v === '' || v == null) return; var q = Number(v); if (!(q >= 0) || Math.floor(q) !== q) err.push(i.name + ': whole number'); else if (q) { cnt[i.id] = q; total += q; } });
    if (!total && !err.length) err.push('Enter at least one piece.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) err.push('Pick the date sent.');
    var extra = {}; Object.keys(cnt).forEach(function (k) { var x = cnt[k] - dirty(s, k); if (x > 0) extra[k] = x; });
    return { errors: err, items: cnt, total: total, extra: extra };
  }
  function createBatch(s, f, ids) {
    var v = validateSend(s, f); if (v.errors.length) return { errors: v.errors };
    var rates = {}; Object.keys(v.items).forEach(function (k) { var it = items(s, true).filter(function (i) { return i.id === k; })[0]; rates[k] = money(it && it.rate); });
    var b = { id: ids.id, no: nextNo(s), vendor: String(f.vendor || '').trim(), sentDate: f.date, items: v.items, rates: rates, receipts: [], payments: [], closed: false, bill: null, cancelled: false, note: String(f.note || '').trim(), createdAt: ids.at, updatedAt: ids.at };
    /* 2.3.1 fix: remember how many came off the dirty pile; extra pieces (changed during a stay, not on the pile) are allowed
       but a cancel only puts back what was taken from the pile. */
    b.fromPile = {};
    if (f.slip) b.slip = f.slip;
    s.laundryBatches.push(b);
    Object.keys(v.items).forEach(function (k) { b.fromPile[k] = -changeDirty(s, k, -v.items[k], 'Sent ' + b.no, ids.at); });
    if (b.vendor) s.laundryVendor = b.vendor;
    return { batch: b };
  }
  /* rec.items: {itemId: {ok, dmg}}; rec.close: nothing more is coming (rest marked lost); rec.bill: amount when batch is complete */
  function receive(s, b, rec, ids) {
    var err = [], got = {}, any = 0;
    if (b.cancelled || b.closed) return { errors: ['This batch is already ' + (b.cancelled ? 'cancelled.' : 'closed.')] };
    batchItemIds(b).forEach(function (k) {
      var x = rec.items[k] || {}, ok = Number(x.ok || 0), dmg = Number(x.dmg || 0), name = (items(s, true).filter(function (i) { return i.id === k; })[0] || {}).name || k;
      if (!(ok >= 0) || !(dmg >= 0) || Math.floor(ok) !== ok || Math.floor(dmg) !== dmg) return err.push(name + ': whole numbers only');
      if (ok + dmg > outstanding(b, k)) return err.push(name + ': only ' + outstanding(b, k) + ' still at the laundry');
      if (ok || dmg) { got[k] = { ok: ok, dmg: dmg }; any += ok + dmg; }
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date || '')) err.push('Pick the date received.');
    if (!any && !rec.close) err.push('Enter what came back, or tick "Nothing more is coming".');
    if (err.length) return { errors: err };
    if (any) b.receipts.push(Object.assign({ id: ids.id, date: rec.date, items: got, at: ids.at }, rec.slip ? { slip: rec.slip } : {}));
    Object.keys(got).forEach(function (k) { if (got[k].dmg) s.linenMoves.push({ id: ids.id + '-d-' + k, date: rec.date, itemId: k, qty: -got[k].dmg, type: 'Damaged at laundry', note: b.no, batchId: b.id, createdAt: ids.at }); });
    if (rec.close && batchOpen(b)) {
      batchItemIds(b).forEach(function (k) { var o = outstanding(b, k); if (o) s.linenMoves.push({ id: ids.id + '-l-' + k, date: rec.date, itemId: k, qty: -o, type: 'Lost at laundry', note: b.no, batchId: b.id, createdAt: ids.at }); });
      b.closed = true; b.closedDate = rec.date;
    }
    if (batchDone(b) && rec.bill !== '' && rec.bill != null) { var bl = money(rec.bill); if (bl >= 0) b.bill = bl; }
    b.updatedAt = ids.at;
    return { ok: true };
  }
  function cancelBatch(s, b, why, at) {
    if (b.cancelled) return { errors: ['Already cancelled.'] };
    if ((b.receipts || []).length || paid(b) > 0) return { errors: ['Pieces have come back or a payment is recorded, so this batch cannot be cancelled. Close it instead.'] };
    b.cancelled = true; b.cancelledAt = at; b.cancelReason = why || ''; b.updatedAt = at;
    batchItemIds(b).forEach(function (k) { changeDirty(s, k, b.fromPile ? n0(b.fromPile[k]) : n0(b.items[k]), 'Cancelled ' + b.no, at); });
    return { ok: true };
  }
  function moveQty(s, f) {
    var q = Number(f.qty);
    if (!(q >= 0) || Math.floor(q) !== q) return { error: 'Enter a whole number.' };
    if (f.type === 'add') return q > 0 ? { qty: q, label: MOVE_TYPES.add } : { error: 'Enter how many pieces.' };
    if (f.type === 'discard' || f.type === 'lost') return q > 0 ? { qty: -q, label: MOVE_TYPES[f.type] } : { error: 'Enter how many pieces.' };
    if (f.type === 'count') { var d = q - owned(s, f.itemId); return d ? { qty: d, label: MOVE_TYPES.count + ' (counted ' + q + ')' } : { error: 'That is already the total owned.' }; }
    return { error: 'Pick a type.' };
  }

  var R = {
    DEFAULT_ITEMS: DEFAULT_ITEMS, SINGLE_ITEMS: SINGLE_ITEMS, singleBeds: singleBeds, upgrade231: upgrade231, countDue: countDue, applyCount: applyCount, roomReady: roomReady, MOVE_TYPES: MOVE_TYPES, ensure: ensure, items: items, physicalRooms: physicalRooms, par: par, owned: owned, received: received,
    outstanding: outstanding, lostOnClose: lostOnClose, batchItemIds: batchItemIds, batchOpen: batchOpen, batchDone: batchDone, batchPieces: batchPieces, atLaundry: atLaundry,
    dirty: dirty, inRooms: inRooms, position: position, suggestedBill: suggestedBill, missingRates: missingRates, paid: paid, due: due, nextNo: nextNo, alerts: alerts,
    changeDirty: changeDirty, onCheckout: onCheckout, validateSend: validateSend, createBatch: createBatch, receive: receive, cancelBatch: cancelBatch, moveQty: moveQty
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = R; return; }
  window.AHLaundryRules = R;
})();
