/**
 * Athulyam Homes — Google Sheet companion (free). Script version 2.5.0.
 * 2.5.0: staff and partner sign-in with a code sent to their email. Each sign-in gets only its own property's data
 *        (staff: guests staying now or arriving within 7 days, ID details only while staying) and may change only
 *        what its role allows. The owner's phone keeps the Sync key. Sign-ins are listed on the "Access log" tab.
 * 2.3.0: public price feed for the website (?page=rates): tonight's price per unit (the price you approved in
 *        Dynamic pricing, else your normal rate), the highest (website) rate and nightly prices for the next 120 nights
 *        (website calendar). Room names and prices only, no guest data.
 * 2.2.1: the app sends only what changed and gets back only what other devices changed (much faster);
 *        a sync made just before sending a PDF skips rebuilding the report tabs (done at the next sync or hourly).
 * Receives a copy of the phone app's records, builds report tabs, keeps dated
 * backups in your Google Drive and emails your reminders on schedule (IST).
 *
 * You do not need to edit anything in this file.
 * 1. Run  setup   once (Run ▸ setup), allow permissions.
 * 2. Deploy ▸ New deployment ▸ Web app ▸ Execute as: Me ▸ Who has access: Anyone ▸ Deploy.
 * 3. Copy the web app URL and the Sync key (Setup tab) into the app: More ▸ Settings ▸ Cloud sync.
 */

var TZ = 'Asia/Kolkata';
var TAB = { setup: 'Setup', dashboard: 'Dashboard', queries: 'Queries', conversion: 'Query conversion', bookings: 'Bookings', guests: 'Guests', payments: 'Payments', expenses: 'Expenses', daily: 'Daily', monthly: 'Monthly', platforms: 'Platforms', gst: 'GST', payouts: 'OTA payouts', feedback: 'Feedback', consent: 'Review consent' };
var FEEDBACK_HEAD = ['Submitted (IST)', 'Booking ID', 'Guest', 'Channel', 'Check-out', 'Rating (1-5)', 'What they liked', 'What could be better', 'May we share their review?', 'Name to show'];
var MONEY = '[$₹]#,##0.00;-[$₹]#,##0.00';
var KEEP_BACKUPS = 45;

function props_() { return PropertiesService.getScriptProperties(); }
function todayIST_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function hourIST_() { return Number(Utilities.formatDate(new Date(), TZ, 'H')); }
/* Sheet reports show only the last 4 characters of ID, passport and visa numbers. The full numbers stay in the phone app and the booking's Drive folder. */
function mask_(v) { var s = String(v || '').replace(/\s+/g, ''); return s.length > 4 ? '•••• ' + s.slice(-4) : (s ? '••••' : ''); }
/* Other client details on the Sheet: initials, last 4 digits, masked email. Reminders and PDFs read the full copy, not these tabs. */
function initials_(n) { return String(n || '').trim().split(/\s+/).filter(Boolean).map(function (w) { return w.charAt(0).toUpperCase() + '.'; }).join(' '); }
function maskPhone_(p) { var s = String(p || '').replace(/\D/g, ''); return s.length > 4 ? '•••• ' + s.slice(-4) : (s ? '••••' : ''); }
function maskEmail_(e) { var s = String(e || ''), i = s.indexOf('@'); return i > 0 ? '•••' + s.slice(i) : (s ? '•••' : ''); }
/* Hide the Setup tab (it shows the sync key). The script still reads it. To see the key: View ▸ Hidden sheets, or copy it once from the Apps Script log. */
function hideSetup_(ss) {
  try {
    var sh = ss.getSheetByName(TAB.setup);
    if (sh && !sh.isSheetHidden() && ss.getActiveSheet().getName() !== TAB.setup) sh.hideSheet();
  } catch (e) { Logger.log('Hide Setup tab: ' + e); }
}

/* ---------------- one-time setup ---------------- */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  var p = props_();
  if (!p.getProperty('SYNC_KEY')) p.setProperty('SYNC_KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  var folder = backupFolder_();
  var sh = ss.getSheetByName(TAB.setup) || ss.insertSheet(TAB.setup, 0);
  var keep = function (cell, fallback) { var v = String(sh.getRange(cell).getValue() || '').trim(); return v || fallback; };
  var email = keep('B4', Session.getEffectiveUser().getEmail());
  var waNum = keep('B10', ''), waKey = keep('B11', '');
  sh.clear();
  sh.getRange('A1:B1').setValues([['Athulyam Homes — Guest Manager sync', '']]).setFontWeight('bold').setFontSize(14);
  sh.getRange('A3:B13').setValues([
    ['Sync key (paste into the app)', p.getProperty('SYNC_KEY')],
    ['Reminder emails go to', email],
    ['Backups folder (app data, do not delete)', folder.getUrl()],
    ['Last sync received', p.getProperty('LAST_SYNC') || 'Not yet'],
    ['Records in last sync', p.getProperty('LAST_COUNTS') || '—'],
    ['Web app URL', 'After Deploy ▸ New deployment, copy the URL ending in /exec into the app'],
    ['Do not type in the other tabs', 'They are rebuilt on every sync. Enter data in the phone app only. Feedback is the exception: it is filled by guests.'],
    ['Your WhatsApp number for alerts (optional)', waNum || 'FILL IN: e.g. 919876543210 (country code, no +)'],
    ['CallMeBot API key (optional)', waKey || 'FILL IN only if you activate CallMeBot'],
    ['Feedback form preview (nothing is saved)', feedbackPreview_()],
    ['Booking folders in Drive', bookingsRoot_().getUrl()]
  ]);
  sh.getRange('A3:A13').setFontWeight('bold');
  sh.getRange('B10').setNote('Used only to WhatsApp you when a guest submits feedback. Needs the free CallMeBot activation (see guide). Email alerts work without it.');
  sh.getRange('B5').setNote('Holds athulyam-latest.json (the combined copy from all your devices, used by reminders, the feedback form and uploads), one dated backup per sync day (last 45 kept, restore in the app: More > Backup & restore) and athulyam-drive-index.json (which Drive folder belongs to which booking). Do not delete, move or rename these files.');
  sh.getRange('B12').setNote('Preview only, to see what guests see. Each guest gets their own personal link (with booking ID and secret code) in the thank-you email, or from the booking page in the app. A link without those codes shows an "expired" message on purpose.');
  sh.getRange('B4').setNote('You can change this to another email address. Reminders go here.');
  sh.setColumnWidth(1, 260); sh.setColumnWidth(2, 520);
  sh.getRange('B3').setBackground('#efe4cf').setFontFamily('Roboto Mono');

  [TAB.dashboard, TAB.queries, TAB.conversion, TAB.bookings, TAB.guests, TAB.payments, TAB.expenses, TAB.daily, TAB.monthly, TAB.platforms, TAB.gst, TAB.payouts, TAB.consent].forEach(function (n) { if (!ss.getSheetByName(n)) ss.insertSheet(n); });
  feedbackSheet_();
  var s1 = ss.getSheetByName('Sheet1'); if (s1 && ss.getSheets().length > 1 && s1.getLastRow() === 0) ss.deleteSheet(s1);

  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'hourlyCheck') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();

  ss.setActiveSheet(ss.getSheetByName(TAB.dashboard));
  hideSetup_(ss);
  Logger.log('Setup complete. Sync key: ' + p.getProperty('SYNC_KEY'));
  try { SpreadsheetApp.getUi().alert('Setup complete.\n\nNext: Deploy ▸ New deployment ▸ Web app (Execute as: Me, Who has access: Anyone).\nThen copy the web app URL and the Sync key from the Setup tab into the app.'); } catch (e) { /* run from editor without UI */ }
}

function backupFolder_() {
  var p = props_(), id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recreate */ } }
  var f = DriveApp.createFolder('Athulyam Homes Backups');
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}

/* ---------------- web endpoint ---------------- */
function doGet(e) {
  var prm = (e && e.parameter) || {};
  if (prm.page === 'feedback') return feedbackPage_(prm);
  if (prm.page === 'doc') return docPage_(prm);
  if (prm.page === 'ical') return icalFeed_(prm);
  if (prm.page === 'guest') return json_(guestFeed_(prm.c, prm.t));
  if (prm.page === 'rates') return json_(ratesFeed_());
  return ContentService.createTextOutput('Athulyam sync endpoint is running. Data is only accepted from the app with the sync key.');
}
/* The public /exec address. The /dev address only works for you while signed in, so guests must never get it. */
function execUrl_() {
  var saved = props_().getProperty('EXEC_URL');
  if (saved) return saved;
  var u = webAppUrl_();
  return /\/exec$/.test(u) ? u : '';
}
function feedbackPreview_() {
  var u = execUrl_();
  return u ? u + '?page=feedback&preview=1' : 'Appears after your next sync from the phone';
}
function webAppUrl_() { try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; } }

function doPost(e) {
  /* 2.0.6: the guest QR page asks for its card here. Guest-facing fields only; no sync key needed, no lock. */
  try {
    var gb = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (gb && gb.action === 'guest') return json_(guestFeed_(gb.c, gb.t));
    /* 2.5.0: staff / partner sign-in. No sync key: anyone may ask, only people listed by the owner get a code. */
    if (gb && (gb.action === 'otp' || gb.action === 'verify')) {
      var al = LockService.getScriptLock(); al.waitLock(20000);
      try { return json_(gb.action === 'otp' ? otpRequest_(gb) : otpVerify_(gb)); }
      catch (oe) { return json_({ ok: false, error: String(oe && oe.message || oe) }); }
      finally { try { al.releaseLock(); } catch (e3) { /* ignore */ } }
    }
  } catch (ge) { /* not JSON: fall through to the normal sync answer */ }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var key = props_().getProperty('SYNC_KEY'), who = null;
    if (body.session) {
      if (body.action === 'signout') { endSession_(body.session); return json_({ ok: true }); }
      who = sessionUser_(body.session);
      if (!who) return json_({ ok: false, signedOut: true, error: 'You are signed out. Sign in again with your email.' });
    } else if (!key || body.token !== key) return json_({ ok: false, error: 'Wrong sync key. Copy it again from the Setup tab.' });
    if (body.action === 'upload') return json_((who && guardBooking_(who, body.bookingId)) || uploadDoc_(body));
    if (body.action === 'doc') return json_((who && guardBooking_(who, body.bookingId)) || docForApp_(body));
    if (body.action === 'ocr') return json_(ocrBill_(body));
    var started = Date.now();
    var d = body.data || {};
    if (!Array.isArray(d.bookings) || !Array.isArray(d.payments)) return json_({ ok: false, error: 'No records received.' });
    d.expenses = d.expenses || []; d.queries = d.queries || [];
    /* 2.2.1: delta = the phone sent only records changed since its last sync; quick = a PDF is waiting, skip the slow work */
    var delta = body.delta === true, quick = body.quick === true, since = String(body.since || '');
    var stored = who ? who.d : loadLatest_(), gen = props_().getProperty('SYNC_GEN');
    if (!stored || !gen) { gen = Utilities.getUuid(); props_().setProperty('SYNC_GEN', gen); }
    if (delta && (!stored || body.gen !== gen)) return json_({ ok: false, needFull: true, gen: gen, error: 'The Sheet needs a full copy once. Syncing again…' });
    var srvNow = new Date().toISOString(), refused = [];
    /* 2.5.0: a staff / partner phone may change only what its role allows; the rest is refused (logged) */
    if (who) { var gi = guardIncoming_(who.c, d, stored || {}, srvNow); d = gi.d; refused = gi.refused; }
    AH.migrateEnquiries(d);
    var su = who ? '' : String((d.settings || {}).syncUrl || '').trim();
    if (/^https:\/\/script\.google\.com\/.+\/exec$/.test(su)) props_().setProperty('EXEC_URL', su);
    /* Two-way sync: combine with what other devices sent before, newest change of each record wins. */
    d = mergeWithStored_(d, stored, srvNow);
    saveLatest_(d, quick);
    var folders = {}, sent = 0;
    if (quick) {
      props_().setProperties({ TABS_PENDING: '1', DRIVE_PENDING: '1' });
    } else {
      try { folders = processDrive_(d, started + 200000); } catch (de) { Logger.log('Drive folders: ' + de); }
      try { refreshCalendars_(d, false); } catch (ce) { Logger.log('Platform calendars: ' + ce); }
      buildTabs_(d); props_().deleteProperty('TABS_PENDING');
      try { sent = sendReviewRequests_(d); } catch (re) { Logger.log('Review emails: ' + re); }
    }
    var counts = d.bookings.length + ' bookings, ' + d.queries.length + ' queries, ' + d.payments.length + ' payments, ' + d.expenses.length + ' expenses' + (sent ? ', ' + sent + ' review email(s) sent' : '');
    var stamp = Utilities.formatDate(new Date(), TZ, 'dd MMM yyyy HH:mm') + ' IST';
    props_().setProperties({ LAST_SYNC: stamp, LAST_SYNC_ISO: new Date().toISOString(), LAST_COUNTS: counts });
    var sh = SpreadsheetApp.getActive().getSheetByName(TAB.setup);
    if (sh) { sh.getRange('B6:B7').setValues([[stamp], [counts]]); sh.getRange('A12:B12').setValues([['Feedback form preview (nothing is saved)', feedbackPreview_()]]); showRecipient_(sh, d); }
    /* 2.2.1: a delta phone gets back only records the Sheet stored after its last sync (other devices, numbers given here) */
    if (who) {   /* 2.5.0: only this person's share; staff always get their whole (small) share, so finished stays drop off */
      var outDelta = delta && who.c.role === 'partner', so = scopeOut_(who.c, d, outDelta, since, folders);
      return json_({ ok: true, received: counts, at: stamp, folders: so.folders, ext: extScoped_(who.c), gen: gen, since: srvNow, delta: outDelta, quick: quick,
        scoped: true, full: !outDelta, me: meOf_(d.settings || {}, who.u), refused: refused,
        data: { settings: so.settings, bookings: so.bookings, payments: so.payments, expenses: so.expenses, queries: so.queries, deleted: so.deleted } });
    }
    var newer = function (arr) { return delta ? (arr || []).filter(function (r) { return String(r._srv || '') > since; }) : (arr || []); };
    var setOut = !delta || String(props_().getProperty('SETTINGS_SRV') || '') > since ? d.settings : {};
    var bOut = newer(d.bookings), fOut = folders;
    if (delta) { var want = {}; (body.data.bookings || []).concat(bOut).forEach(function (b) { if (b && b.id) want[b.id] = 1; }); fOut = {}; Object.keys(folders).forEach(function (id) { if (want[id]) fOut[id] = folders[id]; }); } /* the phone keeps links it already has */
    return json_({ ok: true, received: counts, at: stamp, folders: fOut, ext: extForApp_(), gen: gen, since: srvNow, delta: delta, quick: quick,
      data: { settings: setOut, bookings: bOut, payments: newer(d.payments), expenses: newer(d.expenses), queries: newer(d.queries), deleted: d.deleted || {} } });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}
