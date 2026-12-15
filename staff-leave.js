/* Athulyam Homes Guest Manager — Staff & leave screens.
   Staff and leave entries are kept in Settings (settings.staff, settings.staffLeaves), so they are saved on the
   phone, go into backups and sync to the Sheet with the rest of Settings (no Code.gs change needed).
   Rules live in leave-logic.js (AHLeave). Leave is never deleted: it is cancelled and stays visible.
   Version 2.1.3: salary page, salary payments and advances (settings.staffPayments, settings.staffAdvances). Each payment or advance also
   adds an expense (category Staff salary); cancelling adds a negative reversal expense — nothing is deleted. */
(function () {
  'use strict';
  var H = window.AHApp && window.AHApp.ext, L = window.AHLeave;
  if (!H || !L) return;
  var routes = H.routes, esc = H.esc, field = H.field, options = H.options, tile = H.tile, empty = H.empty, inr = H.inr;
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function S() { var s = H.S(); if (!Array.isArray(s.staff)) s.staff = []; if (!Array.isArray(s.staffLeaves)) s.staffLeaves = []; if (!Array.isArray(s.staffPayments)) s.staffPayments = []; if (!Array.isArray(s.staffAdvances)) s.staffAdvances = []; return s; }
  function staffList() { return S().staff.map(L.cleanStaff); }
  function staffById(id) { return staffList().filter(function (x) { return x.id === id; })[0]; }
  function leaves() { return S().staffLeaves; }
  function pays() { return S().staffPayments; }
  function advs() { return S().staffAdvances; }
  function sal(st, ym) { return L.monthSalary(st, leaves(), advs(), pays(), ym); }
  function leaveText(st) {
    var t = st.leavePeriod === 'accrual' ? D(st.paidLeave) + ' paid leave a year (' + L.fmtDays(Math.round(st.paidLeave / 12 * 100) / 100) + ' earned each month, carried forward)' : D(st.paidLeave) + ' paid leave per ' + (st.leavePeriod === 'month' ? 'month' : 'year (April–March)');
    var pe = L.probationEnd(st); if (pe) t += ' · probation ' + st.probationMonths + ' months, till ' + H.fmtDate(pe);
    if (st.weekOff >= 0) t += ' · weekly off ' + L.WEEKDAYS[st.weekOff];
    return t;
  }
  function periodName(st, p) { return st.leavePeriod === 'month' ? H.fmtMonth(p) : 'FY ' + p; }
  function rangeText(l) { return l.half ? H.fmtDate(l.from) + ' · half day' : l.from === l.to ? H.fmtDate(l.from) : H.fmtShort(l.from) + ' → ' + H.fmtDate(l.to); }
  var D = L.fmtDays, calMonth = '', pageMonth = {};
  /* 2.4.0: each staff member works at one property; lists follow the property switch at the top. */
  var PR = window.AHPropRules;
  function multi() { return !!(PR && H.props && H.props().length > 1); }
  function pidOf(st) { return PR ? PR.staffPid(S(), st) : ''; }
  function cur() { return H.curProp ? H.curProp() : ''; }
  function inCur(st) { return !cur() || pidOf(st) === cur(); }
  function pname(id) { return PR ? PR.label(S(), id) : ''; }

  /* small styles for the leave colours (theme colours, work in dark mode: green = paid, gold = half day, red = unpaid) */
  if (!document.getElementById('lv-css')) {
    var css = document.createElement('style'); css.id = 'lv-css';
    css.textContent = '.lv-p{background:var(--ok-soft,#e2efe5);color:var(--ok,#2c6a44)}.lv-u{background:var(--red-soft,#f8e4df);color:var(--red,#b1402f)}.lv-h{background:var(--gold-soft,#f1e6d0);color:var(--gold,#b48e52)}' +
      '.cal td.lv-p,.cal td.lv-u,.cal td.lv-h{font-size:11px;text-align:center;font-weight:600}.lg.lv-p,.lg.lv-u,.lg.lv-h{display:inline-block}' +
      '.lvrow{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.lvrow .lvx{text-decoration:line-through;opacity:.55}' +
      '.lvtag{display:inline-block;font-size:12px;padding:1px 8px;border-radius:10px;margin:2px 4px 0 0}';
    document.head.appendChild(css);
  }

  /* ---------- Staff list ---------- */
  routes.staff = function () {
    var t = H.today(), ym = t.slice(0, 7), all = staffList().filter(inCur), act = all.filter(function (x) { return x.active; }), old = all.filter(function (x) { return !x.active; });
    var off = L.onDate(act, leaves(), t), offN = Object.keys(off).length;
    var unpaidM = 0, cutM = 0;
    var cardOf = function (st) {
      var b = L.balance(st, leaves(), L.periodOf(st, t), ym), m = L.monthSummary(st, leaves(), ym), pe = L.probationEnd(st);
      unpaidM += m.unpaid; cutM += m.deduction;
      return '<a class="card bk" href="#/staffp/' + st.id + '"><div class="bk-top"><b>' + esc(st.name) + '</b>' + (off[st.id] ? '<span class="st lv-' + (off[st.id].unpaid ? 'u' : 'p') + '">On leave today</span>' : '') + '</div>' +
        '<div class="bk-mid">' + esc(st.role || 'Staff') + (st.salary ? ' · salary ' + inr(st.salary) : '') + (st.leavePeriod === 'accrual' ? ' · ' + D(st.paidLeave) + '/year' : '') + '</div>' +
        '<div class="bk-bot"><span>Paid left <b>' + D(b.paidLeft) + '</b></span><span>Used ' + D(b.paidUsed) + '</span><span class="' + (m.unpaid ? 'due' : '') + '">Unpaid ' + H.fmtMonth(ym).slice(0, 3) + ' <b>' + D(m.unpaid) + '</b>' + '</span></div>' +
        (pe && t < pe ? '<div class="flag">On probation till ' + H.fmtDate(pe) + ' — no paid leave, leave is unpaid</div>' : b.paidLeft === 0 && st.paidLeave > 0 ? '<div class="flag fl-overdue">Paid leave used up — further leave is unpaid</div>' : '') +
        (multi() && st.propAuto ? '<div class="flag">Put under ' + esc(pname(pidOf(st))) + ' by the update — tap Edit to confirm the property</div>' : '') + '</a>';
    };
    var cards = multi() && !cur() ? H.props().map(function (p) {
      var mine = act.filter(function (st) { return pidOf(st) === p.id; });
      return '<h2>' + esc(p.short || p.name) + ' <small>' + mine.length + ' staff</small></h2>' + (mine.length ? mine.map(cardOf).join('') : '<p class="small">No staff here yet.</p>');
    }).join('') : act.map(cardOf).join('');
    var html = '<div class="actions"><a class="btn primary" href="#/staffedit/new">+ Add staff</a><a class="btn" href="#/staffcal">Leave calendar</a><a class="btn" href="#/salary">Salary</a></div>' +
      (act.length ? '<div class="tiles">' + tile('On leave today', String(offN), offN ? Object.keys(off).map(function (id) { return esc(staffById(id).name); }).join(', ') : 'Everyone in') +
        tile('Unpaid days · ' + H.fmtMonth(ym), D(unpaidM), cutM ? 'Salary cut ' + inr(cutM) : '') + '</div>' + cards
        : empty('No staff added yet.', '<a class="btn" href="#/staffedit/new">Add staff</a>')) +
      (old.length ? '<h2>Not working here now</h2>' + old.map(function (st) { return '<a class="card navrow" href="#/staffp/' + st.id + '"><b>' + esc(st.name) + '</b> <small>' + esc(st.role) + '</small></a>'; }).join('') : '') +
      '<p class="small">Paid leave is used first, in date order. Once the paid leave earned so far is used up, every further leave day is unpaid. New joiners have no paid leave during probation. A weekly off day is never counted as leave.</p>';
    return { title: 'Staff & leave', tab: 'more', back: '#/more', html: html };
  };

  /* ---------- Add / edit staff ---------- */
  routes.staffedit = function (id) {
    var isNew = !id || id === 'new', raw = isNew ? { paidLeave: 30, leavePeriod: 'accrual', probationMonths: 3, weekOff: -1, active: true, propertyId: cur() || (PR ? PR.mainPid(S()) : '') } : S().staff.filter(function (x) { return x.id === id; })[0];
    if (!raw) return { title: 'Not found', back: '#/staff', html: empty('Staff member not found.') };
    var st = isNew ? raw : L.cleanStaff(raw), hasLeave = !isNew && leaves().some(function (l) { return l.staffId === id; });
    var html = '<form id="sf" class="card" novalidate><h3>' + (isNew ? 'Add staff' : 'Edit ' + esc(st.name)) + '</h3>' +
      field('Name', '<input name="name" value="' + esc(st.name || '') + '" autocomplete="off">') +
      (multi() ? field('Works at', '<select name="propertyId">' + options(H.props().map(function (p) { return { id: p.id, name: p.short || p.name }; }), isNew ? raw.propertyId : pidOf(st)) + '</select>', '', st.propAuto ? 'Set by the update — check and save' : 'One property per person') : '') +
      '<div class="two">' + field('Work', '<input name="role" value="' + esc(st.role || '') + '" placeholder="e.g. Housekeeping, Cook">') +
      field('Mobile', '<input name="phone" type="tel" inputmode="tel" value="' + esc(st.phone || '') + '">') + '</div>' +
      '<div class="two">' + field('Paid leave days', '<input name="paidLeave" type="number" inputmode="decimal" min="0" step="0.5" value="' + esc(st.paidLeave === '' ? '' : st.paidLeave) + '">', '', '30 a year = 2.5 earned each month') +
      field('How it works', '<select name="leavePeriod">' + options([{ id: 'accrual', name: 'Earned monthly, carry forward' }, { id: 'year', name: 'Full year at once (Apr–Mar)' }, { id: 'month', name: 'Monthly, no carry forward' }], st.leavePeriod) + '</select>') + '</div>' +
      '<div class="two">' + field('Monthly salary ₹', '<input name="salary" type="number" inputmode="decimal" min="0" step="any" value="' + esc(st.salary || '') + '">', '', 'Used for the salary page and the cut for unpaid days') +
      field('Joined on', '<input name="joinDate" type="date" value="' + esc(st.joinDate || '') + '">', '', 'Needed for probation and part-month salary') + '</div>' +
      '<div class="two">' + field('Probation (months)', '<input name="probationMonths" type="number" inputmode="numeric" min="0" max="12" step="1" value="' + esc(st.probationMonths == null ? 0 : st.probationMonths) + '">', '', 'No paid leave in this time. 0 = none') +
      field('Weekly off', '<select name="weekOff">' + options([{ id: '-1', name: 'No weekly off' }].concat(L.WEEKDAYS.map(function (n, i) { return { id: String(i), name: n }; })), String(st.weekOff == null ? -1 : st.weekOff)) + '</select>', '', 'Never counted as leave') + '</div>' +
      field('Note', '<input name="note" value="' + esc(st.note || '') + '">') +
      (isNew ? '' : '<label class="chk"><input type="checkbox" name="active"' + (st.active ? ' checked' : '') + '> Working here now</label>') +
      '<div id="serr"></div><button class="btn primary" type="submit">Save</button>' +
      (isNew ? '' : hasLeave ? '' : ' <button class="btn danger" type="button" id="sdel">Remove</button>') + '</form>' +
      (!isNew && hasLeave ? '<p class="small">This person has leave entries, so they cannot be removed. Untick “Working here now” instead — their history is kept.</p>' : '') +
      (!isNew ? '<p class="small">Changing paid leave, probation, weekly off or salary recalculates every balance and salary, including past months. Salary already paid is not changed.</p>' : '');
    return {
      title: isNew ? 'Add staff' : 'Edit staff', tab: 'more', back: isNew ? '#/staff' : '#/staffp/' + id, html: html, after: function () {
        $('#sf').onsubmit = function (ev) {
          ev.preventDefault();
          var f = this.elements, x = { name: f.name.value, role: f.role.value, phone: f.phone.value, paidLeave: f.paidLeave.value, leavePeriod: f.leavePeriod.value, salary: f.salary.value, joinDate: f.joinDate.value, probationMonths: f.probationMonths.value, weekOff: f.weekOff.value, note: f.note.value, active: isNew ? true : f.active.checked,
            propertyId: f.propertyId ? f.propertyId.value : (raw.propertyId || (PR ? PR.mainPid(S()) : '')) };
          if (multi() && !(PR && PR.valid(S(), x.propertyId))) { $('#serr').innerHTML = '<div class="warn">Pick the property this person works at.</div>'; return; }
          var e = L.validateStaff(x);
          if (!e.joinDate && x.joinDate && !isNew) {
            var early = leaves().filter(function (l) { return l.staffId === id && !l.cancelled && l.from < x.joinDate; })[0];
            if (early) e.joinDate = 'There is leave on ' + early.from + ', before this date.';
          }
          if (Object.keys(e).length) { $('#serr').innerHTML = '<div class="warn">' + Object.keys(e).map(function (k) { return esc(e[k]); }).join('<br>') + '</div>'; return; }
          x.paidLeave = Number(x.paidLeave); x.salary = Number(x.salary) || 0;
          var s = S(), now = H.nowISO();
          if (isNew) { x.id = H.uid(); x.createdAt = now; s.staff.push(L.cleanStaff(x)); s.staff[s.staff.length - 1].createdAt = now; }
          else { var i = s.staff.indexOf(raw), c = L.cleanStaff(Object.assign({}, x, { id: id })); c.createdAt = raw.createdAt || now; c.updatedAt = now; s.staff[i] = c; }
          H.save().then(function () { H.toast('Saved'); H.go('#/staffp/' + (isNew ? x.id : id)); });
        };
        var del = $('#sdel'); if (del) del.onclick = function () {
          if (!confirm('Remove ' + st.name + '?')) return;
          var s = S(); s.staff = s.staff.filter(function (x) { return x.id !== id; });
          H.save().then(function () { H.toast('Removed'); H.go('#/staff'); });
        };
      }
    };
  };

  /* ---------- One staff member: balance, month summary, leave list ---------- */
  routes.staffp = function (id) {
    var st = staffById(id); if (!st) return { title: 'Not found', back: '#/staff', html: empty('Staff member not found.') };
    var t = H.today(), ym = pageMonth[id] || t.slice(0, 7), per = L.periodOf(st, ym + '-01'), b = L.balance(st, leaves(), per, ym), m = L.monthSummary(st, leaves(), ym);
    var fy = L.fyOf(ym + '-01'), split = L.leaveSplit(st, leaves());
    var mine = leaves().filter(function (l) { return l.staffId === id; }).filter(function (l) { return L.fyOf(l.from) === fy || L.fyOf(l.half ? l.from : l.to) === fy; })
      .sort(function (a, c) { return a.from < c.from ? 1 : -1; });
    var rows = L.fyMonths(fy).map(function (mm) { var x = L.monthSummary(st, leaves(), mm); return x.taken ? '<tr><td>' + H.fmtMonth(mm) + '</td><td>' + D(x.paid) + '</td><td>' + D(x.unpaid) + '</td><td>' + (st.salary ? inr(x.deduction) : '—') + '</td></tr>' : ''; }).join('');
    var html = '<div class="card"><h3>' + esc(st.name) + '</h3><p class="small">' + esc(st.role || 'Staff') + (st.phone ? ' · ' + esc(st.phone) : '') + (st.joinDate ? ' · joined ' + H.fmtDate(st.joinDate) : '') + (st.active ? '' : ' · <b>not working here now</b>') + (multi() ? ' · works at <b>' + esc(pname(pidOf(st))) + '</b>' : '') +
      '<br>' + leaveText(st) + (st.salary ? ' · salary ' + inr(st.salary) + '/month' : '') + '</p>' +
      '<div class="actions">' + (st.active ? '<a class="btn primary" href="#/leave/' + id + '">+ Add leave</a>' : '') + '<a class="btn" href="#/staffedit/' + id + '">Edit</a></div></div>' +
      '<label class="fld"><span>Month</span><input type="month" id="spm" value="' + ym + '"></label>' +
      '<div class="tiles">' + tile('Paid leave left', D(b.paidLeft), (b.accrual ? 'earned ' + D(b.earned) + ' of ' + D(b.allowance) : 'of ' + D(b.allowance)) + ' · ' + periodName(st, per)) + tile('Paid used', D(b.paidUsed), periodName(st, per)) +
      tile('Unpaid · ' + H.fmtMonth(ym), D(m.unpaid), st.salary ? 'Salary cut ' + inr(m.deduction) : 'Add salary to see the cut', m.unpaid ? 'bad' : '') + '</div>' +
      (st.salary ? salCard(st, ym, false) : '') +
      (rows ? '<div class="card"><h3>Month by month · FY ' + fy + '</h3><table class="tbl"><tr><th>Month</th><th>Paid</th><th>Unpaid</th><th>Cut</th></tr>' + rows + '</table>' +
        (st.salary ? '<p class="small">Cut = monthly salary ÷ days in that month × unpaid days, rounded to the rupee.</p>' : '') + '</div>' : '') +
      '<h2>Leave in FY ' + fy + '</h2>' + (mine.length ? mine.map(function (l) {
        var sp = split[l.id] || { paid: 0, unpaid: 0 };
        return '<div class="card lvrow"><div class="' + (l.cancelled ? 'lvx' : '') + '"><b>' + rangeText(l) + '</b>' + (l.reason ? '<br><small>' + esc(l.reason) + '</small>' : '') + '<br>' +
          (l.cancelled ? '<small>Cancelled' + (l.cancelReason ? ': ' + esc(l.cancelReason) : '') + '</small>' :
            (sp.paid ? '<span class="lvtag lv-p">Paid ' + D(sp.paid) + '</span>' : '') + (sp.unpaid ? '<span class="lvtag lv-u">Unpaid ' + D(sp.unpaid) + '</span>' : '') + (l.kind === 'unpaid' ? '<small> marked unpaid</small>' : '')) +
          '</div>' + (l.cancelled ? '' : '<a class="btn sm" href="#/leave/' + id + '/' + l.id + '">Edit</a>') + '</div>';
      }).join('') : empty('No leave in this financial year.'));
    return {
      title: 'Staff leave', tab: 'more', back: '#/staff', html: html, after: function () {
        $('#spm').onchange = function () { if (this.value) { pageMonth[id] = this.value; H.render(); } };
        wireCancels();
      }
    };
  };

  /* ---------- Add / edit one leave ---------- */
  routes.leave = function (arg) {
    var p = String(arg || '').split('/'), st = staffById(p[0]); if (!st) return { title: 'Not found', back: '#/staff', html: empty('Staff member not found.') };
    var old = p[1] ? leaves().filter(function (l) { return l.id === p[1] && l.staffId === st.id; })[0] : null;
    if (p[1] && (!old || old.cancelled)) return { title: 'Not found', back: '#/staffp/' + st.id, html: empty('Leave entry not found.') };
    var l = old || { from: H.today(), to: H.today(), half: false, kind: 'auto', reason: '' };
    var html = '<form id="lf" class="card" novalidate><h3>' + (old ? 'Edit leave' : 'Add leave') + ' · ' + esc(st.name) + '</h3>' +
      '<div class="chips"><label class="chk sm"><input type="radio" name="len" value="full"' + (l.half ? '' : ' checked') + '> Full day(s)</label> <label class="chk sm"><input type="radio" name="len" value="half"' + (l.half ? ' checked' : '') + '> Half day</label></div>' +
      '<div class="two">' + field('From', '<input name="from" type="date" value="' + esc(l.from) + '">') + '<div id="towrap">' + field('To (last day of leave)', '<input name="to" type="date" value="' + esc(l.half ? l.from : l.to) + '">') + '</div></div>' +
      field('Count as', '<select name="kind">' + options([{ id: 'auto', name: 'Paid leave (unpaid once used up)' }, { id: 'unpaid', name: 'Unpaid leave' }], l.kind === 'unpaid' ? 'unpaid' : 'auto') + '</select>') +
      field('Reason (optional)', '<input name="reason" value="' + esc(l.reason || '') + '" placeholder="e.g. family function, sick">') +
      '<div id="lprev"></div><div id="lerr"></div><button class="btn primary" type="submit">Save leave</button>' +
      (old ? ' <button class="btn danger" type="button" id="lcan">Cancel this leave</button>' : '') + '</form>';
    return {
      title: old ? 'Edit leave' : 'Add leave', tab: 'more', back: '#/staffp/' + st.id, html: html, after: function () {
        var f = $('#lf'), E = f.elements;
        function draft() {
          var half = E.len.value === 'half';
          return { id: old ? old.id : '__draft', staffId: st.id, from: E.from.value, to: half ? E.from.value : E.to.value, half: half, kind: E.kind.value, reason: E.reason.value.trim() };
        }
        function preview() {
          var d = draft(); $('#towrap').style.display = d.half ? 'none' : '';
          if (E.to.value < E.from.value && L.isDate(E.from.value)) E.to.value = E.from.value;
          d = draft();
          var e = L.validateLeave(d, st, leaves());
          if (Object.keys(e).length) { $('#lprev').innerHTML = '<div class="warn">' + Object.keys(e).map(function (k) { return esc(e[k]); }).join('<br>') + '</div>'; return e; }
          var others = leaves().filter(function (x) { return x.id !== d.id; }).concat([d]), sp = L.leaveSplit(st, others)[d.id] || { paid: 0, unpaid: 0 };
          var b = L.balance(st, others, L.periodOf(st, d.from), d.from.slice(0, 7)), pe = L.probationEnd(st);
          $('#lprev').innerHTML = '<div class="' + (sp.unpaid ? 'warn' : 'ok') + '">' + D(sp.paid + sp.unpaid) + ': <b>' + D(sp.paid) + ' paid</b>, <b>' + D(sp.unpaid) + ' unpaid</b>.' +
            (pe && d.from < pe ? ' On probation till ' + H.fmtDate(pe) + ' — no paid leave yet.' : '') + ' Paid leave left after this: ' + D(b.paidLeft) + ' (' + periodName(st, b.period) + (b.accrual ? ', earned so far' : '') + ').' + (st.weekOff >= 0 ? ' ' + L.WEEKDAYS[st.weekOff] + ' (weekly off) is not counted.' : '') +
            (st.salary && sp.unpaid ? ' Salary cut about ' + inr(L.allocate(st, others).filter(function (x) { return x.leaveId === d.id; }).reduce(function (a, x) { return a + x.unpaid * st.salary / L.daysInMonth(x.date.slice(0, 7)); }, 0)) + '.' : '') + '</div>';
          return e;
        }
        $$('#lf input, #lf select').forEach(function (el) { el.addEventListener('change', preview); el.addEventListener('input', preview); });
        preview();
        f.onsubmit = function (ev) {
          ev.preventDefault();
          $('#lerr').innerHTML = '';
          var e = preview(); if (Object.keys(e).length) return;
          var d = draft(), s = S(), now = H.nowISO();
          if (old) {
            var later = leaves().some(function (x) { return x.staffId === st.id && !x.cancelled && x.id !== old.id && x.from > (old.from < d.from ? old.from : d.from); });
            Object.assign(old, { from: d.from, to: d.to, half: d.half, kind: d.kind, reason: d.reason, updatedAt: now });
            (old.history = old.history || []).push({ at: now, action: 'edited' });
            H.save().then(function () { H.toast(later ? 'Saved. Later leave was recounted.' : 'Leave saved'); H.go('#/staffp/' + st.id); });
          } else {
            d.id = H.uid(); d.createdAt = now; d.updatedAt = now; s.staffLeaves.push(d);
            pageMonth[st.id] = d.from.slice(0, 7);
            H.save().then(function () { H.toast('Leave added'); H.go('#/staffp/' + st.id); });
          }
        };
        var c = $('#lcan'); if (c) c.onclick = function () {
          var why = prompt('Cancel this leave? It stays in the list, crossed out. Reason (optional):'); if (why === null) return;
          var now = H.nowISO(); old.cancelled = true; old.cancelledAt = now; old.cancelReason = why.trim(); old.updatedAt = now;
          (old.history = old.history || []).push({ at: now, action: 'cancelled' });
          H.save().then(function () { H.toast('Leave cancelled'); H.go('#/staffp/' + st.id); });
        };
      }
    };
  };

  /* ---------- Month leave calendar ---------- */
  routes.staffcal = function () {
    calMonth = calMonth || H.today().slice(0, 7);
    var t = H.today(), dim = L.daysInMonth(calMonth), act = staffList().filter(inCur).filter(function (x) { return x.active || leaves().some(function (l) { return l.staffId === x.id && !l.cancelled && l.from.slice(0, 7) <= calMonth && (l.half ? l.from : l.to).slice(0, 7) >= calMonth; }); });
    var head = '<tr><th class="rn">Staff</th>';
    for (var d = 1; d <= dim; d++) { var ds = calMonth + '-' + String(d).padStart(2, '0'); head += '<th class="' + (ds === t ? 'tday' : '') + '">' + d + '</th>'; }
    head += '<th>Unpaid</th></tr>';
    var body = act.map(function (st) {
      var days = {}; L.allocate(st, leaves()).forEach(function (x) { if (x.date.slice(0, 7) === calMonth) { var y = days[x.date] = days[x.date] || { u: 0, p: 0, n: 0 }; y.u += x.unpaid; y.p += x.paid; y.n += x.units; } });
      var cells = '<td class="rn"><a href="#/staffp/' + st.id + '">' + esc(st.name.split(' ')[0].slice(0, 10)) + '</a></td>', un = 0;
      for (var d = 1; d <= dim; d++) {
        var ds = calMonth + '-' + String(d).padStart(2, '0'), x = days[ds];
        if (!x) { cells += '<td class="free"></td>'; continue; }
        un += x.u;
        var cls = x.u ? 'lv-u' : x.n < 1 ? 'lv-h' : 'lv-p';
        cells += '<td class="' + cls + '" title="' + esc(st.name + ' · ' + (x.u ? 'unpaid' : 'paid') + (x.n < 1 ? ' half day' : '')) + '">' + (x.n < 1 ? '½' : x.u ? 'U' : 'P') + '</td>';
      }
      return '<tr>' + cells + '<td><b>' + (un ? D(un).replace(/ days?$/, '') : '') + '</b></td></tr>';
    }).join('');
    var html = '<div class="monthbar"><button class="btn sm" id="lpm">‹</button><b>' + H.fmtMonth(calMonth) + '</b><button class="btn sm" id="lnm">›</button></div>' +
      (act.length ? '<div class="calwrap"><table class="cal">' + head + body + '</table></div>' : empty('No staff added yet.', '<a class="btn" href="#/staffedit/new">Add staff</a>')) +
      '<p class="small legend"><span class="lg lv-p"></span>Paid leave <span class="lg lv-h"></span>Half day (paid) <span class="lg lv-u"></span>Unpaid · Tap a name to add leave.</p>';
    return {
      title: 'Leave calendar', tab: 'more', back: '#/staff', html: html, after: function () {
        $('#lpm').onclick = function () { var p = calMonth.split('-').map(Number), x = new Date(Date.UTC(p[0], p[1] - 2, 1)); calMonth = x.toISOString().slice(0, 7); H.render(); };
        $('#lnm').onclick = function () { var p = calMonth.split('-').map(Number), x = new Date(Date.UTC(p[0], p[1], 1)); calMonth = x.toISOString().slice(0, 7); H.render(); };
        var tc = document.querySelector('.cal .tday'); if (tc) tc.scrollIntoView({ inline: 'center', block: 'nearest' });
      }
    };
  };

  /* ================= Salary (2.1.3) ================= */
  var salMonth = '', STAT = { none: ['', ''], paid: ['Paid', 'lv-p'], part: ['Part paid', 'lv-h'], unpaid: ['Unpaid', 'lv-u'], over: ['Overpaid', 'lv-u'] };
  function monthBar(ym, idp, idn) { return '<div class="monthbar"><button class="btn sm" id="' + idp + '">‹</button><b>' + H.fmtMonth(ym) + '</b><button class="btn sm" id="' + idn + '">›</button></div>'; }
  function trow(a, b, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + a + '</td><td style="text-align:right">' + b + '</td></tr>'; }

  /* One person's salary for one month: the working-out, the buttons, the payments and advances. */
  function salCard(st, ym, link) {
    var r = sal(st, ym), stt = STAT[r.status] || STAT.none;
    var myPays = pays().filter(function (p) { return p.staffId === st.id && p.month === ym; });
    var myAdvs = advs().filter(function (a) { return a.staffId === st.id && ((a.deductMonth || a.date.slice(0, 7)) === ym || a.date.slice(0, 7) === ym); });
    var h = '<div class="card"><div class="bk-top"><b>' + (link ? '<a href="#/staffp/' + st.id + '">' + esc(st.name) + '</a>' : 'Salary · ' + H.fmtMonth(ym)) + '</b>' + (stt[0] ? '<span class="st ' + stt[1] + '">' + stt[0] + '</span>' : '') + '</div>';
    if (!st.salary) return h + '<p class="small">No monthly salary set. <a href="#/staffedit/' + st.id + '">Add it</a> to see salary.</p></div>';
    if (r.notJoined) return h + '<p class="small">Joined on ' + H.fmtDate(st.joinDate) + ' — no salary for ' + H.fmtMonth(ym) + '.</p></div>';
    h += '<table class="tbl">' + trow('Monthly salary', inr(r.monthly)) +
      (r.payDays < r.dim ? trow('Joined ' + H.fmtDate(st.joinDate) + ': ' + r.payDays + ' of ' + r.dim + ' days', inr(r.gross)) : '') +
      (r.unpaidDays ? trow('Unpaid leave ' + D(r.unpaidDays) + ' × ' + inr(r.perDay) + ' per day', '− ' + inr(r.cut), 'due') : trow('Unpaid leave', 'none')) +
      (r.advanceDeducted ? trow('Advance taken off' + (r.advanceCarriedIn ? ' (incl. ' + inr(r.advanceCarriedIn) + ' from earlier)' : ''), '− ' + inr(r.advanceDeducted), 'due') : '') +
      trow('<b>Net salary</b>', '<b>' + inr(r.net) + '</b>') + (r.paid ? trow('Paid so far', inr(r.paid)) : '') +
      trow('<b>' + (r.due < 0 ? 'Paid extra' : 'Still to pay') + '</b>', '<b>' + inr(Math.abs(r.due)) + '</b>') + '</table>' +
      (r.advanceCarriedOut ? '<p class="small">' + inr(r.advanceCarriedOut) + ' of advance did not fit this month and is taken off next month.</p>' : '') +
      '<div class="actions">' + (r.due > 0 && st.active !== false ? '<a class="btn primary" href="#/salarypay/' + st.id + '/' + ym + '">Pay salary</a>' : '') + (st.active ? '<a class="btn" href="#/advance/' + st.id + '/' + ym + '">Give advance</a>' : '') + '</div>';
    if (myAdvs.length) h += '<h4>Advances</h4>' + myAdvs.map(function (a) {
      return '<div class="lvrow"><div class="' + (a.cancelled ? 'lvx' : '') + '"><b>' + inr(a.amount) + '</b> · ' + H.fmtDate(a.date) + ' · ' + esc(a.method) + ' · taken off ' + H.fmtMonth(a.deductMonth || a.date.slice(0, 7)) + (a.note ? '<br><small>' + esc(a.note) + '</small>' : '') + (a.cancelled ? '<br><small>Cancelled' + (a.cancelReason ? ': ' + esc(a.cancelReason) : '') + '</small>' : '') + '</div>' + (a.cancelled ? '' : '<button class="btn sm" data-cadv="' + a.id + '">Cancel</button>') + '</div>';
    }).join('');
    if (myPays.length) h += '<h4>Salary paid</h4>' + myPays.map(function (p) {
      return '<div class="lvrow"><div class="' + (p.cancelled ? 'lvx' : '') + '"><b>' + inr(p.amount) + '</b> · ' + H.fmtDate(p.date) + ' · ' + esc(p.method) + (p.note ? '<br><small>' + esc(p.note) + '</small>' : '') + (p.cancelled ? '<br><small>Cancelled' + (p.cancelReason ? ': ' + esc(p.cancelReason) : '') + '</small>' : '') + '</div>' + (p.cancelled ? '' : '<button class="btn sm" data-cpay="' + p.id + '">Cancel</button>') + '</div>';
    }).join('');
    return h + '</div>';
  }

  /* Money out also goes into Expenses (category Staff salary). Cancelling adds a negative entry; nothing is deleted. */
  function addExpense(rec, amount, note, ref, reversal) {
    var now = H.nowISO(), e = { id: H.uid(), amount: amount, date: reversal ? H.today() : rec.date, category: 'Staff salary', method: rec.method, note: note, salaryRef: ref, createdAt: now, updatedAt: now };
    if (reversal) e.reversal = true;
    if (PR && rec.staffId) e.propertyId = pidOf(staffById(rec.staffId) || {}); /* 2.4.0: salary counts under the person's property */
    H.expenses().push(e); return e.id;
  }
  function wireCancels() {
    $$('[data-cpay]').forEach(function (b) {
      b.onclick = function () {
        var p = pays().filter(function (x) { return x.id === b.dataset.cpay; })[0]; if (!p || p.cancelled) return;
        var why = prompt('Cancel this salary payment of ' + inr(p.amount) + '? It stays in the list, crossed out, and a reversal is added to Expenses. Reason (optional):'); if (why === null) return;
        var now = H.nowISO(); p.cancelled = true; p.cancelledAt = now; p.cancelReason = why.trim(); p.updatedAt = now;
        addExpense(p, -p.amount, 'Reversal: salary ' + H.fmtMonth(p.month) + ' — ' + (staffById(p.staffId) || {}).name, p.id, true);
        H.save().then(function () { H.toast('Payment cancelled'); H.render(); });
      };
    });
    $$('[data-cadv]').forEach(function (b) {
      b.onclick = function () {
        var a = advs().filter(function (x) { return x.id === b.dataset.cadv; })[0]; if (!a || a.cancelled) return;
        var dm = a.deductMonth || a.date.slice(0, 7), paidLater = pays().some(function (p) { return p.staffId === a.staffId && !p.cancelled && p.month >= dm; });
        var why = prompt('Cancel this advance of ' + inr(a.amount) + '? A reversal is added to Expenses.' + (paidLater ? ' Salary has already been paid for ' + H.fmtMonth(dm) + ' or later, so that salary will show as paid extra.' : '') + ' Reason (optional):'); if (why === null) return;
        var now = H.nowISO(); a.cancelled = true; a.cancelledAt = now; a.cancelReason = why.trim(); a.updatedAt = now;
        addExpense(a, -a.amount, 'Reversal: advance — ' + (staffById(a.staffId) || {}).name, a.id, true);
        H.save().then(function () { H.toast('Advance cancelled'); H.render(); });
      };
    });
  }

  /* ---------- Salary: everyone, one month ---------- */
  routes.salary = function (arg) {
    if (arg && /^\d{4}-\d{2}$/.test(arg)) salMonth = arg;
    salMonth = salMonth || H.today().slice(0, 7);
    var ym = salMonth, all = staffList().filter(inCur).filter(function (st) {
      return st.active || pays().some(function (p) { return p.staffId === st.id && p.month === ym && !p.cancelled; }) || (st.salary && sal(st, ym).due > 0);
    }), tot = { net: 0, paid: 0, due: 0, cut: 0 };
    var byP = {};
    all.forEach(function (st) { if (!st.salary) return; var r = sal(st, ym); tot.net += r.net; tot.paid += r.paid; tot.due += Math.max(0, r.due); tot.cut += r.cut; byP[pidOf(st)] = (byP[pidOf(st)] || 0) + r.net; });
    var split = multi() && !cur() ? '<p class="small">Net salary by property: ' + H.props().map(function (p) { return esc(p.short || p.name) + ' <b>' + inr(byP[p.id] || 0) + '</b>'; }).join(' · ') + '</p>' : '';
    var html = monthBar(ym, 'spm2', 'snm') +
      (all.length ? '<div class="tiles">' + tile('Net salary · ' + H.fmtMonth(ym), inr(tot.net), tot.cut ? 'after leave cuts ' + inr(tot.cut) : 'no leave cuts') + tile('Paid', inr(tot.paid), '') + tile('Still to pay', inr(tot.due), '', tot.due ? 'bad' : '') + '</div>' +
        split + all.map(function (st) { return salCard(st, ym, true); }).join('') +
        '<p class="small">Salary = monthly salary ÷ days in the month × days worked, less unpaid leave and advances. Each payment and advance is also added to Expenses as “Staff salary”.</p>'
        : empty('No staff added yet.', '<a class="btn" href="#/staffedit/new">Add staff</a>'));
    return {
      title: 'Salary', tab: 'more', back: '#/staff', html: html, after: function () {
        $('#spm2').onclick = function () { salMonth = L.addMonthsYm(ym, -1); H.render(); };
        $('#snm').onclick = function () { salMonth = L.addMonthsYm(ym, 1); H.render(); };
        wireCancels();
      }
    };
  };

  /* ---------- Pay salary ---------- */
  routes.salarypay = function (arg) {
    var p = String(arg || '').split('/'), st = staffById(p[0]), ym = p[1];
    if (!st || !/^\d{4}-\d{2}$/.test(ym || '')) return { title: 'Not found', back: '#/salary', html: empty('Staff member not found.') };
    var r = sal(st, ym);
    if (!(r.due > 0)) return { title: 'Pay salary', tab: 'more', back: '#/salary/' + ym, html: empty('Nothing left to pay for ' + H.fmtMonth(ym) + '.', '<a class="btn" href="#/salary/' + ym + '">Back</a>') };
    var html = '<form id="pf" class="card" novalidate><h3>Pay salary · ' + esc(st.name) + '</h3><p class="small">' + H.fmtMonth(ym) + ' · net salary ' + inr(r.net) + (r.paid ? ' · paid ' + inr(r.paid) : '') + ' · <b>still to pay ' + inr(r.due) + '</b></p>' +
      '<div class="two">' + field('Amount ₹', '<input name="amount" type="number" inputmode="decimal" min="0" step="any" value="' + r.due + '">', '', 'Part payment is fine') + field('Date', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
      '<div class="two">' + field('Paid by', '<select name="method">' + options(['Cash', 'UPI', 'Bank Transfer'], 'Cash') + '</select>') + field('Note (optional)', '<input name="note" placeholder="e.g. paid with bonus">') + '</div>' +
      '<div id="perr"></div><button class="btn primary" type="submit">Save payment</button></form>';
    return {
      title: 'Pay salary', tab: 'more', back: '#/salary/' + ym, html: html, after: function () {
        $('#pf').onsubmit = function (ev) {
          ev.preventDefault();
          var f = this.elements, amt = Math.round((Number(f.amount.value) || 0) * 100) / 100, cur = sal(st, ym), err = [];
          if (!(amt > 0)) err.push('Enter an amount greater than ₹0.');
          if (amt > cur.due + 0.001) err.push('That is more than the ' + inr(cur.due) + ' still to pay.');
          if (!L.isDate(f.date.value)) err.push('Enter the date.');
          if (err.length) { $('#perr').innerHTML = '<div class="warn">' + err.map(esc).join('<br>') + '</div>'; return; }
          var now = H.nowISO(), rec = { id: H.uid(), staffId: st.id, month: ym, date: f.date.value, amount: amt, method: f.method.value, note: f.note.value.trim(), createdAt: now, updatedAt: now };
          rec.expenseId = addExpense(rec, amt, 'Salary ' + H.fmtMonth(ym) + ' — ' + st.name + (rec.note ? ' · ' + rec.note : ''), rec.id, false);
          pays().push(rec); salMonth = ym;
          H.save().then(function () { H.toast('Salary payment saved'); H.go('#/salary/' + ym); });
        };
      }
    };
  };

  /* ---------- Give an advance ---------- */
  routes.advance = function (arg) {
    var p = String(arg || '').split('/'), st = staffById(p[0]), ym0 = /^\d{4}-\d{2}$/.test(p[1] || '') ? p[1] : H.today().slice(0, 7);
    if (!st) return { title: 'Not found', back: '#/salary', html: empty('Staff member not found.') };
    var html = '<form id="af" class="card" novalidate><h3>Advance · ' + esc(st.name) + '</h3>' +
      '<div class="two">' + field('Amount ₹', '<input name="amount" type="number" inputmode="decimal" min="0" step="any">') + field('Date given', '<input name="date" type="date" value="' + H.today() + '">') + '</div>' +
      '<div class="two">' + field('Take off salary of', '<input name="dm" type="month" value="' + ym0 + '">', '', 'Anything that does not fit moves to the next month') + field('Paid by', '<select name="method">' + options(['Cash', 'UPI', 'Bank Transfer'], 'Cash') + '</select>') + '</div>' +
      field('Note (optional)', '<input name="note" placeholder="e.g. medical, festival">') + '<div id="apre"></div><div id="aerr"></div><button class="btn primary" type="submit">Save advance</button></form>';
    return {
      title: 'Give advance', tab: 'more', back: '#/salary/' + ym0, html: html, after: function () {
        var E = $('#af').elements;
        function check() {
          var amt = Number(E.amount.value) || 0, dm = E.dm.value, errs = [], info = '';
          if (!/^\d{4}-\d{2}$/.test(dm)) errs.push('Choose the month.');
          else {
            if (sal(st, dm).paid > 0) errs.push('Salary for ' + H.fmtMonth(dm) + ' is already paid — choose a later month.');
            if (st.salary && amt > 0) {
              var test = advs().concat([{ id: '__t', staffId: st.id, date: E.date.value || H.today(), amount: amt, deductMonth: dm }]), r = L.monthSalary(st, leaves(), test, pays(), dm);
              info = 'Salary for ' + H.fmtMonth(dm) + ' becomes <b>' + inr(r.net) + '</b>' + (r.advanceCarriedOut ? '; ' + inr(r.advanceCarriedOut) + ' carries to the next month' : '') + '.';
            } else if (!st.salary) info = 'No monthly salary set for ' + esc(st.name) + ', so nothing can be worked out.';
          }
          $('#apre').innerHTML = errs.length ? '<div class="warn">' + errs.map(esc).join('<br>') + '</div>' : info ? '<div class="ok">' + info + '</div>' : '';
          return errs;
        }
        ['amount', 'date', 'dm'].forEach(function (k) { E[k].addEventListener('input', check); E[k].addEventListener('change', check); });
        check();
        $('#af').onsubmit = function (ev) {
          ev.preventDefault();
          var amt = Math.round((Number(E.amount.value) || 0) * 100) / 100, errs = check();
          if (!(amt > 0)) errs.push('Enter an amount greater than ₹0.');
          if (!L.isDate(E.date.value)) errs.push('Enter the date.');
          if (errs.length) { $('#aerr').innerHTML = '<div class="warn">' + errs.map(esc).join('<br>') + '</div>'; return; }
          var now = H.nowISO(), rec = { id: H.uid(), staffId: st.id, date: E.date.value, amount: amt, method: E.method.value, deductMonth: E.dm.value, note: E.note.value.trim(), createdAt: now, updatedAt: now };
          rec.expenseId = addExpense(rec, amt, 'Advance — ' + st.name + (rec.note ? ' · ' + rec.note : ''), rec.id, false);
          advs().push(rec); salMonth = E.dm.value;
          H.save().then(function () { H.toast('Advance saved'); H.go('#/salary/' + E.dm.value); });
        };
      }
    };
  };
})();
