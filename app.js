/* Athulyam Homes Guest Manager — phone app (offline PWA). Data lives on this device in IndexedDB. */
(function () {
  'use strict';
  var A = AH, inr = A.inr, num = A.num, r2 = A.r2;
  var APP_VERSION = '2.5.1';

  /* ---------- tiny helpers ---------- */
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function thisMonth() { return today().slice(0, 7); }
  function nowISO() { return new Date().toISOString(); }
  function token() { var a = new Uint8Array(6); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; }); return Array.prototype.map.call(a, function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
  function fmtDate(s) {
    if (!A.isDate(s)) return '—';
    var p = s.split('-'), m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1];
    return Number(p[2]) + ' ' + m + ' ' + p[0];
  }
  function fmtShort(s) { if (!A.isDate(s)) return '—'; var p = s.split('-'); return Number(p[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1]; }
  function fmtMonth(ym) { var p = ym.split('-'); return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(p[1]) - 1] + ' ' + p[0]; }
  function toast(msg, bad) {
    var t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, 2600);
  }

  /* Version 2.0: a short buzz on phones that support it, after an important save. */
  function haptic() { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* not supported */ } }

  /* ---------- storage (IndexedDB, one record holds everything) ---------- */
  var DB_NAME = 'athulyam-homes', STORE = 'kv', KEY = 'data', FILES = 'files';
  function idb() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, 2);
      r.onupgradeneeded = function () {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
        if (!r.result.objectStoreNames.contains(FILES)) r.result.createObjectStore(FILES);
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbGet() {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var q = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); };
      });
    });
  }
  function idbPut(val) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(val, KEY);
        tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error); };
      });
    });
  }

  /* ID photos and documents: stored as files on this phone until uploaded to Drive. */
  function fileOp(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(FILES, mode), st = tx.objectStore(FILES), out = fn(st);
        tx.oncomplete = function () { res(out && out.result !== undefined ? out.result : undefined); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function filePut(id, blob) { return fileOp('readwrite', function (st) { st.put(blob, id); }); }
  function fileGet(id) { return fileOp('readonly', function (st) { return st.get(id); }); }
  function fileDel(id) { return fileOp('readwrite', function (st) { st.delete(id); }); }
  /* Version 2.0: ID photos are shrunk to under 50 KB (owner's choice, to save phone and Drive space).
     Start at 1400 px on the long side and lower the JPEG quality step by step; if still too big, shrink the size and try again.
     The text on an Aadhaar or passport stays readable down to about 900 px. PDFs are kept as they are (they cannot be shrunk here). */
  var DOC_MAX_BYTES = 50 * 1024;
  function compressImage(file, opts) {
    opts = opts || {}; var LIMIT = opts.maxBytes || DOC_MAX_BYTES;
    if (!/^image\//.test(file.type) || /svg/.test(file.type)) return Promise.resolve({ blob: file, w: 0, h: 0 });
    return new Promise(function (res) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var W = img.naturalWidth, H = img.naturalHeight, side = Math.min(opts.side || 1400, Math.max(W, H)), qs = [0.72, 0.62, 0.52, 0.44, 0.36];
        function draw(maxSide) {
          var k = Math.min(1, maxSide / Math.max(W, H)), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(W * k)); cv.height = Math.max(1, Math.round(H * k));
          var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
          cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, cv.width, cv.height); return cv;
        }
        function toBlob(cv, q) { return new Promise(function (r) { cv.toBlob(function (bl) { r(bl); }, 'image/jpeg', q); }); }
        var best = null;
        (function attempt(maxSide) {
          var cv = draw(maxSide), i = 0;
          (function nextQ() {
            toBlob(cv, qs[i]).then(function (bl) {
              if (bl && (!best || bl.size < best.blob.size)) best = { blob: bl, w: cv.width, h: cv.height };
              if (bl && bl.size <= LIMIT) return finish();
              if (++i < qs.length) return nextQ();
              if (maxSide > 640) return attempt(Math.round(maxSide * 0.8));
              finish();
            });
          })();
        })(side);
        function finish() {
          if (!best || (best.blob.size >= file.size && file.size <= LIMIT)) return res({ blob: file, w: W, h: H });
          res(best);
        }
      };
      img.onerror = function () { URL.revokeObjectURL(url); res({ blob: file, w: 0, h: 0 }); };
      img.src = url;
    });
  }

  function defaultSettings() {
    return {
      businessName: 'Athulyam Homes', legalName: '', address: A.BUSINESS_DEFAULTS.address, phone: A.BUSINESS_DEFAULTS.phone, email: '', gstin: A.BUSINESS_DEFAULTS.gstin,
      website: A.BUSINESS_DEFAULTS.website, checkInTime: A.BUSINESS_DEFAULTS.checkInTime, checkOutTime: A.BUSINESS_DEFAULTS.checkOutTime, logo: '',
      invoicePrefix: 'INV', invoiceStart: 1, sacOther: '',
      billFooter: 'Thank you for staying with us.',
      gstOn: true, gstRoomLow: 5, gstRoomHigh: 18, gstThreshold: 7500, gstFood: 5, gstOther: 18,
      rooms: [
        { id: 'room-1', name: 'Room 1', tariff: 3000, active: true, clean: true },
        { id: 'room-2', name: 'Room 2', tariff: 3000, active: true, clean: true }
      ],
      seasons: [],
      sources: A.SOURCES.slice(),
      expenseCats: A.EXPENSE_CATS.slice(),
      idMode: 'full',
      idTypes: ['Aadhaar', 'Passport', 'Driving Licence', 'Voter ID', 'PAN', 'Other'],
      reminders: { arrivals: 8, payments: 9, summary: 20, monthly: 9, enabled: true },
      backupDays: 7,
      pinHash: '', pinSalt: '', lockMinutes: 5,
      syncUrl: '', syncToken: '', autoSync: true,
      mealRates: { Breakfast: 0, Lunch: 0, Dinner: 0 }, menu: JSON.parse(JSON.stringify(A.MENU_DEFAULT)),
      services: [{ name: 'Bonfire', rate: 0 }, { name: 'Pick-up / drop', rate: 0 }, { name: 'Sightseeing', rate: 0 }],
      staff: [], staffLeaves: [], staffPayments: [], staffAdvances: [], properties: [],
      tokenAmount: 500, upiId: '', autoReviewEmail: false, customFields: [], couponPrefix: 'ATH', bookingPrefix: 'ATH', keepPhotosDays: 30, uploadDocs: true, repeatStays: 3, premiumOne: 10000, premiumThree: 15000,
      reviewLinks: {
        google: 'https://share.google/sGf4Yhq7SHDDbqd9y',
        'Booking.com': 'https://www.booking.com/hotel/in/athulyam-homes.html',
        'Airbnb': 'https://www.airbnb.com/rooms/1320639458802341803',
        'MakeMyTrip': 'https://app.mmyt.co/Xm2V/95zbx6y4',
        'Goibibo': '', 'Agoda': ''
      }
    };
  }
  var data = null, saving = Promise.resolve();
  /* The 4BHK is the whole house: it must include Deluxe Double, Deluxe King Suite and Family Suite, or double bookings slip through.
     Re-links only when the list is empty (v1.9 found it empty in live data). Newest settings win at sync, so the fix spreads. */
  function relink4BHK(st) {
    var big = (st.rooms || []).filter(function (r) { return /4\s*bhk/i.test(r.name); })[0];
    if (!big || (big.includes || []).length) return false;
    big.includes = (st.rooms || []).filter(function (r) { return r.id !== big.id && /deluxe\s*double|deluxe\s*king|family\s*suite/i.test(r.name); }).map(function (r) { return r.id; });
    if (!big.includes.length) return false;
    st.settingsAt = nowISO();
    return true;
  }
  function load() {
    return idbGet().then(function (d) {
      data = d || { settings: defaultSettings(), bookings: [], payments: [], expenses: [], queries: [], meta: { created: nowISO() } };
      var def = defaultSettings();
      Object.keys(def).forEach(function (k) { if (data.settings[k] === undefined) data.settings[k] = def[k]; });
      data.meta = data.meta || {};
      data.bookings = data.bookings || []; data.payments = data.payments || []; data.expenses = data.expenses || []; data.queries = data.queries || [];
      var rl = defaultSettings().reviewLinks; data.settings.reviewLinks = data.settings.reviewLinks || {};
      Object.keys(rl).forEach(function (k) { if (data.settings.reviewLinks[k] === undefined) data.settings.reviewLinks[k] = rl[k]; });
      var moved = A.migrateEnquiries(data);
      data.bookings.forEach(function (b) { if (!b.fbToken) b.fbToken = token(); if (A.migrateGuests(b)) moved++; });
      moved += A.assignBookingNumbers(data);
      if (!data.meta.v14) { data.meta.v14 = nowISO(); data.settings.idMode = 'full'; moved++; }
      if (!data.meta.v15) {
        data.meta.v15 = nowISO(); var st = data.settings, D = A.BUSINESS_DEFAULTS;
        if (!st.address || st.address === 'Uttarakhand, India') st.address = D.address;
        if (!st.phone) st.phone = D.phone; if (!st.gstin) st.gstin = D.gstin; if (!st.website) st.website = D.website;
        moved++;
      }
      if (!data.meta.v18) {
        data.meta.v18 = nowISO(); var s8 = data.settings;
        if (!s8.menu || !s8.menu.length) s8.menu = JSON.parse(JSON.stringify(A.MENU_DEFAULT));
        var big = (s8.rooms || []).filter(function (r) { return /4\s*bhk/i.test(r.name); })[0];
        if (big && !(big.includes || []).length) {
          big.includes = (s8.rooms || []).filter(function (r) { return /deluxe\s*double|deluxe\s*king|family\s*suite/i.test(r.name); }).map(function (r) { return r.id; });
        }
        moved++;
      }
      if (!data.meta.v19) {
        /* v1.9: the 4BHK's "includes" list was found empty, so it blocked none of its rooms. Re-link it once if empty. */
        data.meta.v19 = nowISO(); var s9 = data.settings;
        relink4BHK(s9);
        moved++;
      }
      if (!data.meta.v17) { data.meta.v17 = nowISO(); data.settings.mealRates = data.settings.mealRates || { Breakfast: 0, Lunch: 0, Dinner: 0 }; moved++; }
      if (!data.meta.v220) {
        data.meta.v220 = nowISO();
        (data.settings.guestPages || []).forEach(function (g) {
          if (!String(g.rules || '').trim()) g.rules = HOUSE_RULES.concat(/villa|jolly/i.test((g.label || '') + ' ' + (g.name || '')) ? ['Maximum 4 guests in the 2BHK Mini Villa.'] : []).join('\n');
          if (!String(g.menuNote || '').trim()) g.menuNote = MENU_NOTE;
        });
        moved++;
      }
      /* 2.4.0: properties. Seeds Ranipokhri (+ Jolly Grant when a villa room exists) once; links rooms and staff. */
      if (window.AHPropRules && AHPropRules.ensure(data.settings, nowISO())) moved++;
      if (!data.meta.v16) { data.meta.v16 = nowISO(); data.settings.autoReviewEmail = false; data.settings.customFields = data.settings.customFields || []; moved++; }
      data.deleted = data.deleted || {};
      trackInit();
      if (moved) return idbPut(JSON.parse(JSON.stringify(data)));
    });
  }
  /* ---------- change tracking for two-way sync ----------
     Every record gets a fresh updatedAt when its content changes; removed records are remembered as deleted,
     so another device that syncs later learns about the deletion instead of bringing the record back. */
  var DEVICE_KEYS = ['pinHash', 'pinSalt', 'syncToken', 'syncUrl', 'autoSync', 'lockMinutes', 'settingsAt', 'session', 'me'];
  var known = {}, knownSettings = '', resetting = false;
  function fp(x) { return JSON.stringify(x, function (k, v) { return k === 'updatedAt' || k === 'local' || k === 'driveUrl' || k === '_srv' ? undefined : v; }); }
  function settingsFp(st) { var o = {}; Object.keys(st || {}).sort().forEach(function (k) { if (DEVICE_KEYS.indexOf(k) < 0) o[k] = st[k]; }); return JSON.stringify(o); }
  function trackInit() {
    known = {};
    A.COLLS.forEach(function (k) { (data[k] || []).forEach(function (r) { if (r && r.id) known[k + ':' + r.id] = fp(r); }); });
    knownSettings = settingsFp(data.settings);
  }
  function trackChanges() {
    var now = nowISO(), seen = {};
    data.deleted = data.deleted || {};
    A.COLLS.forEach(function (k) {
      (data[k] || []).forEach(function (r) {
        if (!r || !r.id) return;
        var key = k + ':' + r.id, f = fp(r); seen[key] = 1;
        if (known[key] !== f) { r.updatedAt = now; if (!r.createdAt) r.createdAt = now; known[key] = f; if (data.meta) (data.meta.dirty = data.meta.dirty || {})[key] = now; } /* 2.2.1: dirty = changed on this phone, not yet at the Sheet */
      });
    });
    Object.keys(known).forEach(function (key) { if (!seen[key]) { if (!resetting) data.deleted[key.split(':').slice(1).join(':')] = now; delete known[key]; } });
    var sf = settingsFp(data.settings);
    if (sf !== knownSettings) { data.settings.settingsAt = now; knownSettings = sf; if (data.meta) data.meta.dirtySettings = now; }
  }
  function save(skipSync) {
    trackChanges();
    data.meta.updatedAt = nowISO();
    saving = saving.then(function () { return idbPut(JSON.parse(JSON.stringify(data))); }).catch(function (e) {
      toast('Could not save on this device: ' + e.message, true);
    });
    if (!skipSync) scheduleSync();
    return saving;
  }
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }

  /* ---------- lookups ---------- */
  var S = function () { return data.settings; };
  function allData() { return data; }
  /* ---------- 2.4.0 properties: switch (per phone) and read-only filtered view ---------- */
  var PR = window.AHPropRules;
  function props() { return PR ? PR.list(S()) : []; }
  function curProp() {
    if (!PR || props().length < 2) return '';
    var v = ''; try { v = localStorage.getItem('ahProp') || ''; } catch (e) { v = window.__ahProp || ''; }
    return props().some(function (p) { return p.id === v; }) ? v : '';
  }
  function setProp(id) { try { localStorage.setItem('ahProp', id || ''); } catch (e) { window.__ahProp = id || ''; } }
  function view() { var p = curProp(); return p ? PR.scope(data, p) : data; }
  /* 2.5.1: which property the Settings → Rooms card shows (this phone only; starts from the top switch). */
  var settingsRoomPid = '';
  function settingsPid() { var ok = props().some(function (p) { return p.id === settingsRoomPid; }); return ok ? settingsRoomPid : (curProp() || PR.mainPid(S())); }
  function setSettingsPid(id) { settingsRoomPid = id || ''; }
  function physicalRoomsV() { var p = curProp(); return physicalRooms().filter(function (r) { return !p || PR.roomPid(S(), r) === p; }); }
  var PROP_ROUTES = ['home', 'bookings', 'guestsearch', 'today', 'future', 'pending', 'calendar', 'housekeeping', 'cashclose', 'expenses', 'analytics', 'daily', 'monthly', 'platform', 'payouts', 'laundry', 'staff', 'salary', 'staffcal'];
  function propBar(name) {
    if (props().length < 2 || PROP_ROUTES.indexOf(name) < 0) return '';
    var cur = curProp();
    return '<div class="chips propbar noprint" id="propbar"><button class="chip' + (!cur ? ' on' : '') + '" data-prop="">All properties</button>' +
      props().map(function (p) { return '<button class="chip' + (cur === p.id ? ' on' : '') + '" data-prop="' + esc(p.id) + '">' + esc(p.short || p.name) + '</button>'; }).join('') + '</div>';
  }
  function bindPropBar() { $$('#propbar [data-prop]').forEach(function (c) { c.onclick = function () { setProp(c.dataset.prop); render(); }; }); }
  /* Home alerts that point at a booking of another property are hidden while one property is picked. */
  function alertInView(a, v) {
    if (v === data) return true;
    var m = String(a.href || '').match(/^#\/(guest|edit|pay|fs|gx|formc|wholeopen)\/([^/]+)/); if (!m) return true;
    var b = data.bookings.filter(function (x) { return x.id === m[2]; })[0];
    return !b || v.bookings.indexOf(b) >= 0;
  }
  /* 2.3.0: automatic room charge. Direct bookings use prices approved on the Dynamic pricing screen (pricing-logic.js);
     other sources and nights with no approved price use the rate card (season rate or tariff), as before. */
  function autoRoomTotal(roomId, ci, co, source) {
    var P = window.AHPricingRules;
    if (P && source === 'Direct Booking' && P.hasApproved(S(), roomId, ci, co)) return P.directTotal(S(), roomId, ci, co);
    return A.rateCardTotal(S(), roomId, ci, co);
  }
  function gstByRate(c) {
    var m = {}; (c.roomParts || []).forEach(function (p) { if (!p.gst && !p.taxable) return; var x = m[p.rate] = m[p.rate] || { rate: p.rate, gst: 0, taxable: 0 }; x.gst = r2(x.gst + p.gst); x.taxable = r2(x.taxable + p.taxable); });
    return Object.keys(m).map(function (k) { return m[k]; }).filter(function (x) { return x.gst; });
  }
  function roomsLabel(b) { return A.roomIds(b).filter(Boolean).map(roomName).join(' + ') || 'No room yet'; }
  function gname(x) { return String((x && (x.guestName || x.name)) || '').trim() || '(name to add)'; }
  /* Version 1.7: nothing is required, so flag bookings that still miss the basics. */
  function missingBits(b) {
    if (b.imported) return [];
    var m = [];
    if (!String(b.guestName || '').trim()) m.push('name');
    if (!String(b.phone || '').trim()) m.push('mobile');
    if (!A.isDate(b.checkIn) || !A.isDate(b.checkOut)) m.push('dates');
    if (!A.roomIds(b).filter(Boolean).length) m.push('room');
    return m;
  }
  function roomName(id) { var r = S().rooms.filter(function (x) { return x.id === id; })[0]; return r ? r.name : '(removed room)'; }
  function booking(id) { return data.bookings.filter(function (b) { return b.id === id; })[0]; }
  function query(id) { return (data.queries || []).filter(function (q) { return q.id === id; })[0]; }
  function calc(b) { return A.calc(b, data.payments); }
  /* 2.2.0: once a tax invoice exists the bill is locked. Changing it needs "Revise invoice" with a reason (kept in invoiceRevisions). */
  function invoiceLocked(b) { return !!(b && b.invoiceNo && !b.invoiceOpen); }
  /* 2.2.3: the owner can open the 4BHK by hand over a booked room (reason kept in b.forceOpen). Such a pair is no longer a hard clash. */
  function forcedPair(a, o) { var has = function (x, y) { return (x.forceOpen || []).some(function (f) { return (f.over || []).indexOf(y.id) >= 0; }); }; return has(a, o) || has(o, a); }
  function wholeHouseOver(b, o) {
    var own = A.roomIds(b).filter(Boolean), rooms = S().rooms || [];
    var unit = own.some(function (id) { return rooms.some(function (r) { return r.id === id && (r.includes || []).length; }); });
    return unit && !A.roomIds(o).some(function (id) { return own.indexOf(id) >= 0; });
  }
  /* 2.2.3: a booking of one or two rooms of the 4BHK asks whether to close the 4BHK (b.holdWhole true = close, false = keep open).
     Old bookings without the field close it, as before. Peak days = nights inside a season ticked "Peak". */
  function unitOf(b) {
    var ids = A.roomIds(b).filter(Boolean), rooms = S().rooms || [];
    if (!ids.length || ids.some(function (id) { return rooms.some(function (r) { return r.id === id && (r.includes || []).length; }); })) return null;
    return rooms.filter(function (r) { var inc = r.includes || []; return inc.length && ids.some(function (id) { return inc.indexOf(id) >= 0; }) && !inc.every(function (id) { return ids.indexOf(id) >= 0; }); })[0] || null;
  }
  function isPeakSeason(se) { return se.peak === undefined ? /peak/i.test(se.name || '') : !!se.peak; }
  function peakNights(ci, co) {
    var out = [], d = ci, g = 0; if (!A.isDate(ci) || !A.isDate(co)) return out;
    while (d < co && g++ < 400) { if ((S().seasons || []).some(function (se) { return isPeakSeason(se) && A.isDate(se.from) && A.isDate(se.to) && se.from <= d && d <= se.to; })) out.push(d); d = A.addDays(d, 1); }
    return out;
  }
  function keepOpenOver(a, o) { return o.holdWhole === false && !!unitOf(o) && wholeHouseOver(a, o); }
  function ovHtml(b, ov, tick, why) {
    var hard = ov.filter(function (o) { return !forcedPair(b, o) && !keepOpenOver(b, o); });
    var canForce = hard.length > 0 && hard.every(function (o) { return wholeHouseOver(b, o); });
    var allForced = !hard.length;
    var rows = ov.map(function (o) {
      var c = calc(o), paid = c.received > 0, live = o.status === 'Confirmed' || o.status === 'Enquiry', movable = live && !invoiceLocked(o);
      var acts = (movable ? '<button type="button" class="btn sm" data-ovmove="' + o.id + '">Change its dates</button>' : '') +
        (live && !paid ? '<button type="button" class="btn sm" data-ovcancel="' + o.id + '">Cancel it (unpaid)</button>' : '') +
        (live && wholeHouseOver(b, o) && unitOf(o) && o.holdWhole !== false && !forcedPair(b, o) ? '<button type="button" class="btn sm" data-ovkeep="' + o.id + '">Keep 4BHK open</button>' : '');
      return '<div class="ovrow" style="margin:8px 0"><b>' + esc(o.no || '') + ' ' + esc(gname(o)) + '</b> · ' + esc(roomsLabel(o)) + ' · ' + fmtShort(o.checkIn) + '–' + fmtShort(o.checkOut) +
        ' · ' + esc(o.status) + ' · ' + (paid ? 'paid ' + inr(c.received) : 'nothing paid') + (forcedPair(b, o) ? ' · <i>4BHK opened by hand</i>' : keepOpenOver(b, o) ? ' · <i>kept the 4BHK open</i>' : '') +
        (live && paid ? '<br><small>Has a payment: to cancel it, open that booking and record the refund.</small>' : '') + (acts ? '<div class="actions">' + acts + '</div>' : '') +
        (movable ? '<div class="hide" id="ovm-' + o.id + '"><div class="two">' + field('New check-in', '<input type="date" id="ovci-' + o.id + '" value="' + esc(o.checkIn) + '">') +
          field('New check-out', '<input type="date" id="ovco-' + o.id + '" value="' + esc(o.checkOut) + '">') + '</div><div class="actions"><button type="button" class="btn sm primary" data-ovmovego="' + o.id + '">Move this booking</button></div></div>' : '') +
        '</div>';
    }).join('');
    var force = canForce && !allForced ? '<label class="chk"><input type="checkbox" id="override"' + (tick ? ' checked' : '') + '> <b>Open the 4BHK anyway</b></label>' +
      field('Reason (required)', '<input id="forceWhy" value="' + esc(why) + '" placeholder="e.g. room guest shifted to Jolly Grant">', '', 'The room booking stays active, so those nights will have both stays. Sort out the room guest yourself.') : '';
    return '<div class="warn">' + (allForced ? '<b>Also booked on these nights</b> (the 4BHK was left open). Cancel or move it, or you will have two stays:' : '<b>Room not available.</b> ' + esc(roomsLabel(b)) + ' clashes with:') + rows + force +
      (canForce || allForced ? '' : '<small>Change the dates or room, or cancel / move the other booking.</small>') + '</div>';
  }
  /* 2.2.3: platform blocks the owner has cleared by hand (Settings extCleared [{k,p,u,s,e,at,reason}]) are left out of every check and the calendar. */
  function blkKey(y) { return [y.p, y.u, y.s, y.e].join('|'); }
  function clearedOf(y) { var k = blkKey(y); return (S().extCleared || []).filter(function (c) { return c.k === k; })[0]; }
  function liveExt() {
    var e = data.ext || {}, cl = S().extCleared || [];
    if (!cl.length) return e;
    var ks = cl.map(function (c) { return c.k; }), o = {};
    Object.keys(e).forEach(function (k) { o[k] = e[k]; });
    o.blocks = (e.blocks || []).filter(function (y) { return ks.indexOf(blkKey(y)) < 0; });
    return o;
  }
  function pruneCleared() { var cut = A.addDays(today(), -2), cl = S().extCleared || []; var keep = cl.filter(function (c) { return c.e > cut; }); if (keep.length !== cl.length) S().extCleared = keep; }
  function wholeHtml(b) {
    var u = unitOf(b); if (!u || !A.isActive(b) || b.status === 'Checked Out') return '';
    var open = b.holdWhole === false;
    return '<div class="card"><h3>' + esc(u.name) + ' on these nights</h3><p class="small">' + (open ? '<b>Kept open.</b> The ' + esc(u.name) + ' can still be sold for ' + fmtShort(b.checkIn) + '–' + fmtShort(b.checkOut) + ' (app and platform calendar links).' : '<b>Closed</b> for ' + fmtShort(b.checkIn) + '–' + fmtShort(b.checkOut) + ' because of this booking.') + '</p>' +
      '<div class="actions"><button class="btn sm" id="wholeSw">' + (open ? 'Close the ' + esc(u.name) + ' now' : 'Keep the ' + esc(u.name) + ' open') + '</button></div></div>';
  }
  function setWhole(b, close) {
    var u = unitOf(b); if (!u) return false;
    if (close) {
      var sold = data.bookings.filter(function (x) { return x.id !== b.id && A.isActive(x) && A.isDate(x.checkIn) && x.checkIn < b.checkOut && b.checkIn < x.checkOut && A.roomIds(x).indexOf(u.id) >= 0; });
      if (sold.length) { toast('The ' + u.name + ' is already booked on these nights (' + sold.map(gname).join(', ') + '). Cancel or move one of the stays first.', true); return false; }
    }
    var now = nowISO(); b.holdWhole = !!close; b.changeLog = (b.changeLog || []).concat([{ at: now, what: 'whole', to: close ? 'closed' : 'open' }]); b.updatedAt = now; return true;
  }
  function changeLogHtml(b) {
    var f = (b.forceOpen || []).map(function (x) { return fmtDate(String(x.at).slice(0, 10)) + ': 4BHK opened by hand over ' + esc((x.nos || []).join(', ')) + ' — ' + esc(x.reason); });
    var l = (b.changeLog || []).map(function (x) { return fmtDate(String(x.at).slice(0, 10)) + ': ' + (x.what === 'dates' ? 'dates changed ' + esc(x.from) + ' → ' + esc(x.to) : x.what === 'whole' ? '4BHK ' + (x.to === 'open' ? 'kept open' : 'closed') : 'cancelled (unpaid)') + (x.reason ? ' — ' + esc(x.reason) : ''); });
    var all = f.concat(l);
    return all.length ? '<p class="small"><b>Change history</b><br>' + all.join('<br>') + '</p>' : '';
  }
  function moneyKey(b) { var c = calc(b); return [c.total, c.taxable, c.gst, c.room, c.food, c.additional, c.discount, b.checkIn, b.checkOut, A.roomIds(b).join(','), b.status].join('|'); }
  /* what a ready PDF was made from: if any of it changes, the PDF is thrown away and made again */
  function docStamp(b) {
    var lb = booking(b.id) || b;
    return moneyKey(lb) + '|' + lb.guestName + '|' + lb.phone + '|' + A.paymentsFor(lb, data.payments).map(function (p) { return p.id + ':' + p.amount; }).join(',');
  }
  function statusClass(s) { return 'st-' + String(s).toLowerCase().replace(/\s/g, '-'); }
  function flagLabel(f) {
    return { overdue: 'Overdue', 'no-advance': 'No advance yet', pending: 'Balance pending', overpaid: 'Overpaid', 'due-today': 'Due today', 'refund-due': 'Refund due', 'fee-due': 'Fee due' }[f] || '';
  }

  /* ---------- Version 2.0: guest ID numbers are shown masked ----------
     The full number is still stored (Form C, the guest register and the Sheet need it), but the app only shows the
     last 4 characters. "Show" reveals it for 60 seconds, after the PIN when a PIN is set. */
  function maskVal(v) { var x = String(v || '').replace(/\s/g, ''); return !x ? '' : x.length > 4 ? '•••• ' + x.slice(-4) : x; }
  var revealUntil = 0;
  function askReveal() {
    return new Promise(function (res) {
      if (Date.now() < revealUntil) return res(true);
      if (!S().pinHash) { revealUntil = Date.now() + 60000; return res(true); }
      var sh = document.createElement('div'); sh.className = 'sheet-bg';
      sh.innerHTML = '<form class="sheet" novalidate><h3>' + icon('lock') + ' Enter PIN to see full ID numbers</h3><input type="password" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="PIN">' +
        '<div class="actions"><button class="btn primary">Show</button><button type="button" class="btn" data-x>Cancel</button></div></form>';
      document.body.appendChild(sh);
      var inp = $('input', sh); setTimeout(function () { inp.focus(); }, 30);
      function close(ok) { sh.remove(); res(ok); }
      $('[data-x]', sh).onclick = function () { close(false); };
      sh.onclick = function (e) { if (e.target === sh) close(false); };
      $('form', sh).onsubmit = function (e) {
        e.preventDefault();
        hash(S().pinSalt + inp.value).then(function (h) { if (h === S().pinHash) { revealUntil = Date.now() + 60000; close(true); } else { toast('Wrong PIN', true); inp.value = ''; } });
      };
    });
  }
  /* An input for an ID / passport number. An existing number is not put in the page: the box shows its last 4 as a
     hint and stays empty; left empty, the saved number is kept (see keepSecret). */
  function secretInput(name, val, extra) {
    var has = !!String(val || '').trim();
    return '<div class="secret"><input name="' + name + '" value="" data-secret="' + (has ? '1' : '') + '" placeholder="' + (has ? 'Type to replace' : '') + '" autocomplete="off"' + (extra || '') + '>' +
      (has ? '<button type="button" class="btn sm" data-reveal="' + name + '">' + icon('eye') + 'Show</button>' : '') +
      '<div class="sv"' + (has ? '' : ' hidden') + '>Saved: <b>' + esc(maskVal(val)) + '</b></div></div>';
  }
  function keepSecret(f, name, oldVal) {
    var el = f.elements[name]; if (!el) return oldVal;
    var v = String(el.value || '').trim();
    return v ? v : (el.dataset.secret ? oldVal : '');
  }
  function bindReveal(root, getVal) {
    $$('[data-reveal]', root).forEach(function (btn) {
      btn.onclick = function () {
        askReveal().then(function (ok) {
          if (!ok) return;
          var el = btn.parentNode.querySelector('input'), v = getVal(btn.dataset.reveal);
          var sv = btn.parentNode.querySelector('.sv');
          if (sv) { sv.hidden = false; sv.classList.add('on'); sv.innerHTML = 'Saved: <b>' + esc(v) + '</b>'; }
          btn.disabled = true; btn.innerHTML = icon('eye') + 'Shown';
          setTimeout(function () { if (document.body.contains(el)) { if (sv) { sv.classList.remove('on'); sv.innerHTML = 'Saved: <b>' + esc(maskVal(v)) + '</b>'; } btn.disabled = false; btn.innerHTML = icon('eye') + 'Show'; } }, Math.max(0, revealUntil - Date.now()));
        });
      };
    });
  }

  /* ---------- Version 2.0.2: repeat and premium guests (two separate tags) ----------
     Guests are matched by mobile number (last 10 digits). A "stay" = a booking that is not cancelled and has started.
     Repeat  = at least N stays (owner: more than 2, so 3).
     Premium = paid at least ₹X in one stay (owner: 10,000) OR at least ₹Y over the latest 3 stays (owner: 15,000).
     "Paid" = payments received minus refunds. The booking being looked at counts too. All three numbers are in Settings. */
  function last10(p) { var d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; }
  function isStay(b) { return !A.isCancelled(b) && b.status !== 'Enquiry' && (b.status === 'Checked Out' || b.status === 'Checked In' || (A.isDate(b.checkIn) && b.checkIn <= today())); }
  function guestTags(phone) {
    var key = last10(phone); if (!key) return { repeat: false, premium: false, stays: 0 };
    var st = S(), stays = data.bookings.filter(function (b) { return isStay(b) && last10(b.phone) === key; })
      .sort(function (a, b) { return String(a.checkIn) < String(b.checkIn) ? 1 : -1; });
    var paid = stays.map(function (b) { return Math.max(0, calc(b).received); });
    var best = paid.length ? Math.max.apply(null, paid) : 0, last3 = r2(A.sum(paid.slice(0, 3), function (v) { return v; }));
    return { stays: stays.length, best: best, last3: last3,
      repeat: stays.length >= num(st.repeatStays || 3),
      premium: best >= num(st.premiumOne || 10000) || last3 >= num(st.premiumThree || 15000) };
  }
  function guestHistory(phone, excludeId) {
    var key = last10(phone); if (!key) return null;
    var list = data.bookings.filter(function (b) { return b.id !== excludeId && b.status !== 'Enquiry' && last10(b.phone) === key; });
    if (!list.length) return null;
    var kept = list.filter(function (b) { return !A.isCancelled(b); });
    var total = 0, paid = 0, pending = 0;
    kept.forEach(function (b) { var c = calc(b); total = r2(total + c.total); paid = r2(paid + c.received); if (c.outstanding > 0) pending = r2(pending + c.outstanding); });
    var ids = list.map(function (b) { return b.id; });
    var pays = (data.payments || []).filter(function (p) { return ids.indexOf(p.bookingId) >= 0 && p.type !== 'refund'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var last = kept.slice().sort(function (a, b) { return String(a.checkIn) < String(b.checkIn) ? 1 : -1; })[0] || list[0];
    var tg = guestTags(phone);
    return { list: list, stays: kept.filter(isStay).length, cancelled: list.length - kept.length, total: total, paid: paid, pending: pending, lastPay: pays[0] || null, last: last,
      repeat: tg.repeat, premium: tg.premium, tags: tg };
  }
  function tagsHtml(t) {
    return (t.premium ? ' <span class="tag-prem">' + icon('star') + 'Premium</span>' : '') + (t.repeat ? ' <span class="tag-rep">' + icon('user') + 'Repeat</span>' : '');
  }
  function repeatTag(b) { return tagsHtml(guestTags(b.phone)); }
  function historyCard(h, withFill) {
    if (!h) return '';
    var title = h.premium && h.repeat ? 'Premium repeat guest' : h.premium ? 'Premium guest' : h.repeat ? 'Repeat guest' : 'Has stayed before';
    return '<div class="card repeat' + (h.premium ? ' premium' : '') + '"><div class="rp-h">' + icon(h.premium ? 'star' : 'user') + '<b>' + title + '</b>' +
      '<span class="pill">' + h.stays + ' earlier stay' + (h.stays === 1 ? '' : 's') + '</span></div>' +
      '<div class="rp-grid"><div><small>Total billed</small><b>' + inr(h.total) + '</b></div><div><small>Paid</small><b>' + inr(h.paid) + '</b></div><div><small>Pending</small><b class="' + (h.pending > 0 ? 'due' : '') + '">' + inr(h.pending) + '</b></div></div>' +
      '<p class="small">Latest booking: <a href="#/guest/' + h.last.id + '">' + esc(gname(h.last)) + ' · ' + fmtShort(h.last.checkIn) + ' → ' + fmtShort(h.last.checkOut) + '</a>' +
      (h.lastPay ? ' · Last payment ' + inr(h.lastPay.amount) + ' (' + esc(h.lastPay.method) + ', ' + fmtShort(h.lastPay.date) + ')' : ' · No payments recorded') + (h.cancelled ? ' · ' + h.cancelled + ' cancelled' : '') + '</p>' +
      (withFill ? '<button type="button" class="btn sm" id="rpfill">' + icon('user') + 'Fill guest details</button>' : '') + '</div>';
  }


  /* ---------- Version 2.1.7: repeat guests — reuse ID from the earlier stay ----------
     Same mobile (last 10 digits) AND same first name (or no name typed yet) = same person.
     Copies the main guest's ID type/number, DOB, address, passport details and ID photos (ID front, ID back, Passport;
     not visa or guest photo — those change per trip). A photo still on this phone is copied as a new file and uploads
     to the new booking's Drive folder. A photo that is only in Drive is linked (refUrl), never given a driveId,
     so deleting it here can never delete the original from Drive. Only runs when the main guest has no ID photo yet. */
  var REUSE_KINDS = ['ID front', 'ID back', 'Passport'];
  function nameKey(n) { return String(n || '').toLowerCase().replace(/[^a-zऀ-ॿ\s]/g, ' ').trim().split(/\s+/)[0] || ''; }
  function sameGuestName(a, b) { var x = nameKey(a), y = nameKey(b); return !x || !y || x === y; }
  function mainGuest(b) { var gs = A.guestsOf(b); return gs.filter(function (g) { return g.primary; })[0] || gs[0] || null; }
  function reusableDocs(g) { return liveDocs(g || {}).filter(function (d) { return REUSE_KINDS.indexOf(d.kind) >= 0 && (d.local !== false || d.driveUrl || d.refUrl); }); }
  function earlierIdSource(b, name) {
    var key = last10(b.phone); if (!key) return null;
    var nm = name === undefined ? b.guestName : name;
    var list = data.bookings.filter(function (x) { return x.id !== b.id && last10(x.phone) === key && x.status !== 'Enquiry'; })
      .sort(function (x, y) { return String(x.checkIn) < String(y.checkIn) ? 1 : -1; });
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var x = list[i], g = mainGuest(x) || {};
      if (!sameGuestName(nm, g.name || x.guestName)) continue;
      var docs = reusableDocs(g), idNo = g.idNumber || x.idValue || g.passportNo;
      if (docs.length) return { b: x, g: g, docs: docs };
      if (idNo && !best) best = { b: x, g: g, docs: [] };
    }
    return best;
  }
  function reuseEarlierId(b, src) {
    src = src || earlierIdSource(b); if (!src) return Promise.resolve(0);
    if (!b.guests || !b.guests.length) A.migrateGuests(b);
    var g = mainGuest(b); if (!g || liveDocs(g).length) return Promise.resolve(0);
    var sg = src.g, sb = src.b, n = 0;
    if (!String(b.idValue || '').trim() && (sg.idNumber || sb.idValue)) { b.idType = sg.idType || sb.idType || b.idType; b.idValue = sg.idNumber || sb.idValue; }
    g.idType = b.idType; g.idNumber = b.idValue;
    ['dob', 'gender', 'address', 'surname', 'givenName', 'passportNo', 'passportPlace', 'passportIssue', 'passportExpiry'].forEach(function (k) { if (sg[k] && !g[k]) g[k] = sg[k]; });
    if (!b.gender && g.gender) b.gender = g.gender; if (!b.address && g.address) b.address = g.address;
    g.docs = g.docs || [];
    return src.docs.reduce(function (p, d) {
      return p.then(function () {
        var id = 'doc-' + uid(), ext = (String(d.name || '').match(/\.(\w+)$/) || [])[1] || (/pdf/.test(d.mime) ? 'pdf' : 'jpg');
        var rec = { id: id, kind: d.kind, mime: d.mime, size: d.size, w: d.w, h: d.h, createdAt: nowISO(),
          name: A.cleanName((b.no || '') + ' ' + (g.name || 'Guest') + ' ' + d.kind + ' ' + id.slice(-4)) + '.' + ext,
          reusedFrom: { bookingId: sb.id, no: sb.no || '', docId: d.id } };
        return (d.local !== false ? fileGet(d.id).catch(function () { return null; }) : Promise.resolve(null)).then(function (bl) {
          if (bl) return filePut(id, bl).then(function () { rec.local = true; g.docs.push(rec); n++; });
          var url = d.driveUrl || d.refUrl; if (!url) return;
          rec.local = false; rec.refUrl = url; rec.refDriveId = d.driveId || d.refDriveId || ''; g.docs.push(rec); n++;
        });
      });
    }, Promise.resolve()).then(function () { g.idFrom = sb.no || sb.id; b.updatedAt = nowISO(); return n; });
  }

  /* ---------- Version 2.0: icons (drawn in index.html, so they work offline) ---------- */
  function icon(n, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }

  /* ---------- routing ---------- */
  var routes = {};
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  window.addEventListener('hashchange', function () { render(true); });

  function render(scroll) {
    if (locked()) return renderLock();
    var parts = (location.hash || '#/home').slice(2).split('/');
    var name = parts[0] || 'home', arg = parts.slice(1).join('/');
    /* 2.5.0: a staff / partner phone opens only the screens of its role (the Google Sheet enforces the data) */
    if (!canRoute(name, arg)) { name = 'home'; arg = ''; try { history.replaceState(null, '', '#/home'); } catch (e) { /* ignore */ } }
    document.body.classList.toggle('role-staff', role() === 'staff'); document.body.classList.toggle('role-partner', role() === 'partner');
    var v = (routes[name] || routes.home)(decodeURIComponent(arg || ''));
    $('#title').textContent = v.title || S().businessName;
    var bk = $('#back'), lg = $('#logo');
    if (bk) bk.style.display = v.back ? 'flex' : 'none'; if (lg) lg.style.display = v.back ? 'none' : '';
    if (bk) bk.onclick = function () { if (history.length > 1) history.back(); else go(v.back); };
    var m = $('#main'); m.innerHTML = propBar(name) + v.html; bindPropBar();
    if (scroll) { m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); }
    var side = $$('#tabs a.side-only').filter(function (a) { return a.getAttribute('href') === '#/' + name; })[0];
    $$('#tabs a').forEach(function (a) { a.classList.toggle('on', side ? a === side : (v.tab || name) === a.dataset.tab); });
    brandHeader();
    if (v.after) v.after();
    fitFields(m);
    if (scroll) window.scrollTo(0, 0);
  }

  /* Version 2.0 header: logo (or monogram), business name in the sidebar, and a sync dot. */
  function brandHeader() {
    var st = S(), lg = $('#logo'), sb = $('#sbname');
    if (lg) lg.innerHTML = '<img src="' + esc(st.logo || 'icons/icon-192.png') + '" alt="">';
    if (sb) sb.innerHTML = esc(st.businessName || 'Athulyam Homes') + '<small>Guest Manager</small>';
    var bi = $('#tabs .brand i'); if (bi) bi.innerHTML = '<img src="' + esc(st.logo || 'icons/icon-192.png') + '" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;background:#fff">';
    syncDot();
  }
  function syncDot() {
    if (!data) return;
    var st = S(), m = data.meta, cls = 'off', tip = 'Cloud sync not set up';
    if (st.syncUrl) {
      if (syncing) { cls = 'busy'; tip = 'Syncing…'; }
      else if (!navigator.onLine) { cls = 'off'; tip = 'Offline — saved on this device'; }
      else if (m.lastSyncError) { cls = 'err'; tip = 'Last sync failed — tap to retry'; }
      else if (m.lastSync) { cls = 'ok'; tip = 'Synced ' + new Date(m.lastSync).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
    }
    $$('.syncdot').forEach(function (d) { d.className = 'syncdot ' + cls; d.title = tip; d.setAttribute('aria-label', tip); d.onclick = function () { if (st.syncUrl) syncNow(true); else go('#/settings'); }; });
    var lab = $('#synclabel'); if (lab) lab.textContent = tip;
  }

  /* ---------- reusable bits ---------- */
  function tile(label, value, sub, cls) {
    return '<div class="tile ' + (cls || '') + '"><div class="tl">' + esc(label) + '</div><div class="tv">' + value + '</div>' + (sub ? '<div class="ts">' + sub + '</div>' : '') + '</div>';
  }
  function row(label, value, cls) { return '<div class="row ' + (cls || '') + '"><span>' + esc(label) + '</span><b>' + value + '</b></div>'; }
  function empty(msg, cta) { return '<div class="empty"><div class="leaf">❦</div><p>' + esc(msg) + '</p>' + (cta || '') + '</div>'; }
  function bookingCard(b, opts) {
    var c = calc(b), flag = A.paymentFlags(b, c, today());
    return '<a class="card bk" href="#/guest/' + b.id + '">' +
      '<div class="bk-top"><b>' + esc(gname(b)) + repeatTag(b) + '</b><span class="st ' + statusClass(b.status) + '">' + esc(b.status) + '</span></div>' +
      '<div class="bk-mid">' + esc(roomsLabel(b)) + ' · ' + fmtShort(b.checkIn) + ' → ' + fmtShort(b.checkOut) + (A.stayLabel(b) ? ' · ' + A.stayLabel(b) : '') + ' · ' + esc(b.source) + '</div>' +
      (opts && opts.phone && b.phone ? '<div class="bk-mid">' + icon('phone') + ' ' + esc(b.phone) + '</div>' : '') +
      '<div class="bk-bot"><span>Bill ' + inr(c.total) + '</span><span>Paid ' + inr(c.received) + '</span><span class="' + (c.outstanding > 0 ? 'due' : '') + '">Due ' + inr(Math.max(c.outstanding, 0)) + '</span></div>' +
      (flag ? '<div class="flag fl-' + flag + '">' + flagLabel(flag) + '</div>' : '') +
      (missingBits(b).length ? '<div class="flag fl-pending">Incomplete: ' + esc(missingBits(b).join(', ')) + '</div>' : '') +
      (A.flaggedLines(b).length ? '<div class="flag fl-overdue">Food bill to check</div>' : '') +
      (A.isActive(b) && A.foreignGuests(b).some(function (g) { return !g.formCArrival; }) ? '<div class="flag fl-overdue">Form C not filed</div>' : '') +
      '</a>';
  }
  function options(list, sel, labelFn) {
    return list.map(function (x) {
      var v = typeof x === 'object' ? x.id : x, l = labelFn ? labelFn(x) : (typeof x === 'object' ? x.name : x);
      return '<option value="' + esc(v) + '"' + (String(v) === String(sel) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  }
  function field(label, inner, err, hint) {
    return '<label class="fld"><span>' + esc(label) + '</span>' + inner + (hint ? '<small>' + esc(hint) + '</small>' : '') + (err ? '<em class="err">' + esc(err) + '</em>' : '') + '</label>';
  }

  /* ---------- downloads, sharing ---------- */
  function deliverFile(name, text, mime) {
    var blob = new Blob([text], { type: mime });
    try {
      var file = new File([blob], name, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        return navigator.share({ files: [file], title: name }).then(function () { return true; }).catch(function (e) {
          if (e && e.name === 'AbortError') return false; return fallback();
        });
      }
    } catch (e) { /* fall through */ }
    return Promise.resolve(fallback());
    function fallback() {
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      return true;
    }
  }
  function csv(rows) {
    return '\uFEFF' + rows.map(function (r) {
      return r.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\r\n');
  }
  function smsNo(phone) { var d = String(phone || '').replace(/\D/g, ''); return d.length === 10 ? '+91' + d : (d ? '+' + d : ''); }
  function waLink(phone, text) {
    var d = String(phone || '').replace(/\D/g, '');
    if (/^00/.test(d)) d = d.slice(2);                    /* 0091 98… */
    if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1); /* 098… typed with the trunk 0 */
    if (d.length === 10) d = '91' + d;
    return 'https://wa.me/' + d + '?text=' + encodeURIComponent(text);
  }
  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
  function ics(events) {
    var stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    var out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Athulyam Homes//Guest Manager//EN', 'CALSCALE:GREGORIAN'];
    events.forEach(function (e) {
      out.push('BEGIN:VEVENT', 'UID:' + e.uid + '@athulyam', 'DTSTAMP:' + stamp);
      out.push('DTSTART;TZID=Asia/Kolkata:' + e.start, 'DTEND;TZID=Asia/Kolkata:' + e.end);
      if (e.rrule) out.push('RRULE:' + e.rrule);
      out.push('SUMMARY:' + icsEscape(e.title), 'DESCRIPTION:' + icsEscape(e.desc || ''));
      out.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(e.title), 'TRIGGER:' + (e.alarm || '-PT0M'), 'END:VALARM', 'END:VEVENT');
    });
    out.push('END:VCALENDAR');
    return out.join('\r\n');
  }
  function icsTime(date, hour, min) { return date.replace(/-/g, '') + 'T' + pad(hour) + pad(min || 0) + '00'; }

  /* ---------- alerts for the dashboard ---------- */
  function alerts(vw) {
    var data = vw || allData(); /* 2.4.0: Home passes the property view; backup/sync alerts read the full data */
    var t = today(), out = [];
    var cc = A.couponCandidates(data, t).filter(function (q) { return !q.couponCode; });
    if (cc.length) out.push({ cls: 'red', text: cc.length + ' direct quer' + (cc.length > 1 ? 'ies' : 'y') + ' arriving soon, not booked, rooms free — offer a coupon?', href: '#/query/' + cc[0].id });
    var oq = (data.queries || []).filter(function (q) { return q.status === 'Open'; });
    if (oq.length) out.push({ cls: 'amber', text: oq.length + ' quer' + (oq.length > 1 ? 'ies' : 'y') + ' waiting for your reply', href: '#/queries' });
    var fc = A.formCPending(data, t);
    if (fc.length) out.push({ cls: 'red', text: fc.length + ' booking' + (fc.length > 1 ? 's need' : ' needs') + ' Form C for foreign guests (due within 24 hours of check-in)', href: '#/formc/' + fc[0].id });
    var fd = A.formCDeparturePending(data, t);
    if (fd.length) out.push({ cls: 'red', text: fd.length + ' Form C departure entr' + (fd.length > 1 ? 'ies' : 'y') + ' to file (within 24 hours of leaving)', href: '#/formc/' + fd[0].id });
    var nid = data.bookings.filter(function (b) { return (b.status === 'Checked In' || (b.status === 'Confirmed' && b.checkIn === t)) && (A.guestCountGap(b) || A.docsMissing(b)); });
    if (nid.length) out.push({ cls: 'amber', text: nid.length + ' booking' + (nid.length > 1 ? 's' : '') + ' arriving or in-house with guests or ID photos missing', href: '#/guest/' + nid[0].id });
    /* 2.2.0: guest messages due today */
    var wl = data.bookings.filter(function (b) { return b.status === 'Checked In' && !b.welcomeSentAt && b.phone; });
    if (wl.length) out.push({ cls: 'amber', text: wl.length + ' in-house guest' + (wl.length > 1 ? 's have' : ' has') + ' not got the welcome & house rules yet', href: '#/guest/' + wl[0].id });
    var ob = data.bookings.filter(function (b) { return b.status === 'Checked In' && b.checkOut === t && !b.billMsgAt && b.phone; });
    if (ob.length) out.push({ cls: 'amber', text: ob.length + ' guest' + (ob.length > 1 ? 's' : '') + ' leaving today: send the bill & payment link', href: '#/guest/' + ob[0].id });
    var pa = data.bookings.filter(function (b) { return b.status === 'Confirmed' && b.checkIn === A.addDays(t, 1) && !b.preArrivalAt && b.phone; });
    if (pa.length) out.push({ cls: 'amber', text: pa.length + ' arrival' + (pa.length > 1 ? 's' : '') + ' tomorrow: send the pre-arrival message', href: '#/guest/' + pa[0].id });
    var od = A.outstandingAll(data).filter(function (x) { return A.paymentFlags(x.b, x.c, t) === 'overdue'; });
    if (od.length) out.push({ cls: 'red', text: od.length + ' overdue balance' + (od.length > 1 ? 's' : '') + ' · ' + inr(A.sum(od, function (x) { return x.c.outstanding; })), href: '#/pending' });
    var na = A.futureBookings(data, t).filter(function (b) { return b.status === 'Confirmed' && b.checkIn <= A.addDays(t, 7) && calc(b).received <= 0; });
    if (na.length) out.push({ cls: 'amber', text: na.length + ' arrival' + (na.length > 1 ? 's' : '') + ' in the next 7 days with no advance', href: '#/future' });
    var lb = allData().meta.lastBackup;
    var days = lb ? Math.floor((Date.now() - new Date(lb).getTime()) / 864e5) : null;
    if (allData().bookings.length && (days === null || days >= num(S().backupDays || 7)) && !(allData().meta.lastSync && (Date.now() - new Date(allData().meta.lastSync).getTime()) / 864e5 < num(S().backupDays || 7)))
      out.push({ cls: 'amber', text: lb ? 'Backup overdue — last backup ' + days + ' days ago' : 'No backup yet — export one now', href: '#/backup' });
    var xc = A.extConflicts(Object.assign({}, data, { ext: liveExt() }), t);
    if (xc.length) out.push({ cls: 'red', text: 'Possible double booking: ' + xc.length + ' stay' + (xc.length > 1 ? 's' : '') + ' in the app clash with dates blocked on ' + xc.map(function (c) { return A.otaName(c.x.p); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', '), href: '#/guest/' + xc[0].b.id });
    var cfail = Object.keys(((allData().ext || {}).status) || {}).filter(function (k) { return !allData().ext.status[k].ok; });
    if (cfail.length) out.push({ cls: 'amber', text: cfail.length + ' platform calendar link' + (cfail.length > 1 ? 's' : '') + ' could not be read at the last check', href: '#/otacal' });
    var notReady = (vw ? physicalRoomsV() : physicalRooms()).filter(function (r) { var x = roomToday(r, t); return x.arr && hkOf(r) !== 'ready'; });
    if (notReady.length) out.push({ cls: 'red', text: notReady.length + ' room' + (notReady.length > 1 ? 's' : '') + ' not ready for today’s arrival: ' + notReady.map(function (r) { return r.name; }).join(', '), href: '#/housekeeping' });
    if (window.AHLaundry) AHLaundry.alerts().filter(function (a) { return a.cls === 'red' || a.home; }).forEach(function (a) { out.push({ cls: a.cls, text: 'Laundry: ' + a.text, href: a.href }); });
    return out;
  }

  /* Pipeline tiles (queries, conversion, payments). Version 2.0: tiles with nothing to show are left out. */
  function dashboardHtml(v) {
    var d = A.dashboard(v || data, today()), q = d.queries, b = d.bookings, p = d.payments, tiles = [];
    if (q.open || q.answered) tiles.push(tile('Queries open', String(q.open), q.answered + ' answered, waiting on guest', q.open ? 'warnv' : ''));
    if (q.closedBookedThisMonth || q.closedNotBookedThisMonth) tiles.push(tile('Converted this month', q.conversionPctThisMonth + '%', q.closedBookedThisMonth + ' booked · ' + q.closedNotBookedThisMonth + ' not booked'));
    if (b.waitingCheckIn || b.checkedIn) tiles.push(tile('Waiting for check-in', String(b.waitingCheckIn), b.checkedIn + ' checked in now'));
    if (p.paid || p.partPaid || p.unpaid) tiles.push(tile('Payment status', p.paid + ' paid', p.partPaid + ' part paid · ' + p.unpaid + ' unpaid', p.unpaid ? 'warnv' : ''));
    if (b.checkedOutThisMonth || b.cancelledThisMonth) tiles.push(tile('Checked out this month', String(b.checkedOutThisMonth), b.cancelledThisMonth + ' cancelled'));
    if (b.fromQueriesThisMonth) tiles.push(tile('Bookings from queries', String(b.fromQueriesThisMonth), 'this month'));
    if (!tiles.length) return '';
    return '<h2>Pipeline <a class="more" href="#/queries">Queries ›</a></h2><div class="tiles t3">' + tiles.join('') + '</div>';
  }
  function miniList(list, emptyText) {
    if (!list.length) return '<p class="tc-empty">' + esc(emptyText) + '</p>';
    return list.slice(0, 4).map(function (b) { return '<a href="#/guest/' + b.id + '"><span>' + esc(gname(b)) + '</span><small>' + esc(roomsLabel(b)) + '</small></a>'; }).join('') + (list.length > 4 ? '<a href="#/today" class="tc-more">+' + (list.length - 4) + ' more</a>' : '');
  }
  function greeting() { var h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

  /* ---------- HOME (version 2.0 layout: today first, then money, rooms, pipeline) ---------- */
  routes.home = function () {
    if (role() === 'staff') return staffHome();
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    var t = today(), dr = A.dailyReport(data, t), mr = A.monthlyReport(data, thisMonth()), lm = A.monthlyReport(data, A.prevMonth(thisMonth()));
    var fut = A.futureBookings(data, A.addDays(t, 1)).slice(0, 5);
    var owed = A.outstandingAll(data).filter(function (x) { return x.c.outstanding > 0; }).sort(function (a, b) { return a.b.checkIn < b.b.checkIn ? -1 : 1; });
    var owedSum = A.sum(owed, function (x) { return x.c.outstanding; });
    var al = alerts(data === allData() ? null : data).filter(function (a) { return alertInView(a, data) && canHref(a.href); }), rooms = physicalRoomsV(), hc = { dirty: 0, cleaning: 0, ready: 0 }; rooms.forEach(function (r) { hc[hkOf(r)]++; });
    var cc = closeOf(t, cashPid());
    var html = '<div class="hello"><div><small>' + fmtDate(t) + '</small><h2 class="hello-h">' + greeting() + '</h2></div>' +
      '<div class="hello-act"><a class="btn primary" href="#/new">' + icon('plus') + 'Booking</a><a class="btn" href="#/qnew">' + icon('plus') + 'Query</a><a class="btn" href="#/guestsearch" aria-label="Search guests">' + icon('search') + 'Guest</a></div></div>' +
      (al.length ? '<div class="alerts">' + al.sort(function (a, b) { return (a.cls === 'red' ? 0 : 1) - (b.cls === 'red' ? 0 : 1); }).map(function (a, i) { return '<a class="alert ' + a.cls + (i > 1 ? ' extra' : '') + '" href="' + a.href + '">' + icon(a.cls === 'grey' ? 'info' : 'alert') + '<span>' + esc(a.text) + '</span>' + icon('chev-right', 'end') + '</a>'; }).join('') +
        (al.length > 2 ? '<button type="button" class="link alerts-more" onclick="this.parentNode.classList.add(\'all\');this.remove()">Show ' + (al.length - 2) + ' more alert' + (al.length > 3 ? 's' : '') + '</button>' : '') + '</div>' : '') +
      (window.AHPricing && isOwner() ? AHPricing.homeCard() : '') +
      '<div class="todaygrid">' +
      '<div class="tcard"><div class="tc-h">' + icon('login') + 'Arrivals<b>' + dr.checkIns.length + '</b></div>' + miniList(dr.checkIns, 'No arrivals today') + '</div>' +
      '<div class="tcard"><div class="tc-h">' + icon('logout') + 'Departures<b>' + dr.checkOuts.length + '</b></div>' + miniList(dr.checkOuts, 'No departures today') + '</div>' +
      '<div class="tcard"><div class="tc-h">' + icon('bed') + 'In-house<b>' + dr.inHouse.length + '</b></div>' + miniList(dr.inHouse, 'No guests in-house') + '</div></div>' +
      '<h2>Money <a class="more" href="#/monthly">' + fmtMonth(thisMonth()) + ' ›</a></h2><div class="tiles t4">' +
      tile('Revenue this month', inr(mr.revenue.taxable), changeBadge(mr.revenue.taxable, lm.revenue.taxable) + ' vs last month') +
      tile('Collected today', inr(dr.collections.net), 'cash ' + inr(dr.collections.byMethod.Cash) + ' · UPI ' + inr(dr.collections.byMethod.UPI)) +
      '<a class="tile tlink' + (owedSum > 0 ? ' warnv' : '') + '" href="#/pending"><div class="tl">Owed to you</div><div class="tv">' + inr(owedSum) + '</div><div class="ts">' + owed.length + ' booking' + (owed.length === 1 ? '' : 's') + '</div></a>' +
      tile('Profit this month', inr(mr.profit), 'after ' + inr(mr.expenses) + ' expenses', mr.profit < 0 ? 'neg' : '') + '</div>' +
      '<div class="duo">' +
      '<a class="card linkcard" href="#/housekeeping"><div class="lc-h">' + icon('broom') + '<b>Housekeeping</b>' + icon('chev-right', 'end') + '</div>' +
      '<div class="hkmini"><span class="dirty"><b>' + hc.dirty + '</b> dirty</span><span class="cleaning"><b>' + hc.cleaning + '</b> cleaning</span><span class="ready"><b>' + hc.ready + '</b> ready</span></div></a>' +
      '<a class="card linkcard" href="#/cashclose"><div class="lc-h">' + icon('wallet') + '<b>Daily cash close</b>' + icon('chev-right', 'end') + '</div>' +
      '<div class="hkmini">' + (cc ? '<span class="ready">' + icon('check') + 'Closed today' + (Math.abs(num(cc.cashDiff)) >= 0.5 ? ' · cash ' + (cc.cashDiff > 0 ? 'extra ' : 'short ') + inr(Math.abs(cc.cashDiff)) : '') + '</span>' : '<span>Not closed yet · cash in ' + inr(dr.collections.byMethod.Cash) + '</span>') + '</div></a></div>' +
      dashboardHtml(data) +
      (dr.checkIns.length ? '<h2>Today’s check-ins <a class="more" href="#/today">All ›</a></h2>' + dr.checkIns.map(function (b) { return bookingCard(b, { phone: true }); }).join('') : '') +
      '<h2>Upcoming <a class="more" href="#/future">All ›</a></h2>' +
      (fut.length ? fut.map(function (b) { return bookingCard(b); }).join('') : empty('No upcoming bookings.')) +
      (owed.length ? '<h2>Pending payments <a class="more" href="#/pending">All ›</a></h2>' + owed.slice(0, 5).map(function (x) { return bookingCard(x.b); }).join('') : '') + syncCard();
    return { title: S().businessName, html: html, tab: 'home', after: bindSyncCard };
  };

  /* ---------- BOOKING FORM (add + edit) ---------- */
  var formState = null;
  function blankBooking(prefill) {
    var s = S(), dp = PR && props().length > 1 ? (curProp() || PR.mainPid(s)) : '', room = (A.activeRooms(s).filter(function (r) { return !dp || PR.roomPid(s, r) === dp; })[0] || {}).id || '';
    var b = {
      id: '', guestName: '', phone: '', email: '', nationality: 'Indian', country: '', formCFiled: false,
      idType: s.idTypes[0], idValue: '', adults: 2, children: 0, roomId: room, rooms: [{ roomId: room, charge: '', auto: true }],
      checkIn: today(), checkOut: A.addDays(today(), 1), source: 'Direct Booking', status: 'Confirmed',
      room: '', food: '', additional: '', additionalNote: '', charges: [], custom: {}, discount: '', commission: '', gender: '', address: '',
      gstOn: !!s.gstOn, gstRoomRate: s.gstRoomLow, gstFoodRate: s.gstFood, gstOtherRate: s.gstOther, gstRateManual: false,
      couponType: '', couponValue: '', couponCode: '', specialRequests: '', notes: '', cancelFee: '', cancelCommission: '', payoutReceived: '', payoutDate: '', payoutRef: ''
    };
    Object.keys(prefill || {}).forEach(function (k) { b[k] = prefill[k]; });
    if (prefill && !prefill.rooms) b.rooms = [{ roomId: prefill.roomId || room, charge: prefill.room || '', auto: !prefill.room }];
    b.roomId = (b.rooms[0] || {}).roomId || '';
    return b;
  }
  routes['new'] = function (arg) {
    var pre = {};
    if (arg) arg.split('&').forEach(function (kv) { var p = kv.split('='); pre[p[0]] = decodeURIComponent(p[1] || ''); });
    if (pre.checkIn && !pre.checkOut) pre.checkOut = A.addDays(pre.checkIn, 1);
    if (pre.fromQuery) {
      var q = query(pre.fromQuery);
      if (q) {
        pre = { queryId: q.id, guestName: q.name || '', phone: q.phone || '', email: q.email || '', source: q.channel || 'Direct Booking',
          adults: q.adults || 2, children: q.children || 0, specialRequests: q.message || '', notes: q.notes || '' };
        if (A.isDate(q.checkIn)) pre.checkIn = q.checkIn;
        if (A.isDate(q.checkOut)) pre.checkOut = q.checkOut;
        if (q.roomId) pre.roomId = q.roomId;
        if (num(q.quote)) pre.room = q.quote;
        if (q.couponType) { pre.couponType = q.couponType; pre.couponValue = q.couponValue; pre.couponCode = q.couponCode; }
      }
    }
    formState = { b: blankBooking(pre), errors: {}, isNew: true };
    formState.pid = formPid(formState.b);
    return bookingForm(pre.queryId ? 'Booking from query' : 'New booking');
  };
  routes.edit = function (id) {
    var b = booking(id);
    if (!b) return { title: 'Not found', html: empty('This booking no longer exists.'), back: '#/bookings' };
    var copy = JSON.parse(JSON.stringify(b));
    /* Existing amounts are kept as they are (auto only when the line was auto-priced and not changed by hand). */
    copy.rooms = A.roomsOf(copy).map(function (r) { return { roomId: r.roomId, charge: r.charge, gstRate: r.gstRate, auto: r.auto === true }; });
    copy.charges = A.chargeLines(copy).map(function (x) { return JSON.parse(JSON.stringify(x)); }); copy.custom = copy.custom || {};
    if (invoiceLocked(b)) copy.rooms.forEach(function (r) { r.auto = false; }); /* a locked bill never re-prices from the tariff */
    var mg = A.guestsOf(copy).filter(function (g) { return g.primary; })[0] || A.guestsOf(copy)[0] || {}; copy.gender = copy.gender || mg.gender || ''; copy.address = copy.address || mg.address || '';
    formState = { b: copy, errors: {}, isNew: false };
    formState.pid = formPid(copy);
    return bookingForm('Edit booking');
  };
  /* 2.5.1: a booking form shows the rooms of one property only. Property = its rooms' property, else the switch, else the main one. */
  function formPid(b) {
    if (!PR || props().length < 2) return '';
    var id = A.roomIds(b).filter(function (x) { return x; })[0];
    if (id) return PR.roomPid(S(), id);
    return curProp() || PR.mainPid(S());
  }
  function roomsForPid(pid, keepIds) {
    return S().rooms.filter(function (r) { return (keepIds || []).indexOf(r.id) >= 0 || (r.active !== false && (!pid || PR.roomPid(S(), r) === pid)); });
  }
  function bookingForm(title) {
    var b = formState.b, e = formState.errors, s = S();
    var idHint = s.idMode === 'full' ? 'Kept in full for the guest register; shown only as the last 4.' : 'Only the last 4 characters are kept, e.g. 4821.';
    var lockedForm = !formState.isNew && invoiceLocked(booking(b.id)), lk = lockedForm ? ' locked' : '';
    var html = (b.queryId ? '<div class="ok">Converted from a query. The guest details are filled in — add the room, dates and charges, then save.</div>' : '') +
      (lockedForm ? '<div class="warn">' + icon('receipt') + 'Tax invoice <b>' + esc(b.invoiceNo) + '</b> is issued, so dates, rooms, food, discount and GST are locked. To change them, open the booking and tap <b>Revise invoice</b> (the reason is kept for your CA). Guest details and notes can still be edited.</div>' : '') +
      '<form id="bf" novalidate>' +
      '<nav class="formnav noprint">' + [['fg-guest', 'Guest'], ['fg-stay', 'Stay'], ['fg-food', 'Food'], ['fg-bill', 'Bill'], formState.isNew ? ['fg-pay', 'Payment'] : null, ['fg-notes', 'Notes']].filter(Boolean).map(function (x) { return '<button type="button" data-jump="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</nav>' +
      '<p class="small">Every field is optional. Fill in what you have now and the rest later; the booking shows “Incomplete” until name, mobile, dates and room are in.</p>' +
      '<div class="card" id="fg-guest"><h3>' + icon('user') + 'Guest</h3>' +
      field('Full name', '<input name="guestName" value="' + esc(b.guestName) + '" autocomplete="off">', e.guestName) +
      field('Mobile number', '<input name="phone" type="tel" inputmode="tel" value="' + esc(b.phone) + '" placeholder="98XXXXXXXX">', e.phone, 'Used for WhatsApp messages. Indian numbers get +91 automatically.') +
      '<div id="repeat"></div>' +
      field('Email', '<input name="email" type="email" inputmode="email" value="' + esc(b.email) + '" placeholder="For the review request email">', e.email) +
      '<div class="two">' + field('Nationality', '<select name="nationality">' + options(['Indian', 'Foreign'], b.nationality) + '</select>', e.nationality) +
      field('Country', '<input name="country" value="' + esc(b.country) + '" placeholder="If foreign">', e.country) + '</div>' +
      '<div class="two">' + field('Gender', '<select name="gender">' + options(['', 'Male', 'Female', 'Other'], b.gender || '', function (x) { return x || 'Choose'; }) + '</select>', e.gender) +
      field('Address (city, state)', '<input name="address" value="' + esc(b.address || '') + '">', e.address) + '</div>' +
      '<div class="two">' + field('ID type', '<select name="idType">' + options(s.idTypes, b.idType) + '</select>', e.idType) +
      field('ID number', secretInput('idValue', b.idValue, s.idMode === 'full' ? '' : ' maxlength="4"'), e.idValue, idHint) + '</div>' +
      '<p class="small">This is the main guest. Add everyone else, their ID photos, passports and visas on the booking page after saving (Guests & IDs).</p>' +
      '<div class="two">' + field('Adults', '<input name="adults" type="number" inputmode="numeric" min="0" value="' + esc(b.adults) + '">', e.adults) +
      field('Children', '<input name="children" type="number" inputmode="numeric" min="0" value="' + esc(b.children) + '">', e.children) + '</div></div>' +

      '<div class="card' + lk + '" id="fg-stay"><h3>' + icon('bed') + 'Stay</h3>' +
      '<div class="two">' + field('Check-in', '<input name="checkIn" type="date" value="' + esc(b.checkIn) + '">', e.checkIn) +
      field('Check-out', '<input name="checkOut" type="date" value="' + esc(b.checkOut) + '">', e.checkOut) + '</div>' +
      '<div class="nights" id="nights"></div>' +
      '<div id="wholebox" class="hide"><div class="fld"><span id="wholeq">Close the 4BHK on these nights?</span>' +
      '<label class="chk"><input type="radio" name="holdWhole" value="close"' + (b.holdWhole === true || (b.holdWhole === undefined && !formState.isNew) ? ' checked' : '') + '> Yes, close it</label>' +
      '<label class="chk"><input type="radio" name="holdWhole" value="open"' + (b.holdWhole === false ? ' checked' : '') + '> No, keep it open for sale</label>' +
      '<small id="wholehint"></small>' + (e.holdWhole ? '<em class="err">' + esc(e.holdWhole) + '</em>' : '') + '</div></div>' +
      (formState.pid ? field('Property', '<select name="propPick" id="propPick">' + options(props().map(function (p) { return { id: p.id, name: p.short || p.name }; }), formState.pid) + '</select>', '', 'Only this property\'s rooms are listed below') : '') +
      '<div class="fld"><span>Rooms <small style="display:inline">— filled from the tariff × nights; type over it to change</small></span><div id="roomsBox"></div>' + (e.roomId ? '<em class="err">' + esc(e.roomId) + '</em>' : '') + '</div>' +
      '<div class="actions"><button type="button" class="btn sm" id="addRoom">' + icon('plus') + 'Add room</button><button type="button" class="btn sm" id="ratecard">Recalculate all from tariff</button></div>' +
      '<div class="two">' + field('Booking source', '<select name="source">' + options(s.sources.filter(function (x) { return x !== 'Not recorded' || x === b.source; }), b.source) + '</select>') +
      field('Status', '<select name="status">' + options(A.STATUSES.concat(A.STATUSES.indexOf(b.status) < 0 ? [b.status] : []).filter(function (x) { return role() !== 'staff' || x !== 'Cancelled' || b.status === x; }), b.status) + '</select>') + '</div>' +
      '<div id="overlap"></div></div>' +

      '<div class="card' + lk + '" id="fg-food"><h3>' + icon('food') + 'Food & services (day by day)</h3>' +
      '<p class="small">Tick a meal to charge it: persons fill in from the guests on the booking and the price from your meal rates (More → Settings). Change any number by hand. Days with nothing on them are left off the bill.</p>' +
      '<div id="quickMeals" class="actions"></div><div id="daysBox"></div>' +
      '<details class="fld" id="wholeBox"' + ((b.charges || []).some(function (c) { return !(num(c.day) > 0); }) ? ' open' : '') + '><summary>Other charges for the whole stay (not day-wise)</summary><div id="chargesBox"></div><div class="actions"><button type="button" class="btn sm" id="addCharge">' + icon('plus') + 'Add charge</button></div></details>' +
      '</div>' +

      '<div class="card' + lk + '" id="fg-bill"><h3>' + icon('receipt') + 'Discount, commission & GST (₹)</h3>' +
      '<div class="two">' + field('Room charges (total)', '<input name="roomTotalView" readonly tabindex="-1" value="">', e.room, 'Sum of the room lines above.') +
      field('Food & services (total)', '<input name="extrasView" readonly tabindex="-1" value="">') + '</div>' +
      '<div class="two">' + field('Discount', '<input name="discount" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.discount) + '">', e.discount) +
      field('Platform commission', '<input name="commission" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.commission) + '">', e.commission, 'Your expense. Never added to or taken off the guest bill.') + '</div>' +
      couponFields(b, e) +
      '<label class="chk"><input type="checkbox" name="gstOn"' + (b.gstOn ? ' checked' : '') + '> Charge GST on this bill</label><div id="gstwarn"></div>' +
      '<div id="gstbox" class="three' + (b.gstOn ? '' : ' hide') + '">' +
      field('Room GST %', '<input name="gstRoomRate" type="number" inputmode="decimal" step="any" value="' + esc(b.gstRoomRate) + '">', '', 'Auto from the amount charged per room per night: up to ₹' + s.gstThreshold + ' → ' + s.gstRoomLow + '%, above → ' + s.gstRoomHigh + '%') +
      field('Food GST %', '<input name="gstFoodRate" type="number" inputmode="decimal" step="any" value="' + esc(b.gstFoodRate) + '">') +
      field('Other GST %', '<input name="gstOtherRate" type="number" inputmode="decimal" step="any" value="' + esc(b.gstOtherRate) + '">') + '</div>' +
      '<div id="cancelbox" class="' + (b.status === 'Cancelled' ? '' : 'hide') + '"><div class="two">' +
      field('Cancellation fee kept', '<input name="cancelFee" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.cancelFee) + '">', e.cancelFee, '0 if fully refunded.') +
      field('Commission on fee', '<input name="cancelCommission" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.cancelCommission) + '">', e.cancelCommission) + '</div></div>' +
      '<div class="calcbox" id="calcbox"></div></div>' +

      (formState.isNew ? '<div class="card" id="fg-pay"><h3>' + icon('rupee') + 'Payments received now</h3><div id="paysBox"></div><div class="actions"><button type="button" class="btn sm" id="addPay">' + icon('plus') + 'Add payment</button></div><p class="small">Add one line per payment, e.g. advance by UPI and balance in cash. Lines left without an amount are ignored. Later payments: Record payment on the booking page.</p></div>' : '') +
      ((s.customFields || []).filter(function (x) { return x.label; }).length ? '<div class="card"><h3>More details</h3>' + s.customFields.filter(function (x) { return x.label; }).map(function (cf) {
        return field(esc(cf.label), '<input data-cf="' + esc(cf.id) + '" value="' + esc((b.custom || {})[cf.id] || '') + '">');
      }).join('') + '</div>' : '') +

      '<div class="card" id="fg-notes"><h3>' + icon('note') + 'Notes</h3>' +
      field('Special requests', '<textarea name="specialRequests" rows="2">' + esc(b.specialRequests) + '</textarea>') +
      '<details class="fld"><summary>Bill to a company (for GST invoice)</summary><div class="two">' + field('Company name', '<input name="billTo" value="' + esc(b.billTo || '') + '">') + field('Company GSTIN', '<input name="billGstin" value="' + esc(b.billGstin || '') + '" autocapitalize="characters" maxlength="15">') + '</div></details>' +
      field('Internal notes (not on bill)', '<textarea name="notes" rows="2">' + esc(b.notes) + '</textarea>') + '</div>' +
      '<div class="errsum" id="errsum"></div>' +
      '<button class="btn primary big" type="submit">Save booking</button>' +
      '<div class="sumbar noprint" id="sumbar"></div>' +
      (formState.isNew ? '' : '<button class="btn danger" type="button" id="del">Delete booking</button>') +
      '</form>';
    return { title: title, html: html, back: '#/bookings', tab: 'bookings', after: bindForm };
  }
  function couponSel(b) { return !b.couponType ? '' : b.couponType === 'amt' ? 'amt' : ([5, 10, 15].indexOf(num(b.couponValue)) >= 0 ? String(num(b.couponValue)) : 'pct'); }
  function couponFields(b, e) {
    var sel = couponSel(b);
    return '<div class="two">' + field('Coupon', '<select name="couponSel">' + options([{ id: '', name: 'No coupon' }, { id: '5', name: '5% off' }, { id: '10', name: '10% off' }, { id: '15', name: '15% off' }, { id: 'pct', name: 'Custom %' }, { id: 'amt', name: 'Custom ₹ amount' }], sel) + '</select>', '', 'Taken off before GST. Applies after any discount.') +
      field('Coupon code', '<input name="couponCode" value="' + esc(b.couponCode) + '" placeholder="Auto" autocapitalize="characters">') + '</div>' +
      '<div id="couponCustom" class="' + (sel === 'pct' || sel === 'amt' ? '' : 'hide') + '">' + field(sel === 'amt' ? 'Coupon amount ₹' : 'Coupon %', '<input name="couponValue" type="number" inputmode="decimal" min="0" step="any" value="' + esc(sel === 'pct' || sel === 'amt' ? b.couponValue : '') + '">', e && e.couponValue) + '</div>';
  }
  function readCoupon(f, b) {
    var sel = f.elements.couponSel ? f.elements.couponSel.value : '';
    if (!sel) { b.couponType = ''; b.couponValue = ''; b.couponCode = ''; return; }
    if (sel === 'amt') { b.couponType = 'amt'; b.couponValue = f.elements.couponValue.value; }
    else if (sel === 'pct') { b.couponType = 'pct'; b.couponValue = f.elements.couponValue.value; }
    else { b.couponType = 'pct'; b.couponValue = sel; }
    b.couponCode = String(f.elements.couponCode.value || '').trim().toUpperCase() || A.couponCode(S().couponPrefix, b.couponValue, b.couponType);
    if (f.elements.couponCode.value !== b.couponCode) f.elements.couponCode.value = b.couponCode;
  }
  /* Guest 1 always mirrors the main guest on the booking form. */
  function syncPrimaryGuest(b) {
    if (!b.guests || !b.guests.length) A.migrateGuests(b);
    var g = b.guests.filter(function (x) { return x.primary; })[0] || b.guests[0];
    g.primary = true; g.name = b.guestName; g.phone = b.phone; g.email = b.email; g.nationality = b.nationality; g.country = b.country;
    g.idType = b.idType; g.idNumber = b.idValue; if (b.gender) g.gender = b.gender; if (b.address) g.address = b.address;
  }
  function guestCount(b) { return Math.max(1, Math.round(num(b.adults)) + Math.round(num(b.children))); }
  function mealRate(m) { return num((S().mealRates || {})[m]); }
  function serviceRate(name) { var x = (S().services || []).filter(function (v) { return v.name === name; })[0]; return x ? num(x.rate) : 0; }
  function readForm() {
    var f = $('#bf'), b = formState.b, oldId = b.idValue;
    ['guestName', 'phone', 'email', 'nationality', 'country', 'idType', 'idValue', 'adults', 'children', 'checkIn', 'checkOut', 'source', 'status',
      'discount', 'commission', 'gstRoomRate', 'gstFoodRate', 'gstOtherRate', 'specialRequests', 'notes', 'cancelFee', 'cancelCommission', 'billTo', 'billGstin', 'gender', 'address']
      .forEach(function (k) { if (f.elements[k]) b[k] = f.elements[k].value; });
    b.idValue = keepSecret(f, 'idValue', oldId);
    var hw = f.querySelector('input[name=holdWhole]:checked'); if (hw) b.holdWhole = hw.value === 'close';
    b.gstOn = f.elements.gstOn.checked;
    var lines = $$('#roomsBox .roomline', f);
    b.rooms = lines.map(function (ln, i) {
      var old = (b.rooms || [])[i] || {};
      return { roomId: $('[data-rk="roomId"]', ln).value, charge: $('[data-rk="charge"]', ln).value, gstRate: old.gstRate, auto: old.auto };
    });
    b.room = A.roomTotal(b); b.roomId = (b.rooms.filter(function (r) { return r.roomId; })[0] || {}).roomId || '';
    /* Food & service lines live in formState.b.charges; inputs write into them directly (see bindForm). */
    A.applyCharges(b);
    b.custom = b.custom || {}; $$('[data-cf]', f).forEach(function (el) { b.custom[el.dataset.cf] = el.value.trim(); });
    formState.pays = $$('#paysBox .payline', f).map(function (ln) { return { amount: $('[data-pk="amount"]', ln).value, method: $('[data-pk="method"]', ln).value, date: $('[data-pk="date"]', ln).value, ref: $('[data-pk="ref"]', ln).value.trim() }; });
    readCoupon(f, b);
    b.guestName = String(b.guestName || '').trim(); b.phone = String(b.phone || '').trim(); b.email = String(b.email || '').trim();
    if (S().idMode !== 'full') b.idValue = String(b.idValue).replace(/\s/g, '').slice(-4);
    return b;
  }
  function bindForm() {
    $$('[data-jump]').forEach(function (x) { x.onclick = function () { var el = document.getElementById(x.dataset.jump); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 118, behavior: 'smooth' }); }; });
    function drawRepeat() {
      var f0 = $('#bf'), box = $('#repeat'); if (!f0 || !box) return; var h = guestHistory(f0.elements.phone.value, formState.b.id);
      box.innerHTML = historyCard(h, true);
      var fb = $('#rpfill'); if (!fb) return;
      fb.onclick = function () {
        /* newest non-empty value of each field across the guest's bookings */
        var f1 = $('#bf'), hist = h.list.slice().sort(function (a, b) { return String(a.checkIn) < String(b.checkIn) ? 1 : -1; });
        /* 2.1.7: same phone can be a family; prefer stays of the person whose first name is typed */
        var same = hist.filter(function (x) { return sameGuestName(f1.elements.guestName.value, (mainGuest(x) || {}).name || x.guestName); }); if (same.length) hist = same;
        function pick(fn) { for (var i = 0; i < hist.length; i++) { var v = fn(hist[i], A.guestsOf(hist[i]).filter(function (g) { return g.primary; })[0] || {}); if (v && String(v).trim()) return v; } return ''; }
        var src = { checkIn: hist[0].checkIn, idValue: pick(function (x, g) { return x.idValue || g.idNumber; }) };
        var vals = { guestName: pick(function (x) { return x.guestName; }), email: pick(function (x) { return x.email; }), nationality: pick(function (x) { return x.nationality; }), country: pick(function (x) { return x.country; }),
          gender: pick(function (x, g) { return x.gender || g.gender; }), address: pick(function (x, g) { return x.address || g.address; }), idType: pick(function (x, g) { return x.idType || g.idType; }) };
        Object.keys(vals).forEach(function (k) { if (f1.elements[k] && vals[k] && !String(f1.elements[k].value || '').trim() || (f1.elements[k] && vals[k] && f1.elements[k].tagName === 'SELECT')) f1.elements[k].value = vals[k]; });
        if (src.idValue && !String(f1.elements.idValue.value).trim()) {
          formState.b.idValue = src.idValue; var el = f1.elements.idValue; el.dataset.secret = '1'; el.placeholder = 'Type to replace'; var sv0 = el.parentNode.querySelector('.sv'); if (sv0) { sv0.hidden = false; sv0.innerHTML = 'Saved: <b>' + esc(maskVal(src.idValue)) + '</b>'; }
        }
        fb.disabled = true; fb.innerHTML = icon('check') + 'Details filled'; toast('Guest details filled from earlier stays');
      };
      /* 2.1.7: new booking + same person (first name matches or not typed) -> fill without asking */
      var nm0 = f0.elements.guestName.value, src = formState.isNew && earlierIdSource({ id: formState.b.id, phone: f0.elements.phone.value }, nm0);
      /* 2.2.0: fill for every returning guest with the same first name (or no name typed yet), even if no ID was kept */
      var same0 = formState.isNew && h.list.filter(function (x) { return sameGuestName(nm0, (mainGuest(x) || {}).name || x.guestName); }).sort(function (a, b2) { return String(a.checkIn) < String(b2.checkIn) ? 1 : -1; })[0];
      if ((src || same0) && formState.autoFilled !== last10(f0.elements.phone.value)) {
        formState.autoFilled = last10(f0.elements.phone.value); fb.click();
        var from0 = (src && src.b.no) || (same0 && same0.no) || 'earlier stay';
        box.insertAdjacentHTML('beforeend', '<p class="small ok">' + icon('check') + (src ? 'Name and ID' : 'Name and details') + ' filled from ' + esc(from0) + (src && src.docs.length ? '. ' + src.docs.length + ' ID photo' + (src.docs.length > 1 ? 's are' : ' is') + ' copied to this booking when you save' : '') + '. Change anything that is different.</p>');
      }
    }
    var rpT; $('#bf').elements.phone.addEventListener('input', function () { clearTimeout(rpT); rpT = setTimeout(drawRepeat, 250); });
    drawRepeat();
    bindReveal($('#bf'), function () { return formState.b.idValue; });
    var f = $('#bf');
    function roomOpts(sel) {
      var b = formState.b, list = roomsForPid(formState.pid, A.roomIds(b));
      var none = formState.pid && !list.length ? '<option value="">— No rooms in ' + esc(PR.label(S(), formState.pid)) + ' yet —</option>' : '<option value="">— Room not decided —</option>';
      return none + options(list, sel);
    }
    var pp = $('#propPick'); if (pp) pp.addEventListener('change', function () {
      var b = readForm(); formState.pid = pp.value;
      b.rooms.forEach(function (r) { if (r.roomId && PR.roomPid(S(), r.roomId) !== formState.pid) { r.roomId = ''; if (r.auto !== false) r.charge = ''; } });
      drawRooms(); refresh('rooms');
      if (!roomsForPid(formState.pid).length) toast('No rooms in ' + PR.label(S(), formState.pid) + ' yet. Add them in More → Properties.', true);
    });
    /* Auto price for one room: tariff (or season rate) for every night of the stay. */
    function autoCharge(r, b) { return r.roomId && A.nights(b.checkIn, b.checkOut) > 0 ? autoRoomTotal(r.roomId, b.checkIn, b.checkOut, b.source) : 0; }
    function roomHint(r, b) {
      var n = A.nights(b.checkIn, b.checkOut), room = S().rooms.filter(function (x) { return x.id === r.roomId; })[0];
      if (!r.roomId) return 'Choose a room to price it.';
      if (n < 1) return 'Choose check-in and check-out to price it.';
      var v = autoCharge(r, b);
      if (!v) return 'No tariff set for ' + (room ? room.name : 'this room') + ' (More → Settings → Rooms). Type the amount.';
      var flat = room && num(room.tariff) * n === v, dyn = window.AHPricingRules && b.source === 'Direct Booking' && AHPricingRules.hasApproved(S(), r.roomId, b.checkIn, b.checkOut);
      var calc = dyn ? 'Approved dynamic prices, ' + n + ' night' + (n > 1 ? 's' : '') + ' = ' + inr(v) : flat ? inr(room.tariff) + ' × ' + n + ' night' + (n > 1 ? 's' : '') + ' = ' + inr(v) : 'Tariff with season rates, ' + n + ' night' + (n > 1 ? 's' : '') + ' = ' + inr(v);
      return calc + (r.auto === false && r2(r.charge) !== v ? ' · <button type="button" class="linkbtn" data-recalc="' + '__I__' + '">Use ' + inr(v) + '</button>' : '');
    }
    function drawRooms() {
      var b = formState.b;
      if (!b.rooms.length) b.rooms.push({ roomId: '', charge: '', auto: true });
      $('#roomsBox').innerHTML = b.rooms.map(function (r, i) {
        return '<div class="roomline"><select data-rk="roomId" aria-label="Room ' + (i + 1) + '">' + roomOpts(r.roomId) + '</select>' +
          '<input data-rk="charge" type="number" inputmode="decimal" min="0" step="any" placeholder="₹ whole stay" value="' + esc(r.charge) + '" aria-label="Charge for room ' + (i + 1) + '">' +
          (b.rooms.length > 1 ? '<button type="button" class="x" data-rmroom="' + i + '" aria-label="Remove room">✕</button>' : '<span></span>') +
          '<small class="rhint" data-rh="' + i + '"></small></div>';
      }).join('');
      $$('[data-rmroom]').forEach(function (x) { x.onclick = function () { readForm(); formState.b.rooms.splice(+x.dataset.rmroom, 1); drawRooms(); refresh('rooms'); }; });
      $$('#roomsBox [data-rk="charge"]').forEach(function (el, i) { el.addEventListener('input', function () { formState.b.rooms[i].auto = false; }); });
      $$('#roomsBox [data-rk="roomId"]').forEach(function (el, i) { el.addEventListener('change', function () { formState.b.rooms[i].auto = formState.b.rooms[i].auto !== false || !formState.b.rooms[i].charge; }); });
    }
    /* Re-price auto lines when dates or rooms change; show the sum on each line. */
    function priceRooms() {
      var b = formState.b;
      $$('#roomsBox .roomline').forEach(function (ln, i) {
        var r = b.rooms[i]; if (!r) return;
        if (r.auto !== false) { var v = autoCharge(r, b); if (v) { r.charge = v; $('[data-rk="charge"]', ln).value = v; } }
        var h = $('[data-rh="' + i + '"]', ln); if (h) h.innerHTML = roomHint(r, b).replace('__I__', i);
      });
      $$('[data-recalc]').forEach(function (x) { x.onclick = function () { var i = +x.dataset.recalc; readForm(); formState.b.rooms[i].auto = true; refresh('rooms'); }; });
      b.room = A.roomTotal(b);
    }

    /* ---- food (Breakfast / Lunch / Dinner per day) and services per day ---- */
    function lineFor(day, meal) { return (formState.b.charges || []).filter(function (c) { return c.type === 'Food' && !c.kind && num(c.day) === day && c.meal === meal; })[0]; }
    function dayLines(day) { return (formState.b.charges || []).filter(function (c) { return num(c.day) === day; }); }
    function dayTotal(day) { return A.sum(dayLines(day), function (c) { return c.amount; }); }
    function fmtDay(d) { var x = A.dayDate(formState.b, d); return 'Day ' + d + (x ? ' · ' + A.fmtLong(x) : ''); }
    function svcOpts(sel) { var list = (S().services || []).map(function (v) { return v.name; }).filter(Boolean); if (sel && list.indexOf(sel) < 0) list.push(sel); return options(list.concat(['__other']), sel || '', function (x) { return x === '__other' ? 'Other (type the name)…' : x; }); }
    var openDays = {};
    function drawDays() {
      var b = formState.b, D = A.stayDays(b);
      b.charges = b.charges || [];
      /* lines for days that are no longer in the stay */
      var gone = b.charges.filter(function (c) { return num(c.day) > D; });
      if (gone.length) { b.charges = b.charges.filter(function (c) { return !(num(c.day) > D); }); toast(gone.length + ' food/service line' + (gone.length > 1 ? 's' : '') + ' removed: the stay is now ' + (D ? D + ' days' : 'without dates'), true); }
      $('#quickMeals').innerHTML = D ? '<span class="small" style="align-self:center">Tick for every day:</span>' + A.MEALS.map(function (m) { return '<button type="button" class="btn sm" data-allmeal="' + m + '">' + m + '</button>'; }).join('') : '';
      if (!D) { $('#daysBox').innerHTML = '<p class="small">Choose check-in and check-out to get day-wise food and services.</p>'; }
      else {
        var html = '';
        for (var d = 1; d <= D; d++) {
          var tot = dayTotal(d);
          html += '<details class="day" data-day="' + d + '"' + (openDays[d] ? ' open' : '') + '><summary><span>' + esc(fmtDay(d)) + '</span><b data-dtot="' + d + '">' + (tot ? inr(tot) : '—') + '</b></summary>';
          html += A.MEALS.map(function (m) {
            var c = lineFor(d, m), rate = mealRate(m);
            return '<div class="meal"><label class="chk"><input type="checkbox" data-meal="' + m + '" data-d="' + d + '"' + (c ? ' checked' : '') + '> ' + m + '</label>' +
              '<input type="number" inputmode="numeric" min="0" data-mq="' + m + '" data-d="' + d + '" value="' + (c ? esc(c.qty) : '') + '" placeholder="pax" aria-label="' + m + ' persons, day ' + d + '"' + (c ? '' : ' disabled') + '>' +
              '<input type="number" inputmode="decimal" min="0" step="any" data-ma="' + m + '" data-d="' + d + '" value="' + (c ? esc(c.amount) : '') + '" placeholder="₹" aria-label="' + m + ' amount, day ' + d + '"' + (c ? '' : ' disabled') + '>' +
              '<small>' + (rate ? '@ ' + inr(rate) + '/person' : 'Set the rate in Settings') + '</small></div>';
          }).join('');
          var items = (b.charges || []).filter(function (c) { return c.kind === 'item' && num(c.day) === d; });
          if (items.length) html += '<div class="fsnote' + (items.some(function (c) { return (c.flags || []).length; }) ? ' bad' : '') + '">Menu items / bill: ' + items.length + ' line' + (items.length > 1 ? 's' : '') + ', ' + inr(A.sum(items, function (c) { return c.amount; })) + ' — edit them on the Food & services page after saving.</div>';
          var sv = (b.charges || []).map(function (c, i) { return { c: c, i: i }; }).filter(function (x) { return x.c.type !== 'Food' && !x.c.kind && num(x.c.day) === d; });
          html += sv.map(function (x) {
            var known = (S().services || []).some(function (v) { return v.name === x.c.name; });
            var sel = x.c.custom || (!known && x.c.name) ? '__other' : (x.c.name || ((S().services || [])[0] || {}).name || '__other');
            return '<div class="svc"><select data-sn="' + x.i + '" aria-label="Service">' + svcOpts(sel) + '</select>' +
              '<input data-sq="' + x.i + '" type="number" inputmode="numeric" min="0" value="' + esc(x.c.qty) + '" placeholder="qty" aria-label="Quantity">' +
              '<input data-sa="' + x.i + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(x.c.amount) + '" placeholder="₹" aria-label="Amount">' +
              '<button type="button" class="x" data-rmsvc="' + x.i + '" aria-label="Remove service">−</button>' +
              (sel === '__other' ? '<input data-sx="' + x.i + '" value="' + esc(x.c.name || '') + '" placeholder="What for, e.g. guided trek" aria-label="Service name">' : '') + '</div>';
          }).join('');
          html += '<div class="actions"><button type="button" class="btn sm" data-addsvc="' + d + '">' + icon('plus') + 'Service on day ' + d + '</button></div></details>';
        }
        $('#daysBox').innerHTML = html;
      }
      bindDays();
    }
    function setLineAmount(c) { if (!c.amtManual) c.amount = r2(num(c.qty) * num(c.rate)); }
    function dayTotals() { $$('[data-dtot]').forEach(function (el) { var t = dayTotal(+el.dataset.dtot); el.textContent = t ? inr(t) : '—'; }); }
    function bindDays() {
      var b = formState.b;
      $$('#daysBox details.day').forEach(function (dt) { dt.addEventListener('toggle', function () { openDays[dt.dataset.day] = dt.open; }); });
      $$('[data-meal]').forEach(function (el) {
        el.onchange = function () {
          var d = +el.dataset.d, m = el.dataset.meal, c = lineFor(d, m);
          if (el.checked && !c) { c = { type: 'Food', day: d, meal: m, name: m, qty: guestCount(readForm()), rate: mealRate(m), amount: 0, qtyAuto: true }; setLineAmount(c); b.charges.push(c); }
          if (!el.checked && c) b.charges.splice(b.charges.indexOf(c), 1);
          openDays[d] = true; drawDays(); refresh('charges');
        };
      });
      $$('[data-mq]').forEach(function (el) { el.oninput = function () { var c = lineFor(+el.dataset.d, el.dataset.mq); if (!c) return; c.qty = el.value; c.qtyAuto = false; setLineAmount(c); var a = $('[data-ma="' + el.dataset.mq + '"][data-d="' + el.dataset.d + '"]'); if (a) a.value = c.amount; dayTotals(); refresh('charges'); }; });
      $$('[data-ma]').forEach(function (el) { el.oninput = function () { var c = lineFor(+el.dataset.d, el.dataset.ma); if (!c) return; c.amount = el.value; c.amtManual = true; dayTotals(); refresh('charges'); }; });
      $$('[data-allmeal]').forEach(function (btn) {
        btn.onclick = function () {
          var m = btn.dataset.allmeal, D = A.stayDays(readForm()), n = guestCount(b);
          for (var d = 1; d <= D; d++) if (!lineFor(d, m)) { var c = { type: 'Food', day: d, meal: m, name: m, qty: n, rate: mealRate(m), amount: 0, qtyAuto: true }; setLineAmount(c); b.charges.push(c); }
          drawDays(); refresh('charges'); toast(m + ' ticked for all ' + D + ' days');
        };
      });
      $$('[data-addsvc]').forEach(function (btn) {
        btn.onclick = function () {
          var d = +btn.dataset.addsvc, first = (S().services || []).filter(function (v) { return v.name; })[0];
          var c = first ? { type: 'Other', day: d, name: first.name, qty: 1, rate: num(first.rate), amount: num(first.rate) } : { type: 'Other', day: d, name: '', custom: true, qty: 1, rate: 0, amount: '' };
          b.charges.push(c); openDays[d] = true; drawDays(); refresh('charges');
        };
      });
      $$('[data-sn]').forEach(function (el) {
        el.onchange = function () {
          var c = b.charges[+el.dataset.sn]; if (!c) return;
          if (el.value === '__other') { c.custom = true; c.name = ''; }
          else { c.custom = false; c.name = el.value; c.rate = serviceRate(el.value); c.amtManual = false; setLineAmount(c); }
          drawDays(); refresh('charges');
        };
      });
      $$('[data-sx]').forEach(function (el) { el.oninput = function () { var c = b.charges[+el.dataset.sx]; if (c) c.name = el.value.trim(); }; });
      $$('[data-sq]').forEach(function (el) { el.oninput = function () { var c = b.charges[+el.dataset.sq]; if (!c) return; c.qty = el.value; if (num(c.rate)) { setLineAmount(c); var a = $('[data-sa="' + el.dataset.sq + '"]'); if (a) a.value = c.amount; } dayTotals(); refresh('charges'); }; });
      $$('[data-sa]').forEach(function (el) { el.oninput = function () { var c = b.charges[+el.dataset.sa]; if (!c) return; c.amount = el.value; c.amtManual = true; dayTotals(); refresh('charges'); }; });
      $$('[data-rmsvc]').forEach(function (x) { x.onclick = function () { b.charges.splice(+x.dataset.rmsvc, 1); drawDays(); refresh('charges'); }; });
    }
    /* Older-style lines (no day): kept for whole-stay extras and for bookings made before version 1.7. */
    function drawCharges() {
      var b = formState.b;
      var list = (b.charges || []).map(function (c, i) { return { c: c, i: i }; }).filter(function (x) { return !(num(x.c.day) > 0) && !x.c.kind; });
      $('#chargesBox').innerHTML = list.map(function (x) {
        var c = x.c, i = x.i;
        return '<div class="chargeline"><select data-ck="type" data-ci="' + i + '" aria-label="Type">' + options([{ id: 'Food', name: 'Food' }, { id: 'Other', name: 'Other' }], c.type || 'Other') + '</select>' +
          '<input data-ck="name" data-ci="' + i + '" value="' + esc(c.name || '') + '" placeholder="' + (c.type === 'Food' ? 'Food & beverages' : 'Bonfire, pick-up…') + '" aria-label="What for">' +
          '<input data-ck="amount" data-ci="' + i + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.amount) + '" placeholder="₹" aria-label="Amount">' +
          '<button type="button" class="x" data-rmcharge="' + i + '" aria-label="Remove line">−</button></div>';
      }).join('') || '<p class="small">None.</p>';
      $$('[data-ck]').forEach(function (el) {
        el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { var c = formState.b.charges[+el.dataset.ci]; if (!c) return; c[el.dataset.ck] = el.dataset.ck === 'name' ? el.value.trim() : el.value; refresh('charges'); });
      });
      $$('[data-rmcharge]').forEach(function (x) { x.onclick = function () { formState.b.charges.splice(+x.dataset.rmcharge, 1); drawCharges(); refresh('charges'); }; });
    }
    $('#addCharge').onclick = function () { formState.b.charges.push({ type: 'Other', name: '', amount: '' }); drawCharges(); var ls = $$('#chargesBox [data-ck="name"]'); if (ls.length) ls[ls.length - 1].focus(); };
    drawCharges();
    function drawPays() {
      var box = $('#paysBox'); if (!box) return;
      formState.pays = formState.pays || [];
      box.innerHTML = formState.pays.map(function (p, i) {
        return '<div class="payline"><input data-pk="amount" type="number" inputmode="decimal" min="0" step="any" value="' + esc(p.amount) + '" placeholder="₹ amount" aria-label="Amount">' +
          '<select data-pk="method" aria-label="Method">' + options(A.METHODS.filter(function (m) { return m !== 'Not recorded'; }), p.method || 'UPI') + '</select>' +
          '<input data-pk="date" type="date" value="' + esc(p.date || today()) + '" aria-label="Date">' +
          '<input data-pk="ref" value="' + esc(p.ref || '') + '" placeholder="UPI / card ref" aria-label="Reference">' +
          '<button type="button" class="x" data-rmpay="' + i + '" aria-label="Remove payment">−</button></div>';
      }).join('');
      $$('[data-rmpay]').forEach(function (x) { x.onclick = function () { readForm(); formState.pays.splice(+x.dataset.rmpay, 1); drawPays(); }; });
    }
    var ap = $('#addPay'); if (ap) ap.onclick = function () { readForm(); formState.pays.push({ amount: '', method: 'UPI', date: today(), ref: '' }); drawPays(); };
    drawPays();
    function freeIds(b) { return roomsForPid(formState.pid).map(function (r) { return r.id; }).filter(function (id) { return A.roomIds(b).indexOf(id) < 0; }); }
    $('#addRoom').onclick = function () {
      var b = readForm(), free = freeIds(b);
      if (!free.length) return toast(formState.pid && !roomsForPid(formState.pid).length ? 'No rooms in ' + PR.label(S(), formState.pid) + ' yet.' : 'Every room is already on this booking.', true);
      b.rooms.push({ roomId: free[0], charge: '', auto: true }); drawRooms(); refresh('rooms');
    };
    drawRooms();
    var lastDays = null, lastGuests = null;
    function refresh(changedName) {
      var b = readForm(), s = S();
      priceRooms();
      var D = A.stayDays(b);
      if (D !== lastDays) { lastDays = D; drawDays(); }
      /* guests changed: meal lines that still use the guest count follow it */
      var gc = guestCount(b);
      if (lastGuests !== null && gc !== lastGuests) { (b.charges || []).forEach(function (c) { if (c.type === 'Food' && c.qtyAuto) { c.qty = gc; setLineAmount(c); } }); drawDays(); }
      lastGuests = gc;
      A.applyCharges(b);
      f.elements.roomTotalView.value = inr(A.roomTotal(b)) + (A.stayLabel(b) ? ' (' + A.stayLabel(b) + ')' : '');
      f.elements.extrasView.value = inr(r2(num(b.food) + num(b.additional)));
      if (changedName === 'gstRoomRate') b.gstRateManual = true;
      if (b.gstOn && !b.gstRateManual && changedName !== 'gstRoomRate') {
        var rates = A.autoRoomRates(b, s);
        b.rooms.forEach(function (r) { r.gstRate = rates[r.roomId]; });
        var auto = A.autoRoomGstRate(b, s);
        b.gstRoomRate = auto; f.elements.gstRoomRate.value = auto;
        var mixed = b.rooms.some(function (r) { return r.gstRate !== b.rooms[0].gstRate; });
        var hint = $('#gstbox .fld small');
        if (hint) hint.textContent = mixed ? 'Per room: ' + b.rooms.filter(function (r) { return r.roomId; }).map(function (r) { return roomName(r.roomId) + ' ' + r.gstRate + '%'; }).join(', ') : 'Auto: ≤ ₹' + s.gstThreshold + '/night per room → ' + s.gstRoomLow + '%, above → ' + s.gstRoomHigh + '%';
      }
      if (b.gstRateManual) b.rooms.forEach(function (r) { delete r.gstRate; });
      if (changedName === 'gstRoomRate') b.gstRateManual = true;
      $('#gstbox').classList.toggle('hide', !b.gstOn);
      var gw = $('#gstwarn'); if (gw) gw.innerHTML = S().gstOn && !b.gstOn && A.isActive(b) ? '<div class="warn"><b>GST is off on this bill.</b> You are GST-registered: a room above ₹1,000/night normally carries GST. Only switch it off if your CA has told you to.</div>' : '';
      $('#cancelbox').classList.toggle('hide', b.status !== 'Cancelled');
      var cs = f.elements.couponSel.value; $('#couponCustom').classList.toggle('hide', cs !== 'pct' && cs !== 'amt');
      if (changedName === 'couponSel') { var lab = $('#couponCustom .fld > span'); if (lab) lab.textContent = cs === 'amt' ? 'Coupon amount ₹' : 'Coupon %'; if (!cs) f.elements.couponCode.value = ''; }
      var n = A.nights(b.checkIn, b.checkOut);
      $('#nights').textContent = n > 0 ? A.stayLabel(b) + ' · ' + (n + 1) + ' days, ' + n + ' night' + (n > 1 ? 's' : '') : (A.isDate(b.checkIn) && A.isDate(b.checkOut) ? 'Check-out must be after check-in' : 'Dates not set yet');
      var c = calc(b);
      var paidNow = formState.isNew ? A.sum((formState.pays || []).filter(function (p) { return num(p.amount) > 0; }), function (p) { return p.amount; }) : c.received;
      var wu = unitOf(b), wshow = !!wu && (b.status === 'Confirmed' || b.status === 'Checked In');
      $('#wholebox').classList.toggle('hide', !wshow);
      if (wshow) {
        $('#wholeq').textContent = 'Close the ' + wu.name + ' on these nights?';
        var pk = peakNights(b.checkIn, b.checkOut);
        $('#wholehint').innerHTML = pk.length && paidNow <= 0 ? '<b>Peak day' + (pk.length > 1 ? 's' : '') + ' (' + pk.map(fmtShort).join(', ') + ') and nothing paid yet:</b> keeping it open is suggested. If the ' + esc(wu.name) + ' sells, cancel or move this booking.' : 'If you keep it open, the ' + esc(wu.name) + ' can still be booked in the app and on the platforms for these nights.';
      }
      $('#sumbar').innerHTML = '<div><small>' + (n > 0 ? n + ' night' + (n > 1 ? 's' : '') + ' · ' : '') + esc(roomsLabel(b)) + '</small><b>' + inr(b.status === 'Cancelled' ? c.cancelFee : c.total) + '</b>' +
        '<small>' + (paidNow > 0 ? 'Paid ' + inr(paidNow) + ' · due ' + inr(Math.max(0, r2((b.status === 'Cancelled' ? c.cancelFee : c.total) - paidNow))) : 'No payment yet') + '</small></div><button type="submit" class="btn primary">Save</button>';
      $('#calcbox').innerHTML = (b.status === 'Cancelled' ? row('Cancellation fee', inr(c.cancelFee)) : billRows(b, c)) +
        row('Total bill', inr(c.total), 'strong') +
        row('Commission (your expense)', inr(c.commission), 'muted') + row('Net after commission (excl. GST)', inr(c.net), 'muted');
      var ov = A.overlaps(data.bookings, b, S());
      /* Only redraw the warning when its text changes: redrawing while the guest taps the box (a blur on another field
         fires "change") destroyed the checkbox under the finger, so the tick never landed. */
      var ovMsg = ov.length && b.status !== 'Cancelled' ? 'o:' + A.roomIds(b).join() + b.checkIn + b.checkOut + ov.map(function (o) { return o.id + o.status + o.checkIn + o.checkOut + o.updatedAt + forcedPair(b, o); }).join('|') : '';
      var xo = A.isActive(b) ? A.extOverlaps(liveExt(), b, S(), data.bookings).filter(function (x) { return !A.isOwnEcho(x, b); }) : [];
      if (!ov.length && xo.length) ovMsg = 'x:' + xo.map(function (x) { return A.otaName(x.p) + ' has ' + roomName(x.u) + ' blocked ' + fmtShort(x.s) + '–' + fmtShort(x.e); }).join('; ');
      var ovBox = $('#overlap');
      if (ovBox.dataset.msg !== ovMsg && /^x:/.test(ovMsg)) { ovBox.dataset.msg = ovMsg; ovBox.innerHTML = '<div class="warn"><b>Dates blocked on another platform.</b> ' + esc(ovMsg.slice(2)) + '. If this is that same booking, save it with the matching source. Otherwise these nights may already be sold.</div>'; }
      else if (ovBox.dataset.msg !== ovMsg) {
        var wasTicked = (($('#override') || {}).checked), wasWhy = (($('#forceWhy') || {}).value) || '';
        ovBox.dataset.msg = ovMsg;
        ovBox.innerHTML = ovMsg ? ovHtml(b, ov, wasTicked, wasWhy) : '';
      }
    }
    f.addEventListener('input', function (ev) { if (!ev.target.closest('#overlap') && !ev.target.closest('#daysBox') && !ev.target.closest('#chargesBox')) refresh(ev.target.name); });
    f.addEventListener('change', function (ev) { if (!ev.target.closest('#overlap') && !ev.target.closest('#daysBox') && !ev.target.closest('#chargesBox')) refresh(ev.target.name); });
    $('#overlap').addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      var now = nowISO(), o, ovBox = $('#overlap');
      if (t.dataset.ovkeep) { o = booking(t.dataset.ovkeep); if (o && setWhole(o, false)) { ovBox.dataset.msg = '#'; refresh(); save().then(function () { toast('4BHK open for ' + (o.no || gname(o)) + '’s nights'); }); } return; }
      if (t.dataset.ovmove) { var mb = $('#ovm-' + t.dataset.ovmove); if (mb) mb.classList.toggle('hide'); return; }
      if (t.dataset.ovcancel) {
        o = booking(t.dataset.ovcancel); if (!o) return;
        if (calc(o).received > 0) return toast('This booking has a payment. Open it to cancel and refund.', true);
        var why = prompt('Cancel ' + (o.no || '') + ' ' + gname(o) + ' (' + roomsLabel(o) + ', ' + fmtShort(o.checkIn) + '–' + fmtShort(o.checkOut) + ')?\nNothing was paid. It stays in the list as Cancelled.\n\nReason (required):');
        if (why == null) return; if (!String(why).trim()) return toast('Please give a reason. Nothing was changed.', true);
        o.status = 'Cancelled'; o.cancelledOn = today(); o.cancelFee = 0; o.cancelCommission = 0; o.cancelReason = why.trim();
        o.changeLog = (o.changeLog || []).concat([{ at: now, what: 'cancelled', reason: why.trim() }]); o.updatedAt = now;
        ovBox.dataset.msg = '#'; refresh();
        save().then(function () { toast((o.no || 'Booking') + ' cancelled — those nights are free' + (o.source !== 'Direct Booking' ? '. Also cancel it on ' + o.source : '')); });
        return;
      }
      if (t.dataset.ovmovego) {
        o = booking(t.dataset.ovmovego); if (!o) return;
        if (invoiceLocked(o)) return toast('Invoice ' + o.invoiceNo + ' is issued for that stay. Open it → Revise invoice first.', true);
        var ci = ($('#ovci-' + o.id) || {}).value, co = ($('#ovco-' + o.id) || {}).value;
        if (!A.isDate(ci) || !A.isDate(co) || co <= ci) return toast('Choose a check-out after the check-in.', true);
        var moved = JSON.parse(JSON.stringify(o)); moved.checkIn = ci; moved.checkOut = co;
        var cur = readForm(), pool = data.bookings.filter(function (x) { return x.id !== cur.id; }).concat(A.isActive(cur) ? [JSON.parse(JSON.stringify(cur))] : []);
        var clash = A.overlaps(pool, moved, S()).filter(function (x) { return !forcedPair(moved, x); });
        if (clash.length) return toast('Not moved: ' + roomsLabel(o) + ' is taken on those dates by ' + clash.map(function (x) { return gname(x) + ' (' + fmtShort(x.checkIn) + '–' + fmtShort(x.checkOut) + ')'; }).join(', '), true);
        var oldN = A.nights(o.checkIn, o.checkOut), newN = A.nights(ci, co), note = '';
        o.changeLog = (o.changeLog || []).concat([{ at: now, what: 'dates', from: fmtShort(o.checkIn) + '–' + fmtShort(o.checkOut), to: fmtShort(ci) + '–' + fmtShort(co) }]);
        o.checkIn = ci; o.checkOut = co;
        if (newN !== oldN) {
          (o.rooms || []).forEach(function (r) { if (r.auto === true && r.roomId) r.charge = r2(autoRoomTotal(r.roomId, ci, co, o.source)); });
          if ((o.rooms || []).length) o.room = A.roomTotal(o);
          if (!(o.rooms || []).length || (o.rooms || []).some(function (r) { return r.auto !== true; })) note = ' Nights changed: check its room charge.';
        }
        o.updatedAt = now; ovBox.dataset.msg = '#'; refresh();
        save().then(function () { toast((o.no || 'Booking') + ' moved to ' + fmtShort(ci) + '–' + fmtShort(co) + '.' + note + (o.source !== 'Direct Booking' ? ' Also change it on ' + o.source + '.' : '')); });
      }
    });
    $('#ratecard').onclick = function () {
      var b = readForm(), missing = [];
      b.rooms.forEach(function (r) { if (!r.roomId) return; var v = autoCharge(r, b); r.auto = true; if (!v) missing.push(roomName(r.roomId)); });
      refresh('rooms');
      toast(A.nights(b.checkIn, b.checkOut) < 1 ? 'Choose check-in and check-out first.' : missing.length ? 'No tariff set for ' + missing.join(', ') + ' (Settings → Rooms)' : 'Room charges from tariff: ' + inr(A.roomTotal(b)), !!missing.length || A.nights(b.checkIn, b.checkOut) < 1);
    };
    refresh();
    f.onsubmit = function (ev) {
      ev.preventDefault();
      var b = readForm(), errs = A.validateBooking(b, S());
      var ov = A.overlaps(data.bookings, b, S());
      if (unitOf(b) && (b.status === 'Confirmed' || b.status === 'Checked In') && b.holdWhole === undefined) errs.holdWhole = 'Choose: close the 4BHK on these nights, or keep it open.';
      var ovSoft = ov.filter(function (o) { return !forcedPair(b, o) && keepOpenOver(b, o); });
      var ovHard = ov.filter(function (o) { return !forcedPair(b, o) && !keepOpenOver(b, o); }), forceNow = null;
      if (ovHard.length && A.isActive(b)) {
        var canF = ovHard.every(function (o) { return wholeHouseOver(b, o); }), tk = $('#override'), fwhy = String((($('#forceWhy') || {}).value) || '').trim();
        if (canF && tk && tk.checked && fwhy) forceNow = { at: nowISO(), reason: fwhy, over: ovHard.map(function (o) { return o.id; }), nos: ovHard.map(function (o) { return o.no || gname(o); }) };
        else errs.override = canF && tk && tk.checked ? 'Give a reason for opening the 4BHK.' : canF ? 'A room of the 4BHK is booked on these dates. Cancel or move that booking, or tick "Open the 4BHK anyway" and give a reason.' : 'Room already booked for these dates (the 4BHK counts as all its rooms). Change the dates or room, or cancel / move the other booking.';
      }
      formState.errors = errs;
      var keys = Object.keys(errs);
      $$('.err', f).forEach(function (x) { x.remove(); });
      keys.forEach(function (k) {
        var el = f.elements[k];
        var box = el && el.closest && el.closest('.fld');
        if (box) { var em = document.createElement('em'); em.className = 'err'; em.textContent = errs[k]; box.appendChild(em); }
      });
      if (keys.length) {
        $('#errsum').innerHTML = '<div class="warn">Please fix: ' + keys.map(function (k) { return esc(errs[k]); }).join(' ') + '</div>';
        if (keys[0] === 'holdWhole') { $('#wholebox').scrollIntoView({ block: 'center' }); return; }
        var first = f.elements[keys[0]]; if (keys[0] !== 'override' && first && first.focus) first.focus(); else (keys[0] === 'override' ? $('#overlap') : $('#errsum')).scrollIntoView({ block: 'center' });
        return;
      }
      if (forceNow && !confirm('Open the 4BHK over ' + forceNow.nos.join(', ') + '?\n\nThat booking stays active, so those nights will have two stays. Press OK only if you will sort out the room guest.')) return;
      if (forceNow) b.forceOpen = (b.forceOpen || []).concat([forceNow]);
      if (ovSoft.length && A.isActive(b)) {
        if (!confirm('These nights also have ' + ovSoft.map(function (o) { return (o.no || '') + ' ' + gname(o) + ' (' + roomsLabel(o) + ', ' + (calc(o).received > 0 ? 'paid ' + inr(calc(o).received) : 'nothing paid') + ')'; }).join(', ') + ', which kept the 4BHK open.\n\nSave the 4BHK anyway? Then cancel or move that booking, or you will have two stays.')) return;
        b.forceOpen = (b.forceOpen || []).concat([{ at: nowISO(), reason: 'Room booking had kept the 4BHK open', auto: true, over: ovSoft.map(function (o) { return o.id; }), nos: ovSoft.map(function (o) { return o.no || gname(o); }) }]);
      }
      var xo2 = A.isActive(b) ? A.extOverlaps(liveExt(), b, S(), data.bookings).filter(function (x) { return !A.isOwnEcho(x, b); }) : [];
      if (xo2.length && !confirm('These nights are blocked on ' + xo2.map(function (x) { return A.otaName(x.p) + ' (' + roomName(x.u) + ', ' + fmtShort(x.s) + '–' + fmtShort(x.e) + ')'; }).join(', ') + '.\n\nPress OK only if this is that same booking or you have checked the platform. Press Cancel to change the dates or room.')) return;
      if (S().gstOn && !b.gstOn && A.isActive(b) && A.nights(b.checkIn, b.checkOut) > 0 && A.roomTotal(b) / A.nights(b.checkIn, b.checkOut) > 1000 &&
          !confirm('Save this bill WITHOUT GST?\n\nYou are GST-registered and the room is above ₹1,000 per night. Only continue if your CA has confirmed no GST applies.')) return;
      ['adults', 'children'].forEach(function (k) { b[k] = Math.max(0, Math.round(num(b[k]))); });
      /* keep only food / service lines with something on them */
      b.charges = (b.charges || []).filter(function (c) { return num(c.day) > 0 || num(c.amount) || String(c.name || '').trim(); })
        .map(function (c) { var o = JSON.parse(JSON.stringify(c)); o.amount = r2(o.amount); if (o.qty !== undefined && o.qty !== '') o.qty = r2(o.qty); if (o.rate !== undefined) o.rate = r2(o.rate); if (o.type !== 'Food' && !String(o.name || '').trim()) o.name = 'Other services'; return o; });
      A.applyCharges(b);
      ['room', 'food', 'additional', 'discount', 'commission', 'gstRoomRate', 'gstFoodRate', 'gstOtherRate', 'cancelFee', 'cancelCommission'].forEach(function (k) { b[k] = r2(b[k]); });
      if (b.couponType) b.couponValue = r2(b.couponValue);
      b.updatedAt = nowISO();
      if (b.status === 'Cancelled' && !b.cancelledOn) b.cancelledOn = today();
      if (b.status !== 'Cancelled') b.cancelledOn = '';
      b.rooms = b.rooms.filter(function (r) { return r.roomId; });
      b.rooms.forEach(function (r) { r.charge = r2(r.charge); if (r.auto !== true) delete r.auto; });
      b.room = A.roomTotal(b); b.roomId = (b.rooms[0] || {}).roomId || '';
      if (!formState.isNew) {
        var orig0 = booking(b.id);
        if (orig0 && invoiceLocked(orig0) && moneyKey(orig0) !== moneyKey(b)) {
          $('#errsum').innerHTML = '<div class="warn">Invoice ' + esc(orig0.invoiceNo) + ' is issued, so the bill cannot change here. Nothing was saved. Open the booking → Revise invoice, give the reason, then edit.</div>';
          $('#errsum').scrollIntoView({ block: 'center' }); return;
        }
      }
      syncPrimaryGuest(b);
      var pays = (formState.pays || []).filter(function (p) { return num(p.amount) > 0; });
      if (formState.isNew) {
        b.id = uid(); b.createdAt = nowISO(); b.fbToken = token(); data.bookings.push(b);
        b.no = A.nextBookingNo(data, b.checkIn, S().bookingPrefix);
        if (b.queryId) { var lq = query(b.queryId); if (lq) { lq.status = 'Closed'; lq.outcome = 'Booked'; lq.bookingId = b.id; lq.closedAt = lq.closedAt || nowISO(); lq.updatedAt = nowISO(); } }
        pays.forEach(function (p) { data.payments.push({ id: uid(), bookingId: b.id, type: 'payment', amount: r2(p.amount), date: A.isDate(p.date) ? p.date : today(), method: p.method, ref: p.ref, createdAt: nowISO(), updatedAt: nowISO() }); });
      } else {
        var i = data.bookings.findIndex(function (x) { return x.id === b.id; });
        /* photos added or uploaded while this form was open stay on the booking */
        if (i >= 0) { A.keepDocs(b, data.bookings[i]); data.bookings[i] = b; } else data.bookings.push(b);
      }
      var isNewB = formState.isNew;
      (isNewB ? reuseEarlierId(b).catch(function () { return 0; }) : Promise.resolve(0)).then(function (nId) {
        return save().then(function () { toast('Booking saved' + (nId ? ' · ID photo' + (nId > 1 ? 's' : '') + ' copied from ' + (mainGuest(b).idFrom || 'earlier stay') : '') + (missingBits(b).length ? ' (still to add: ' + missingBits(b).join(', ') + ')' : '')); location.replace('#/guest/' + b.id); });
      });
    };
    var del = $('#del');
    if (del) del.onclick = function () { deleteBooking(formState.b.id); };
  }
  function fsCard(b, c) {
    var BL = A.billLines(b), nf = A.flaggedLines(b).length + (b.bills || []).filter(function (x) { return (x.flags || []).length; }).length;
    return '<div class="card' + (nf ? ' alertcard' : '') + '"><h3>Food & services</h3>' + (nf ? '<p class="small" style="color:var(--red)">' + nf + ' item' + (nf > 1 ? 's' : '') + ' from a bill photo to check</p>' : '') +
      (BL.food.length || BL.other.length ? row('Food', inr(c.food)) + row('Services', inr(c.additional)) + (num(c.extrasDiscount) ? row('Food & services discount', '−' + inr(c.extrasDiscount)) : '') : '<p class="small">Nothing yet. Add items by hand or from a photo of the bill.</p>') +
      '<div class="actions"><a class="btn primary" href="#/fs/' + b.id + '">Open food & services</a><a class="btn" href="#/bill/' + b.id + '/statement">Statement for guest</a></div></div>';
  }
  /* Bill rows used on the form and the booking page: rooms with 4D/3N, food per day, services per head and day. */
  function billRows(b, c) {
    var st = A.stayLabel(b), BL = A.billLines(b), out = '';
    if (c.roomParts && c.roomParts.length > 1) out += c.roomParts.map(function (p) { return row('Room — ' + roomName(p.roomId) + (st ? ' (' + st + ')' : ''), inr(p.charge)); }).join('');
    else out += row('Room charges' + (st ? ' (' + st + ')' : ''), inr(c.room));
    out += row('Food charges', inr(c.food)) + BL.food.map(function (x) { return row(x.name + (x.date ? ' · ' + fmtShort(x.date) : ''), inr(x.amount), 'sub'); }).join('');
    out += row('Additional', inr(c.additional)) + BL.other.map(function (x) { return row(x.name + (x.date ? ' · ' + fmtShort(x.date) : ''), inr(x.amount), 'sub'); }).join('');
    out += row('Discount', '−' + inr(r2(c.discount - num(c.extrasDiscount)))) + (num(c.extrasDiscount) ? row('Food & services discount', '−' + inr(c.extrasDiscount)) : '') + (c.coupon ? row('Coupon ' + c.couponLabel, '−' + inr(c.coupon)) : '');
    out += row('Taxable value', inr(c.taxable));
    if (b.gstOn) out += gstByRate(c).map(function (x) { return row('GST rooms @ ' + x.rate + '%', inr(x.gst)); }).join('') + (c.gstFood ? row('GST food @ ' + b.gstFoodRate + '%', inr(c.gstFood)) : '') + (c.gstOther ? row('GST other @ ' + b.gstOtherRate + '%', inr(c.gstOther)) : '');
    return out;
  }
  function deleteBooking(id) {
    var b = booking(id);
    var np = data.payments.filter(function (p) { return p.bookingId === id; }).length;
    if (np || b.invoiceNo || b.status === 'Checked In' || b.status === 'Checked Out') {
      return toast('This booking has ' + (b.invoiceNo ? 'an invoice' : np ? 'payments' : 'a stay') + ' recorded, so it cannot be deleted. Set its status to Cancelled instead — the record is kept for your accounts.', true);
    }
    if (!confirm('Delete the booking for ' + b.guestName + '?' + (np ? ' Its ' + np + ' payment record(s) will be deleted too.' : '') + ' This cannot be undone. (Tip: use status "Cancelled" instead if you want to keep a record.)')) return;
    data.bookings = data.bookings.filter(function (x) { return x.id !== id; });
    data.payments = data.payments.filter(function (p) { return p.bookingId !== id; });
    save().then(function () { toast('Booking deleted'); location.replace('#/bookings'); });
  }

  /* ---------- GUEST RECORDS (search all bookings) ---------- */
  var listFilter = { q: '', status: 'All', source: 'All' };
  routes.bookings = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    var s = S();
    var html = '<div class="searchbar"><input id="q" type="search" placeholder="Search name, phone, room, date…" value="' + esc(listFilter.q) + '"></div>' +
      '<div class="chips" id="stchips">' + ['All'].concat(A.STATUSES).map(function (x) { return '<button class="chip' + (listFilter.status === x ? ' on' : '') + '" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' +
      '<select id="srcf" class="inline">' + options(['All'].concat(s.sources), listFilter.source, function (x) { return x === 'All' ? 'All platforms' : x; }) + '</select>' +
      '<a class="cta small" href="#/new">' + icon('plus') + 'Add New Booking</a>' + (canRoute('guestsearch') ? '<a class="btn sm" href="#/guestsearch">' + icon('search') + 'Search guests (incl. people with them)</a>' : '') + '<div id="list"></div>';
    return {
      title: 'Guest records', html: html, tab: 'bookings', after: function () {
        function draw() {
          var q = listFilter.q.toLowerCase().trim();
          var list = data.bookings.filter(function (b) {
            if (listFilter.status !== 'All' && b.status !== listFilter.status) return false;
            if (listFilter.source !== 'All' && b.source !== listFilter.source) return false;
            if (!q) return true;
            var hay = [b.no, b.guestName, b.phone, roomsLabel(b), b.source, A.guestsOf(b).map(function (g) { return g.name + ' ' + (g.idNumber || '') + ' ' + (g.passportNo || ''); }).join(' '), b.checkIn, b.checkOut, fmtDate(b.checkIn), b.country, b.notes].join(' ').toLowerCase();
            return hay.indexOf(q) >= 0;
          }).sort(function (a, b) { return a.checkIn < b.checkIn ? 1 : -1; });
          /* 2.2.0: newest 50 first; "Show more" adds 50 at a time (drawing all cards made the list slow) */
          var shown = list.slice(0, listFilter.limit || 50);
          $('#list').innerHTML = '<div class="count">' + list.length + ' booking' + (list.length === 1 ? '' : 's') + (shown.length < list.length ? ' · showing ' + shown.length : '') + '</div>' +
            (list.length ? shown.map(function (b) { return bookingCard(b, { phone: true }); }).join('') + (shown.length < list.length ? '<button class="btn" id="more50">Show ' + Math.min(50, list.length - shown.length) + ' more</button>' : '') : empty(data.bookings.length ? 'No bookings match your search.' : 'No bookings yet. Add your first one.', '<a class="btn primary" href="#/new">Add booking</a>'));
        }
        var qT; $('#q').oninput = function () { var v = this.value; clearTimeout(qT); qT = setTimeout(function () { listFilter.q = v; listFilter.limit = 50; draw(); }, 180); };
        $('#list').addEventListener('click', function (e) { if (e.target && e.target.id === 'more50') { listFilter.limit = (listFilter.limit || 50) + 50; draw(); } });
        $('#srcf').onchange = function () { listFilter.source = this.value; draw(); };
        $$('#stchips .chip').forEach(function (c) { c.onclick = function () { listFilter.status = c.dataset.v; $$('#stchips .chip').forEach(function (x) { x.classList.toggle('on', x === c); }); draw(); }; });
        draw();
      }
    };
  };


  /* ---------- 2.5.1: SEARCH GUESTS — every person (main guest and everyone with them) by name or phone ---------- */
  var gsQ = '';
  function guestPhones(g, b) {
    var out = [g.phone].concat((g.phones || []).map(function (p) { return p && p.number; }));
    if (g.primary || g.legacy || A.guestsOf(b).length === 1) out.push(b.phone);
    return out.map(function (p) { return String(p || '').trim(); }).filter(function (p, i, a) { return p && a.indexOf(p) === i; });
  }
  /* Same person = same last-10 phone digits + same first name; without a phone, same full name. */
  function guestIndex(d) {
    var by = {}, list = [];
    (d.bookings || []).forEach(function (b) {
      A.guestsOf(b).forEach(function (g) {
        var nm = String(g.name || '').trim(); if (!nm) return;
        var ph = guestPhones(g, b), k10 = ph.map(last10).filter(Boolean)[0];
        var key = k10 ? k10 + '|' + nameKey(nm) : 'n|' + nm.toLowerCase().replace(/\s+/g, ' ');
        var p = by[key]; if (!p) { p = by[key] = { key: key, name: nm, phones: [], stays: [], last: '' }; list.push(p); }
        ph.forEach(function (x) { if (!p.phones.some(function (y) { return last10(y) && last10(y) === last10(x) || y === x; })) p.phones.push(x); });
        if (!p.stays.some(function (x) { return x.b.id === b.id; })) p.stays.push({ b: b, g: g });
        if (String(b.checkIn || '') >= p.last) { p.last = String(b.checkIn || ''); p.name = nm; }
      });
    });
    return list;
  }
  function guestSearch(d, q) {
    q = String(q || '').trim().toLowerCase(); if (q.length < 2) return [];
    var qd = q.replace(/[\s+()-]/g, ''), isNum = /^\d{3,}$/.test(qd), words = q.split(/\s+/);
    return guestIndex(d).filter(function (p) {
      if (isNum) return p.phones.some(function (x) { return String(x).replace(/\D/g, '').indexOf(qd.replace(/^0+/, '')) >= 0; });
      var n = p.name.toLowerCase(); return words.every(function (w) { return n.indexOf(w) >= 0; });
    }).sort(function (a, b) { return a.last < b.last ? 1 : -1; });
  }
  routes.guestsearch = function () {
    var d = view(), s = S(), multi = PR && props().length > 1 && !curProp();
    var html = '<div class="searchbar"><input id="gsq" type="search" placeholder="Guest name or phone number" autocomplete="off" value="' + esc(gsQ) + '"></div>' +
      '<p class="small">Finds every guest — the main guest and everyone who stayed with them — on all past and future bookings' + (curProp() ? ' of ' + esc(PR.label(s, curProp())) : '') + '.</p><div id="gsl"></div>';
    return {
      title: 'Search guests', tab: 'bookings', back: '#/bookings', html: html, after: function () {
        function stayLine(x, p) {
          var b = x.b, others = A.guestsOf(b).filter(function (g) { return g !== x.g && String(g.name || '').trim(); });
          return '<a class="gs-stay" href="#/guest/' + esc(b.id) + '"><div><b>' + esc(fmtDate(b.checkIn)) + ' → ' + esc(fmtDate(b.checkOut)) + '</b> <span class="pill">' + esc(b.status) + '</span><br>' +
            '<small>' + esc((b.no ? b.no + ' · ' : '') + roomsLabel(b) + (multi && A.roomIds(b).filter(Boolean).length ? ' · ' + PR.label(s, PR.roomPid(s, A.roomIds(b).filter(Boolean)[0])) : '')) +
            (x.g.primary || A.guestsOf(b).length === 1 ? '' : ' · with main guest ' + esc(b.guestName || '')) + '</small>' +
            (others.length ? '<br><small>With: ' + others.map(function (g) { return '<button type="button" class="linkbtn" data-gsq="' + esc(g.name) + '">' + esc(g.name) + '</button>'; }).join(', ') + '</small>' : '') +
            '</div>' + icon('chev-right', 'end') + '</a>';
        }
        function draw() {
          var q = gsQ.trim(), res = guestSearch(d, q), box = $('#gsl');
          if (q.length < 2) { box.innerHTML = empty('Type at least 2 letters of a name, or 3 digits of a phone number.'); return; }
          var shown = res.slice(0, 40);
          box.innerHTML = '<div class="count">' + res.length + ' guest' + (res.length === 1 ? '' : 's') + (shown.length < res.length ? ' · showing ' + shown.length + ' — type more to narrow' : '') + '</div>' +
            (res.length ? shown.map(function (p) {
              var tg = p.phones.length ? guestTags(p.phones[0]) : {}, stays = p.stays.slice().sort(function (a, b) { return String(a.b.checkIn) < String(b.b.checkIn) ? 1 : -1; });
              return '<div class="card gs-card"><div class="lvrow"><div><h3 style="margin:0">' + esc(p.name) + '</h3><small>' + (p.phones.length ? p.phones.map(function (x) { return '<a href="tel:' + esc(x.replace(/[^\d+]/g, '')) + '">' + esc(x) + '</a>'; }).join(' · ') : 'No phone saved') + '</small></div>' +
                '<div>' + (tg.premium ? '<span class="pp-tag">Premium</span>' : '') + (tg.repeat ? '<span class="pp-tag">Repeat</span>' : '') + '</div></div>' +
                '<p class="small" style="margin:6px 0">' + stays.length + ' booking' + (stays.length === 1 ? '' : 's') + '</p>' + stays.map(function (x) { return stayLine(x, p); }).join('') + '</div>';
            }).join('') : empty('No guest found for “' + q + '”.'));
          $$('#gsl [data-gsq]').forEach(function (bt) { bt.onclick = function (e) { e.preventDefault(); e.stopPropagation(); gsQ = bt.dataset.gsq; $('#gsq').value = gsQ; draw(); window.scrollTo(0, 0); }; });
        }
        var t; $('#gsq').oninput = function () { var v = this.value; clearTimeout(t); t = setTimeout(function () { gsQ = v; draw(); }, 180); };
        draw(); if (!gsQ) $('#gsq').focus();
      }
    };
  };

  /* ---------- GUEST DETAILS ---------- */
  routes.guest = function (id) {
    var b = booking(id);
    if (!b) return { title: 'Not found', html: empty('This booking no longer exists.'), back: '#/bookings', tab: 'bookings' };
    var c = calc(b), s = S(), t = today();
    var pays = A.paymentsFor(b, data.payments).sort(function (x, y) { return x.date < y.date ? -1 : 1; });
    var flag = A.paymentFlags(b, c, t);
    var actions = '';
    if (b.status === 'Confirmed') actions += '<button class="btn primary" data-st="Checked In">Check in</button>';
    if (b.status === 'Checked In') actions += '<button class="btn primary" data-st="Checked Out">Check out</button>';
    var msgs = whatsappTemplates(b, c);
    var hist = guestHistory(b.phone, b.id);
    var html = '<div class="card hero"><div class="bk-top"><b class="name">' + esc(gname(b)) + repeatTag(b) + '</b><span class="st ' + statusClass(b.status) + '">' + esc(b.status) + '</span></div>' +
      '<div class="bk-mid">' + esc(roomsLabel(b)) + ' · ' + (A.isDate(b.checkIn) ? fmtDate(b.checkIn) + ' → ' + fmtDate(b.checkOut) + (A.stayLabel(b) ? ' · ' + A.stayLabel(b) : '') : 'Dates not set') + '</div>' +
      '<div class="bk-mid">' + esc(b.no ? b.no + ' · ' : '') + esc(b.source) + ' · ' + b.adults + ' adult' + (b.adults == 1 ? '' : 's') + (num(b.children) ? ', ' + b.children + ' child' + (b.children == 1 ? '' : 'ren') : '') + '</div>' +
      (b.phone ? '<div class="bk-mid"><a href="tel:' + esc(b.phone) + '">' + icon('phone') + ' ' + esc(b.phone) + '</a></div>' : '') +
      '<div class="big3"><div><small>Total bill</small><b>' + inr(c.total) + '</b></div><div><small>Received</small><b>' + inr(c.received) + '</b></div><div><small>' + (c.outstanding < 0 ? 'Refund due' : 'Balance') + '</small><b class="' + (c.outstanding > 0 ? 'due' : '') + '">' + inr(Math.abs(c.outstanding)) + '</b></div></div>' +
      (flag ? '<div class="flag fl-' + flag + '">' + flagLabel(flag) + '</div>' : '') +
      (missingBits(b).length ? '<div class="flag fl-pending">Still to add: ' + esc(missingBits(b).join(', ')) + '</div>' : '') + '</div>' +
      '<div class="actions">' + actions + '<a class="btn" href="#/pay/' + b.id + '">Record payment</a>' + (role() === 'staff' ? '' : '<a class="btn" href="#/pay/' + b.id + '/refund">Record refund</a>') + '<a class="btn" href="#/edit/' + b.id + '">Edit</a></div>' +
      historyCard(hist, false) + welcomeCard(b) + (b._idHidden ? '<div class="alert grey">' + icon('lock') + 'ID details and ID photos show from the arrival day.</div>' : '') + guestsCard(b) + fsCard(b, c) +
      wholeHtml(b) +
      '<div class="card"><h3>Bill breakdown</h3>' +
      (A.isCancelled(b) ? row('Cancellation fee kept', inr(c.cancelFee)) : billRows(b, c)) +
      row('Total bill', inr(c.total), 'strong') + row('Received (payments − refunds)', inr(c.received)) + row(c.outstanding < 0 ? 'Refund due to guest' : 'Outstanding balance', inr(Math.abs(c.outstanding)), 'strong') +
      (role() === 'staff' ? '' : '<hr>' + row('Platform commission (your expense)', inr(c.commission), 'muted') + row('Net revenue after commission', inr(c.net), 'muted')) + '</div>' +
      '<div class="card"><h3>Payments</h3>' + (pays.filter(function (p) { return !p.reversalOf; }).length ? pays.filter(function (p) { return !p.reversalOf; }).map(function (p) {
        /* 2.2.0: a cancelled payment stays, crossed out; its reversal (same amount, minus) is kept beside it */
        return '<div class="pay' + (p.cancelled ? ' payx' : '') + '"><div><b>' + (p.type === 'refund' ? '−' : '') + inr(p.amount) + '</b> ' + esc(p.method) + (p.type === 'refund' ? ' <span class="tag">refund</span>' : '') + '<br><small>' + fmtDate(p.date) + (p.ref ? ' · ' + esc(p.ref) : '') +
          (p.cancelled ? '<br>Cancelled ' + fmtShort(String(p.cancelledAt || '').slice(0, 10)) + (p.cancelReason ? ': ' + esc(p.cancelReason) : '') + ' · reversed' : '') + '</small></div>' +
          (p.cancelled || role() === 'staff' ? '' : '<button class="btn sm" data-delpay="' + p.id + '">Cancel</button>') + '</div>';
      }).join('') : '<p class="small">No payments recorded yet.</p>') + '</div>' +
      (b.source !== 'Direct Booking' && role() !== 'staff' ? '<div class="card"><h3>Platform payout</h3><p class="small">If ' + esc(b.source) + ' collected money from the guest, record that as a payment with method "Online Platform". Then enter what actually reached your bank here.</p><div class="two">' +
        field('Payout received ₹', '<input id="po_amt" type="number" inputmode="decimal" step="any" value="' + esc(b.payoutReceived) + '">') +
        field('Payout date', '<input id="po_date" type="date" value="' + esc(b.payoutDate) + '">') + '</div>' +
        field('Payout reference', '<input id="po_ref" value="' + esc(b.payoutRef) + '">') + '<button class="btn" id="po_save">Save payout</button></div>' : '') +
      '<div class="card"><h3>Send & share</h3><div class="actions">' +
      (b.phone ? msgs.map(function (m) { return '<a class="btn wa" data-msg="' + m.key + '" target="_blank" rel="noopener" href="' + waLink(b.phone, m.text) + '">WhatsApp: ' + esc(m.label) + '</a>'; }).join('') : '<p class="small">Add a mobile number to send WhatsApp messages.</p>') +
      '<button class="btn" id="ics">Add arrival to calendar</button></div></div>' +
      '<div class="card"><h3>Confirmation & invoice</h3><div class="actions">' +
      '<button class="btn primary" data-doc="confirmation">Send confirmation (PDF)</button>' +
      (b.status === 'Checked Out' && !b.imported ? '<button class="btn primary" data-doc="invoice">Send invoice + review request (PDF)</button>' : '') +
      '<a class="btn" href="#/bill/' + b.id + '/confirmation">View confirmation</a>' + (b.status === 'Checked Out' ? '<a class="btn" href="#/bill/' + b.id + '/invoice">View invoice</a>' : '') + '</div>' +
      revisionHtml(b) + changeLogHtml(b) +
      '<p class="small">' + (b.imported ? 'Imported from your old sheet' + ((b.oldInvoices || []).length ? ' · old invoice ' + esc(b.oldInvoices.join(', ')) : '') + '. No new invoice is made for old stays.' :
        (b.status === 'Checked Out' ? 'Tax invoice ' + esc(b.invoiceNo || '(numbered at the next sync)') + ' is saved in the booking’s Drive folder.' : 'The tax invoice is made automatically when you mark the guest Checked Out, then one tap sends it with the review request.')) +
      ' Send opens your share menu with the PDF attached: choose WhatsApp, then the guest. Needs internet and Sheet sync.</p></div>' +
      (b.specialRequests || b.notes ? '<div class="card"><h3>Notes</h3>' + (b.specialRequests ? '<p><b>Requests:</b> ' + esc(b.specialRequests) + '</p>' : '') + (b.notes ? '<p><b>Internal:</b> ' + esc(b.notes) + '</p>' : '') + '</div>' : '') +
      (b.status === 'Checked Out' ? '<div class="card"><h3>Review & feedback</h3>' +
        '<div class="actions">' + (b.phone ? '<a class="btn wa primary" data-msg="review" target="_blank" rel="noopener" href="' + waLink(b.phone, reviewText(b)) + '">Send review request on WhatsApp</a>' +
          '<a class="btn" data-msg="review" href="sms:' + esc(smsNo(b.phone)) + (/iPhone|iPad/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(reviewText(b)) + '">Not on WhatsApp? Send SMS</a>' : '') +
          (b.email ? '<a class="btn" data-msg="review" href="mailto:' + esc(b.email) + '?subject=' + encodeURIComponent('Thank you for staying at ' + S().businessName) + '&body=' + encodeURIComponent(reviewText(b)) + '">Send by email</a>' : '') + '</div>' +
        '<p class="small">' + (b.source === 'Direct Booking' || !A.reviewLinks(S(), b.source).channel ? 'Direct booking: the message has your Google review link and the feedback form.' : 'The message has the ' + esc(b.source) + ' review link, your Google review link and the feedback form.') + '</p>' +
        row('WhatsApp review request', b.reviewWaAt ? 'Opened ' + fmtDate(b.reviewWaAt.slice(0, 10)) : 'Not sent yet') +
        (S().autoReviewEmail ? row('Automatic email', !b.email ? 'No guest email' : 'Sent by your Sheet after the next sync') : '') +
        field('Permission to share their review on other platforms', '<select id="consent">' + options([{ id: '', name: 'Not asked yet' }, { id: 'Yes', name: 'Yes, may share' }, { id: 'No', name: 'No' }], b.reviewConsent || '') + '</select>') +
        field('Given via', '<select id="consentVia">' + options(['WhatsApp reply', 'Feedback form', 'In person', 'Email'], b.consentVia || 'WhatsApp reply') + '</select>') +
        '<p class="small">Feedback-form answers fill this in on the Sheet automatically. Record WhatsApp "YES" replies here.</p>' + feedbackHtml(b) + '</div>' : '') +
      '<div class="card"><h3>Booking record</h3>' + row('Booking number', esc(b.no || '—')) + (b.invoiceNo ? row('Invoice number', esc(b.invoiceNo)) : '') + (b.billTo || b.billGstin ? row('Bill to', esc([b.billTo, b.billGstin].filter(Boolean).join(' · '))) : '') + (b.email ? row('Email', esc(b.email)) : '') +
      row('Rooms', esc(roomsLabel(b))) + row('Created', b.createdAt ? fmtDate(b.createdAt.slice(0, 10)) : '—') +
      row('Google Drive folder', b.driveUrl ? '<a href="' + esc(b.driveUrl) + '" target="_blank" rel="noopener">Open folder ›</a>' : (S().syncUrl ? 'Made at the next sync' : 'Needs Sheet sync')) +
      '<p class="small">Drive: ' + esc(A.driveFolderPath(b).join(' / ')) + '</p></div>' +
      syncCard() +
      '<button class="btn danger" id="delb">Delete booking</button>';
    return {
      title: 'Guest details', html: html, back: '#/bookings', tab: 'bookings', after: function () {
        var rb = $('#reuseId');
        if (rb) rb.onclick = function () {
          rb.disabled = true; var bk = booking(b.id);
          reuseEarlierId(bk).then(function (n) { return save().then(function () { toast(n ? n + ' ID photo' + (n > 1 ? 's' : '') + ' copied from ' + mainGuest(bk).idFrom : 'Nothing to copy'); render(); }); })
            .catch(function (e) { rb.disabled = false; toast('Could not copy the ID: ' + e.message, true); });
        };
        $$('[data-st]').forEach(function (btn) {
          btn.onclick = function () {
            var st = btn.dataset.st;
            if (st === 'Checked Out' && c.outstanding > 0 && !confirm(gname(b) + ' still owes ' + inr(c.outstanding) + '. Check out anyway?')) return;
            if (st === 'Checked In') {
              var gap = A.guestCountGap(b), miss = A.docsMissing(b), msg = [];
              if (gap) msg.push(gap + ' guest' + (gap > 1 ? 's are' : ' is') + ' not added yet (' + (num(b.adults) + num(b.children)) + ' expected)');
              if (miss) msg.push(miss + ' adult' + (miss > 1 ? 's have' : ' has') + ' no ID photo');
              if (A.isForeignBooking(b)) msg.push('Foreign guest: Form C is due within 24 hours');
              if (msg.length && !confirm(msg.join('.\n') + '.\n\nCheck in anyway? You can add guests and IDs afterwards.')) return;
            }
            b.status = st; b.updatedAt = nowISO();
            if (st === 'Checked In') b.checkedInAt = nowISO();
            if (st === 'Checked Out') { b.checkedOutAt = nowISO(); b.checkedOutOn = today(); var strip = []; S().rooms.forEach(function (x) { if (A.blockedIds(A.roomIds(b), S()).indexOf(x.id) >= 0 || A.roomIds(b).indexOf(x.id) >= 0) { strip.push(x.id); setHk(x, 'dirty'); } }); if (window.AHLaundry) AHLaundry.onCheckout(strip, b); }
            save().then(function () {
              toast(st === 'Checked Out' ? 'Checked out — making the invoice…' : 'Status: ' + st); render();
              /* 2.1.5: invoice is made straight after check-out; the button turns into one tap to send it with the review request */
              if (st === 'Checked Out' && !b.imported) { var ib = $('[data-doc="invoice"]'); if (ib) sendDoc(b, 'invoice', ib, true); }
              if (st === 'Checked In') prepareWelcome(booking(b.id) || b);
            });
          };
        });
        bindRevision(b); bindWelcome(b); bindFeedback(b);
        var wsw = $('#wholeSw'); if (wsw) wsw.onclick = function () { var lb = booking(b.id); if (setWhole(lb, lb.holdWhole === false)) save().then(function () { toast(lb.holdWhole ? 'The 4BHK is closed for these nights' : 'The 4BHK stays open for these nights'); render(); }); };
        $$('[data-msg="prearrival"]').forEach(function (a) { a.addEventListener('click', function () { b.preArrivalAt = nowISO(); b.updatedAt = nowISO(); save(); }); });
        $$('[data-msg="checkoutbill"]').forEach(function (a) { a.addEventListener('click', function () { b.billMsgAt = nowISO(); b.updatedAt = nowISO(); save(); }); });
        $$('[data-delpay]').forEach(function (btn) {
          btn.onclick = function () {
            if (b.invoiceNo) return toast('An invoice (' + b.invoiceNo + ') has been issued for this stay, so its payments cannot be cancelled. Record a refund instead.', true);
            var p0 = data.payments.filter(function (p) { return p.id === btn.dataset.delpay; })[0]; if (!p0 || p0.cancelled) return;
            var why = prompt('Cancel this payment of ' + inr(p0.amount) + ' (' + p0.method + ')? It stays in the list, crossed out, and a minus entry balances it. Reason (required):');
            if (why == null) return; if (!String(why).trim()) return toast('Please give a reason. Nothing was changed.', true);
            var now = nowISO();
            p0.cancelled = true; p0.cancelledAt = now; p0.cancelReason = why.trim(); p0.updatedAt = now;
            data.payments.push({ id: uid(), bookingId: b.id, type: p0.type || 'payment', amount: -num(p0.amount), date: today(), method: p0.method, ref: 'Reversal of ' + fmtShort(p0.date) + ' ' + p0.method + ': ' + why.trim(), reversalOf: p0.id, createdAt: now, updatedAt: now });
            b.updatedAt = now; save().then(function () { toast('Payment cancelled and reversed'); render(); });
          };
        });

        var ps = $('#po_save'); if (ps) ps.onclick = function () { b.payoutReceived = r2($('#po_amt').value); b.payoutDate = $('#po_date').value; b.payoutRef = $('#po_ref').value.trim(); b.updatedAt = nowISO(); save().then(function () { toast('Payout saved'); }); };
        $('#ics').onclick = function () {
          deliverFile('arrival-' + b.guestName.replace(/\W+/g, '-') + '.ics', ics([{ uid: b.id, start: icsTime(b.checkIn, 12), end: icsTime(b.checkIn, 13), title: 'Arrival: ' + b.guestName + ' (' + roomsLabel(b) + ')', desc: c.nights + ' nights · ' + b.source + ' · balance ' + inr(c.outstanding) + (b.phone ? ' · ' + b.phone : ''), alarm: '-PT4H' }]), 'text/calendar');
        };
        $('#delb').onclick = function () { deleteBooking(b.id); };
        bindSyncCard();
        $$('[data-doc]').forEach(function (btn) { showReady(b, btn.dataset.doc, btn); btn.onclick = function () { sendDoc(b, btn.dataset.doc, btn); }; });
        $$('[data-msg="review"]').forEach(function (a) { a.addEventListener('click', function () { b.reviewWaAt = nowISO(); b.updatedAt = nowISO(); save(); }); });
        var cs = $('#consent'), cv = $('#consentVia');
        function saveConsent() { b.reviewConsent = cs.value; b.consentVia = cv.value; b.consentAt = cs.value ? nowISO() : ''; b.updatedAt = nowISO(); save().then(function () { toast('Review permission saved'); }); }
        if (cs) { cs.onchange = saveConsent; cv.onchange = saveConsent; }
      }
    };
  };
  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
  function feedbackUrl(b) {
    var u = S().syncUrl;
    return u && b.fbToken ? u + '?page=feedback&id=' + encodeURIComponent(b.id) + '&t=' + b.fbToken : '';
  }
  function stayLines(b, c) {
    return 'Room: ' + roomsLabel(b) + '\nCheck-in: ' + fmtDate(b.checkIn) + '\nCheck-out: ' + fmtDate(b.checkOut) + ' (' + c.nights + ' night' + (c.nights === 1 ? '' : 's') + ')\nGuests: ' + b.adults + ' adult' + (b.adults == 1 ? '' : 's') + (num(b.children) ? ', ' + b.children + ' child' + (b.children == 1 ? '' : 'ren') : '');
  }
  function reviewText(b) {
    var s = S(), biz = s.businessName, links = A.reviewLinks(s, b.source), fb = feedbackUrl(b), direct = b.source === 'Direct Booking' || !links.channel;
    var t = 'Namaste ' + firstName(b.guestName) + ', thank you for staying with us at ' + biz + '. We hope your stay was pleasant and the hills treated you well.\n\n';
    t += 'Your review helps other travellers find us, and your feedback helps us look after you even better next time.\n\n';
    if (links.google) t += 'Rate us on Google:\n' + links.google + '\n\n';
    if (!direct) t += 'Rate us on ' + b.source + ':\n' + links.channel + '\n(Only guests can review there: open your ' + b.source + ' app, go to this booking and tap Write a review.)\n\n';
    else t += 'Or simply reply to this message with a few words about your stay.\n\n';
    if (fb) t += 'Submit feedback:\n' + fb + '\n\n';
    t += 'If anything disappointed you, please tell us' + (fb ? ' through the feedback link' : ' here') + '. We read every message and will put it right.\n\n';
    t += direct ? 'May we share a screenshot of your WhatsApp review (first name only) on our Google, Instagram and booking pages? Please reply YES or NO.'
      : 'May we share your review on our other booking pages and social media (first name only)? Please reply YES or NO.';
    return t + '\n\nWarm regards,\n' + biz;
  }
  function whatsappTemplates(b, c) {
    var s = S(), biz = s.businessName, out = [], token = num(s.tokenAmount) || 500;
    var open = b.status === 'Confirmed' || b.status === 'Checked In';
    if (open) out.push({ key: 'confirm', label: 'Booking confirmation', text: 'Namaste ' + firstName(b.guestName) + ', your stay at ' + biz + ' is confirmed.\n\n' + stayLines(b, c) + '\nTotal: ' + inr(c.total) + '\nReceived: ' + inr(c.received) + '\nBalance: ' + inr(Math.max(c.outstanding, 0)) + '\n\n' + (s.address ? 'Address: ' + s.address + '\n' : '') + 'We look forward to hosting you.' });
    if (b.status === 'Confirmed' && c.received <= 0) out.push({ key: 'token', label: 'Token ' + inr(token) + ' request', text: 'Namaste ' + firstName(b.guestName) + ', thank you for booking ' + biz + (b.source && b.source !== 'Direct Booking' ? ' via ' + b.source : '') + '. Here are your booking details:\n\n' + stayLines(b, c) + '\nTotal: ' + inr(c.total) + '\n\nTo confirm your room, please pay a token amount of ' + inr(token) + (s.upiId ? ' by UPI to ' + s.upiId : '') + '. The balance of ' + inr(Math.max(c.total - token, 0)) + ' is payable at check-in.\n\nPlease share the payment screenshot here once done. Thank you!\n\n' + biz });
    if (open && c.outstanding > 0 && c.received > 0) out.push({ key: 'remind', label: 'Payment reminder', text: 'Namaste ' + firstName(b.guestName) + ', a gentle reminder that ' + inr(c.outstanding) + ' is pending for your stay at ' + biz + ' (' + fmtDate(b.checkIn) + ' to ' + fmtDate(b.checkOut) + ').' + (s.upiId ? ' You can pay by UPI to ' + s.upiId + ' or in cash at check-in.' : ' You can pay by UPI or cash.') + ' Thank you.' });
    if (b.status === 'Checked Out') out.push({ key: 'review', label: 'Review request', text: reviewText(b) });
    /* 2.2.0 B: day before arrival · A: morning of check-out */
    var gp = pageFor(b), upi = A.upiOk(s.upiId);
    if (b.status === 'Confirmed') out.push({ key: 'prearrival', label: 'Pre-arrival (day before)' + (b.preArrivalAt ? ' ✓' : ''), text: 'Namaste ' + firstName(b.guestName) + ', we look forward to welcoming you at ' + ((gp && gp.name) || biz) + ' on ' + fmtDate(b.checkIn) + '.\n\n' +
      'Check-in from ' + (s.checkInTime || '1:00 pm') + ', check-out by ' + (s.checkOutTime || '11:00 am') + '.' + (gp && gp.map ? '\nLocation: ' + gp.map : '') +
      (c.outstanding > 0 ? '\n\nBalance for your stay: ' + inr(c.outstanding) + (upi ? '. Pay by UPI before arrival if you like: ' + A.upiLink(s.upiId, biz, c.outstanding, b.no || '') : ' (pay at check-in by UPI or cash)') + '.' : '') +
      '\n\nPlease carry a photo ID for every adult. Call or WhatsApp ' + ((gp && gp.phone) || s.phone || '') + ' for directions or anything else.\n\n' + biz });
    if (b.status === 'Checked In') out.push({ key: 'checkoutbill', label: 'Bill & payment link (check-out day)' + (b.billMsgAt ? ' ✓' : ''), text: 'Namaste ' + firstName(b.guestName) + ', we hope you enjoyed your stay. Check-out is by ' + (s.checkOutTime || '11:00 am') + '.\n\n' +
      'Your bill (booking ' + (b.no || '') + '):\nTotal: ' + inr(c.total) + '\nPaid: ' + inr(c.received) + '\nBalance: ' + inr(Math.max(0, c.outstanding)) +
      (c.outstanding > 0 && upi ? '\n\nPay by UPI: ' + A.upiLink(s.upiId, biz, c.outstanding, b.no || '') + '\n(or ' + s.upiId + ')' : '') + '\n\nYour tax invoice comes on WhatsApp after check-out. Thank you!\n\n' + biz });
    return out;
  }


  /* ---------- GUESTS, IDs, DOCUMENTS, FORM C ---------- */
  var DOC_KINDS = ['ID front', 'ID back', 'Passport', 'Visa', 'Guest photo', 'Other'];
  function liveDocs(g) { return (g.docs || []).filter(function (d) { return !d.deleted; }); }
  function guestsCard(b) {
    var gs = A.guestsOf(b), gap = A.guestCountGap(b), t = today();
    var warn = [];
    if (gap) warn.push(gap + ' more guest' + (gap > 1 ? 's' : '') + ' to add (' + (num(b.adults) + num(b.children)) + ' on the booking)');
    var miss = A.docsMissing(b); if (miss) warn.push(miss + ' adult' + (miss > 1 ? 's' : '') + ' without an ID photo');
    return '<div class="card' + (warn.length && A.isActive(b) ? ' alertcard' : '') + '"><h3>Guests & IDs <span class="pill">' + gs.length + '</span></h3>' +
      (warn.length ? '<p class="small" style="color:var(--red)">' + esc(warn.join(' · ')) + '</p>' : '') +
      gs.map(function (g) {
        var docs = liveDocs(g), up = docs.filter(function (d) { return d.driveId; }).length;
        var fc = g.nationality === 'Foreign' ? (g.formCArrival ? (g.formCDeparture || b.status !== 'Checked Out' ? '<span class="flag fl-overpaid">Form C arrival ✓</span>' : '<span class="flag fl-overdue">Form C departure due</span>') + (g.formCDeparture ? '<span class="flag fl-overpaid">Departure ✓</span>' : '')
          : (b.checkIn <= t && A.isActive(b) ? '<span class="flag fl-overdue">Form C due</span>' : '<span class="flag fl-pending">Form C on arrival</span>')) : '';
        return '<a class="guestrow" href="#/gx/' + b.id + '/' + g.id + '"><div><b>' + esc(g.name || 'Unnamed guest') + '</b>' + (g.primary ? ' <span class="tag2">main</span>' : '') + (g.type === 'Child' ? ' <span class="tag2">child</span>' : '') +
          '<br><small>' + esc(g.nationality === 'Foreign' ? (g.country || 'Foreign') + ' · Passport ' + (maskVal(g.passportNo) || '—') : (g.idType || 'ID') + ' ' + (maskVal(g.idNumber) || '— not entered')) + '</small>' +
          '<br><small>' + docs.length + ' document' + (docs.length === 1 ? '' : 's') + (docs.length ? ' · ' + up + ' in Drive' : '') + '</small>' + (fc ? '<br>' + fc : '') + '</div><span class="chev">›</span></a>';
      }).join('') +
      reuseBtn(b) +
      '<div class="actions" style="margin-top:10px"><a class="btn" href="#/gx/' + b.id + '/new">' + icon('plus') + 'Add guest</a>' +
      (A.isForeignBooking(b) ? '<a class="btn" href="#/formc/' + b.id + '">Form C helper</a>' : '') + '</div></div>';
  }
  function reuseBtn(b) {
    var g = mainGuest(b); if (!g || liveDocs(g).length || A.isCancelled(b)) return '';
    var src = earlierIdSource(b); if (!src || !src.docs.length) return '';
    return '<button type="button" class="btn sm primary" id="reuseId" style="margin-top:8px">' + icon('user') + 'Use ID photo' + (src.docs.length > 1 ? 's' : '') + ' from ' + esc(src.b.no || 'earlier stay') + ' (' + fmtShort(src.b.checkIn) + ')</button>';
  }
  /* 2.2.2: on narrow screens, a field in a .two/.three row whose text (value, hint text or chosen option) does not fit
     gets the full row; in a .two row both fields then stack. Re-checked when the screen changes or is rotated. */
  var fitSpan = null, fitTimer = 0;
  function textW(el, t) {
    if (!fitSpan) { fitSpan = document.createElement('span'); fitSpan.setAttribute('aria-hidden', 'true'); fitSpan.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:pre;visibility:hidden'; document.body.appendChild(fitSpan); }
    var cs = getComputedStyle(el); fitSpan.style.font = cs.font; fitSpan.style.letterSpacing = cs.letterSpacing; fitSpan.textContent = t;
    return fitSpan.getBoundingClientRect().width;
  }
  function needsRoom(cell) {
    var els = cell.querySelectorAll('input,select');
    for (var i = 0; i < els.length; i++) {
      var el = els[i]; if (/^(checkbox|radio|file|hidden|range|color|date|month|time)$/.test(el.type)) continue;
      if (el.closest('.secret') && el.dataset.secret) return true;
      var t = el.tagName === 'SELECT' ? ((el.options[el.selectedIndex] || {}).text || '') : (el.value || el.placeholder || '');
      if (!t) continue;
      var cs = getComputedStyle(el), r = el.getBoundingClientRect(); if (!r.width) continue;
      var avail = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
      if (textW(el, t) > avail + 1) return true;
    }
    return false;
  }
  function fitFields(root) {
    root = root || $('#main'); if (!root) return;
    $$('.two,.three', root).forEach(function (row) {
      var cells = [].slice.call(row.children);
      cells.forEach(function (c) { c.classList.remove('fitwide'); });
      if (row.offsetParent === null) return; // hidden, checked again when shown
      var wide = cells.filter(needsRoom);
      if (!wide.length) return;
      (row.classList.contains('two') ? cells : wide).forEach(function (c) { c.classList.add('fitwide'); });
    });
  }
  function fitSoon() { clearTimeout(fitTimer); fitTimer = setTimeout(function () { fitFields(); }, 60); }
  window.addEventListener('resize', fitSoon);
  function fitWatch() {
    var m = $('#main'); if (!m || !window.MutationObserver) return;
    new MutationObserver(function (list) { if (list.some(function (x) { return x.type === 'childList'; })) fitSoon(); }).observe(m, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fitWatch); else fitWatch();
  document.addEventListener('toggle', function () { fitSoon(); }, true);
  document.addEventListener('change', function (e) { if (e.target && e.target.tagName === 'SELECT') fitSoon(); }, true);

  function findGuest(b, gid) { return A.guestsOf(b).filter(function (g) { return g.id === gid; })[0]; }

  var gForm = null;
  routes.gx = function (arg) {
    var parts = arg.split('/'), b = booking(parts[0]);
    if (!b) return { title: 'Not found', html: empty('This booking no longer exists.'), back: '#/bookings', tab: 'bookings' };
    if (!b.guests || !b.guests.length) A.migrateGuests(b);
    var isNew = parts[1] === 'new', g0 = isNew ? null : findGuest(b, parts[1]);
    if (!isNew && !g0) return { title: 'Not found', html: empty('Guest not found.'), back: '#/guest/' + b.id, tab: 'bookings' };
    if (!gForm || gForm.bid !== b.id || gForm.gid !== (isNew ? 'new' : g0.id)) {
      gForm = { bid: b.id, gid: isNew ? 'new' : g0.id, g: isNew ? { id: 'g-' + uid().slice(0, 12), name: '', type: 'Adult', nationality: 'Indian', idType: S().idTypes[0], docs: [], arrivalTime: '12:00', purpose: 'Tourism', employedIndia: 'No' } : JSON.parse(JSON.stringify(g0)) };
    }
    var g = gForm.g, s = S(), F = g.nationality === 'Foreign', bid = b.id;
    /* The booking object can be replaced by a sync while this screen is open; always look it up again.
       (Version 1.6 wrote photos into the old object, so they were "saved" but then lost.) */
    function liveB() { return booking(bid) || b; }
    function liveGuest() { return findGuest(liveB(), g.id); }
    function inp(k, label, type, hint, extra) { return field(label, '<input name="' + k + '"' + (type ? ' type="' + type + '"' : '') + ' value="' + esc(g[k] || '') + '"' + (extra || '') + '>', '', hint); }
    var html = '<div class="card"><b>' + esc(gname(b)) + '</b> · ' + esc(b.no || '') + ' · ' + fmtShort(b.checkIn) + ' → ' + fmtShort(b.checkOut) + '</div>' +
      '<form id="gf" class="card" novalidate><h3>' + (isNew ? 'Add guest' : 'Guest') + (g.primary ? ' <span class="tag2">main guest</span>' : '') + '</h3>' +
      inp('name', 'Full name (as on ID)', '', g.primary ? 'Changes here also update the booking.' : '', ' autocomplete="off"') +
      '<div class="three">' + field('Adult / child', '<select name="type">' + options(['Adult', 'Child'], g.type) + '</select>') + field('Gender', '<select name="gender">' + options(['', 'Male', 'Female', 'Other'], g.gender || '', function (x) { return x || 'Choose'; }) + '</select>') + inp('dob', 'Date of birth', 'date') + '</div>' +
      '<div class="two">' + field('Nationality', '<select name="nationality">' + options(['Indian', 'Foreign'], g.nationality) + '</select>') + inp('phone', 'Mobile', 'tel') + '</div>' +
      '<div class="fld"><span>Other contact numbers</span><div id="xph"></div><button type="button" class="btn sm" id="addph">' + icon('plus') + 'Add number</button></div>' +
      '<div id="indBox" class="' + (F ? 'hide' : '') + '"><div class="two">' + field('ID type', '<select name="idType">' + options(s.idTypes, g.idType) + '</select>') + field('ID number', secretInput('idNumber', g.idNumber, ' autocapitalize="characters"'), '', 'Only the last 4 are shown until you tap Show.') + '</div>' +
      inp('address', 'Address / city, state') + '</div>' +
      '<div id="forBox" class="' + (F ? '' : 'hide') + '"><h3 style="margin-top:6px">Passport & visa (for Form C)</h3>' +
      '<div class="two">' + inp('surname', 'Surname') + inp('givenName', 'Given name(s)') + '</div>' +
      '<div class="two">' + inp('country', 'Nationality (country)') + field('Passport number', secretInput('passportNo', g.passportNo, ' autocapitalize="characters"')) + '</div>' +
      '<div class="three">' + inp('passportPlace', 'Passport place of issue') + inp('passportIssue', 'Issued', 'date') + inp('passportExpiry', 'Expires', 'date') + '</div>' +
      '<div class="two">' + inp('visaNo', 'Visa / e-Visa number', '', '', ' autocapitalize="characters"') + field('Visa type', '<select name="visaType">' + options(['', 'e-Tourist Visa', 'Tourist Visa', 'e-Business Visa', 'Business Visa', 'Employment Visa', 'Student Visa', 'Conference Visa', 'Medical Visa', 'OCI card', 'Other'], g.visaType || '', function (x) { return x || '—'; }) + '</select>') + '</div>' +
      '<div class="three">' + inp('visaSubtype', 'Visa subtype') + inp('visaIssue', 'Visa issued', 'date') + inp('visaExpiry', 'Visa valid till', 'date') + '</div>' +
      inp('visaPlace', 'Visa place of issue') +
      inp('homeAddress', 'Address in home country') + '<div class="two">' + inp('homeCity', 'City (home)') + inp('homePhone', 'Phone in home country', 'tel') + '</div>' +
      '<div class="two">' + inp('arrivedFrom', 'Arrived from (city, country)') + inp('arrivalIndia', 'Date of arrival in India', 'date') + '</div>' +
      '<div class="two">' + inp('arrivalTime', 'Time of arrival here', 'time') + field('Employed in India?', '<select name="employedIndia">' + options(['No', 'Yes'], g.employedIndia || 'No') + '</select>') + '</div>' +
      '<div class="two">' + field('Purpose of visit', '<select name="purpose">' + options(['Tourism', 'Business', 'Visiting family/friends', 'Medical', 'Conference', 'Study', 'Employment', 'Other'], g.purpose || 'Tourism') + '</select>') + inp('nextPlace', 'Next destination (place)') + '</div>' +
      '<div class="two">' + inp('nextCity', 'Next: city / district') + inp('nextState', 'Next: state, country') + '</div></div>' +
      '<div id="gerr"></div><button class="btn primary big" type="submit">Save guest</button>' + (!isNew && !g.primary ? '<button class="btn danger" type="button" id="gdel">Remove guest</button>' : '') + '</form>' +
      '<div class="card"><h3>Documents</h3><p class="small">' + (F ? 'Add the passport photo page, the visa (or e-Visa PDF) and a recent photo of the guest.' : 'Add the front and back of the ID.') + ' Photos are shrunk to save space and copied to the booking’s Google Drive folder at the next sync.</p>' +
      field('This document is', '<select id="dkind">' + options(DOC_KINDS, F ? (liveDocs(g).some(function (d) { return d.kind === 'Passport'; }) ? (liveDocs(g).some(function (d) { return d.kind === 'Visa'; }) ? 'Guest photo' : 'Visa') : 'Passport') : (liveDocs(g).some(function (d) { return d.kind === 'ID front'; }) ? 'ID back' : 'ID front')) + '</select>') +
      '<div class="actions"><label class="btn primary filebtn">' + icon('camera') + 'Take photo<input type="file" id="dcam" accept="image/*" capture="environment"></label>' +
      '<label class="btn filebtn">' + icon('upload') + 'Upload photo / PDF<input type="file" id="dup" accept="image/*,application/pdf" multiple></label></div>' +
      '<div id="docs" class="docgrid"></div></div>';
    return {
      title: isNew ? 'Add guest' : 'Guest & IDs', tab: 'bookings', back: '#/guest/' + b.id, html: html, after: function () {
        var f = $('#gf');
        bindReveal(f, function (k) { return g[k] || ''; });
        function readG() {
          var oldSecret = { idNumber: g.idNumber, passportNo: g.passportNo };
          ['name', 'type', 'gender', 'dob', 'nationality', 'phone', 'idType', 'idNumber', 'address', 'surname', 'givenName', 'country', 'passportNo', 'passportPlace', 'passportIssue', 'passportExpiry',
            'visaNo', 'visaType', 'visaSubtype', 'visaIssue', 'visaExpiry', 'visaPlace', 'homeAddress', 'homeCity', 'homePhone', 'arrivedFrom', 'arrivalIndia', 'arrivalTime', 'employedIndia', 'purpose', 'nextPlace', 'nextCity', 'nextState']
            .forEach(function (k) { if (f.elements[k]) g[k] = String(f.elements[k].value || '').trim(); });
          g.idNumber = keepSecret(f, 'idNumber', oldSecret.idNumber); g.passportNo = keepSecret(f, 'passportNo', oldSecret.passportNo);
          ['idNumber', 'passportNo', 'visaNo'].forEach(function (k) { g[k] = String(g[k] || '').toUpperCase().replace(/\s+/g, k === 'idNumber' ? ' ' : ''); });
          if (g.nationality === 'Foreign' && !g.idType) g.idType = 'Passport';
          return g;
        }
        f.elements.nationality.onchange = function () {
          var fo = this.value === 'Foreign'; $('#forBox').classList.toggle('hide', !fo); $('#indBox').classList.toggle('hide', fo);
          if (!liveDocs(g).length) $('#dkind').value = fo ? 'Passport' : 'ID front';
        };
        function drawPh() {
          g.phones = g.phones || [];
          $('#xph').innerHTML = g.phones.map(function (p, i) { return '<div class="roomline"><input data-xph="' + i + '" type="tel" inputmode="tel" value="' + esc(p.number || '') + '" placeholder="Number"><input data-xphl="' + i + '" value="' + esc(p.label || '') + '" placeholder="Whose? e.g. driver"><button type="button" class="x" data-rmph="' + i + '" aria-label="Remove number">−</button></div>'; }).join('');
          $$('[data-rmph]').forEach(function (x) { x.onclick = function () { readPh(); g.phones.splice(+x.dataset.rmph, 1); drawPh(); }; });
        }
        function readPh() { g.phones = $$('[data-xph]').map(function (el) { return { number: el.value.trim(), label: $('[data-xphl="' + el.dataset.xph + '"]').value.trim() }; }); }
        $('#addph').onclick = function () { readPh(); g.phones.push({ number: '', label: '' }); drawPh(); };
        drawPh();
        function commit(strict) {
          readG(); readPh(); g.phones = g.phones.filter(function (p) { return p.number; });
          if (strict && g.passportExpiry && g.passportIssue && g.passportExpiry < g.passportIssue) { $('#gerr').innerHTML = '<div class="warn">Passport expiry is before its issue date.</div>'; return false; }
          var bk = liveB();
          if (!bk.guests || !bk.guests.length) A.migrateGuests(bk);
          var i = bk.guests.findIndex(function (x) { return x.id === g.id; });
          var copy = JSON.parse(JSON.stringify(g));
          /* keep documents (and their Drive status) that the live record has and this form copy does not */
          if (i >= 0) { A.keepDocs({ guests: [copy] }, { guests: [bk.guests[i]] }); bk.guests[i] = copy; } else bk.guests.push(copy);
          g.docs = JSON.parse(JSON.stringify(copy.docs || []));
          if (g.primary) { bk.guestName = g.name; bk.phone = g.phone || bk.phone; bk.nationality = g.nationality; bk.country = g.country; bk.idType = g.idType; bk.idValue = g.idNumber; }
          bk.updatedAt = nowISO(); gForm.gid = g.id;
          return true;
        }
        f.onsubmit = function (ev) { ev.preventDefault(); if (!commit(true)) return; save().then(function () { toast('Guest saved'); gForm = null; location.replace('#/guest/' + bid); }); };
        var del = $('#gdel');
        if (del) del.onclick = function () {
          if (!confirm('Remove ' + (g.name || 'this guest') + ' and their documents from this booking? Copies already in Google Drive stay there.')) return;
          liveDocs(g).forEach(function (d) { fileDel(d.id).catch(function () {}); });
          var bk = liveB(); bk.guests = bk.guests.filter(function (x) { return x.id !== g.id; }); bk.updatedAt = nowISO();
          save().then(function () { toast('Guest removed'); gForm = null; location.replace('#/guest/' + bid); });
        };
        function addFiles(list) {
          if (!list || !list.length) return;
          if (!commit()) return;
          var kind = $('#dkind').value, files = Array.prototype.slice.call(list), done = 0, bk = liveB();
          toast('Saving ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…');
          files.reduce(function (p, file) {
            return p.then(function () {
              if (file.size > 15 * 1024 * 1024) { toast(file.name + ' is over 15 MB — skipped.', true); return; }
              return compressImage(file).then(function (out) {
                var id = 'doc-' + uid(), ext = /pdf/.test(file.type) ? 'pdf' : 'jpg';
                var rec = { id: id, kind: kind, mime: out.blob.type || file.type || 'application/octet-stream', size: out.blob.size, w: out.w, h: out.h, createdAt: nowISO(),
                  name: A.cleanName((bk.no || '') + ' ' + (g.name || 'Guest') + ' ' + kind + ' ' + id.slice(-4)) + '.' + ext, local: true };
                /* the photo is stored on the phone first, then recorded on the live booking and saved straight away */
                return filePut(id, out.blob).then(function () { return fileGet(id); }).then(function (back) {
                  if (!back) throw new Error('the phone did not keep the photo (storage full?)');
                  g.docs = g.docs || []; g.docs.push(rec); done++;
                  commit(); return save();
                });
              });
            });
          }, Promise.resolve()).then(function () {
            var lg = liveGuest(), have = lg ? liveDocs(lg).length : 0;
            if (done && have < liveDocs(g).length) throw new Error('the booking did not keep the photo record');
            toast(done + ' document' + (done === 1 ? '' : 's') + ' saved on this device' + (S().syncUrl ? ' · copying to Drive…' : ''));
            drawDocs();
          })
            .catch(function (e) { toast('Could not save the photo: ' + e.message, true); });
        }
        $('#dcam').onchange = function () { addFiles(this.files); this.value = ''; };
        $('#dup').onchange = function () { addFiles(this.files); this.value = ''; };
        function drawDocs() {
          var lg = liveGuest(); if (lg) g.docs = JSON.parse(JSON.stringify(lg.docs || []));
          var docs = liveDocs(g), box = $('#docs'); if (!box) return;
          var waiting = docs.filter(function (d) { return !d.driveId; }).length;
          if (!docs.length) { box.innerHTML = '<p class="small">No documents yet.</p>'; return; }
          box.innerHTML = (waiting && data.meta.lastUploadError ? '<div class="warn">Last Drive upload failed: ' + esc(data.meta.lastUploadError) + '. It retries at the next sync (tap Sync now).</div>' : '') +
            (waiting && !S().syncUrl ? '<div class="warn">Cloud sync is not set up, so photos stay on this device only.</div>' : '') + docs.map(function (d) {
            return '<div class="doc" data-doc="' + d.id + '"><div class="thumb" id="t-' + d.id + '">' + (/pdf/.test(d.mime) ? '<span>PDF</span>' : '<span>…</span>') + '</div>' +
              '<div class="dmeta"><b>' + esc(d.kind) + '</b><small>' + (d.refUrl ? 'From ' + esc((d.reusedFrom || {}).no || 'earlier stay') + ' · in Drive' : (d.reusedFrom ? 'Copied from ' + esc(d.reusedFrom.no || 'earlier stay') + ' · ' : '') + (d.driveId ? 'In Drive ✓' : 'Uploads at next sync')) + '</small></div>' +
              '<div class="dact">' + (d.local !== false ? '<button type="button" class="btn sm" data-view="' + d.id + '">View</button><button type="button" class="btn sm" data-share="' + d.id + '">Share</button>' : '') +
              (d.driveUrl || d.refUrl ? '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(d.driveUrl || d.refUrl) + '">Drive</a>' : '') + '<button type="button" class="btn sm danger" data-deldoc="' + d.id + '">✕</button></div></div>';
          }).join('');
          docs.forEach(function (d) {
            if (d.local === false || /pdf/.test(d.mime)) { if (d.local === false) $('#t-' + d.id).innerHTML = '<span>Drive</span>'; return; }
            fileGet(d.id).then(function (bl) { if (!bl) { $('#t-' + d.id).innerHTML = '<span>Drive</span>'; return; } var u = URL.createObjectURL(bl); $('#t-' + d.id).innerHTML = '<img alt="" src="' + u + '">'; });
          });
          $$('[data-view]').forEach(function (x) { x.onclick = function () { fileGet(x.dataset.view).then(function (bl) { if (!bl) return toast('This file is only in Drive now.', true); window.open(URL.createObjectURL(bl), '_blank'); }); }; });
          $$('[data-share]').forEach(function (x) {
            x.onclick = function () {
              var d = docs.filter(function (y) { return y.id === x.dataset.share; })[0];
              fileGet(d.id).then(function (bl) { if (!bl) return toast('This file is only in Drive now.', true); deliverFile(d.name, bl, d.mime); });
            };
          });
          $$('[data-deldoc]').forEach(function (x) {
            x.onclick = function () {
              var d0 = (g.docs || []).filter(function (y) { return y.id === x.dataset.deldoc; })[0];
              if (!confirm('Delete this document?' + (d0 && d0.refUrl ? ' It is only a link to the earlier booking; that photo stays in Drive.' : ' It is also removed from Google Drive at the next sync.'))) return;
              var d = (g.docs || []).filter(function (y) { return y.id === x.dataset.deldoc; })[0];
              d.deleted = true; d.deletedAt = nowISO(); fileDel(d.id).catch(function () {});
              var lg2 = liveGuest(), ld = lg2 && (lg2.docs || []).filter(function (y) { return y.id === d.id; })[0];
              if (ld) { ld.deleted = true; ld.deletedAt = d.deletedAt; }
              commit(); save().then(function () { toast('Document deleted'); drawDocs(); });
            };
          });
        }
        drawDocs();
        docsRedraw = drawDocs;
      }
    };
  };
  var docsRedraw = null;

  /* Form C helper: every field in the portal's order with a Copy button. */
  function formCFields(b, g) {
    var s = S(), n = A.nights(b.checkIn, b.checkOut);
    var parts = String(g.name || '').trim().split(/\s+/), sur = g.surname || (parts.length > 1 ? parts[parts.length - 1] : ''), given = g.givenName || (parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] || '');
    function d(x) { return A.isDate(x) ? x.slice(8, 10) + '/' + x.slice(5, 7) + '/' + x.slice(0, 4) : ''; }
    return [
      ['Personal details'], ['Surname', sur], ['Given name', given], ['Gender', g.gender], ['Date of birth', d(g.dob)], ['Nationality', g.country],
      ['Passport'], ['Passport number', g.passportNo], ['Place of issue', g.passportPlace], ['Date of issue', d(g.passportIssue)], ['Expiry date', d(g.passportExpiry)],
      ['Visa'], ['Visa number', g.visaNo], ['Visa type', g.visaType], ['Visa subtype', g.visaSubtype], ['Place of issue', g.visaPlace], ['Date of issue', d(g.visaIssue)], ['Valid till', d(g.visaExpiry)],
      ['Address in home country'], ['Address', g.homeAddress], ['City', g.homeCity], ['Country', g.country],
      ['Arrival'], ['Arrived from', g.arrivedFrom], ['Date of arrival in India', d(g.arrivalIndia)], ['Date of arrival here', d(b.checkIn)], ['Time of arrival', g.arrivalTime || '12:00'], ['Intended stay (days)', n ? String(n) : ''],
      ['Other details'], ['Whether employed in India', g.employedIndia || 'No'], ['Purpose of visit', g.purpose || 'Tourism'],
      ['Next destination'], ['Place', g.nextPlace], ['City / district', g.nextCity], ['State, country', g.nextState],
      ['Contact'], ['Mobile in India', g.phone || b.phone], ['Phone in home country', g.homePhone],
      ['Your property (reference in India)'], ['Name', s.businessName], ['Address', s.address], ['Phone', s.phone]
    ];
  }
  var SECRET_ROWS = ['Passport number', 'Visa number'];
  routes.formc = function (arg) {
    var parts = arg.split('/'), b = booking(parts[0]);
    if (!b) return { title: 'Not found', html: empty('Booking not found.'), back: '#/bookings', tab: 'bookings' };
    var fg = A.foreignGuests(b);
    if (!fg.length) return { title: 'Form C', html: empty('No foreign guests on this booking. Set a guest’s nationality to Foreign first.'), back: '#/guest/' + b.id, tab: 'bookings' };
    var g = (parts[1] && fg.filter(function (x) { return x.id === parts[1]; })[0]) || fg[0];
    var rows = formCFields(b, g), missing = rows.filter(function (r) { return r.length === 2 && !r[1] && ['Visa subtype', 'Phone in home country', 'Phone', 'Date of birth'].indexOf(r[0]) < 0; }).length;
    var html = (fg.length > 1 ? '<div class="chips wrap noprint">' + fg.map(function (x) { return '<a class="chip' + (x.id === g.id ? ' on' : '') + '" href="#/formc/' + b.id + '/' + x.id + '">' + esc(x.name) + '</a>'; }).join('') + '</div>' : '') +
      '<div class="card"><div class="printhead">Form C details — ' + esc(S().businessName) + '</div><h3>' + esc(g.name) + '</h3>' +
      '<p class="small">Arrival entry within 24 hours of check-in; departure entry within 24 hours of leaving. One Form C per foreign guest.</p>' +
      (missing ? '<div class="warn noprint">' + missing + ' field' + (missing > 1 ? 's are' : ' is') + ' empty. <a href="#/gx/' + b.id + '/' + g.id + '">Fill them in ›</a></div>' : '') +
      '<div class="actions noprint"><a class="btn primary" href="https://indianfrro.gov.in/frro/FormC" target="_blank" rel="noopener">Open Form C portal</a><button class="btn" onclick="window.print()">Print / PDF</button><button class="btn" id="fcdocs">Share passport, visa & photo</button></div></div>' +
      '<div class="card fcard">' + rows.map(function (r, i) {
        if (r.length === 1) return '<div class="fcsec">' + esc(r[0]) + '</div>';
        var hid = SECRET_ROWS.indexOf(r[0]) >= 0 && Date.now() >= revealUntil && r[1];
        return '<div class="fcrow"><span>' + esc(r[0]) + '</span><b>' + (r[1] ? esc(hid ? maskVal(r[1]) : r[1]) : '<em class="muted">—</em>') + '</b>' + (r[1] ? '<button class="btn sm noprint" data-copy="' + i + '">Copy</button>' : '<span></span>') + '</div>';
      }).join('') + '</div>' +
      '<div class="card noprint"><h3>Status</h3><label class="chk"><input type="checkbox" id="fcA"' + (g.formCArrival ? ' checked' : '') + '> Arrival Form C filed' + (g.formCArrivalAt ? ' (' + fmtDate(g.formCArrivalAt.slice(0, 10)) + ')' : '') + '</label>' +
      field('Form C application / reference number', '<input id="fcRef" value="' + esc(g.formCRef || '') + '">') +
      '<label class="chk"><input type="checkbox" id="fcD"' + (g.formCDeparture ? ' checked' : '') + '> Departure entry filed' + (g.formCDepartureAt ? ' (' + fmtDate(g.formCDepartureAt.slice(0, 10)) + ')' : '') + '</label></div>';
    return {
      title: 'Form C helper', tab: 'bookings', back: '#/guest/' + b.id, html: html, after: function () {
        $$('[data-copy]').forEach(function (x) {
          x.onclick = function () {
            var v = rows[+x.dataset.copy][1];
            if (SECRET_ROWS.indexOf(rows[+x.dataset.copy][0]) >= 0 && Date.now() >= revealUntil) {
              askReveal().then(function (ok) { if (ok) { render(); toast('Full numbers shown for 1 minute. Tap Copy again.'); } }); return;
            }
            (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { x.textContent = 'Copied'; setTimeout(function () { x.textContent = 'Copy'; }, 1200); })
              .catch(function () { prompt('Copy this:', v); });
          };
        });
        function setG(o, msg) {
          var real = findGuest(b, g.id); Object.keys(o).forEach(function (k) { real[k] = o[k]; g[k] = o[k]; });
          b.updatedAt = nowISO(); save().then(function () { toast(msg); });
        }
        $('#fcA').onchange = function () { setG({ formCArrival: this.checked, formCArrivalAt: this.checked ? nowISO() : '' }, this.checked ? 'Arrival Form C marked filed' : 'Marked not filed'); };
        $('#fcD').onchange = function () { setG({ formCDeparture: this.checked, formCDepartureAt: this.checked ? nowISO() : '' }, this.checked ? 'Departure entry marked filed' : 'Marked not filed'); };
        $('#fcRef').onchange = function () { setG({ formCRef: this.value.trim() }, 'Reference saved'); };
        $('#fcdocs').onclick = function () {
          var want = liveDocs(g).filter(function (d) { return ['Passport', 'Visa', 'Guest photo'].indexOf(d.kind) >= 0 && d.local !== false; });
          if (!want.length) return toast('Add the passport, visa and photo on the guest page first.', true);
          Promise.all(want.map(function (d) { return fileGet(d.id).then(function (bl) { return bl ? new File([bl], d.name, { type: d.mime }) : null; }); })).then(function (files) {
            files = files.filter(Boolean);
            if (navigator.canShare && navigator.canShare({ files: files })) navigator.share({ files: files, title: 'Form C documents' }).catch(function () {});
            else files.forEach(function (fl) { deliverFile(fl.name, fl, fl.type); });
          });
        };
      }
    };
  };

  /* ---------- FOOD & SERVICES (day-wise detail, bill photos, statement) ---------- */
  var MEAL_OPTS = ['Breakfast', 'Lunch', 'Snacks', 'Dinner', 'Other'];
  var fsScan = null, fsTimer = null;
  function menuList() { return A.menuOf(S()); }
  function menuEntry(id) { if (String(id).indexOf('svc:') === 0) { var n = id.slice(4), v = (S().services || []).filter(function (x) { return x.name === n; })[0]; return v ? { id: id, name: v.name, price: num(v.rate) || null, type: 'Other', unit: '' } : null; } var m = menuList().filter(function (x) { return x.id === id; })[0]; return m ? { id: m.id, name: m.name, price: m.price, type: 'Food', unit: m.unit || '' } : null; }
  function itemOptions(sel) {
    var cats = [], by = {};
    menuList().forEach(function (m) { if (!by[m.cat]) { by[m.cat] = []; cats.push(m.cat); } by[m.cat].push(m); });
    var h = '<option value="">— Choose from the menu —</option>' + cats.map(function (c) { return '<optgroup label="' + esc(c) + '">' + by[c].map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === sel ? ' selected' : '') + '>' + esc(m.name) + (m.price != null ? ' · ₹' + m.price + (m.unit ? '/' + m.unit : '') : ' · MRP') + '</option>'; }).join('') + '</optgroup>'; }).join('');
    var sv = (S().services || []).filter(function (v) { return v.name; });
    if (sv.length) h += '<optgroup label="Services">' + sv.map(function (v) { var id = 'svc:' + v.name; return '<option value="' + esc(id) + '"' + (id === sel ? ' selected' : '') + '>' + esc(v.name) + (num(v.rate) ? ' · ₹' + num(v.rate) : '') + '</option>'; }).join('') + '</optgroup>';
    return h + '<option value="__custom"' + (sel === '__custom' ? ' selected' : '') + '>Not on the menu (type it)</option>';
  }
  routes.fs = function (id) {
    var b = booking(id);
    if (!b) return { title: 'Not found', html: empty('This booking no longer exists.'), back: '#/bookings', tab: 'bookings' };
    var bid = b.id; function liveB() { return booking(bid) || b; }
    b.charges = b.charges && b.charges.length ? b.charges : A.chargeLines(b).map(function (x) { return JSON.parse(JSON.stringify(x)); });
    b.charges.forEach(function (c) { if (!c.id) c.id = 'c-' + uid().slice(0, 10); });
    var D = A.stayDays(b), c = calc(b), fl = A.flaggedLines(b), s = S();
    function lineRow(cl) {
      var isItem = cl.kind === 'item', flags = cl.flags || [], custom = isItem && (!cl.item || cl.custom);
      var head = isItem ? '<select data-f="item" aria-label="Item">' + itemOptions(custom ? '__custom' : cl.item) + '</select>' + (custom ? '<input data-f="name" value="' + esc(cl.name || '') + '" placeholder="What was it?">' : '')
        : '<span class="fsname">' + esc(cl.type === 'Food' && cl.meal && !cl.kind ? cl.meal + ' (per person)' : (cl.name || (cl.type === 'Food' ? 'Food & beverages' : 'Other services'))) + '</span>';
      return '<div class="fsl' + (flags.length ? ' flagged' : '') + '" data-id="' + esc(cl.id) + '">' + '<div class="fsh">' + head + '</div>' +
        '<div class="fsn"><label><small>Qty' + (cl.unit ? ' (' + esc(cl.unit) + ')' : '') + '</small><input data-f="qty" type="number" inputmode="decimal" min="0" step="any" value="' + esc(cl.qty != null ? cl.qty : 1) + '"' + (flags.indexOf('qty') >= 0 ? ' class="bad"' : '') + '></label>' +
        '<label><small>Rate ₹</small><input data-f="rate" type="number" inputmode="decimal" min="0" step="any" value="' + esc(cl.rate != null ? cl.rate : '') + '"' + (flags.indexOf('price') >= 0 ? ' class="bad"' : '') + '></label>' +
        '<label><small>Amount ₹</small><input data-f="amount" type="number" inputmode="decimal" min="0" step="any" value="' + esc(cl.amount) + '"' + (flags.indexOf('math') >= 0 || flags.indexOf('price') >= 0 ? ' class="bad"' : '') + '></label>' +
        '<button type="button" class="x" data-f="del" aria-label="Remove line">−</button></div>' +
        '<div class="fsm">' + (cl.type === 'Food' ? '<select data-f="meal" aria-label="Meal">' + options(MEAL_OPTS, cl.meal || 'Other') + '</select>' : '<span class="small">Service</span>') +
        '<select data-f="day" aria-label="Day"' + (flags.indexOf('day') >= 0 ? ' class="bad"' : '') + '>' + (flags.indexOf('day') >= 0 || !(num(cl.day) > 0) ? '<option value="0">' + (flags.indexOf('day') >= 0 ? 'Choose the day' : 'Whole stay') + '</option>' : '') +
        Array.apply(null, Array(D)).map(function (_, i) { return '<option value="' + (i + 1) + '"' + (num(cl.day) === i + 1 ? ' selected' : '') + '>Day ' + (i + 1) + '</option>'; }).join('') + '</select>' +
        (cl.billId ? '<span class="small">from bill photo' + (cl.raw ? ': “' + esc(cl.raw) + '”' : '') + '</span>' : '') + '</div>' +
        (flags.length ? '<div class="fsflags">' + flags.map(function (f) { return '<div>⚠ ' + esc(A.flagText(cl, f)) + '</div>'; }).join('') + '<button type="button" class="btn sm" data-f="ok">✓ Looks right</button></div>' : '') + '</div>';
    }
    function dayCard(d, lines) {
      var tot = A.sum(lines, function (x) { return x.amount; });
      return '<div class="card fsday" data-day="' + d + '"><div class="fsdh"><h3>' + (d > 0 ? 'Day ' + d + (A.dayDate(b, d) ? ' · ' + esc(A.fmtLong(A.dayDate(b, d))) : '') : (lines.some(function (x) { return (x.flags || []).indexOf('day') >= 0; }) ? 'Day not set' : 'Whole stay')) + '</h3><b data-dt="' + d + '">' + inr(tot) + '</b></div>' +
        (lines.length ? lines.map(lineRow).join('') : '<p class="small">Nothing yet.</p>') +
        '<div class="actions"><button type="button" class="btn sm" data-add="' + d + '">' + icon('plus') + 'Add item</button></div></div>';
    }
    var groups = {}; for (var d = 1; d <= D; d++) groups[d] = [];
    b.charges.forEach(function (cl) { var k = num(cl.day) > 0 && num(cl.day) <= D ? Math.round(num(cl.day)) : 0; (groups[k] = groups[k] || []).push(cl); });
    var bills = (b.bills || []).filter(function (x) { return (x.flags || []).length; });
    var fsLocked = invoiceLocked(b);
    var html = (fsLocked ? '<div class="warn">Tax invoice <b>' + esc(b.invoiceNo) + '</b> is issued, so food & services are locked. To change them: booking page → Revise invoice.</div>' : '') +
      '<div class="' + (fsLocked ? 'locked' : '') + '"><div class="card hero"><div class="bk-top"><b class="name">' + esc(gname(b)) + '</b><span class="st ' + statusClass(b.status) + '">' + esc(b.status) + '</span></div>' +
      '<div class="bk-mid">' + esc(roomsLabel(b)) + ' · ' + (A.isDate(b.checkIn) ? fmtShort(b.checkIn) + ' → ' + fmtShort(b.checkOut) + ' · ' + A.stayLabel(b) : 'Dates not set') + '</div>' +
      '<div class="big3"><div><small>Food</small><b id="fsF">' + inr(c.food) + '</b></div><div><small>Services</small><b id="fsO">' + inr(c.additional) + '</b></div><div><small>To check</small><b class="' + (fl.length || bills.length ? 'due' : '') + '" id="fsC">' + (fl.length + bills.length) + '</b></div></div></div>' +
      (!D ? '<div class="warn">Set check-in and check-out on the booking to get the days.</div>' : '') +
      bills.map(function (x) { return '<div class="warn fsbill"><b>Bill photo of ' + esc(fmtShort(String(x.at || '').slice(0, 10))) + ':</b> ' + (x.flags.indexOf('total') >= 0 ? 'total written on the bill is ' + inr(x.total) + ' but the lines read add up to ' + inr(x.sum) + '. A line may be missing or misread.' : 'nothing could be read. Add the items by hand.') + ' <button type="button" class="btn sm" data-billok="' + esc(x.id) + '">✓ Checked</button></div>'; }).join('') +
      '<div class="card"><h3>Add from a bill photo</h3><p class="small">Take a clear photo of the handwritten bill (flat, good light). It is read by Google (free, in your own Google account), matched to your menu, and added to the day. Anything not read for sure is marked in red to fix. Needs internet and Sheet sync.</p>' +
      '<div class="two">' + field('Bill is for', '<select id="scanDay"><option value="0">Read the day from the bill</option>' + Array.apply(null, Array(D)).map(function (_, i) { return '<option value="' + (i + 1) + '">Day ' + (i + 1) + (A.dayDate(b, i + 1) ? ' · ' + fmtShort(A.dayDate(b, i + 1)) : '') + '</option>'; }).join('') + '</select>') +
      field('Meal', '<select id="scanMeal"><option value="">Read from the bill</option>' + options(MEAL_OPTS, '') + '</select>') + '</div>' +
      '<div class="actions"><label class="btn primary filebtn">' + icon('camera') + 'Photo of bill<input type="file" id="bcam" accept="image/*" capture="environment"></label><label class="btn filebtn">' + icon('upload') + 'Upload bill photo<input type="file" id="bup" accept="image/*"></label></div><div id="scanBox"></div></div>' +
      Object.keys(groups).map(Number).sort(function (x, y) { return (x || 99) - (y || 99); }).filter(function (k) { return k > 0 || groups[k].length; }).map(function (k) { return dayCard(k, groups[k]); }).join('') +
      '<div class="card"><h3>Statement for the guest</h3>' +
      field('Discount on food & services ₹', '<input id="exd" type="number" inputmode="decimal" min="0" step="any" value="' + esc(b.extrasDiscount || '') + '">', '', 'Only if the guest insists. Comes off food and services before GST, and the tax invoice shows the same.') +
      '<label class="chk"><input type="checkbox" id="stg"' + (b.stmtGst ? ' checked' : '') + (b.gstOn ? '' : ' disabled') + '> Show GST on the statement' + (b.gstOn ? '' : ' (GST is off for this booking)') + '</label></div>' +
      '<div class="calcbox" id="fsTot"></div>' +
      '<div class="actions"><a class="btn" href="#/bill/' + bid + '/statement">View statement</a><button class="btn primary" data-doc="statement">Send statement (PDF)</button></div>' +
      '<p class="small">Send opens your share menu with the PDF attached (WhatsApp, email…). Needs internet and Sheet sync.</p></div>' + syncCard();
    return {
      title: 'Food & services', back: '#/guest/' + bid, tab: 'bookings', html: html, after: function () {
        function findLine(lid) { return (liveB().charges || []).filter(function (x) { return x.id === lid; })[0]; }
        function drop(cl, fs) { cl.flags = (cl.flags || []).filter(function (f) { return fs.indexOf(f) < 0; }); if (!cl.flags.length) delete cl.flags; }
        function totals() {
          var bk = liveB(); A.applyCharges(bk); var cc = calc(bk);
          $('#fsF').textContent = inr(cc.food); $('#fsO').textContent = inr(cc.additional);
          var nf = A.flaggedLines(bk).length + (bk.bills || []).filter(function (x) { return (x.flags || []).length; }).length; $('#fsC').textContent = nf; $('#fsC').classList.toggle('due', !!nf);
          $$('[data-dt]').forEach(function (el) { var d = +el.dataset.dt; el.textContent = inr(A.sum((bk.charges || []).filter(function (x) { var k = num(x.day) > 0 && num(x.day) <= A.stayDays(bk) ? Math.round(num(x.day)) : 0; return k === d; }), function (x) { return x.amount; })); });
          var withG = bk.stmtGst && bk.gstOn;
          $('#fsTot').innerHTML = row('Food & services', inr(r2(cc.food + cc.additional))) + (cc.extrasDiscount ? row('Less: discount', '−' + inr(cc.extrasDiscount)) : '') +
            (withG ? row('GST food', inr(cc.gstFood)) + (cc.gstOther ? row('GST services', inr(cc.gstOther)) : '') + row('Statement total', inr(r2(cc.foodTaxable + cc.otherTaxable + cc.gstFood + cc.gstOther)), 'strong') : row('Statement total' + (bk.gstOn ? ' (before GST)' : ''), inr(r2(cc.foodTaxable + cc.otherTaxable)), 'strong'));
        }
        function later(redraw) { var bk = liveB(); if (invoiceLocked(bk)) { toast('Invoice ' + bk.invoiceNo + ' is issued — food & services are locked. Use Revise invoice on the booking page.', true); render(); return; } A.applyCharges(bk); bk.updatedAt = nowISO(); totals(); clearTimeout(fsTimer); fsTimer = setTimeout(function () { save(); }, 700); if (redraw) { save().then(function () { render(); }); clearTimeout(fsTimer); } }
        totals();
        $$('.fsl').forEach(function (row0) {
          var lid = row0.dataset.id;
          $$('[data-f]', row0).forEach(function (el) {
            var f = el.dataset.f;
            if (f === 'del') { el.onclick = function () { var bk = liveB(); bk.charges = bk.charges.filter(function (x) { return x.id !== lid; }); later(true); }; return; }
            if (f === 'ok') { el.onclick = function () { var cl = findLine(lid); if (cl) { delete cl.flags; later(true); } }; return; }
            el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () {
              var cl = findLine(lid); if (!cl) return;
              if (f === 'item') {
                if (el.value === '__custom') { cl.custom = true; cl.item = ''; drop(cl, ['item']); return later(true); }
                var me = menuEntry(el.value); if (!me) return;
                /* learn the written word so the next bill matches it straight away */
                if (cl.read && (cl.flags || []).indexOf('item') >= 0 && me.type === 'Food') { var mm = (S().menu || []).filter(function (x) { return x.id === me.id; })[0]; if (mm) { mm.aliases = mm.aliases || []; if (mm.aliases.indexOf(cl.read) < 0) mm.aliases.push(cl.read); } }
                cl.item = me.id; cl.custom = false; cl.name = me.name; cl.type = me.type; cl.unit = me.unit; cl.menuPrice = me.price;
                if (me.price != null) { cl.rate = me.price; cl.amount = r2(num(cl.qty || 1) * me.price); drop(cl, ['item', 'price', 'math']); } else drop(cl, ['item']);
                return later(true);
              }
              if (f === 'name') { cl.name = el.value.trim(); return later(); }
              if (f === 'meal') { cl.meal = el.value; return later(); }
              if (f === 'day') { cl.day = +el.value; if (+el.value > 0) drop(cl, ['day']); return later(true); }
              if (f === 'qty') { cl.qty = el.value === '' ? '' : r2(el.value); cl.amount = r2(num(el.value) * num(cl.rate)); var a = $('[data-f="amount"]', row0); if (a) a.value = cl.amount; drop(cl, ['qty', 'math']); }
              if (f === 'rate') { cl.rate = el.value === '' ? '' : r2(el.value); cl.amount = r2(num(cl.qty || 1) * num(el.value)); var a2 = $('[data-f="amount"]', row0); if (a2) a2.value = cl.amount; drop(cl, ['price', 'math']); }
              if (f === 'amount') { cl.amount = r2(el.value); drop(cl, ['price', 'math']); }
              el.classList.remove('bad'); later();
            });
          });
        });
        $$('[data-add]').forEach(function (btn) {
          btn.onclick = function () {
            var bk = liveB(), d = +btn.dataset.add;
            bk.charges = bk.charges || []; bk.charges.push({ id: 'c-' + uid().slice(0, 10), kind: 'item', type: 'Food', day: d, meal: 'Lunch', item: '', name: '', qty: 1, rate: '', amount: 0, flags: ['item'] });
            later(true);
          };
        });
        $$('[data-billok]').forEach(function (btn) { btn.onclick = function () { var x = (liveB().bills || []).filter(function (y) { return y.id === btn.dataset.billok; })[0]; if (x) { x.flags = []; later(true); } }; });
        $('#exd').oninput = function () { liveB().extrasDiscount = r2(this.value); var e = A.validateBooking(liveB(), S()).extrasDiscount; if (e) { toast(e, true); liveB().extrasDiscount = 0; } later(); };
        $('#stg').onchange = function () { liveB().stmtGst = this.checked; later(); };
        $$('[data-doc]').forEach(function (btn) { btn.onclick = function () { clearTimeout(fsTimer); if (btn._ready) return sendDoc(liveB(), 'statement', btn); save().then(function () { sendDoc(liveB(), 'statement', btn); }); }; });
        bindSyncCard();

        /* ---- bill photo → text (Sheet / Google Drive OCR) → lines ---- */
        function scanFile(file, lang) {
          var bk = liveB();
          $('#scanBox').innerHTML = '<p class="small">Saving the photo…</p>';
          /* food bills are read by OCR, so they keep more detail than ID photos */
          compressImage(file, { maxBytes: 450 * 1024, side: 2000 }).then(function (out) {
            var did = 'bill-' + uid(), rec = { id: did, kind: 'Food bill', mime: out.blob.type || 'image/jpeg', size: out.blob.size, w: out.w, h: out.h, createdAt: nowISO(), name: A.cleanName((bk.no || '') + ' food bill ' + today() + ' ' + did.slice(-4)) + '.jpg', local: true };
            return filePut(did, out.blob).then(function () { bk = liveB(); bk.billDocs = bk.billDocs || []; bk.billDocs.push(rec); bk.updatedAt = nowISO(); return save(true); }).then(function () { return readBill(did, out.blob, lang || 'hi'); });
          }).catch(function (e) { $('#scanBox').innerHTML = '<div class="warn">Could not save the photo: ' + esc(e.message || e) + '</div>'; });
        }
        function readBill(did, blob, lang) {
          var st = S();
          if (!cloudReady()) { $('#scanBox').innerHTML = '<div class="warn">Photo saved. Reading needs Cloud sync (More → Settings). Add the items by hand below.</div>'; return; }
          if (!navigator.onLine) { $('#scanBox').innerHTML = '<div class="warn">Photo saved. You are offline: add the items by hand, or try the photo again with internet.</div>'; return; }
          $('#scanBox').innerHTML = '<p class="small">Reading the bill… (about 10 seconds)</p>';
          return toB64(blob).then(function (b64) {
            return fetch(st.syncUrl, { method: 'POST', redirect: 'follow', body: JSON.stringify(authOf({ action: 'ocr', bookingId: bid, docId: did, mime: blob.type || 'image/jpeg', lang: lang, data: b64 })) }).then(function (r) { return r.text(); });
          }).then(function (t) {
            var j; try { j = JSON.parse(t); } catch (e) { throw new Error('Unexpected reply from Google. Update Code.gs to version 1.8 and deploy a new version.'); }
            if (!j.ok) throw new Error(j.error || 'Could not read the bill');
            var res = A.parseBill(j.text, liveB(), S(), { day: +$('#scanDay').value, meal: $('#scanMeal').value });
            fsScan = { did: did, blob: blob, lang: lang, text: j.text, res: res };
            review();
          }).catch(function (e) { $('#scanBox').innerHTML = '<div class="warn">' + esc(e.message || e) + ' The photo is saved; add the items by hand below.</div>'; });
        }
        function review() {
          var res = fsScan.res, bk = liveB(), ls = res.lines, bad = ls.filter(function (l) { return l.flags.length; }).length;
          var days = []; ls.forEach(function (l) { if (l.day && days.indexOf(l.day) < 0) days.push(l.day); });
          var busy = days.filter(function (d) { return (bk.charges || []).some(function (x) { return num(x.day) === d && num(x.amount); }); });
          var h = '<div class="ok">Read ' + ls.length + ' line' + (ls.length === 1 ? '' : 's') + (days.length ? ' for ' + days.map(function (d) { return 'Day ' + d; }).join(', ') : '') + ' · ' + inr(res.sum) + (bad ? ' · <b style="color:var(--red)">' + bad + ' to check</b>' : '') + '</div>' +
            (res.flags.indexOf('total') >= 0 ? '<div class="warn">The bill total is ' + inr(res.total) + ' but the lines read add up to ' + inr(res.sum) + '.</div>' : '') +
            (res.flags.indexOf('empty') >= 0 ? '<div class="warn">No items could be read from this photo.</div>' : '') +
            '<div class="scanlist">' + ls.map(function (l) { return '<div class="' + (l.flags.length ? 'bad' : '') + '"><span>' + (l.day ? 'D' + l.day + ' · ' : '') + esc(l.name) + ' × ' + l.qty + '</span><b>' + inr(l.amount) + '</b></div>'; }).join('') + '</div>' +
            busy.map(function (d) { var have = A.sum((bk.charges || []).filter(function (x) { return num(x.day) === d; }), function (x) { return x.amount; }); return '<div class="fld choose" data-busy="' + d + '"><span>Day ' + d + ' already has ' + inr(have) + ' of food & services. What should this bill do?</span><label class="chk"><input type="radio" name="busy' + d + '" value="replace"> Replace what is on Day ' + d + '</label><label class="chk"><input type="radio" name="busy' + d + '" value="add"> Add on top</label></div>'; }).join('') +
            '<div class="actions"><button type="button" class="btn primary" id="scanAdd"' + (ls.length ? '' : ' disabled') + '>Add to the booking</button><button type="button" class="btn" id="scanEn">Read again (English)</button><button type="button" class="btn" id="scanHi">Read again (Hindi)</button><button type="button" class="btn" id="scanX">Cancel</button></div>' +
            '<details class="fld"><summary>What Google read</summary><pre class="ocr">' + esc(fsScan.text) + '</pre></details>';
          $('#scanBox').innerHTML = h;
          $('#scanEn').onclick = function () { readBill(fsScan.did, fsScan.blob, 'en'); };
          $('#scanHi').onclick = function () { readBill(fsScan.did, fsScan.blob, 'hi'); };
          $('#scanX').onclick = function () { fsScan = null; $('#scanBox').innerHTML = '<p class="small">Cancelled. The photo stays saved with the booking.</p>'; };
          $('#scanAdd').onclick = function () {
            var choice = {}, missing = [];
            busy.forEach(function (d) { var x = $('input[name="busy' + d + '"]:checked'); if (x) choice[d] = x.value; else missing.push(d); });
            if (missing.length) return toast('Choose Replace or Add on top for Day ' + missing.join(', Day '), true);
            var bk2 = liveB(), billId = 'bl-' + uid().slice(0, 10);
            bk2.charges = (bk2.charges || []).filter(function (x) { return !(choice[num(x.day)] === 'replace'); });
            res.lines.forEach(function (l) {
              bk2.charges.push({ id: 'c-' + uid().slice(0, 10), kind: 'item', type: l.type, day: l.day || 0, meal: l.type === 'Food' ? l.meal : '', item: l.item, name: l.name, unit: l.unit, qty: l.qty, rate: l.rate, amount: l.amount, menuPrice: l.menuPrice, read: l.read, raw: l.raw, billId: billId, flags: l.flags.slice() });
            });
            bk2.bills = bk2.bills || []; bk2.bills.push({ id: billId, docId: fsScan.did, at: nowISO(), lang: fsScan.lang, total: res.total, sum: res.sum, flags: res.flags.filter(function (f) { return f === 'total' || f === 'empty'; }) });
            fsScan = null; A.applyCharges(bk2); bk2.updatedAt = nowISO();
            save().then(function () { toast('Bill added' + (bad ? ': fix the lines in red' : '')); render(); });
          };
        }
        $('#bcam').onchange = function () { if (this.files[0]) scanFile(this.files[0]); this.value = ''; };
        $('#bup').onchange = function () { if (this.files[0]) scanFile(this.files[0]); this.value = ''; };
      }
    };
  };

  /* ---------- RECORD PAYMENT / REFUND ---------- */
  routes.pay = function (arg) {
    var parts = arg.split('/'), b = booking(parts[0]), refund = parts[1] === 'refund';
    if (!b) return { title: 'Not found', html: empty('This booking no longer exists.'), back: '#/bookings' };
    var c = calc(b);
    var suggested = refund ? Math.max(-c.outstanding, 0) : Math.max(c.outstanding, 0);
    var html = '<div class="card"><b>' + esc(b.guestName) + '</b> · ' + esc(roomsLabel(b)) + '<div class="big3"><div><small>Bill</small><b>' + inr(c.total) + '</b></div><div><small>Received</small><b>' + inr(c.received) + '</b></div><div><small>Balance</small><b>' + inr(c.outstanding) + '</b></div></div></div>' +
      '<form id="pf" class="card" novalidate><h3>' + (refund ? 'Refund to guest' : 'Payment received') + '</h3>' +
      field('Amount ₹', '<input name="amount" type="number" inputmode="decimal" min="0" step="any" value="' + (suggested ? suggested : '') + '">') +
      '<div class="two">' + field('Date', '<input name="date" type="date" value="' + today() + '">') +
      field('Method', '<select name="method">' + options(A.METHODS, refund ? 'UPI' : (b.source !== 'Direct Booking' && !c.received ? 'Online Platform' : 'UPI')) + '</select>') + '</div>' +
      field('Transaction reference', '<input name="ref" placeholder="UPI / card / bank reference (optional)">') +
      '<div id="perr"></div><button class="btn primary big" type="submit">Save ' + (refund ? 'refund' : 'payment') + '</button></form>';
    return {
      title: refund ? 'Record refund' : 'Record payment', html: html, back: '#/guest/' + b.id, tab: 'bookings', after: function () {
        $('#pf').onsubmit = function (ev) {
          ev.preventDefault();
          var f = this, amt = r2(f.elements.amount.value), d = A.isDate(f.elements.date.value) ? f.elements.date.value : today();
          if (!(amt > 0)) return ($('#perr').innerHTML = '<div class="warn">Enter the amount ' + (refund ? 'refunded' : 'received') + ' (that is the payment itself, so it cannot be left empty).</div>');
          if (!refund && amt > c.outstanding + 0.005 && !confirm('This is more than the balance of ' + inr(c.outstanding) + '. Save anyway?')) return;
          data.payments.push({ id: uid(), bookingId: b.id, type: refund ? 'refund' : 'payment', amount: amt, date: d, method: f.elements.method.value, ref: f.elements.ref.value.trim(), createdAt: nowISO(), updatedAt: nowISO() });
          b.updatedAt = nowISO();
          if (!refund && b.holdWhole === false && unitOf(b) && A.isActive(b) && b.status !== 'Checked Out' && confirm('Payment received. Close the ' + unitOf(b).name + ' for ' + fmtShort(b.checkIn) + '–' + fmtShort(b.checkOut) + ' now?')) setWhole(b, true);
          save().then(function () { toast((refund ? 'Refund ' : 'Payment ') + inr(amt) + ' saved'); location.replace('#/guest/' + b.id); });
        };
      }
    };
  };


  /* ---------- QUERIES (enquiries, kept apart from bookings) ---------- */
  var qFilter = { q: '', status: 'Open' };
  function queryCard(q) {
    var st = q.status === 'Closed' ? (q.outcome === 'Booked' ? 'Closed · Booked' : 'Closed · Not booked') : q.status;
    var cls = q.status === 'Open' ? 'st-cancelled' : q.status === 'Answered' ? 'st-confirmed' : (q.outcome === 'Booked' ? 'st-checked-in' : 'st-checked-out');
    var age = Math.floor((Date.now() - new Date(q.createdAt || nowISO()).getTime()) / 864e5);
    return '<a class="card bk" href="#/query/' + q.id + '"><div class="bk-top"><b>' + esc(q.name) + '</b><span class="st ' + cls + '">' + esc(st) + '</span></div>' +
      '<div class="bk-mid">' + esc(q.channel || 'Other') + ' · received ' + fmtShort(A.queryDate(q)) + (q.status !== 'Closed' && age >= 1 ? ' · ' + age + ' day' + (age > 1 ? 's' : '') + ' old' : '') + '</div>' +
      '<div class="bk-mid">' + (A.isDate(q.checkIn) ? fmtShort(q.checkIn) + ' → ' + fmtShort(q.checkOut) : 'Dates not given') + (num(q.quote) ? ' · quoted ' + inr(q.quote) : '') + (q.phone ? ' · ☎ ' + esc(q.phone) : '') + '</div>' +
      (q.couponCode ? '<div class="flag fl-pending">Coupon ' + esc(q.couponCode) + '</div>' : (A.couponCandidates(data, today()).some(function (x) { return x.id === q.id; }) ? '<div class="flag fl-overdue">Offer a coupon?</div>' : '')) + '</a>';
  }
  routes.queries = function () {
    var html = '<a class="cta small" href="#/qnew">' + icon('plus') + 'Add New Query</a>' +
      '<div class="searchbar"><input id="qq" type="search" placeholder="Search name, phone, channel, date…" value="' + esc(qFilter.q) + '"></div>' +
      '<div class="chips" id="qchips">' + ['Open', 'Answered', 'Closed', 'All'].map(function (x) { return '<button class="chip' + (qFilter.status === x ? ' on' : '') + '" data-v="' + x + '">' + x + '</button>'; }).join('') + '</div><div id="qlist"></div>' +
      '<a class="card navrow" href="#/conversion"><b>Query conversion by channel</b><small>Which channels turn enquiries into bookings</small></a>';
    return {
      title: 'Queries', tab: 'queries', html: html, after: function () {
        function draw() {
          var t = qFilter.q.toLowerCase().trim();
          var list = (data.queries || []).filter(function (q) {
            if (qFilter.status !== 'All' && q.status !== qFilter.status) return false;
            return !t || [q.name, q.phone, q.email, q.channel, q.checkIn, fmtDate(q.checkIn), A.queryDate(q), q.message].join(' ').toLowerCase().indexOf(t) >= 0;
          }).sort(function (a, b) { return String(a.createdAt) < String(b.createdAt) ? 1 : -1; });
          $('#qlist').innerHTML = '<div class="count">' + list.length + ' quer' + (list.length === 1 ? 'y' : 'ies') + '</div>' +
            (list.length ? list.map(queryCard).join('') : empty(data.queries.length ? 'No queries here.' : 'No queries yet. Add one when a guest asks about a stay.'));
        }
        $('#qq').oninput = function () { qFilter.q = this.value; draw(); };
        $$('#qchips .chip').forEach(function (c) { c.onclick = function () { qFilter.status = c.dataset.v; $$('#qchips .chip').forEach(function (x) { x.classList.toggle('on', x === c); }); draw(); }; });
        draw();
      }
    };
  };
  function queryForm(q, isNew) {
    var s = S();
    var html = '<form id="qf" class="card" novalidate><h3>' + (isNew ? 'New query' : 'Edit query') + '</h3>' +
      field('Guest name', '<input name="name" value="' + esc(q.name) + '" autocomplete="off">') +
      '<div class="two">' + field('Mobile', '<input name="phone" type="tel" inputmode="tel" value="' + esc(q.phone) + '">') + field('Email', '<input name="email" type="email" value="' + esc(q.email) + '">') + '</div>' +
      '<div class="two">' + field('Channel', '<select name="channel">' + options(s.sources, q.channel) + '</select>') + field('Received on', '<input name="date" type="date" value="' + esc(q.date) + '">') + '</div>' +
      '<div class="two">' + field('Check-in (if given)', '<input name="checkIn" type="date" value="' + esc(q.checkIn) + '">') + field('Check-out', '<input name="checkOut" type="date" value="' + esc(q.checkOut) + '">') + '</div>' +
      '<div class="three">' + field('Adults', '<input name="adults" type="number" inputmode="numeric" min="1" value="' + esc(q.adults) + '">') + field('Children', '<input name="children" type="number" inputmode="numeric" min="0" value="' + esc(q.children) + '">') +
      field('Room', '<select name="roomId"><option value="">Any</option>' + options(A.activeRooms(s), q.roomId) + '</select>') + '</div>' +
      field('Quoted amount ₹ (whole stay)', '<input name="quote" type="number" inputmode="decimal" min="0" step="any" value="' + esc(q.quote) + '">', '', 'Goes into the thank-you message and becomes the room charges if it turns into a booking.') +
      field('What they asked', '<textarea name="message" rows="2">' + esc(q.message) + '</textarea>') +
      field('Internal notes', '<textarea name="notes" rows="2">' + esc(q.notes) + '</textarea>') +
      field('Status', '<select name="status">' + options(A.QUERY_STATUSES, q.status) + '</select>') +
      '<div id="closeBox" class="' + (q.status === 'Closed' ? '' : 'hide') + '">' + field('Outcome', '<select name="outcome">' + options(A.QUERY_OUTCOMES, q.outcome || 'Booked') + '</select>') +
      field('Reason if not booked', '<input name="lostReason" value="' + esc(q.lostReason) + '" placeholder="Price, dates full, no reply…">') + '</div>' +
      '<div id="qerr"></div><button class="btn primary big" type="submit">Save query</button>' + (isNew ? '' : '<button class="btn danger" type="button" id="qdel">Delete query</button>') + '</form>';
    return {
      title: isNew ? 'New query' : 'Edit query', tab: 'queries', back: '#/queries', html: html, after: function () {
        var f = $('#qf');
        f.elements.status.onchange = function () { $('#closeBox').classList.toggle('hide', this.value !== 'Closed'); };
        f.onsubmit = function (ev) {
          ev.preventDefault();
          ['name', 'phone', 'email', 'channel', 'date', 'checkIn', 'checkOut', 'roomId', 'message', 'notes', 'status', 'outcome', 'lostReason'].forEach(function (k) { q[k] = String(f.elements[k].value || '').trim(); });
          q.adults = Math.max(0, Math.round(num(f.elements.adults.value))); q.children = Math.max(0, Math.round(num(f.elements.children.value)));
          q.quote = r2(f.elements.quote.value);
          var err = q.checkIn && q.checkOut && A.nights(q.checkIn, q.checkOut) < 1 ? 'Check-out must be after check-in.' : '';
          if (err) { $('#qerr').innerHTML = '<div class="warn">' + esc(err) + '</div>'; return; }
          if (q.status !== 'Closed') q.outcome = '';
          if (q.status === 'Answered' && !q.answeredAt) q.answeredAt = nowISO();
          if (q.status === 'Closed' && !q.closedAt) q.closedAt = nowISO();
          if (q.status !== 'Closed') q.closedAt = '';
          q.updatedAt = nowISO();
          if (isNew) { q.id = uid(); q.createdAt = nowISO(); data.queries.push(q); }
          else { var i = data.queries.findIndex(function (x) { return x.id === q.id; }); data.queries[i] = q; }
          save().then(function () {
            if (A.isConverted(q) && !q.bookingId) { toast('Query closed as booked — now fill in the booking'); location.replace('#/new/fromQuery=' + q.id); }
            else { toast('Query saved'); location.replace('#/query/' + q.id); }
          });
        };
        var d = $('#qdel');
        if (d) d.onclick = function () {
          if (!confirm('Delete this query for ' + gname(q) + '? This cannot be undone.' + (q.bookingId ? ' Its booking stays.' : ''))) return;
          data.queries = data.queries.filter(function (x) { return x.id !== q.id; });
          save().then(function () { toast('Query deleted'); location.replace('#/queries'); });
        };
      }
    };
  }
  routes.qnew = function () {
    return queryForm({ name: '', phone: '', email: '', channel: 'Direct Booking', date: today(), checkIn: '', checkOut: '', adults: 2, children: 0, roomId: '', quote: '', message: '', notes: '', status: 'Open', outcome: '', lostReason: '' }, true);
  };
  routes.qedit = function (id) {
    var q = query(id);
    if (!q) return { title: 'Not found', html: empty('This query no longer exists.'), back: '#/queries', tab: 'queries' };
    return queryForm(JSON.parse(JSON.stringify(q)), false);
  };
  function queryMessages(q) {
    var s = S(), biz = s.businessName, n = A.isDate(q.checkIn) && A.isDate(q.checkOut) ? A.nights(q.checkIn, q.checkOut) : 0, token = num(s.tokenAmount) || 500;
    var stay = n ? '\n\nFor your stay from ' + fmtDate(q.checkIn) + ' to ' + fmtDate(q.checkOut) + ' (' + n + ' night' + (n > 1 ? 's' : '') + ', ' + q.adults + ' adult' + (q.adults == 1 ? '' : 's') + (num(q.children) ? ', ' + q.children + ' child' + (q.children == 1 ? '' : 'ren') : '') + ')' + (num(q.quote) ? ', the total comes to ' + inr(q.quote) + '.' : ', we have rooms available.') : (num(q.quote) ? '\n\nOur quote for your stay is ' + inr(q.quote) + '.' : '');
    return [
      { key: 'thanks', label: 'Thanks for your enquiry', text: 'Namaste ' + firstName(q.name) + ', thank you for your enquiry with ' + biz + '. We are delighted you are thinking of staying with us.' + stay + '\n\nIf you would like to go ahead, just reply here and we will hold the room for you with a token amount of ' + inr(token) + (s.upiId ? ' (UPI: ' + s.upiId + ')' : '') + '. Happy to answer any questions about the rooms, food or getting here.\n\nWarm regards,\n' + biz },
      { key: 'followup', label: 'Follow-up', text: 'Namaste ' + firstName(q.name) + ', just checking in on your enquiry with ' + biz + (n ? ' for ' + fmtDate(q.checkIn) : '') + '. Rooms do fill up quickly, so let us know if you would like us to hold one for you. Happy to help with anything else.\n\n' + biz }
    ];
  }
  function couponMessage(q) {
    var s = S(), biz = s.businessName, n = A.isDate(q.checkIn) && A.isDate(q.checkOut) ? A.nights(q.checkIn, q.checkOut) : 0;
    var off = q.couponType === 'pct' ? num(q.couponValue) + '% off' : inr(q.couponValue) + ' off', after = A.quoteAfterCoupon(q);
    return 'Namaste ' + firstName(q.name) + ', we still have a lovely room ready for you at ' + biz + (A.isDate(q.checkIn) ? ' for ' + fmtDate(q.checkIn) + (n ? ' (' + n + ' night' + (n > 1 ? 's' : '') + ')' : '') : '') + '.\n\n' +
      'As a special offer for booking directly with us, here is ' + off + ': use code ' + q.couponCode + '.' +
      (num(q.quote) ? ' Your stay comes to ' + inr(after) + ' instead of ' + inr(q.quote) + '.' : '') +
      '\n\nThe offer is valid until ' + (A.isDate(q.checkIn) ? fmtDate(q.checkIn) : 'your check-in') + '. Just reply here to confirm and we will hold the room for you.\n\nWarm regards,\n' + biz;
  }
  function couponCard(q) {
    if (q.status === 'Closed') return q.couponCode ? '<div class="card"><h3>Coupon</h3>' + row('Code', esc(q.couponCode) + ' (' + (q.couponType === 'pct' ? num(q.couponValue) + '%' : inr(q.couponValue)) + ')') + '</div>' : '';
    var cand = A.couponCandidates(data, today()).some(function (x) { return x.id === q.id; });
    var free = A.isDate(q.checkIn) ? A.freeRooms(data, q.checkIn, q.checkOut, q.roomId).length : null;
    var head = cand ? '<div class="alert amber" style="margin-bottom:10px">Arriving ' + (q.checkIn === today() ? 'today' : 'tomorrow') + ', not booked yet, and ' + free + ' room' + (free === 1 ? '' : 's') + ' still free. A coupon may close it.</div>'
      : (free === 0 ? '<p class="small">All rooms are booked for these dates, so no coupon is needed.</p>' : '');
    return '<div class="card"><h3>Offer a coupon</h3>' + head +
      (q.couponCode ? row('Current offer', esc(q.couponCode) + ' · ' + (q.couponType === 'pct' ? num(q.couponValue) + '% off' : inr(q.couponValue) + ' off')) + (num(q.quote) ? row('Price after coupon', inr(A.quoteAfterCoupon(q))) : '') +
        '<div class="actions">' + (q.phone ? '<a class="btn wa" target="_blank" rel="noopener" href="' + waLink(q.phone, couponMessage(q)) + '">WhatsApp: Send coupon offer</a>' : '') + '<button class="btn" id="cpdel">Remove coupon</button></div>' :
        '<div class="actions">' + ['5', '10', '15'].map(function (v) { return '<button class="btn" data-cp="' + v + '">' + v + '% off</button>'; }).join('') +
        '<button class="btn" data-cp="pct">Custom %</button><button class="btn" data-cp="amt">Custom ₹</button></div>' +
        '<p class="small">The coupon is carried into the booking when this query is closed as booked, and comes off before GST.</p>') + '</div>';
  }
  routes.query = function (id) {
    var q = query(id);
    if (!q) return { title: 'Not found', html: empty('This query no longer exists.'), back: '#/queries', tab: 'queries' };
    var b = q.bookingId ? booking(q.bookingId) : null;
    var html = '<div class="card hero"><div class="bk-top"><b class="name">' + esc(gname(q)) + '</b><span class="st ' + (q.status === 'Open' ? 'st-cancelled' : q.status === 'Answered' ? 'st-confirmed' : (q.outcome === 'Booked' ? 'st-checked-in' : 'st-checked-out')) + '">' + esc(q.status + (q.status === 'Closed' ? ' · ' + (q.outcome || '') : '')) + '</span></div>' +
      '<div class="bk-mid">' + esc(q.channel) + ' · received ' + fmtDate(A.queryDate(q)) + '</div>' +
      '<div class="bk-mid">' + (A.isDate(q.checkIn) ? fmtDate(q.checkIn) + ' → ' + fmtDate(q.checkOut) : 'Dates not given') + ' · ' + q.adults + ' adult(s)' + (num(q.children) ? ', ' + q.children + ' child(ren)' : '') + (q.roomId ? ' · ' + esc(roomName(q.roomId)) : '') + '</div>' +
      (num(q.quote) ? '<div class="bk-mid">Quoted ' + inr(q.quote) + '</div>' : '') +
      (q.phone ? '<div class="bk-mid"><a href="tel:' + esc(q.phone) + '">☎ ' + esc(q.phone) + '</a></div>' : '') + (q.email ? '<div class="bk-mid">' + esc(q.email) + '</div>' : '') + '</div>' +
      '<div class="actions">' + (q.status === 'Open' ? '<button class="btn primary" id="qans">Mark Answered</button>' : '') +
      (q.status !== 'Closed' ? '<button class="btn primary" id="qbook">Closed · Booked</button><button class="btn" id="qlost">Closed · Not booked</button>' : '') +
      (A.isConverted(q) && !b ? '<a class="btn primary" href="#/new/fromQuery=' + q.id + '">Create the booking</a>' : '') +
      (b ? '<a class="btn" href="#/guest/' + b.id + '">Open booking</a>' : '') + '<a class="btn" href="#/qedit/' + q.id + '">Edit</a>' +
      (q.status === 'Closed' ? '<button class="btn" id="qreopen">Reopen</button>' : '') + '</div>' +
      couponCard(q) +
      '<div class="card"><h3>Send</h3><div class="actions">' + (q.phone ? queryMessages(q).map(function (m) { return '<a class="btn wa" data-qmsg="' + m.key + '" target="_blank" rel="noopener" href="' + waLink(q.phone, m.text) + '">WhatsApp: ' + esc(m.label) + '</a>'; }).join('') : '<p class="small">Add a mobile number to send WhatsApp messages.</p>') + '</div>' +
      '<p class="small">Sending the thank-you marks the query as Answered.</p></div>' +
      (q.message || q.notes || q.lostReason ? '<div class="card"><h3>Notes</h3>' + (q.message ? '<p><b>Asked:</b> ' + esc(q.message) + '</p>' : '') + (q.notes ? '<p><b>Internal:</b> ' + esc(q.notes) + '</p>' : '') + (q.lostReason ? '<p><b>Not booked because:</b> ' + esc(q.lostReason) + '</p>' : '') + '</div>' : '') + syncCard();
    return {
      title: 'Query', tab: 'queries', back: '#/queries', html: html, after: function () {
        function set(o, msg, next) { Object.keys(o).forEach(function (k) { q[k] = o[k]; }); q.updatedAt = nowISO(); save().then(function () { toast(msg); if (next) location.replace(next); else render(); }); }
        var a = $('#qans'); if (a) a.onclick = function () { set({ status: 'Answered', answeredAt: q.answeredAt || nowISO() }, 'Marked as answered'); };
        var bk = $('#qbook'); if (bk) bk.onclick = function () { set({ status: 'Closed', outcome: 'Booked', closedAt: nowISO() }, 'Closed as booked — now fill in the booking', '#/new/fromQuery=' + q.id); };
        var l = $('#qlost'); if (l) l.onclick = function () { var r = prompt('Why didn’t it turn into a booking? (optional)', q.lostReason || ''); if (r === null) return; set({ status: 'Closed', outcome: 'Not booked', lostReason: r.trim(), closedAt: nowISO() }, 'Closed as not booked'); };
        var ro = $('#qreopen'); if (ro) ro.onclick = function () { set({ status: 'Answered', outcome: '', closedAt: '' }, 'Query reopened'); };
        $$('[data-cp]').forEach(function (btn) {
          btn.onclick = function () {
            var v = btn.dataset.cp, type = 'pct', val = v;
            if (v === 'pct' || v === 'amt') {
              var ans = prompt(v === 'pct' ? 'Coupon % (1–100)' : 'Coupon amount in ₹'); if (ans === null) return;
              val = num(String(ans).replace(/[₹,%\s]/g, '')); type = v;
              if (!(val > 0) || (type === 'pct' && val > 100) || (type === 'amt' && num(q.quote) && val >= num(q.quote))) return toast('Enter a sensible ' + (type === 'pct' ? 'percentage' : 'amount') + '.', true);
            }
            set({ couponType: type, couponValue: r2(val), couponCode: A.couponCode(S().couponPrefix, val, type), couponOfferedAt: nowISO() }, 'Coupon ready — now send it on WhatsApp');
          };
        });
        var cd = $('#cpdel'); if (cd) cd.onclick = function () { set({ couponType: '', couponValue: '', couponCode: '', couponOfferedAt: '' }, 'Coupon removed'); };
        bindSyncCard();
        $$('[data-qmsg="thanks"]').forEach(function (x) { x.addEventListener('click', function () { if (q.status === 'Open') { q.status = 'Answered'; q.answeredAt = nowISO(); q.updatedAt = nowISO(); save(); setTimeout(render, 400); } }); });
      }
    };
  };
  var cvMonth = null;
  routes.conversion = function () {
    cvMonth = cvMonth || thisMonth();
    var from = A.monthStart(cvMonth), to = A.monthEnd(cvMonth), r = A.queryConversion(data, from, to), keys = Object.keys(r.byChannel);
    var html = '<div class="noprint">' + field('Queries received in', '<input type="month" id="cvm" value="' + cvMonth + '">') + '</div>' +
      '<div class="printhead">' + esc(S().businessName) + ' — Query conversion, ' + fmtMonth(cvMonth) + '</div>' +
      '<div class="tiles">' + tile('Queries', String(r.total.queries), r.total.open + ' open · ' + r.total.answered + ' answered') + tile('Converted', r.total.conversionPct + '%', r.total.booked + ' booked · ' + r.total.notBooked + ' not booked') + '</div>' +
      (keys.length ? '<div class="card"><table class="tbl"><tr><th>Channel</th><th>Queries</th><th>Open</th><th>Answered</th><th>Booked</th><th>Lost</th><th>Conv.</th></tr>' + keys.sort(function (a, b) { return r.byChannel[b].queries - r.byChannel[a].queries; }).map(function (k) {
        var x = r.byChannel[k]; return '<tr><td>' + esc(k) + '</td><td>' + x.queries + '</td><td>' + x.open + '</td><td>' + x.answered + '</td><td>' + x.booked + '</td><td>' + x.notBooked + '</td><td>' + x.conversionPct + '%</td></tr>';
      }).join('') + '</table></div>' : empty('No queries received in this month.')) +
      '<p class="small">Conversion = queries closed as booked ÷ all queries received that month. Open and answered queries count as not converted yet.</p>' + exportBar('cv');
    return {
      title: 'Query conversion', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#cvm').onchange = function () { if (this.value) { cvMonth = this.value; render(); } };
        $('#cvcsv').onclick = function () {
          var rows = [['Channel', 'Queries', 'Open', 'Answered', 'Closed booked', 'Closed not booked', 'Conversion %']];
          keys.forEach(function (k) { var x = r.byChannel[k]; rows.push([k, x.queries, x.open, x.answered, x.booked, x.notBooked, x.conversionPct]); });
          rows.push(['All', r.total.queries, r.total.open, r.total.answered, r.total.booked, r.total.notBooked, r.total.conversionPct]);
          deliverFile('query-conversion-' + cvMonth + '.csv', csv(rows), 'text/csv');
        };
      }
    };
  };


  /* ---------- IMPORT OLD QUERIES (CSV file or cells pasted from Numbers / Excel / Google Sheets) ---------- */
  var imp = { parsed: null, map: {}, monthFirst: false, result: null, fileName: '' };
  routes['import'] = function () {
    var batches = {};
    (data.queries || []).forEach(function (q) { if (q.importBatch) batches[q.importBatch] = (batches[q.importBatch] || 0) + 1; });
    var html = '<div class="card"><h3>1. Bring in your old queries</h3><p class="small">Either pick a CSV file exported from Numbers, Excel or Google Sheets, or copy the cells (including the heading row) and paste them below. Use the template for the exact columns, or your own columns — you match them in step 2.</p>' +
      field('CSV file', '<input type="file" id="impfile" accept=".csv,.txt,text/csv,text/plain">') +
      field('…or paste cells here', '<textarea id="imppaste" rows="4" placeholder="Copy from Numbers with the heading row, then paste"></textarea>') +
      field('Dates in my sheet are written', '<select id="impdmy"><option value="dmy"' + (imp.monthFirst ? '' : ' selected') + '>Day first (19/10/2026) — India</option><option value="mdy"' + (imp.monthFirst ? ' selected' : '') + '>Month first (10/19/2026)</option></select>') +
      '<button class="btn primary" id="impread">Read my data</button><div id="impmsg"></div></div><div id="impmap"></div><div id="imppreview"></div>' +
      (Object.keys(batches).length ? '<div class="card"><h3>Earlier imports</h3>' + Object.keys(batches).map(function (b) {
        return '<div class="pay"><div><b>' + batches[b] + ' queries</b><br><small>Imported ' + fmtDate(new Date(Number(b.replace(/\D/g, '')) || Date.now()).toISOString().slice(0, 10)) + '</small></div><button class="btn sm danger" data-undo="' + esc(b) + '">Undo</button></div>';
      }).join('') + '</div>' : '');
    return {
      title: 'Import old queries', tab: 'more', back: '#/backup', html: html, after: function () {
        $('#imppaste').oninput = function () { if (this.value.trim()) $('#impfile').value = ''; };
        $('#impfile').onchange = function () { if (this.files.length) $('#imppaste').value = ''; };
        $('#impdmy').onchange = function () { imp.monthFirst = this.value === 'mdy'; if (imp.parsed) preview(); };
        $('#impread').onclick = function () {
          var f = $('#impfile').files[0], pasted = $('#imppaste').value;
          function go(text, name) {
            var p = A.parseCSV(text);
            if (!p.header.length || !p.rows.length) { $('#impmsg').innerHTML = '<div class="warn">No rows found. Include the heading row and at least one query.</div>'; return; }
            imp.parsed = p; imp.fileName = name; imp.map = A.guessColumns(p.header); imp.result = null;
            $('#impmsg').innerHTML = '<div class="ok">Found ' + p.rows.length + ' rows and ' + p.header.length + ' columns in ' + esc(name) + '.</div>';
            drawMap(); preview();
          }
          if (f) { var rd = new FileReader(); rd.onload = function () { go(rd.result, f.name); }; rd.onerror = function () { toast('Could not read that file.', true); }; rd.readAsText(f); }
          else if (pasted.trim()) go(pasted, 'pasted cells');
          else toast('Choose a CSV file or paste your cells first.', true);
        };
        $$('[data-undo]').forEach(function (b) {
          b.onclick = function () {
            var id = b.dataset.undo, n = data.queries.filter(function (q) { return q.importBatch === id; }).length;
            if (!confirm('Remove the ' + n + ' queries from this import? Queries you have since turned into bookings keep their bookings.')) return;
            data.queries = data.queries.filter(function (q) { return q.importBatch !== id; });
            save().then(function () { toast('Import undone'); render(); });
          };
        });
      }
    };
    function drawMap() {
      var p = imp.parsed, opts = '<option value="">— not in my sheet —</option>' + p.header.map(function (h, i) { return '<option value="' + i + '">' + esc(h || ('Column ' + (i + 1))) + (p.rows[0] && p.rows[0][i] ? ' (e.g. ' + esc(String(p.rows[0][i]).slice(0, 18)) + ')' : '') + '</option>'; }).join('');
      $('#impmap').innerHTML = '<div class="card"><h3>2. Check where each column goes</h3><p class="small">Matched automatically from your headings. Change any that are wrong. Fields marked * are needed.</p>' +
        A.IMPORT_FIELDS.map(function (fd) { return field(fd.label + (fd.required ? ' *' : ''), '<select data-imp="' + fd.key + '">' + opts + '</select>'); }).join('') + '</div>';
      $$('[data-imp]').forEach(function (sel) {
        var v = imp.map[sel.dataset.imp]; sel.value = v === undefined ? '' : String(v);
        sel.onchange = function () { imp.map[sel.dataset.imp] = sel.value === '' ? undefined : Number(sel.value); preview(); };
      });
    }
    function preview() {
      if (!imp.parsed) return;
      if (imp.map.name === undefined) { $('#imppreview').innerHTML = '<div class="warn">Choose which column holds the guest name.</div>'; return; }
      var r = A.buildImport(imp.parsed, imp.map, { monthFirst: imp.monthFirst, settings: S(), batch: 'imp-' + Date.now() }, data.queries);
      imp.result = r;
      var st = { Open: 0, Answered: 0, Booked: 0, 'Not booked': 0 };
      r.queries.forEach(function (q) { st[q.status === 'Closed' ? q.outcome : q.status]++; });
      $('#imppreview').innerHTML = '<div class="card"><h3>3. Preview</h3><div class="tiles">' + tile('Will import', String(r.queries.length), st.Open + ' open · ' + st.Answered + ' answered · ' + st.Booked + ' booked · ' + st['Not booked'] + ' not booked') +
        tile('Not imported', String(r.skipped.length + r.duplicates), r.duplicates + ' already in the app · ' + r.skipped.length + ' missing name/date', r.skipped.length ? 'warnv' : '') + '</div>' +
        (r.warnings ? '<p class="small">' + r.warnings + ' row(s) had something the app couldn’t read (a date, room or email). They are still imported, with the original text kept in Notes so nothing is lost.</p>' : '') +
        (r.queries.length ? '<table class="tbl"><tr><th>Guest</th><th>Received</th><th>Channel</th><th>Status</th></tr>' + r.queries.slice(0, 8).map(function (q) {
          return '<tr><td>' + esc(q.name) + '</td><td>' + fmtShort(q.date) + '</td><td>' + esc(q.channel) + '</td><td>' + esc(q.status === 'Closed' ? q.outcome : q.status) + '</td></tr>';
        }).join('') + '</table>' + (r.queries.length > 8 ? '<p class="small">…and ' + (r.queries.length - 8) + ' more.</p>' : '') : '') +
        '<div class="actions" style="margin-top:12px">' + (r.queries.length ? '<button class="btn primary" id="impgo">Import ' + r.queries.length + ' queries</button>' : '') +
        (r.skipped.length ? '<button class="btn" id="impskip">Download rows not imported</button>' : '') + '</div></div>';
      var g = $('#impgo');
      if (g) g.onclick = function () {
        var n = r.queries.length;
        if (!confirm('Add ' + n + ' old queries to the app? You can undo this import later.')) return;
        Array.prototype.push.apply(data.queries, r.queries);
        save().then(function () { toast(n + ' queries imported'); imp.parsed = null; location.replace('#/queries'); qFilter.status = 'All'; render(); });
      };
      var sk = $('#impskip');
      if (sk) sk.onclick = function () {
        var rows = [['Line in your sheet', 'Why not imported'].concat(imp.parsed.header)];
        r.skipped.forEach(function (x) { rows.push([x.line, x.reason].concat(x.row)); });
        deliverFile('queries-not-imported.csv', csv(rows), 'text/csv');
      };
    }
  };


  /* ---------- ANALYTICS: filters, comparison, charts, Excel + PDF export ---------- */
  var an = { preset: 'lastMonth', seasonId: '', from: '', to: '', compare: 'previous', cfrom: '', cto: '', channels: [] };
  function allChannels() {
    var seen = {}, out = [];
    S().sources.concat((data.bookings || []).map(function (b) { return b.source; }), (data.queries || []).map(function (q) { return q.channel; }))
      .forEach(function (c) { if (c && !seen[c]) { seen[c] = 1; out.push(c); } });
    return out;
  }
  function changeBadge(cur, prev, lowerIsBetter) {
    var p = A.pctChange(cur, prev);
    if (p === null) return prev === undefined ? '' : '<span class="chg">new</span>';
    var up = p > 0, good = lowerIsBetter ? !up : up;
    return '<span class="chg ' + (p === 0 ? '' : good ? 'good' : 'bad') + '">' + (p === 0 ? '±0%' : (up ? '▲ +' : '▼ ') + p + '%') + '</span>';
  }
  function kpi(label, cur, prev, fmt, lowerIsBetter) {
    var f = fmt === 'money' ? inr : fmt === 'pct' ? function (v) { return v + '%'; } : String;
    return '<div class="tile"><div class="tl">' + esc(label) + '</div><div class="tv">' + (cur === null ? '—' : f(cur)) + '</div><div class="ts">' +
      (prev !== undefined ? (prev === null ? '' : 'vs ' + f(prev) + ' ') + changeBadge(cur, prev, lowerIsBetter) : '') + '</div></div>';
  }
  function barsHtml(title, rows, fmt, hasCmp) {
    var max = Math.max.apply(null, rows.map(function (r) { return Math.max(r.a || 0, r.b || 0); }).concat([1]));
    var f = fmt === 'money' ? inr : String;
    return '<div class="card chart"><h3>' + esc(title) + '</h3>' + (rows.length ? rows.map(function (r) {
      return '<div class="brow"><div class="blab">' + esc(r.label) + '</div><div class="bbars"><div class="bar a" style="width:' + Math.max(0.5, (r.a || 0) / max * 100) + '%"></div><span class="bval">' + f(r.a || 0) + '</span>' +
        (hasCmp ? '<div class="bar b" style="width:' + Math.max(0.5, (r.b || 0) / max * 100) + '%"></div><span class="bval muted">' + f(r.b || 0) + '</span>' : '') + '</div></div>';
    }).join('') : '<p class="small">No data in this period.</p>') +
      (hasCmp && rows.length ? '<div class="legend2"><span class="sw a"></span>This period <span class="sw b"></span>Comparison</div>' : '') + '</div>';
  }
  function lineSvg(title, cur, cmp) {
    var a = cur.series.points, b = cmp ? cmp.series.points : [], n = Math.max(a.length, b.length);
    if (!n) return '';
    var W = 340, H = 170, L = 46, R = 8, T = 10, B = 26;
    var max = Math.max.apply(null, a.concat(b).map(function (p) { return p.taxable; }).concat([1]));
    function xy(i, v) { return [(L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1))).toFixed(1), (T + (H - T - B) * (1 - v / max)).toFixed(1)]; }
    function path(pts, cls) { return pts.length ? '<polyline class="' + cls + '" points="' + pts.map(function (p, i) { return xy(i, p.taxable).join(','); }).join(' ') + '"/>' : ''; }
    var grid = [0, 0.5, 1].map(function (g) { var y = (T + (H - T - B) * (1 - g)).toFixed(1); return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" class="gl"/><text x="' + (L - 4) + '" y="' + (Number(y) + 3) + '" text-anchor="end" class="ax">' + esc(inr(max * g).replace('₹', '₹')) + '</text>'; }).join('');
    function lab(p) { if (!p) return ''; return cur.series.unit === 'month' ? fmtMonth(p.key).slice(0, 3) + ' ' + p.key.slice(2, 4) : fmtShort(p.key); }
    var xl = [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, arr) { return arr.indexOf(v) === i; }).map(function (i) { return '<text x="' + xy(i, 0)[0] + '" y="' + (H - 8) + '" text-anchor="' + (i === n - 1 && n > 1 ? 'end' : i === 0 && n > 1 ? 'start' : 'middle') + '" class="ax">' + esc(lab(a[i])) + '</text>'; }).join('');
    return '<div class="card chart"><h3>' + esc(title) + '</h3><svg viewBox="0 0 ' + W + ' ' + H + '" class="lsvg" role="img" aria-label="' + esc(title) + '">' + grid + path(b, 'lb') + path(a, 'la') + xl + '</svg>' +
      '<div class="legend2"><span class="sw a"></span>This period (by ' + cur.series.unit + ')' + (cmp ? ' <span class="sw b"></span>Comparison' : '') + '</div></div>';
  }
  routes.analytics = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    var t = today(), s = data.settings, seasons = s.seasons.filter(function (x) { return A.isDate(x.from) && A.isDate(x.to); });
    if (an.preset === 'season' && !an.seasonId && seasons.length) an.seasonId = seasons[0].id || seasons[0].name;
    var range = A.periodRange(an.preset, t, { settings: s, seasonId: an.seasonId, from: an.from, to: an.to });
    var crange = range ? A.comparisonRange(range, an.compare, { from: an.cfrom, to: an.cto }) : null;
    var chans = allChannels(), sel = an.channels;
    var filters = '<div class="card noprint"><h3>Filters</h3>' +
      field('Period', '<select id="anp">' + options([{ id: 'lastWeek', name: 'Last week (Mon–Sun)' }, { id: 'thisWeek', name: 'This week' }, { id: 'lastMonth', name: 'Last month' }, { id: 'thisMonth', name: 'This month to date' }, { id: 'last30', name: 'Last 30 days' }, { id: 'thisFY', name: 'This financial year (from 1 April)' }, { id: 'lastFY', name: 'Last financial year' }, { id: 'lastYear', name: 'Last calendar year' }, { id: 'thisYear', name: 'This calendar year to date' }, { id: 'season', name: 'Season' }, { id: 'custom', name: 'Custom dates' }], an.preset) + '</select>') +
      (an.preset === 'season' ? (seasons.length ? field('Season', '<select id="ans">' + options(seasons.map(function (x) { return { id: x.id || x.name, name: x.name + ' (' + fmtShort(x.from) + ' – ' + fmtShort(x.to) + ')' }; }), an.seasonId) + '</select>') : '<div class="warn">No seasons yet. Add them in More → Settings → Season rate card.</div>') : '') +
      (an.preset === 'custom' ? '<div class="two">' + field('From', '<input type="date" id="anf" value="' + esc(an.from) + '">') + field('To', '<input type="date" id="ant" value="' + esc(an.to) + '">') + '</div>' : '') +
      field('Compare with', '<select id="anc">' + options([{ id: 'previous', name: 'Previous period' }, { id: 'lastYear', name: 'Same period last year' }, { id: 'custom', name: 'Custom dates' }, { id: 'none', name: 'No comparison' }], an.compare) + '</select>') +
      (an.compare === 'custom' ? '<div class="two">' + field('Compare from', '<input type="date" id="acf" value="' + esc(an.cfrom) + '">') + field('Compare to', '<input type="date" id="act" value="' + esc(an.cto) + '">') + '</div>' : '') +
      '<div class="fld"><span>Channels</span><div class="chips wrap" id="anch"><button class="chip' + (!sel.length ? ' on' : '') + '" data-ch="">All channels</button>' +
      chans.map(function (c) { return '<button class="chip' + (sel.indexOf(c) >= 0 ? ' on' : '') + '" data-ch="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div></div>';
    if (!range) return { title: 'Analytics', tab: 'reports', back: '#/reports', html: filters + empty(an.preset === 'season' ? 'Choose a season.' : 'Choose a valid from and to date.'), after: bindAn };
    var cur = A.analytics(data, range.from, range.to, sel), cmp = crange ? A.analytics(data, crange.from, crange.to, sel) : null, c = cmp || {};
    var hasCmp = !!cmp, chLabel = sel.length ? sel.join(', ') : 'All channels';
    var head = '<div class="anhead"><div class="printhead">' + esc(s.businessName) + ' — Performance report</div><b>' + esc(range.label) + '</b>: ' + fmtDate(range.from) + ' – ' + fmtDate(range.to) +
      (cmp ? '<br><span class="small">Compared with ' + esc(crange.label.toLowerCase()) + ': ' + fmtDate(crange.from) + ' – ' + fmtDate(crange.to) + '</span>' : '') + '<br><span class="small">Channels: ' + esc(chLabel) + '</span></div>';
    var P = function (k) { return hasCmp ? c[k] : undefined; };
    var tiles = '<div class="tiles">' + kpi('Gross revenue', cur.gross, P('gross'), 'money') + kpi('Net after commission', cur.net, P('net'), 'money') +
      kpi('Room nights', cur.nights, P('nights')) + kpi('Occupancy', cur.occupancyPct, P('occupancyPct'), 'pct') +
      kpi('Avg room rate / night', cur.adr, P('adr'), 'money') + kpi('Bookings', cur.bookings, P('bookings')) +
      kpi('Queries', cur.queries, P('queries')) + kpi('Query conversion', cur.conversionPct, P('conversionPct'), 'pct') +
      kpi('Money collected', cur.collected, P('collected'), 'money') + kpi('Coupons given', cur.coupon, P('coupon'), 'money', true) +
      kpi('Commission paid', cur.commission, P('commission'), 'money', true) + (cur.profit !== null ? kpi('Profit after expenses', cur.profit, P('profit'), 'money') : kpi('Cancellations', cur.cancellations, P('cancellations'), null, true)) + '</div>';
    var names = {}; Object.keys(cur.byChannel).concat(cmp ? Object.keys(c.byChannel) : []).forEach(function (k) { names[k] = 1; });
    var list = Object.keys(names).sort(function (a, b) { return ((cur.byChannel[b] || {}).taxable || 0) - ((cur.byChannel[a] || {}).taxable || 0); });
    var gx = function (o, k, f) { return o && o[k] ? (o[k][f] || 0) : 0; };
    var charts = lineSvg('Gross revenue over time', cur, cmp) +
      barsHtml('Gross revenue by channel', list.map(function (k) { return { label: k, a: gx(cur.byChannel, k, 'taxable'), b: hasCmp ? gx(c.byChannel, k, 'taxable') : 0 }; }), 'money', hasCmp) +
      barsHtml('Bookings by channel', list.map(function (k) { return { label: k, a: gx(cur.byChannel, k, 'bookings'), b: hasCmp ? gx(c.byChannel, k, 'bookings') : 0 }; }), null, hasCmp) +
      barsHtml('Queries converted by channel', list.filter(function (k) { return gx(cur.byChannel, k, 'queries') || (hasCmp && gx(c.byChannel, k, 'queries')); }).map(function (k) { return { label: k + ' (' + gx(cur.byChannel, k, 'converted') + '/' + gx(cur.byChannel, k, 'queries') + ')', a: gx(cur.byChannel, k, 'converted'), b: hasCmp ? gx(c.byChannel, k, 'converted') : 0 }; }), null, hasCmp);
    var table = '<div class="card"><h3>By channel</h3><table class="tbl"><tr><th>Channel</th><th>Gross</th><th>Net</th><th>Nights</th><th>Conv.</th>' + (hasCmp ? '<th>Change</th>' : '') + '</tr>' +
      list.map(function (k) { var x = cur.byChannel[k] || {}, y = hasCmp ? (c.byChannel[k] || {}) : {}; return '<tr><td>' + esc(k) + '</td><td>' + inr(x.taxable || 0) + '</td><td>' + inr(x.net || 0) + '</td><td>' + (x.nights || 0) + '</td><td>' + (x.queries ? x.conversionPct + '%' : '—') + '</td>' + (hasCmp ? '<td>' + changeBadge(x.taxable || 0, y.taxable || 0) + '</td>' : '') + '</tr>'; }).join('') +
      '</table><p class="small">Gross = after discounts and coupons, before GST. Revenue counts nights stayed in the period; money collected counts payments received in it.' + (sel.length ? ' Expenses and profit are shown only for All channels.' : '') + '</p></div>';
    var actions = '<div class="actions noprint"><button class="btn primary" id="anx">Download Excel</button><button class="btn" id="anpdf">Save as PDF</button></div>';
    return {
      title: 'Analytics', tab: 'reports', back: '#/reports', html: filters + head + actions + tiles + charts + table + feedbackSummary() + actions.replace('id="anx"', 'id="anx2"').replace('id="anpdf"', 'id="anpdf2"'), after: function () {
        bindAn();
        function fileBase() { return 'athulyam-report-' + range.from + '-to-' + range.to + (sel.length ? '-' + sel.join('-').replace(/[^A-Za-z0-9]+/g, '') : ''); }
        function excel() {
          var okCh = function (src) { return !sel.length || sel.indexOf(src) >= 0; };
          var bRows = [['Guest', 'Channel', 'Room', 'Check-in', 'Check-out', 'Nights', 'Status', 'Room ₹', 'Food ₹', 'Other ₹', 'Discount ₹', 'Coupon', 'Coupon ₹', 'Gross excl GST ₹', 'GST ₹', 'Total bill ₹', 'Commission ₹', 'Net ₹', 'Received ₹', 'Outstanding ₹']];
          data.bookings.filter(function (b) { return okCh(b.source) && b.checkIn <= range.to && b.checkOut > range.from && (A.isActive(b) || A.isCancelled(b)); }).sort(function (a, b) { return a.checkIn < b.checkIn ? -1 : 1; }).forEach(function (b) {
            var k = calc(b), M = function (v) { return { v: v, s: 'money' }; };
            bRows.push([b.guestName, b.source, roomsLabel(b), b.checkIn, b.checkOut, k.nights, b.status, M(k.room), M(k.food), M(k.additional + k.cancelFee), M(k.discount), k.couponLabel || '', M(k.coupon), M(k.taxable), M(k.gst), M(k.total), M(k.commission), M(k.net), M(k.received), M(k.outstanding)]);
          });
          var qRows = [['Received', 'Guest', 'Channel', 'Check-in', 'Check-out', 'Quote ₹', 'Status', 'Outcome', 'Coupon']];
          data.queries.filter(function (q) { var d = A.queryDate(q); return okCh(q.channel) && d >= range.from && d <= range.to; }).forEach(function (q) { qRows.push([A.queryDate(q), q.name, q.channel, q.checkIn || '', q.checkOut || '', { v: num(q.quote), s: 'money' }, q.status, q.outcome || '', q.couponCode || '']); });
          var u8 = AHXlsx.report(cur, cmp, { business: s.businessName, label: range.label, cmpLabel: crange ? crange.label : '', channelsLabel: chLabel, generated: fmtDate(t), bookingRows: bRows, queryRows: qRows });
          deliverFile(fileBase() + '.xlsx', u8, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        }
        function pdf() { var old = document.title; document.title = fileBase(); window.print(); setTimeout(function () { document.title = old; }, 1500); }
        ['anx', 'anx2'].forEach(function (id) { $('#' + id).onclick = excel; });
        ['anpdf', 'anpdf2'].forEach(function (id) { $('#' + id).onclick = pdf; });
      }
    };
    function bindAn() {
      var g = function (id) { return $('#' + id); };
      g('anp').onchange = function () { an.preset = this.value; if (an.preset === 'custom' && !an.from) { var lm = A.periodRange('lastMonth', today()); an.from = lm.from; an.to = lm.to; } render(); };
      if (g('ans')) g('ans').onchange = function () { an.seasonId = this.value; render(); };
      if (g('anf')) g('anf').onchange = function () { an.from = this.value; render(); };
      if (g('ant')) g('ant').onchange = function () { an.to = this.value; render(); };
      g('anc').onchange = function () { an.compare = this.value; if (an.compare === 'custom' && !an.cfrom) { an.cfrom = an.from || ''; an.cto = an.to || ''; } render(); };
      if (g('acf')) g('acf').onchange = function () { an.cfrom = this.value; render(); };
      if (g('act')) g('act').onchange = function () { an.cto = this.value; render(); };
      $$('#anch .chip').forEach(function (b) {
        b.onclick = function () {
          var v = b.dataset.ch;
          if (!v) an.channels = [];
          else { var i = an.channels.indexOf(v); if (i >= 0) an.channels.splice(i, 1); else an.channels.push(v); }
          render();
        };
      });
    }
  };

  /* ---------- TODAY ---------- */
  routes.today = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    var t = today(), dr = A.dailyReport(data, t);
    function sec(title, list, msg) { return '<h2>' + title + ' (' + list.length + ')</h2>' + (list.length ? list.map(function (b) { return bookingCard(b, { phone: true }); }).join('') : empty(msg)); }
    return { title: 'Today', tab: 'home', back: '#/home', html: '<div class="today-line">' + fmtDate(t) + '</div>' + sec('Arriving today', dr.checkIns, 'No arrivals today.') + sec('Departing today', dr.checkOuts, 'No departures today.') + sec('In-house tonight', dr.inHouse, 'No guests in-house tonight.') };
  };

  /* ---------- FUTURE BOOKINGS ---------- */
  var futQ = '';
  routes.future = function () {
    var data = view(); /* 2.4.0 */
    var html = '<div class="searchbar"><input id="fq" type="search" placeholder="Search guest, date, room, platform" value="' + esc(futQ) + '"></div><div id="fl"></div>';
    return {
      title: 'Future bookings', tab: 'bookings', back: '#/home', html: html, after: function () {
        function draw() {
          var q = futQ.toLowerCase().trim();
          var list = A.futureBookings(data, today()).filter(function (b) {
            return !q || [b.guestName, b.phone, roomsLabel(b), b.source, b.checkIn, fmtDate(b.checkIn), b.checkOut].join(' ').toLowerCase().indexOf(q) >= 0;
          });
          $('#fl').innerHTML = list.length ? list.map(function (b) { return bookingCard(b, { phone: true }); }).join('') : empty('No future bookings found.', '<a class="btn primary" href="#/new">Add booking</a>');
        }
        $('#fq').oninput = function () { futQ = this.value; draw(); }; draw();
      }
    };
  };

  routes.pending = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    var t = today();
    var list = A.outstandingAll(data).sort(function (a, b) { return a.b.checkIn < b.b.checkIn ? -1 : 1; });
    var owed = list.filter(function (x) { return x.c.outstanding > 0; }), refunds = list.filter(function (x) { return x.c.outstanding < 0; });
    return {
      title: 'Pending payments', tab: 'home', back: '#/home', html: '<div class="tiles">' + tile('Guests owe you', inr(A.sum(owed, function (x) { return x.c.outstanding; })), owed.length + ' booking(s)') +
        tile('You owe (refunds)', inr(A.sum(refunds, function (x) { return -x.c.outstanding; })), refunds.length + ' booking(s)') + '</div>' +
        '<h2>Balances due</h2>' + (owed.length ? owed.map(function (x) { return bookingCard(x.b, { phone: true }); }).join('') : empty('No balances due.')) +
        (refunds.length ? '<h2>Refunds / overpaid</h2>' + refunds.map(function (x) { return bookingCard(x.b, { phone: true }); }).join('') : '')
    };
  };

  /* ---------- ROOM CALENDAR + availability + cleaning ---------- */
  var calMonth = null;
  /* Platform blocks covering this room on this night (the 4BHK counts as all its rooms). */
  function extAt(roomId, ds) { return A.extOverlaps(liveExt(), { id: '__cal__', rooms: [{ roomId: roomId }], checkIn: ds, checkOut: A.addDays(ds, 1) }, S(), data.bookings); }
  /* v2.0.9: platform clash for a stay on one night, judged by the stay's own rooms (so a 4BHK closure caused by one of its rooms is not a clash) */
  function extClashFor(b, ds) { return A.extOverlaps(liveExt(), { id: b.id, status: b.status, rooms: (b.rooms || []), roomId: b.roomId, checkIn: ds, checkOut: A.addDays(ds, 1) }, S(), data.bookings).some(function (x) { return !A.isOwnEcho(x, b); }); }
  /* Version 2.0: the room calendar draws each stay as one bar with the guest's name. Tap (or drag with a mouse)
     across empty nights to start a booking for those dates. */
  function roomsNav(on) {
    if (!canRoute('housekeeping')) return '';
    return '<div class="seg noprint"><a href="#/calendar" class="' + (on === 'cal' ? 'on' : '') + '">' + icon('calendar') + 'Calendar</a><a href="#/housekeeping" class="' + (on === 'hk' ? 'on' : '') + '">' + icon('broom') + 'Housekeeping</a></div>';
  }
  routes.calendar = function () {
    var data = view(); /* 2.4.0 */
    calMonth = calMonth || thisMonth();
    var s = data.settings, rooms = A.activeRooms(s), dim = A.daysInMonth(calMonth), t = today();
    var wd = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    var head = '<tr><th class="rn">Room</th>';
    for (var d = 1; d <= dim; d++) {
      var ds = calMonth + '-' + pad(d), dow = new Date(ds + 'T00:00:00').getDay();
      head += '<th class="' + (ds === t ? 'tday' : '') + (dow === 0 || dow === 6 ? ' wkend' : '') + '"><small>' + wd[dow] + '</small>' + d + '</th>';
    }
    head += '</tr>';
    function cellInfo(r, ds) {
      var bk = data.bookings.filter(function (b) { return A.blockedIds(A.roomIds(b), s).indexOf(r.id) >= 0 && !(b.holdWhole === false && (r.includes || []).length && A.roomIds(b).indexOf(r.id) < 0) && (A.isActive(b) || b.status === 'Enquiry') && A.isDate(b.checkIn) && b.checkIn <= ds && b.checkOut > ds; });
      if (bk.length) {
        var b = bk[0], xclash = A.isActive(b) && extClashFor(b, ds);
        /* on the whole-house row (4BHK), two of its rooms booked by different guests is not a clash; it is one only when the 4BHK itself is booked too */
        var virt = (r.includes || []).length > 0, direct = bk.filter(function (x) { return A.roomIds(x).indexOf(r.id) >= 0; }).length;
        return { key: 'b:' + b.id, b: b, clash: (bk.length > 1 && (!virt || direct > 0)) || xclash };
      }
      var xs = extAt(r.id, ds);
      if (xs.length) return { key: 'x:' + xs[0].p + ':' + xs[0].s, x: xs[0] };
      return { key: '', free: true };
    }
    var body = rooms.map(function (r) {
      var cells = '<td class="rn" title="' + esc(r.name) + '">' + esc(r.name) + '</td>', d = 1;
      while (d <= dim) {
        var ds = calMonth + '-' + pad(d), ci = cellInfo(r, ds);
        if (ci.free) { cells += '<td class="free' + (ds < t ? ' past' : '') + '" data-room="' + esc(r.id) + '" data-date="' + ds + '"></td>'; d++; continue; }
        var run = 1, clash = !!ci.clash;
        while (d + run <= dim) { var nx = cellInfo(r, calMonth + '-' + pad(d + run)); if (nx.key !== ci.key) break; clash = clash || !!nx.clash; run++; }
        if (ci.b) {
          var b = ci.b, via = A.roomIds(b).indexOf(r.id) < 0, cont = b.checkIn < ds, more = b.checkOut > A.addDays(calMonth + '-' + pad(dim), 1);
          cells += '<td class="bk" colspan="' + run + '"><a class="cbar ' + (clash ? 'clash' : statusClass(b.status)) + (cont ? ' cont' : '') + (more ? ' more' : '') + (via ? ' via' : '') + '" href="' + (via && (r.includes || []).length ? '#/wholeopen/' + b.id : '#/guest/' + b.id) + '" title="' + esc(gname(b) + ' · ' + roomsLabel(b) + ' · ' + fmtShort(b.checkIn) + ' → ' + fmtShort(b.checkOut)) + '">' +
            (clash ? icon('alert') : '') + '<span>' + esc((via ? '↳ ' : '') + (run > 1 ? gname(b) : gname(b).split(' ')[0])) + '</span></a></td>';
        } else {
          cells += '<td class="bk" colspan="' + run + '"><a class="cbar ext" href="#/otablock/' + encodeURIComponent([ci.x.p, ci.x.u, ci.x.s, ci.x.e].join('|')) + '" title="Booked on ' + esc(A.otaName(ci.x.p)) + ' · ' + esc(roomName(ci.x.u)) + ' · ' + fmtShort(ci.x.s) + ' → ' + fmtShort(ci.x.e) + '"><span>' + esc(run > 2 ? A.otaName(ci.x.p) : otaShort(ci.x.p)) + '</span></a></td>';
        }
        d += run;
      }
      return '<tr>' + cells + '</tr>';
    }).join('');
    var html = roomsNav('cal') + '<div class="monthbar"><button class="btn sm icon-only" id="pm" aria-label="Previous month">' + icon('chev-left') + '</button><b>' + fmtMonth(calMonth) + '</b>' +
      '<span class="mb-r"><button class="btn sm" id="tm">Today</button><button class="btn sm icon-only" id="nm" aria-label="Next month">' + icon('chev-right') + '</button></span></div>' +
      (rooms.length ? '<div class="calwrap"><table class="cal">' + head + body + '</table></div>' : empty('Add rooms in Settings first.', '<a class="btn" href="#/settings">Settings</a>')) +
      '<p class="small legend"><span class="lg st-confirmed"></span>Confirmed <span class="lg st-checked-in"></span>In-house <span class="lg st-checked-out"></span>Left <span class="lg st-enquiry"></span>Enquiry <span class="lg ext"></span>Blocked on Airbnb / Booking.com / MMT <span class="lg clash"></span>Clash</p>' +
      '<p class="small">Tap an empty night to start a booking, then tap the last night to book several nights. With a mouse, drag across the nights.</p>' +
      '<div id="calpick" class="pickbar hide"></div>';
    return {
      title: 'Rooms', tab: 'calendar', html: html, after: function () {
        $('#pm').onclick = function () { calMonth = A.prevMonth(calMonth); render(); };
        $('#nm').onclick = function () { var d = new Date(Date.UTC(+calMonth.slice(0, 4), +calMonth.slice(5, 7), 1)); calMonth = d.toISOString().slice(0, 7); render(); };
        $('#tm').onclick = function () { calMonth = thisMonth(); render(); };
        var tc = $('.cal .tday'), wrap = $('.calwrap');
        if (tc && wrap) {
          tc.scrollIntoView({ inline: 'center', block: 'nearest' });
          var ln = document.createElement('div'); ln.className = 'todayline'; ln.style.left = (tc.offsetLeft + tc.offsetWidth / 2) + 'px'; ln.style.height = $('.cal').offsetHeight + 'px';
          wrap.appendChild(ln);
        }
        /* pick nights: tap start then end (touch), or drag (mouse) */
        var pick = null, bar = $('#calpick');
        function cellsBetween(room, a, z) { return $$('.cal td.free[data-room="' + room + '"]').filter(function (c) { return c.dataset.date >= a && c.dataset.date <= z; }); }
        function contiguous(room, a, z) { var n = A.nights(a, A.addDays(z, 1)); return cellsBetween(room, a, z).length === n; }
        function paint() {
          $$('.cal td.sel').forEach(function (c) { c.classList.remove('sel'); });
          if (!pick) { bar.classList.add('hide'); return; }
          cellsBetween(pick.room, pick.a, pick.z).forEach(function (c) { c.classList.add('sel'); });
          var n = A.nights(pick.a, A.addDays(pick.z, 1));
          bar.innerHTML = '<div><b>' + esc(roomName(pick.room)) + '</b><small>' + fmtShort(pick.a) + ' → ' + fmtShort(A.addDays(pick.z, 1)) + ' · ' + n + ' night' + (n > 1 ? 's' : '') + '</small></div>' +
            '<button class="btn primary sm" id="pkgo">Book</button><button class="btn sm" id="pkx" aria-label="Cancel">' + icon('x') + '</button>';
          bar.classList.remove('hide');
          $('#pkgo').onclick = function () { go('#/new/roomId=' + encodeURIComponent(pick.room) + '&checkIn=' + pick.a + '&checkOut=' + A.addDays(pick.z, 1)); };
          $('#pkx').onclick = function () { pick = null; paint(); };
        }
        var drag = null, skipClick = false;
        function tap(c) {
          if (pick && pick.room === c.dataset.room && !pick.done && c.dataset.date > pick.a && contiguous(pick.room, pick.a, c.dataset.date)) { pick.z = c.dataset.date; pick.done = true; }
          else pick = { room: c.dataset.room, a: c.dataset.date, z: c.dataset.date };
          paint();
        }
        $$('.cal td.free').forEach(function (c) {
          c.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') { e.preventDefault(); drag = { room: c.dataset.room, anchor: c.dataset.date, moved: false }; } });
          c.addEventListener('pointerenter', function () {
            if (!drag || c.dataset.room !== drag.room || c.dataset.date === drag.anchor && !drag.moved) return;
            var lo = c.dataset.date < drag.anchor ? c.dataset.date : drag.anchor, hi = c.dataset.date < drag.anchor ? drag.anchor : c.dataset.date;
            if (contiguous(drag.room, lo, hi)) { drag.moved = true; pick = { room: drag.room, a: lo, z: hi, done: true }; paint(); }
          });
          c.addEventListener('click', function () { if (skipClick) { skipClick = false; return; } tap(c); });
        });
        var onUp = function () { if (drag && drag.moved) skipClick = true; drag = null; };
        document.addEventListener('pointerup', onUp);
        window.addEventListener('hashchange', function rm() { document.removeEventListener('pointerup', onUp); window.removeEventListener('hashchange', rm); });
      }
    };
  };

  /* ---------- Version 2.0: HOUSEKEEPING board ----------
     Each room is Dirty, Cleaning or Ready. The status lives on the room in Settings (the old "clean" switch stays in
     step, so the Sheet and older app versions still understand it). Check-out marks the rooms Dirty. */
  var HK = { dirty: 'Dirty', cleaning: 'Cleaning', ready: 'Ready' };
  function hkOf(r) { if (r.clean !== false) return 'ready'; return r.hk === 'cleaning' ? 'cleaning' : 'dirty'; }
  function setHk(r, st) { r.hk = st; r.clean = st === 'ready'; r.hkAt = nowISO(); if (st === 'ready' && window.AHLaundry && AHLaundry.roomReady) AHLaundry.roomReady(r.id); }
  function physicalRooms() { return A.activeRooms(S()).filter(function (r) { return !(r.includes || []).length; }); }
  function roomToday(r, t) {
    var s = S(), on = function (b) { return A.blockedIds(A.roomIds(b), s).indexOf(r.id) >= 0 && A.isActive(b) && A.isDate(b.checkIn); };
    var stay = data.bookings.filter(function (b) { return on(b) && b.checkIn <= t && b.checkOut > t; })[0];
    var arr = data.bookings.filter(function (b) { return on(b) && b.checkIn === t && b.status !== 'Checked In'; })[0];
    var dep = data.bookings.filter(function (b) { return on(b) && b.checkOut === t && b.status !== 'Checked Out'; })[0];
    return { stay: stay, arr: arr, dep: dep };
  }
  routes.housekeeping = function () {
    var t = today(), rooms = physicalRoomsV();
    var list = rooms.map(function (r) { var x = roomToday(r, t); x.r = r; x.st = hkOf(r); x.urgent = !!(x.arr && x.st !== 'ready'); return x; })
      .sort(function (a, b) { return (b.urgent - a.urgent) || ({ dirty: 0, cleaning: 1, ready: 2 }[a.st] - { dirty: 0, cleaning: 1, ready: 2 }[b.st]); });
    var cnt = { dirty: 0, cleaning: 0, ready: 0 }; list.forEach(function (x) { cnt[x.st]++; });
    var html = roomsNav('hk') +
      '<div class="hkstats"><div class="hks dirty"><b>' + cnt.dirty + '</b><span>Dirty</span></div><div class="hks cleaning"><b>' + cnt.cleaning + '</b><span>Cleaning</span></div><div class="hks ready"><b>' + cnt.ready + '</b><span>Ready</span></div></div>' + (window.AHLaundry ? AHLaundry.hkCard() : '') +
      (list.length ? '<div class="hkgrid">' + list.map(function (x) {
        var r = x.r, who = x.stay ? 'In-house · ' + esc(gname(x.stay)) + (x.stay.checkOut === A.addDays(t, 1) ? ' · leaves tomorrow' : '') : x.dep ? 'Checking out today · ' + esc(gname(x.dep)) : 'Vacant';
        if (x.arr) who = (x.stay ? who + '<br>' : '') + '<b class="arr">Arriving today · ' + esc(gname(x.arr)) + '</b>';
        return '<div class="card hk hk-' + x.st + (x.urgent ? ' urgent' : '') + '"><div class="hk-top"><b>' + esc(r.name) + '</b><span class="hkchip ' + x.st + '">' + HK[x.st] + '</span></div>' +
          '<div class="hk-who">' + who + '</div>' + (x.urgent ? '<div class="hk-warn">' + icon('alert') + 'Guest arriving — room not ready</div>' : '') +
          (r.hkAt ? '<div class="hk-at">Updated ' + new Date(r.hkAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '</div>' : '') +
          '<div class="hkbtns">' + ['dirty', 'cleaning', 'ready'].map(function (k) { return '<button class="' + (x.st === k ? 'on ' + k : '') + '" data-hk="' + esc(r.id) + '" data-st="' + k + '">' + HK[k] + '</button>'; }).join('') + '</div></div>';
      }).join('') + '</div>' : empty('Add rooms in Settings first.', '<a class="btn" href="#/settings">Settings</a>')) +
      '<p class="small">Check-out marks a room Dirty by itself. Whole-house bookings (4BHK) show on each of its rooms. Status syncs with your other devices through Settings.</p>';
    return {
      title: 'Housekeeping', tab: 'calendar', html: html, after: function () {
        $$('[data-hk]').forEach(function (btn) {
          btn.onclick = function () {
            var r = S().rooms.filter(function (x) { return x.id === btn.dataset.hk; })[0]; if (!r) return;
            setHk(r, btn.dataset.st); save(); haptic(); render();
          };
        });
      }
    };
  };

  /* ---------- Version 2.0: DAILY CASH CLOSE ----------
     What the app recorded for a day (by payment method) against what was actually counted. Kept in Settings
     (last 120 days), so it reaches the other device and the Sheet with the next sync. Opening cash = the cash counted
     at the previous close. */
  /* 2.5.0: one cash close per property (owner, 15-12-2026). "All properties" keeps the whole-business close of
     earlier versions; a close made with a property picked counts only that property's payments and expenses. */
  function closes() { var s = S(); s.cashCloses = s.cashCloses || []; return s.cashCloses; }
  function cashPid() { var p = curProp(), m = me(); if (!p && m && m.role === 'partner' && (m.pids || []).length === 1) p = m.pids[0]; return p; }
  function closesFor(pid) { return closes().filter(function (c) { return (c.pid || '') === (pid || ''); }); }
  function closeOf(ds, pid) { return closesFor(pid).filter(function (c) { return c.date === ds; })[0]; }
  function prevClose(ds, pid) { return closesFor(pid).filter(function (c) { return c.date < ds; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0]; }
  function dayCash(ds, pid) {
    var dv = pid && PR ? PR.scope(data, pid) : data;
    var col = A.dailyReport(dv, ds).collections, m = col.byMethod;
    var exp = (dv.expenses || []).filter(function (e) { return e.date === ds; });
    var cashExp = A.sum(exp.filter(function (e) { return e.method === 'Cash'; }), function (e) { return e.amount; });
    var pc = prevClose(ds, pid), opening = pc ? num(pc.cashCounted) : 0;
    var out = { col: col, cash: num(m.Cash), upi: num(m.UPI), card: num(m.Card), bank: num(m['Bank Transfer']), cashExp: r2(cashExp), opening: opening, prev: pc };
    return out;
  }
  routes.cashclose = function (arg) {
    var pid = cashPid();
    if (role() === 'partner' && !pid) return { title: 'Daily cash close', tab: 'reports', back: '#/reports', html: empty('Pick a property at the top to close its cash.') };
    var ds = A.isDate(arg) ? arg : today(), x = dayCash(ds, pid), c = closeOf(ds, pid) || {};
    var outV = num(c.cashOut), expected = r2(x.opening + x.cash - x.cashExp - outV);
    function diffHtml(d) { d = r2(d); return Math.abs(d) < 0.5 ? '<span class="chg good">Matches</span>' : '<span class="chg bad">' + (d > 0 ? 'Extra ' : 'Short ') + inr(Math.abs(d)) + '</span>'; }
    var hist = closesFor(pid).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 14);
    var html = '<form id="ccf" novalidate>' +
      '<div class="monthbar"><a class="btn sm icon-only" href="#/cashclose/' + A.addDays(ds, -1) + '" aria-label="Previous day">' + icon('chev-left') + '</a><b>' + fmtDate(ds) + '</b>' +
      '<span class="mb-r">' + (ds !== today() ? '<a class="btn sm" href="#/cashclose/' + today() + '">Today</a>' : '') + (ds < today() ? '<a class="btn sm icon-only" href="#/cashclose/' + A.addDays(ds, 1) + '" aria-label="Next day">' + icon('chev-right') + '</a>' : '') + '</span></div>' +
      (c.at ? '<div class="ok">' + icon('check') + 'Closed ' + new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '. You can correct and save again.</div>' : '') +
      '<div class="card"><h3>' + icon('wallet') + 'Recorded in the app</h3>' +
      row('Cash received', inr(x.cash)) + row('UPI received', inr(x.upi)) + row('Card', inr(x.card)) + row('Bank transfer', inr(x.bank)) +
      row('Cash expenses paid', '− ' + inr(x.cashExp), 'muted') + row('Total collected (net of refunds)', inr(x.col.net), 'strong') +
      '<p class="small">' + x.col.count + ' payment' + (x.col.count === 1 ? '' : 's') + ' on this date. <a href="#/daily">Daily summary ›</a> · <a href="#/expenses">Expenses ›</a></p></div>' +
      '<div class="card"><h3>' + icon('cash') + 'Cash in hand</h3>' +
      row('Opening cash', inr(x.opening), x.prev ? '' : 'muted') + '<p class="small">' + (x.prev ? 'Counted at the close of ' + fmtDate(x.prev.date) + '.' : 'No earlier close: opening is ₹0. Enter today’s count to start.') + '</p>' +
      '<div class="two">' + field('Cash taken out / deposited', '<input name="cashOut" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.cashOut || '') + '">', '', 'To the bank or the owner.') +
      field('Cash counted now', '<input name="cashCounted" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.cashCounted == null ? '' : c.cashCounted) + '">') + '</div>' +
      '<div class="ccres" id="ccCash"></div></div>' +
      '<div class="card"><h3>' + icon('phone') + 'UPI & bank</h3>' +
      '<div class="two">' + field('UPI as per UPI app', '<input name="upiSeen" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.upiSeen == null ? '' : c.upiSeen) + '">', '', 'Today’s total in PhonePe / GPay / bank app.') +
      field('Bank credits seen', '<input name="bankSeen" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.bankSeen == null ? '' : c.bankSeen) + '">', '', 'Card + bank transfers.') + '</div>' +
      '<div class="ccres" id="ccUpi"></div></div>' +
      '<div class="card">' + field('Note', '<input name="note" value="' + esc(c.note || '') + '" placeholder="e.g. ₹200 given to staff for gas">') + '</div>' +
      '<button class="btn primary big" type="submit">' + icon('check') + (c.at ? 'Save corrected close' : 'Close the day') + '</button></form>' +
      '<h2>Recent closes</h2>' + (hist.length ? '<div class="card"><table class="tbl"><tr><th>Date</th><th>Cash</th><th>UPI</th><th>Bank</th></tr>' + hist.map(function (h) {
        function dd(v) { v = num(v); return Math.abs(v) < 0.5 ? '<span class="okc">✓</span>' : '<span class="due">' + (v > 0 ? '+' : '−') + inr(Math.abs(v)) + '</span>'; }
        return '<tr><td><a href="#/cashclose/' + h.date + '">' + fmtShort(h.date) + '</a></td><td>' + dd(h.cashDiff) + '</td><td>' + (h.upiSeen == null ? '—' : dd(h.upiDiff)) + '</td><td>' + (h.bankSeen == null ? '—' : dd(h.bankDiff)) + '</td></tr>';
      }).join('') + '</table></div>' : empty('No days closed yet.'));
    return {
      title: 'Daily cash close' + (pid && PR ? ' · ' + PR.label(S(), pid) : ''), tab: 'reports', back: '#/reports', html: html, after: function () {
        var f = $('#ccf');
        function vals() {
          var g = function (k) { var v = String(f.elements[k].value).trim(); return v === '' ? null : num(v); };
          var out = num(g('cashOut')), exp = r2(x.opening + x.cash - x.cashExp - out);
          return { cashOut: out, cashCounted: g('cashCounted'), upiSeen: g('upiSeen'), bankSeen: g('bankSeen'), expected: exp };
        }
        function show() {
          var v = vals();
          $('#ccCash').innerHTML = row('Expected cash', inr(v.expected), 'strong') + (v.cashCounted == null ? '<p class="small">Enter the cash counted to compare.</p>' : '<div class="row"><span>Difference</span><b>' + diffHtml(v.cashCounted - v.expected) + '</b></div>');
          $('#ccUpi').innerHTML = (v.upiSeen == null ? '' : '<div class="row"><span>UPI difference</span><b>' + diffHtml(v.upiSeen - x.upi) + '</b></div>') +
            (v.bankSeen == null ? '' : '<div class="row"><span>Bank difference</span><b>' + diffHtml(v.bankSeen - x.card - x.bank) + '</b></div>');
        }
        f.oninput = show; show();
        f.onsubmit = function (e) {
          e.preventDefault();
          var v = vals();
          if (v.cashCounted == null) { toast('Enter the cash counted first.', true); f.elements.cashCounted.focus(); return; }
          var list = closes().filter(function (c2) { return !(c2.date === ds && (c2.pid || '') === (pid || '')); });
          list.push({ date: ds, pid: pid || undefined, cashIn: x.cash, cashExp: x.cashExp, opening: x.opening, cashOut: v.cashOut, cashCounted: v.cashCounted, cashDiff: r2(v.cashCounted - v.expected),
            upi: x.upi, upiSeen: v.upiSeen, upiDiff: v.upiSeen == null ? null : r2(v.upiSeen - x.upi), bank: r2(x.card + x.bank), bankSeen: v.bankSeen, bankDiff: v.bankSeen == null ? null : r2(v.bankSeen - x.card - x.bank),
            note: f.elements.note.value.trim(), at: nowISO() });
          list.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
          S().cashCloses = JSON.parse(JSON.stringify(list.slice(-400)));
          save(); haptic(); toast('Day closed'); render();
        };
      }
    };
  };

  /* ---------- REPORTS hub ---------- */
  routes.reports = function () {
    var items = [['cashclose', 'Daily cash close', 'Cash, UPI and bank recorded vs counted'], ['analytics', 'Analytics & export', 'Compare periods and channels · Excel and PDF with charts'], ['daily', 'Daily summary', 'Check-ins, revenue, collections for any date'], ['monthly', 'Monthly summary', 'Revenue, occupancy, platforms, rooms, profit'],
      ['platform', 'Platform revenue', 'Bookings, commission and net by platform'], ['gst', 'GST summary', 'Taxable value and GST by rate for your CA'],
      ['conversion', 'Query conversion', 'Queries vs bookings by channel'], ['payouts', 'OTA payouts', 'Match what platforms paid you'], ['expenses', 'Expenses', 'Groceries, staff, bills and more'], ['pending', 'Pending payments', 'Who owes what']];
    var ic = { cashclose: 'wallet', analytics: 'chart', daily: 'calendar', monthly: 'calendar', platform: 'globe', gst: 'receipt', conversion: 'funnel', payouts: 'bank', expenses: 'cart', pending: 'rupee' };
    items = items.filter(function (i) { return canRoute(i[0]); });
    return { title: 'Reports', tab: 'reports', html: '<div class="card list">' + items.map(function (i) { return '<a class="li two-line" href="#/' + i[0] + '">' + icon(ic[i[0]] || 'chart') + '<span><b>' + i[1] + '</b><small>' + i[2] + '</small></span>' + icon('chev-right', 'end') + '</a>'; }).join('') + '</div>' };
  };
  function exportBar(id) { return '<div class="actions noprint"><button class="btn" id="' + id + 'csv">Export CSV</button><button class="btn" onclick="window.print()">Print / Save PDF</button></div>'; }

  var dailyDate = null;
  routes.daily = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    dailyDate = dailyDate || today();
    var r = A.dailyReport(data, dailyDate), rv = r.revenue, col = r.collections;
    var other = r2(col.byMethod.Card + col.byMethod['Bank Transfer'] + col.byMethod['Online Platform']);
    var html = '<div class="noprint">' + field('Report date', '<input type="date" id="dd" value="' + dailyDate + '">') + '</div>' +
      '<div class="printhead">' + esc(S().businessName) + ' — Daily summary, ' + fmtDate(dailyDate) + '</div>' +
      '<div class="tiles">' + tile('Check-ins', String(r.checkIns.length)) + tile('Check-outs', String(r.checkOuts.length)) + tile('In-house', String(r.inHouse.length)) + tile('New bookings', String(r.newBookings.length)) + '</div>' +
      '<div class="card"><h3>Revenue earned for this night</h3><p class="small">Each stay’s charges are spread evenly over its nights, so a booking is never counted twice.</p>' +
      row('Room revenue', inr(rv.room)) + row('Food revenue', inr(rv.food)) + row('Additional charges', inr(rv.additional)) + row('Cancellation fees', inr(rv.cancelFee)) + row('Discounts', '−' + inr(rv.discount)) + row('Coupons', '−' + inr(rv.coupon)) +
      row('Gross (excl. GST)', inr(rv.taxable), 'strong') + row('GST', inr(rv.gst)) + row('Total billed', inr(rv.billed), 'strong') + row('Platform commission', inr(rv.commission)) + row('Net after commission', inr(rv.net), 'strong') + '</div>' +
      '<div class="card"><h3>Money actually received on this date</h3>' + row('Cash', inr(col.byMethod.Cash)) + row('UPI', inr(col.byMethod.UPI)) + row('Card / bank / platform', inr(other)) +
      row('Refunds paid out', '−' + inr(col.refunds)) + row('Net collected', inr(col.net), 'strong') + '</div>' +
      '<div class="card"><h3>Other</h3>' + row('All outstanding guest balances (today)', inr(r.outstandingTotal)) + row('Expenses on this date', inr(r.expenses)) + '</div>' + exportBar('d');
    return {
      title: 'Daily summary', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#dd').onchange = function () { if (A.isDate(this.value)) { dailyDate = this.value; render(); } };
        $('#dcsv').onclick = function () {
          deliverFile('daily-summary-' + dailyDate + '.csv', csv([['Athulyam Homes daily summary', dailyDate], [], ['Check-ins', r.checkIns.length], ['Check-outs', r.checkOuts.length], ['In-house', r.inHouse.length], ['New bookings', r.newBookings.length],
            ['Room revenue', rv.room], ['Food revenue', rv.food], ['Additional', rv.additional], ['Cancellation fees', rv.cancelFee], ['Discounts', rv.discount], ['Coupons', rv.coupon], ['Gross excl GST', rv.taxable], ['GST', rv.gst], ['Total billed', rv.billed],
            ['Commission', rv.commission], ['Net after commission', rv.net], ['Cash collected', col.byMethod.Cash], ['UPI collected', col.byMethod.UPI], ['Other collected', other], ['Refunds', col.refunds], ['Net collected', col.net],
            ['Outstanding balances', r.outstandingTotal], ['Expenses', r.expenses]]), 'text/csv');
        };
      }
    };
  };

  var mMonth = null;
  routes.monthly = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    mMonth = mMonth || thisMonth();
    var r = A.monthlyReport(data, mMonth), rv = r.revenue;
    function grpTable(g, nameFn) {
      var keys = Object.keys(g);
      if (!keys.length) return '<p class="small">No revenue this month.</p>';
      return '<table class="tbl"><tr><th></th><th>Nights</th><th>Gross</th><th>Net</th></tr>' + keys.sort(function (a, b) { return g[b].taxable - g[a].taxable; }).map(function (k) {
        return '<tr><td>' + esc(nameFn ? nameFn(k) : k) + '</td><td>' + g[k].nights + '</td><td>' + inr(g[k].taxable) + '</td><td>' + inr(g[k].net) + '</td></tr>';
      }).join('') + '</table>';
    }
    var html = '<div class="noprint">' + field('Month', '<input type="month" id="mm" value="' + mMonth + '">') + '</div>' +
      '<div class="printhead">' + esc(S().businessName) + ' — Monthly summary, ' + fmtMonth(mMonth) + '</div>' +
      '<div class="tiles">' + tile('Bookings (arrivals)', String(r.bookings), r.cancellations + ' cancelled') + tile('Room nights sold', String(rv.nights), 'occupancy ' + r.occupancyPct + '%') +
      tile('Avg per room night', inr(r.avgPerNight), 'room only ' + inr(r.avgRoomRate)) + tile('Profit', inr(r.profit), 'after commission & expenses', r.profit < 0 ? 'neg' : '') + '</div>' +
      '<div class="card"><h3>Revenue earned (nights in this month)</h3>' + row('Room revenue', inr(rv.room)) + row('Food revenue', inr(rv.food)) + row('Other charges', inr(rv.additional)) + row('Cancellation fees', inr(rv.cancelFee)) +
      row('Discounts', '−' + inr(rv.discount)) + row('Coupons', '−' + inr(rv.coupon)) + row('Total gross revenue (excl. GST)', inr(rv.taxable), 'strong') + row('GST billed', inr(rv.gst)) + row('Platform commissions', '−' + inr(rv.commission)) + row('Net after commission', inr(rv.net), 'strong') + '</div>' +
      '<div class="card"><h3>Money</h3>' + row('Payments received this month', inr(r.collections.received)) + row('Refunds paid', '−' + inr(r.collections.refunds)) + row('Net collected', inr(r.collections.net), 'strong') +
      row('Pending on this month’s stays', inr(r.pending)) + row('Expenses', '−' + inr(r.expenses)) + row('Profit (net revenue − expenses)', inr(r.profit), 'strong') + '</div>' +
      '<div class="card"><h3>By booking platform</h3>' + grpTable(r.byPlatform) + '</div>' +
      '<div class="card"><h3>By room</h3>' + grpTable(r.byRoom, roomName) + '</div>' +
      '<div class="card"><h3>Expenses by category</h3>' + (Object.keys(r.expensesByCategory).length ? Object.keys(r.expensesByCategory).map(function (k) { return row(k, inr(r.expensesByCategory[k])); }).join('') : '<p class="small">No expenses recorded.</p>') + '</div>' + exportBar('m');
    return {
      title: 'Monthly summary', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#mm').onchange = function () { if (/^\d{4}-\d{2}$/.test(this.value)) { mMonth = this.value; render(); } };
        $('#mcsv').onclick = function () {
          var rows = [['Athulyam Homes monthly summary', mMonth], [], ['Bookings (arrivals)', r.bookings], ['Cancellations', r.cancellations], ['Room nights', rv.nights], ['Occupancy %', r.occupancyPct], ['Avg per room night', r.avgPerNight],
            ['Room revenue', rv.room], ['Food revenue', rv.food], ['Other charges', rv.additional], ['Cancellation fees', rv.cancelFee], ['Discounts', rv.discount], ['Coupons', rv.coupon], ['Gross excl GST', rv.taxable], ['GST', rv.gst], ['Commission', rv.commission], ['Net after commission', rv.net],
            ['Payments received', r.collections.received], ['Refunds', r.collections.refunds], ['Pending', r.pending], ['Expenses', r.expenses], ['Profit', r.profit], [], ['Platform', 'Nights', 'Gross', 'Commission', 'Net']];
          Object.keys(r.byPlatform).forEach(function (k) { var g = r.byPlatform[k]; rows.push([k, g.nights, g.taxable, g.commission, g.net]); });
          rows.push([], ['Room', 'Nights', 'Gross', 'Commission', 'Net']);
          Object.keys(r.byRoom).forEach(function (k) { var g = r.byRoom[k]; rows.push([roomName(k), g.nights, g.taxable, g.commission, g.net]); });
          rows.push([], ['Expense category', 'Amount']);
          Object.keys(r.expensesByCategory).forEach(function (k) { rows.push([k, r.expensesByCategory[k]]); });
          deliverFile('monthly-summary-' + mMonth + '.csv', csv(rows), 'text/csv');
        };
      }
    };
  };

  var pFrom = null, pTo = null;
  routes.platform = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    pFrom = pFrom || A.monthStart(thisMonth()); pTo = pTo || A.monthEnd(thisMonth());
    var r = A.platformReport(data, pFrom, pTo), keys = Object.keys(r);
    var tot = { bookings: 0, room: 0, food: 0, commission: 0, net: 0, collected: 0, outstanding: 0, taxable: 0 };
    keys.forEach(function (k) { Object.keys(tot).forEach(function (f) { tot[f] = r2(tot[f] + r[k][f]); }); });
    var html = '<div class="two noprint">' + field('From (arrival)', '<input type="date" id="pf1" value="' + pFrom + '">') + field('To', '<input type="date" id="pf2" value="' + pTo + '">') + '</div>' +
      '<div class="printhead">' + esc(S().businessName) + ' — Platform revenue, ' + fmtDate(pFrom) + ' to ' + fmtDate(pTo) + '</div>' +
      '<p class="small">Bookings are grouped by arrival date and counted once, with their full amounts.</p>' +
      (keys.length ? keys.sort(function (a, b) { return r[b].taxable - r[a].taxable; }).map(function (k) {
        var x = r[k];
        return '<div class="card"><h3>' + esc(k) + ' <span class="pill">' + x.bookings + ' booking' + (x.bookings === 1 ? '' : 's') + '</span></h3>' +
          row('Gross room revenue', inr(x.room)) + row('Food revenue', inr(x.food)) + row('Other / fees', inr(x.other)) + row('Discounts', '−' + inr(x.discount)) + row('Coupons', '−' + inr(x.coupon)) + row('Gross (excl. GST)', inr(x.taxable), 'strong') +
          row('Platform commission', '−' + inr(x.commission)) + row('Net after commission', inr(x.net), 'strong') + '<hr>' + row('Amount collected', inr(x.collected)) + row('Outstanding', inr(x.outstanding), x.outstanding > 0 ? 'due' : '') + '</div>';
      }).join('') + '<div class="card"><h3>All platforms</h3>' + row('Bookings', String(tot.bookings)) + row('Gross (excl. GST)', inr(tot.taxable)) + row('Commission', inr(tot.commission)) + row('Net', inr(tot.net), 'strong') + row('Collected', inr(tot.collected)) + row('Outstanding', inr(tot.outstanding)) + '</div>'
        : empty('No bookings arriving in this period.')) + exportBar('p');
    return {
      title: 'Platform revenue', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#pf1').onchange = function () { if (A.isDate(this.value)) { pFrom = this.value; render(); } };
        $('#pf2').onchange = function () { if (A.isDate(this.value)) { pTo = this.value; render(); } };
        $('#pcsv').onclick = function () {
          var rows = [['Platform', 'Bookings', 'Room revenue', 'Food revenue', 'Other', 'Discount', 'Gross excl GST', 'GST', 'Commission', 'Net after commission', 'Collected', 'Outstanding']];
          keys.forEach(function (k) { var x = r[k]; rows.push([k, x.bookings, x.room, x.food, x.other, x.discount, x.taxable, x.gst, x.commission, x.net, x.collected, x.outstanding]); });
          deliverFile('platform-revenue-' + pFrom + '-to-' + pTo + '.csv', csv(rows), 'text/csv');
        };
      }
    };
  };

  var gMonth = null;
  routes.gst = function () {
    gMonth = gMonth || thisMonth();
    var g = A.gstSummary(data, gMonth);
    var html = '<div class="noprint">' + field('Month', '<input type="month" id="gm" value="' + gMonth + '">') + '</div>' +
      '<div class="printhead">' + esc(S().businessName) + (S().gstin ? ' (GSTIN ' + esc(S().gstin) + ')' : '') + ' — GST summary, ' + fmtMonth(gMonth) + '</div>' +
      '<p class="small">Bills are dated on the check-out date. Only bookings with GST switched on are included. Share this with your CA; it is a working summary, not a filed return.</p>' +
      (g.rows.length ? '<div class="card"><table class="tbl"><tr><th>Type</th><th>Rate</th><th>Taxable</th><th>GST</th></tr>' + g.rows.map(function (x) {
        return '<tr><td>' + esc(x.kind) + '</td><td>' + x.rate + '%</td><td>' + inr(x.taxable) + '</td><td>' + inr(x.gst) + '</td></tr>';
      }).join('') + '<tr class="strong"><td>Total</td><td></td><td>' + inr(g.taxable) + '</td><td>' + inr(g.gst) + '</td></tr></table>' +
        row('CGST (half)', inr(g.gst / 2)) + row('SGST (half)', inr(g.gst / 2)) + '</div>' : empty('No GST bills with check-out in this month.')) + exportBar('g');
    return {
      title: 'GST summary', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#gm').onchange = function () { if (/^\d{4}-\d{2}$/.test(this.value)) { gMonth = this.value; render(); } };
        $('#gcsv').onclick = function () {
          var rows = [['Type', 'GST rate %', 'Taxable value', 'GST', 'CGST', 'SGST', 'Bills']];
          g.rows.forEach(function (x) { rows.push([x.kind, x.rate, x.taxable, x.gst, r2(x.gst / 2), r2(x.gst / 2), x.invoices]); });
          rows.push([], ['Bill-wise detail'], ['Check-out', 'Guest', 'Room', 'Platform', 'Room taxable', 'Room GST', 'Food taxable', 'Food GST', 'Other taxable', 'Other GST', 'Total bill']);
          data.bookings.filter(function (b) { return A.isActive(b) && b.gstOn && A.monthOf(b.checkOut) === gMonth; }).forEach(function (b) {
            var c = calc(b); rows.push([b.checkOut, b.guestName, roomsLabel(b), b.source, c.roomTaxable, c.gstRoom, c.foodTaxable, c.gstFood, c.otherTaxable, c.gstOther, c.total]);
          });
          deliverFile('gst-summary-' + gMonth + '.csv', csv(rows), 'text/csv');
        };
      }
    };
  };

  var poMonth = null;
  routes.payouts = function () {
    var data = view(); /* 2.4.0: read-only, filtered by the property switch */
    poMonth = poMonth || thisMonth();
    var list = A.payoutReport(data, A.monthStart(poMonth), A.monthEnd(poMonth));
    var html = field('Check-out month', '<input type="month" id="pom" value="' + poMonth + '">') +
      '<p class="small">Expected payout = money the platform collected from the guest (payments marked "Online Platform") minus commission. Enter the actual payout on each guest’s page.</p>' +
      (list.length ? list.map(function (x) {
        return '<a class="card bk" href="#/guest/' + x.b.id + '"><div class="bk-top"><b>' + esc(x.b.guestName) + '</b><span class="st ' + (x.matched ? 'st-checked-in' : 'st-cancelled') + '">' + (x.matched ? 'Matched' : (x.received ? 'Mismatch' : 'Awaiting')) + '</span></div>' +
          '<div class="bk-mid">' + esc(x.b.source) + ' · out ' + fmtShort(x.b.checkOut) + '</div><div class="bk-bot"><span>Expected ' + inr(x.expected) + '</span><span>Got ' + inr(x.received) + '</span><span class="' + (Math.abs(x.difference) >= 1 ? 'due' : '') + '">Diff ' + inr(x.difference) + '</span></div></a>';
      }).join('') : empty('No platform-collected bookings checking out this month.'));
    return { title: 'OTA payouts', tab: 'reports', back: '#/reports', html: html, after: function () { $('#pom').onchange = function () { if (this.value) { poMonth = this.value; render(); } }; } };
  };

  /* ---------- EXPENSES ---------- */
  var exMonth = null;
  routes.expenses = function () {
    exMonth = exMonth || thisMonth();
    var s = S(), cp = curProp(), multi = props().length > 1, list = view().expenses.filter(function (e) { return A.monthOf(e.date) === exMonth; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var html = '<form id="ef" class="card" novalidate><h3>Add expense</h3><div class="two">' +
      field('Amount ₹', '<input name="amount" type="number" inputmode="decimal" min="0" step="any">') + field('Date', '<input name="date" type="date" value="' + today() + '">') + '</div><div class="two">' +
      field('Category', '<select name="category">' + options(s.expenseCats, s.expenseCats[0]) + '</select>') + field('Paid by', '<select name="method">' + options(['Cash', 'UPI', 'Card', 'Bank Transfer'], 'Cash') + '</select>') + '</div>' +
      field('Note', '<input name="note" placeholder="e.g. vegetables, Ramesh salary">') +
      (multi ? field('For property', '<select name="propertyId">' + options(props().map(function (p) { return { id: p.id, name: p.short || p.name }; }), cp || PR.mainPid(s)) + '</select>', '', 'Gives profit per property. Cash still goes in the one daily cash close.') : '') +
      '<div id="eerr"></div><button class="btn primary" type="submit">Add expense</button></form>' +
      field('Month', '<input type="month" id="em" value="' + exMonth + '">') +
      '<div class="tiles">' + tile('Spent in ' + fmtMonth(exMonth), inr(A.sum(list, function (e) { return e.amount; })), list.length + ' entries') + '</div>' +
      (list.length ? list.map(function (e) { return '<div class="card pay"><div><b>' + inr(e.amount) + '</b> ' + esc(e.category) + '<br><small>' + fmtDate(e.date) + ' · ' + esc(e.method) + (e.note ? ' · ' + esc(e.note) : '') + (multi && !cp ? ' · ' + esc(PR.label(s, PR.expensePid(s, e))) : '') + '</small></div>' + (e.salaryRef ? '<small>Staff salary<br>(Staff & leave › Salary)</small>' : e.laundryRef ? '<small>Laundry bill<br>(Housekeeping › Laundry)</small>' : '<button class="x" data-delex="' + e.id + '" aria-label="Delete expense">✕</button>') + '</div>'; }).join('') : empty('No expenses this month.'));
    return {
      title: 'Expenses', tab: 'reports', back: '#/reports', html: html, after: function () {
        $('#ef').onsubmit = function (ev) {
          ev.preventDefault();
          var f = this, amt = r2(f.elements.amount.value);
          if (!(amt > 0)) return ($('#eerr').innerHTML = '<div class="warn">Enter an amount greater than ₹0.</div>');
          if (!A.isDate(f.elements.date.value)) f.elements.date.value = today();
          var ex = { id: uid(), amount: amt, date: f.elements.date.value, category: f.elements.category.value, method: f.elements.method.value, note: f.elements.note.value.trim(), createdAt: nowISO(), updatedAt: nowISO() };
          if (PR && props().length) ex.propertyId = (f.elements.propertyId && f.elements.propertyId.value) || curProp() || PR.mainPid(S());
          data.expenses.push(ex);
          exMonth = A.monthOf(f.elements.date.value);
          save().then(function () { toast('Expense added'); render(); });
        };
        $('#em').onchange = function () { if (this.value) { exMonth = this.value; render(); } };
        $$('[data-delex]').forEach(function (b) { b.onclick = function () { if (!confirm('Delete this expense?')) return; data.expenses = data.expenses.filter(function (e) { return e.id !== b.dataset.delex; }); save().then(function () { toast('Expense deleted'); render(); }); }; });
      }
    };
  };

  /* ---------- CONFIRMATION / INVOICE (print or save as PDF) ---------- */
  routes.bill = function (arg) {
    var id = String(arg || '').split('/')[0], kind = String(arg || '').split('/')[1] || '';
    var b = booking(id); if (!b) return { title: 'Not found', html: empty('Booking not found.'), back: '#/bookings' };
    kind = kind === 'statement' ? 'statement' : kind === 'invoice' || (!kind && b.status === 'Checked Out') ? 'invoice' : 'confirmation';
    var html = '<div class="actions noprint"><button class="btn primary" onclick="window.print()">Print / Save as PDF</button>' +
      '<a class="btn' + (kind === 'confirmation' ? ' on' : '') + '" href="#/bill/' + b.id + '/confirmation">Confirmation</a>' + '<a class="btn' + (kind === 'statement' ? ' on' : '') + '" href="#/bill/' + b.id + '/statement">Food & services</a>' +
      (b.status === 'Checked Out' ? '<a class="btn' + (kind === 'invoice' ? ' on' : '') + '" href="#/bill/' + b.id + '/invoice">Invoice</a>' : '') + '</div>' +
      (kind === 'invoice' && !b.invoiceNo ? '<div class="warn noprint">The invoice number is given by your Google Sheet at the next sync.</div>' : '') +
      (kind !== 'statement' && !A.upiOk(S().upiId) ? '<div class="warn noprint">' + (S().upiId ? 'The UPI ID in Settings does not look right (example: name@okhdfcbank), so' : 'No UPI ID in Settings, so') + ' no payment QR is printed. Add it in <a href="#/settings">More → Settings → Your UPI ID</a>.</div>' : '') +
      '<div class="docwrap">' + A.docHtml(kind, b, data) + '</div>';
    return { title: kind === 'invoice' ? 'Tax invoice' : kind === 'statement' ? 'Food & services statement' : 'Booking confirmation', back: kind === 'statement' ? '#/fs/' + b.id : '#/guest/' + b.id, tab: 'bookings', html: html };
  };

  /* ---------- IMPORT OLD BOOKINGS (prepared file from the Numbers sheets) ---------- */
  var oldImp = null;
  routes.importbk = function () {
    var s = S(), rooms = s.rooms.filter(function (r) { return r.active !== false; });
    if (!oldImp) {
      return { title: 'Import old bookings', tab: 'more', back: '#/more', html: '<div class="card"><h3>Step 1 — choose the file</h3><p class="small">Choose <b>athulyam-old-bookings.json</b> (sent to you with this update). It holds the bookings from your old Numbers sheets. It stays on this device until you import; nothing is uploaded.</p>' +
        '<input type="file" id="obf" accept=".json,application/json"></div>', after: function () {
          $('#obf').onchange = function () {
            var f = this.files && this.files[0]; if (!f) return;
            f.text().then(function (t) {
              var j = JSON.parse(t); if (j.app !== 'athulyam-old-bookings' || !Array.isArray(j.bookings)) throw new Error('This is not the old-bookings file.');
              var map = {};
              Object.keys(j.roomTypes || {}).forEach(function (type) {
                var whole = /4\s*rooms|whole|entire/i.test(type), key = type.toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(room|rooms)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
                var guess = whole ? rooms.filter(function (r) { return !/villa|2\s*bhk/i.test(r.name); }) : rooms.filter(function (r) {
                  var n = r.name.toLowerCase(); return key.split(' ').filter(function (w) { return w.length > 2; }).some(function (w) { return n.indexOf(w) >= 0; });
                });
                map[type] = { rooms: guess.map(function (r) { return r.id; }), whole: whole };
              });
              oldImp = { file: j, map: map }; render();
            }).catch(function (e) { toast('Could not read the file: ' + e.message, true); });
          };
        } };
    }
    var j = oldImp.file, past = j.bookings.filter(function (b) { return b.past; }).length;
    var html = '<div class="card"><h3>' + j.bookings.length + ' bookings found</h3><p class="small">' + past + ' past stays and ' + (j.bookings.length - past) + ' upcoming. Last numbers: ' +
      'numbered ATH-000001 to ' + A.bookingNo(j.lastNo || j.bookings.length, s.bookingPrefix) + ' in arrival order. New bookings continue from the next number.</p>' +
      '<p class="small">Amounts include GST, as in your sheet; the app works out the GST inside them (rooms 12% before 22 Sep 2025, 5% after; food 5%) so every total stays the same.</p></div>' +
      '<div class="card"><h3>Step 2 — match the old room types to your rooms</h3>' + Object.keys(oldImp.map).map(function (type, ti) {
        var m = oldImp.map[type];
        return '<div class="fld"><span><b>' + esc(type) + '</b> <small>(up to ' + j.roomTypes[type] + ' at once)</small></span><div class="chips wrap">' + rooms.map(function (r) {
          return '<label class="chip' + (m.rooms.indexOf(r.id) >= 0 ? ' on' : '') + '"><input type="checkbox" hidden data-mt="' + ti + '" value="' + r.id + '"' + (m.rooms.indexOf(r.id) >= 0 ? ' checked' : '') + '>' + esc(r.name) + '</label>';
        }).join('') + '</div><label class="chk sm"><input type="checkbox" data-whole="' + ti + '"' + (m.whole ? ' checked' : '') + '> Whole property: use every room ticked</label></div>';
      }).join('') + (rooms.length ? '' : '<div class="warn">Add your rooms first in More → Settings.</div>') +
      '<p class="small">Otherwise a booking uses as many of the ticked rooms as it had in the sheet (for example 2 × Deluxe AC Room).</p></div>' +
      '<div class="card"><h3>Step 3 — import</h3><p class="small">Past stays are marked as imported: no Drive folder, invoice, Form C or review reminders are made for them. Upcoming ones become normal bookings. Payments are recorded with method “Not recorded”. Stays you already entered in the app are skipped.</p>' +
      '<button class="btn primary big" id="obgo">Import ' + j.bookings.length + ' bookings</button><button class="btn" id="obcancel">Choose another file</button><div id="obres"></div></div>';
    return { title: 'Import old bookings', tab: 'more', back: '#/more', html: html, after: function () {
      var types = Object.keys(oldImp.map);
      $$('[data-mt]').forEach(function (el) { el.onchange = function () { var m = oldImp.map[types[+el.dataset.mt]]; m.rooms = $$('[data-mt="' + el.dataset.mt + '"]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }); el.parentNode.classList.toggle('on', el.checked); }; });
      $$('[data-whole]').forEach(function (el) { el.onchange = function () { oldImp.map[types[+el.dataset.whole]].whole = el.checked; }; });
      $('#obcancel').onclick = function () { oldImp = null; render(); };
      $('#obgo').onclick = function () {
        var miss = types.filter(function (t) { return !oldImp.map[t].rooms.length; });
        if (miss.length && !confirm('No room ticked for: ' + miss.join(', ') + '. Those bookings will be skipped. Continue?')) return;
        var res = A.importOld(data, oldImp.file, oldImp.map, { now: nowISO() });
        res.bookings.forEach(function (b) { data.bookings.push(b); });
        res.payments.forEach(function (p) { data.payments.push(p); });
        if (res.bookings.some(function (b) { return b.source === 'Not recorded'; }) && s.sources.indexOf('Not recorded') < 0) s.sources.push('Not recorded');
        save().then(function () {
          oldImp = null;
          $('#main').innerHTML = '<div class="card"><h3>Imported ' + res.bookings.length + ' bookings and ' + res.payments.length + ' payments</h3>' +
            (res.duplicates.length ? '<p><b>' + res.duplicates.length + ' skipped — already in the app:</b></p><p class="small">' + res.duplicates.map(function (d) { return esc(d.no + ' ' + d.guest + ' (' + d.checkIn + ') = your ' + d.existing); }).join('<br>') + '</p>' : '') +
            (res.skipped.length ? '<p><b>' + res.skipped.length + ' not imported:</b></p><p class="small">' + res.skipped.map(function (d) { return esc(d.no + ' ' + d.guest + ': ' + d.why); }).join('<br>') + '</p>' : '') +
            '<p class="small">Next: More → Settings → Sync now. Your laptop and the Sheet get them at their next sync.</p><a class="btn primary" href="#/bookings">See bookings</a> <a class="btn" href="#/analytics">Open analytics</a></div>';
        });
      };
    } };
  };

  /* ---------- MORE ---------- */
  routes.more = function () {
    var groups = [
      ['Daily work', [['guestsearch', 'Search guests (name or phone)', 'search'], ['today', 'Today’s arrivals & departures', 'login'], ['housekeeping', 'Housekeeping board', 'broom'], ['cashclose', 'Daily cash close', 'wallet'], ['guestqr', 'Guest QR page (Wi-Fi, rules, menu)', 'qr'], ['future', 'Future bookings', 'calendar'], ['pending', 'Pending payments', 'rupee'], ['properties', 'Properties, rooms & staff', 'home'], ['staff', 'Staff & leave', 'user'], ['pricing', 'Dynamic pricing', 'rupee']]],
      ['Connections', [['reminders', 'Notifications & reminders', 'bell'], ['otacal', 'Airbnb, Booking.com & MMT calendars', 'link']]],
      ['Data & setup', [['users', 'Staff & partner logins', 'lock'], ['backup', 'Backup & restore', 'shield'], ['importbk', 'Import old bookings', 'upload'], ['import', 'Import old queries', 'upload'], ['settings', isOwner() ? 'Settings' : 'My account & sign out', isOwner() ? 'settings' : 'user'], ['about', 'Where my data is stored', 'info']]]];
    /* 2.5.0: only what this phone's role can open */
    groups = groups.map(function (g) { return [g[0], g[1].filter(function (i) { return canRoute(i[0]); })]; }).filter(function (g) { return g[1].length; });
    return { title: 'More', tab: 'more', html: groups.map(function (g) {
      return '<h2>' + g[0] + '</h2><div class="card list">' + g[1].map(function (i) { return '<a class="li" href="#/' + i[0] + '">' + icon(i[2]) + '<span>' + i[1] + '</span>' + icon('chev-right', 'end') + '</a>'; }).join('') + '</div>';
    }).join('') + '<p class="small center">Version ' + APP_VERSION + '</p>' };
  };

  /* ---------- Version 2.0.3: GUEST QR PAGE ----------
     The guest page (guest.html) shows what is packed inside its QR link: Wi-Fi, timings, contact, house rules, notes,
     location and review links; the menu has its own QR. No guest data, nothing fetched: reprint after changing details.
     One card per property (e.g. Ranipokhri and Mini Villa have different Wi-Fi). */
  function guestPages() {
    var s = S();
    if (!s.guestPages || !s.guestPages.length) s.guestPages = [newGuestPage(s.businessName || 'Athulyam Homes')];
    return s.guestPages;
  }
  function newGuestPage(label) {
    var s = S();
    return { id: 'gp-' + uid().slice(0, 8), label: label, name: s.businessName || 'Athulyam Homes', welcome: 'We hope you have a lovely stay.', wifiName: '', wifiPass: '', wifiType: 'WPA',
      checkIn: s.checkInTime || '', checkOut: s.checkOutTime || '', breakfast: '', phone: s.phone || '', rules: HOUSE_RULES.join('\n'), note: '', map: '', review: ((s.reviewLinks || {}).google) || '', menu: true, menuNote: MENU_NOTE, rooms: [] };
  }
  function packLink(obj) {
    var u8 = fflate.deflateSync(fflate.strToU8(JSON.stringify(obj)), { level: 9 }), bin = '';
    for (var i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return new URL('guest.html', location.href.split('#')[0]).href + '#z=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function clean(o) { Object.keys(o).forEach(function (k) { if (o[k] === '' || o[k] == null || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; }); return o; }
  /* 2.0.4: with Cloud sync set up, links also carry the card id and your Sheet's web-app address, so the guest page
     fetches the latest details. The welcome QR keeps its details inside as a back-up; the menu QR carries only the
     link (much smaller code) and reads the menu from the Sheet. */
  function liveUrl() { var u = String(S().syncUrl || '').trim(); return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) ? u : ''; }
  function infoLink(g) {
    return packLink(clean({ v: 1, id: liveUrl() ? g.id : '', u: liveUrl(), n: g.name, w: g.welcome, ws: g.wifiName, wp: g.wifiPass, ci: g.checkIn, co: g.checkOut, b: g.breakfast, ph: g.phone,
      r: String(g.rules || '').split('\n').map(function (x) { return x.replace(/^\s*[-•*\d.)]+\s*/, '').trim(); }).filter(Boolean), x: g.note, m: g.map, rv: g.review }));
  }
  function menuLink(g) {
    var cats = [], idx = {};
    menuList().forEach(function (m) { if (m.hidden) return; var c = m.cat || 'Menu'; if (idx[c] === undefined) { idx[c] = cats.length; cats.push([c, []]); } cats[idx[c]][1].push([m.name, num(m.price) || 0]); });
    /* 2.0.6: the menu is always packed inside the QR, so it opens even when Google does not answer.
       With Cloud sync set up, the page still asks the Sheet for the latest menu and swaps it in. */
    return packLink(clean({ v: 1, t: 'menu', id: liveUrl() ? g.id : '', u: liveUrl(), n: g.name, ph: g.phone, g: g.menuNote, c: cats }));
  }
  function wifiText(g) {
    function e(x) { return String(x || '').replace(/([\;,:"])/g, '\\$1'); }
    return 'WIFI:T:' + (g.wifiPass ? (g.wifiType || 'WPA') : 'nopass') + ';S:' + e(g.wifiName) + ';' + (g.wifiPass ? 'P:' + e(g.wifiPass) + ';' : '') + ';';
  }
  /* long links use the lowest error level (smaller, easier to scan when printed); the short Wi-Fi code keeps M */
  function qrSvg(text, cls) {
    var q = qrcode(0, text.length > 120 ? 'L' : 'M');
    try { q.addData(text, 'Byte'); q.make(); } catch (e) { q = qrcode(0, 'L'); q.addData(text, 'Byte'); q.make(); }
    var n = q.getModuleCount(), d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
    return { n: n, svg: '<svg class="qr ' + (cls || '') + '" viewBox="-4 -4 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect x="-4" y="-4" width="' + (n + 8) + '" height="' + (n + 8) + '" fill="#fff"/><path d="' + d + '" fill="#14261c"/></svg>' };
  }
  function qrBlock(title, sub, text, link) {
    var q = qrSvg(text), dense = q.n > 89;
    return '<div class="qrbox"><div class="qrimg">' + q.svg + '</div><div class="qrmeta"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small>' +
      (dense ? '<small class="warn-s">Dense code (' + q.n + '×' + q.n + '): print it at least 7 cm wide.</small>' : '') +
      (link ? '<div class="actions"><a class="btn sm" href="' + esc(link) + '" target="_blank" rel="noopener">' + icon('eye') + 'Open</a><button type="button" class="btn sm" data-share="' + esc(link) + '">' + icon('link') + 'Share link</button></div>' : '') + '</div></div>';
  }
  routes.guestqr = function (arg) {
    if (typeof qrcode === 'undefined' || typeof fflate === 'undefined') return { title: 'Guest QR page', tab: 'more', back: '#/more', html: '<div class="warn">This screen needs the <b>lib</b> folder and the new <b>index.html</b> from version 2.0.3. Upload them to GitHub, then reopen the app.</div>' };
    var list = guestPages(), g = list.filter(function (x) { return x.id === arg; })[0] || list[0];
    function inp(k, label, hint, extra) { return field(label, '<input name="' + k + '" value="' + esc(g[k] || '') + '"' + (extra || '') + '>', '', hint); }
    var html = (list.length > 1 || true ? '<div class="chips wrap">' + list.map(function (x) { return '<a class="chip' + (x.id === g.id ? ' on' : '') + '" href="#/guestqr/' + x.id + '">' + esc(x.label) + '</a>'; }).join('') + '<button type="button" class="chip" id="gpadd">' + icon('plus') + 'Add property</button></div>' : '') +
      '<div class="card"><h3>' + icon('info') + 'What guests see</h3>' +
      (liveUrl() ? '<div class="ok">' + icon('check') + '<b>Live updates on.</b> Change anything here, save, and tap Sync now: guests see it on the next scan. No reprint needed. If the Sheet is slow or down, the welcome page shows the details printed in its QR.</div>'
        : '<div class="warn">Cloud sync is not set up, so the details are printed inside the QR. <b>Print again after any change.</b> Set up sync (More → Settings) for live updates.</div>') +
      '<p class="small">No guest data is ever on these pages.</p>' +
      '<form id="gqf" novalidate>' +
      '<div class="two">' + inp('label', 'Card name (only for you)', '', ' placeholder="e.g. Ranipokhri"') + inp('name', 'Property name shown to guests') + '</div>' +
      inp('welcome', 'Welcome line') +
      '<div class="two">' + inp('wifiName', 'Wi-Fi name', '', ' autocomplete="off"') + inp('wifiPass', 'Wi-Fi password', '', ' autocomplete="off"') + '</div>' +
      '<div class="three">' + inp('checkIn', 'Check-in') + inp('checkOut', 'Check-out') + inp('breakfast', 'Breakfast time', '', ' placeholder="e.g. 8–10 am"') + '</div>' +
      inp('phone', 'Phone / WhatsApp for guests', 'Guests can call, message and send food orders here.', ' type="tel" inputmode="tel"') +
      field('House rules (one per line)', '<textarea name="rules" rows="5" placeholder="e.g. Quiet hours 10 pm – 7 am&#10;No smoking inside the rooms">' + esc(g.rules || '') + '</textarea>') +
      field('Good to know', '<textarea name="note" rows="3" placeholder="e.g. Hot water: switch on the geyser 15 minutes before. Nearby: Jolly Grant airport 10 min.">' + esc(g.note || '') + '</textarea>') +
      '<div class="two">' + inp('map', 'Google Maps link', 'Must start with https://', ' type="url" inputmode="url"') + inp('review', 'Review link', 'Your Google review link.', ' type="url" inputmode="url"') + '</div>' +
      '<label class="chk"><input type="checkbox" name="menu"' + (g.menu !== false ? ' checked' : '') + '> Separate QR for the food menu (prices from More → Settings → Menu; guests can order on WhatsApp)</label>' +
      field('Menu note', '<textarea name="menuNote" rows="3" placeholder="e.g. Please order 45 minutes ahead">' + esc(g.menuNote || '') + '</textarea>') +
      '<div class="fld"><span>Rooms at this property <small style="display:inline">— used to send the right Wi-Fi and rules at check-in</small></span>' +
      S().rooms.map(function (r) { return '<label class="chk"><input type="checkbox" name="gproom" value="' + esc(r.id) + '"' + ((g.rooms || []).indexOf(r.id) >= 0 ? ' checked' : '') + '> ' + esc(r.name) + '</label>'; }).join('') + '</div>' +
      '<button class="btn primary big" type="submit">' + icon('check') + 'Save and make QR codes</button>' + (list.length > 1 ? '<button type="button" class="btn danger" id="gpdel">Remove this card</button>' : '') + '</form></div>' +
      '<h2>QR codes <a class="more" href="#/guestqrprint/' + g.id + '">Print card ›</a></h2><div class="card qrlist">' +
      qrBlock('Welcome page', 'Wi-Fi, timings, contact, house rules', infoLink(g), infoLink(g)) +
      (g.wifiName ? qrBlock('Join Wi-Fi', 'Phone camera joins "' + g.wifiName + '" directly', wifiText(g)) : '') +
      (g.menu !== false ? qrBlock('Food menu', menuList().length + ' items · order on WhatsApp', menuLink(g), menuLink(g)) : '') + '</div>';
    return {
      title: 'Guest QR page', tab: 'more', back: '#/more', html: html, after: function () {
        var f = $('#gqf');
        f.onsubmit = function (e) {
          e.preventDefault();
          ['label', 'name', 'welcome', 'wifiName', 'wifiPass', 'checkIn', 'checkOut', 'breakfast', 'phone', 'rules', 'note', 'map', 'review', 'menuNote'].forEach(function (k) { g[k] = String(f.elements[k].value || '').trim(); });
          ['map', 'review'].forEach(function (k) { if (g[k] && !/^https:\/\//i.test(g[k])) { toast((k === 'map' ? 'Maps' : 'Review') + ' link must start with https:// — left out.', true); g[k] = ''; } });
          g.menu = f.elements.menu.checked; g.label = g.label || g.name || 'Property';
          g.rooms = $$('input[name="gproom"]', f).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
          list.forEach(function (o) { if (o !== g) o.rooms = (o.rooms || []).filter(function (id) { return g.rooms.indexOf(id) < 0; }); }); /* a room belongs to one property */
          save(); haptic(); toast(liveUrl() ? 'Saved. Guests see it after the next sync.' : 'Saved. Print the new QR codes.'); render();
        };
        $('#gpadd').onclick = function () { var n = newGuestPage('Property ' + (list.length + 1)); list.push(n); save(); go('#/guestqr/' + n.id); };
        var del = $('#gpdel'); if (del) del.onclick = function () { if (!confirm('Remove the card "' + g.label + '"? Printed QR codes keep working.')) return; S().guestPages = list.filter(function (x) { return x.id !== g.id; }); save(); go('#/guestqr'); };
        $$('[data-share]').forEach(function (b) {
          b.onclick = function () {
            var u = b.dataset.share;
            if (navigator.share) navigator.share({ title: g.name, url: u }).catch(function () {});
            else (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast('Link copied'); }).catch(function () { prompt('Copy this link:', u); });
          };
        });
      }
    };
  };
  routes.guestqrprint = function (arg) {
    if (typeof qrcode === 'undefined' || typeof fflate === 'undefined') return routes.guestqr();
    var g = guestPages().filter(function (x) { return x.id === arg; })[0] || guestPages()[0];
    var mono = esc(String(g.name || 'A').trim().charAt(0));
    function card(kind) {
      var q, title, line, extra = '';
      if (kind === 'info') { q = qrSvg(infoLink(g)); title = 'Welcome'; line = 'Scan for Wi-Fi, timings, house rules and to reach us'; }
      else if (kind === 'wifi') { q = qrSvg(wifiText(g)); title = 'Wi-Fi'; line = 'Scan with your camera to join'; extra = '<div class="pc-wifi"><span>Network</span><b>' + esc(g.wifiName) + '</b>' + (g.wifiPass ? '<span>Password</span><b>' + esc(g.wifiPass) + '</b>' : '') + '</div>'; }
      else { q = qrSvg(menuLink(g)); title = 'Food menu'; line = 'Scan to see the menu and order on WhatsApp'; }
      return '<div class="pcard"><div class="pc-mono">' + mono + '</div><div class="pc-name">' + esc(g.name) + '</div><div class="pc-title">' + title + '</div><div class="pc-qr">' + q.svg + '</div><div class="pc-line">' + line + '</div>' + extra + '</div>';
    }
    var html = '<div class="actions noprint"><button class="btn primary" onclick="window.print()">' + icon('receipt') + 'Print / Save PDF</button><a class="btn" href="#/guestqr/' + g.id + '">Edit details</a></div>' +
      '<p class="small noprint">Each card prints about 9 cm wide. Laminate and place one in each room.</p>' +
      '<div class="pcards">' + card('info') + (g.wifiName ? card('wifi') : '') + (g.menu !== false ? card('menu') : '') + '</div>';
    return { title: 'Print QR cards', tab: 'more', back: '#/guestqr/' + g.id, html: html };
  };

  /* ---------- 2.2.0: welcome & house rules at check-in, invoice revision, guest feedback ---------- */
  /* House rules approved by the owner on 09-12-2026 (put into each Guest QR card that had none; edit there). */
  var HOUSE_RULES = [
    'Every adult staying must show a valid photo ID (Aadhaar, passport, driving licence or voter ID).',
    'Only registered guests may stay overnight. Day visitors are welcome in common areas till 9:00 pm.',
    'Late check-out depends on the next booking; please ask the day before.',
    'Please return room keys at reception or leave them in the room.',
    'Quiet hours 11:00 pm to 7:00 am.',
    'No smoking inside rooms; please use the outdoor area.',
    'Alcohol is allowed in rooms in moderation; not in common areas.',
    'Pets are not allowed.',
    'Please switch off AC, geyser and lights when you go out.',
    'Please don’t move furniture or take towels and linen out of the property.',
    'Damage or loss of property items is charged at cost.',
    'Keep valuables with you; the property is not responsible for items left unattended.',
    'Outside food is allowed; please don’t cook in the rooms.',
    'Food and services are added to your bill and settled at check-out.',
    'Pay by UPI, cash or card. You get a tax invoice on WhatsApp after check-out.'];
  var MENU_NOTE = 'Order breakfast by 9:30 pm the night before; lunch and dinner at least 2 hours ahead.';
  /* the Guest QR card (property) for a booking: the card whose rooms include the booked room (the 4BHK counts as its rooms) */
  function pageFor(b) {
    var list = S().guestPages || []; if (!list.length) return null;
    var ids = A.roomIds(b).concat(A.blockedIds(A.roomIds(b), S()));
    return list.filter(function (g) { return (g.rooms || []).some(function (id) { return ids.indexOf(id) >= 0; }); })[0] || (list.length === 1 ? list[0] : null);
  }
  function welcomeText(b, g) {
    var s = S();
    return 'Namaste ' + firstName(b.guestName) + ', welcome to ' + (g.name || s.businessName) + '! We hope you have a lovely stay.\n\n' +
      (g.wifiName ? 'Wi-Fi: ' + g.wifiName + (g.wifiPass ? '\nPassword: ' + g.wifiPass : '') + '\n\n' : '') +
      'House rules, timings and contact: ' + infoLink(g) + (g.menu !== false ? '\n\nFood menu (order on WhatsApp): ' + menuLink(g) : '') +
      '\n\nThe same is in the attached PDF. Call or WhatsApp ' + (g.phone || s.phone || '') + ' any time.';
  }
  function welcomePdf(b, g) {
    if (!window.AHWelcomePdf) return Promise.reject(new Error('welcome-pdf.js is missing. Upload it to GitHub with this version.'));
    var s = S(), cats = [], idx = {};
    if (g.menu !== false) menuList().forEach(function (m) { if (m.hidden) return; var c = m.cat || 'Menu'; if (idx[c] === undefined) { idx[c] = cats.length; cats.push([c, []]); } cats[idx[c]][1].push([m.name, num(m.price) || 0]); });
    var rules = String(g.rules || '').split('\n').map(function (x) { return x.replace(/^\s*[-•*\d.)]+\s*/, '').trim(); }).filter(Boolean);
    var qr = null;
    if (g.wifiName && typeof qrcode !== 'undefined') { try { qr = qrcode(0, 'M'); qr.addData(wifiText(g), 'Byte'); qr.make(); } catch (e) { qr = null; } }
    return AHWelcomePdf.make({ name: g.name || s.businessName, title: 'Welcome & house rules', greeting: 'Namaste ' + firstName(b.guestName) + ', welcome!',
      stay: roomsLabel(b) + ' · ' + fmtDate(b.checkIn) + ' → ' + fmtDate(b.checkOut) + (b.no ? ' · ' + b.no : ''),
      wifiName: g.wifiName, wifiPass: g.wifiPass, wifiQr: qr,
      sections: [{ h: 'Timings', lines: ['Check-in from ' + (g.checkIn || s.checkInTime || '1:00 pm') + ', check-out by ' + (g.checkOut || s.checkOutTime || '11:00 am') + '.'].concat(g.breakfast ? ['Breakfast: ' + g.breakfast] : []) },
        { h: 'House rules', lines: rules }, g.note ? { h: 'Good to know', lines: [g.note], bullets: false } : null],
      menu: cats, menuNote: g.menuNote,
      contact: ['Call or WhatsApp: ' + (g.phone || s.phone || '')].concat(g.map ? ['Location: ' + g.map] : []).concat(['Emergency: 112']),
      footer: g.name || s.businessName });
  }
  function welcomeCard(b) {
    if (b.status !== 'Checked In') return '';
    var g = pageFor(b);
    if (!g) return '<div class="card alertcard"><h3>' + icon('info') + 'Welcome & house rules</h3><p class="small">First pick which rooms belong to which property, so the guest gets the right Wi-Fi and rules: <a href="#/guestqr">More → Guest QR page</a> → Rooms at this property.</p></div>';
    var miss = []; if (!g.wifiName) miss.push('Wi-Fi'); if (!String(g.rules || '').trim()) miss.push('house rules');
    var r = freshReady(b, 'welcome');
    return '<div class="card' + (b.welcomeSentAt ? '' : ' alertcard') + '"><h3>' + icon('info') + 'Welcome & house rules</h3>' +
      (miss.length ? '<div class="warn">' + esc(g.label) + ' has no ' + miss.join(' or ') + ' yet — <a href="#/guestqr/' + g.id + '">fill it in</a>. You can still send.</div>' : '') +
      '<p class="small">Sends the ' + esc(g.label) + ' Wi-Fi, house rules and food menu: a PDF plus a link that always shows the latest menu.' + (b.welcomeSentAt ? ' Sent ' + fmtDate(b.welcomeSentAt.slice(0, 10)) + '.' : '') + '</p>' +
      (b.phone ? '<div class="actions"><button class="btn' + (b.welcomeSentAt ? '' : ' primary') + (r ? ' ready' : '') + '" id="welsend">' + (r ? 'Welcome ready — tap to send' : b.welcomeSentAt ? 'Send again' : 'Send welcome & house rules') + '</button></div>' : '<p class="small">Add the guest’s mobile number first.</p>') + '</div>';
  }
  /* iPhone allows the share menu only straight from a tap: the PDF is made first (≈1 s), then shared; if the phone
     refuses because it took too long, the button turns green and the next tap shares at once. */
  function sendWelcome(b, btn) {
    var key = b.id + '|welcome', r = freshReady(b, 'welcome'), g = pageFor(b);
    if (!g) return toast('Pick the rooms for each property first (More → Guest QR page).', true);
    if (r) return shareReady(b, 'welcome', btn);
    if (busyDocs[key]) return;
    busyDocs[key] = 1; var label = btn.textContent; btn.disabled = true; btn.textContent = 'Making the PDF…';
    var text = welcomeText(b, g);
    welcomePdf(b, g).then(function (blob) {
      var name = A.cleanName((b.no || '') + ' Welcome and house rules') + '.pdf', file = null;
      try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { file = null; }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], text: text, title: name }).then(function () { markSent(b, 'welcome'); toast('Shared'); })
          .catch(function (e) {
            if (e && e.name === 'NotAllowedError') { readyDocs[key] = { file: file, text: text, label: label, stamp: docStamp(b) }; return; }
            if (e && e.name !== 'AbortError') throw e;
          });
      }
      /* laptop / no share menu: download the PDF and open WhatsApp with the message */
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      window.open(waLink(b.phone, text), '_blank'); markSent(b, 'welcome');
      toast('PDF downloaded. WhatsApp opened with the message: attach the PDF from Downloads.');
    }).catch(function (e) { toast('Could not make the welcome PDF: ' + (e.message || e), true); })
      .then(function () { delete busyDocs[key]; if (location.hash === '#/guest/' + b.id) render(); });
  }
  /* right after Check in: make the PDF in the background so the first tap opens WhatsApp at once */
  function prepareWelcome(b) {
    var g = pageFor(b), key = b.id + '|welcome'; if (!g || !b.phone || !window.AHWelcomePdf || busyDocs[key]) return;
    busyDocs[key] = 1;
    welcomePdf(b, g).then(function (blob) {
      var name = A.cleanName((b.no || '') + ' Welcome and house rules') + '.pdf', file = null;
      try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { return; }
      if (navigator.canShare && navigator.canShare({ files: [file] })) readyDocs[key] = { file: file, text: welcomeText(b, g), label: 'Send welcome & house rules', stamp: docStamp(b) };
    }).catch(function () { /* the button makes it on tap instead */ }).then(function () { delete busyDocs[key]; if (location.hash === '#/guest/' + b.id) render(); });
  }
  function bindWelcome(b) { var w = $('#welsend'); if (w) w.onclick = function () { sendWelcome(booking(b.id) || b, w); }; }

  function revisionHtml(b) {
    if (!b.invoiceNo) return '';
    var revs = b.invoiceRevisions || [];
    return (b.invoiceOpen ? '<div class="warn">' + icon('receipt') + '<b>Revising invoice ' + esc(b.invoiceNo) + '</b> — reason: ' + esc(b.invoiceOpen.reason) + '. Edit the booking or food & services now, then tap Finish revision. The invoice cannot be sent until then.</div>' +
        '<div class="actions"><button class="btn primary" id="revdone">Finish revision</button></div>'
      : '<div class="actions"><button class="btn" id="revopen">Revise invoice</button></div>') +
      (revs.length ? '<p class="small"><b>Revision history</b><br>' + revs.map(function (v) { return fmtDate(String(v.closedAt || v.at).slice(0, 10)) + ': ' + inr(v.before) + ' → ' + inr(v.after) + ' — ' + esc(v.reason); }).join('<br>') + '</p>' : '');
  }
  function bindRevision(b) {
    var o = $('#revopen'), d = $('#revdone');
    if (o) o.onclick = function () {
      var why = prompt('Why does invoice ' + b.invoiceNo + ' need to change? (required — kept with the invoice for your CA)');
      if (why == null) return; if (!String(why).trim()) return toast('Please give a reason. Nothing was changed.', true);
      var lb = booking(b.id); lb.invoiceOpen = { at: nowISO(), reason: why.trim(), before: calc(lb).total }; lb.updatedAt = nowISO();
      save().then(function () { toast('Bill unlocked for revision'); render(); });
    };
    if (d) d.onclick = function () {
      var lb = booking(b.id), op = lb.invoiceOpen; if (!op) return;
      var after = calc(lb).total;
      lb.invoiceRevisions = (lb.invoiceRevisions || []).concat([{ at: op.at, closedAt: nowISO(), reason: op.reason, invoiceNo: lb.invoiceNo, before: op.before, after: after }]);
      delete lb.invoiceOpen; delete readyDocs[lb.id + '|invoice']; lb.invoiceRevisedAt = nowISO(); lb.updatedAt = nowISO();
      save().then(function () { toast(after === op.before ? 'Revision closed — total unchanged.' : 'Revision saved (' + inr(op.before) + ' → ' + inr(after) + '). Send the invoice again so the guest has the corrected one.'); render(); });
    };
  }

  /* E: guest feedback score (1–5) after check-out, with a short note */
  function feedbackHtml(b) {
    var f = b.feedback || {};
    return '<div class="fld"><span>Guest feedback score</span><div class="chips" id="fbscore">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="chip' + (num(f.score) === n ? ' on' : '') + '" data-score="' + n + '">' + n + ' ★</button>'; }).join('') + '</div></div>' +
      field('What they said (optional)', '<input id="fbnote" value="' + esc(f.note || '') + '" placeholder="e.g. loved the breakfast, geyser slow">');
  }
  function bindFeedback(b) {
    function put(score) { var lb = booking(b.id); lb.feedback = { score: score != null ? score : num((lb.feedback || {}).score) || '', note: ($('#fbnote') || {}).value || '', at: nowISO() }; lb.updatedAt = nowISO(); save(); }
    $$('#fbscore [data-score]').forEach(function (c) { c.onclick = function () { $$('#fbscore .chip').forEach(function (x) { x.classList.toggle('on', x === c); }); put(+c.dataset.score); toast('Feedback saved'); }; });
    var n = $('#fbnote'); if (n) n.onchange = function () { put(null); };
  }
  function feedbackSummary() {
    var rated = data.bookings.filter(function (b) { return b.feedback && num(b.feedback.score) > 0; });
    if (!rated.length) return '';
    var by = {};
    rated.forEach(function (b) { A.roomIds(b).forEach(function (id) { (by[id] = by[id] || []).push(num(b.feedback.score)); }); });
    var avg = function (a) { return (A.sum(a, function (v) { return v; }) / a.length).toFixed(1); };
    var low = rated.filter(function (b) { return num(b.feedback.score) <= 2; }).sort(function (a, b2) { return String(a.feedback.at) < String(b2.feedback.at) ? 1 : -1; }).slice(0, 5);
    return '<div class="card"><h3>Guest feedback</h3>' + row('Average score (' + rated.length + ' stays)', avg(rated.map(function (b) { return num(b.feedback.score); })) + ' ★', 'strong') +
      Object.keys(by).map(function (id) { return row(roomName(id), avg(by[id]) + ' ★ · ' + by[id].length); }).join('') +
      (low.length ? '<p class="small"><b>Low scores</b><br>' + low.map(function (b) { return '<a href="#/guest/' + b.id + '">' + esc(gname(b)) + '</a> ' + b.feedback.score + '★' + (b.feedback.note ? ' — ' + esc(b.feedback.note) : ''); }).join('<br>') + '</p>' : '') + '</div>';
  }

  /* ---------- v2.1.4: one platform booking (iCal block) ---------- */
  function otaShort(p) { return { airbnb: 'Air', booking: 'BKG', mmt: 'MMT' }[p] || String(A.otaName(p)).slice(0, 3); }
  /* 2.2.4: tap the dashed bar on the 4BHK row → one tap to keep the 4BHK open for that room booking */
  routes.wholeopen = function (id) {
    var b = booking(id), u = b && unitOf(b);
    if (!b || !u) return { title: 'Not found', back: '#/calendar', html: empty('This booking no longer closes the 4BHK.', '<a class="btn" href="#/calendar">Back to calendar</a>') };
    var c = calc(b), open = b.holdWhole === false;
    var html = '<div class="card"><h3>' + esc(u.name) + ' · ' + fmtShort(b.checkIn) + '–' + fmtShort(b.checkOut) + '</h3>' +
      '<p>' + (open ? '<b>Open for sale.</b> ' : '<b>Closed</b> because of ') + esc(b.no || '') + ' ' + esc(gname(b)) + ' · ' + esc(roomsLabel(b)) + ' · ' + esc(b.status) + ' · ' + (c.received > 0 ? 'paid ' + inr(c.received) : 'nothing paid') + '</p>' +
      (peakNights(b.checkIn, b.checkOut).length && c.received <= 0 && !open ? '<p class="small">Peak day and nothing paid: keeping the ' + esc(u.name) + ' open is suggested.</p>' : '') +
      '<div class="actions"><button class="btn primary" id="woGo">' + (open ? 'Close the ' + esc(u.name) + ' again' : 'Keep the ' + esc(u.name) + ' open') + '</button>' +
      '<a class="btn" href="#/guest/' + b.id + '">Open ' + esc(gname(b).split(' ')[0]) + '’s booking</a></div>' +
      '<p class="small">' + (open ? '' : 'The room booking stays as it is. If the ' + esc(u.name) + ' sells, cancel or move it. ') + 'Platforms follow at their next calendar read (needs Sheet script 2.2.3).</p></div>';
    return { title: u.name, back: '#/calendar', tab: 'calendar', html: html, after: function () {
      $('#woGo').onclick = function () { var lb = booking(id); if (setWhole(lb, lb.holdWhole === false)) save().then(function () { toast(lb.holdWhole ? u.name + ' closed for these nights' : u.name + ' is open for these nights'); location.replace('#/calendar'); }); };
    } };
  };
  routes.otablock = function (arg) {
    var p = String(arg || '').split('|'), x = { p: p[0], u: p[1], s: p[2], e: p[3] };
    var blk = (((data.ext || {}).blocks) || []).filter(function (y) { return y.p === x.p && y.u === x.u && y.s === x.s && y.e === x.e; })[0];
    if (!blk || !A.isDate(x.s) || !A.isDate(x.e)) return { title: 'Platform booking', back: '#/calendar', html: empty('This platform booking is no longer on the calendar. It may have been cancelled on the platform, or already added as a booking.', '<a class="btn" href="#/calendar">Back to calendar</a>') };
    var name = A.otaName(x.p), n = A.nights(x.s, x.e);
    /* other rooms blocked on the same platform for the same dates: usually the same guest */
    var same = ((data.ext || {}).blocks || []).filter(function (y) { return y.p === x.p && y.s === x.s && y.e === x.e && y.u !== x.u; });
    /* stays already in the app on these nights and rooms (a booking added with a different source or dates) */
    var inApp = data.bookings.filter(function (b) { return A.isActive(b) && A.isDate(b.checkIn) && b.checkIn < x.e && x.s < b.checkOut && A.blockedIds(A.roomIds(b), S()).indexOf(x.u) >= 0; });
    var cl0 = clearedOf(x);
    if (cl0) return { title: name + ' block', back: '#/calendar', html: '<div class="card"><h3>Cleared by hand</h3><div class="row"><span>Room</span><b>' + esc(roomName(x.u)) + '</b></div><div class="row"><span>Dates</span><b>' + fmtShort(x.s) + ' – ' + fmtShort(x.e) + '</b></div>' +
      '<p class="small">Cleared ' + fmtDate(String(cl0.at).slice(0, 10)) + ': ' + esc(cl0.reason) + '. ' + esc(name) + ' still sends these dates, so they may still be closed there.</p><div class="actions"><button class="btn" id="xrestore">Show this block again</button></div></div>',
      after: function () { $('#xrestore').onclick = function () { S().extCleared = (S().extCleared || []).filter(function (c) { return c.k !== cl0.k; }); save().then(function () { toast('Block shown again'); location.replace('#/calendar'); }); }; } };
    /* blocks on the same platform, overlapping these dates, on the 4BHK or its rooms (the closure the platform made) */
    var linked = ((data.ext || {}).blocks || []).filter(function (y) { return y.p === x.p && blkKey(y) !== blkKey(x) && y.s < x.e && x.s < y.e && !clearedOf(y) && (A.blockedIds([x.u], S()).indexOf(y.u) >= 0 || A.blockedIds([y.u], S()).indexOf(x.u) >= 0); });
    var html = '<div class="card"><h3>Booked on ' + esc(name) + '</h3>' +
      '<div class="row"><span>Room</span><b>' + esc(roomName(x.u)) + '</b></div>' +
      '<div class="row"><span>Check-in</span><b>' + fmtDate(x.s) + '</b></div>' +
      '<div class="row"><span>Check-out</span><b>' + fmtDate(x.e) + '</b></div>' +
      '<div class="row"><span>Nights</span><b>' + n + '</b></div>' +
      (same.length ? '<div class="row"><span>Also blocked on ' + esc(name) + '</span><b>' + esc(same.map(function (y) { return roomName(y.u); }).join(', ')) + '</b></div>' : '') +
      '<p class="small">' + esc(name) + '’s calendar link sends only these dates. The guest’s name, phone and amount are in the ' + esc(name) + ' app or extranet. Add them here once, and this bar turns into a normal booking with payments, invoice and check-in.</p>' +
      '<a class="btn primary" href="#/new/' + ['roomId=' + encodeURIComponent(x.u), 'checkIn=' + x.s, 'checkOut=' + x.e, 'source=' + encodeURIComponent(name)].join('&') + '">Add guest details</a></div>' +
      (inApp.length ? '<div class="warn"><b>Already in the app on these nights:</b> ' + inApp.map(function (b) { return '<a href="#/guest/' + b.id + '">' + esc(gname(b) + ' · ' + roomsLabel(b) + ' · ' + b.source) + '</a>'; }).join(', ') + '. If it is the same guest, open that booking and set Booking source to ' + esc(name) + ' and the same dates, instead of adding a new one.</div>' : '') +
      '<div class="card"><h3>Cancelled on ' + esc(name) + '?</h3><p class="small">If this reservation is cancelled (or will not come), clear the block so these nights show free in the app' + (linked.length ? ', together with ' + esc(linked.map(function (y) { return roomName(y.u) + ' ' + fmtShort(y.s) + '–' + fmtShort(y.e); }).join(', ')) + ' closed by ' + esc(name) + ' for it' : '') + '. Also open the dates in ' + esc(name) + ' itself, or it stays closed there.</p>' +
      '<div class="actions"><button class="btn danger" id="xclear">Clear this block</button></div></div>' +
      '<p class="small"><a href="#/otacal">Platform calendar links ›</a></p>';
    return { title: name + ' booking', back: '#/calendar', html: html, after: function () {
      $('#xclear').onclick = function () {
        var all = [x].concat(linked);
        var why = prompt('Clear ' + all.map(function (y) { return roomName(y.u) + ' ' + fmtShort(y.s) + '–' + fmtShort(y.e); }).join(', ') + ' from the app?\nThe nights will show free here. ' + name + ' is not changed.\n\nReason (required), e.g. guest cancelled:');
        if (why == null) return; if (!String(why).trim()) return toast('Please give a reason. Nothing was changed.', true);
        var now = nowISO(); pruneCleared();
        S().extCleared = (S().extCleared || []).concat(all.map(function (y) { return { k: blkKey(y), p: y.p, u: y.u, s: y.s, e: y.e, at: now, reason: why.trim() }; }));
        save().then(function () { toast('Cleared. Remember to open the dates on ' + name + ' too.'); location.replace('#/calendar'); });
      };
    } };
  };

  /* ---------- PLATFORM CALENDARS (iCal) ---------- */
  routes.otacal = function () {
    var s = S(), ext = data.ext || {}, key = ext.key, st = ext.status || {}, rooms = A.activeRooms(s);
    function feed(r, p) { return s.syncUrl + '?page=ical&u=' + encodeURIComponent(r.id) + '&p=' + p + '&k=' + key + '&f=athulyam-' + String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.ics'; }
    function stat(r, p) {
      var x = st[r.id + '|' + p]; if (!x) return '';
      return x.ok ? '<small class="ok">Read ' + new Date(x.at).toLocaleString('en-IN') + ' · ' + x.n + ' blocked stay' + (x.n === 1 ? '' : 's') + '</small>'
        : '<small class="warn">Could not read (' + esc(x.error) + ') at ' + new Date(x.at).toLocaleString('en-IN') + '. Keeping the last dates read' + (x.lastOk ? ' on ' + new Date(x.lastOk).toLocaleString('en-IN') : '') + '.</small>';
    }
    var html = '<div class="card"><h3>How it works</h3><p class="small">For each room and each platform there are two links. <b>1.</b> Copy the app’s link and paste it into that listing on the platform (Import calendar / Add calendar connection). Nights booked in the app, or on the other platforms, then show as not available there. <b>2.</b> Copy the platform’s own calendar link (Export calendar) and paste it below. The Sheet reads it every hour and at each sync, and those nights show in the room calendar (A / B / M).</p>' +
      '<p class="small"><b>Not instant:</b> Airbnb reads calendars about every 3 hours (Refresh in Airbnb reads now), Booking.com every 30–60 minutes, the Sheet every hour. A booking made on two sites within that gap can still clash: the Home screen warns you when it sees one. Only dates are shared: no guest names, phones or amounts. Airbnb’s own “Not available” rules are ignored; block dates in the app instead.</p></div>' +
      (!s.syncUrl ? '<div class="warn">Set up Cloud sync first (More → Settings).</div>' : !key ? '<div class="warn">Update the Sheet script to version 1.9.1, then tap Sync now. The links appear here after that.</div>' : '') +
      '<form id="oc">' + rooms.map(function (r) {
        return '<div class="card"><h3>' + esc(r.name) + '</h3>' + A.OTA.map(function (o) {
          return '<details class="fld"><summary>' + esc(o.name) + ((r.ical || {})[o.id] ? ' · linked' : '') + '</summary>' +
            (key && s.syncUrl ? '<label class="fld"><span>1. Paste into ' + esc(o.name) + '</span><div class="two"><input readonly value="' + esc(feed(r, o.id)) + '" data-feed><button type="button" class="btn sm" data-cp>Copy</button></div></label>' : '') +
            field('2. ' + o.name + '’s calendar link for this room', '<input data-ic="' + esc(r.id) + '" data-p="' + o.id + '" value="' + esc((r.ical || {})[o.id] || '') + '" placeholder="Paste the https:// link" inputmode="url" autocomplete="off">') + stat(r, o.id) + '</details>';
        }).join('') + '</div>';
      }).join('') + '<button class="btn primary big" type="submit">Save links</button></form>' +
      ((S().extCleared || []).length ? '<div class="card"><h3>Blocks cleared by hand</h3>' + S().extCleared.map(function (c) { return '<div class="row"><span>' + esc(A.otaName(c.p)) + ' · ' + esc(roomName(c.u)) + ' · ' + fmtShort(c.s) + '–' + fmtShort(c.e) + '<br><small>' + esc(c.reason) + '</small></span><button type="button" class="btn sm" data-unclear="' + esc(c.k) + '">Show again</button></div>'; }).join('') + '</div>' : '') +
      '<p class="small">The 4BHK link also shows nights booked in any of its rooms, and each room’s link shows nights the 4BHK is booked. Keep these links private: anyone with one can see which dates are taken.</p>';
    return {
      title: 'Platform calendars', tab: 'more', back: '#/more', html: html, after: function () {
        $$('[data-unclear]').forEach(function (x) { x.onclick = function () { S().extCleared = (S().extCleared || []).filter(function (c) { return c.k !== x.dataset.unclear; }); save().then(function () { toast('Block shown again'); render(); }); }; });
        $$('[data-cp]').forEach(function (x) {
          x.onclick = function () {
            var v = x.parentNode.querySelector('[data-feed]').value;
            (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { x.textContent = 'Copied'; setTimeout(function () { x.textContent = 'Copy'; }, 1200); })
              .catch(function () { prompt('Copy this link:', v); });
          };
        });
        $('#oc').onsubmit = function (ev) {
          ev.preventDefault(); var bad = [];
          $$('[data-ic]', this).forEach(function (el) {
            var r = S().rooms.filter(function (x) { return x.id === el.dataset.ic; })[0], v = el.value.trim();
            if (v && !/^https:\/\/\S+$/i.test(v)) { bad.push(r.name + ' · ' + A.otaName(el.dataset.p) + ': must start with https://'); return; }
            if (v && /script\.google(usercontent)?\.com/i.test(v)) { bad.push(r.name + ' · ' + A.otaName(el.dataset.p) + ': this is the app’s own link — paste the platform’s link here'); return; }
            r.ical = r.ical || {}; if (v) r.ical[el.dataset.p] = v; else delete r.ical[el.dataset.p];
          });
          if (bad.length) return toast(bad.join(' · '), true);
          save().then(function () { toast('Links saved. The Sheet reads them at this sync and then every hour.'); if (S().syncUrl) syncNow(false); render(); });
        };
      }
    };
  };

  /* ---------- REMINDERS ---------- */
  routes.reminders = function () {
    var r = S().reminders, synced = !!S().syncUrl;
    function hourSel(name, v) { var o = ''; for (var h = 0; h < 24; h++) o += '<option value="' + h + '"' + (Number(v) === h ? ' selected' : '') + '>' + (h % 12 || 12) + ':00 ' + (h < 12 ? 'AM' : 'PM') + '</option>'; return '<select name="' + name + '">' + o + '</select>'; }
    var html = '<div class="card"><h3>How reminders work on your phone</h3><p class="small">A home-screen web app cannot schedule its own notifications while it is closed, so this app does not pretend to. You get two reliable, free routes instead:</p>' +
      '<p class="small"><b>1. Email reminders with your real numbers</b> — sent by your Google Sheet at the hours below (IST), within that hour. Gmail on your phone shows them as notifications. Needs the Sheet set up (Settings → Cloud sync) and at least one sync. Status: <b>' + (synced ? 'Sheet connected' : 'not set up yet') + '</b>. They go to <b>' + esc(S().email || 'the Email in Settings (empty now: the Sheet owner’s Gmail is used)') + '</b>. Days with nothing to report send no arrivals or payments email. Untick “Email reminders on” to stop all of them.</p>' +
      '<p class="small"><b>2. iPhone/Android calendar alarms</b> — add the daily reminder events below to your phone calendar once. They ring even with no internet and remind you to open the app.</p></div>' +
      '<form id="rf" class="card"><h3>Reminder times (IST)</h3><label class="chk"><input type="checkbox" name="enabled"' + (r.enabled ? ' checked' : '') + '> Email reminders on</label>' +
      field('Today’s arrivals + Form C due', hourSel('arrivals', r.arrivals)) + field('Pending payments & unpaid advances', hourSel('payments', r.payments)) +
      field('Daily revenue & collections', hourSel('summary', r.summary)) + field('Monthly summary (1st of month)', hourSel('monthly', r.monthly)) +
      '<button class="btn primary" type="submit">Save times</button><p class="small">New times reach the Sheet at the next sync.</p></form>' +
      '<div class="card"><h3>Phone calendar alarms</h3><button class="btn" id="dailyIcs">Add daily reminders to calendar</button><button class="btn" id="arrIcs">Add all upcoming arrivals to calendar</button><p class="small">Opens your calendar app with the events. Arrival alarms ring at 8 AM on the day.</p></div>';
    return {
      title: 'Reminders', tab: 'more', back: '#/more', html: html, after: function () {
        $('#rf').onsubmit = function (ev) {
          ev.preventDefault(); var f = this;
          S().reminders = { enabled: f.elements.enabled.checked, arrivals: +f.elements.arrivals.value, payments: +f.elements.payments.value, summary: +f.elements.summary.value, monthly: +f.elements.monthly.value };
          save().then(function () { toast('Reminder times saved'); });
        };
        $('#dailyIcs').onclick = function () {
          var d = today(), rr = S().reminders;
          deliverFile('athulyam-daily-reminders.ics', ics([
            { uid: 'ah-arrivals', start: icsTime(d, rr.arrivals), end: icsTime(d, rr.arrivals, 15), rrule: 'FREQ=DAILY', title: 'Athulyam: check today’s arrivals', desc: 'Open the Guest Manager app.' },
            { uid: 'ah-payments', start: icsTime(d, rr.payments), end: icsTime(d, rr.payments, 15), rrule: 'FREQ=DAILY', title: 'Athulyam: follow up pending payments', desc: 'Open Pending payments.' },
            { uid: 'ah-summary', start: icsTime(d, rr.summary), end: icsTime(d, rr.summary, 15), rrule: 'FREQ=DAILY', title: 'Athulyam: record today’s payments & expenses', desc: 'Check the daily summary.' },
            { uid: 'ah-monthly', start: icsTime(d.slice(0, 8) + '01', rr.monthly), end: icsTime(d.slice(0, 8) + '01', rr.monthly, 15), rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', title: 'Athulyam: review last month & take a backup', desc: 'Monthly summary + Backup.' }
          ]), 'text/calendar');
        };
        $('#arrIcs').onclick = function () {
          var list = A.futureBookings(data, today()).filter(function (b) { return b.status === 'Confirmed'; });
          if (!list.length) return toast('No confirmed upcoming arrivals.', true);
          deliverFile('athulyam-arrivals.ics', ics(list.map(function (b) {
            var c = calc(b); return { uid: b.id, start: icsTime(b.checkIn, 12), end: icsTime(b.checkIn, 13), title: 'Arrival: ' + b.guestName + ' (' + roomsLabel(b) + ')', desc: c.nights + ' nights · ' + b.source + ' · balance ' + inr(c.outstanding), alarm: '-PT4H' };
          })), 'text/calendar');
        };
      }
    };
  };

  /* ---------- Encrypted backup file: AES-256-GCM, key from the password with PBKDF2-SHA256 (310,000 rounds). ---------- */
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); }
  function unb64(t) { return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); }); }
  function backupKey(pw, salt, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function lockBackup(plain, pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 310000;
    return backupKey(pw, salt, iter).then(function (key) { return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(plain)); })
      .then(function (ct) { return JSON.stringify({ app: 'athulyam-guest-manager', encrypted: true, v: 1, kdf: 'PBKDF2-SHA256', iterations: iter, salt: b64(salt), iv: b64(iv), data: b64(ct), exportedAt: nowISO(), version: APP_VERSION }); });
  }
  function unlockBackup(j, pw) {
    if (!pw) return Promise.reject(new Error('This backup is encrypted. Enter its backup password.'));
    return backupKey(pw, unb64(j.salt), j.iterations || 310000)
      .then(function (key) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, key, unb64(j.data)); })
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); }, function () { throw new Error('Wrong backup password (or the file is damaged).'); });
  }

  /* ---------- BACKUP & RESTORE ---------- */
  routes.backup = function () {
    var lb = data.meta.lastBackup, ls = data.meta.lastSync;
    var html = '<div class="card"><h3>Status</h3>' + row('Last backup file', lb ? fmtDate(lb.slice(0, 10)) : 'Never') + row('Last cloud sync', ls ? fmtDate(ls.slice(0, 10)) + ' ' + ls.slice(11, 16) + ' UTC' : 'Not set up') +
      row('Records', data.bookings.length + ' bookings · ' + data.queries.length + ' queries · ' + data.payments.length + ' payments · ' + data.expenses.length + ' expenses') + '</div>' +
      '<div class="card"><h3>Backup file (encrypted)</h3><p class="small">Contains everything: settings, rooms, bookings, guest details with ID numbers, payments and expenses. It is <b>locked with a password</b> you choose — without it nobody can read the file, including you, so keep the password safe.</p>' +
      '<div class="two">' + field('Backup password (min 8)', '<input type="password" id="bpw1" autocomplete="new-password">') + field('Repeat password', '<input type="password" id="bpw2" autocomplete="new-password">') + '</div>' +
      '<button class="btn primary" id="bk">Export encrypted backup</button></div>' + 
      '<div class="card"><h3>Restore</h3><p class="small"><b>Merge</b> adds missing records and updates older ones — nothing is duplicated, matched by record ID. <b>Replace</b> wipes this phone first.</p>' +
      '<input type="file" id="rfile" accept=".json,application/json">' + field('Backup password (for encrypted files)', '<input type="password" id="rpw" autocomplete="current-password">') + '<div class="actions"><button class="btn" id="rmerge">Merge from file</button><button class="btn danger" id="rrepl">Replace with file</button></div><div id="rmsg"></div></div>' +
      '<a class="card navrow" href="#/import"><b>Import old queries</b><small>From Numbers, Excel or Google Sheets</small></a>' +
      '<div class="card"><h3>Spreadsheet exports (CSV)</h3><div class="actions"><button class="btn" id="cb">Bookings</button><button class="btn" id="cp">Payments</button><button class="btn" id="ce">Expenses</button><button class="btn" id="cq">Queries</button><button class="btn" id="cgu">Guests & IDs</button></div></div>' +
      '<div class="card"><h3>Clear this device</h3><p class="small">Removes the records from this phone or laptop only, for example to start a second device fresh from your Google Sheet. Nothing is deleted from the Sheet or your other devices; Sync now downloads everything again. To delete a booking everywhere, open it and use Delete booking.</p><button class="btn danger" id="wipe">Clear this device</button></div>';
    return {
      title: 'Backup & restore', tab: 'more', back: '#/more', html: html, after: function () {
        $('#bk').onclick = function () {
          var pw = $('#bpw1').value;
          if (pw.length < 8) return toast('Choose a backup password of at least 8 characters.', true);
          if (pw !== $('#bpw2').value) return toast('The two passwords do not match.', true);
          var plain = JSON.stringify({ app: 'athulyam-guest-manager', version: APP_VERSION, exportedAt: nowISO(), settings: Object.assign({}, data.settings, { pinHash: '', pinSalt: '', syncToken: '', session: '', me: null }), bookings: data.bookings, payments: data.payments, expenses: data.expenses, queries: data.queries }, null, 1);
          lockBackup(plain, pw).then(function (payload) { return deliverFile('athulyam-backup-' + today() + '.json', payload, 'application/json'); }).then(function (ok) {
            if (ok) { data.meta.lastBackup = nowISO(); save(true).then(function () { toast('Backup exported'); render(); }); }
          });
        };
        function readFile(cb) {
          var f = $('#rfile').files[0]; if (!f) return toast('Choose a backup file first.', true);
          var rd = new FileReader();
          rd.onload = function () {
            var fail = function (e) { $('#rmsg').innerHTML = '<div class="warn">' + esc(e.message) + '</div>'; };
            var j; try { j = JSON.parse(rd.result); } catch (e) { return fail(new Error('This is not an Athulyam backup file.')); }
            (j && j.encrypted ? unlockBackup(j, $('#rpw').value) : Promise.resolve(j)).then(function (x) {
              if (!x || x.app !== 'athulyam-guest-manager' || !Array.isArray(x.bookings)) throw new Error('This is not an Athulyam backup file.');
              cb(x);
            }).catch(fail);
          };
          rd.readAsText(f);
        }
        $('#rmerge').onclick = function () {
          readFile(function (j) {
            var res = A.merge(data, j); A.migrateEnquiries(data);
            mergeSettingsLists(j.settings); relink4BHK(data.settings);
            save().then(function () { $('#rmsg').innerHTML = '<div class="ok">Merged: ' + res.added + ' added, ' + res.updated + ' updated, ' + res.skipped + ' already up to date.</div>'; });
          });
        };
        $('#rrepl').onclick = function () {
          readFile(function (j) {
            if (!confirm('Replace ALL data on this phone with this backup (' + j.bookings.length + ' bookings)? This cannot be undone.')) return;
            var keep = { pinHash: data.settings.pinHash, pinSalt: data.settings.pinSalt, syncToken: data.settings.syncToken, syncUrl: data.settings.syncUrl };
            data.settings = Object.assign(defaultSettings(), j.settings || {}, keep);
            data.bookings = j.bookings || []; data.payments = j.payments || []; data.expenses = j.expenses || []; data.queries = j.queries || []; data.meta.srvGen = ''; data.meta.syncCut = ''; A.migrateEnquiries(data); relink4BHK(data.settings);
            save().then(function () { $('#rmsg').innerHTML = '<div class="ok">Restored ' + data.bookings.length + ' bookings.</div>'; });
          });
        };
        $('#cb').onclick = function () {
          var rows = [['Booking no', 'Booking ID', 'Guest', 'Phone', 'Email', 'From query', 'Nationality', 'Country', 'Form C filed', 'ID type', 'ID (stored)', 'Adults', 'Children', 'Room', 'Check-in', 'Check-out', 'Nights', 'Source', 'Status',
            'Room charges', 'Food', 'Additional', 'Discount', 'Coupon code', 'Coupon', 'Cancellation fee', 'Taxable', 'GST', 'Total bill', 'Commission', 'Net after commission', 'Received', 'Outstanding', 'Payout received', 'Created', 'Special requests', 'Notes']];
          data.bookings.forEach(function (b) {
            var c = calc(b);
            rows.push([b.no || '', b.id, b.guestName, b.phone, b.email, b.queryId ? 'Yes' : 'No', b.nationality, b.country, b.formCFiled ? 'Yes' : 'No', b.idType, maskVal(b.idValue), b.adults, b.children, roomsLabel(b), b.checkIn, b.checkOut, c.nights, b.source, b.status,
              c.room, c.food, c.additional, c.discount, b.couponCode || '', c.coupon, c.cancelFee, c.taxable, c.gst, c.total, c.commission, c.net, c.received, c.outstanding, b.payoutReceived, (b.createdAt || '').slice(0, 10), b.specialRequests, b.notes]);
          });
          deliverFile('athulyam-bookings-' + today() + '.csv', csv(rows), 'text/csv');
        };
        $('#cp').onclick = function () {
          var rows = [['Payment ID', 'Booking ID', 'Guest', 'Type', 'Date', 'Amount', 'Method', 'Reference']];
          data.payments.forEach(function (p) { var b = booking(p.bookingId) || {}; rows.push([p.id, p.bookingId, b.guestName || '', p.type || 'payment', p.date, p.amount, p.method, p.ref]); });
          deliverFile('athulyam-payments-' + today() + '.csv', csv(rows), 'text/csv');
        };
        $('#ce').onclick = function () {
          var rows = [['Expense ID', 'Date', 'Category', 'Amount', 'Paid by', 'Note']];
          data.expenses.forEach(function (e) { rows.push([e.id, e.date, e.category, e.amount, e.method, e.note]); });
          deliverFile('athulyam-expenses-' + today() + '.csv', csv(rows), 'text/csv');
        };
        $('#cgu').onclick = function () {
          var rows = [['Booking no', 'Check-in', 'Check-out', 'Rooms', 'Guest', 'Main guest', 'Adult/child', 'Gender', 'Date of birth', 'Nationality', 'Country', 'Mobile', 'ID type', 'ID number', 'Passport no', 'Passport expiry', 'Visa no', 'Visa type', 'Visa valid till', 'Form C arrival', 'Form C departure', 'Documents', 'In Drive']];
          data.bookings.forEach(function (b) { A.guestsOf(b).forEach(function (g) { var dd = liveDocs(g); rows.push([b.no || '', b.checkIn, b.checkOut, roomsLabel(b), g.name, g.primary ? 'Yes' : '', g.type || 'Adult', g.gender || '', g.dob || '', g.nationality, g.country || '', g.phone || '', g.idType || '', maskVal(g.idNumber), maskVal(g.passportNo), g.passportExpiry || '', maskVal(g.visaNo), g.visaType || '', g.visaExpiry || '', g.nationality === 'Foreign' ? (g.formCArrival ? 'Filed' : 'Not filed') : '', g.nationality === 'Foreign' ? (g.formCDeparture ? 'Filed' : 'Not filed') : '', dd.length, dd.filter(function (d) { return d.driveId; }).length]); }); });
          deliverFile('athulyam-guests-' + today() + '.csv', csv(rows), 'text/csv');
        };
        $('#cq').onclick = function () {
          var rows = [['Query ID', 'Received', 'Guest', 'Phone', 'Email', 'Channel', 'Check-in', 'Check-out', 'Adults', 'Children', 'Room', 'Quote', 'Status', 'Outcome', 'Reason not booked', 'Booking ID', 'Asked', 'Notes']];
          data.queries.forEach(function (q) { rows.push([q.id, A.queryDate(q), q.name, q.phone, q.email, q.channel, q.checkIn, q.checkOut, q.adults, q.children, q.roomId ? roomName(q.roomId) : '', q.quote, q.status, q.outcome, q.lostReason, q.bookingId, q.message, q.notes]); });
          deliverFile('athulyam-queries-' + today() + '.csv', csv(rows), 'text/csv');
        };
        $('#wipe').onclick = function () {
          var typed = prompt('This clears every booking, payment, expense and query from THIS device only. Your Google Sheet and other devices keep them, and the next sync downloads them again. Type CLEAR to confirm.');
          if (typed !== 'CLEAR') return toast('Nothing cleared.');
          resetting = true;
          data.bookings = []; data.payments = []; data.expenses = []; data.queries = []; data.deleted = {}; data.meta.srvGen = ''; data.meta.syncCut = ''; data.meta.dirty = {};
          save(true).then(function () { resetting = false; data.settings.settingsAt = ''; knownSettings = settingsFp(data.settings); toast('This device is cleared. Tap Sync now to download your records.'); render(); });
        };
      }
    };
  };
  function mergeSettingsLists(s2) {
    if (!s2) return;
    var s = S();
    (s2.rooms || []).forEach(function (r) { if (!s.rooms.some(function (x) { return x.id === r.id; })) s.rooms.push(r); });
    ['sources', 'expenseCats', 'idTypes'].forEach(function (k) { (s2[k] || []).forEach(function (v) { if (s[k].indexOf(v) < 0) s[k].push(v); }); });
  }

  /* ---------- SETTINGS ---------- */
  routes.settings = function () {
    if (!isOwner()) return accountView();
    var s = S();
    var html = '<form id="sf" novalidate>' +
      '<div class="card"><h3>Business letterhead (confirmations and invoices)</h3>' +
      '<div class="logorow"><img id="logoimg" src="' + esc(s.logo || A.DEFAULT_LOGO) + '" alt="Logo"><div><input type="file" id="logofile" accept="image/*" hidden><button type="button" class="btn sm" id="logopick">' + (s.logo ? 'Change logo' : 'Upload your logo') + '</button>' + (s.logo ? '<button type="button" class="btn sm" id="logoclear">Use default</button>' : '') + '<p class="small">Square PNG or JPG works best. Shown on PDFs and the guest feedback page.</p></div></div>' +
      field('Business name', '<input name="businessName" value="' + esc(s.businessName) + '">') + field('Legal name on GST certificate (if different)', '<input name="legalName" value="' + esc(s.legalName || '') + '" placeholder="Optional">') +
      field('Address', '<textarea name="address" rows="2">' + esc(s.address) + '</textarea>') + '<div class="two">' + field('Phone', '<input name="phone" value="' + esc(s.phone) + '">') + field('Email', '<input name="email" type="email" value="' + esc(s.email) + '">') + '</div>' +
      '<div class="two">' + field('Website', '<input name="website" value="' + esc(s.website || '') + '">') + field('GSTIN', '<input name="gstin" value="' + esc(s.gstin) + '" placeholder="FILL IN: your 15-character GSTIN" autocapitalize="characters">') + '</div>' +
      '<div class="two">' + field('Check-in time', '<input name="checkInTime" value="' + esc(s.checkInTime || '') + '">') + field('Check-out time', '<input name="checkOutTime" value="' + esc(s.checkOutTime || '') + '">') + '</div>' +
      '<div class="three">' + field('Invoice prefix', '<input name="invoicePrefix" value="' + esc(s.invoicePrefix || 'INV') + '" maxlength="5" autocapitalize="characters">') + field('First invoice number', '<input name="invoiceStart" type="number" min="1" value="' + esc(s.invoiceStart || 1) + '">') + field('SAC for other charges', '<input name="sacOther" value="' + esc(s.sacOther || '') + '" placeholder="Optional">') + '</div>' +
      '<p class="small">Invoices are numbered INV-000001, INV-000002… in one continuous series, given at check-out. Rooms use SAC 996311 and food 996331; check the SAC for other charges with your CA.</p>' +
      field('Footer line', '<input name="billFooter" value="' + esc(s.billFooter) + '">') + '</div>' +
      '<div class="card"><h3>GST</h3><label class="chk"><input type="checkbox" name="gstOn"' + (s.gstOn ? ' checked' : '') + '> Charge GST on new bookings by default</label>' +
      '<div class="two">' + field('Room GST % (≤ threshold)', '<input name="gstRoomLow" type="number" step="any" value="' + s.gstRoomLow + '">') + field('Room GST % (above)', '<input name="gstRoomHigh" type="number" step="any" value="' + s.gstRoomHigh + '">') + '</div>' +
      '<div class="three">' + field('Threshold ₹/night', '<input name="gstThreshold" type="number" step="any" value="' + s.gstThreshold + '">') + field('Food GST %', '<input name="gstFood" type="number" step="any" value="' + s.gstFood + '">') + field('Other GST %', '<input name="gstOther" type="number" step="any" value="' + s.gstOther + '">') + '</div>' +
      '<p class="small">Defaults follow the rates in force since 22 Sep 2025 (rooms ≤ ₹7,500/night 5%; food at non-“specified premises” 5%). Confirm the food and other-charges rates with your CA. Changes apply to new bookings; existing bookings keep their rates.</p></div>' +
      (function () {
        var multi = PR && props().length > 1, sp = multi ? settingsPid() : '', shown = s.rooms.filter(function (r) { return !sp || PR.roomPid(s, r) === sp; });
        return '<div class="card"><h3>Rooms & base tariff' + (sp ? ' · ' + esc(PR.label(s, sp)) : '') + '</h3>' +
          (multi ? '<div class="chips" id="srpbar">' + props().map(function (p) { return '<button type="button" class="chip' + (p.id === sp ? ' on' : '') + '" data-srp="' + esc(p.id) + '">' + esc(p.short || p.name) + '</button>'; }).join('') + '</div>' : '') +
          (sp && !shown.length ? '<p class="small"><b>No rooms in ' + esc(PR.label(s, sp)) + ' yet.</b> Tap Add room below.</p>' : '');
      })() + '<div id="rooms">' + s.rooms.map(function (r, i) {
        var sp = PR && props().length > 1 ? settingsPid() : '';
        if (sp && PR.roomPid(s, r) !== sp) return '';
        var others = s.rooms.filter(function (x) { return x.id !== r.id && (x.active !== false || (r.includes || []).indexOf(x.id) >= 0) && (!sp || PR.roomPid(s, x) === sp || (r.includes || []).indexOf(x.id) >= 0); }), inc = r.includes || [];
        return '<div class="roomedit roomrow"><input data-r="' + i + '" data-k="name" value="' + esc(r.name) + '" aria-label="Room name"><input data-r="' + i + '" data-k="tariff" type="number" inputmode="decimal" value="' + esc(r.tariff) + '" aria-label="Tariff per night"><label class="chk sm"><input type="checkbox" data-r="' + i + '" data-k="active"' + (r.active !== false ? ' checked' : '') + '> Active</label></div>' +
          (others.length ? '<details class="fld incl"><summary>' + (inc.length ? 'Includes: ' + esc(inc.map(roomName).join(', ')) : 'Is this unit made of other rooms?') + '</summary><p class="small">Tick the rooms that are part of ' + esc(r.name) + '. Booking it then also blocks them (and booking one of them blocks ' + esc(r.name) + ') in the calendar and the double-booking check.</p>' +
            others.map(function (o) { return '<label class="chk sm"><input type="checkbox" data-inc="' + i + '" value="' + esc(o.id) + '"' + (inc.indexOf(o.id) >= 0 ? ' checked' : '') + '> ' + esc(o.name) + '</label>'; }).join('') + '</details>' : '');
      }).join('') + '</div><button type="button" class="btn sm" id="addroom">' + icon('plus') + 'Add room' + (PR && props().length > 1 ? ' to ' + esc(PR.label(s, settingsPid())) : '') + '</button><p class="small">Tariff is per night. New bookings fill room charges as tariff × nights (season rates where set); you can change the amount on each booking. Untick Active to hide a room without losing its history.</p></div>' +
      '<div class="card"><h3>Food menu</h3><p class="small">Used to read bill photos and to add items by hand. Leave the price empty for MRP items (price entered on each bill). “kg” items take quantities like 1.5.</p><div id="menuEd">' + (function () {
        var cats = [], by = {}; (s.menu || []).forEach(function (m, i) { if (!by[m.cat]) { by[m.cat] = []; cats.push(m.cat); } by[m.cat].push([m, i]); });
        return cats.map(function (cname) { return '<details class="fld"><summary>' + esc(cname) + ' (' + by[cname].length + ')</summary>' + by[cname].map(function (x) { var m = x[0], i = x[1]; return '<div class="roomedit menuline"><input data-mi="' + i + '" data-k="name" value="' + esc(m.name) + '" aria-label="Item"><input data-mi="' + i + '" data-k="price" type="number" inputmode="decimal" min="0" step="any" value="' + (m.price == null ? '' : esc(m.price)) + '" placeholder="MRP" aria-label="Price"><select data-mi="' + i + '" data-k="unit" aria-label="Unit">' + options([{ id: '', name: 'each' }, { id: 'kg', name: 'per kg' }], m.unit || '') + '</select><button type="button" class="x" data-rmmi="' + i + '" aria-label="Remove item">−</button></div>'; }).join('') +
          '<button type="button" class="btn sm" data-addmi="' + esc(cname) + '">' + icon('plus') + 'Add to ' + esc(cname) + '</button></details>'; }).join('');
      })() + '</div></div>' +
      '<div class="card"><h3>Meal rates (per person)</h3><div class="three">' + A.MEALS.map(function (m) { return field(m + ' ₹', '<input data-mr="' + m + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(num((s.mealRates || {})[m]) || '') + '">'); }).join('') + '</div>' +
      '<p class="small">Ticking a meal on a booking charges persons × this rate. You can change persons or the amount on each booking.</p></div>' +
      '<div class="card"><h3>Services</h3><div id="svcs">' + (s.services || []).map(function (v, i) {
        return '<div class="roomedit"><input data-sv="' + i + '" data-k="name" value="' + esc(v.name) + '" placeholder="e.g. Bonfire" aria-label="Service name"><input data-sv="' + i + '" data-k="rate" type="number" inputmode="decimal" min="0" step="any" value="' + esc(num(v.rate) || '') + '" placeholder="₹ each" aria-label="Default price"><button type="button" class="x" data-rmsv="' + i + '" aria-label="Remove service">−</button></div>';
      }).join('') + '</div><button type="button" class="btn sm" id="addsv">' + icon('plus') + 'Add service</button><p class="small">Shown in the list when you add a service to a day of a booking (quantity × price). You can also type a one-off service there.</p></div>' +
      '<div class="card"><h3>Season rate card</h3><div id="seasons">' + s.seasons.map(function (se, i) {
        return '<div class="season"><div class="two"><input data-s="' + i + '" data-k="name" value="' + esc(se.name) + '" placeholder="Season name"><button type="button" class="btn sm danger" data-dels="' + i + '">Remove</button></div><div class="two"><label class="chk" style="grid-column:1/-1"><input type="checkbox" data-s="' + i + '" data-k="peak"' + (isPeakSeason(se) ? ' checked' : '') + '> Peak days (a room booking asks before closing the 4BHK; unpaid: keep it open)</label><input type="date" data-s="' + i + '" data-k="from" value="' + esc(se.from) + '"><input type="date" data-s="' + i + '" data-k="to" value="' + esc(se.to) + '"></div>' +
          s.rooms.filter(function (r) { return r.active !== false; }).map(function (r) { return '<label class="fld inline2"><span>' + esc(r.name) + ' ₹/night</span><input type="number" inputmode="decimal" data-s="' + i + '" data-room="' + r.id + '" value="' + esc((se.rates || {})[r.id] || '') + '"></label>'; }).join('') + '</div>';
      }).join('') + '</div><button type="button" class="btn sm" id="addseason">' + icon('plus') + 'Add season</button><p class="small">On the booking form, room charges use the season rate for each night that falls in a season, otherwise the base tariff.</p></div>' +
      '<div class="card"><h3>Payments & reviews</h3><div class="two">' + field('Token amount ₹', '<input name="tokenAmount" type="number" inputmode="decimal" min="0" value="' + esc(s.tokenAmount) + '">') +
      field('Your UPI ID', '<input name="upiId" value="' + esc(s.upiId) + '" placeholder="FILL IN: name@bank">') + '</div>' +
      field('Coupon code prefix', '<input name="couponPrefix" value="' + esc(s.couponPrefix || 'ATH') + '" maxlength="8" autocapitalize="characters">', '', 'Codes look like ATH10-K7QM (10% off) or ATHR500-K7QM (₹500 off).') +
      field('Google review link', '<input name="rl_google" value="' + esc(s.reviewLinks.google) + '">', '', 'Replace with the link from Google’s “Ask for reviews” button on your Business Profile — it opens the review box directly.') +
      s.sources.filter(function (x) { return x !== 'Direct Booking' && x !== 'Other' && x !== 'Travel Agent' && x !== 'Google'; }).map(function (src) {
        return field(src + ' property page', '<input data-rl="' + esc(src) + '" value="' + esc(s.reviewLinks[src] || '') + '" placeholder="Leave empty to skip">');
      }).join('') +
      '<label class="chk"><input type="checkbox" name="autoReviewEmail"' + (s.autoReviewEmail !== false ? ' checked' : '') + '> Also email the review request automatically after check-out (off by default: you send it on WhatsApp from the booking)</label></div>' +
      '<div class="card"><h3>Your own booking fields</h3><div id="cfs">' + (s.customFields || []).map(function (cf, i) {
        return '<div class="roomedit"><input data-cfi="' + i + '" data-k="label" value="' + esc(cf.label) + '" placeholder="e.g. Vehicle number"><button type="button" class="x" data-rmcf="' + i + '" aria-label="Remove field">−</button></div>';
      }).join('') + '</div><button type="button" class="btn sm" id="addcf">' + icon('plus') + 'Add field</button><p class="small">Shown on every booking form under More details, on the guest register PDF and in the Bookings tab.</p></div>' +
      '<div class="card"><h3>Lists</h3>' + field('Booking sources (one per line)', '<textarea name="sources" rows="5">' + esc(s.sources.join('\n')) + '</textarea>') +
      field('Expense categories (one per line)', '<textarea name="expenseCats" rows="5">' + esc(s.expenseCats.join('\n')) + '</textarea>') + '</div>' +
      '<div class="card"><h3>Guest IDs & documents</h3><label class="chk"><input type="radio" name="idMode" value="full"' + (s.idMode === 'full' ? ' checked' : '') + '> Full ID numbers</label>' +
      '<label class="chk"><input type="radio" name="idMode" value="last4"' + (s.idMode !== 'full' ? ' checked' : '') + '> Last 4 characters only</label>' +
      '<label class="chk"><input type="checkbox" name="uploadDocs"' + (s.uploadDocs !== false ? ' checked' : '') + '> Copy ID photos and documents to Google Drive at each sync</label>' +
      field('Keep photos on this phone after check-out (days)', '<input name="keepPhotosDays" type="number" min="1" value="' + esc(s.keepPhotosDays || 30) + '">', '', 'Only removed from the phone once they are safely in Drive.') +
      '<div class="three">' + field('Repeat tag: stays', '<input name="repeatStays" type="number" min="2" value="' + esc(s.repeatStays || 3) + '">', '', 'Stays needed.') +
      field('Premium: paid in one stay (₹)', '<input name="premiumOne" type="number" min="0" value="' + esc(s.premiumOne || 10000) + '">') +
      field('or paid over last 3 stays (₹)', '<input name="premiumThree" type="number" min="0" value="' + esc(s.premiumThree || 15000) + '">') + '</div>' +
      '<p class="small">Guests are matched by mobile number. Repeat and Premium are separate tags; a guest can have both.</p>' +
      field('Booking number prefix', '<input name="bookingPrefix" value="' + esc(s.bookingPrefix || 'ATH') + '" maxlength="6" autocapitalize="characters">', '', 'Booking numbers look like ATH-000256 and keep counting up (they never restart). Changing it affects new bookings only.') +
      '<p class="small">ID numbers, photos, passports and visas are personal data. They are kept on this phone (protected by your phone lock and the app PIN) and in your own Google Drive. Share the Drive folder with nobody else.</p></div>' +
      '<div class="card"><h3>Backups</h3>' + field('Warn me if no backup or sync for (days)', '<input name="backupDays" type="number" min="1" value="' + s.backupDays + '">') + '</div>' +
      '<button class="btn primary big" type="submit">Save settings</button></form>' +
      '<div class="card"><h3>App lock (PIN)</h3><p class="small">' + (s.pinHash ? 'PIN lock is on. The app locks when reopened after ' + s.lockMinutes + ' minutes.' : 'Off. A web app cannot use Face ID, so a PIN is the lock option.') + '</p>' +
      '<div class="actions"><button class="btn" id="setpin">' + (s.pinHash ? 'Change PIN' : 'Set a PIN') + '</button>' + (s.pinHash ? '<button class="btn danger" id="rmpin">Remove PIN</button>' : '') + '</div></div>' +
      '<div class="card"><h3>Cloud sync to your Google Sheet</h3><p class="small">Optional and free. Sends a copy of all records to your own Google Sheet, which keeps dated backups in your Drive and emails your reminders. Follow the setup guide to get these two values.</p>' +
      field('Web app URL', '<input id="surl" value="' + esc(s.syncUrl) + '" placeholder="FILL IN: https://script.google.com/macros/s/…/exec">') +
      field('Sync key', '<input id="stok" value="' + esc(s.syncToken) + '" placeholder="FILL IN: key shown in your Sheet" autocomplete="off">') +
      '<label class="chk"><input type="checkbox" id="sauto"' + (s.autoSync ? ' checked' : '') + '> Sync after every change I save (when online)</label><p class="small">There is no timed syncing. To get changes made on the other device, tap Sync now (here, at the bottom of any booking or query, or on Home).</p>' +
      '<div class="actions"><button class="btn" id="ssave">Save sync settings</button><button class="btn primary" id="snow">Sync now</button></div><div id="smsg">' + syncStatusHtml() + '</div>' +
      '<p class="small">Staff or partner phone? Do not enter the Sync key: <a href="#/login">sign in with your email</a>. Owner: add people in More → Staff & partner logins.</p></div>';
    return {
      title: 'Settings', tab: 'more', back: '#/more', html: html, after: function () {
        var f = $('#sf');
        function collectRooms() {
          $$('[data-r]', f).forEach(function (el) {
            var r = s.rooms[+el.dataset.r];
            if (el.dataset.k === 'active') r.active = el.checked; else if (el.dataset.k === 'tariff') r.tariff = r2(el.value); else r.name = el.value.trim() || r.name;
          });
          $$('[data-inc]', f).forEach(function (el) { var r = s.rooms[+el.dataset.inc]; if (!r.__incSeen) { r.includes = []; r.__incSeen = 1; } if (el.checked) r.includes.push(el.value); });
          s.rooms.forEach(function (r) { delete r.__incSeen; });
          $$('[data-mi]', f).forEach(function (el) { var m = s.menu[+el.dataset.mi]; if (!m) return; if (el.dataset.k === 'price') m.price = el.value === '' ? null : r2(el.value); else if (el.dataset.k === 'unit') m.unit = el.value; else m.name = el.value.trim() || m.name; });
          s.mealRates = s.mealRates || {}; $$('[data-mr]', f).forEach(function (el) { s.mealRates[el.dataset.mr] = r2(el.value); });
          s.services = s.services || []; $$('[data-sv]', f).forEach(function (el) { var v = s.services[+el.dataset.sv]; if (!v) return; if (el.dataset.k === 'rate') v.rate = r2(el.value); else v.name = el.value.trim(); });
          $$('[data-s]', f).forEach(function (el) {
            var se = s.seasons[+el.dataset.s];
            if (el.dataset.room) { se.rates = se.rates || {}; se.rates[el.dataset.room] = r2(el.value); } else if (el.dataset.k === 'peak') se.peak = el.checked; else se[el.dataset.k] = el.value;
          });
        }
        $('#logopick').onclick = function () { $('#logofile').click(); };
        $('#logofile').onchange = function () {
          var file = this.files && this.files[0]; if (!file) return;
          makeLogo(file).then(function (url) { s.logo = url; return save(); }).then(function () { toast('Logo saved. It reaches the Sheet at the next sync.'); render(); }).catch(function (e) { toast('Could not read that image: ' + e.message, true); });
        };
        var lc = $('#logoclear'); if (lc) lc.onclick = function () { s.logo = ''; save().then(render); };
        function collectCf() { $$('[data-cfi]', f).forEach(function (el) { var cf = s.customFields[+el.dataset.cfi]; cf.label = el.value.trim(); }); }
        $('#addcf').onclick = function () { collectRooms(); s.customFields = s.customFields || []; collectCf(); s.customFields.push({ id: 'cf-' + uid().slice(0, 8), label: '', required: false }); save(); render(); };
        $$('[data-rmcf]').forEach(function (x) { x.onclick = function () { collectRooms(); collectCf(); s.customFields.splice(+x.dataset.rmcf, 1); save(); render(); }; });
        $$('[data-addmi]').forEach(function (x) { x.onclick = function () { collectRooms(); var nm = prompt('Item name'); if (!nm || !nm.trim()) return; var pr = prompt('Price ₹ (leave empty for MRP)', ''); s.menu.push({ id: 'm-' + uid().slice(0, 8), cat: x.dataset.addmi, name: nm.trim(), price: pr === null || pr.trim() === '' ? null : r2(pr), aliases: [], unit: '' }); save(); render(); }; });
        $$('[data-rmmi]').forEach(function (x) { x.onclick = function () { collectRooms(); var m = s.menu[+x.dataset.rmmi]; if (!confirm('Remove ' + m.name + ' from the menu? Bookings that have it keep it.')) return; s.menu.splice(+x.dataset.rmmi, 1); save(); render(); }; });
        $('#addsv').onclick = function () { collectRooms(); s.services = s.services || []; s.services.push({ name: '', rate: 0 }); save(); render(); };
        $$('[data-rmsv]').forEach(function (x) { x.onclick = function () { collectRooms(); s.services.splice(+x.dataset.rmsv, 1); save(); render(); }; });
        $('#addroom').onclick = function () {
          collectRooms(); var nr = { id: uid(), name: 'Room ' + (s.rooms.length + 1), tariff: 0, active: true, clean: true };
          if (PR) nr.propertyId = props().length > 1 ? settingsPid() : PR.mainPid(s);
          s.rooms.push(nr); save(); render();
        };
        $$('[data-srp]').forEach(function (c) { c.onclick = function () { collectRooms(); setSettingsPid(c.dataset.srp); save(); render(); }; });
        $('#addseason').onclick = function () { collectRooms(); s.seasons.push({ id: uid(), name: 'Peak season', from: '', to: '', rates: {} }); save(); render(); };
        $$('[data-dels]').forEach(function (b) { b.onclick = function () { collectRooms(); s.seasons.splice(+b.dataset.dels, 1); save(); render(); }; });
        f.onsubmit = function (ev) {
          ev.preventDefault();
          collectRooms(); collectCf(); s.customFields = s.customFields.filter(function (cf) { return cf.label; });
          s.services = (s.services || []).filter(function (v) { return v.name; });
          ['businessName', 'legalName', 'address', 'phone', 'email', 'gstin', 'billFooter', 'website', 'checkInTime', 'checkOutTime', 'sacOther'].forEach(function (k) { s[k] = f.elements[k].value.trim(); });
          s.invoicePrefix = (f.elements.invoicePrefix.value || 'INV').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'INV'; s.invoiceStart = Math.max(1, Math.round(num(f.elements.invoiceStart.value)) || 1);
          s.gstin = s.gstin.toUpperCase();
          if (s.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(s.gstin)) return toast('GSTIN should be 15 characters starting with 2 digits.', true);
          s.gstOn = f.elements.gstOn.checked;
          ['gstRoomLow', 'gstRoomHigh', 'gstThreshold', 'gstFood', 'gstOther', 'backupDays'].forEach(function (k) { s[k] = num(f.elements[k].value); });
          var src = f.elements.sources.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
          var cats = f.elements.expenseCats.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
          if (!src.length || !cats.length) return toast('Keep at least one source and one expense category.', true);
          s.sources = src; s.expenseCats = cats;
          s.couponPrefix = (f.elements.couponPrefix.value || 'ATH').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ATH'; s.tokenAmount = r2(f.elements.tokenAmount.value) || 500; s.upiId = f.elements.upiId.value.trim(); s.autoReviewEmail = f.elements.autoReviewEmail.checked;
          s.reviewLinks.google = f.elements.rl_google.value.trim();
          $$('[data-rl]', f).forEach(function (el) { s.reviewLinks[el.dataset.rl] = el.value.trim(); });
          var badLink = Object.keys(s.reviewLinks).filter(function (k) { return s.reviewLinks[k] && !/^https:\/\//.test(s.reviewLinks[k]); });
          if (badLink.length) return toast('Links must start with https:// (' + badLink.join(', ') + ')', true);
          s.idMode = f.elements.idMode.value; s.uploadDocs = f.elements.uploadDocs.checked; s.keepPhotosDays = Math.max(1, num(f.elements.keepPhotosDays.value) || 30); s.repeatStays = Math.max(2, Math.round(num(f.elements.repeatStays.value)) || 3); s.premiumOne = Math.max(0, num(f.elements.premiumOne.value)); s.premiumThree = Math.max(0, num(f.elements.premiumThree.value));
          s.bookingPrefix = (f.elements.bookingPrefix.value || 'ATH').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ATH';
          if (s.seasons.some(function (se) { return se.from && se.to && se.from > se.to; })) return toast('A season ends before it starts.', true);
          save().then(function () { toast('Settings saved'); render(); });
        };
        $('#setpin').onclick = function () {
          var p1 = prompt('Enter a 4–6 digit PIN'); if (p1 === null) return;
          if (!/^\d{4,6}$/.test(p1)) return toast('PIN must be 4 to 6 digits.', true);
          var p2 = prompt('Enter the PIN again'); if (p2 !== p1) return toast('PINs did not match.', true);
          var salt = uid(); hash(salt + p1).then(function (h) { s.pinSalt = salt; s.pinHash = h; unlocked = true; save(true); toast('PIN set'); render(); });
        };
        var rm = $('#rmpin'); if (rm) rm.onclick = function () { if (confirm('Remove the PIN lock?')) { s.pinHash = ''; s.pinSalt = ''; save(true); render(); } };
        $('#ssave').onclick = function () {
          s.syncUrl = $('#surl').value.trim(); s.syncToken = $('#stok').value.trim(); s.autoSync = $('#sauto').checked;
          if (s.syncUrl && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(s.syncUrl)) return toast('That does not look like an Apps Script web app URL ending in /exec.', true);
          save(true).then(function () { toast('Sync settings saved'); });
        };
        $('#snow').onclick = function () { syncNow(true); };

      }
    };
  };

  routes.about = function () {
    return {
      title: 'Your data', tab: 'more', back: '#/more', html: '<div class="card"><h3>Where your data is stored</h3>' +
        '<p>Everything you enter is saved <b>only on this phone</b>, inside this app’s private storage (IndexedDB). The website that delivers the app holds code only — never guest data.</p>' +
        '<p>It is protected by your phone’s own encryption and passcode. Optional PIN lock adds a second check when opening the app.</p>' +
        '<p><b>Backups</b> (password-encrypted file) include settings, rooms, bookings, guests with their full ID, passport and visa details, payments and expenses. PIN and sync key are left out. ID photos are not in the backup file — they live on this phone and in your Google Drive booking folders.</p>' +
        '<p><b>Cloud sync</b> (optional) copies the same records to a Google Sheet in <b>your own</b> Google account and keeps dated backup files in your Drive. The link to it is a private script address plus a secret key sent inside the request, not in the URL.</p>' +
        '<p><b>Important:</b> deleting the app from your Home Screen, or clearing Safari website data, can erase the phone copy. Keep backups or sync on.</p></div>'
    };
  };

  /* ---------- PIN lock ---------- */
  function hash(s) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }); }
  var unlocked = false, hiddenAt = 0;
  function locked() { return !!(data && data.settings.pinHash) && !unlocked; }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hiddenAt = Date.now();
    else if (data && data.settings.pinHash && hiddenAt && Date.now() - hiddenAt > num(data.settings.lockMinutes || 5) * 60000) { unlocked = false; render(); }
  });
  function renderLock() {
    $('#title').textContent = S().businessName; if ($('#back')) $('#back').style.display = 'none';
    $('#main').innerHTML = '<form id="lf" class="card lock"><div class="leaf">❦</div><h3>Enter PIN</h3><input id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6"><button class="btn primary big">Unlock</button><p class="small">Forgot your PIN? Delete and re-add the app, then restore your latest backup.</p></form>';
    $('#pin').focus();
    $('#lf').onsubmit = function (ev) {
      ev.preventDefault();
      hash(S().pinSalt + $('#pin').value).then(function (h) { if (h === S().pinHash) { unlocked = true; render(); } else { toast('Wrong PIN', true); $('#pin').value = ''; } });
    };
  }

  /* ---------- Cloud sync (Google Sheet via Apps Script web app) ---------- */
  var syncTimer = null, syncing = false;
  var syncAgain = false;
  function scheduleSync() {
    var s = data.settings; if (!s.autoSync || !cloudReady()) return;
    clearTimeout(syncTimer); syncTimer = setTimeout(function () { syncNow(false); }, 1500);
  }
  /* Sync now box at the bottom of each booking and query (and on Home). */
  function syncCard() {
    if (!S().syncUrl) return '<div class="card"><h3>Sync</h3><p class="small">Cloud sync is not set up yet (More → Settings → Cloud sync).</p></div>';
    return '<div class="card"><h3>Sync</h3><p class="small">Changes sync by themselves after you save. Tap Sync now to send and fetch the latest (for example after working on the other device).</p>' +
      '<div class="actions"><button class="btn primary" data-syncnow>Sync now</button></div><div data-syncmsg>' + syncStatusHtml() + '</div></div>';
  }
  function bindSyncCard() {
    $$('[data-syncnow]').forEach(function (x) { x.onclick = function () { x.disabled = true; x.textContent = 'Syncing…'; syncNow(true); if (!syncing) { x.disabled = false; x.textContent = 'Sync now'; } }; });
  }
  function syncStatusHtml() {
    var m = data.meta;
    if (m.lastSyncError) return '<div class="warn">Last sync failed: ' + esc(m.lastSyncError) + '</div>';
    return m.lastSync ? '<div class="ok">Last synced ' + new Date(m.lastSync).toLocaleString('en-IN') + '</div>' : '';
  }
  function syncNow(manual) {
    var s = data.settings;
    if (!cloudReady()) { if (manual) toast(s.syncUrl ? 'Sign in again (More → My account).' : 'Enter the web app URL and sync key first.', true); return; }
    if (!navigator.onLine) { if (manual) toast('You are offline. Data is safe on the phone; sync later.', true); return; }
    if (syncing) { syncAgain = true; return; } syncing = true; syncAgain = false; syncDot();
    /* 2.2.1: send only what changed since the last sync (full copy the first time, after a restore/clear, once a day,
       or when the Sheet asks). Needs Code.gs 2.2.1; with an older Code.gs every sync stays a full copy. */
    trackChanges();
    var m0 = data.meta, quick = quickNext; quickNext = false;
    var full = !m0.srvGen || !m0.syncCut || !m0.lastFullAt || (Date.now() - new Date(m0.lastFullAt).getTime()) > 864e5;
    var cut = nowISO(), dirty = m0.dirty = m0.dirty || {}, sentD = Object.assign({}, dirty), sentS = m0.dirtySettings || '';
    var pickK = function (k) { return full ? data[k] : (data[k] || []).filter(function (r) { return dirty[k + ':' + r.id]; }); };
    var body = JSON.stringify(authOf({ action: 'sync', sentAt: nowISO(), appVersion: APP_VERSION, delta: !full, quick: quick, since: full ? '' : (m0.srvSince || ''), gen: m0.srvGen || '',
      data: { settings: full || sentS ? Object.assign({}, s, { pinHash: '', pinSalt: '', syncToken: '', session: '', me: null }) : {}, bookings: pickK('bookings'), payments: pickK('payments'), expenses: pickK('expenses'), queries: pickK('queries'), deleted: data.deleted || {} } }));
    lastSyncBytes = body.length;
    fetch(s.syncUrl, { method: 'POST', body: body, redirect: 'follow' })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        var j; try { j = JSON.parse(t); } catch (e) { throw new Error('Unexpected reply from Google. Check the web app is deployed with access “Anyone”.'); }
        if (j.needFull) { data.meta.srvGen = ''; data.meta.syncCut = ''; syncAgain = true; return; } /* the Sheet lost its copy or was reset: send everything */
        if (j.signedOut && S().session) { syncAgain = false; return signOut(j.error || 'You were signed out.'); } /* 2.5.0: owner removed access: data leaves this phone */
        if (!j.ok) throw new Error(j.error || 'Sync rejected');
        if (j.me && S().session) S().me = j.me;
        if (j.refused && j.refused.length) toast('Not saved: ' + j.refused[0].why + (j.refused.length > 1 ? ' (+' + (j.refused.length - 1) + ' more)' : ''), true);
        data.meta.lastSync = nowISO(); data.meta.lastSyncError = '';
        if (j.gen && j.since) { data.meta.srvGen = j.gen; data.meta.srvSince = j.since; data.meta.syncCut = cut; if (full) data.meta.lastFullAt = cut; }
        else { data.meta.srvGen = ''; } /* older Code.gs: keep sending full copies */
        /* what was sent is at the Sheet now; anything changed again while sending stays marked */
        var dd = data.meta.dirty || {}; Object.keys(sentD).forEach(function (k) { if (dd[k] === sentD[k]) delete dd[k]; });
        if (full) Object.keys(dd).forEach(function (k) { if (dd[k] <= cut) delete dd[k]; });
        if ((data.meta.dirtySettings || '') === sentS || full) data.meta.dirtySettings = (data.meta.dirtySettings || '') > cut ? data.meta.dirtySettings : '';
        if (j.data) applyServer(j.data, !!(j.scoped && j.full));
        if (j.ext && Array.isArray(j.ext.blocks)) data.ext = j.ext;
        Object.keys(j.folders || {}).forEach(function (id) { var bk = booking(id); if (bk) bk.driveUrl = j.folders[id]; });
        return save(true).then(function () {
          /* records were replaced by the merged copy: redraw so buttons act on the fresh records (not while a form is open) */
          if (j.data && !/^#\/(new|edit|gx|pay|qnew|qedit|settings|importbk|import|formc|staffedit|leave|laundry(send|recv|pay|collect|stock|setup|count|got|bill)|pricingsetup|pricequote)/.test(location.hash)) render();
          if (manual) toast('Synced to Google Sheet'); return uploadDocs(manual);
        }).then(function () { if (docsRedraw && /^#\/gx\//.test(location.hash)) try { docsRedraw(); } catch (e) { /* screen changed */ }
        });
      })
      .catch(function (e) {
        data.meta.lastSyncError = e.message || String(e); save(true);
        if (manual) toast('Sync failed: ' + data.meta.lastSyncError, true);
      })
      .then(function () { syncing = false; syncDot(); $$('#smsg,[data-syncmsg]').forEach(function (sm) { sm.innerHTML = syncStatusHtml(); }); $$('[data-syncnow]').forEach(function (x) { x.disabled = false; x.textContent = 'Sync now'; }); if (syncAgain) { syncAgain = false; setTimeout(function () { syncNow(false); }, 300); } });
  }
  /* Bring in what other devices (and the Sheet) changed. Newest change of each record wins; device-only settings stay. */
  function applyServer(remote, replace) {
    trackChanges();
    var localDocs = {};
    data.bookings.forEach(function (b) { A.guestsOf(b).concat([{ docs: b.billDocs || [] }]).forEach(function (g) { (g.docs || []).forEach(function (d) { localDocs[d.id] = d.local; }); }); });
    var m = null, mine = data.settings;
    if (replace) {
      /* 2.5.0: a staff / partner phone holds exactly its share as the Sheet sent it (finished stays drop off, refused
         changes are undone); only changes made on this phone while the sync was running stay on top */
      var dd = data.meta.dirty || {};
      A.COLLS.forEach(function (k) {
        var loc = {}; (data[k] || []).forEach(function (r) { if (r && dd[k + ':' + r.id]) loc[r.id] = r; });
        var out = (remote[k] || []).map(function (r) { if (loc[r.id]) { var l = loc[r.id]; delete loc[r.id]; return l; } return r; });
        Object.keys(loc).forEach(function (id) { out.push(loc[id]); });
        data[k] = out;
      });
      data.deleted = remote.deleted || {};
    } else {
      m = A.syncMerge(data, remote);
      A.COLLS.forEach(function (k) { data[k] = m[k]; });
      data.deleted = m.deleted;
    }
    var rs = !isOwner() && remote.settings && Object.keys(remote.settings).length ? remote.settings : (m ? m.settings : mine);
    if (rs !== mine) {
      var ns = JSON.parse(JSON.stringify(rs));
      DEVICE_KEYS.forEach(function (k) { if (k !== 'settingsAt') ns[k] = mine[k]; });
      var def = defaultSettings(); Object.keys(def).forEach(function (k) { if (ns[k] === undefined) ns[k] = def[k]; });
      data.settings = ns;
    }
    data.bookings.forEach(function (b) { A.guestsOf(b).concat([{ docs: b.billDocs || [] }]).forEach(function (g) { (g.docs || []).forEach(function (d) { d.local = localDocs[d.id] === undefined ? false : localDocs[d.id]; }); }); });
    trackInit();
    data.meta.lastMergeStats = m ? m.stats : { scoped: true };
  }
  /* Confirmation / invoice PDF from the Sheet, then the share menu (WhatsApp) with the file attached. */
  /* Confirmation / invoice PDF from the Sheet, then the share menu (WhatsApp) with the file attached.
     2.1.5: the PDF is asked for only after the Sheet has this phone's latest copy (status, payments), the reply is
     checked to be the document that was asked for, and a ready PDF survives screen redraws (kept per booking). */
  var readyDocs = {};
  function markSent(b, kind) {
    var lb = booking(b.id) || b, t = nowISO();
    lb[kind === 'welcome' ? 'welcomeSentAt' : kind === 'invoice' ? 'invoiceSentAt' : kind === 'statement' ? 'statementSentAt' : 'confirmationSentAt'] = t;
    if (kind === 'invoice') lb.reviewWaAt = lb.reviewWaAt || t; /* the invoice message carries the review request */
    lb.updatedAt = t; save();
  }
  function readyLabel(kind) { return kind === 'welcome' ? 'Welcome ready — tap to send' : kind === 'invoice' ? 'Invoice ready — tap to send' : kind === 'statement' ? 'Statement ready — tap to send' : 'Confirmation ready — tap to send'; }
  var busyDocs = {};
  function freshReady(b, kind) {
    var key = b.id + '|' + kind, r = readyDocs[key];
    if (r && r.stamp !== docStamp(b)) { delete readyDocs[key]; return null; } /* booking or payments changed since the PDF was made */
    return r || null;
  }
  function showReady(b, kind, btn) {
    var r = freshReady(b, kind);
    if (busyDocs[b.id + '|' + kind]) { btn.disabled = true; btn.textContent = 'Preparing PDF…'; return; }
    if (!r) return;
    btn._ready = true; btn.classList.add('ready'); btn.textContent = readyLabel(kind);
  }
  /* iPhone allows the share menu only straight from a tap. Making the PDF takes a few seconds, so the PDF is kept
     and the next tap opens the share menu at once. */
  function shareReady(b, kind, btn) {
    var key = b.id + '|' + kind, r = readyDocs[key];
    var p; try { p = navigator.share({ files: [r.file], text: r.text, title: r.file.name }); } catch (e) { p = Promise.reject(e); }
    return p.then(function () { delete readyDocs[key]; markSent(b, kind); toast('Shared'); })
      .catch(function (e) { if (!e || e.name !== 'AbortError') toast(e && e.message || String(e), true); })
      .then(function () { btn._ready = !!readyDocs[key]; if (!readyDocs[key]) { btn.classList.remove('ready'); btn.textContent = r.label; } btn.disabled = false; });
  }
  function docText(b, kind, j) {
    var s = S(), first = firstName(b.guestName), B = A.biz(s);
    if (kind === 'statement') return 'Namaste ' + first + ', please find attached the day-wise details of the food and services during your stay at ' + B.name + ' (booking ' + (b.no || '') + ').';
    if (kind === 'invoice') return 'Namaste ' + first + ', thank you for staying at ' + B.name + '. Your tax invoice ' + (j.invoiceNo || b.invoiceNo || '') + ' for booking ' + (b.no || '') + ' is attached.\n\n' + reviewText(b).replace(/^Namaste [^,]*, thank you for staying with us at [^.]*\.\s*/, '');
    return 'Namaste ' + first + ', your booking at ' + B.name + ' is confirmed. Booking reference ' + (b.no || '') + '. Check-in from ' + B.checkInTime + ', check-out by ' + B.checkOutTime + '. Your confirmation is attached. Call or WhatsApp ' + B.phone + ' for anything you need.';
  }
  /* The Sheet names files "ATH-… Booking Confirmation.pdf", "ATH-… Tax Invoice INV-….pdf", "ATH-… Food and Services Statement.pdf". */
  function wrongDoc(kind, j) {
    var n = String(j.name || '');
    if (kind === 'invoice') return !(j.invoiceNo || /invoice/i.test(n)) || /confirmation/i.test(n);
    if (kind === 'confirmation') return /invoice|statement/i.test(n);
    if (kind === 'statement') return /confirmation|invoice/i.test(n);
    return false;
  }
  function sendDoc(b0, kind, btn, prepareOnly) {
    var b = booking(b0.id) || b0;
    if (kind === 'welcome') return sendWelcome(b, btn);
    if (freshReady(b, kind)) return shareReady(b, kind, btn);
    if (btn.classList.contains('ready')) { btn.classList.remove('ready'); toast('The booking changed after the PDF was made — making a fresh one…'); }
    if (kind === 'invoice' && b.invoiceOpen) return toast('Finish the invoice revision first (button under Confirmation & invoice).', true);
    var s = S();
    if (!cloudReady()) return toast('Set up Cloud sync first (More → Settings).', true);
    if (!navigator.onLine) return toast('You are offline. Try again with internet.', true);
    if (kind === 'invoice' && b.status !== 'Checked Out') return toast('Mark the guest Checked Out first. The invoice is made at check-out.', true);
    if (busyDocs[b.id + '|' + kind]) return toast('Still preparing the PDF…');
    busyDocs[b.id + '|' + kind] = 1;
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Preparing PDF…';
    function done() { delete busyDocs[b.id + '|' + kind]; var nb = document.contains(btn) ? btn : $('[data-doc="' + kind + '"]'); if (!nb) return; nb.disabled = false; if (!readyDocs[b.id + '|' + kind]) nb.textContent = label; else showReady(b, kind, nb); }
    waitSync().then(function () {
      if (data.meta.lastSyncError) throw new Error('Sync with the Google Sheet failed (' + data.meta.lastSyncError + '). The PDF was not made, so nothing wrong is sent. Try again.');
      return fetch(s.syncUrl, { method: 'POST', redirect: 'follow', body: JSON.stringify(authOf({ action: 'doc', bookingId: b.id, kind: kind })) }).then(function (r) { return r.text(); });
    }).then(function (t) {
      var j; try { j = JSON.parse(t); } catch (e) { throw new Error('Unexpected reply from Google. Open Apps Script → Deploy → Manage deployments → edit → New version → Deploy.'); }
      if (!j.ok) throw new Error(j.error || 'Could not make the PDF');
      if (wrongDoc(kind, j)) throw new Error('Google sent the ' + (/confirmation/i.test(j.name || '') ? 'booking confirmation' : 'wrong document') + ' instead of the ' + (kind === 'invoice' ? 'invoice' : kind) + ' (' + (j.name || 'no name') + '). Nothing was sent. Tap Sync now, then try again. If it repeats, the Apps Script needs updating.');
      b = booking(b.id) || b;
      if (j.invoiceNo && !b.invoiceNo) { b.invoiceNo = j.invoiceNo; b.invoiceDate = j.invoiceDate; trackInit(); save(true); }
      var bytes = Uint8Array.from(atob(j.pdf), function (ch) { return ch.charCodeAt(0); });
      var blob = new Blob([bytes], { type: 'application/pdf' }), name = j.name || (kind + '.pdf');
      var text = docText(b, kind, j);
      var file = null; try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { file = null; }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        var key = b.id + '|' + kind;
        if (prepareOnly) { readyDocs[key] = { file: file, text: text, label: label, stamp: docStamp(b) }; if (location.hash === '#/guest/' + b.id) render(); toast((kind === 'invoice' ? 'Invoice ' + (j.invoiceNo || b.invoiceNo || '') : 'PDF') + ' ready. Tap the green button to send it on WhatsApp.'); return; }
        return navigator.share({ files: [file], text: text, title: name }).then(function () {
          markSent(b, kind); toast('Shared');
        }).catch(function (e) {
          if (e && e.name === 'NotAllowedError') { readyDocs[key] = { file: file, text: text, label: label, stamp: docStamp(b) }; return; }
          if (e && e.name !== 'AbortError') throw e;
        });
      }
      if (prepareOnly) { toast('Invoice ' + (j.invoiceNo || b.invoiceNo || '') + ' is made. Tap Send invoice to send it.'); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      if (b.phone) window.open(waLink(b.phone, text + (j.page ? '\n\n' + j.page : '')), '_blank');
      markSent(b, kind);
      toast('PDF downloaded. WhatsApp opened: attach the PDF from Downloads, or send the link in the message.');
    }).catch(function (e) { toast(e.message || String(e), true); }).then(done);
  }
  /* Wait for any sync already running (it may carry an older copy), then send this phone's latest copy and wait for it. */
  var quickNext = false, lastSyncBytes = 0;
  function waitSync() {
    return new Promise(function (res) {
      var n = 0;
      (function before() {
        if ((syncing || syncAgain) && n++ < 240) return setTimeout(before, 250);
        clearTimeout(syncTimer); quickNext = true; syncNow(false); n = 0; /* quick: the Sheet skips rebuilding its tabs */
        (function after() { if ((syncing || syncAgain) && n++ < 240) return setTimeout(after, 250); res(); })();
      })();
    });
  }
  /* Shrink an uploaded logo to a small square-ish image kept inside Settings. */
  function makeLogo(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 240, sc = Math.min(1, max / Math.max(img.width, img.height)), w = Math.round(img.width * sc), hh = Math.round(img.height * sc);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = hh; var cx = cv.getContext('2d');
        cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, w, hh); cx.drawImage(img, 0, 0, w, hh); URL.revokeObjectURL(url);
        var png = cv.toDataURL('image/png'), jpg = cv.toDataURL('image/jpeg', 0.85);
        res(png.length < 90000 ? png : jpg);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('not an image')); };
      img.src = url;
    });
  }
  /* Send ID photos and documents to the booking's Drive folder, one at a time, then tidy old copies on the phone. */
  function toB64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(blob); }); }
  function pendingDocs() {
    var out = [];
    data.bookings.forEach(function (b) {
      A.guestsOf(b).forEach(function (g) { (g.docs || []).forEach(function (d) { if (!d.deleted && !d.driveId && d.local !== false) out.push({ b: b, g: g, d: d }); }); });
      (b.billDocs || []).forEach(function (d) { if (!d.deleted && !d.driveId && d.local !== false) out.push({ b: b, g: { id: 'bill' }, d: d }); });
    });
    return out;
  }
  function uploadDocs(manual) {
    var s = data.settings, list = pendingDocs(), ok = 0, fail = 0;
    if (!list.length || s.uploadDocs === false) return cleanupLocalDocs();
    if (manual) toast('Uploading ' + list.length + ' document' + (list.length > 1 ? 's' : '') + ' to Drive…');
    return list.reduce(function (p, x) {
      return p.then(function () {
        return fileGet(x.d.id).then(function (bl) {
          if (!bl) { x.d.local = false; return; }
          return toB64(bl).then(function (b64) {
            return fetch(s.syncUrl, { method: 'POST', redirect: 'follow', body: JSON.stringify(authOf({ action: 'upload', bookingId: x.b.id, guestId: x.g.id, docId: x.d.id, name: x.d.name, mime: x.d.mime, data: b64 })) })
              .then(function (r) { return r.text(); }).then(function (t) {
                var j = JSON.parse(t);
                if (!j.ok) throw new Error(j.error || 'Upload refused');
                x.d.driveId = j.fileId; x.d.driveUrl = j.url; x.d.uploadedAt = nowISO(); ok++;
                if (j.folderUrl) x.b.driveUrl = j.folderUrl;
              });
          });
        }).catch(function (e) { fail++; data.meta.lastUploadError = e.message || String(e); });
      });
    }, Promise.resolve()).then(function () {
      if (manual || fail) toast(ok + ' document' + (ok === 1 ? '' : 's') + ' uploaded to Drive' + (fail ? ', ' + fail + ' failed (will retry next sync)' : ''), !!fail);
      return save(true);
    }).then(cleanupLocalDocs);
  }
  /* Phone copies of uploaded documents are removed N days after check-out (Drive keeps them). */
  function cleanupLocalDocs() {
    var days = num(data.settings.keepPhotosDays || 30), cut = A.addDays(today(), -days), n = 0;
    data.bookings.forEach(function (b) {
      if (!(b.checkOut < cut)) return;
      A.guestsOf(b).concat([{ docs: b.billDocs || [] }]).forEach(function (g) { (g.docs || []).forEach(function (d) { if (d.driveId && d.local !== false) { fileDel(d.id).catch(function () {}); d.local = false; n++; } }); });
    });
    return n ? save(true) : Promise.resolve();
  }
  /* Version 1.7: no timed syncing. The app syncs after every change you save (when online), retries when the
     connection comes back if a change is waiting, and whenever you tap Sync now. */
  window.addEventListener('online', function () { if (data && data.meta.lastSyncError) scheduleSync(); });

  /* ---------- offline indicator + service worker ---------- */
  function netBadge() { $('#net').hidden = navigator.onLine; syncDot(); }
  window.addEventListener('online', netBadge); window.addEventListener('offline', netBadge);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    /* 2.2.0: the app runs from the saved copy; a new version installs in the background, then this banner offers the switch */
    var hadCtl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(function (r) { try { r.update(); } catch (e) { /* offline */ } }).catch(function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtl) { hadCtl = true; return; } /* first install: nothing to switch */
      if (document.getElementById('updbar')) return;
      var bar = document.createElement('div'); bar.id = 'updbar'; bar.className = 'updbar noprint';
      bar.innerHTML = 'New version ready <button class="btn sm primary" type="button">Tap to update</button>';
      bar.querySelector('button').onclick = function () { location.reload(); };
      document.body.appendChild(bar);
    });
  }

  /* Version 2.0.1: if the phone still shows the page of an older version (cached), load the new page once.
     Without this, the new code met the old page and stopped right after the PIN. */
  if (!document.getElementById('logo')) {
    try {
      if (!sessionStorage.getItem('ahShellReload')) {
        sessionStorage.setItem('ahShellReload', '1');
        var reload = function () { location.reload(); };
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(function (r) { return r && r.update(); }).then(reload, reload);
        else reload();
      }
    } catch (e) { /* storage blocked: carry on with the old page (now safe) */ }
  }

  /* ---------- 2.5.0: STAFF & PARTNER SIGN-IN ----------
     The owner's phone syncs with the Sync key and sees everything. Staff and partners sign in with a 6-digit code sent
     to their email; the Google Sheet (Code.gs 2.5.0) then sends their phone only their share and refuses changes their
     role may not make. The screens below follow the role, but the Sheet is what enforces it. */
  var EXEC_RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  function me() { var s = data && data.settings; return s && s.session && s.me ? s.me : null; }
  function role() { var m = me(); return m ? m.role : 'owner'; }
  function isOwner() { return role() === 'owner'; }
  function authOf(o) { var s = S(); if (s.session) o.session = s.session; else o.token = s.syncToken; return o; }
  function cloudReady() { var s = S(); return !!(s.syncUrl && (s.syncToken || s.session)); }
  var STAFF_ROUTES = ['home', 'new', 'edit', 'guest', 'gx', 'formc', 'fs', 'pay', 'bill', 'bookings', 'today', 'future', 'calendar', 'pending', 'more', 'settings', 'login', 'about'];
  var PARTNER_DENY = /^(users?|backup|import|importbk|properties|property|staff|salary|laundry|pricing|pricequote|guestqr|reminders|otacal|otablock)$|^(staff|salary|laundry|pricing|guestqr)/;
  function canRoute(name, arg) {
    var r = role();
    if (name === 'login' || r === 'owner') return true;
    if (r === 'partner') return !PARTNER_DENY.test(name);
    if (name === 'pay' && /\/refund$/.test(arg || '')) return false;
    return STAFF_ROUTES.indexOf(name) >= 0;
  }
  function canHref(h) { var p = String(h || '').replace(/^#\//, '').split('/'); return canRoute(p[0] || 'home', p.slice(1).join('/')); }

  /* Everything off this phone (records, settings, ID photos waiting to upload). The Google Sheet keeps its copy. */
  function clearPhone(keep) {
    resetting = true;
    data.bookings = []; data.payments = []; data.expenses = []; data.queries = []; data.deleted = {}; delete data.ext;
    data.settings = Object.assign(defaultSettings(), { rooms: [], properties: [], staff: [], cashCloses: [] }, keep || {});
    ['srvGen', 'srvSince', 'syncCut', 'lastFullAt', 'dirtySettings', 'lastSync', 'lastSyncError', 'lastMergeStats'].forEach(function (k) { delete data.meta[k]; });
    data.meta.dirty = {};
    readyDocs = {};
    trackInit(); resetting = false;
    return fileOp('readwrite', function (st) { st.clear(); }).catch(function () { /* no files */ }).then(function () { return idbPut(JSON.parse(JSON.stringify(data))); });
  }
  function signOut(why) {
    var s = S(), ses = s.session, url = s.syncUrl;
    if (ses && navigator.onLine) fetch(url, { method: 'POST', redirect: 'follow', body: JSON.stringify({ session: ses, action: 'signout' }) }).catch(function () { /* offline */ });
    return clearPhone({ syncUrl: url, pinHash: s.pinHash, pinSalt: s.pinSalt, lockMinutes: s.lockMinutes }).then(function () {
      if (why) toast(why, true);
      go('#/login/' + encodeURIComponent(url || ''));
    });
  }
  routes.login = function (arg) {
    var s = S(), url = EXEC_RE.test(arg || '') ? arg : (EXEC_RE.test(s.syncUrl || '') ? s.syncUrl : '');
    if (me()) return accountView();
    var ownerHere = !!s.syncToken || data.bookings.length > 0;
    var html = '<form id="lgf" class="card" novalidate><h3>' + icon('lock') + 'Staff & partner sign-in</h3>' +
      '<p class="small">Use the email the owner added for you. A 6-digit code is emailed to you.</p>' +
      (url ? '' : field('Sign-in address (from the owner)', '<input name="url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec">', '', 'Easier: open the sign-in link the owner sent you — this is then filled in.')) +
      field('Your email', '<input name="email" type="email" inputmode="email" autocomplete="email">') +
      '<div id="lgcode" class="hide">' + field('Code from the email', '<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 digits">') + '</div>' +
      (ownerHere ? '<div class="warn">This phone has the owner’s set-up or data. Signing in here removes it from this phone (everything stays on your Google Sheet).</div>' : '') +
      '<div id="lgmsg"></div><button class="btn primary big" type="submit" id="lgbtn">Email me a code</button></form>' +
      '<p class="small center">Owner? Use More → Settings → Cloud sync with your Sync key.</p>';
    return { title: 'Sign in', back: '#/home', html: html, after: function () {
      var f = $('#lgf'), sent = false;
      function msg(t, bad) { $('#lgmsg').innerHTML = t ? '<div class="' + (bad ? 'warn' : 'ok') + '">' + esc(t) + '</div>' : ''; }
      function u() { return url || String((f.elements.url || {}).value || '').trim(); }
      function post(o) {
        return fetch(u(), { method: 'POST', redirect: 'follow', body: JSON.stringify(o) }).then(function (r) { return r.text(); })
          .then(function (t) { try { return JSON.parse(t); } catch (e) { throw new Error('Unexpected reply from Google. Check the sign-in address, or ask the owner to update Code.gs to 2.5.0.'); } });
      }
      f.onsubmit = function (ev) {
        ev.preventDefault();
        var email = String(f.elements.email.value).trim().toLowerCase(), b = $('#lgbtn');
        if (!EXEC_RE.test(u())) return msg('Open the sign-in link the owner sent you (or paste the sign-in address).', true);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return msg('Enter your email address.', true);
        if (!navigator.onLine) return msg('You are offline. Connect to the internet first.', true);
        if (!sent) {
          b.disabled = true; b.textContent = 'Sending…';
          post({ action: 'otp', email: email }).then(function (j) {
            if (!j.ok) throw new Error(j.error || 'Could not send the code.');
            sent = true; $('#lgcode').classList.remove('hide'); f.elements.email.readOnly = true; b.textContent = 'Sign in'; msg(j.msg); f.elements.code.focus();
          }).catch(function (e) { msg(e.message, true); b.textContent = 'Email me a code'; }).then(function () { b.disabled = false; });
          return;
        }
        var code = String(f.elements.code.value).replace(/\D/g, '');
        if (code.length !== 6) return msg('Enter the 6-digit code from the email.', true);
        if (ownerHere && !confirm('Remove the owner set-up and all data from this phone, and sign in as ' + email + '?')) return;
        b.disabled = true; b.textContent = 'Signing in…';
        post({ action: 'verify', email: email, code: code }).then(function (j) {
          if (!j.ok) throw new Error(j.error || 'Sign-in failed.');
          return clearPhone({ syncUrl: u(), session: j.session, me: j.me, autoSync: true, pinHash: s.pinHash, pinSalt: s.pinSalt, lockMinutes: s.lockMinutes }).then(function () {
            toast('Signed in as ' + (j.me.name || email)); go('#/home'); syncNow(true);
          });
        }).catch(function (e) { msg(e.message, true); b.textContent = 'Sign in'; b.disabled = false; });
      };
    } };
  };
  function accountView() {
    var m = me() || {}, s = S();
    var pl = (m.pids || []).map(function (id) { return (PR && PR.label(s, id)) || id; }).join(', ');
    var html = '<div class="card"><h3>' + icon('user') + esc(m.name || m.email || '') + '</h3>' + row('Email', esc(m.email || '')) + row('Access', m.role === 'partner' ? 'Partner' : 'Staff') + row('Property', esc(pl || '—')) +
      '<p class="small">' + (m.role === 'partner' ? 'You see and manage everything of your property: bookings, payments, expenses, queries, reports, cash close and housekeeping. Settings, staff, laundry and pricing stay with the owner.'
        : 'You see guests staying now and arriving in the next 7 days at your property. ID details show while the guest is staying. You can add bookings, food and services, and payments received.') + '</p></div>' +
      syncCard() +
      '<div class="card"><h3>' + icon('logout') + 'Sign out</h3><p class="small">Removes all data from this phone. Changes not yet synced are lost, so tap Sync now first.</p><button class="btn danger" type="button" id="sgout">Sign out of this phone</button></div>';
    return { title: 'My account', tab: 'more', back: '#/more', html: html, after: function () {
      bindSyncCard();
      $('#sgout').onclick = function () { if (confirm('Sign out and remove all data from this phone?')) signOut(); };
    } };
  }
  /* Staff Home: today's work only — no money totals, no reports. */
  function staffHome() {
    var dv = view(), t = today(), dr = A.dailyReport(dv, t), fut = A.futureBookings(dv, A.addDays(t, 1)).slice(0, 10);
    var html = '<div class="hello"><div><small>' + fmtDate(t) + '</small><h2 class="hello-h">' + greeting() + '</h2></div>' +
      '<div class="hello-act"><a class="btn primary" href="#/new">' + icon('plus') + 'Booking</a></div></div>' +
      '<div class="todaygrid">' +
      '<div class="tcard"><div class="tc-h">' + icon('login') + 'Arrivals<b>' + dr.checkIns.length + '</b></div>' + miniList(dr.checkIns, 'No arrivals today') + '</div>' +
      '<div class="tcard"><div class="tc-h">' + icon('logout') + 'Departures<b>' + dr.checkOuts.length + '</b></div>' + miniList(dr.checkOuts, 'No departures today') + '</div>' +
      '<div class="tcard"><div class="tc-h">' + icon('bed') + 'In-house<b>' + dr.inHouse.length + '</b></div>' + miniList(dr.inHouse, 'No guests in-house') + '</div></div>' +
      (dr.checkIns.length ? '<h2>Today’s check-ins</h2>' + dr.checkIns.map(function (b) { return bookingCard(b, { phone: true }); }).join('') : '') +
      (dr.inHouse.length ? '<h2>Staying now</h2>' + dr.inHouse.map(function (b) { return bookingCard(b, { phone: true }); }).join('') : '') +
      '<h2>Next 7 days <a class="more" href="#/future">All ›</a></h2>' + (fut.length ? fut.map(function (b) { return bookingCard(b); }).join('') : empty('No arrivals in the next 7 days.')) +
      syncCard();
    return { title: S().businessName, html: html, tab: 'home', after: bindSyncCard };
  }
  /* Owner: who may sign in, with what access. Kept in Settings (synced), so the Google Sheet knows the list. */
  function users() { var s = S(); if (!Array.isArray(s.users)) s.users = []; return s.users; }
  function signInLink() { var u = String(S().syncUrl || '').trim(); return EXEC_RE.test(u) ? location.href.split('#')[0] + '#/login/' + encodeURIComponent(u) : ''; }
  routes.users = function () {
    var s = S(), link = signInLink(), list = users();
    var lbl = function (u) { return (u.pids || []).map(function (id) { return PR && PR.label(s, id); }).filter(Boolean).join(', ') || 'no property'; };
    var html = '<div class="actions"><a class="btn primary" href="#/user/new">' + icon('plus') + 'Add person</a></div>' +
      (list.length ? '<div class="card list">' + list.map(function (u) {
        return '<a class="li two-line" href="#/user/' + esc(u.id) + '">' + icon(u.role === 'partner' ? 'star' : 'user') + '<span><b>' + esc(u.name || u.email) + (u.active === false ? ' <span class="pill">Off</span>' : '') + '</b><small>' +
          (u.role === 'partner' ? 'Partner' : 'Staff') + ' · ' + esc(lbl(u)) + ' · ' + esc(u.email) + '</small></span>' + icon('chev-right', 'end') + '</a>';
      }).join('') + '</div>' : empty('Nobody added yet.')) +
      '<div class="card"><h3>' + icon('link') + 'Sign-in link</h3>' + (link ? '<p class="small">Send this to the people above. They open it on their phone, type their email, then the code they receive.</p><p class="small" style="word-break:break-all">' + esc(link) + '</p>' +
        '<div class="actions"><a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent('Sign in to the ' + (s.businessName || 'Athulyam Homes') + ' Guest Manager: ' + link + '\nType your email; you will get a 6-digit code.') + '">WhatsApp the link</a><button class="btn" type="button" id="cplink">Copy link</button></div>'
        : '<p class="small">Set up Cloud sync first (More → Settings).</p>') + '</div>' +
      '<div class="card"><h3>' + icon('shield') + 'Who sees what</h3>' +
      '<p class="small"><b>Staff</b>: their property only — guests staying now and arriving in the next 7 days; ID details only while the guest is staying. They add bookings, food and services, and payments received. No revenue, expenses, reports, queries, settings or older guests; they cannot cancel a booking or a payment.</p>' +
      '<p class="small"><b>Partner</b>: everything of their property — bookings incl. past guests, payments, expenses, queries, reports, cash close, housekeeping. Settings, staff, laundry and pricing stay with you.</p>' +
      '<p class="small">Your Google Sheet checks every change, so even a tampered phone gets only its share. Sign-ins and refused changes are listed on the Sheet’s “Access log” tab. Needs Code.gs 2.5.0. Changes here reach the Sheet with the next sync — tap Sync now before the person signs in.</p></div>';
    return { title: 'Staff & partner logins', tab: 'more', back: '#/more', html: html, after: function () {
      var c = $('#cplink'); if (c) c.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { toast('Link copied'); }, function () { toast('Copy the link above by hand', true); }); };
    } };
  };
  routes.user = function (id) {
    var s = S(), isNew = !id || id === 'new', u = isNew ? { role: 'staff', pids: props().length === 1 ? [props()[0].id] : [], active: true } : users().filter(function (x) { return x.id === id; })[0];
    if (!u) return { title: 'Not found', back: '#/users', html: empty('Person not found.') };
    var html = '<form id="uf" class="card" novalidate><h3>' + (isNew ? 'Add person' : 'Edit ' + esc(u.name || u.email)) + '</h3>' +
      field('Name', '<input name="name" value="' + esc(u.name || '') + '">') +
      field('Email (the sign-in code goes here)', '<input name="email" type="email" inputmode="email" value="' + esc(u.email || '') + '">') +
      field('Access', '<select name="role">' + options([{ id: 'staff', name: 'Staff' }, { id: 'partner', name: 'Partner' }], u.role) + '</select>', '', 'Staff: guest entry, arrivals, food, payments. Partner: everything of their property.') +
      '<div class="fld"><span>Property</span>' + props().map(function (p) { return '<label class="chk"><input type="checkbox" name="pid" value="' + esc(p.id) + '"' + ((u.pids || []).indexOf(p.id) >= 0 ? ' checked' : '') + '> ' + esc(p.short || p.name) + '</label>'; }).join('') + '</div>' +
      (isNew ? '' : '<label class="chk"><input type="checkbox" name="active"' + (u.active !== false ? ' checked' : '') + '> Can sign in</label>') +
      '<div id="uerr"></div><button class="btn primary big" type="submit">Save</button></form>' +
      (isNew ? '' : '<div class="card"><h3>' + icon('logout') + 'Sign out their phones</h3><p class="small">Signs this person out on every phone at its next sync (e.g. a lost phone). They can sign in again with a new code.</p><button class="btn danger" type="button" id="usv">Sign out all their phones</button></div>');
    return { title: isNew ? 'Add person' : 'Edit person', tab: 'more', back: '#/users', html: html, after: function () {
      $('#uf').onsubmit = function (ev) {
        ev.preventDefault();
        var f = this.elements, e = [], email = String(f.email.value).trim().toLowerCase(), rl = f.role.value === 'partner' ? 'partner' : 'staff';
        var pids = $$('#uf [name=pid]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
        if (!String(f.name.value).trim()) e.push('Enter the name.');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.push('Enter a valid email.');
        if (users().some(function (x) { return x !== u && String(x.email || '').toLowerCase() === email; })) e.push('Another person already uses this email.');
        if (!pids.length) e.push('Tick the property.');
        if (rl === 'staff' && pids.length > 1) e.push('Staff work at one property. Tick only one.');
        if (e.length) { $('#uerr').innerHTML = '<div class="warn">' + e.map(esc).join('<br>') + '</div>'; return; }
        /* a new email, role or property ends this person's old sign-ins (their phone then starts clean) */
        var reset = !isNew && (String(u.email || '').toLowerCase() !== email || u.role !== rl || (u.pids || []).slice().sort().join() !== pids.slice().sort().join());
        if (isNew) { u.id = 'u-' + uid(); u.createdAt = nowISO(); users().push(u); }
        u.name = String(f.name.value).trim(); u.email = email; u.role = rl; u.pids = pids; u.active = isNew ? true : f.active.checked; u.updatedAt = nowISO();
        if (reset) u.sv = (Number(u.sv) || 0) + 1;
        save(); toast(isNew ? 'Added. Tap Sync now, then send the sign-in link.' : reset ? 'Saved. Their phones will need to sign in again.' : 'Saved'); go('#/users');
      };
      var b = $('#usv'); if (b) b.onclick = function () {
        if (!confirm('Sign ' + (u.name || u.email) + ' out on every phone?')) return;
        u.sv = (Number(u.sv) || 0) + 1; u.updatedAt = nowISO(); save(); toast('Signed out at their next sync'); go('#/users');
      };
    } };
  };

  /* ---------- start ---------- */
  load().then(function () { netBadge(); render(); }).catch(function (e) {
    $('#main').innerHTML = '<div class="warn">This browser blocked local storage (' + esc(e.message) + '). On iPhone, open the app from the Home Screen icon, and make sure Private Browsing is off.</div>';
  });
  window.AHApp = { _data: function () { return data; }, _save: function () { return save(true); }, _sync: function () { return waitSync(); }, go: go,
    /* Version 2.0.8: used by staff-leave.js */
    ext: { routes: routes, S: S, save: save, render: render, go: go, esc: esc, field: field, options: options, tile: tile, empty: empty, inr: inr, expenses: function () { return data.expenses; }, curProp: curProp, setProp: setProp, setSettingsPid: setSettingsPid, props: props, view: view, monthly: function (d, ym) { return A.monthlyReport(d, ym); }, physicalRooms: physicalRooms, fmtDate: fmtDate, fmtShort: fmtShort, fmtMonth: fmtMonth, today: today, uid: uid, nowISO: nowISO, toast: toast,
      /* 2.3.1: used by laundry.js for the laundry slip photo (kept on this phone) */
      filePut: filePut, fileGet: fileGet, compressImage: compressImage, haptic: haptic } };
})();