/* Merge the device's copy into the stored copy, then settle booking and invoice numbers (the Sheet is the referee). */
function mergeWithStored_(d, stored, now) {
  stored = stored || loadLatest_() || {}; now = now || new Date().toISOString();
  var p = props_();
  /* 2.2.1: remember each record as stored, to mark what this sync changed (_srv = when the Sheet stored it) */
  var noSrv = function (r) { return JSON.stringify(r, function (k, v) { return k === '_srv' ? undefined : v; }); }, before = {};
  ['bookings', 'payments', 'expenses', 'queries'].forEach(function (k) { (stored[k] || []).forEach(function (r) { if (r && r.id) before[k + ':' + r.id] = noSrv(r); }); });
  var settingsBefore = JSON.stringify(stored.settings || {});
  /* 1.9.1: an invoice number, once given, stays with its booking. A phone that had not yet heard about the invoice
     used to win the merge with a copy without it, and the stay was then given a second number. */
  var issued = {};
  (stored.bookings || []).forEach(function (b) { if (/-\d{6}$/.test(String(b.invoiceNo || ''))) issued[b.id] = { no: b.invoiceNo, date: b.invoiceDate }; });
  var m = AH.syncMerge(stored, d);
  delete m.stats;
  (m.bookings || []).forEach(function (b) { var k = issued[b.id]; if (k && b.invoiceNo !== k.no) { b.invoiceNo = k.no; b.invoiceDate = k.date; b.updatedAt = now; } });
  m.settings = m.settings || {};
  var noC = JSON.parse(p.getProperty('NO_COUNTERS') || '{}'), invC = JSON.parse(p.getProperty('INV_COUNTERS') || '{}');
  var changed = AH.numberBookings(m, m.settings.bookingPrefix, noC);
  var invs = AH.assignInvoices(m, invC, m.settings.invoiceStart, m.settings.invoicePrefix);
  var touched = {}; changed.forEach(function (x) { touched[x.id] = 1; }); invs.forEach(function (id) { touched[id] = 1; });
  m.bookings.forEach(function (b) { if (touched[b.id]) b.updatedAt = now; });
  p.setProperties({ NO_COUNTERS: JSON.stringify(noC), INV_COUNTERS: JSON.stringify(invC) });
  ['bookings', 'payments', 'expenses', 'queries'].forEach(function (k) { (m[k] || []).forEach(function (r) { if (r && r.id && before[k + ':' + r.id] !== noSrv(r)) r._srv = now; }); });
  if (JSON.stringify(m.settings || {}) !== settingsBefore) p.setProperty('SETTINGS_SRV', now);
  return m;
}
/* 2.3.0: website price feed. Public: only unit names and prices. Cached 10 minutes (one Drive read per 10 min at most). */
function ratesFeed_() {
  try {
    var cache = CacheService.getScriptCache(), hit = cache.get('rates230');
    if (hit) return JSON.parse(hit);
    var d = loadLatest_() || {}, s = d.settings || {};
    var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
    var rackMap = s.dynRack || {}, dec = s.dynPrices || {};
    var list = (s.rooms || []).filter(function (r) { return r && r.active !== false; }).map(function (r) {
      var rack = Number(rackMap[r.id]) || 0;
      /* price for one night: the price you approved in Dynamic pricing, else season rate / tariff; never above the rack rate */
      var nightP = function (ds) {
        var bs = Number(r.tariff) || 0;
        (s.seasons || []).forEach(function (se) { if (se && se.from && se.to && ds >= se.from && ds <= se.to && se.rates && Number(se.rates[r.id]) > 0) bs = Number(se.rates[r.id]); });
        var a = (dec[r.id] || {})[ds], q = a && (a.t === 'ok' || a.t === 'own') && Number(a.p) > 0 ? Number(a.p) : bs;
        if (rack && q > rack) q = rack;
        return Math.round(q);
      };
      /* d = nightly prices for 120 nights from today (for the website calendar) */
      var dArr = [], t0 = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
      for (var i = 0; i < 120; i++) dArr.push(nightP(new Date(t0 + i * 864e5).toISOString().slice(0, 10)));
      return { n: String(r.name || ''), p: dArr[0], rack: Math.round(rack), d: dArr };
    }).filter(function (x) { return x.n && x.p > 0; });
    var out = { ok: true, d: { day: day, gst: 'before GST', r: list } };
    cache.put('rates230', JSON.stringify(out), 600);
    return out;
  } catch (err) { return { ok: false, error: 'Prices not available' }; }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* Latest copy + one dated backup file per day, oldest pruned. */
function saveLatest_(d, quick) {
  var folder = backupFolder_(), p = props_();
  var text = JSON.stringify({ app: 'athulyam-guest-manager', version: 'sheet-sync', exportedAt: new Date().toISOString(), settings: d.settings || {}, bookings: d.bookings, payments: d.payments, expenses: d.expenses, queries: d.queries || [], deleted: d.deleted || {} });
  var latestId = p.getProperty('LATEST_ID'), latest = null;
  if (latestId) { try { latest = DriveApp.getFileById(latestId); latest.setContent(text); } catch (e) { latest = null; } }
  if (!latest) { latest = folder.createFile('athulyam-latest.json', text, MimeType.PLAIN_TEXT); p.setProperty('LATEST_ID', latest.getId()); }
  if (quick) return; /* 2.2.1: the dated backup is written at the next normal sync */
  var name = 'athulyam-backup-' + todayIST_() + '.json';
  var it = folder.getFilesByName(name);
  if (it.hasNext()) it.next().setContent(text); else folder.createFile(name, text, MimeType.PLAIN_TEXT);
  var files = [], all = folder.getFiles();
  while (all.hasNext()) { var f = all.next(); if (/^athulyam-backup-\d{4}-\d{2}-\d{2}\.json$/.test(f.getName())) files.push(f); }
  files.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  files.slice(KEEP_BACKUPS).forEach(function (f) { f.setTrashed(true); });
}
function loadLatest_() {
  var id = props_().getProperty('LATEST_ID');
  if (!id) return null;
  try { return JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()); } catch (e) { return null; }
}


/* ---------------- Google Drive: one folder per booking ---------------- */
/* Athulyam Homes Bookings / FY 2026-27 / 2026-10 October / 2026-10-25 / ATH-0001 Guest Name */
function bookingsRoot_() {
  var p = props_(), id = p.getProperty('BOOKINGS_ROOT');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* recreate */ } }
  var it = DriveApp.getRootFolder().getFoldersByName('Athulyam Homes Bookings');
  var root = it.hasNext() ? it.next() : DriveApp.createFolder('Athulyam Homes Bookings');
  p.setProperty('BOOKINGS_ROOT', root.getId());
  return root;
}
function childFolder_(parent, name, cache) {
  var key = parent.getId() + '/' + name;
  if (cache[key]) return cache[key];
  var it = parent.getFoldersByName(name);
  return (cache[key] = it.hasNext() ? it.next() : parent.createFolder(name));
}
/* Index of booking folders, detail stamps and uploaded documents, kept as a small JSON file in Drive
   (Script Properties have a 500 KB limit that years of bookings would outgrow). */
