/* Athulyam Homes Guest Manager — Dynamic pricing rules (version 2.3.0). Screens are in pricing.js.
   The app SUGGESTS a price for each unsold night; the owner accepts, types his own, or skips. Nothing changes by itself.
   An accepted price is used for new DIRECT bookings only (Airbnb, Booking.com, MakeMyTrip are changed by hand).
   Everything lives in Settings (synced, backed up, no Code.gs change):
     dynRules     {on, weekendDays:[5,6], weekendPct, holidayPct, demandPct, lastMinPct, lastMinDays, sameNightPct, sameNightHour,
                   longStayPct, longStayNights, maxDropPct, maxRisePct, round99, horizon}
     dynHolidays  [{id, name, from, to}]                     nights (inclusive) that get the holiday markup
     dynPrices    {roomId: {date: {t:'ok'|'own'|'skip', p, base, sug, at}}}   owner decisions (old nights pruned)
     dynLog       [{at, roomId, date, base, sug, p, t}]        last 400 decisions (audit trail)
     dynRack      {roomId: ₹}   highest price (the website rate). With a rack rate the price stays between
                  rack − rackDropPct% and the rack rate; without one, between base − maxDropPct% and base + maxRisePct%.
     dynRackDrop  {roomId: %}   per-unit maximum discount from the rack rate (overrides rackDropPct; 4BHK & Family Suite 40%).
   Base rate for a night = the existing rate card (season rate if the night is in a season, else the room tariff). */
