/* Athulyam Homes Guest Manager — Properties screens (version 2.5.1). Rules: properties-logic.js (AHPropRules).
   #/properties          every property with its rooms, staff, laundry shop and this month's money; move rooms
   #/property/<id|new>   add / edit a property (name, short name, address, phone, check-in / check-out)
   The property switch at the top of Home, lists and reports is drawn by app.js (per phone, not synced). */
(function () {
  'use strict';
  var H = window.AHApp && window.AHApp.ext, PR = window.AHPropRules;
  if (!H || !PR) return;
  var routes = H.routes, esc = H.esc, field = H.field, options = H.options, tile = H.tile, empty = H.empty, inr = H.inr;
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function S() { var s = H.S(); PR.ensure(s, H.nowISO()); return s; }
  function D() { return window.AHApp._data(); }
  function errBox(list) { return list && list.length ? '<div class="warn">' + list.map(esc).join('<br>') + '</div>' : ''; }
  function LR() { return window.AHLaundryRules; }

  (function css() {
    if (document.getElementById('pp-css')) return;
    var st = document.createElement('style'); st.id = 'pp-css';
    st.textContent = '.propbar{margin:0 0 12px}.pp-meta{opacity:.75;font-size:13px;margin:2px 0 8px}.pp-list{margin:4px 0}.pp-list b{font-weight:600}' +
      '.pp-tag{display:inline-block;font-size:12px;padding:1px 8px;border-radius:10px;margin:2px 4px 0 0;background:var(--gold-soft,#f1e6d0);color:var(--gold,#8a6a33)}' +
      '.pp-room{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}.pp-room:first-of-type{border-top:0}.pp-room select{max-width:55%}';
    document.head.appendChild(st);
  })();

  function staffOf(s, pid) { return (s.staff || []).filter(function (x) { return x.active !== false && PR.staffPid(s, x) === pid; }); }
  function laundryLine(s, pid) {
    var L = LR(); if (!L) return '';
    var v = L.vendorFor(s, pid), its = L.items(s), set = its.filter(function (i) { return L.rateFor(s, pid, i.id) > 0; }).length;
    return (v.name ? esc(v.name) + (v.phone ? ' · ' + esc(v.phone) : '') : '<i>No laundry shop yet</i>') + (its.length ? ' · rates set for ' + set + ' of ' + its.length + ' items' : '');
  }

  routes.properties = function () {
    var s = S(), all = PR.list(s, true), ym = H.today().slice(0, 7), main = PR.mainPid(s), chk = PR.unchecked(s), multi = PR.list(s).length > 1;
    var cards = all.map(function (p) {
      var rooms = PR.roomsOf(s, p.id), stf = staffOf(s, p.id), v = PR.scope(D(), p.id), mr = H.monthly(v, ym);
      return '<div class="card"><div class="lvrow"><div><h3 style="margin:0">' + esc(p.name) + (p.short && p.short !== p.name ? ' <small>· ' + esc(p.short) + '</small>' : '') + '</h3>' +
        '<div class="pp-meta">' + esc(p.address || 'Address not added') + (p.phone ? ' · ' + esc(p.phone) : '') + (p.checkInTime || p.checkOutTime ? '<br>Check-in ' + esc(p.checkInTime || '—') + ' · check-out ' + esc(p.checkOutTime || '—') : '') + '</div></div>' +
        (p.active === false ? '<span class="lvtag lv-u">Switched off</span>' : p.id === main ? '<span class="pp-tag">Main</span>' : '') + '</div>' +
        '<p class="pp-list"><b>Rooms:</b> ' + (rooms.length ? rooms.map(function (r) { return esc(r.name); }).join(', ') : '<i>none yet</i> <a class="btn sm primary" href="#/property/' + esc(p.id) + '">+ Add room</a>') + '</p>' +
        '<p class="pp-list"><b>Staff:</b> ' + (stf.length ? stf.map(function (x) { return '<a href="#/staffp/' + esc(x.id) + '">' + esc(x.name) + '</a>' + (x.role ? ' <small>(' + esc(x.role) + ')</small>' : '') + (x.propAuto ? ' <span class="pp-tag">check</span>' : ''); }).join(', ') : '<i>none yet</i>') + '</p>' +
        '<p class="pp-list"><b>Laundry:</b> ' + laundryLine(s, p.id) + '</p>' +
        '<div class="tiles">' + tile('Revenue · ' + H.fmtMonth(ym), inr(mr.revenue.taxable), 'before GST') + tile('Expenses', inr(mr.expenses), 'tagged to this property') + tile('Profit', inr(mr.profit), '', mr.profit < 0 ? 'bad' : '') + '</div>' +
        '<div class="actions"><a class="btn" href="#/property/' + esc(p.id) + '">Rooms & details</a>' + (multi && p.active !== false ? '<button class="btn" type="button" data-open="' + esc(p.id) + '">Show only this property</button>' : '') + '</div></div>';
    }).join('');
    var movable = (s.rooms || []).filter(function (r) { return !(s.rooms || []).some(function (u) { return (u.includes || []).indexOf(r.id) >= 0; }); });
    var opts = PR.list(s).map(function (p) { return { id: p.id, name: p.short || p.name }; });
    var roomCard = '<form id="pprooms" class="card" novalidate><h3>Which property is each room in?</h3>' +
      movable.map(function (r) {
        var inc = (r.includes || []).map(function (id) { var x = (s.rooms || []).filter(function (y) { return y.id === id; })[0]; return x ? x.name : ''; }).filter(Boolean);
        return '<div class="pp-room"><div><b>' + esc(r.name) + '</b>' + (r.active === false ? ' <small>(switched off)</small>' : '') + (inc.length ? '<br><small>includes ' + esc(inc.join(', ')) + ' — they move with it</small>' : '') + '</div>' +
          '<select name="r_' + esc(r.id) + '">' + options(opts, PR.roomPid(s, r)) + '</select></div>';
      }).join('') + '<div id="pprerr"></div><button class="btn primary" type="submit">Save rooms</button></form>';
    var html = (chk.length && multi ? '<div class="card alertcard"><h3>Check staff</h3><p class="small">The update put these people under ' + esc(PR.label(s, main)) + '. Open each one, pick where they work, and save.</p><p>' +
        chk.map(function (x) { return '<a class="btn sm" href="#/staffedit/' + esc(x.id) + '">' + esc(x.name) + '</a>'; }).join(' ') + '</p></div>' : '') +
      '<div class="actions"><a class="btn primary" href="#/property/new">+ Add property</a><a class="btn" href="#/staff">Staff & leave</a><a class="btn" href="#/laundrysetup">Laundry shops & rates</a></div>' +
      cards + roomCard +
      '<p class="small">One cash box and one daily cash close for all properties. Same GSTIN and invoice number series. Expenses older than this update count under ' + esc(PR.label(s, main)) +
      '. The top bar on Home, bookings, housekeeping, laundry, staff, expenses and reports switches between properties on this phone only.</p>';
    return {
      title: 'Properties', tab: 'more', back: '#/more', html: html, after: function () {
        $$('[data-open]').forEach(function (b) { b.onclick = function () { H.setProp(b.dataset.open); H.go('#/home'); }; });
        var f = $('#pprooms'); if (f) f.onsubmit = function (ev) {
          ev.preventDefault(); var st = S(), err = [], moved = 0;
          movable.forEach(function (r) {
            var el = f.elements['r_' + r.id]; if (!el || el.value === PR.roomPid(st, r)) return;
            var res = PR.moveRoom(st, r.id, el.value); if (res.errors) err = err.concat(res.errors); else moved += res.moved.length;
          });
          if (err.length) return ($('#pprerr').innerHTML = errBox(err));
          if (!moved) return H.toast('Nothing changed');
          H.save().then(function () { H.toast(moved + ' room' + (moved > 1 ? 's' : '') + ' moved'); H.render(); });
        };
      }
    };
  };

  /* 2.5.1: a property page lists only its own rooms, with Add room right here. */
  function roomsCard(s, p) {
    var rooms = PR.roomsOf(s, p.id, true);
    return '<div class="card" id="pprm"><h3>Rooms in ' + esc(p.short || p.name) + '</h3>' +
      (rooms.length ? rooms.map(function (r) {
        return '<div class="pp-room"><div><b>' + esc(r.name) + '</b>' + (r.active === false ? ' <small>(switched off)</small>' : '') + '</div><div>' + (Number(r.tariff) ? inr(r.tariff) + '/night' : '<small>no tariff</small>') + '</div></div>';
      }).join('') : '<p><b>No rooms yet.</b> Add the first room below.</p>') +
      '<form id="ppaddroom" novalidate><div class="two">' + field('Room name', '<input name="rname" placeholder="e.g. Garden Room">') +
      field('Tariff ₹/night', '<input name="rtariff" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 2500">') + '</div>' +
      '<div id="pprmerr"></div><div class="actions"><button class="btn primary" type="submit">+ Add room to ' + esc(p.short || p.name) + '</button>' +
      (rooms.length ? '<button class="btn" type="button" id="pproomset">Edit rooms & tariffs</button>' : '') + '</div></form></div>';
  }
  function addRoom(s, pid, name, tariff) {
    var nm = String(name || '').trim(), t = Number(tariff || 0);
    if (!nm) return { errors: ['Enter the room name.'] };
    if (!(t >= 0) || !isFinite(t)) return { errors: ['Tariff must be a number.'] };
    if ((s.rooms || []).some(function (r) { return String(r.name || '').trim().toLowerCase() === nm.toLowerCase(); })) return { errors: ['A room called ' + nm + ' already exists.'] };
    if (!PR.valid(s, pid)) return { errors: ['Property not found.'] };
    var r = { id: H.uid(), name: nm, tariff: Math.round(t * 100) / 100, active: true, clean: true, propertyId: pid };
    if (!Array.isArray(s.rooms)) s.rooms = [];
    s.rooms.push(r); return { room: r };
  }
  routes.property = function (id) {
    var s = S(), isNew = !id || id === 'new', p = isNew ? { active: true, checkInTime: s.checkInTime || '', checkOutTime: s.checkOutTime || '', phone: s.phone || '' } : PR.byId(s, id);
    if (!p) return { title: 'Not found', back: '#/properties', html: empty('Property not found.') };
    var html = '<form id="ppf" class="card" novalidate><h3>' + (isNew ? 'Add property' : 'Edit ' + esc(p.name)) + '</h3>' +
      field('Property name', '<input name="name" value="' + esc(p.name || '') + '" placeholder="e.g. 2BHK Mini Villa">') +
      field('Short name', '<input name="short" value="' + esc(p.short || '') + '" placeholder="e.g. Jolly Grant">', '', 'Shown on the switch at the top and on lists') +
      field('Address', '<textarea name="address" rows="2">' + esc(p.address || '') + '</textarea>') +
      field('Phone', '<input name="phone" type="tel" inputmode="tel" value="' + esc(p.phone || '') + '">') +
      '<div class="two">' + field('Check-in time', '<input name="checkInTime" value="' + esc(p.checkInTime || '') + '" placeholder="e.g. 1:00 PM">') + field('Check-out time', '<input name="checkOutTime" value="' + esc(p.checkOutTime || '') + '" placeholder="e.g. 11:00 AM">') + '</div>' +
      (isNew ? '' : '<label class="chk"><input type="checkbox" name="active"' + (p.active !== false ? ' checked' : '') + '> In use</label>') +
      '<div id="pperr"></div><button class="btn primary" type="submit">Save</button></form>' +
      (isNew ? '' : roomsCard(s, p)) +
      '<p class="small">' + (isNew ? 'After saving, add its rooms on the next screen, and set its laundry shop and rates in Laundry setup. Add staff with “Works at” set to this property.' :
        'Properties are never deleted. Untick “In use” only after its rooms and staff have moved. Invoices still show the registered address with your GSTIN.') + '</p>';
    return {
      title: isNew ? 'Add property' : (p.short || p.name), tab: 'more', back: '#/properties', html: html, after: function () {
        var af = $('#ppaddroom'); if (af) af.onsubmit = function (ev) {
          ev.preventDefault(); var st = S(), res = addRoom(st, p.id, af.elements.rname.value, af.elements.rtariff.value);
          if (res.errors) return ($('#pprmerr').innerHTML = errBox(res.errors));
          H.save().then(function () { H.toast(res.room.name + ' added to ' + (p.short || p.name)); H.render(); });
        };
        var rs = $('#pproomset'); if (rs) rs.onclick = function () { if (H.setSettingsPid) H.setSettingsPid(p.id); H.go('#/settings'); };
        $('#ppf').onsubmit = function (ev) {
          ev.preventDefault(); var f = this.elements;
          var r = PR.save(S(), { name: f.name.value, short: f.short.value, address: f.address.value, phone: f.phone.value, checkInTime: f.checkInTime.value, checkOutTime: f.checkOutTime.value, active: isNew ? true : f.active.checked },
            { id: 'prop-' + H.uid(), at: H.nowISO() }, isNew ? '' : id);
          if (r.errors) return ($('#pperr').innerHTML = errBox(r.errors));
          H.save().then(function () { H.toast(isNew ? 'Property added — now add its rooms' : 'Saved'); if (isNew) H.go('#/property/' + r.prop.id); else H.render(); });
        };
      }
    };
  };
})();