var IDX_ = null;
function idx_() {
  if (IDX_) return IDX_;
  var id = props_().getProperty('INDEX_ID');
  if (id) { try { IDX_ = JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()); } catch (e) { IDX_ = null; } }
  IDX_ = IDX_ || {};
  ['folders', 'det', 'docs', 'trashed'].forEach(function (k) { IDX_[k] = IDX_[k] || {}; });
  return IDX_;
}
function idxSave_() {
  if (!IDX_) return;
  var p = props_(), id = p.getProperty('INDEX_ID'), text = JSON.stringify(IDX_), f = null;
  if (id) { try { f = DriveApp.getFileById(id); f.setContent(text); return; } catch (e) { f = null; } }
  f = backupFolder_().createFile('athulyam-drive-index.json', text, MimeType.PLAIN_TEXT);
  p.setProperty('INDEX_ID', f.getId());
}
function folderUrlFor_(bookingId) {
  var id = idx_().folders[bookingId];
  return id ? 'https://drive.google.com/drive/folders/' + id : '';
}
/* Make sure the booking's folder exists at the right place with the right name; returns the folder. */
function bookingFolder_(b, cache) {
  var X = idx_(), path = AH.driveFolderPath(b), parent = bookingsRoot_();
  for (var i = 0; i < path.length - 1; i++) parent = childFolder_(parent, path[i], cache);
  var name = path[path.length - 1], id = X.folders[b.id], f = null;
  if (id) { try { f = DriveApp.getFolderById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
  if (!f) { f = parent.createFolder(name); X.folders[b.id] = f.getId(); return f; }
  if (f.getName() !== name) f.setName(name);
  var parents = f.getParents(), inPlace = false;
  while (parents.hasNext()) if (parents.next().getId() === parent.getId()) inPlace = true;
  if (!inPlace) f.moveTo(parent);
  return f;
}
/* Create/move folders, refresh the details PDF when a booking changed, remove deleted documents. Stops at the deadline; the hourly check continues. */
function processDrive_(d, deadline) {
  var p = props_(), X = idx_(), cache = {}, out = {}, rooms = {};
  ((d.settings || {}).rooms || []).forEach(function (r) { rooms[r.id] = r.name; });
  var list = (d.bookings || []).slice().sort(function (a, b) { return String(b.updatedAt || '') < String(a.updatedAt || '') ? -1 : 1; });
  for (var i = 0; i < list.length; i++) {
    var b = list[i];
    /* old-sheet stays: a folder only once you add an ID or document to them (same FY / month / date / booking layout) */
    var hasDocs = AH.guestsOf(b).some(function (g) { return (g.docs || []).some(function (x) { return !x.deleted; }); });
    if (b.imported && !hasDocs) { if (X.folders[b.id]) out[b.id] = folderUrlFor_(b.id); continue; }
    if (Date.now() > deadline) { p.setProperty('DRIVE_PENDING', '1'); break; }
    var stamp = [b.updatedAt || '', b.checkIn, b.guestName, b.no, b.status, b.invoiceNo || '', (d.payments || []).filter(function (x) { return x.bookingId === b.id; }).length, letterheadStamp_(d)].join('|');
    if (X.folders[b.id] && X.det[b.id] === stamp) { out[b.id] = folderUrlFor_(b.id); continue; }
    var f = bookingFolder_(b, cache);
    writeDetailsPdf_(f, b, d, rooms);
    AH.guestsOf(b).forEach(function (g) {
      (g.docs || []).forEach(function (x) {
        if (x.deleted && x.driveId && !X.trashed[x.id]) { try { DriveApp.getFileById(x.driveId).setTrashed(true); } catch (e) { /* already gone */ } X.trashed[x.id] = 1; }
      });
    });
    X.det[b.id] = stamp;
    out[b.id] = f.getUrl();
    if (i % 10 === 9) idxSave_();
  }
  if (i >= list.length) p.deleteProperty('DRIVE_PENDING');
  idxSave_();
  return out;
}
/* Confirmation (always), tax invoice (once checked out) and the internal guest register. */
function writeDetailsPdf_(folder, b, d, rooms) {
  var all = folder.getFiles();
  while (all.hasNext()) { var f = all.next(); if (/ booking details\.pdf$/.test(f.getName())) f.setTrashed(true); }   // version 1.4 file
  putPdf_(folder, docName_(b, 'confirmation'), AH.docHtml('confirmation', b, d));
  if (b.status === 'Checked Out' && b.invoiceNo) putPdf_(folder, docName_(b, 'invoice'), AH.docHtml('invoice', b, d));
  if (AH.statementLines(b).length) putPdf_(folder, docName_(b, 'statement'), AH.docHtml('statement', b, d));
  putPdf_(folder, AH.cleanName((b.no || 'Booking') + ' guest register (internal)') + '.pdf', detailsHtml_(b, d, rooms));
}
function customText_(d, b) {
  return (((d.settings || {}).customFields) || []).filter(function (cf) { return cf.label && (b.custom || {})[cf.id]; }).map(function (cf) { return cf.label + ': ' + b.custom[cf.id]; }).join('; ');
}
function docName_(b, kind) { return AH.cleanName((b.no || 'Booking') + (kind === 'invoice' ? ' Tax Invoice ' + String(b.invoiceNo || '').replace(/\//g, '-') : kind === 'statement' ? ' Food and Services Statement' : ' Booking Confirmation')) + '.pdf'; }
function pdfBlob_(html, name) { return Utilities.newBlob('<html><head><meta charset="utf-8"></head><body>' + html + '</body></html>', 'text/html', 'doc.html').getAs('application/pdf').setName(name); }
function putPdf_(folder, name, html) {
  var old = folder.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);
  return folder.createFile(pdfBlob_(html, name));
}
function letterheadStamp_(d) { var B = AH.biz(d.settings || {}); return [B.name, B.legalName, B.address, B.phone, B.website, B.gstin, B.checkInTime, B.checkOutTime, String(B.logo).length, (d.settings || {}).billFooter].join('~'); }
/* App asks for a confirmation or invoice PDF to share on WhatsApp. */
function docForApp_(body) {
  var d = loadLatest_();
  if (!d) return { ok: false, error: 'Sync once first.' };
  var b = (d.bookings || []).filter(function (x) { return x.id === body.bookingId; })[0];
  if (!b) return { ok: false, error: 'This booking has not reached the Sheet yet. Tap Sync now and try again.' };
  var kind = body.kind === 'invoice' ? 'invoice' : body.kind === 'statement' ? 'statement' : 'confirmation';
  if (kind === 'invoice') {
    if (b.status !== 'Checked Out') return { ok: false, error: 'The invoice is made after check-out.' };
    if (b.imported) return { ok: false, error: 'Old-sheet stays keep their original invoice.' };
    if (!b.invoiceNo) {
      var invC = JSON.parse(props_().getProperty('INV_COUNTERS') || '{}');
      AH.assignInvoices(d, invC, (d.settings || {}).invoiceStart, (d.settings || {}).invoicePrefix);
      b.updatedAt = new Date().toISOString();
      props_().setProperty('INV_COUNTERS', JSON.stringify(invC)); saveLatest_(d);
    }
  }
  var name = docName_(b, kind), html = AH.docHtml(kind, b, d), blob = pdfBlob_(html, name), url = '';
  try { if (!b.imported) { var file = putPdf_(bookingFolder_(b, {}), name, html); url = file.getUrl(); idxSave_(); } } catch (e) { Logger.log('Saving PDF to Drive: ' + e); }
  var base = execUrl_();
  return { ok: true, name: name, pdf: Utilities.base64Encode(blob.getBytes()), driveUrl: url, invoiceNo: b.invoiceNo || '', invoiceDate: b.invoiceDate || '',
    page: base && b.fbToken ? base + '?page=doc&kind=' + kind + '&id=' + encodeURIComponent(b.id) + '&t=' + b.fbToken : '' };
}
/* Guest-facing web page of the confirmation or invoice (personal link with the booking's secret code). */
function docPage_(prm) {
  var found = findBooking_(prm.id, prm.t), kind = prm.kind === 'invoice' ? 'invoice' : 'confirmation';
  var st = found ? found.d.settings || {} : ((loadLatest_() || {}).settings || {}), B = AH.biz(st);
  var body = !found ? '<div style="max-width:520px;margin:40px auto;font-family:Arial;text-align:center"><img src="' + esc_(B.logo) + '" style="width:72px;height:72px;border-radius:10px"><h2 style="color:#1e3a2b">' + esc_(B.name) + '</h2><p>This link has expired or is incomplete. Please WhatsApp us on ' + esc_(B.phone) + '.</p></div>'
    : (kind === 'invoice' && !found.b.invoiceNo ? '<p style="font-family:Arial;text-align:center;margin:40px">Your invoice will be ready after check-out.</p>'
      : '<div style="text-align:center;margin:10px"><button onclick="window.print()" style="background:#1e3a2b;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:15px">Print / Save as PDF</button></div>' + AH.docHtml(kind, found.b, found.d));
  var html = HtmlService.createHtmlOutput('<style>body{margin:0;padding:12px;background:#f4f2ec}@media print{button{display:none}body{background:#fff;padding:0}}</style>' + body).setTitle(B.name + ' · ' + (kind === 'invoice' ? 'Tax invoice' : 'Booking confirmation'));
  try { html.addMetaTag('viewport', 'width=device-width, initial-scale=1'); } catch (e) { /* ignore */ }
  return html;
}
function detailsHtml_(b, d, rooms) {
  var st = d.settings || {}, c = AH.calc(b, d.payments), pays = AH.paymentsFor(b, d.payments);
  function rn(id) { return rooms[id] || id; }
  function tr(a, v) { return '<tr><td>' + esc_(a) + '</td><td>' + (v === undefined || v === null || v === '' ? '—' : esc_(v)) + '</td></tr>'; }
  var css = '<style>body{font-family:Arial,sans-serif;font-size:10pt;color:#1d241f}h1{font-size:16pt;color:#1e3a2b;margin:0}h2{font-size:12pt;color:#1e3a2b;border-bottom:2px solid #b8955a;margin:16px 0 6px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}th{background:#1e3a2b;color:#fff}.k td:first-child{width:38%;color:#555}</style>';
  var B = AH.biz(st);
  var h = css + '<table style="border:0"><tr><td style="border:0;width:70px"><img src="' + esc_(B.logo) + '" style="width:60px;height:60px;border-radius:8px"></td><td style="border:0"><h1>' + esc_(B.name) + ' — guest register (internal)</h1><p>' + esc_(B.address) + ' · GSTIN ' + esc_(B.gstin) + '</p></td></tr></table>';
  h += '<h2>Stay</h2><table class="k">' + tr('Booking Reference Number', b.no) + (b.invoiceNo ? tr('Invoice number', b.invoiceNo) : '') + tr('Main guest', b.guestName) + tr('Mobile', b.phone) + tr('Email', b.email) + tr('Booking source', b.source) + tr('Status', b.status) +
    tr('Check-in', b.checkIn) + tr('Check-out', b.checkOut) + tr('Nights', c.nights) + tr('Rooms', AH.roomIds(b).map(rn).join(' + ')) + tr('Adults / children', b.adults + ' / ' + (b.children || 0)) +
    tr('Special requests', b.specialRequests) + tr('More details', customText_(d, b)) + tr('Internal notes', b.notes) + '</table>';
  h += '<h2>Guests</h2><table><tr><th>Name</th><th>Type</th><th>Nationality</th><th>ID / passport</th><th>Visa</th><th>Form C</th><th>Documents</th></tr>' + AH.guestsOf(b).map(function (g) {
    var docs = (g.docs || []).filter(function (x) { return !x.deleted; });
    return '<tr><td>' + esc_(g.name) + (g.primary ? ' (main)' : '') + (g.gender ? '<br>' + esc_(g.gender) : '') + (g.dob ? ', DOB ' + esc_(g.dob) : '') + (g.phone ? '<br>' + esc_(g.phone) : '') + '</td><td>' + esc_(g.type || 'Adult') + '</td><td>' + esc_(g.nationality) + (g.country ? ' — ' + esc_(g.country) : '') + '</td>' +
      '<td>' + (g.nationality === 'Foreign' ? 'Passport ' + esc_(g.passportNo || '—') + (g.passportExpiry ? '<br>exp. ' + esc_(g.passportExpiry) : '') : esc_(g.idType || '') + ' ' + esc_(g.idNumber || '—')) + (g.address ? '<br>' + esc_(g.address) : '') + '</td>' +
      '<td>' + (g.visaNo ? esc_(g.visaType || '') + ' ' + esc_(g.visaNo) + (g.visaExpiry ? '<br>valid till ' + esc_(g.visaExpiry) : '') : '—') + '</td>' +
      '<td>' + (g.nationality === 'Foreign' ? 'Arrival: ' + (g.formCArrival ? 'filed' : 'NOT filed') + '<br>Departure: ' + (g.formCDeparture ? 'filed' : 'not filed') + (g.formCRef ? '<br>Ref ' + esc_(g.formCRef) : '') : '') + '</td>' +
      '<td>' + esc_(docs.map(function (x) { return x.kind; }).join(', ') || 'None yet') + '</td></tr>';
  }).join('') + '</table>';
  h += '<h2>Bill</h2><table class="k">' + (c.roomParts || []).map(function (p) { return tr('Room — ' + rn(p.roomId), inr_(p.charge) + (b.gstOn ? ' (GST ' + p.rate + '%: ' + inr_(p.gst) + ')' : '')); }).join('') +
    tr('Food', inr_(c.food)) + tr('Additional' + (b.additionalNote ? ' (' + b.additionalNote + ')' : ''), inr_(c.additional)) + tr('Discount', inr_(c.discount)) + (c.coupon ? tr('Coupon ' + c.couponLabel, inr_(c.coupon)) : '') +
    (c.cancelFee ? tr('Cancellation fee', inr_(c.cancelFee)) : '') + tr('Taxable value', inr_(c.taxable)) + tr('GST', inr_(c.gst)) + tr('Total bill', inr_(c.total)) +
    tr('Received', inr_(c.received)) + tr('Balance', inr_(c.outstanding)) + tr('Platform commission', inr_(c.commission)) + '</table>';
  h += '<h2>Payments</h2>' + (pays.length ? '<table><tr><th>Date</th><th>Type</th><th>Method</th><th>Amount</th><th>Reference</th></tr>' + pays.map(function (p) { return '<tr><td>' + esc_(p.date) + '</td><td>' + (p.type === 'refund' ? 'Refund' : 'Payment') + '</td><td>' + esc_(p.method) + '</td><td>' + inr_(p.amount) + '</td><td>' + esc_(p.ref || '') + '</td></tr>'; }).join('') + '</table>' : '<p>No payments recorded.</p>');
  return h;
}
/* Version 1.8: read a food-bill photo with Google Drive's free text reader (OCR), in your own Drive.
   Needs the Drive API service turned on once: Apps Script ▸ Services ➕ ▸ Drive API ▸ Add.
   The photo is turned into a temporary Google Doc, its text is read, and the temporary Doc is moved to the bin. */
function ocrBill_(body) {
  if (typeof Drive === 'undefined' || !Drive.Files) return { ok: false, error: 'Turn on the Drive API in Apps Script first (Services ➕ ▸ Drive API ▸ Add), then deploy a new version.' };
  var bytes = Utilities.base64Decode(String(body.data || ''));
  if (!bytes.length) return { ok: false, error: 'Empty photo' };
  if (bytes.length > 10 * 1024 * 1024) return { ok: false, error: 'Photo too large (over 10 MB)' };
  var lang = body.lang === 'en' ? 'en' : 'hi', id = '';
  try {
    var blob = Utilities.newBlob(bytes, /^image\/(jpeg|png|webp)$/.test(body.mime) ? body.mime : 'image/jpeg', 'bill.jpg');
    var f = Drive.Files.create({ name: 'athulyam-bill-reading-' + Date.now(), mimeType: 'application/vnd.google-apps.document', parents: [backupFolder_().getId()] }, blob, { ocrLanguage: lang });
    id = f.id;
    var text = DocumentApp.openById(id).getBody().getText();
    return { ok: true, text: text, lang: lang };
  } catch (e) {
    return { ok: false, error: 'Google could not read the photo: ' + (e && e.message || e) };
  } finally {
    if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e2) { /* ignore */ } }
  }
}
/* Called by the app for each ID photo / document. */
function uploadDoc_(body) {
  var d = loadLatest_();
  var b = d && (d.bookings || []).filter(function (x) { return x.id === body.bookingId; })[0];
  if (!b) return { ok: false, error: 'Booking not synced yet — it will retry at the next sync.' };
  var X = idx_(), have = X.docs[body.docId];
  if (have) { try { var ex = DriveApp.getFileById(have); if (!ex.isTrashed()) return { ok: true, fileId: have, url: ex.getUrl(), folderUrl: folderUrlFor_(b.id) }; } catch (e) { /* re-upload */ } }
  var mime = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(body.mime) ? body.mime : 'application/octet-stream';
  var bytes = Utilities.base64Decode(String(body.data || ''));
  if (!bytes.length) return { ok: false, error: 'Empty file' };
  if (bytes.length > 20 * 1024 * 1024) return { ok: false, error: 'File too large (over 20 MB)' };
  var f = bookingFolder_(b, {});
  var file = f.createFile(Utilities.newBlob(bytes, mime, AH.cleanName(String(body.name || 'document').replace(/\.[a-z]+$/i, '')) + (mime === 'application/pdf' ? '.pdf' : '.jpg')));
  X.docs[body.docId] = file.getId(); idxSave_();
  return { ok: true, fileId: file.getId(), url: file.getUrl(), folderUrl: f.getUrl() };
}

/* ---------------- report tabs ---------------- */
function buildTabs_(d) {
  var ss = SpreadsheetApp.getActive(), today = todayIST_();
  hideSetup_(ss);
  var rooms = {}; ((d.settings || {}).rooms || []).forEach(function (r) { rooms[r.id] = r.name; });
  function rn(id) { return rooms[id] || id; }
  var byId = {}; d.bookings.forEach(function (b) { byId[b.id] = b; });

  var bRows = d.bookings.slice().sort(function (a, b) { return a.checkIn < b.checkIn ? 1 : -1; }).map(function (b) {
    var c = AH.calc(b, d.payments);
    var fg = AH.foreignGuests(b), fcs = fg.length ? (fg.every(function (g) { return g.formCArrival; }) ? 'Yes' : 'NO') : '';
    return [b.no || '', initials_(b.guestName), maskPhone_(b.phone), fg.length ? 'Foreign (' + fg.length + ')' : 'Indian', fcs, AH.roomIds(b).map(rn).join(' + '), b.checkIn, b.checkOut, c.nights, b.source, b.status,
      c.room, c.food, c.additional, c.discount, c.cancelFee, c.taxable, c.gst, c.total, c.commission, c.net, c.received, c.outstanding,
      AH.paymentFlags(b, c, today), b.specialRequests || '', b.id, maskEmail_(b.email), b.queryId ? 'Yes' : 'No',
      props_().getProperty('REVIEW_SENT_' + b.id) || '', b.reviewConsent || '', b.reviewConsent ? (b.consentVia || '') : '', b.couponCode || '', c.coupon || 0,
      b.invoiceNo || (b.oldInvoices || []).join(', '), b.imported ? 'Old sheet' : '', customText_(d, b), AH.guestsOf(b).length, AH.num(b.adults) + AH.num(b.children), folderUrlFor_(b.id)];
  });
  writeTable_(ss, TAB.bookings, ['Booking no', 'Guest', 'Phone', 'Nationality', 'Form C filed', 'Rooms', 'Check-in', 'Check-out', 'Nights', 'Source', 'Status',
    'Room ₹', 'Food ₹', 'Additional ₹', 'Discount ₹', 'Cancel fee ₹', 'Gross excl GST ₹', 'GST ₹', 'Total bill ₹', 'Commission ₹', 'Net after commission ₹', 'Received ₹', 'Outstanding ₹',
    'Payment flag', 'Special requests', 'Booking ID', 'Email', 'From a query', 'Review request emailed', 'Review consent', 'Consent via', 'Coupon code', 'Coupon ₹', 'Invoice no', 'Imported from', 'More details', 'Guests recorded', 'Guests on booking', 'Drive folder'], bRows, [12, 23]);
  if (bRows.length) ss.getSheetByName(TAB.bookings).getRange(2, 33, bRows.length, 1).setNumberFormat(MONEY);

  var gRows = [];
  d.bookings.slice().sort(function (a, b) { return a.checkIn < b.checkIn ? 1 : -1; }).forEach(function (b) {
    AH.guestsOf(b).forEach(function (g) {
      var docs = (g.docs || []).filter(function (x) { return !x.deleted; });
      gRows.push([b.no || '', b.checkIn, b.checkOut, AH.roomIds(b).map(rn).join(' + '), b.status, initials_(g.name), g.primary ? 'Yes' : '', g.type || 'Adult', g.gender || '', '', g.nationality || '',
        g.country || '', maskPhone_(g.phone), g.idType || '', mask_(g.idNumber), '', mask_(g.passportNo), g.passportPlace || '', g.passportIssue || '', g.passportExpiry || '',
        mask_(g.visaNo), g.visaType || '', g.visaSubtype || '', g.visaIssue || '', g.visaExpiry || '', g.arrivedFrom || '', g.arrivalIndia || '', g.purpose || '',
        g.nationality === 'Foreign' ? (g.formCArrival ? 'Filed ' + String(g.formCArrivalAt || '').slice(0, 10) : 'NOT FILED') : '', g.nationality === 'Foreign' ? (g.formCDeparture ? 'Filed ' + String(g.formCDepartureAt || '').slice(0, 10) : (b.status === 'Checked Out' ? 'NOT FILED' : '')) : '',
        g.formCRef || '', docs.map(function (x) { return x.kind; }).join(', '), docs.filter(function (x) { return x.driveId; }).length + ' of ' + docs.length, folderUrlFor_(b.id)]);
    });
  });
  writeTable_(ss, TAB.guests, ['Booking no', 'Check-in', 'Check-out', 'Rooms', 'Status', 'Guest', 'Main guest', 'Adult/child', 'Gender', 'Date of birth', 'Nationality', 'Country', 'Mobile', 'ID type', 'ID number',
    'Address', 'Passport no', 'Passport place', 'Passport issued', 'Passport expiry', 'Visa no', 'Visa type', 'Visa subtype', 'Visa issued', 'Visa valid till', 'Arrived from', 'Arrival in India', 'Purpose',
    'Form C arrival', 'Form C departure', 'Form C reference', 'Documents', 'In Drive', 'Drive folder'], gRows, null);
  if (gRows.length) ss.getSheetByName(TAB.guests).getRange(2, 15, gRows.length, 1).setNumberFormat('@');

  var qRows = (d.queries || []).slice().sort(function (a, b) { return String(a.createdAt) < String(b.createdAt) ? 1 : -1; }).map(function (q) {
    var bk = q.bookingId ? byId[q.bookingId] : null;
    var days = q.closedAt ? Math.max(0, Math.round((new Date(q.closedAt) - new Date(q.createdAt || q.closedAt)) / 864e5)) : '';
    return [AH.queryDate(q), initials_(q.name), maskPhone_(q.phone), maskEmail_(q.email), q.channel || 'Other', q.checkIn || '', q.checkOut || '', q.adults || '', q.children || 0, q.roomId ? rn(q.roomId) : '', AH.num(q.quote),
      q.status, q.status === 'Closed' ? (q.outcome || '') : '', q.lostReason || '', bk ? 'Yes' : (AH.isConverted(q) ? 'Not created yet' : ''), days, q.message || '', q.id, q.bookingId || ''];
  });
  writeTable_(ss, TAB.queries, ['Received', 'Guest', 'Phone', 'Email', 'Channel', 'Check-in', 'Check-out', 'Adults', 'Children', 'Room', 'Quote ₹', 'Status', 'Outcome', 'Reason not booked',
    'Moved to Bookings', 'Days to close', 'What they asked', 'Query ID', 'Booking ID'], qRows, [11, 11]);

  var cRows = [], cm = today.slice(0, 7);
  for (var ci = 0; ci < 12; ci++) {
    var cv = AH.queryConversion(d, AH.monthStart(cm), AH.monthEnd(cm));
    Object.keys(cv.byChannel).sort().forEach(function (k) { var x = cv.byChannel[k]; cRows.push([cm, k, x.queries, x.open, x.answered, x.booked, x.notBooked, x.conversionPct / 100]); });
    if (cv.total.queries) cRows.push([cm, 'ALL CHANNELS', cv.total.queries, cv.total.open, cv.total.answered, cv.total.booked, cv.total.notBooked, cv.total.conversionPct / 100]);
    cm = AH.prevMonth(cm);
  }
  writeTable_(ss, TAB.conversion, ['Month received', 'Channel', 'Queries', 'Open', 'Answered', 'Closed · booked', 'Closed · not booked', 'Conversion'], cRows, null);
  if (cRows.length) ss.getSheetByName(TAB.conversion).getRange(2, 8, cRows.length, 1).setNumberFormat('0.0%');

  buildDashboard_(ss, d, today);
  buildConsent_(d);

  var pRows = d.payments.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (p) {
    var b = byId[p.bookingId] || {};
    return [p.date, initials_(b.guestName) || '(deleted booking)', rn(b.roomId), p.type === 'refund' ? 'Refund' : 'Payment', p.type === 'refund' ? -p.amount : p.amount, p.method, p.ref || '', b.source || '', p.bookingId];
  });
  writeTable_(ss, TAB.payments, ['Date', 'Guest', 'Room', 'Type', 'Amount ₹', 'Method', 'Reference', 'Booking source', 'Booking ID'], pRows, [5, 5]);

  var eRows = d.expenses.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (x) { return [x.date, x.category, x.amount, x.method, x.note || '']; });
  writeTable_(ss, TAB.expenses, ['Date', 'Category', 'Amount ₹', 'Paid by', 'Note'], eRows, [3, 3]);

  var dRows = [];
  for (var i = 0; i < 62; i++) {
    var dt = AH.addDays(today, -i), r = AH.dailyReport(d, dt), v = r.revenue, col = r.collections;
    dRows.push([dt, r.checkIns.length, r.checkOuts.length, r.inHouse.length, r.newBookings.length, v.room, v.food, v.additional + v.cancelFee, v.discount, v.taxable, v.gst, v.billed, v.commission, v.net,
      col.byMethod.Cash, col.byMethod.UPI, AH.r2(col.byMethod.Card + col.byMethod['Bank Transfer'] + col.byMethod['Online Platform']), col.refunds, col.net, r.expenses]);
  }
  writeTable_(ss, TAB.daily, ['Date', 'Check-ins', 'Check-outs', 'In-house', 'New bookings', 'Room ₹', 'Food ₹', 'Other ₹', 'Discounts ₹', 'Gross excl GST ₹', 'GST ₹', 'Billed ₹', 'Commission ₹', 'Net ₹',
    'Cash in ₹', 'UPI in ₹', 'Card/bank/platform in ₹', 'Refunds ₹', 'Net collected ₹', 'Expenses ₹'], dRows, [6, 20]);

  var mRows = [], ym = today.slice(0, 7);
  for (var m = 0; m < 24; m++) {
    var mr = AH.monthlyReport(d, ym), t = mr.revenue;
    mRows.push([ym, mr.bookings, mr.cancellations, t.nights, mr.occupancyPct / 100, t.room, t.food, t.additional + t.cancelFee, t.discount, t.taxable, t.gst, t.commission, t.net,
      mr.collections.received, mr.collections.refunds, mr.pending, mr.expenses, mr.profit, mr.avgPerNight]);
    ym = AH.prevMonth(ym);
  }
  writeTable_(ss, TAB.monthly, ['Month', 'Bookings', 'Cancelled', 'Room nights', 'Occupancy', 'Room ₹', 'Food ₹', 'Other ₹', 'Discounts ₹', 'Gross excl GST ₹', 'GST ₹', 'Commission ₹', 'Net ₹',
    'Received ₹', 'Refunds ₹', 'Pending ₹', 'Expenses ₹', 'Profit ₹', 'Avg per room night ₹'], mRows, [6, 19]);
  ss.getSheetByName(TAB.monthly).getRange(2, 5, Math.max(mRows.length, 1), 1).setNumberFormat('0.0%');

  var plRows = [];
  [today.slice(0, 7), AH.prevMonth(today.slice(0, 7)), AH.prevMonth(AH.prevMonth(today.slice(0, 7)))].forEach(function (mm) {
    var pr = AH.platformReport(d, AH.monthStart(mm), AH.monthEnd(mm));
    Object.keys(pr).forEach(function (k) { var x = pr[k]; plRows.push([mm, k, x.bookings, x.room, x.food, x.other, x.discount, x.taxable, x.gst, x.commission, x.net, x.collected, x.outstanding]); });
  });
  writeTable_(ss, TAB.platforms, ['Arrival month', 'Platform', 'Bookings', 'Room ₹', 'Food ₹', 'Other ₹', 'Discount ₹', 'Gross excl GST ₹', 'GST ₹', 'Commission ₹', 'Net ₹', 'Collected ₹', 'Outstanding ₹'], plRows, [4, 13]);

  var gRows = [], gm = today.slice(0, 7);
  for (var g = 0; g < 12; g++) {
    AH.gstSummary(d, gm).rows.forEach(function (x) { gRows.push([gm, x.kind, x.rate / 100, x.taxable, x.gst, AH.r2(x.gst / 2), AH.r2(x.gst / 2), x.invoices]); });
    gm = AH.prevMonth(gm);
  }
  writeTable_(ss, TAB.gst, ['Month (check-out)', 'Type', 'GST rate', 'Taxable ₹', 'GST ₹', 'CGST ₹', 'SGST ₹', 'Bills'], gRows, [4, 7]);
  ss.getSheetByName(TAB.gst).getRange(2, 3, Math.max(gRows.length, 1), 1).setNumberFormat('0%');

  var poRows = AH.payoutReport(d, '2000-01-01', AH.addDays(today, 400)).map(function (x) {
    return [x.b.checkOut, initials_(x.b.guestName), x.b.source, x.viaPlatform, x.commission, x.expected, x.received, x.difference, x.matched ? 'Matched' : (x.received ? 'Mismatch' : 'Awaiting')];
  });
  writeTable_(ss, TAB.payouts, ['Check-out', 'Guest', 'Platform', 'Collected by platform ₹', 'Commission ₹', 'Expected payout ₹', 'Payout received ₹', 'Difference ₹', 'Status'], poRows, [4, 8]);
}

function writeTable_(ss, name, header, rows, moneyCols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#1e3a2b').setFontColor('#ffffff').setWrap(true);
  if (rows.length) {
    sh.getRange(2, 1, rows.length, header.length).setValues(rows);
    if (moneyCols) sh.getRange(2, moneyCols[0], rows.length, moneyCols[1] - moneyCols[0] + 1).setNumberFormat(MONEY);
  } else {
    sh.getRange(2, 1).setValue('No records yet.');
  }
  sh.setFrozenRows(1);
  if (sh.getFilter()) sh.getFilter().remove();
  if (rows.length) sh.getRange(1, 1, rows.length + 1, header.length).createFilter();
  sh.autoResizeColumns(1, Math.min(header.length, 10));
}

/* ---------------- reminders (hourly trigger, sends at the hours you set in the app) ---------------- */
function hourlyCheck() {
  var d = loadLatest_();
  if (!d) return;
  try { pruneSessions_(); } catch (pe) { Logger.log('Sessions: ' + pe); }
  if (props_().getProperty('DRIVE_PENDING')) { try { processDrive_(d, Date.now() + 240000); } catch (e) { Logger.log('Drive catch-up: ' + e); } }
  if (props_().getProperty('TABS_PENDING')) {   /* 2.2.1: tabs skipped by a quick (PDF) sync */
    var tl = LockService.getScriptLock();
    if (tl.tryLock(20000)) { try { var dl = loadLatest_() || d; saveLatest_(dl); buildTabs_(dl); props_().deleteProperty('TABS_PENDING'); } catch (te) { Logger.log('Tabs catch-up: ' + te); } finally { tl.releaseLock(); } }
  }
  var cl = LockService.getScriptLock();
  if (cl.tryLock(20000)) { try { refreshCalendars_(loadLatest_() || d, true); } catch (ce) { Logger.log('Platform calendars: ' + ce); } finally { cl.releaseLock(); } }
  var r = (d.settings && d.settings.reminders) || { arrivals: 8, payments: 9, summary: 20, monthly: 9, enabled: true };
  if (r.enabled === false) return;
  var h = hourIST_(), today = todayIST_(), p = props_();
  function once(kind, fn) {
    var k = 'SENT_' + kind + '_' + today;
    if (p.getProperty(k)) return;
    fn(); p.setProperty(k, '1');
  }
  if (h === Number(r.arrivals)) once('arrivals', function () { sendArrivals_(d, today); });
  if (h === Number(r.payments)) once('payments', function () { sendPayments_(d, today); });
  if (h === Number(r.summary)) once('summary', function () { sendSummary_(d, today); });
  if (today.slice(8) === '01' && h === Number(r.monthly)) once('monthly', function () { sendMonthly_(d, AH.prevMonth(today.slice(0, 7))); });
  cleanupSentFlags_();
}
function cleanupSentFlags_() {
  var p = props_(), keys = p.getKeys(), cutoff = AH.addDays(todayIST_(), -3);
  keys.forEach(function (k) { var m = k.match(/^SENT_\w+_(\d{4}-\d{2}-\d{2})$/); if (m && m[1] < cutoff) p.deleteProperty(k); });
}
/* 1.9.1: reminders go to the Email in the app (More ▸ Settings ▸ Email). If that is empty, to Setup!B4, then to the Sheet owner. */
function validEmail_(e) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim()); }
function appEmail_(d) { var e = String((((d || loadLatest_() || {}).settings) || {}).email || '').trim(); return validEmail_(e) ? e : ''; }
function recipient_() {
  var e = appEmail_();
  if (e) return e;
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB.setup);
  e = sh ? String(sh.getRange('B4').getValue()).trim() : '';
  return validEmail_(e) ? e : Session.getEffectiveUser().getEmail();
}
function showRecipient_(sh, d) {
  var e = appEmail_(d);
  if (!e) return;
  sh.getRange('B4').setValue(e).setNote('Set from the app: More ▸ Settings ▸ Email. Change it there, not here.');
}
function staleNote_() {
  var iso = props_().getProperty('LAST_SYNC_ISO');
  var hrs = iso ? (Date.now() - new Date(iso).getTime()) / 36e5 : 999;
  var when = props_().getProperty('LAST_SYNC') || 'never';
  return '<p style="color:' + (hrs > 24 ? '#b3402f' : '#68716a') + ';font-size:12px">Figures as of the last sync from your phone: ' + when + (hrs > 24 ? ' — open the app while online to refresh.' : '') + '</p>';
}
function inr_(x) { return AH.inr(x); }
function wrap_(title, inner) {
  return '<div style="font-family:Arial,sans-serif;max-width:560px;color:#1d241f"><div style="background:#1e3a2b;color:#fff;padding:12px 16px;border-bottom:3px solid #b8955a;font-size:18px">' + title + '</div><div style="padding:12px 16px">' + inner + staleNote_() + '</div></div>';
}
function table_(rows) {
  return '<table style="border-collapse:collapse;width:100%;font-size:14px">' + rows.map(function (r) {
    return '<tr><td style="padding:5px 0;border-bottom:1px solid #eee">' + r[0] + '</td><td style="padding:5px 0;border-bottom:1px solid #eee;text-align:right"><b>' + r[1] + '</b></td></tr>';
  }).join('') + '</table>';
}
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function roomName_(d, id) { var r = ((d.settings || {}).rooms || []).filter(function (x) { return x.id === id; })[0]; return r ? r.name : ''; }
function send_(subject, html) { MailApp.sendEmail({ to: recipient_(), subject: subject, htmlBody: html, name: 'Athulyam Homes' }); }