(function () {
  'use strict';
  var A = (typeof AH !== 'undefined') ? AH : require('./logic.js');

  var DEFAULT_RULES = { on: true, weekendDays: [5, 6], weekendPct: 15, holidayPct: 25, demandPct: 10, lastMinPct: 10, lastMinDays: 3,
    sameNightPct: 20, sameNightHour: 18, longStayPct: 10, longStayNights: 3, maxDropPct: 20, maxRisePct: 30, rackDropPct: 35, round99: true, horizon: 14 };
  /* Website rates (athulyamhomes.in, 15-12-2026), confirmed by the owner as the highest prices. Filled once by room name. */
  var RACK_DROP_SEED = [[/family\s*suite/i, 40], [/4\s*bhk/i, 40]]; /* owner, 15-12-2026 */
  var WEBSITE_RACK = [[/deluxe\s*(double|room)/i, 2500], [/deluxe\s*king/i, 3000], [/family\s*suite/i, 5000], [/4\s*bhk/i, 12500], [/mini\s*villa|2\s*bhk/i, 5500]];
  var LOG_MAX = 400;

  function n(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function clampInt(v, lo, hi, d) { v = Math.round(n(v, d)); return Math.min(Math.max(v, lo), hi); }

  function ensure(s) {
    var r = s.dynRules && typeof s.dynRules === 'object' ? s.dynRules : {};
    Object.keys(DEFAULT_RULES).forEach(function (k) { if (r[k] === undefined) r[k] = Array.isArray(DEFAULT_RULES[k]) ? DEFAULT_RULES[k].slice() : DEFAULT_RULES[k]; });
    s.dynRules = r;
    if (!Array.isArray(s.dynHolidays)) s.dynHolidays = [];
    if (!s.dynPrices || typeof s.dynPrices !== 'object') s.dynPrices = {};
    if (!Array.isArray(s.dynLog)) s.dynLog = [];
    if (!s.dynRack || typeof s.dynRack !== 'object') s.dynRack = {};
    if (!s.dynRackDrop || typeof s.dynRackDrop !== 'object') s.dynRackDrop = {};
    if (!s.dynRackSeeded) {
      s.dynRackSeeded = true;
      (s.rooms || []).forEach(function (r) {
        if (n(s.dynRack[r.id], 0) > 0) return;
        var m = WEBSITE_RACK.filter(function (x) { return x[0].test(r.name || ''); })[0];
        if (m) s.dynRack[r.id] = m[1];
        var dz = RACK_DROP_SEED.filter(function (x) { return x[0].test(r.name || ''); })[0];
        if (dz && s.dynRackDrop[r.id] === undefined) s.dynRackDrop[r.id] = dz[1];
      });
    }
    return s;
  }
  /* Drop decisions for nights more than 7 days in the past (keeps Settings small). Returns true if anything was removed. */
  function prune(s, today) {
    ensure(s); var cut = A.addDays(today, -7), changed = false;
    Object.keys(s.dynPrices).forEach(function (rid) {
      var m = s.dynPrices[rid] || {};
      Object.keys(m).forEach(function (d) { if (d < cut) { delete m[d]; changed = true; } });
      if (!Object.keys(m).length) { delete s.dynPrices[rid]; changed = true; }
    });
    return changed;
  }

  function validateRules(r) {
    var e = [];
    function pct(k, label, max) { var v = Number(r[k]); if (!isFinite(v) || v < 0 || v > max) e.push(label + ' must be between 0 and ' + max + '%.'); }
    pct('weekendPct', 'Weekend markup', 100); pct('holidayPct', 'Holiday markup', 100); pct('demandPct', 'Demand markup', 100);
    pct('lastMinPct', 'Last-minute discount', 90); pct('sameNightPct', 'Same-night discount', 90); pct('longStayPct', 'Long-stay discount', 90);
    pct('maxDropPct', 'Maximum drop', 90); pct('maxRisePct', 'Maximum rise', 200); pct('rackDropPct', 'Maximum discount from the highest price', 90);
    if (!(Number(r.lastMinDays) >= 0 && Number(r.lastMinDays) <= 14)) e.push('Last-minute days must be 0 to 14.');
    if (!(Number(r.sameNightHour) >= 12 && Number(r.sameNightHour) <= 23)) e.push('Same-night hour must be 12 to 23.');
    if (!(Number(r.longStayNights) >= 2 && Number(r.longStayNights) <= 30)) e.push('Long stay must start at 2 to 30 nights.');
    if (!(Number(r.horizon) >= 1 && Number(r.horizon) <= 60)) e.push('Days ahead must be 1 to 60.');
    if (Number(r.sameNightPct) > Number(r.maxDropPct) || Number(r.lastMinPct) > Number(r.maxDropPct) || Number(r.longStayPct) > Number(r.maxDropPct)) e.push('A discount is bigger than the maximum drop; it will be cut to ' + r.maxDropPct + '%.');
    return e;
  }
  function validateHoliday(h) {
    var e = [];
    if (!String(h.name || '').trim()) e.push('Give the holiday a name.');
    if (!A.isDate(h.from) || !A.isDate(h.to)) e.push('Choose both dates.');
    else if (h.to < h.from) e.push('The holiday ends before it starts.');
    return e;
  }

  /* ---------- rooms ---------- */
  function units(s) { return (s.rooms || []).filter(function (r) { return r.active !== false; }); }
  function room(s, id) { return (s.rooms || []).filter(function (r) { return r.id === id; })[0] || null; }
  /* Whole-house unit(s) a room belongs to (e.g. the 4BHK made of 3 rooms). */
  function parentsOf(s, id) { return (s.rooms || []).filter(function (r) { return (r.includes || []).indexOf(id) >= 0; }); }

  /* Base rate for one night: season rate if the night is inside a season with a rate for this room, else the tariff. */
  function baseRate(s, roomId, date) {
    var r = room(s, roomId); if (!r) return 0;
    var rate = n(r.tariff, 0);
    (s.seasons || []).forEach(function (se) { if (se.from && se.to && date >= se.from && date <= se.to && se.rates && n(se.rates[roomId], 0) > 0) rate = n(se.rates[roomId], 0); });
    return rate;
  }

  /* Is this room sold / blocked for the night of `date`? Uses the app's own clash rules: bookings in the app plus
     Airbnb / Booking.com / MMT calendar blocks (the 4BHK counts as all its rooms and the other way round). */
  function taken(data, roomId, date) {
    var cand = { id: '__price__', status: 'Confirmed', rooms: [{ roomId: roomId }], checkIn: date, checkOut: A.addDays(date, 1) };
    var s = data.settings || {};
    if (A.overlaps(data.bookings || [], cand, s).length) return true;
    return A.extOverlaps(data.ext, cand, s, data.bookings || []).length > 0;
  }

  function isHoliday(s, date) { return (ensure(s).dynHolidays || []).filter(function (h) { return A.isDate(h.from) && A.isDate(h.to) && h.from <= date && date <= h.to; })[0] || null; }
  function weekday(date) { var p = date.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /* Round to a price ending in 99 (₹3,612 → ₹3,599), never crossing the floor or ceiling. */
  function round99(p, lo, hi) {
    var x = Math.round((p + 1) / 100) * 100 - 1;
    while (x < lo) x += 100;
    while (x > hi && x - 100 >= lo) x -= 100;
    return Math.max(x, 0);
  }
  function rack(s, roomId) { return n(((s || {}).dynRack || {})[roomId], 0); }
  function rackDrop(s, roomId) { var v = ((s || {}).dynRackDrop || {})[roomId]; return v !== undefined && v !== '' && isFinite(Number(v)) ? Number(v) : n(s.dynRules.rackDropPct, 35); }
  /* Lowest and highest price allowed for a night. */
  function limits(s, roomId, base) {
    var r = s.dynRules, rk = rack(s, roomId);
    /* The normal rate is always allowed, even when it is already more than rackDropPct% below the rack rate (4BHK ₹7,499). */
    if (rk > 0) return { lo: Math.min(Math.ceil(rk * (1 - rackDrop(s, roomId) / 100)), base || Infinity), hi: Math.max(rk, base), rack: rk };
    return { lo: Math.ceil(base * (1 - n(r.maxDropPct, 20) / 100)), hi: Math.floor(base * (1 + n(r.maxRisePct, 30) / 100)), rack: 0 };
  }
  /* Apply a total % change to a base rate, keep it inside the limits, round. Returns {pct (shown, vs base), price}. */
  function priced(s, roomId, base, pct) {
    var r = s.dynRules, L = limits(s, roomId, base);
    if (!base) return { pct: 0, price: 0 };
    if (!L.rack) pct = Math.min(Math.max(pct, -n(r.maxDropPct, 20)), n(r.maxRisePct, 30));
    var raw = base * (1 + pct / 100), p;
    if (pct === 0 && base >= L.lo && base <= L.hi) p = base;
    else p = r.round99 ? round99(raw, L.lo, L.hi) : Math.round(raw);
    p = Math.min(Math.max(p, L.lo), L.hi);
    return { pct: Math.round((p - base) / base * 100), price: p };
  }

  /* The suggestion for one room-night.
     now = {date:'YYYY-MM-DD', hour: 0-23} (device clock). Returns
     {roomId, date, base, available, reasons:[{k,label,pct}], pctRaw, pct, price, sameNight} */
  function nightPrice(data, roomId, date, now) {
    var s = ensure(data.settings || {}), r = s.dynRules, out = { roomId: roomId, date: date, base: baseRate(s, roomId, date), reasons: [], available: true, sameNight: false };
    if (date < now.date) { out.available = false; out.why = 'Past night'; }
    else if (taken(data, roomId, date)) { out.available = false; out.why = 'Sold / blocked'; }
    var add = function (k, label, pct) { if (pct) out.reasons.push({ k: k, label: label, pct: pct }); };
    if (r.on !== false) {
      var hol = isHoliday(s, date);
      if (hol) add('holiday', hol.name, n(r.holidayPct, 0));
      if ((r.weekendDays || []).indexOf(weekday(date)) >= 0) add('weekend', DAYS[weekday(date)] + ' night', n(r.weekendPct, 0));
      /* Demand: the other rooms of the same whole house are (nearly) all sold → this room is the last one. */
      var u = room(s, roomId);
      if (u && !(u.includes || []).length) {
        parentsOf(s, roomId).forEach(function (par) {
          var sib = (par.includes || []).filter(function (x) { return x !== roomId && room(s, x) && room(s, x).active !== false; });
          if (sib.length && sib.every(function (x) { return taken(data, x, date); }) && !out.reasons.some(function (z) { return z.k === 'demand'; }))
            add('demand', 'Last room left in ' + par.name, n(r.demandPct, 0));
        });
      }
      var ahead = A.nights(now.date, date);
      if (ahead === 0 && now.hour >= n(r.sameNightHour, 18)) { add('same', 'Same-night deal (empty after ' + fmtHour(r.sameNightHour) + ')', -n(r.sameNightPct, 0)); out.sameNight = true; }
      else if (ahead >= 0 && ahead <= n(r.lastMinDays, 3)) add('lastmin', ahead === 0 ? 'Still empty today' : 'Still empty ' + ahead + ' day' + (ahead > 1 ? 's' : '') + ' before', -n(r.lastMinPct, 0));
    }
    out.pctRaw = out.reasons.reduce(function (t, z) { return t + z.pct; }, 0);
    var p = priced(s, roomId, out.base, out.pctRaw); out.pct = p.pct; out.price = p.price; out.limits = limits(s, roomId, out.base);
    return out;
  }
  function fmtHour(h) { h = Math.round(n(h, 18)); return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); }

  function decision(s, roomId, date) { return ((ensure(s).dynPrices[roomId]) || {})[date] || null; }
  /* Price the owner approved for this night (accepted or typed), or 0 if none. */
  function approved(s, roomId, date) { var d = decision(s, roomId, date); return d && (d.t === 'ok' || d.t === 'own') && n(d.p, 0) > 0 ? n(d.p, 0) : 0; }

  /* Suggestions to show: unsold nights in the window where the suggested price differs from the base,
     unless the owner already decided on this exact suggestion. */
  function suggestions(data, now) {
    var s = ensure(data.settings || {}), r = s.dynRules, list = [];
    if (r.on === false) return list;
    var hz = clampInt(r.horizon, 1, 60, 14);
    units(s).forEach(function (u) {
      for (var i = 0; i < hz; i++) {
        var d = A.addDays(now.date, i), x = nightPrice(data, u.id, d, now);
        if (!x.available || !x.base || x.price === x.base) continue;
        var dec = decision(s, u.id, d);
        x.decided = dec; x.live = approved(s, u.id, d) || x.base;
        if (dec && n(dec.sug, -1) === x.price) continue;
        x.roomName = u.name; list.push(x);
      }
    });
    return list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.roomName < b.roomName ? -1 : 1); });
  }
  /* Approved prices for nights still to come (for the OTA update list and the overview). */
  function liveList(data, now) {
    var s = ensure(data.settings || {}), out = [];
    Object.keys(s.dynPrices).forEach(function (rid) {
      var u = room(s, rid); if (!u) return;
      Object.keys(s.dynPrices[rid]).forEach(function (d) {
        var dec = s.dynPrices[rid][d]; if (d < now.date || !(dec.t === 'ok' || dec.t === 'own')) return;
        out.push({ roomId: rid, roomName: u.name, date: d, price: n(dec.p, 0), base: baseRate(s, rid, d), sold: taken(data, rid, d) });
      });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.roomName < b.roomName ? -1 : 1); });
  }

  /* Record the owner's decision. type: 'ok' (accept suggestion), 'own' (typed price), 'skip', 'reset' (back to base). */
  function decide(s, x, type, price, at) {
    ensure(s);
    if (['ok', 'own', 'skip', 'reset'].indexOf(type) < 0) return 'Unknown action.';
    var p = type === 'ok' ? x.price : type === 'own' ? Math.round(n(price, 0)) : 0;
    if (type === 'own') {
      if (!(p > 0)) return 'Type a price above ₹0.';
      var L = limits(s, x.roomId, x.base);
      if (x.base && p < L.lo) return L.rack ? 'Lowest allowed is ₹' + L.lo + ' (' + rackDrop(s, x.roomId) + '% off the highest price ₹' + L.rack + ').' : 'That is more than ' + s.dynRules.maxDropPct + '% below the base rate (lowest ₹' + L.lo + ').';
      if (L.rack && p > L.rack) return 'Highest allowed is ₹' + L.rack + ' (website rate).';
    }
    var m = s.dynPrices[x.roomId] = s.dynPrices[x.roomId] || {};
    if (type === 'reset') delete m[x.date];
    else m[x.date] = { t: type, p: p, base: x.base, sug: x.price, at: at };
    s.dynLog.push({ at: at, roomId: x.roomId, date: x.date, base: x.base, sug: x.price, p: p, t: type });
    if (s.dynLog.length > LOG_MAX) s.dynLog.splice(0, s.dynLog.length - LOG_MAX);
    return '';
  }

  /* Price for a new DIRECT booking of one room over a stay: approved price per night where there is one, else base.
     Used by the booking form's automatic room charge. */
  function directTotal(s, roomId, ci, co) {
    var nn = A.nights(ci, co), t = 0;
    for (var i = 0; i < nn; i++) { var d = A.addDays(ci, i); t += approved(s, roomId, d) || baseRate(s, roomId, d); }
    return Math.round(t * 100) / 100;
  }
  function hasApproved(s, roomId, ci, co) {
    var nn = A.nights(ci, co);
    for (var i = 0; i < nn; i++) if (approved(s, roomId, A.addDays(ci, i))) return true;
    return false;
  }

  /* Quote for a stay: each night's suggestion (or approved price), plus the long-stay discount, all inside the caps.
     Returns {nights:[{date, base, price, reasons, available, approved}], base, total, longStay, ok, problems} */
  function quote(data, roomId, ci, co, now) {
    var s = ensure(data.settings || {}), r = s.dynRules, nn = A.nights(ci, co), out = { nights: [], base: 0, total: 0, longStay: false, problems: [] };
    if (!room(s, roomId)) out.problems.push('Choose a room.');
    if (!A.isDate(ci) || !A.isDate(co) || nn < 1) out.problems.push('Choose check-in and check-out.');
    else if (nn > 60) out.problems.push('Quotes are limited to 60 nights.');
    if (out.problems.length) return out;
    out.longStay = r.on !== false && nn >= n(r.longStayNights, 3) && n(r.longStayPct, 0) > 0;
    for (var i = 0; i < nn; i++) {
      var d = A.addDays(ci, i), x = nightPrice(data, roomId, d, now), ap = approved(s, roomId, d);
      var reasons = x.reasons.slice(), pct = x.pctRaw;
      if (out.longStay) { reasons.push({ k: 'long', label: nn + '-night stay', pct: -n(r.longStayPct, 0) }); pct -= n(r.longStayPct, 0); }
      var p = priced(s, roomId, x.base, pct).price;
      /* An approved price is the owner's decision for that night; the long-stay discount still applies on top, within the limits. */
      if (ap) p = out.longStay ? priced(s, roomId, x.base, ((ap - x.base) / x.base) * 100 - n(r.longStayPct, 0)).price : ap;
      if (!x.available) out.problems.push(fmtD(d) + ': ' + (x.why || 'not available'));
      out.nights.push({ date: d, base: x.base, price: p, reasons: reasons, available: x.available, approved: ap });
      out.base += x.base; out.total += p;
    }
    out.ok = !out.problems.length;
    return out;
  }
  function fmtD(d) { var p = d.split('-'); return Number(p[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1]; }

  var api = { DEFAULT_RULES: DEFAULT_RULES, ensure: ensure, prune: prune, validateRules: validateRules, validateHoliday: validateHoliday, units: units, baseRate: baseRate, taken: taken,
    isHoliday: isHoliday, rack: rack, rackDrop: rackDrop, limits: limits, WEBSITE_RACK: WEBSITE_RACK, weekday: weekday, round99: round99, priced: priced, nightPrice: nightPrice, decision: decision, approved: approved, suggestions: suggestions,
    liveList: liveList, decide: decide, directTotal: directTotal, hasApproved: hasApproved, quote: quote, fmtHour: fmtHour };
  if (typeof window !== 'undefined') window.AHPricingRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
