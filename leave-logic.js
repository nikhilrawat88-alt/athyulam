/* Athulyam Homes Guest Manager — staff leave and salary rules (no screen code here).
   Paid leave can be set three ways per staff member:
     'accrual' = yearly days earned month by month (30 a year = 2.5 a month), unused days carry forward within the
                 financial year (April–March) and start again on 1 April. This is the default for new staff.
     'year'    = a fixed number of paid days for the whole financial year, usable any time.
     'month'   = a fixed number of paid days per calendar month, no carry forward.
   Leave days are counted in date order: they use paid leave until it runs out, every day after that is unpaid.
   A leave can also be marked "unpaid" on purpose. Half day = 0.5 day.
   Probation: no paid leave before joining date + probation months (leave then is unpaid). Accrual starts from the month probation ends.
   Weekly off: a fixed weekday per person that never counts as leave.
   Salary: monthly salary ÷ days in that month = one day's pay. Joined mid-month = paid from the joining day only.
   Advances are taken off the net salary of the month chosen; whatever does not fit carries to the next month. */
(function (root) {
  'use strict';

  function pad(n) { return String(n).padStart(2, '0'); }
  function isDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function daysInMonth(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function r2(x) { return Math.round((Number(x) || 0) * 100) / 100; }
  function addMonthsYm(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7); }
  function monthsDiff(a, b) { return (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)); }
  /* date + n months, day kept or cut back to the month end (31 Jan + 1 month = 28/29 Feb) */
  function addMonths(date, n) {
    var ym = addMonthsYm(date.slice(0, 7), n), d = Math.min(+date.slice(8, 10), daysInMonth(ym));
    return ym + '-' + pad(d);
  }
  function weekday(date) { return new Date(date + 'T00:00:00Z').getUTCDay(); }

  /* Financial year label for a date: 2026-11-25 → '2026-27'; 2027-02-10 → '2026-27'. */
  function fyOf(date) { var y = +date.slice(0, 4), m = +date.slice(5, 7), s = m >= 4 ? y : y - 1; return s + '-' + pad((s + 1) % 100); }
  function fyRange(fy) { var s = +fy.slice(0, 4); return { from: s + '-04-01', to: (s + 1) + '-03-31' }; }
  function fyMonths(fy) { var s = +fy.slice(0, 4), out = []; for (var i = 0; i < 12; i++) { var m = 4 + i, y = s + (m > 12 ? 1 : 0); out.push(y + '-' + pad(m > 12 ? m - 12 : m)); } return out; }
  function periodOf(staff, date) { return staff.leavePeriod === 'month' ? date.slice(0, 7) : fyOf(date); }

  var MAX_DAYS = 120, WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function cleanStaff(x) {
    var wo = (x.weekOff === '' || x.weekOff == null) ? -1 : Number(x.weekOff), pm = Math.round(Number(x.probationMonths) || 0);
    return {
      id: x.id, name: String(x.name || '').trim(), role: String(x.role || '').trim(), phone: String(x.phone || '').trim(),
      joinDate: isDate(x.joinDate) ? x.joinDate : '', active: x.active !== false,
      paidLeave: r2(x.paidLeave), leavePeriod: x.leavePeriod === 'month' ? 'month' : x.leavePeriod === 'accrual' ? 'accrual' : 'year',
      salary: r2(x.salary), note: String(x.note || '').trim(),
      weekOff: (wo >= 0 && wo <= 6 && wo === Math.round(wo)) ? wo : -1,
      probationMonths: (pm >= 0 && pm <= 12) ? pm : 0,
      propertyId: String(x.propertyId || ''), propAuto: x.propAuto === true /* 2.4.0: one property per staff member */
    };
  }
  function validateStaff(x) {
    var e = {};
    if (!String(x.name || '').trim()) e.name = 'Enter the name.';
    var pl = Number(x.paidLeave);
    if (x.paidLeave === '' || x.paidLeave == null || isNaN(pl) || pl < 0) e.paidLeave = 'Enter 0 or more days.';
    else if (pl * 2 !== Math.round(pl * 2)) e.paidLeave = 'Use whole or half days (e.g. 12 or 1.5).';
    else if (pl > (x.leavePeriod === 'month' ? 31 : 366)) e.paidLeave = 'Too many days for the period.';
    if (x.salary !== '' && x.salary != null && (isNaN(Number(x.salary)) || Number(x.salary) < 0)) e.salary = 'Enter 0 or more.';
    if (x.joinDate && !isDate(x.joinDate)) e.joinDate = 'Enter a valid date.';
    if (x.probationMonths !== '' && x.probationMonths != null) {
      var pm = Number(x.probationMonths);
      if (isNaN(pm) || pm < 0 || pm > 12 || pm !== Math.round(pm)) e.probationMonths = 'Probation: whole months, 0 to 12.';
      else if (pm > 0 && !x.joinDate) e.joinDate = 'Enter the joining date so probation can be counted.';
    }
    return e;
  }

  /* First day on which paid leave can be used ('' = no probation). */
  function probationEnd(staff) { return staff.joinDate && staff.probationMonths > 0 ? addMonths(staff.joinDate, staff.probationMonths) : ''; }
  function isOff(staff, date) { return staff && staff.weekOff >= 0 && weekday(date) === staff.weekOff; }

  /* Days a leave covers: [{date, units}]. With a staff member, the weekly off day is left out. */
  function leaveDays(l, staff) {
    if (!isDate(l.from) || !isDate(l.to) || l.to < l.from) { if (!(l.half && isDate(l.from))) return []; }
    var out = [];
    if (l.half) out = [{ date: l.from, units: 0.5 }];
    else { var n = daysBetween(l.from, l.to); for (var i = 0; i <= n; i++) out.push({ date: addDays(l.from, i), units: 1 }); }
    return staff ? out.filter(function (d) { return !isOff(staff, d.date); }) : out;
  }
  function liveLeaves(leaves, staffId) {
    return (leaves || []).filter(function (l) { return l && l.staffId === staffId && !l.cancelled; });
  }

  /* Checks a new or edited leave against the rules and the staff member's other leaves. */
  function validateLeave(l, staff, leaves) {
    var e = {};
    if (!staff) { e.staff = 'Choose the staff member.'; return e; }
    if (!isDate(l.from)) e.from = 'Enter the first day.';
    if (!l.half && !isDate(l.to)) e.to = 'Enter the last day.';
    if (e.from || e.to) return e;
    var to = l.half ? l.from : l.to;
    if (to < l.from) { e.to = 'Last day is before the first day.'; return e; }
    if (daysBetween(l.from, to) + 1 > MAX_DAYS) { e.to = 'One entry can be at most ' + MAX_DAYS + ' days. Add longer leave as two entries.'; return e; }
    if (staff.joinDate && l.from < staff.joinDate) { e.from = 'Before ' + staff.name + ' joined (' + staff.joinDate + ').'; return e; }
    if (staff.weekOff >= 0 && !leaveDays({ from: l.from, to: to, half: l.half }, staff).length) { e.from = 'That is ' + staff.name + '’s weekly off (' + WEEKDAYS[staff.weekOff] + ') — nothing to record.'; return e; }
    var mine = {}; leaveDays({ from: l.from, to: to, half: l.half }).forEach(function (d) { mine[d.date] = d.units; });
    var clash = liveLeaves(leaves, staff.id).filter(function (o) { return o.id !== l.id; }).filter(function (o) {
      return leaveDays(o).some(function (d) { return mine[d.date] !== undefined && (d.units + mine[d.date] > 1); });
    })[0];
    if (clash) e.from = 'Overlaps leave already entered (' + clash.from + (clash.to !== clash.from ? ' to ' + clash.to : '') + ').';
    return e;
  }

  /* Accrual: months of paid leave earned in the financial year up to and including month ym. */
  function accrualMonths(staff, ym) {
    var fy = fyOf(ym + '-01'), begin = fy.slice(0, 4) + '-04', pe = probationEnd(staff);
    var first = staff.joinDate ? (pe ? pe.slice(0, 7) : staff.joinDate.slice(0, 7)) : '';
    if (first && first > begin) begin = first;
    if (ym < begin) return 0;
    return Math.min(12, monthsDiff(begin, ym) + 1);
  }
  function earnedThrough(staff, ym) { return r2(staff.paidLeave / 12 * accrualMonths(staff, ym)); }

  /* Every leave day of one staff member, in date order, with how much was paid and unpaid.
     Paid leave is used first, period by period, in date order. */
  function allocate(staff, leaves) {
    var days = [], pe = probationEnd(staff);
    liveLeaves(leaves, staff.id).forEach(function (l) {
      leaveDays(l, staff).forEach(function (d) { days.push({ date: d.date, units: d.units, leaveId: l.id, forceUnpaid: l.kind === 'unpaid', reason: l.reason || '' }); });
    });
    days.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.leaveId < b.leaveId ? -1 : 1); });
    var used = {};
    days.forEach(function (d) {
      var p = periodOf(staff, d.date), inProb = !!(pe && d.date < pe);
      var avail = staff.leavePeriod === 'accrual' ? earnedThrough(staff, d.date.slice(0, 7)) : staff.paidLeave;
      var left = Math.max(0, r2(avail - (used[p] || 0)));
      var paid = (d.forceUnpaid || inProb) ? 0 : Math.min(left, d.units);
      d.period = p; d.probation = inProb; d.paid = r2(paid); d.unpaid = r2(d.units - paid);
      used[p] = r2((used[p] || 0) + paid);
    });
    return days;
  }

  /* Balance for one period ('2026-27' when yearly or accruing, 'YYYY-MM' when monthly).
     For accrual, asOf ('YYYY-MM', default the last month of the year) says up to which month paid leave has been earned. */
  function balance(staff, leaves, period, asOf) {
    var days = allocate(staff, leaves).filter(function (d) { return d.period === period; }), accr = staff.leavePeriod === 'accrual';
    if (accr) { var last = asOf || fyMonths(period)[11]; days = days.filter(function (d) { return d.date.slice(0, 7) <= last; }); }
    var paid = 0, unpaid = 0;
    days.forEach(function (d) { paid += d.paid; unpaid += d.unpaid; });
    var earned = accr ? earnedThrough(staff, asOf || fyMonths(period)[11]) : staff.paidLeave;
    return { period: period, allowance: r2(staff.paidLeave), earned: r2(earned), accrual: accr, paidUsed: r2(paid), paidLeft: r2(Math.max(0, earned - paid)), unpaid: r2(unpaid), taken: r2(paid + unpaid) };
  }

  /* One calendar month: leave taken, unpaid days and the salary cut (monthly salary ÷ days in that month × unpaid days). */
  function monthSummary(staff, leaves, ym) {
    var days = allocate(staff, leaves).filter(function (d) { return d.date.slice(0, 7) === ym; });
    var paid = 0, unpaid = 0;
    days.forEach(function (d) { paid += d.paid; unpaid += d.unpaid; });
    var perDay = staff.salary > 0 ? staff.salary / daysInMonth(ym) : 0;
    return { month: ym, paid: r2(paid), unpaid: r2(unpaid), taken: r2(paid + unpaid), perDay: r2(perDay), deduction: Math.round(perDay * unpaid), days: days };
  }

  /* ---------- Salary ---------- */
  function live(list, staffId) { return (list || []).filter(function (x) { return x && x.staffId === staffId && !x.cancelled; }); }
  function sumAmt(list) { return r2(list.reduce(function (a, x) { return a + (Number(x.amount) || 0); }, 0)); }

  /* Salary of the month before advances: pay for the days employed, less the cut for unpaid leave. */
  function baseSalary(staff, leaves, ym) {
    var dim = daysInMonth(ym), j = staff.joinDate, notJoined = !!(j && j.slice(0, 7) > ym), payDays = dim;
    if (notJoined) payDays = 0; else if (j && j.slice(0, 7) === ym) payDays = dim - (+j.slice(8, 10)) + 1;
    var gross = Math.round((staff.salary || 0) * payDays / dim), m = monthSummary(staff, leaves, ym), cut = Math.min(m.deduction, gross);
    return { dim: dim, payDays: payDays, notJoined: notJoined, gross: gross, cut: cut, paidLeave: m.paid, unpaidDays: m.unpaid, perDay: m.perDay, net0: gross - cut };
  }

  /* The full salary picture of one person for one month. */
  function monthSalary(staff, leaves, advances, payments, ym) {
    var b = baseSalary(staff, leaves, ym), advs = live(advances, staff.id), pays = live(payments, staff.id);
    var advDeduct = 0, carryIn = 0, carryOut = 0, thisMonthAdv = 0;
    if (advs.length) {
      var start = advs.reduce(function (a, x) { var d = x.deductMonth || x.date.slice(0, 7); return d < a ? d : a; }, '9999-99');
      var pending = 0, m = start, guard = 0;
      while (m <= ym && guard++ < 120) {
        var add = sumAmt(advs.filter(function (x) { return (x.deductMonth || x.date.slice(0, 7)) === m; }));
        var base = m === ym ? b : baseSalary(staff, leaves, m), before = pending;
        pending = r2(pending + add);
        var take = Math.min(pending, Math.max(0, base.net0));
        pending = r2(pending - take);
        if (m === ym) { advDeduct = r2(take); carryIn = r2(before); thisMonthAdv = add; carryOut = pending; }
        m = addMonthsYm(m, 1);
      }
    }
    var net = r2(b.net0 - advDeduct), paid = sumAmt(pays.filter(function (x) { return x.month === ym; })), due = r2(net - paid);
    var status = b.notJoined || (net <= 0 && !paid) ? 'none' : due < 0 ? 'over' : due === 0 ? 'paid' : paid > 0 ? 'part' : 'unpaid';
    return {
      month: ym, dim: b.dim, payDays: b.payDays, notJoined: b.notJoined, monthly: staff.salary || 0, gross: b.gross, perDay: b.perDay,
      paidLeaveDays: b.paidLeave, unpaidDays: b.unpaidDays, cut: b.cut, advancesThisMonth: thisMonthAdv, advanceCarriedIn: carryIn, advanceDeducted: advDeduct, advanceCarriedOut: carryOut,
      net: net, paid: paid, due: due, status: status
    };
  }

  /* Per-leave split, for the list on the staff page. */
  function leaveSplit(staff, leaves) {
    var m = {};
    allocate(staff, leaves).forEach(function (d) { var x = m[d.leaveId] = m[d.leaveId] || { paid: 0, unpaid: 0 }; x.paid = r2(x.paid + d.paid); x.unpaid = r2(x.unpaid + d.unpaid); });
    return m;
  }

  /* Who is on leave on a date: { staffId: {units, paid, unpaid, leaveId} } */
  function onDate(staffList, leaves, date) {
    var out = {};
    (staffList || []).forEach(function (s) {
      allocate(s, leaves).forEach(function (d) { if (d.date === date) { var x = out[s.id] = out[s.id] || { units: 0, paid: 0, unpaid: 0, leaveId: d.leaveId }; x.units += d.units; x.paid += d.paid; x.unpaid += d.unpaid; } });
    });
    return out;
  }

  function fmtDays(n) {
    n = r2(n); if (n === 0.5) return '½ day'; if (n === 1) return '1 day';
    var w = Math.floor(n), f = n - w, h = f >= 0.5 ? '½' : '';
    if (f > 0 && f !== 0.5) return String(n) + ' days';
    return (w || (h ? '' : '0')) + h + ' days';
  }

  var API = {
    isDate: isDate, addDays: addDays, addMonths: addMonths, addMonthsYm: addMonthsYm, daysInMonth: daysInMonth, fyOf: fyOf, fyRange: fyRange, fyMonths: fyMonths, periodOf: periodOf,
    cleanStaff: cleanStaff, validateStaff: validateStaff, validateLeave: validateLeave, leaveDays: leaveDays, probationEnd: probationEnd, isOff: isOff,
    accrualMonths: accrualMonths, earnedThrough: earnedThrough,
    allocate: allocate, balance: balance, monthSummary: monthSummary, baseSalary: baseSalary, monthSalary: monthSalary, leaveSplit: leaveSplit, onDate: onDate, fmtDays: fmtDays,
    MAX_DAYS: MAX_DAYS, WEEKDAYS: WEEKDAYS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.AHLeave = API;
})(this);