function sendArrivals_(d, today) {
  var r = AH.dailyReport(d, today), fc = AH.formCPending(d, today);
  var tomorrow = (d.bookings || []).filter(function (b) { return AH.isActive(b) && b.checkIn === AH.addDays(today, 1); });
  if (!r.checkIns.length && !r.checkOuts.length && !fc.length && !tomorrow.length && !AH.couponCandidates(d, today).length) return;   // 1.9.1: nothing to report, no email
  function li(b) { var c = AH.calc(b, d.payments); return '<li><b>' + esc_(b.guestName) + '</b> · ' + esc_(roomName_(d, b.roomId)) + ' · ' + c.nights + 'N · ' + esc_(b.source) + (b.phone ? ' · ' + esc_(b.phone) : '') + ' · balance ' + inr_(c.outstanding) + (b.nationality === 'Foreign' ? ' · <b>foreign guest</b>' : '') + '</li>'; }
  var html = '<h3>Arriving today (' + r.checkIns.length + ')</h3>' + (r.checkIns.length ? '<ul>' + r.checkIns.map(li).join('') + '</ul>' : '<p>No arrivals today.</p>') +
    '<h3>Departing today (' + r.checkOuts.length + ')</h3>' + (r.checkOuts.length ? '<ul>' + r.checkOuts.map(li).join('') + '</ul>' : '<p>None.</p>') +
    (fc.length ? '<h3 style="color:#b3402f">Form C due (within 24 hours of check-in)</h3><ul>' + fc.map(li).join('') + '</ul><p><a href="https://indianfrro.gov.in/frro/FormC">Open the Form C portal</a></p>' : '') +
    '<h3>Tomorrow (' + tomorrow.length + ')</h3>' + (tomorrow.length ? '<ul>' + tomorrow.map(li).join('') + '</ul>' : '<p>No arrivals tomorrow.</p>') + couponHtml_(d, today);
  send_('Athulyam · ' + r.checkIns.length + ' arrival(s) today' + (fc.length ? ' · Form C due' : ''), wrap_('Today’s arrivals · ' + today, html));
}
function couponHtml_(d, today) {
  var cc = AH.couponCandidates(d, today);
  if (!cc.length) return '';
  return '<h3 style="color:#9a6a12">Offer a coupon? Direct queries arriving soon, not booked, rooms free</h3><ul>' + cc.map(function (q) {
    return '<li><b>' + esc_(q.name) + '</b> · arriving ' + esc_(q.checkIn) + (AH.num(q.quote) ? ' · quoted ' + inr_(q.quote) : '') + (q.phone ? ' · ' + esc_(q.phone) : '') + (q.couponCode ? ' · coupon ' + esc_(q.couponCode) + ' already offered' : '') + '</li>';
  }).join('') + '</ul><p style="font-size:12px;color:#68716a">Open the query in the app → Offer a coupon (5%, 10%, 15% or custom) → send on WhatsApp.</p>';
}
function sendPayments_(d, today) {
  var all = AH.outstandingAll(d), list = all.filter(function (x) { return !x.b.imported; });
  var old = all.filter(function (x) { return x.b.imported && x.c.outstanding > 0; });
  var overdue = list.filter(function (x) { return AH.paymentFlags(x.b, x.c, today) === 'overdue'; });
  var noAdv = list.filter(function (x) { return AH.paymentFlags(x.b, x.c, today) === 'no-advance'; });
  var future = list.filter(function (x) { var f = AH.paymentFlags(x.b, x.c, today); return f === 'pending' || f === 'due-today'; });
  var refunds = list.filter(function (x) { return x.c.outstanding < 0; });
  function li(x) { return '<li><b>' + esc_(x.b.guestName) + '</b> · ' + esc_(roomName_(d, x.b.roomId)) + ' · arr ' + x.b.checkIn + ' · ' + esc_(x.b.source) + ' · <b>' + inr_(Math.abs(x.c.outstanding)) + '</b>' + (x.b.phone ? ' · ' + esc_(x.b.phone) : '') + '</li>'; }
  var total = AH.sum(list.filter(function (x) { return x.c.outstanding > 0; }), function (x) { return x.c.outstanding; });
  if (!overdue.length && !noAdv.length && !future.length && !refunds.length) return;   // 1.9.1: all clear, no email
  var html = (old.length ? '<p style="color:#68716a">Old-sheet stays with a balance: ' + old.length + ' (' + inr_(AH.sum(old, function (x) { return x.c.outstanding; })) + '). See Pending payments in the app.</p>' : '') + table_([['Total owed by guests', inr_(total)], ['Overdue (guest arrived or left)', String(overdue.length)], ['Confirmed, no advance yet', String(noAdv.length)], ['Refunds you owe', String(refunds.length)]]) +
    (overdue.length ? '<h3 style="color:#b3402f">Overdue</h3><ul>' + overdue.map(li).join('') + '</ul>' : '') +
    (noAdv.length ? '<h3>Unpaid advances</h3><ul>' + noAdv.map(li).join('') + '</ul>' : '') +
    (future.length ? '<h3>Balance due on arrival</h3><ul>' + future.map(li).join('') + '</ul>' : '') +
    (refunds.length ? '<h3>Refunds / overpaid</h3><ul>' + refunds.map(li).join('') + '</ul>' : '');
  send_('Athulyam · ' + inr_(total) + ' pending' + (overdue.length ? ' · ' + overdue.length + ' overdue' : ''), wrap_('Pending payments · ' + today, html));
}
function sendSummary_(d, today) {
  var r = AH.dailyReport(d, today), v = r.revenue, c = r.collections;
  var html = table_([['Check-ins / check-outs', r.checkIns.length + ' / ' + r.checkOuts.length], ['In-house tonight', String(r.inHouse.length)], ['New bookings', String(r.newBookings.length)],
    ['Room revenue', inr_(v.room)], ['Food revenue', inr_(v.food)], ['Other + fees', inr_(v.additional + v.cancelFee)], ['Discounts', '−' + inr_(v.discount)], ['Gross (excl. GST)', inr_(v.taxable)], ['GST', inr_(v.gst)],
    ['Commission', '−' + inr_(v.commission)], ['Net after commission', inr_(v.net)], ['Cash received', inr_(c.byMethod.Cash)], ['UPI received', inr_(c.byMethod.UPI)],
    ['Card / bank / platform', inr_(c.byMethod.Card + c.byMethod['Bank Transfer'] + c.byMethod['Online Platform'])], ['Refunds paid', '−' + inr_(c.refunds)], ['Net collected today', inr_(c.net)],
    ['Expenses today', inr_(r.expenses)], ['All outstanding balances', inr_(r.outstandingTotal)]]);
  send_('Athulyam daily · billed ' + inr_(v.billed) + ' · collected ' + inr_(c.net), wrap_('Daily summary · ' + today, dashboardHtml_(d, today) + '<h3>Today’s money</h3>' + html));
}
function sendMonthly_(d, ym) {
  var m = AH.monthlyReport(d, ym), t = m.revenue;
  var plat = Object.keys(m.byPlatform).map(function (k) { return [esc_(k) + ' (' + m.byPlatform[k].nights + ' nights)', inr_(m.byPlatform[k].net)]; });
  var html = table_([['Bookings (arrivals)', String(m.bookings)], ['Room nights · occupancy', t.nights + ' · ' + m.occupancyPct + '%'], ['Room revenue', inr_(t.room)], ['Food revenue', inr_(t.food)],
    ['Other + fees', inr_(t.additional + t.cancelFee)], ['Discounts', '−' + inr_(t.discount)], ['Gross (excl. GST)', inr_(t.taxable)], ['GST billed', inr_(t.gst)], ['Commission', '−' + inr_(t.commission)],
    ['Net after commission', inr_(t.net)], ['Payments received', inr_(m.collections.received)], ['Pending on these stays', inr_(m.pending)], ['Expenses', '−' + inr_(m.expenses)], ['Profit', inr_(m.profit)],
    ['Average per room night', inr_(m.avgPerNight)]]) + (plat.length ? '<h3>Net by platform</h3>' + table_(plat) : '') + conversionHtml_(d, ym);
  send_('Athulyam monthly · ' + ym + ' · net ' + inr_(t.net), wrap_('Monthly summary · ' + ym, html));
}


