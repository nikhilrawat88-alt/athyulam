/* Athulyam Homes Guest Manager — Laundry tracker screens (version 2.3.1). Rules: laundry-logic.js (AHLaundryRules).
   Screens: #/laundry (3 big buttons for staff + owner details), #/laundrysend, #/laundrygot, #/laundryrecv/<id>,
   #/laundrybill, #/laundrybatch/<id>, #/laundrypay/<id>, #/laundrycount, #/laundrycollect, #/laundrystock, #/laundrysetup.
   2.3.1: single-bed linen, − / + counting, laundry slip photo (kept on the phone that took it), monthly count.
   2.4.0: each property has its own linen, laundry shop and rates; screens follow the property switch at the top.
   Data is in Settings (see laundry-logic.js). */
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
  /* 2.4.0 properties. cur() = property picked at the top ('' = all). Routes take the property as /<id>. */
  function multi() { return L.pids(S()).length > 1; }
  function cur() { return H.curProp ? H.curProp() : ''; }
  function pn(pid) { return L.pidName(S(), pid); }
  function pidArg(arg) { var s = S(); if (arg && (s.properties || []).some(function (p) { return p.id === arg; })) return arg; if (cur()) return cur(); return multi() ? '' : L.mainPid(s); }
  function sfx(pid) { return multi() ? '/' + pid : ''; }
  function pickPage(title, route) {
    return { title: title, back: '#/laundry', tab: 'calendar', html: '<div class="card"><h3>Which property?</h3><div class="lbig">' + L.pids(S()).map(function (q) { return '<a href="#/' + route + '/' + esc(q) + '">' + esc(pn(q)) + '</a>'; }).join('') + '</div></div>' };
  }
  function atP(pid) { return multi() ? ' · ' + esc(pn(pid)) : ''; }
  function badge(b) {
    if (b.cancelled) return '<span class="lvtag lv-u">Cancelled</span>';
    if (L.batchOpen(b)) return '<span class="lvtag lv-h">At laundry</span>';
    if (b.bill == null) return '<span class="lvtag lv-h">Bill to enter</span>';
    return L.due(b) > 0 ? '<span class="lvtag lv-u">Unpaid ' + inr(L.due(b)) + '</span>' : '<span class="lvtag lv-p">Paid</span>';
  }
  function batchLine(b) {
    var out = L.batchPieces(b, function (k) { return L.outstanding(b, k); }), sent = L.batchPieces(b, function (k) { return Number(b.items[k]) || 0; });
    return '<a class="card linkcard" href="#/laundrybatch/' + esc(b.id) + '"><div class="lvrow"><div><b>' + esc(b.no) + '</b> · ' + esc(b.vendor || 'Laundry') + atP(L.recPid(S(), b)) + '<br><small>Sent ' + H.fmtDate(b.sentDate) + ' · ' + pcs(sent) + (out ? ' · ' + out + ' still out' : '') + '</small></div>' + badge(b) + '</div></a>';
  }
  /* ---------- 2.3.1 simple parts: style, − / + counter, size tag, slip photo ---------- */
  (function css() {
    if (document.getElementById('lnd-css')) return; var st = document.createElement('style'); st.id = 'lnd-css';
    st.textContent = '.lbig{display:grid;gap:10px;margin:4px 0 14px}.lbig a{display:flex;align-items:center;gap:14px;padding:18px 16px;border-radius:var(--r);text-decoration:none;font:700 19px var(--sans);background:var(--green);color:#fff;border-bottom:3px solid var(--gold)}' +
      '.lbig a.alt{background:var(--card);color:var(--green);border:1px solid var(--green);border-bottom:3px solid var(--gold)}.lbig a span.n{margin-left:auto;font:600 14px var(--sans);background:var(--gold);color:var(--green);border-radius:20px;padding:3px 10px}.lbig a i{font-style:normal;font-size:26px;width:30px;text-align:center}' +
      '.litem{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}.litem:last-child{border-bottom:0}.litem .nm{font-weight:600;font-size:16px;line-height:1.25}.litem .nm small{display:block;font-weight:400;color:var(--muted);font-size:12px}' +
      '.stp{display:flex;align-items:center;gap:6px;flex:none}.stp button{width:48px;height:48px;border-radius:12px;border:1px solid var(--green);background:var(--card);color:var(--green);font:700 24px var(--sans);line-height:1;touch-action:manipulation}.stp button.p{background:var(--green);color:#fff}' +
      '.stp input{width:58px;height:48px;text-align:center;font:700 20px var(--sans);padding:0;margin:0}.sz{display:inline-block;font:700 10px var(--sans);letter-spacing:.04em;padding:1px 6px;border-radius:6px;margin-right:6px;vertical-align:2px;background:#e8efe9;color:var(--green)}.sz.s{background:#f3e9d2;color:#7a5a12}' +
      '.slip{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 12px}.slip img{width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line)}.slipthumbs img{width:96px;height:96px;object-fit:cover;border-radius:8px;border:1px solid var(--line);margin:0 8px 8px 0}' +
      '.lextra{color:#7a5a12;font-size:13px;margin:6px 0 0}details.lown>summary{font:600 15px var(--sans);color:var(--green);padding:12px 2px;cursor:pointer}';
    document.head.appendChild(st);
  })();
  function sizeTag(name) { var n = String(name).toLowerCase(); if (/single|small/.test(n)) return '<span class="sz s">SINGLE</span>'; if (/double|\(big\)/.test(n)) return '<span class="sz">DOUBLE</span>'; return ''; }
  function stepper(name, val, max) { return '<div class="stp"><button type="button" data-step="-1" aria-label="One less">−</button><input name="' + esc(name) + '" type="number" inputmode="numeric" min="0"' + (max != null ? ' max="' + max + '"' : '') + ' step="1" value="' + esc(val == null ? 0 : val) + '"><button type="button" class="p" data-step="1" aria-label="One more">+</button></div>'; }
  function shortName(name) { var t = sizeTag(name); if (!t) return name; var x = String(name).replace(/^(double|single|small)\s+/i, '').replace(/\s*\((big|small)\)/i, ''); return x.charAt(0).toUpperCase() + x.slice(1); }
  function itemRow(label, sub, ctl) { return '<div class="litem"><div class="nm">' + sizeTag(label) + esc(shortName(label)) + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + ctl + '</div>'; }
  function wireSteppers(root) {
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest("[data-step]"); if (!b || !root.contains(b)) return;
      e.preventDefault(); var inp = b.parentNode.querySelector('input'), v = Math.floor(Number(inp.value) || 0) + Number(b.dataset.step), mx = inp.getAttribute('max');
      if (v < 0) v = 0; if (mx !== null && mx !== '' && v > Number(mx)) v = Number(mx);
      inp.value = v; if (H.haptic) H.haptic(); inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  /* Laundry slip photo: shrunk and kept on this phone (not copied to Drive or other phones). */
  function slipPicker() { return H.filePut ? '<div class="slip"><label class="btn"><span>📷 Photo of laundry slip</span><input type="file" accept="image/*" capture="environment" hidden data-slip></label><span data-slipok class="small"></span></div>' : ''; }
  function wireSlip(root, cb) {
    var inp = root.querySelector('[data-slip]'); if (!inp) return;
    inp.onchange = function () {
      var file = inp.files && inp.files[0]; if (!file) return; var ok = root.querySelector('[data-slipok]'); ok.textContent = 'Saving photo…';
      H.compressImage(file, { maxBytes: 150 * 1024, side: 1600 }).then(function (out) {
        var id = 'slip-' + H.uid(); return H.filePut(id, out.blob).then(function () { cb({ fileId: id, at: H.nowISO() }); ok.innerHTML = '<img alt="Slip photo" src="' + URL.createObjectURL(out.blob) + '"> Photo saved'; });
      }).catch(function (e) { ok.textContent = 'Photo not saved: ' + (e && e.message || e); });
    };
  }
  function slipThumbs(list) {
    list = list.filter(function (x) { return x && x.fileId; }); if (!list.length) return '';
    return '<div class="card"><h3>Laundry slip photos</h3><div class="slipthumbs">' + list.map(function (x) { return '<span data-slipimg="' + esc(x.fileId) + '"></span>'; }).join('') + '</div><p class="small">Photos stay on the phone that took them.</p></div>';
  }
  function drawSlips() {
    if (!H.fileGet) return;
    $$('[data-slipimg]').forEach(function (el) {
      H.fileGet(el.dataset.slipimg).then(function (bl) {
        if (!bl) { el.innerHTML = '<small>Photo is on another phone</small>'; return; }
        var u = URL.createObjectURL(bl); el.innerHTML = '<a href="' + u + '" target="_blank" rel="noopener"><img alt="Laundry slip" src="' + u + '"></a>';
      }).catch(function () {});
    });
  }
  function upgrade() { var s = S(); if (!s.linenV231 && L.upgrade231(s, H.uid)) { H.save(); } }

  function unpaidTotal(s, pid) { return s.laundryBatches.reduce(function (t, b) { return t + (L.inP(s, b, pid) ? L.due(b) : 0); }, 0); }

  /* small card for the Housekeeping board */
  function hkCard() {
    var s = S(); if (!L.items(s).length && !s.laundryBatches.length) return '<a class="card linkcard" href="#/laundry"><div class="lvrow"><div><b>Laundry</b><br><small>Track linen sent to the laundry, what came back and the bill. Tap to set up.</small></div><span>›</span></div></a>';
    var c = cur(), out = L.items(s).reduce(function (t, i) { return t + L.atLaundry(s, i.id, c); }, 0), dir = L.items(s).reduce(function (t, i) { return t + L.dirty(s, i.id, c); }, 0), al = L.alerts(s, H.today(), c);
    return '<a class="card linkcard' + (al.some(function (a) { return a.cls === 'red'; }) ? ' alertcard' : '') + '" href="#/laundry"><div class="lvrow"><div><b>Laundry</b><br><small>' + pcs(out) + ' at laundry · ' + pcs(dir) + ' dirty · ' + inr(unpaidTotal(s, c)) + ' unpaid' + (al.length ? ' · <span style="color:var(--red)">' + al.length + ' alert' + (al.length > 1 ? 's' : '') + '</span>' : '') + '</small></div><span>›</span></div></a>';
  }

  routes.laundry = function () {
    upgrade();
    var s = S(), its = L.items(s), t = H.today();
    if (!its.length) return { title: 'Laundry', back: '#/housekeeping', tab: 'calendar', html: empty('Set up your linen first: items, rate per piece and what each room uses.', '<a class="btn primary" href="#/laundrysetup">Set up linen</a>') };
    var c = cur(), secs = c ? [c] : L.pids(s), al = L.alerts(s, t, c);
    var odd = al.filter(function (a) { return /counts do not add up/.test(a.text); });
    if (odd.length > 1) al = al.filter(function (a) { return odd.indexOf(a) < 0 && !/^#\/laundrycount/.test(a.href); }).concat([{ cls: 'amber', href: '#/laundrycount', text: 'Numbers do not add up for ' + odd.length + ' items — tap to count linen' }]);
    /* one block of 3 big buttons per property (only the picked one when the switch is set) */
    var html = secs.map(function (q) {
      var mine = s.laundryBatches.filter(function (b) { return L.inP(s, b, q); }), open = mine.filter(L.batchOpen);
      var tot = { l: 0, d: 0 }; its.forEach(function (i) { tot.l += L.atLaundry(s, i.id, q); tot.d += L.dirty(s, i.id, q); });
      var toPay = mine.filter(function (b) { return L.batchDone(b) && (b.bill == null || L.due(b) > 0); }), un = unpaidTotal(s, q);
      var gotHref = open.length === 1 ? '#/laundryrecv/' + open[0].id : '#/laundrygot' + sfx(q), payHref = toPay.length === 1 ? '#/laundrypay/' + toPay[0].id : '#/laundrybill' + sfx(q);
      return (multi() ? '<h2>' + esc(pn(q)) + (L.vendorFor(s, q).name ? ' <small>' + esc(L.vendorFor(s, q).name) + '</small>' : '') + '</h2>' : '') + '<div class="lbig">' +
        '<a href="#/laundrysend' + sfx(q) + '"><i>🧺</i>Give to laundry' + (tot.d ? '<span class="n">' + tot.d + ' dirty</span>' : '') + '</a>' +
        '<a href="' + gotHref + '"' + (open.length ? '' : ' class="alt"') + '><i>✅</i>Got back' + (tot.l ? '<span class="n">' + tot.l + ' out</span>' : '') + '</a>' +
        '<a href="' + payHref + '"' + (toPay.length ? '' : ' class="alt"') + '><i>₹</i>Pay bill' + (un > 0 ? '<span class="n">' + inr(un) + '</span>' : toPay.length ? '<span class="n">enter bill</span>' : '') + '</a>' +
        '</div><div class="actions"><a class="btn" href="#/laundrycount' + sfx(q) + '">Count linen</a><a class="btn" href="#/laundrycollect' + sfx(q) + '">Add dirty linen</a></div>';
    }).join('') +
      (al.length ? '<div class="card alertcard">' + al.map(function (a) { return '<p><a href="' + a.href + '" style="color:' + (a.cls === 'red' ? 'var(--red)' : 'inherit') + '">' + esc(a.text) + ' ›</a></p>'; }).join('') + '</div>' : '') +
      '<details class="lown"><summary>Full details (owner)</summary>' +
      secs.map(function (q) {
        var mine = s.laundryBatches.filter(function (b) { return L.inP(s, b, q); }), open = mine.filter(L.batchOpen), rest = mine.filter(function (b) { return !L.batchOpen(b); }).slice(-15).reverse();
        return '<div class="card"><h3>Linen position' + atP(q) + '</h3><div style="overflow-x:auto"><table class="tbl"><tr><th>Item</th><th>Owned</th><th>Rooms</th><th>Store</th><th>Dirty</th><th>Laundry</th></tr>' + its.map(function (i) {
          var p = L.position(s, i.id, q);
          return '<tr><td>' + esc(i.name) + '</td><td>' + p.owned + '</td><td>' + p.inRooms + '</td><td' + (p.store < 0 || (p.need && p.store < p.need) ? ' class="due"' : '') + '>' + p.store + '</td><td>' + p.dirty + '</td><td>' + p.laundry + '</td></tr>';
        }).join('') + '</table></div></div>' +
          '<h2>At the laundry' + atP(q) + '</h2>' + (open.length ? open.map(batchLine).join('') : '<p class="small">Nothing at the laundry.</p>') +
          (rest.length ? '<h2>Earlier batches' + atP(q) + '</h2>' + rest.map(batchLine).join('') : '') +
          '<div class="actions"><a class="btn" href="#/laundrystock' + sfx(q) + '">Stock' + atP(q) + ': add / discard / count</a></div>';
      }).join('') +
      '<p class="small">Rooms = linen on beds in rooms that are not Dirty. Store = clean pieces left (owned − rooms − dirty − laundry). Check-out puts the room’s linen on the dirty pile by itself.' + (multi() ? ' Each property has its own linen, laundry shop and rates.' : '') + '</p>' +
      '<div class="actions"><a class="btn" href="#/laundrysetup">Linen setup, shops & rates</a></div></details>';
    return { title: 'Laundry', back: '#/housekeeping', tab: 'calendar', html: html };
  };

  routes.laundrygot = function (arg) {
    var q = pidArg(arg), open = S().laundryBatches.filter(function (b) { return L.batchOpen(b) && L.inP(S(), b, q); });
    if (open.length === 1) { setTimeout(function () { location.replace('#/laundryrecv/' + open[0].id); }, 0); }
    return { title: 'Got back', back: '#/laundry', tab: 'calendar', html: open.length ? '<p class="small">Which trip came back?</p>' + open.map(batchLine).join('') : empty('Nothing is at the laundry right now.') };
  };
  routes.laundrybill = function (arg) {
    var q = pidArg(arg), list = S().laundryBatches.filter(function (b) { return L.inP(S(), b, q) && L.batchDone(b) && (b.bill == null || L.due(b) > 0); });
    return { title: 'Pay laundry bill', back: '#/laundry', tab: 'calendar', html: list.length ? list.map(function (b) { return batchLine(b).replace('#/laundrybatch/', '#/laundrypay/'); }).join('') : empty('No laundry bill to pay. A bill comes here once all pieces of a trip are back.') };
  };

  routes.laundrycount = function (arg) {
    upgrade();
    var pid = pidArg(arg); if (!pid) return pickPage('Count linen', 'laundrycount');
    var s = S(), its = L.items(s);
    if (!its.length) return { title: 'Count linen', back: '#/laundry', html: empty('Set up your linen first.', '<a class="btn primary" href="#/laundrysetup">Set up linen</a>') };
    var html = '<form id="lcn" novalidate><div class="card"><h3>Count linen' + atP(pid) + '</h3><p class="small">Count only two places: the <b>clean cupboard</b> and the <b>dirty pile</b>. Linen on beds and at the laundry is counted by the app. Numbers start at what the app expects — change them to what you really see.</p></div>' +
      its.map(function (i) {
        var p = L.position(s, i.id, pid);
        return '<div class="card"><h3>' + sizeTag(i.name) + esc(shortName(i.name)) + '</h3>' + itemRow('Clean in cupboard', 'app expects ' + Math.max(p.store, 0), stepper('st_' + i.id, Math.max(p.store, 0))) + itemRow('Dirty pile', 'app expects ' + p.dirty, stepper('dr_' + i.id, p.dirty)) + '<p class="small" style="margin:6px 0 0">On beds ' + p.inRooms + ' · at laundry ' + p.laundry + '</p></div>';
      }).join('') + '<div id="lcnerr"></div><button class="btn primary big" type="submit">Save count</button></form>';
    return {
      title: 'Count linen', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        var f = $('#lcn'); wireSteppers(f);
        f.onsubmit = function (ev) {
          ev.preventDefault(); var c = {}; L.items(S()).forEach(function (i) { c[i.id] = { store: f.elements['st_' + i.id].value.trim() || 0, dirty: f.elements['dr_' + i.id].value.trim() || 0 }; });
          var r = L.applyCount(S(), c, { id: H.uid(), at: H.nowISO(), date: H.today() }, pid);
          if (r.errors) return ($('#lcnerr').innerHTML = errBox(r.errors));
          done(r.changes.length ? 'Count saved — ' + r.changes.length + ' item' + (r.changes.length > 1 ? 's' : '') + ' corrected' : 'Count saved — everything matched', '#/laundry');
        };
      }
    };
  };

  function readCounts(f, prefix) { var o = {}; L.items(S()).forEach(function (i) { var el = f.elements[prefix + i.id]; if (el) o[i.id] = el.value.trim(); }); return o; }

  routes.laundrysend = function (arg) {
    upgrade();
    var pid = pidArg(arg); if (!pid) return pickPage('Give to laundry', 'laundrysend');
    var s = S(), its = L.items(s);
    var html = '<form id="lsf" novalidate><div class="card"><h3>Give to laundry' + atP(pid) + '</h3>' +
      '<p class="small">Count each item in front of the laundry person. Numbers start with the dirty pile — use − / + to match what you hand over.</p>' +
      its.map(function (i) { var d = L.dirty(s, i.id, pid), rt = L.rateFor(s, pid, i.id); return itemRow(i.name, 'dirty pile ' + d + (rt > 0 ? ' · ₹' + rt + '/pc' : ''), stepper('c_' + i.id, d)); }).join('') +
      '<div id="lsextra"></div>' + slipPicker() +
      '<details><summary class="small">Date, laundry name, note</summary><div class="two">' + field('Laundry / dhobi', '<input name="vendor" value="' + esc(L.vendorFor(s, pid).name || '') + '" placeholder="Name">') + field('Date given', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
      field('Note', '<input name="note" placeholder="e.g. slip no. 145">') + '</details>' +
      '<div id="lserr"></div><button class="btn primary big" type="submit">Save</button></div></form>';
    return {
      title: 'Give to laundry', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        var f = $('#lsf'), slip = null; wireSteppers(f); wireSlip(f, function (x) { slip = x; });
        function extra() {
          var v = L.validateSend(S(), { pid: pid, date: H.today(), items: readCounts(f, 'c_') }), ks = Object.keys(v.extra || {});
          $('#lsextra').innerHTML = ks.length ? '<p class="lextra">' + esc(ks.map(function (k) { return v.extra[k] + ' ' + itemName(k).toLowerCase(); }).join(', ')) + ' more than the dirty pile — fine if they were changed during a stay.</p>' : '';
        }
        f.addEventListener('input', extra); extra();
        f.onsubmit = function (ev) {
          ev.preventDefault();
          var r = L.createBatch(S(), { pid: pid, vendor: f.elements.vendor.value, date: f.elements.date.value, note: f.elements.note.value, items: readCounts(f, 'c_'), slip: slip }, { id: H.uid(), at: H.nowISO() });
          if (r.errors) return ($('#lserr').innerHTML = errBox(r.errors));
          done('Saved: ' + pcs(L.batchPieces(r.batch, function (k) { return r.batch.items[k]; })) + ' given to laundry (' + r.batch.no + ')', '#/laundry');
        };
      }
    };
  };

  routes.laundrybatch = function (id) {
    var s = S(), b = batch(id); if (!b) return { title: 'Not found', back: '#/laundry', html: empty('This batch does not exist.') };
    var ids = L.batchItemIds(b), miss = L.missingRates(b);
    var html = '<div class="card hero"><div class="lvrow"><b class="name">' + esc(b.no) + '</b>' + badge(b) + '</div><div class="bk-mid">' + esc(b.vendor || 'Laundry') + atP(L.recPid(s, b)) + ' · sent ' + H.fmtDate(b.sentDate) + (b.closed ? ' · closed ' + H.fmtDate(b.closedDate) : '') + '</div>' + (b.note ? '<div class="bk-mid">' + esc(b.note) + '</div>' : '') +
      (b.cancelled ? '<div class="flag fl-overdue">Cancelled' + (b.cancelReason ? ': ' + esc(b.cancelReason) : '') + '</div>' : '') + '</div>' +
      '<div class="actions">' + (L.batchOpen(b) ? '<a class="btn primary" href="#/laundryrecv/' + esc(b.id) + '">Got back</a>' : '') +
      (L.batchDone(b) ? '<a class="btn' + (b.bill == null || L.due(b) > 0 ? ' primary' : '') + '" href="#/laundrypay/' + esc(b.id) + '">' + (b.bill == null ? 'Enter bill' : L.due(b) > 0 ? 'Pay ' + inr(L.due(b)) : 'Bill & payments') + '</a>' : '') +
      (!b.cancelled && !(b.receipts || []).length && L.paid(b) === 0 ? '<button class="btn danger" id="lbcancel">Cancel batch</button>' : '') + '</div>' +
      '<div class="card"><h3>Pieces</h3><table class="tbl"><tr><th>Item</th><th>Sent</th><th>Back OK</th><th>Damaged</th><th>' + (b.closed ? 'Lost' : 'Still out') + '</th></tr>' + ids.map(function (k) {
        var r = L.received(b, k); return '<tr><td>' + esc(itemName(k)) + '</td><td>' + b.items[k] + '</td><td>' + r.ok + '</td><td>' + (r.dmg ? '<span class="due">' + r.dmg + '</span>' : 0) + '</td><td>' + (b.closed ? (L.lostOnClose(b, k) ? '<span class="due">' + L.lostOnClose(b, k) + '</span>' : 0) : L.outstanding(b, k)) + '</td></tr>';
      }).join('') + '</table>' + (miss.length ? '<p class="small">No rate was set for ' + esc(miss.map(itemName).join(', ')) + ' when this batch was sent: enter the bill as per the laundry slip.</p>' : '') + '</div>' +
      ((b.receipts || []).length ? '<div class="card"><h3>Received</h3>' + b.receipts.map(function (r) { return '<p><b>' + H.fmtDate(r.date) + '</b> · ' + esc(Object.keys(r.items).map(function (k) { var x = r.items[k]; return itemName(k) + ' ' + x.ok + (x.dmg ? ' (+' + x.dmg + ' damaged)' : ''); }).join(', ')) + '</p>'; }).join('') + '</div>' : '') +
      (b.bill != null ? '<div class="card"><h3>Bill</h3>' + row('Bill', inr(b.bill), 'strong') + row('Paid', inr(L.paid(b))) + row('Still to pay', inr(L.due(b)), L.due(b) > 0 ? 'strong' : 'muted') + '</div>' : '') +
      slipThumbs([b.slip].concat((b.receipts || []).map(function (r) { return r.slip; })));
    return {
      title: 'Laundry batch', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        drawSlips();
        var c = $('#lbcancel'); if (c) c.onclick = function () {
          var why = prompt('Cancel ' + b.no + '? It stays in the list, crossed out, and the pieces go back on the dirty pile. Reason (optional):'); if (why === null) return;
          var r = L.cancelBatch(S(), b, why.trim(), H.nowISO()); if (r.errors) return bad(r.errors[0]); done(b.no + ' cancelled');
        };
      }
    };
  };

  routes.laundryrecv = function (id) {
    var s = S(), b = batch(id); if (!b || !L.batchOpen(b)) return { title: 'Got back', back: '#/laundry', html: empty('This trip is not at the laundry.') };
    var ids = L.batchItemIds(b).filter(function (k) { return L.outstanding(b, k) > 0; });
    var html = '<form id="lrf" novalidate><div class="card"><h3>Got back · ' + esc(b.no) + '</h3><p class="small">Given ' + H.fmtDate(b.sentDate) + '. Numbers start at what was given — use − if something did not come back yet.</p>' +
      ids.map(function (k) { var o = L.outstanding(b, k); return itemRow(itemName(k), 'given ' + o, stepper('ok_' + k, o, o)); }).join('') +
      '<label class="chk"><input type="checkbox" id="lrdmg"> Something came back damaged / torn / stained</label>' +
      '<div id="lrdmgbox" style="display:none">' + ids.map(function (k) { return itemRow(itemName(k), 'damaged', stepper('dm_' + k, 0)); }).join('') + '</div>' +
      slipPicker() +
      '<details><summary class="small">Date and more</summary>' + field('Date received', '<input name="date" type="date" value="' + H.today() + '">') +
      '<label class="chk"><input type="checkbox" name="close"> Nothing more is coming from this trip (missing pieces are marked lost)</label></details>' +
      '<div id="lrbill">' + field('Bill ₹ (as per laundry slip)', '<input name="bill" type="number" inputmode="decimal" min="0" step="any" value="">', '', 'Filled as pieces back × rate. Change it if the slip says different.') + '</div>' +
      '<div id="lrerr"></div><button class="btn primary big" type="submit">Save</button></div></form>';
    return {
      title: 'Got back', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        var f = $('#lrf'), slip = null; wireSteppers(f); wireSlip(f, function (x) { slip = x; });
        $('#lrdmg').onchange = function () { $('#lrdmgbox').style.display = this.checked ? '' : 'none'; if (!this.checked) ids.forEach(function (k) { f.elements['dm_' + k].value = 0; }); upd(); };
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
        f.addEventListener('input', function (e) { if (e.target.name !== 'bill') upd(); }); f.elements.close.onchange = upd; upd();
        f.onsubmit = function (ev) {
          ev.preventDefault();
          if (f.elements.close.checked && !confirm('Close ' + b.no + '? Pieces not entered are marked lost and taken off your stock.')) return;
          var r = L.receive(S(), b, { date: f.elements.date.value, items: rec(), close: f.elements.close.checked, bill: complete() ? f.elements.bill.value.trim() : '', slip: slip }, { id: H.uid(), at: H.nowISO() });
          if (r.errors) return ($('#lrerr').innerHTML = errBox(r.errors));
          done(L.batchOpen(b) ? 'Saved — some pieces still at the laundry' : (b.bill == null ? 'All back — enter the bill' : 'All back · bill ' + inr(b.bill)), L.batchDone(b) && L.due(b) > 0 ? '#/laundrypay/' + b.id : '#/laundry');
        };
      }
    };
  };

  /* Bill and payments. Paying adds an expense (Laundry, laundryRef); cancelling adds a negative reversal. */
  function addExpense(b, p, amount, note, reversal) {
    var now = H.nowISO(), e = { id: H.uid(), amount: amount, date: reversal ? H.today() : p.date, category: 'Laundry', method: p.method, note: note, laundryRef: b.id, createdAt: now, updatedAt: now };
    if ((S().properties || []).length) e.propertyId = L.recPid(S(), b); /* 2.4.0: laundry bill counts under its property */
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

  routes.laundrycollect = function (arg) {
    var pid = pidArg(arg); if (!pid) return pickPage('Dirty linen', 'laundrycollect');
    var s = S();
    var html = '<form id="lcf" novalidate><div class="card"><h3>Dirty linen' + atP(pid) + '</h3><p class="small">Check-out adds the room’s linen by itself. Use this for linen changed during a stay, kitchen or staff linen, or to correct the pile after counting.</p>' +
      '<label class="chk"><input type="radio" name="mode" value="add" checked> Add to the dirty pile</label><label class="chk"><input type="radio" name="mode" value="set"> Set the exact dirty count (after counting)</label>' +
      L.items(s).map(function (i) { return itemRow(i.name, 'now ' + L.dirty(s, i.id, pid), stepper('d_' + i.id, '')); }).join('') + '<div id="lcerr"></div><button class="btn primary big" type="submit">Save</button></div></form>';
    return {
      title: 'Dirty linen', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        wireSteppers($('#lcf'));
        $('#lcf').onsubmit = function (ev) {
          ev.preventDefault(); var f = this, mode = f.elements.mode.value, c = readCounts(f, 'd_'), err = [], ch = 0, at = H.nowISO();
          Object.keys(c).forEach(function (k) { if (c[k] !== '' && (!(Number(c[k]) >= 0) || Math.floor(Number(c[k])) !== Number(c[k]))) err.push(itemName(k) + ': whole number'); });
          if (err.length) return ($('#lcerr').innerHTML = errBox(err));
          Object.keys(c).forEach(function (k) { if (c[k] === '' || (mode === 'add' && Number(c[k]) === 0)) return; var q = Number(c[k]); ch += Math.abs(L.changeDirty(S(), k, mode === 'set' ? q - L.dirty(S(), k, pid) : q, mode === 'set' ? 'Counted' : 'Added by hand', at, pid)); });
          if (!ch) return ($('#lcerr').innerHTML = errBox(['Nothing changed.']));
          done('Dirty pile updated', '#/laundry');
        };
      }
    };
  };

  routes.laundrystock = function (arg) {
    var pid = pidArg(arg); if (!pid) return pickPage('Linen stock', 'laundrystock');
    var s = S(), its = L.items(s), mv = s.linenMoves.filter(function (m) { return L.inP(s, m, pid); }).reverse().slice(0, 40);
    var html = '<form id="lkf" novalidate><div class="card"><h3>Stock change' + atP(pid) + '</h3>' +
      field('Item', '<select name="itemId">' + options(its.map(function (i) { return { id: i.id, name: i.name + ' (owned ' + L.owned(s, i.id, pid) + ')' }; }), '') + '</select>') +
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
          var r = L.moveQty(S(), { pid: pid, type: f.elements.type.value, itemId: f.elements.itemId.value, qty: f.elements.qty.value });
          if (r.error) return ($('#lkerr').innerHTML = errBox([r.error]));
          var now = H.nowISO(); S().linenMoves.push({ id: H.uid(), date: f.elements.date.value || H.today(), itemId: f.elements.itemId.value, qty: r.qty, type: r.label, note: f.elements.note.value.trim(), pid: pid, createdAt: now });
          done('Stock saved: ' + (r.qty > 0 ? '+' : '') + r.qty + ' ' + itemName(f.elements.itemId.value));
        };
        $$('[data-lmc]').forEach(function (btn) { btn.onclick = function () { var m = S().linenMoves.filter(function (x) { return x.id === btn.dataset.lmc; })[0]; if (!m || !confirm('Cancel this stock entry? It stays in the history, crossed out.')) return; m.cancelled = true; m.cancelledAt = H.nowISO(); done('Stock entry cancelled'); }; });
      }
    };
  };

  routes.laundrysetup = function () {
    var s = S(), all = L.items(s, true), rooms = L.physicalRooms(s), P = L.pids(s), mul = P.length > 1;
    if (!all.length) all = L.DEFAULT_ITEMS.map(function (n) { return { id: '', name: n, rate: '', active: true }; });
    var rlab = function (q) { return '₹ per piece' + (mul ? ' · ' + pn(q) : ''); };
    var rval = function (i, q) { var v = i.id ? ((s.laundryRates[q] || {})[i.id]) : ''; return v === undefined || v === null ? '' : v; };
    var html = '<form id="lsu" novalidate><div class="card"><h3>Laundry shop' + (mul ? ' per property' : '') + '</h3>' +
      P.map(function (q, j) { var v = L.vendorFor(s, q); return '<div class="two">' + field('Laundry / dhobi' + (mul ? ' · ' + esc(pn(q)) : ''), '<input name="vn' + j + '" value="' + esc(v.name || '') + '" placeholder="Name">') + field('Phone', '<input name="vp' + j + '" type="tel" inputmode="tel" value="' + esc(v.phone || '') + '">') + '</div>'; }).join('') + '</div>' +
      '<div class="card"><h3>Linen items & laundry rate</h3><p class="small">Rate = what the laundry charges per piece' + (mul ? ', separately for each property’s laundry' : '') + '. Leave blank if you do not know yet; the bill can always be typed in.</p>' +
      all.map(function (i, x) { return '<div class="two" data-it="' + x + '"><input type="hidden" name="id' + x + '" value="' + esc(i.id) + '">' + field('Item', '<input name="nm' + x + '" value="' + esc(i.name) + '">') + P.map(function (q, j) { return field(esc(rlab(q)), '<input name="rt' + x + '_' + j + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(rval(i, q)) + '">'); }).join('') + '<label class="chk"><input type="checkbox" name="ac' + x + '"' + (i.active !== false ? ' checked' : '') + '> In use</label></div>'; }).join('') +
      '<div class="two">' + field('New item', '<input name="nmN" placeholder="e.g. Kitchen napkin">') + P.map(function (q, j) { return field(esc(rlab(q)), '<input name="rtN_' + j + '" type="number" inputmode="decimal" min="0" step="any">'); }).join('') + '</div></div>' +
      '<div class="card"><h3>Linen per room</h3><p class="small">What one made-up room uses. Check-out puts this on the dirty pile. Single items: one per single bed (Deluxe 1, King 1, Family 2) — change if a bed uses more.</p>' + (rooms.length ? '<div style="overflow-x:auto"><table class="tbl"><tr><th>Room</th>' + all.map(function (i) { return '<th>' + esc(i.name) + '</th>'; }).join('') + '</tr>' + rooms.map(function (r) {
        return '<tr><td>' + esc(r.name) + (mul ? '<br><small>' + esc(pn(L.roomPid(s, r))) + '</small>' : '') + '</td>' + all.map(function (i, x) { var v = i.id ? (s.linenPar[r.id] || {})[i.id] || '' : (L.SINGLE_ITEMS.indexOf(i.name) >= 0 ? L.singleBeds(r.name) || '' : ''); return '<td><input name="p_' + esc(r.id) + '_' + x + '" type="number" inputmode="numeric" min="0" step="1" style="width:56px" value="' + esc(v) + '"></td>'; }).join('') + '</tr>';
      }).join('') + '</table></div>' : '<p class="small">Add rooms in Settings first.</p>') + '</div>' +
      '<div class="card">' + field('Alert when a batch is out for (days)', '<input name="days" type="number" inputmode="numeric" min="1" step="1" value="' + esc(s.laundryAlertDays) + '">') + '</div>' +
      '<div id="lsuerr"></div><button class="btn primary big" type="submit">Save setup</button></form>';
    return {
      title: 'Linen setup', back: '#/laundry', tab: 'calendar', html: html, after: function () {
        $('#lsu').onsubmit = function (ev) {
          ev.preventDefault(); var f = this, st = S(), err = [], list = [], names = {};
          all.forEach(function (i, x) {
            var nm = f.elements['nm' + x].value.trim();
            if (!nm) { if (i.id) err.push('Item ' + (x + 1) + ' needs a name (untick In use instead of clearing it).'); return; }
            var rates = P.map(function (q, j) { var rt = f.elements['rt' + x + '_' + j].value.trim(); if (rt !== '' && !(Number(rt) >= 0)) err.push(nm + ': rate must be a number'); return rt === '' ? '' : Math.round(Number(rt) * 100) / 100; });
            list.push({ x: x, id: f.elements['id' + x].value || H.uid(), name: nm, rates: rates, active: f.elements['ac' + x].checked });
          });
          var nN = f.elements.nmN.value.trim();
          if (nN) list.push({ x: -1, id: H.uid(), name: nN, rates: P.map(function (q, j) { var v = f.elements['rtN_' + j].value.trim(); return v === '' ? '' : Math.round(Number(v) * 100) / 100; }), active: true });
          list.forEach(function (i) { var k = i.name.toLowerCase(); if (names[k]) err.push('Two items are called ' + i.name); names[k] = 1; });
          var days = Number(f.elements.days.value); if (!(days >= 1) || Math.floor(days) !== days) err.push('Alert days: whole number, 1 or more');
          if (err.length) return ($('#lsuerr').innerHTML = errBox(err));
          var keep = {}; st.linenItems.forEach(function (i) { keep[i.id] = i; });
          /* rates per property; the item's own rate keeps the main property's rate for phones still on 2.3.x */
          var mi = Math.max(P.indexOf(L.mainPid(st)), 0);
          st.linenItems = list.map(function (i) { var o = keep[i.id] || {}; o.id = i.id; o.name = i.name; o.rate = i.rates[mi]; o.active = i.active; return o; });
          P.forEach(function (q, j) {
            var m = st.laundryRates[q] = st.laundryRates[q] || {};
            list.forEach(function (i) { if (i.rates[j] === '') delete m[i.id]; else m[i.id] = i.rates[j]; });
            st.laundryVendors[q] = { name: f.elements['vn' + j].value.trim(), phone: f.elements['vp' + j].value.trim() };
          });
          if (st.laundryVendors[L.mainPid(st)]) st.laundryVendor = st.laundryVendors[L.mainPid(st)].name;
          rooms.forEach(function (r) { var m = st.linenPar[r.id] = st.linenPar[r.id] || {}; list.forEach(function (i) { if (i.x < 0) return; var el = f.elements['p_' + r.id + '_' + i.x]; if (!el) return; var q = Math.floor(Number(el.value)); if (q > 0) m[i.id] = q; else delete m[i.id]; }); });
          st.laundryAlertDays = days; st.linenV231 = true;
          done('Linen setup saved', '#/laundry');
        };
      }
    };
  };

  window.AHLaundry = {
    hkCard: hkCard,
    roomReady: function (roomId) { return L.roomReady(S(), roomId); },
    onCheckout: function (roomIds, b) { return L.onCheckout(S(), roomIds, 'Check-out ' + ((b && (b.no || b.guestName)) || ''), H.nowISO()); },
    alerts: function () { return L.alerts(S(), H.today(), cur()); }
  };
})();
