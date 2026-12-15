/* Athulyam Homes Guest Manager — Dynamic pricing screens (version 2.3.0). Rules: pricing-logic.js (AHPricingRules).
   Screens: #/pricing (today's suggestions, approve), #/pricingsetup (rules & holidays), #/pricequote (price a stay).
   The app only suggests: the owner accepts, types his own price or skips. Accepted prices are used for new
   Direct bookings; Airbnb, Booking.com and MakeMyTrip are updated by hand (copy list provided). */
(function () {
  'use strict';
  var H = window.AHApp && window.AHApp.ext, P = window.AHPricingRules;
  if (!H || !P) return;
  var routes = H.routes, esc = H.esc, field = H.field, options = H.options, tile = H.tile, empty = H.empty, inr = H.inr;
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function S() { return P.ensure(H.S()); }
  function D() { return window.AHApp._data(); }
  function now() { return { date: H.today(), hour: new Date().getHours() }; }
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function dayLabel(d) { return DAYS[P.weekday(d)].slice(0, 3) + ' ' + H.fmtShort(d); }
  function pctTag(p) { return p ? '<span class="lvtag ' + (p > 0 ? 'lv-p' : 'lv-h') + '">' + (p > 0 ? '+' : '−') + Math.abs(p) + '%</span>' : ''; }
  function bad(m) { H.toast(m, true); }
  function copy(text, okMsg) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { H.toast(okMsg || 'Copied'); }).catch(function () { window.prompt('Copy this:', text); });
  }
  (function css() {
    if (document.getElementById('dp-css')) return;
    var st = document.createElement('style'); st.id = 'dp-css';
    st.textContent = '.dp-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid rgba(0,0,0,.08)}' +
      '.dp-row:first-of-type{border-top:0}.dp-price{font-variant-numeric:tabular-nums}.dp-price s{opacity:.55;margin-right:6px}' +
      '.dp-why{display:block;opacity:.7;font-size:12px;margin-top:2px}.dp-act{display:flex;gap:6px;flex-wrap:wrap;align-items:center}' +
      '.dp-act input{width:96px;padding:6px 8px}.dp-own{display:none;gap:6px}.dp-own.on{display:flex}';
    document.head.appendChild(st);
  })();

  /* ---------- Home card ---------- */
  function homeCard() {
    var s = S(); if (s.dynRules.on === false) return '';
    var list; try { list = P.suggestions(D(), now()); } catch (e) { return ''; }
    if (!list.length) return '';
    var same = list.filter(function (x) { return x.sameNight; });
    if (same.length) return '<a class="card linkcard alertcard" href="#/pricing"><div class="lvrow"><div><b>Tonight: ' + same.length + ' empty unit' + (same.length > 1 ? 's' : '') + '</b><br><small>Same-night deal ready: ' + same.map(function (x) { return esc(x.roomName) + ' ' + inr(x.price); }).join(' · ') + '. Tap to approve.</small></div><span>›</span></div></a>';
    return '<a class="card linkcard" href="#/pricing"><div class="lvrow"><div><b>Price suggestions</b><br><small>' + list.length + ' night' + (list.length > 1 ? 's' : '') + ' to review in the next ' + s.dynRules.horizon + ' days</small></div><span>›</span></div></a>';
  }

  /* ---------- #/pricing ---------- */
  routes.pricing = function () {
    var s = S(), t = now(), data = D();
    if (P.prune(s, t.date)) H.save();
    var noTariff = P.units(s).filter(function (u) { return !(Number(u.tariff) > 0); });
    if (s.dynRules.on === false) return { title: 'Dynamic pricing', back: '#/more', tab: 'more', html: empty('Dynamic pricing is switched off.', '<a class="btn primary" href="#/pricingsetup">Turn it on</a>') };
    var list = P.suggestions(data, t), live = P.liveList(data, t), same = list.filter(function (x) { return x.sameNight; });
    var byDate = {}; list.forEach(function (x) { (byDate[x.date] = byDate[x.date] || []).push(x); });
    var html = (noTariff.length ? '<div class="warn">No tariff for ' + noTariff.map(function (u) { return esc(u.name); }).join(', ') + '. Set it in More → Settings → Rooms, or these get no suggestions.</div>' : '') +
      (same.length ? '<div class="card alertcard"><h3>Tonight — still empty</h3><p class="small">' + same.length + ' unit' + (same.length > 1 ? 's are' : ' is') + ' unsold after ' + P.fmtHour(s.dynRules.sameNightHour) + '. Approve the deal, then send it to your WhatsApp contacts or walk-in enquiries.</p></div>' : '') +
      '<div class="tiles t3">' + tile('To review', String(list.length), 'next ' + s.dynRules.horizon + ' days') + tile('Approved prices', String(live.filter(function (x) { return !x.sold; }).length), 'unsold nights') + tile('Max drop', s.dynRules.maxDropPct + '%', 'rise up to ' + s.dynRules.maxRisePct + '%') + '</div>' +
      (list.length ? '<div class="actions"><button class="btn primary" id="dpAll">Accept all ' + list.length + '</button></div>' : '') +
      (list.length ? Object.keys(byDate).map(function (d) {
        return '<div class="card"><h3>' + dayLabel(d) + (d === t.date ? ' · tonight' : '') + '</h3>' + byDate[d].map(function (x) {
          var k = x.roomId + '|' + x.date;
          return '<div class="dp-row"><div><b>' + esc(x.roomName) + '</b> ' + pctTag(x.pct) + '<span class="dp-why">' + x.reasons.map(function (r) { return esc(r.label) + ' ' + (r.pct > 0 ? '+' : '−') + Math.abs(r.pct) + '%'; }).join(' · ') +
            (x.pctRaw !== x.pct ? ' · capped at ' + (x.pct > 0 ? '+' : '−') + Math.abs(x.pct) + '%' : '') + (x.decided ? ' · was ' + (x.decided.t === 'skip' ? 'skipped' : inr(x.decided.p)) : '') + '</span></div>' +
            '<div class="dp-act"><span class="dp-price"><s>' + inr(x.base) + '</s><b>' + inr(x.price) + '</b></span>' +
            '<button class="btn sm primary" data-ok="' + esc(k) + '">Accept</button><button class="btn sm" data-ownopen="' + esc(k) + '">My price</button><button class="btn sm" data-skip="' + esc(k) + '">Skip</button>' +
            '<span class="dp-own" id="own-' + esc(k) + '"><input type="number" inputmode="numeric" min="1" step="1" placeholder="₹" data-ownval="' + esc(k) + '"><button class="btn sm primary" data-ownset="' + esc(k) + '">Set</button></span></div></div>';
        }).join('') + '</div>';
      }).join('') : empty('No suggestions right now. Every unsold night in the next ' + s.dynRules.horizon + ' days is at its normal rate or already decided.')) +
      '<h2>Approved prices</h2>' + (live.length ? '<div class="card">' + live.map(function (x) {
        return '<div class="dp-row"><div><b>' + esc(x.roomName) + '</b> · ' + dayLabel(x.date) + (x.sold ? ' <span class="lvtag lv-p">Sold</span>' : '') + '</div><div class="dp-act"><span class="dp-price"><s>' + inr(x.base) + '</s><b>' + inr(x.price) + '</b></span>' + (x.sold ? '' : '<button class="btn sm" data-reset="' + esc(x.roomId + '|' + x.date) + '">Back to normal</button>') + '</div></div>';
      }).join('') + '</div><div class="actions"><button class="btn" id="dpOta">Copy list for Airbnb / Booking.com / MMT</button></div>' : '<p class="small">None yet. Accepted prices are used automatically for new Direct bookings.</p>') +
      '<div class="actions"><a class="btn" href="#/pricequote">Price a stay (quote)</a><a class="btn" href="#/pricingsetup">Rules & holidays</a></div>' +
      '<p class="small">Prices are before GST. Suggestions use the rate card (season rate or tariff) as the base, and count bookings in the app plus the Airbnb / Booking.com / MMT calendars as sold. Nothing changes until you tap Accept or Set.</p>';
    var map = {}; list.forEach(function (x) { map[x.roomId + '|' + x.date] = x; });
    return { title: 'Dynamic pricing', back: '#/more', tab: 'more', html: html, after: function () {
      var at = H.nowISO();
      function act(k, type, price) {
        var x = map[k]; if (!x) return bad('This suggestion has changed. Refreshing.') || H.render();
        var e = P.decide(S(), x, type, price, at); if (e) return bad(e);
        H.save().then(function () { H.toast(type === 'skip' ? 'Skipped' : 'Price set: ' + x.roomName + ' ' + H.fmtShort(x.date) + ' ' + inr(type === 'own' ? Math.round(price) : x.price)); H.render(); });
      }
      $$('[data-ok]').forEach(function (b) { b.onclick = function () { act(b.dataset.ok, 'ok'); }; });
      $$('[data-skip]').forEach(function (b) { b.onclick = function () { act(b.dataset.skip, 'skip'); }; });
      $$('[data-ownopen]').forEach(function (b) { b.onclick = function () { var el = document.getElementById('own-' + b.dataset.ownopen); el.classList.add('on'); el.querySelector('input').focus(); }; });
      $$('[data-ownset]').forEach(function (b) { b.onclick = function () { var v = document.querySelector('[data-ownval="' + b.dataset.ownset + '"]').value; act(b.dataset.ownset, 'own', v); }; });
      $$('[data-reset]').forEach(function (b) {
        b.onclick = function () {
          var p = b.dataset.reset.split('|'), x = { roomId: p[0], date: p[1], base: P.baseRate(S(), p[0], p[1]), price: P.approved(S(), p[0], p[1]) };
          P.decide(S(), x, 'reset', 0, at); H.save().then(function () { H.toast('Back to the normal rate'); H.render(); });
        };
      });
      var all = $('#dpAll'); if (all) all.onclick = function () {
        list.forEach(function (x) { P.decide(S(), x, 'ok', 0, at); });
        H.save().then(function () { H.toast(list.length + ' prices accepted'); H.render(); });
      };
      var ota = $('#dpOta'); if (ota) ota.onclick = function () {
        var rows = live.filter(function (x) { return !x.sold; });
        copy('Athulyam Homes — prices to set on Airbnb / Booking.com / MakeMyTrip (before GST)\n' + rows.map(function (x) { return dayLabel(x.date) + ' · ' + x.roomName + ' · ₹' + x.price + ' (normal ₹' + x.base + ')'; }).join('\n'), 'List copied — paste it in Notes or WhatsApp');
      };
    } };
  };

  /* ---------- #/pricequote ---------- */
  var qs = { roomId: '', ci: '', co: '' };
  routes.pricequote = function () {
    var s = S(), us = P.units(s), t = now();
    if (!qs.ci) { qs.ci = t.date; qs.co = window.AH.addDays(t.date, 1); }
    if (!qs.roomId && us.length) qs.roomId = us[0].id;
    var q = P.quote(D(), qs.roomId, qs.ci, qs.co, t), u = us.filter(function (x) { return x.id === qs.roomId; })[0];
    var nn = q.nights.length, direct = nn && !q.problems.some(function (p) { return /Choose|limited/.test(p); }) ? P.directTotal(s, qs.roomId, qs.ci, qs.co) : 0;
    var res = '';
    if (nn) {
      res = '<div class="card"><h3>' + esc(u ? u.name : '') + ' · ' + nn + ' night' + (nn > 1 ? 's' : '') + '</h3><div style="overflow-x:auto"><table class="tbl"><tr><th>Night</th><th>Normal</th><th>Price</th><th>Why</th></tr>' + q.nights.map(function (x) {
        return '<tr><td>' + dayLabel(x.date) + (x.available ? '' : ' <span class="lvtag lv-u">Sold</span>') + '</td><td>' + inr(x.base) + '</td><td><b>' + inr(x.price) + '</b></td><td><small>' + (x.approved ? 'approved ' + inr(x.approved) + (q.longStay ? ', ' : '') : '') + x.reasons.filter(function (r) { return !x.approved || r.k === 'long'; }).map(function (r) { return esc(r.label) + ' ' + (r.pct > 0 ? '+' : '−') + Math.abs(r.pct) + '%'; }).join(', ') + '</small></td></tr>';
      }).join('') + '<tr><td><b>Total</b></td><td>' + inr(q.base) + '</td><td><b>' + inr(q.total) + '</b></td><td><small>before GST</small></td></tr></table></div>' +
        (q.problems.length ? '<div class="warn">' + q.problems.map(esc).join('<br>') + '</div>' : '') +
        (q.ok && direct && direct > q.total ? '<p class="small">A new Direct booking for these dates fills in ' + inr(direct) + ' (approved prices / normal rate). To give this quote, enter a discount of <b>' + inr(Math.round((direct - q.total) * 100) / 100) + '</b> on the booking.</p>' : '') +
        (q.ok && direct && direct < q.total ? '<p class="small">This quote is ' + inr(Math.round((q.total - direct) * 100) / 100) + ' more than the booking form fills in. Accept the suggestions on the pricing screen first, or type the room charge yourself.</p>' : '') +
        (q.ok ? '<div class="actions"><button class="btn primary" id="qCopy">Copy quote for WhatsApp</button><a class="btn" href="#/new">New booking</a></div>' : '') + '</div>';
    }
    var html = '<form id="qf" class="card">' + field('Room / unit', '<select name="room">' + options(us, qs.roomId) + '</select>') +
      '<div class="two">' + field('Check-in', '<input type="date" name="ci" value="' + esc(qs.ci) + '">') + field('Check-out', '<input type="date" name="co" value="' + esc(qs.co) + '">') + '</div>' +
      '<div class="actions"><button class="btn primary">Price it</button></div></form>' + (q.problems.length && !nn ? '<div class="warn">' + q.problems.map(esc).join('<br>') + '</div>' : '') + res;
    return { title: 'Price a stay', back: '#/pricing', tab: 'more', html: html, after: function () {
      $('#qf').onsubmit = function (e) { e.preventDefault(); var f = e.target; qs.roomId = f.elements.room.value; qs.ci = f.elements.ci.value; qs.co = f.elements.co.value; H.render(); };
      var c = $('#qCopy'); if (c) c.onclick = function () {
        copy('Athulyam Homes — ' + (u ? u.name : '') + '\nCheck-in ' + H.fmtDate(qs.ci) + ', check-out ' + H.fmtDate(qs.co) + ' (' + nn + ' night' + (nn > 1 ? 's' : '') + ')\n' +
          (q.total < q.base ? 'Special price ₹' + Math.round(q.total) + ' (normally ₹' + Math.round(q.base) + ')' : 'Price ₹' + Math.round(q.total)) + ' + GST\nCheck-in ' + (s.checkInTime || '1:00 pm') + ' · Check-out ' + (s.checkOutTime || '11:00 am'), 'Quote copied');
      };
    } };
  };

  /* ---------- website price box (needs Code-2.3.0.gs: ?page=rates) ---------- */
  function siteCode(url, phone) {
    var wa = String(phone || '').replace(/\D/g, ''); if (wa.length === 10) wa = '91' + wa;
    return '<!-- Athulyam Homes: today\'s direct prices (from the Guest Manager app). Paste where the prices should show. -->\n' +
      '<div id="ath-rates" style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));font-family:inherit"></div>\n' +
      '<script>(function(){var U=' + JSON.stringify(url + '?page=rates') + ',W=' + JSON.stringify(wa) + ';\n' +
      'function f(n){return "\\u20B9"+Number(n).toLocaleString("en-IN");}\n' +
      'fetch(U).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok)return;var b=document.getElementById("ath-rates");\n' +
      'b.innerHTML=j.d.r.map(function(x){var off=x.rack&&x.p<x.rack?Math.round((1-x.p/x.rack)*100):0;\n' +
      'return "<div style=\\"border:1px solid #d9cba3;border-radius:14px;padding:16px;background:#fbf8f1;color:#2b2b2b\\"><div style=\\"font-weight:600;color:#1f4d3a\\">"+x.n+"</div>"+\n' +
      '"<div style=\\"margin:6px 0\\">"+(off?"<s style=\\"opacity:.55\\">"+f(x.rack)+"</s> ":"")+"<b style=\\"font-size:1.35em\\">"+f(x.p)+"</b>"+(off?" <span style=\\"background:#1f4d3a;color:#fff;border-radius:8px;padding:2px 6px;font-size:.8em\\">"+off+"% off</span>":"")+"</div>"+\n' +
      '"<div style=\\"font-size:.85em;opacity:.75\\">per night tonight \\u00B7 + GST</div>"+(W?"<a href=\\"https://wa.me/"+W+"?text="+encodeURIComponent("Hi, I want to book "+x.n+" at "+f(x.p))+"\\" style=\\"display:inline-block;margin-top:10px;color:#1f4d3a;font-weight:600\\">Book on WhatsApp \\u203A</a>":"")+"</div>";}).join("");}).catch(function(){});})();</script>\n';
  }

  /* ---------- #/pricingsetup ---------- */
  routes.pricingsetup = function () {
    var s = S(), r = s.dynRules;
    function numF(k, label, hint, max) { return field(label, '<input type="number" inputmode="numeric" name="' + k + '" min="0" max="' + (max || 100) + '" step="1" value="' + esc(r[k]) + '">', '', hint); }
    var html = '<form id="pf"><div class="card"><h3>Switch</h3><label class="chk"><input type="checkbox" name="on"' + (r.on !== false ? ' checked' : '') + '> Suggest prices (you still approve each one)</label>' +
      numF('horizon', 'Days ahead to suggest', '1 to 60', 60) + '</div>' +
      '<div class="card"><h3>Price goes up</h3>' + numF('weekendPct', 'Weekend markup %') +
      '<div class="small">Weekend nights</div><div class="two">' + [5, 6, 0].map(function (d) { return '<label class="chk"><input type="checkbox" name="wd" value="' + d + '"' + ((r.weekendDays || []).indexOf(d) >= 0 ? ' checked' : '') + '> ' + DAYS[d] + ' night</label>'; }).join('') + '</div>' +
      numF('holidayPct', 'Holiday / long-weekend markup %', 'For the dates in the holiday list below') +
      numF('demandPct', 'Demand markup %', 'When the other rooms of the 4BHK are all sold, the last room costs more') + '</div>' +
      '<div class="card"><h3>Price comes down</h3>' + numF('lastMinPct', 'Last-minute discount %', '', 90) + numF('lastMinDays', 'Last-minute: nights this many days away or fewer', '0 = only today', 14) +
      numF('sameNightPct', 'Same-night deal %', '', 90) + numF('sameNightHour', 'Same-night deal starts at (hour, 24h)', '18 = 6 pm', 23) +
      numF('longStayPct', 'Long-stay discount % (quotes)', '', 90) + numF('longStayNights', 'Long stay starts at nights', '', 30) + '</div>' +
      '<div class="card"><h3>Highest price (website rate) & max discount</h3><p class="small">The price never goes above the highest price, or below it by more than the discount %. Your normal rate is always allowed. Leave the highest price empty to use the limits below instead.</p>' +
      '<div style="overflow-x:auto"><table class="tbl"><tr><th>Unit</th><th>Normal</th><th>Highest ₹</th><th>Max off %</th><th>Lowest</th></tr>' + P.units(s).map(function (u) {
        var rk = P.rack(s, u.id), dr = P.rackDrop(s, u.id), lo = rk ? Math.min(Math.ceil(rk * (1 - dr / 100)), Number(u.tariff) || Infinity) : 0;
        return '<tr><td>' + esc(u.name) + '</td><td>' + inr(Number(u.tariff) || 0) + '</td><td><input type="number" inputmode="numeric" min="0" step="1" style="width:90px" name="rk-' + esc(u.id) + '" value="' + (rk || '') + '"></td>' +
          '<td><input type="number" inputmode="numeric" min="0" max="90" step="1" style="width:64px" name="rd-' + esc(u.id) + '" value="' + dr + '"></td><td>' + (rk ? inr(lo) : '—') + '</td></tr>';
      }).join('') + '</table></div>' + numF('rackDropPct', 'Default max discount % for new units', '', 90) + '</div>' +
      '<div class="card"><h3>Limits (units without a highest price)</h3>' + numF('maxDropPct', 'Never below base by more than %', '', 90) + numF('maxRisePct', 'Never above base by more than %', '', 200) +
      '<label class="chk"><input type="checkbox" name="round99"' + (r.round99 ? ' checked' : '') + '> Round to prices ending in 99 (₹3,599)</label></div>' +
      '<div class="actions"><button class="btn primary">Save rules</button></div></form>' +
      '<div class="card"><h3>Holidays & long weekends</h3>' + (s.dynHolidays.length ? s.dynHolidays.slice().sort(function (a, b) { return a.from < b.from ? -1 : 1; }).map(function (h) {
        return '<div class="dp-row"><div><b>' + esc(h.name) + '</b><span class="dp-why">' + H.fmtDate(h.from) + (h.to !== h.from ? ' – ' + H.fmtDate(h.to) : '') + ' (nights)</span></div><button class="btn sm danger" data-delh="' + esc(h.id) + '">Remove</button></div>';
      }).join('') : '<p class="small">No holidays yet. Add Christmas, New Year, Holi, Diwali, long weekends…</p>') +
      '<form id="hf">' + field('Name', '<input name="name" placeholder="e.g. New Year">') + '<div class="two">' + field('First night', '<input type="date" name="from">') + field('Last night', '<input type="date" name="to">') + '</div>' +
      '<div class="actions"><button class="btn">Add holiday</button></div></form></div>' +
      '<div class="card"><h3>Website price box</h3>' + (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(s.syncUrl || '').trim()) ?
        '<p class="small">Shows each unit on athulyamhomes.in with the website rate crossed out and tonight\'s price (approved price, else normal rate). Updates by itself within 10 minutes of a sync. Needs the Apps Script updated to version 2.3.0. Only unit names and prices are shared, no guest data.</p><div class="actions"><button class="btn" id="siteCopy">Copy website code</button></div>' :
        '<p class="small">Set up Cloud sync first (More → Settings → Cloud sync). The website reads prices from your Google Sheet.</p>') + '</div>';
    return { title: 'Pricing rules', back: '#/pricing', tab: 'more', html: html, after: function () {
      $('#pf').onsubmit = function (e) {
        e.preventDefault(); var f = e.target, nr = {};
        ['horizon', 'weekendPct', 'holidayPct', 'demandPct', 'lastMinPct', 'lastMinDays', 'sameNightPct', 'sameNightHour', 'longStayPct', 'longStayNights', 'maxDropPct', 'maxRisePct', 'rackDropPct'].forEach(function (k) { nr[k] = f.elements[k].value === '' ? NaN : Number(f.elements[k].value); });
        nr.on = f.elements.on.checked; nr.round99 = f.elements.round99.checked;
        nr.weekendDays = $$('[name="wd"]').filter(function (x) { return x.checked; }).map(function (x) { return Number(x.value); });
        var errs = P.validateRules(nr).filter(function (m) { return !/will be cut/.test(m); });
        if (errs.length) return bad(errs[0]);
        var rk = {}, rd = {}, bad2 = '';
        P.units(s).forEach(function (u) {
          var a = f.elements['rk-' + u.id].value.trim(), b = f.elements['rd-' + u.id].value.trim();
          if (a !== '') { if (!(Number(a) > 0)) bad2 = bad2 || 'Highest price for ' + u.name + ' must be above ₹0.'; else if (Number(a) < Number(u.tariff || 0)) bad2 = bad2 || 'Highest price for ' + u.name + ' is below its normal rate (' + inr(u.tariff) + ').'; else rk[u.id] = Math.round(Number(a)); }
          if (b !== '') { if (!(Number(b) >= 0 && Number(b) <= 90)) bad2 = bad2 || 'Max discount for ' + u.name + ' must be 0 to 90%.'; else rd[u.id] = Number(b); }
        });
        if (bad2) return bad(bad2);
        Object.assign(s.dynRules, nr); s.dynRack = rk; s.dynRackDrop = rd;
        H.save().then(function () { H.toast('Pricing rules saved'); H.go('#/pricing'); });
      };
      $('#hf').onsubmit = function (e) {
        e.preventDefault(); var f = e.target, h = { id: H.uid(), name: f.elements.name.value.trim(), from: f.elements.from.value, to: f.elements.to.value || f.elements.from.value };
        var errs = P.validateHoliday(h); if (errs.length) return bad(errs[0]);
        s.dynHolidays.push(h); H.save().then(function () { H.toast('Holiday added'); H.render(); });
      };
      var sc = $('#siteCopy'); if (sc) sc.onclick = function () { copy(siteCode(String(s.syncUrl).trim(), s.phone), 'Website code copied'); };
      $$('[data-delh]').forEach(function (b) { b.onclick = function () { s.dynHolidays = s.dynHolidays.filter(function (h) { return h.id !== b.dataset.delh; }); H.save().then(function () { H.toast('Holiday removed'); H.render(); }); }; });
    } };
  };

  window.AHPricing = { homeCard: homeCard, siteCode: siteCode };
})();