/* ---------------- dashboard (Sheet tab + top of the daily email) ---------------- */
function buildDashboard_(ss, d, today) {
  var x = AH.dashboard(d, today), q = x.queries, b = x.bookings, p = x.payments;
  var rows = [
    ['QUERIES', '', ''],
    ['Open (waiting for your reply)', q.open, 'All time'],
    ['Answered (waiting on the guest)', q.answered, 'All time'],
    ['Closed · booked', q.closedBookedThisMonth, 'Closed this month'],
    ['Closed · not booked', q.closedNotBookedThisMonth, 'Closed this month'],
    ['Received this month', q.receivedThisMonth, x.month],
    ['Conversion this month', q.conversionPctThisMonth / 100, 'Booked ÷ queries received this month'],
    ['', '', ''],
    ['BOOKINGS', '', ''],
    ['Waiting for check-in', b.waitingCheckIn, 'Status Confirmed'],
    ['Checked in now', b.checkedIn, ''],
    ['Checked out this month', b.checkedOutThisMonth, x.month],
    ['Cancelled this month', b.cancelledThisMonth, x.month],
    ['Booked from a query this month', b.fromQueriesThisMonth, x.month],
    ['', '', ''],
    ['PAYMENTS (confirmed + checked-in bookings)', '', ''],
    ['Paid in full', p.paid, ''],
    ['Part paid', p.partPaid, ''],
    ['Unpaid (no advance yet)', p.unpaid, '']
  ];
  writeTable_(ss, TAB.dashboard, ['Dashboard · as of ' + today, 'Count', 'Note'], rows, null);
  var sh = ss.getSheetByName(TAB.dashboard);
  sh.getRange(8, 2).setNumberFormat('0.0%');
  [2, 10, 17].forEach(function (r) { sh.getRange(r, 1, 1, 3).setFontWeight('bold').setBackground('#efe4cf'); });
  if (sh.getFilter()) sh.getFilter().remove();
}
function dashboardHtml_(d, today) {
  var x = AH.dashboard(d, today), q = x.queries, b = x.bookings, p = x.payments;
  function box(label, val, sub) { return '<td style="padding:8px;border:1px solid #e6e2d8;vertical-align:top;width:33%"><div style="font-size:12px;color:#68716a">' + label + '</div><div style="font-size:22px;font-weight:bold;color:#1e3a2b">' + val + '</div><div style="font-size:11px;color:#68716a">' + (sub || '') + '</div></td>'; }
  return '<h3 style="margin:4px 0 8px">Dashboard</h3><table style="border-collapse:collapse;width:100%;font-family:Arial">' +
    '<tr>' + box('Queries open', q.open, 'waiting for your reply') + box('Answered', q.answered, 'waiting on the guest') + box('Converted this month', q.conversionPctThisMonth + '%', q.closedBookedThisMonth + ' booked · ' + q.closedNotBookedThisMonth + ' not') + '</tr>' +
    '<tr>' + box('Waiting for check-in', b.waitingCheckIn, '') + box('Checked in', b.checkedIn, '') + box('Cancelled this month', b.cancelledThisMonth, b.checkedOutThisMonth + ' checked out') + '</tr>' +
    '<tr>' + box('Paid in full', p.paid, 'of open bookings') + box('Part paid', p.partPaid, '') + box('Unpaid', p.unpaid, 'no advance yet') + '</tr></table>' + conversionHtml_(d, x.month);
}
function conversionHtml_(d, ym) {
  var cv = AH.queryConversion(d, AH.monthStart(ym), AH.monthEnd(ym)), keys = Object.keys(cv.byChannel);
  if (!keys.length) return '';
  return '<h3>Query conversion by channel · ' + ym + '</h3>' + table_(keys.map(function (k) { var x = cv.byChannel[k]; return [esc_(k) + ' (' + x.queries + ' queries, ' + x.open + ' open)', x.booked + ' booked · ' + x.conversionPct + '%']; }));
}

/* ---------------- guest feedback & review consent ---------------- */
function feedbackSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(TAB.feedback);
  if (!sh) {
    sh = ss.insertSheet(TAB.feedback);
    sh.getRange(1, 1, 1, FEEDBACK_HEAD.length).setValues([FEEDBACK_HEAD]).setFontWeight('bold').setBackground('#1e3a2b').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}
function feedbackRows_() {
  var sh = feedbackSheet_(), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, FEEDBACK_HEAD.length).getValues();
}
/* Review consent tab = "Yes" answers from the feedback form + "Yes" recorded in the app (WhatsApp replies etc.). */
function buildConsent_(d) {
  var ss = SpreadsheetApp.getActive(), seen = {}, rows = [];
  feedbackRows_().slice().reverse().forEach(function (r) {
    var id = String(r[1]);
    if (seen[id]) return; seen[id] = 1;
    if (String(r[8]).indexOf('Yes') === 0) rows.push([r[0], r[2], r[3], r[4], 'Yes', 'Feedback form', r[9], r[5], r[6], id]);
  });
  ((d && d.bookings) || []).forEach(function (b) {
    if (b.reviewConsent !== 'Yes' || seen[b.id]) return;
    seen[b.id] = 1;
    rows.push([String(b.consentAt || '').slice(0, 10), initials_(b.guestName), b.source, b.checkOut, 'Yes', b.consentVia || 'Recorded in app', 'First name only', '', '', b.id]);
  });
  writeTable_(ss, TAB.consent, ['Consent date', 'Guest', 'Channel', 'Check-out', 'May share review', 'Given via', 'Name to show', 'Rating', 'What they said', 'Booking ID'], rows, null);
}
function findBooking_(id, t) {
  var d = loadLatest_();
  if (!d || !id) return null;
  var b = (d.bookings || []).filter(function (x) { return x.id === id; })[0];
  return b && b.fbToken && b.fbToken === t ? { b: b, d: d } : null;
}
function feedbackPage_(prm) {
  var found = prm.preview ? previewBooking_() : findBooking_(prm.id, prm.t);
  var biz = found ? ((found.d.settings || {}).businessName || 'Athulyam Homes') : 'Athulyam Homes';
  var html = HtmlService.createHtmlOutput(feedbackHtml_(found, prm, biz)).setTitle(biz + ' · Your feedback');
  try { html.addMetaTag('viewport', 'width=device-width, initial-scale=1'); } catch (e) { /* ignore */ }
  return html;
}
function previewBooking_() {
  var today = todayIST_();
  return { preview: true, d: loadLatest_() || {}, b: { id: 'preview', fbToken: '', guestName: 'Guest', checkIn: AH.addDays(today, -2), checkOut: today } };
}
function feedbackHtml_(found, prm, biz) {
  var css = '<style>body{font-family:Arial,sans-serif;background:#f4f2ec;color:#1d241f;margin:0;padding:16px}.box{max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:20px;border:1px solid #e6e2d8}' +
    'h1{font-size:22px;color:#1e3a2b;margin:0 0 4px}p{line-height:1.5}label{display:block;font-weight:bold;margin:16px 0 6px}textarea,select{width:100%;box-sizing:border-box;font-size:16px;padding:10px;border:1px solid #d9d4c7;border-radius:10px}' +
    '.stars{display:flex;flex-direction:row-reverse;justify-content:flex-end;gap:4px}.stars input{display:none}.stars label{font-size:36px;color:#d9d4c7;cursor:pointer;margin:0}.stars input:checked~label,.stars label:hover,.stars label:hover~label{color:#b8955a}' +
    '.opt{font-weight:normal;display:flex;gap:8px;align-items:flex-start;margin:8px 0}.opt input{margin-top:3px}button{width:100%;margin-top:20px;background:#1e3a2b;color:#fff;border:0;border-radius:12px;padding:14px;font-size:17px;font-weight:bold}' +
    '.small{font-size:13px;color:#68716a}.err{color:#b3402f;font-weight:bold}</style>';
  var lst = found ? found.d.settings || {} : ((loadLatest_() || {}).settings || {}), logo = '<div style="text-align:center;margin-bottom:12px"><img src="' + esc_(AH.biz(lst).logo) + '" alt="" style="width:76px;height:76px;border-radius:12px"></div>';
  css += logo;
  if (!found) return css + '<div class="box"><h1>' + esc_(biz) + '</h1><p>This feedback link has expired or is incomplete. Please reply to our WhatsApp message instead — we would love to hear from you.</p></div>';
  var b = found.b, pv = !!found.preview;
  return css + (pv ? '<div class="box" style="background:#fff7e0;border-color:#e3c77d;margin-bottom:12px"><b>Preview only.</b> This is what your guests see. Nothing you submit here is saved. Real links are personal and are sent to each guest after check-out.</div>' : '') + '<div class="box" id="box"><h1>How was your stay, ' + esc_(String(b.guestName || '').split(' ')[0]) + '?</h1>' +
    '<p class="small">' + esc_(biz) + ' · ' + esc_(b.checkIn) + ' to ' + esc_(b.checkOut) + '</p>' +
    '<label>Your rating</label><div class="stars">' + [5, 4, 3, 2, 1].map(function (n) { return '<input type="radio" name="rating" id="s' + n + '" value="' + n + '"><label for="s' + n + '" title="' + n + ' star' + (n > 1 ? 's' : '') + '">★</label>'; }).join('') + '</div>' +
    '<label for="liked">What did you enjoy?</label><textarea id="liked" rows="3" maxlength="1500"></textarea>' +
    '<label for="better">What could we do better? (only we see this)</label><textarea id="better" rows="3" maxlength="1500"></textarea>' +
    '<label>May we share your review on our other booking pages and social media?</label>' +
    '<div class="opt"><input type="radio" name="consent" id="cy" value="Yes"><label class="opt" for="cy" style="margin:0">Yes, you may share it</label></div>' +
    '<div class="opt"><input type="radio" name="consent" id="cn" value="No"><label class="opt" for="cn" style="margin:0">No, keep it private</label></div>' +
    '<label for="show">If shared, show my name as</label><select id="show"><option>First name only</option><option>Full name</option><option>Anonymous</option></select>' +
    '<p id="msg" class="err"></p><button id="send">Submit feedback</button><p class="small">Thank you for helping us look after our guests better.</p></div>' +
    '<script>document.getElementById("send").onclick=function(){var r=document.querySelector("input[name=rating]:checked"),c=document.querySelector("input[name=consent]:checked"),m=document.getElementById("msg");' +
    'if(!r){m.textContent="Please choose a star rating.";return}if(!c){m.textContent="Please tell us whether we may share your review.";return}this.disabled=true;this.textContent="Sending…";' +
    (pv ? 'document.getElementById("box").innerHTML="<h1>Thank you!</h1><p>Preview only: nothing was saved and no alert was sent.</p>";return;' : '') +
    'google.script.run.withSuccessHandler(function(t){document.getElementById("box").innerHTML="<h1>Thank you!</h1><p>"+t+"</p>"}).withFailureHandler(function(e){m.textContent="Could not send: "+e.message;var bt=document.getElementById("send");bt.disabled=false;bt.textContent="Submit feedback"})' +
    '.submitFeedback({id:' + JSON.stringify(b.id) + ',t:' + JSON.stringify(b.fbToken) + ',rating:r.value,liked:document.getElementById("liked").value,better:document.getElementById("better").value,consent:c.value,show:document.getElementById("show").value})}</script>';
}
/* Called from the feedback page. */
function submitFeedback(f) {
  f = f || {};
  var found = findBooking_(f.id, f.t);
  if (!found) throw new Error('This feedback link is not valid any more.');
  var b = found.b, rating = Math.max(1, Math.min(5, Math.round(Number(f.rating) || 0)));
  var clip = function (x) { return String(x || '').replace(/^[=+\-@]/, "'$&").slice(0, 1500); };
  var consent = f.consent === 'Yes' ? 'Yes' : 'No', show = ['First name only', 'Full name', 'Anonymous'].indexOf(f.show) >= 0 ? f.show : 'First name only';
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    feedbackSheet_().appendRow([Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), b.id, initials_(b.guestName), b.source, b.checkOut, rating, clip(f.liked), clip(f.better), consent, consent === 'Yes' ? show : '']);
    buildConsent_(found.d);
  } finally { lock.releaseLock(); }
  notifyOwnerFeedback_(b, rating, clip(f.liked), clip(f.better), consent);
  var links = AH.reviewLinks(found.d.settings || {}, b.source);
  return rating >= 4 && links.google ? 'We are so glad you enjoyed your stay. If you have a moment, a Google review helps other travellers find us: <a href="' + esc_(links.google) + '" target="_top">Rate us on Google</a>'
    : 'Your feedback has reached us. We read every response and will be in touch if there is anything we can put right.';
}
function notifyOwnerFeedback_(b, rating, liked, better, consent) {
  var stars = new Array(rating + 1).join('★') + new Array(6 - rating).join('☆');
  var html = table_([['Guest', esc_(b.guestName)], ['Channel', esc_(b.source)], ['Stay', esc_(b.checkIn + ' to ' + b.checkOut)], ['Rating', stars + ' (' + rating + '/5)'],
    ['Enjoyed', esc_(liked) || '—'], ['Could be better', esc_(better) || '—'], ['May share review', consent]]) + (rating <= 3 ? '<p style="color:#b3402f"><b>Low rating — worth a personal call today.</b></p>' : '');
  try { send_('Athulyam · new feedback ' + rating + '/5 from ' + String(b.guestName || '').split(' ')[0] + ' (' + b.source + ')', wrap_('New guest feedback', html)); } catch (e) { Logger.log('Owner email failed: ' + e); }
  whatsappOwner_('Athulyam: new feedback ' + rating + '/5 from ' + String(b.guestName || '').split(' ')[0] + ' (' + b.source + '). Share consent: ' + consent + '.' + (rating <= 3 ? ' Low rating - please call.' : ''));
}
/* Free WhatsApp alert to yourself via CallMeBot (personal use). Silent if not set up. Sends no phone numbers or comments. */
function whatsappOwner_(text) {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB.setup);
  if (!sh) return false;
  var phone = String(sh.getRange('B10').getValue()).replace(/\D/g, ''), key = String(sh.getRange('B11').getValue()).trim();
  if (phone.length < 10 || !key || /FILL IN/i.test(key)) return false;
  try {
    var r = UrlFetchApp.fetch('https://api.callmebot.com/whatsapp.php?phone=' + phone + '&text=' + encodeURIComponent(text) + '&apikey=' + encodeURIComponent(key), { muteHttpExceptions: true });
    return r.getResponseCode() === 200;
  } catch (e) { Logger.log('WhatsApp alert failed: ' + e); return false; }
}

/* ---------------- review request emails to guests (after check-out) ---------------- */
function sendReviewRequests_(d) {
  var st = d.settings || {};
  if (!st.autoReviewEmail) return 0;   // off by default from 1.6: review requests go by WhatsApp from the app
  var base = st.syncUrl || execUrl_(), today = todayIST_(), p = props_(), sent = 0;
  (d.bookings || []).forEach(function (b) {
    if (b.status !== 'Checked Out' || !b.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) return;
    if (b.checkOut < AH.addDays(today, -14) || p.getProperty('REVIEW_SENT_' + b.id)) return;
    if (MailApp.getRemainingDailyQuota() < 5) return;
    var fb = base && b.fbToken ? base + '?page=feedback&id=' + encodeURIComponent(b.id) + '&t=' + b.fbToken : '';
    MailApp.sendEmail({ to: b.email, subject: 'Thank you for staying at ' + (st.businessName || 'Athulyam Homes'), htmlBody: reviewEmailHtml_(b, st, fb), name: st.businessName || 'Athulyam Homes', replyTo: recipient_() });
    p.setProperty('REVIEW_SENT_' + b.id, today);
    sent++;
  });
  return sent;
}
function reviewEmailHtml_(b, st, fb) {
  var biz = st.businessName || 'Athulyam Homes', links = AH.reviewLinks(st, b.source), direct = b.source === 'Direct Booking' || !links.channel;
  function btn(label, url, primary) { return url ? '<p style="margin:10px 0"><a href="' + esc_(url) + '" style="display:inline-block;background:' + (primary ? '#1e3a2b' : '#ffffff') + ';color:' + (primary ? '#ffffff' : '#1e3a2b') + ';border:2px solid #1e3a2b;border-radius:10px;padding:12px 22px;text-decoration:none;font-weight:bold;font-size:15px">' + esc_(label) + '</a></p>' : ''; }
  var first = esc_(String(b.guestName || '').split(' ')[0]);
  return '<div style="font-family:Arial,sans-serif;max-width:560px;color:#1d241f"><div style="background:#1e3a2b;color:#fff;padding:14px 18px;border-bottom:3px solid #b8955a;font-size:20px">' + esc_(biz) + '</div><div style="padding:16px 18px;line-height:1.55">' +
    '<p>Namaste ' + first + ',</p><p>Thank you for staying with us. We hope your stay was pleasant and the hills treated you well.</p>' +
    '<p>Your review helps other travellers find us, and your feedback helps us look after you even better next time. It takes less than a minute:</p>' +
    btn('Rate us on Google', links.google, true) +
    (!direct ? btn('Rate us on ' + b.source, links.channel, false) + '<p style="font-size:12px;color:#68716a;margin-top:-4px">Only guests can review on ' + esc_(b.source) + ': open your ' + esc_(b.source) + ' app, go to this booking and tap Write a review.</p>' : '') +
    btn('Submit feedback', fb, false) +
    '<p>If anything disappointed you, please tell us through the feedback link or simply reply to this email. We read every message and will put it right.</p>' +
    (direct ? '<p>You are also welcome to reply on WhatsApp with a few words about your stay. If you are happy for us to share a screenshot of your message (first name only) on our Google, Instagram and booking pages, just tell us "Yes" in your reply.</p>' : '') +
    '<p>Warm regards,<br>' + esc_(biz) + '</p></div></div>';
}

/* Run this from the editor to check email works. It reports exactly what happened. */
function testEmail() {
  var to = recipient_(), quota = MailApp.getRemainingDailyQuota();
  var report = [];
  report.push('Sending to: ' + to);
  report.push('Emails left today (Google quota): ' + quota);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) report.push('PROBLEM: the address in Setup!B4 does not look like an email address.');
  var d = loadLatest_();
  report.push(d ? 'Phone data found (last sync ' + (props_().getProperty('LAST_SYNC') || '?') + '), so this sends today\'s daily summary.' : 'No phone data synced yet, so this sends a simple test email titled "Athulyam · test email".');
  try {
    if (quota < 1) throw new Error('Daily email quota used up. Try again tomorrow.');
    if (!d) send_('Athulyam · test email', wrap_('Test email', '<p>Email works. No data has been synced from the app yet.</p>'));
    else sendSummary_(d, todayIST_());
    report.push('RESULT: Google accepted the email. Check Inbox, Spam, and All Mail for a message from "Athulyam Homes".');
  } catch (err) {
    report.push('RESULT: FAILED — ' + (err && err.message || err));
  }
  var text = report.join('\n');
  Logger.log(text);
  try { SpreadsheetApp.getUi().alert(text); } catch (e) { /* editor run: see Execution log */ }
  return text;
}

/* ================= 1.9.1: Airbnb / Booking.com / MakeMyTrip calendars (iCal) =================
   Each room has one calendar link per platform, made here. Paste it into that platform's listing (Import calendar).
   The link shows every night the room is taken: bookings in the app (the 4BHK counts as all its rooms) and nights
   blocked on the other platforms. It shows dates only: no guest names, phones or amounts.
   The platform's own calendar link (Export calendar) is pasted into the app: More ▸ Platform calendars.
   It is read here every hour and at every sync. */
var OTA_ = [{ id: 'airbnb', name: 'Airbnb' }, { id: 'booking', name: 'Booking.com' }, { id: 'mmt', name: 'MakeMyTrip' }];
function icalKey_() {
  var p = props_(), k = p.getProperty('ICAL_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '').slice(0, 24); p.setProperty('ICAL_KEY', k); }
  return k;
}
/* Rooms taken together: a unit made of rooms (4BHK) blocks its rooms, and each room blocks the unit. */
function linked_(ids, st) {
  var rooms = (st && st.rooms) || [], out = ids.slice();
  rooms.forEach(function (r) {
    var inc = r.includes || [];
    if (!inc.length && /4\s*bhk/i.test(r.name)) inc = rooms.filter(function (o) { return o.id !== r.id && /deluxe\s*double|deluxe\s*king|family\s*suite/i.test(o.name); }).map(function (o) { return o.id; });
    if (ids.indexOf(r.id) >= 0) inc.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    if (inc.some(function (x) { return ids.indexOf(x) >= 0; }) && out.indexOf(r.id) < 0) out.push(r.id);
  });
  return out;
}
function isDay_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
/* Stored blocks from the platforms: { blocks: [{u, p, s, e}], status: { 'room|platform': {ok, at, n, error} } } */
function extLoad_() {
  var id = props_().getProperty('EXT_ID');
  if (id) { try { return JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()); } catch (e) { /* recreate */ } }
  return { blocks: [], status: {} };
}
function extSave_(x) {
  var p = props_(), id = p.getProperty('EXT_ID'), text = JSON.stringify(x);
  if (id) { try { DriveApp.getFileById(id).setContent(text); return; } catch (e) { /* recreate */ } }
  p.setProperty('EXT_ID', backupFolder_().createFile('athulyam-platform-calendars.json', text, MimeType.PLAIN_TEXT).getId());
}
function extForApp_() { var x = extLoad_(); return { key: icalKey_(), at: x.at || '', blocks: x.blocks || [], status: x.status || {} }; }
/* Read the platforms' calendar links (in the app: each room's links). A link that fails keeps its last good dates. */
function refreshCalendars_(d, hourly) {
  var st = (d && d.settings) || {}, jobs = [];
  (st.rooms || []).forEach(function (r) {
    if (r.active === false) return;
    OTA_.forEach(function (o) { var u = String(((r.ical || {})[o.id]) || '').trim(); if (/^https:\/\//i.test(u)) jobs.push({ room: r.id, p: o.id, url: u }); });
  });
  var old = extLoad_(), keep = {}, status = {}, blocks = [], now = new Date().toISOString();
  (old.blocks || []).forEach(function (b) { (keep[b.u + '|' + b.p] = keep[b.u + '|' + b.p] || []).push(b); });
  if (!jobs.length) { if ((old.blocks || []).length || Object.keys(old.status || {}).length) extSave_({ at: now, blocks: [], status: {} }); return; }
  if (!hourly && old.at && Date.now() - new Date(old.at).getTime() < 5 * 60000) return;   // read at most every 5 minutes from syncs
  var reqs = jobs.map(function (j) { return { url: j.url, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'AthulyamHomes-Calendar/1.9.1' } }; }), res;
  try { res = UrlFetchApp.fetchAll(reqs); }
  catch (fe) { res = reqs.map(function (q) { try { return UrlFetchApp.fetch(q.url, q); } catch (e1) { return null; } }); }   // one bad link must not stop the others
  var from = AH.addDays(todayIST_(), -2), to = AH.addDays(todayIST_(), 550);
  jobs.forEach(function (j, i) {
    var k = j.room + '|' + j.p, r = res[i], code = r ? r.getResponseCode() : 0, text = code === 200 ? r.getContentText() : '';
    if (code !== 200 || text.indexOf('BEGIN:VCALENDAR') < 0) {
      status[k] = { ok: false, at: now, error: code === 200 ? 'Not a calendar link' : code ? 'Error ' + code : 'Could not reach the link', n: (keep[k] || []).length, lastOk: ((old.status || {})[k] || {}).lastOk || '' };
      (keep[k] || []).forEach(function (b) { blocks.push(b); });
      return;
    }
    var ev = parseIcs_(text).filter(function (e) {
      if (e.e <= from || e.s > to) return false;
      /* Airbnb lists its availability rules (booking window, preparation time, advance notice) as "Not available".
         Those are not bookings: counting them would block the 4BHK and the other platforms for months. */
      if (j.p === 'airbnb' && /not available/i.test(e.sum)) return false;
      return true;
    });
    ev.forEach(function (e) { blocks.push({ u: j.room, p: j.p, s: e.s, e: e.e }); });
    status[k] = { ok: true, at: now, n: ev.length, lastOk: now };
  });
  extSave_({ at: now, blocks: blocks, status: status });
}
/* Minimal iCal reader: VEVENT start / end dates and summary. Dates only; a time is cut to its day (IST). */
function parseIcs_(text) {
  var lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/), out = [], cur = null;
  function day(v) {
    var m = String(v || '').match(/(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})(Z)?)?/);
    if (!m) return '';
    if (m[4] && m[8]) return Utilities.formatDate(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6], +m[7])), TZ, 'yyyy-MM-dd');
    return m[1] + '-' + m[2] + '-' + m[3];
  }
  lines.forEach(function (ln) {
    if (/^BEGIN:VEVENT/i.test(ln)) { cur = { s: '', e: '', sum: '', cancelled: false }; return; }
    if (!cur) return;
    if (/^END:VEVENT/i.test(ln)) {
      if (isDay_(cur.s) && !cur.cancelled) { if (!isDay_(cur.e) || cur.e <= cur.s) cur.e = AH.addDays(cur.s, 1); out.push(cur); }
      cur = null; return;
    }
    var i = ln.indexOf(':'); if (i < 0) return;
    var name = ln.slice(0, i).split(';')[0].toUpperCase(), val = ln.slice(i + 1);
    if (name === 'DTSTART') cur.s = day(val);
    else if (name === 'DTEND') cur.e = day(val);
    else if (name === 'SUMMARY') cur.sum = val;
    else if (name === 'STATUS' && /CANCELLED/i.test(val)) cur.cancelled = true;
  });
  return out;
}
/* The calendar link for one room and one platform: ?page=ical&u=<room>&p=<platform>&k=<key>&f=athulyam.ics */
function icalFeed_(prm) {
  var out = ContentService.createTextOutput();
  var d = loadLatest_() || {}, st = d.settings || {}, room = (st.rooms || []).filter(function (r) { return r.id === prm.u; })[0];
  if (!prm.k || prm.k !== props_().getProperty('ICAL_KEY') || !room) return out.setContent('Calendar not found. Copy the link again from the app: More > Platform calendars.');
  var today = todayIST_(), from = AH.addDays(today, -7), events = [];
  (d.bookings || []).forEach(function (b) {
    if (!AH.isActive(b) || !isDay_(b.checkIn) || !isDay_(b.checkOut) || b.checkOut <= from) return;
    if (linked_(AH.roomIds(b), st).indexOf(room.id) < 0) return;
    /* 2.2.3: a room booking the owner chose to "keep the 4BHK open" is not sent on the 4BHK's link */
    if (b.holdWhole === false && (room.includes || []).length && AH.roomIds(b).indexOf(room.id) < 0) return;
    events.push({ uid: b.id, s: b.checkIn, e: b.checkOut });
  });
  /* Nights blocked on other platforms. Leave out this room's own blocks from the platform reading this link
     (it already has them; sending them back would keep them blocked after a cancellation). */
  var cleared = (st.extCleared || []).map(function (c) { return c.k; });
  (extLoad_().blocks || []).forEach(function (x, i) {
    if (x.e <= from || (x.u === room.id && x.p === prm.p)) return;
    /* 2.2.3: blocks the owner cleared in the app, and a room's platform stay that a keep-open booking covers, are not sent */
    if (cleared.indexOf([x.p, x.u, x.s, x.e].join('|')) >= 0) return;
    if ((room.includes || []).length && x.u !== room.id && (d.bookings || []).some(function (b) { return b.holdWhole === false && AH.isActive(b) && AH.roomIds(b).indexOf(x.u) >= 0 && b.checkIn <= x.s && x.e <= b.checkOut; })) return;
    if (linked_([x.u], st).indexOf(room.id) < 0) return;
    events.push({ uid: 'ota-' + x.p + '-' + x.u + '-' + x.s + '-' + x.e, s: x.s, e: x.e });
  });
  var seen = {}, stamp = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Athulyam Homes//Guest Manager 1.9.1//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  events.forEach(function (ev) {
    var k = ev.s + '|' + ev.e; if (seen[k]) return; seen[k] = 1;
    ics.push('BEGIN:VEVENT', 'UID:' + ev.uid.replace(/[^\w.-]/g, '') + '@athulyamhomes.in', 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + ev.s.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + ev.e.replace(/-/g, ''), 'SUMMARY:Not available', 'END:VEVENT');
  });
  ics.push('END:VCALENDAR');
  return out.setMimeType(ContentService.MimeType.ICAL).setContent(ics.join('\r\n') + '\r\n');
}
/* Run from the editor to see what each platform link returned. */
function testCalendars() {
  var d = loadLatest_();
  if (!d) { Logger.log('Sync once from the phone first.'); return; }
  refreshCalendars_(d, true);
  var x = extLoad_(), lines = [];
  Object.keys(x.status || {}).forEach(function (k) { var s = x.status[k]; lines.push(k + ': ' + (s.ok ? 'OK, ' + s.n + ' blocked stays' : 'FAILED ' + s.error)); });
  var text = lines.length ? lines.join('\n') : 'No platform calendar links saved in the app yet (More > Platform calendars).';
  Logger.log(text);
  try { SpreadsheetApp.getUi().alert(text); } catch (e) { /* editor run */ }
  return text;
}


/* ---------------- 2.0.6: guest QR page feed ----------------
   Returns only what is printed on the guest card (Wi-Fi, timings, contact, rules, menu). Never bookings or guests. */
function guestFeed_(c, t) {
  try {
    c = String(c || ''); if (!/^gp-[\w-]{1,40}$/.test(c)) return { ok: false, error: 'Unknown card' };
    var d = loadLatest_() || {}, s = d.settings || {};
    var g = (s.guestPages || []).filter(function (x) { return x && x.id === c; })[0];
    if (!g) return { ok: false, error: 'Unknown card' };
    function clean(o) { Object.keys(o).forEach(function (k) { if (o[k] === '' || o[k] == null || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; }); return o; }
    if (t === 'menu') {
      var list = (s.menu && s.menu.length) ? s.menu : ((typeof AH !== 'undefined' && AH.MENU_DEFAULT) || []);
      var cats = [], idx = {};
      list.forEach(function (m) { if (!m || m.hidden) return; var k = m.cat || 'Menu'; if (idx[k] === undefined) { idx[k] = cats.length; cats.push([k, []]); } cats[idx[k]][1].push([String(m.name || ''), Number(m.price) || 0]); });
      return { ok: true, d: clean({ v: 1, t: 'menu', n: g.name, ph: g.phone, g: g.menuNote, c: cats }) };
    }
    return { ok: true, d: clean({ v: 1, n: g.name, w: g.welcome, ws: g.wifiName, wp: g.wifiPass, ci: g.checkIn, co: g.checkOut, b: g.breakfast, ph: g.phone,
      r: String(g.rules || '').split('\n').map(function (x) { return x.replace(/^\s*[-•*\d.)]+\s*/, '').trim(); }).filter(Boolean), x: g.note, m: g.map, rv: g.review }) };
  } catch (err) { return { ok: false, error: 'Could not read the card' }; }
}

/* ================= 2.5.0: staff & partner sign-in (email code) =================
   You add people in the app: More ▸ Staff & partner logins (name, email, Staff or Partner, which property).
   They open the sign-in link you share, type their email and get a 6-digit code by email (10 minutes, 5 tries).
   Their phone then gets its own sign-in (30 days). This script decides what each sign-in receives and may change:
     Staff   — own property only; guests staying now or arriving in the next 7 days; ID numbers and ID photos only
               while the guest is staying; can add / edit those bookings, food and services, and ADD a payment.
               Cannot cancel a booking, cancel or change a payment, see expenses, reports, queries or settings.
     Partner — everything of their property (bookings, payments, expenses, queries, reports, cash close,
               housekeeping). Settings, staff, laundry, pricing and other properties stay with the owner.
   The owner's phone keeps using the Sync key (full access). Switching a person off in the app signs them out
   at their next sync. Sign-ins, codes asked and refused changes are written to the "Access log" tab. */
var SESSION_DAYS = 30, STAFF_AHEAD_DAYS = 7, OTP_MINUTES = 10;
var ID_FIELDS_ = ['idNumber', 'passportNo', 'visaNo', 'address', 'dob', 'formCRef'];
function sha_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function normEmail_(e) { return String(e || '').trim().toLowerCase(); }
function usersOf_(st) { return st && Array.isArray(st.users) ? st.users : []; }
function liveUser_(st, u) { return !!u && u.active !== false && (u.role === 'staff' || u.role === 'partner'); }
function userByEmail_(st, e) { e = normEmail_(e); return usersOf_(st).filter(function (u) { return liveUser_(st, u) && normEmail_(u.email) === e; })[0] || null; }
function propIds_(st) { return ((st && st.properties) || []).map(function (p) { return p.id; }); }
function mainPid_(st) { var p = ((st && st.properties) || [])[0]; return p ? p.id : ''; }
function roomPid_(st, r) { if (typeof r === 'string') r = ((st && st.rooms) || []).filter(function (x) { return x.id === r; })[0]; return r && propIds_(st).indexOf(r.propertyId) >= 0 ? r.propertyId : mainPid_(st); }
function userPids_(st, u) { var ok = propIds_(st); return (u.pids || []).filter(function (p) { return ok.indexOf(p) >= 0; }); }
function meOf_(st, u) { return { id: u.id, name: u.name || '', email: normEmail_(u.email), role: u.role, pids: userPids_(st, u) }; }

function logAccess_(who, event, detail) {
  try {
    var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Access log');
    if (!sh) { sh = ss.insertSheet('Access log'); sh.getRange(1, 1, 1, 4).setValues([['When (IST)', 'Who', 'What', 'Detail']]).setFontWeight('bold').setBackground('#1e3a2b').setFontColor('#ffffff'); sh.setFrozenRows(1); }
    sh.appendRow([Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), String(who || ''), String(event || ''), String(detail || '').slice(0, 500)]);
    var n = sh.getLastRow(); if (n > 3000) sh.deleteRows(2, n - 2500);
  } catch (e) { Logger.log('Access log: ' + e); }
}

/* Step 1: email → code. The answer is the same whether or not the email is listed (no guessing who has access). */
function otpRequest_(body) {
  var email = normEmail_(body.email);
  if (!validEmail_(email)) return { ok: false, error: 'Enter a valid email address.' };
  var c = CacheService.getScriptCache(), nk = 'OTPN_' + sha_(email), n = Number(c.get(nk) || 0);
  if (n >= 5) return { ok: false, error: 'Too many codes asked for this email. Try again in an hour.' };
  c.put(nk, String(n + 1), 3600);
  var d = loadLatest_() || {}, st = d.settings || {}, u = userByEmail_(st, email);
  var generic = { ok: true, msg: 'If this email has access, a 6-digit code is on its way. Check Inbox and Spam. It works for ' + OTP_MINUTES + ' minutes.' };
  if (!u) { logAccess_(email, 'Code asked', 'Not a listed person — no code sent'); return generic; }
  if (MailApp.getRemainingDailyQuota() < 1) return { ok: false, error: 'Google’s email limit for today is used up. Ask the owner to try tomorrow.' };
  var hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), code = String(parseInt(hex.slice(0, 12), 16) % 1000000);
  while (code.length < 6) code = '0' + code;
  c.put('OTP_' + sha_(email), JSON.stringify({ h: sha_(email + '|' + code), t: 0 }), OTP_MINUTES * 60);
  var biz = st.businessName || 'Athulyam Homes';
  MailApp.sendEmail({ to: email, name: biz, subject: biz + ' sign-in code: ' + code,
    htmlBody: '<div style="font-family:Arial,sans-serif;max-width:480px;color:#1d241f"><div style="background:#1e3a2b;color:#fff;padding:12px 16px;border-bottom:3px solid #b8955a;font-size:18px">' + esc_(biz) + '</div>' +
      '<div style="padding:16px"><p>Namaste ' + esc_(String(u.name || '').split(' ')[0]) + ',</p><p>Your code to sign in to the ' + esc_(biz) + ' Guest Manager:</p>' +
      '<p style="font-size:30px;letter-spacing:8px;font-weight:bold;color:#1e3a2b">' + code + '</p><p>It works for ' + OTP_MINUTES + ' minutes. Do not share it with anyone.</p>' +
      '<p style="font-size:12px;color:#68716a">If you did not ask for this code, ignore this email.</p></div></div>' });
  logAccess_(email, 'Code sent', u.role);
  return generic;
}
/* Step 2: code → this phone's own sign-in. */
function otpVerify_(body) {
  var email = normEmail_(body.email), code = String(body.code || '').replace(/\D/g, '');
  var c = CacheService.getScriptCache(), k = 'OTP_' + sha_(email), o = JSON.parse(c.get(k) || 'null');
  if (!o) return { ok: false, error: 'This code has expired. Ask for a new one.' };
  if (o.h !== sha_(email + '|' + code)) {
    o.t++;
    if (o.t >= 5) { c.remove(k); logAccess_(email, 'Sign-in refused', 'Wrong code 5 times'); return { ok: false, error: 'Wrong code 5 times. Ask for a new code.' }; }
    c.put(k, JSON.stringify(o), OTP_MINUTES * 60);
    return { ok: false, error: 'Wrong code. ' + (5 - o.t) + ' tr' + (5 - o.t === 1 ? 'y' : 'ies') + ' left.' };
  }
  c.remove(k);
  var d = loadLatest_() || {}, st = d.settings || {}, u = userByEmail_(st, email);
  if (!u) return { ok: false, error: 'This email has no access. Ask the owner.' };
  if (!userPids_(st, u).length) return { ok: false, error: 'No property is assigned to you yet. Ask the owner.' };
  var tok = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''), exp = Date.now() + SESSION_DAYS * 864e5;
  props_().setProperty('SES_' + sha_(tok), JSON.stringify({ u: u.id, sv: Number(u.sv) || 0, exp: exp, at: new Date().toISOString() }));
  pruneSessions_();
  logAccess_(email, 'Signed in', u.role + ' · ' + userPids_(st, u).join(', '));
  return { ok: true, session: tok, exp: new Date(exp).toISOString(), me: meOf_(st, u) };
}
function pruneSessions_() {
  var p = props_(), all = p.getProperties(), now = Date.now();
  Object.keys(all).forEach(function (k) { if (k.indexOf('SES_') !== 0) return; try { if (JSON.parse(all[k]).exp < now) p.deleteProperty(k); } catch (e) { p.deleteProperty(k); } });
}
/* The person behind a phone's sign-in, checked against the latest list (switched off, removed or "sign out all
   phones" = refused). Returns { u, c (what they may see), d (stored copy) } or null. */
function sessionUser_(tok, d) {
  if (!/^[0-9a-f]{64}$/.test(String(tok || ''))) return null;
  var p = props_(), key = 'SES_' + sha_(tok), raw = p.getProperty(key);
  if (!raw) return null;
  var s; try { s = JSON.parse(raw); } catch (e) { p.deleteProperty(key); return null; }
  if (s.exp < Date.now()) { p.deleteProperty(key); return null; }
  d = d || loadLatest_() || {};
  var st = d.settings || {}, u = usersOf_(st).filter(function (x) { return x.id === s.u; })[0];
  if (!liveUser_(st, u) || (Number(u.sv) || 0) !== s.sv || !userPids_(st, u).length) { p.deleteProperty(key); logAccess_(u ? u.email : s.u, 'Signed out', 'Access removed or changed by the owner'); return null; }
  return { u: u, c: scopeCtx_(st, u), d: d, key: key };
}
function endSession_(tok) { if (/^[0-9a-f]{64}$/.test(String(tok || ''))) props_().deleteProperty('SES_' + sha_(tok)); }
function scopeCtx_(st, u) {
  var pids = userPids_(st, u), rooms = {};
  (st.rooms || []).forEach(function (r) { if (pids.indexOf(roomPid_(st, r)) >= 0) rooms[r.id] = 1; });
  return { role: u.role, who: normEmail_(u.email) || u.name, pids: pids, rooms: rooms, today: todayIST_(), st: st };
}
/* A booking belongs to the property of its rooms; a booking with no room yet is the owner's. */
function bkIn_(c, b) { var ids = AH.roomIds(b || {}).filter(Boolean); return ids.length > 0 && ids.every(function (id) { return c.rooms[id]; }); }
/* Staff see: checked-in guests, guests leaving today, and stays arriving within the next 7 days. Never cancelled ones. */
function bkWindow_(c, b) {
  if (!b || b.status === 'Cancelled') return false;
  if (b.status === 'Checked In') return true;
  var t = c.today;
  if (b.status === 'Checked Out') return String(b.checkOut || '') >= t;
  return String(b.checkOut || '') >= t && String(b.checkIn || '') <= AH.addDays(t, STAFF_AHEAD_DAYS);
}
/* ID numbers and ID photos reach a staff phone only while the guest is staying (arrival day to departure day). */
function idOpen_(c, b) { return b.status === 'Checked In' || (b.status === 'Confirmed' && String(b.checkIn || '') <= c.today && String(b.checkOut || '') >= c.today); }
function bkSees_(c, b) { return bkIn_(c, b) && (c.role === 'partner' || bkWindow_(c, b)); }
function expPid_(st, e) { return e && propIds_(st).indexOf(e.propertyId) >= 0 ? e.propertyId : mainPid_(st); }
function qIn_(c, q) { return !!(q && q.roomId && c.rooms[q.roomId]); }
function hideIds_(b) {
  b = JSON.parse(JSON.stringify(b));
  b.idValue = ''; b._idHidden = true;
  (b.guests || []).forEach(function (g) {
    ID_FIELDS_.forEach(function (f) { if (g[f]) g[f] = ''; });
    (g.docs || []).forEach(function (x) { delete x.driveId; delete x.driveUrl; delete x.refUrl; delete x.refDriveId; x.hidden = true; });
  });
  (b.billDocs || []).forEach(function (x) { delete x.driveId; delete x.driveUrl; });
  return b;
}
/* A staff phone sends back blank ID fields for guests whose IDs it never received: keep the stored values. */
function keepHiddenIds_(inc, cur) {
  delete inc._idHidden;
  if (!cur) return;
  if (!inc.idValue && cur.idValue) inc.idValue = cur.idValue;
  var cg = {}; (cur.guests || []).forEach(function (g) { cg[g.id] = g; });
  (inc.guests || []).forEach(function (g) {
    var o = cg[g.id]; if (!o) return;
    ID_FIELDS_.forEach(function (f) { if (!g[f] && o[f]) g[f] = o[f]; });
    var od = {}; (o.docs || []).forEach(function (x) { od[x.id] = x; });
    (g.docs || []).forEach(function (x) { var y = od[x.id]; delete x.hidden; if (y) ['driveId', 'driveUrl', 'refUrl', 'refDriveId'].forEach(function (f) { if (!x[f] && y[f]) x[f] = y[f]; }); });
  });
}
function sameRec_(a, b) { var f = function (r) { return JSON.stringify(r, function (k, v) { return k === 'updatedAt' || k === '_srv' || k === 'local' ? undefined : v; }); }; return f(a) === f(b); }

/* What a staff / partner phone may change. Refused changes are dropped (the phone gets the stored copy back). */
function guardIncoming_(c, d, stored, now) {
  var st = stored.settings || {}, refused = [], out = { bookings: [], payments: [], expenses: [], queries: [], deleted: {}, settings: {} };
  var cur = {}; ['bookings', 'payments', 'expenses', 'queries'].forEach(function (k) { (stored[k] || []).forEach(function (r) { if (r && r.id) cur[k + ':' + r.id] = r; }); });
  function no(k, r, why) { refused.push({ coll: k, id: r.id, why: why }); logAccess_(c.who, 'Change refused', k + ' ' + (r.no || r.guestName || r.id) + ': ' + why); }
  var incB = {};
  (d.bookings || []).forEach(function (b) {
    if (!b || !b.id) return;
    var o = cur['bookings:' + b.id];
    if (o && !bkSees_(c, o)) return no('bookings', b, c.role === 'staff' ? 'Only guests staying now or arriving in the next ' + STAFF_AHEAD_DAYS + ' days can be changed.' : 'This booking is not at your property.');
    if (!bkIn_(c, b)) return no('bookings', b, 'Pick a room at your property.');
    if (c.role === 'staff') {
      if (b.status === 'Cancelled' && (!o || o.status !== 'Cancelled')) return no('bookings', b, 'Only the owner or partner can cancel a booking.');
      keepHiddenIds_(b, o);
    } else delete b._idHidden;
    incB[b.id] = b; out.bookings.push(b);
  });
  function bkOf(id) { return incB[id] || cur['bookings:' + id]; }
  (d.payments || []).forEach(function (p) {
    if (!p || !p.id) return;
    var o = cur['payments:' + p.id], b = bkOf(p.bookingId);
    if (!b || !bkSees_(c, b)) return no('payments', p, 'This payment is not for one of your guests.');
    if (c.role === 'staff') {
      if (o) { if (!sameRec_(o, p)) return no('payments', p, 'Only the owner or partner can change or cancel a payment.'); return; }
      if (p.type === 'refund' || p.reversalOf || p.cancelled || !(Number(p.amount) > 0)) return no('payments', p, 'Staff can only add a payment received.');
    }
    out.payments.push(p);
  });
  (d.expenses || []).forEach(function (e) {
    if (!e || !e.id) return;
    if (c.role === 'staff') return no('expenses', e, 'Staff cannot add expenses.');
    var o = cur['expenses:' + e.id];
    if (o && c.pids.indexOf(expPid_(st, o)) < 0) return no('expenses', e, 'This expense is not at your property.');
    if (propIds_(st).indexOf(e.propertyId) < 0) e.propertyId = c.pids[0];
    if (c.pids.indexOf(e.propertyId) < 0) return no('expenses', e, 'Pick your property for this expense.');
    out.expenses.push(e);
  });
  (d.queries || []).forEach(function (q) {
    if (!q || !q.id) return;
    if (c.role === 'staff') return no('queries', q, 'Staff cannot change queries.');
    var o = cur['queries:' + q.id];
    if ((o && !qIn_(c, o)) || !qIn_(c, q)) return no('queries', q, 'Pick a room at your property for this query.');
    out.queries.push(q);
  });
  /* deletions: partners only, and only of their own property's records */
  if (c.role === 'partner') Object.keys(d.deleted || {}).forEach(function (id) {
    var ok = (cur['bookings:' + id] && bkIn_(c, cur['bookings:' + id])) || (cur['expenses:' + id] && c.pids.indexOf(expPid_(st, cur['expenses:' + id])) >= 0) ||
      (cur['queries:' + id] && qIn_(c, cur['queries:' + id])) || (cur['payments:' + id] && bkIn_(c, bkOf(cur['payments:' + id].bookingId) || {}));
    if (ok) out.deleted[id] = d.deleted[id];
  });
  /* settings: partners may change their own property's cash close and housekeeping; nothing else */
  if (c.role === 'partner' && d.settings && Object.keys(d.settings).length) {
    var ns = JSON.parse(JSON.stringify(st)), changed = false, is = d.settings;
    var mine = function (x) { return x && c.pids.indexOf(x.pid) >= 0; };
    var keep = (ns.cashCloses || []).filter(function (x) { return !mine(x); }), have = {};
    (ns.cashCloses || []).filter(mine).forEach(function (x) { have[x.pid + '|' + x.date] = x; });
    var mineNew = (is.cashCloses || []).filter(mine).map(function (x) { var o = have[x.pid + '|' + x.date]; if (!o || String(x.at || '') > String(o.at || '')) { if (!o || !sameRec_(o, x)) changed = true; return x; } return o; });
    Object.keys(have).forEach(function (k) { if (!mineNew.some(function (x) { return x.pid + '|' + x.date === k; })) mineNew.push(have[k]); });
    ns.cashCloses = keep.concat(mineNew).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var ir = {}; (is.rooms || []).forEach(function (r) { ir[r.id] = r; });
    (ns.rooms || []).forEach(function (r) {
      var x = ir[r.id]; if (!x || !c.rooms[r.id] || String(x.hkAt || '') <= String(r.hkAt || '')) return;
      r.hk = x.hk; r.clean = x.clean; r.hkAt = x.hkAt; changed = true;
    });
    if (changed) { ns.settingsAt = now; out.settings = ns; }
  }
  return { d: out, refused: refused };
}
/* What a staff / partner phone receives. */
function scopeSettings_(c, st) {
  var s = JSON.parse(JSON.stringify(st || {}));
  ['users', 'pinHash', 'pinSalt', 'syncToken', 'syncUrl', 'reminders', 'email', 'dynLog', 'dynRules', 'dynHolidays', 'dynRackDrop', 'dynRackSeeded'].forEach(function (k) { delete s[k]; });
  Object.keys(s).forEach(function (k) { if (/^(laundry|linen)/.test(k)) delete s[k]; });
  s.properties = (s.properties || []).filter(function (p) { return c.pids.indexOf(p.id) >= 0; });
  s.rooms = (s.rooms || []).filter(function (r) { return c.rooms[r.id]; });
  ['dynPrices', 'dynRack'].forEach(function (k) { if (s[k] && typeof s[k] === 'object') Object.keys(s[k]).forEach(function (id) { if (!c.rooms[id]) delete s[k][id]; }); });
  if (c.role === 'partner') {
    var staffIds = {};
    s.staff = (s.staff || []).filter(function (x) { var pid = propIds_(st).indexOf(x.propertyId) >= 0 ? x.propertyId : mainPid_(st); if (c.pids.indexOf(pid) >= 0) { staffIds[x.id] = 1; return true; } return false; });
    ['staffLeaves', 'staffPayments', 'staffAdvances'].forEach(function (k) { s[k] = (s[k] || []).filter(function (x) { return staffIds[x.staffId]; }); });
    s.cashCloses = (s.cashCloses || []).filter(function (x) { return c.pids.indexOf(x.pid) >= 0; });
  } else {
    ['staff', 'staffLeaves', 'staffPayments', 'staffAdvances', 'cashCloses', 'guestPages', 'extCleared'].forEach(function (k) { delete s[k]; });
    s.rooms.forEach(function (r) { delete r.ical; });
  }
  return s;
}
function scopeOut_(c, m, delta, since, folders) {
  var newer = function (arr) { return delta ? arr.filter(function (r) { return String(r._srv || '') > since; }) : arr; };
  var bk = (m.bookings || []).filter(function (b) { return bkSees_(c, b); }), ids = {};
  bk.forEach(function (b) { ids[b.id] = 1; });
  var bOut = newer(bk).map(function (b) { return c.role === 'staff' && !idOpen_(c, b) ? hideIds_(b) : b; });
  var fOut = {}; if (c.role === 'partner') Object.keys(folders || {}).forEach(function (id) { if (ids[id]) fOut[id] = folders[id]; });
  var setOut = !delta || String(props_().getProperty('SETTINGS_SRV') || '') > since ? scopeSettings_(c, m.settings) : {};
  return { settings: setOut, bookings: bOut, folders: fOut,
    payments: newer((m.payments || []).filter(function (p) { return ids[p.bookingId]; })),
    expenses: c.role === 'partner' ? newer((m.expenses || []).filter(function (e) { return c.pids.indexOf(expPid_(m.settings || {}, e)) >= 0; })) : [],
    queries: c.role === 'partner' ? newer((m.queries || []).filter(function (q) { return qIn_(c, q); })) : [],
    deleted: m.deleted || {} };
}
function extScoped_(c) {
  var x = extForApp_();
  return { key: c.role === 'partner' ? x.key : '', at: x.at, blocks: (x.blocks || []).filter(function (b) { return c.rooms[b.u]; }), status: {} };
}
/* PDFs and ID uploads from a staff / partner phone: only for their own guests (staff: the 7-day window). */
function guardBooking_(who, bookingId) {
  var b = ((who.d.bookings) || []).filter(function (x) { return x.id === bookingId; })[0];
  if (b && !bkSees_(who.c, b)) { logAccess_(who.c.who, 'Refused', 'Document for ' + (b.no || b.id)); return { ok: false, error: 'This guest is not one of yours.' }; }
  return null;
}
