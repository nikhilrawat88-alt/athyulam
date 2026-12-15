/* Athulyam Homes Guest Manager — Properties rules (version 2.4.0). Screens are in properties.js.
   Everything lives in Settings (synced, backed up, no Code.gs change):
     properties [{id, name, short, address, phone, checkInTime, checkOutTime, active, createdAt, updatedAt}]
     rooms[].propertyId      every room belongs to one property (a whole-house unit and its rooms share one)
     staff[].propertyId      every staff member works at ONE property (owner, 15-12-2026); propAuto = set by the
                             2.4.0 upgrade, not yet checked by the owner
     expenses[].propertyId   per record (records without one count under the first property)
   The first property in the list is the main one: anything older than 2.4.0 with no property counts there.
   One cash box, one cash close, one GSTIN and one invoice series for all properties (owner, 15-12-2026). */
(function () {
  'use strict';
  var JG_ADDRESS = '255 Jolly Grant, near Hotel MJ Aero Suite, Dehradun, Uttarakhand 248140';
  var MAIN_ID = 'prop-main', JG_ID = 'prop-jg';

  function arr(s) { return Array.isArray(s.properties) ? s.properties : []; }
  function list(s, all) { return arr(s).filter(function (p) { return all || p.active !== false; }); }
  function mainPid(s) { var p = arr(s)[0]; return p ? p.id : ''; }
  function byId(s, id) { return arr(s).filter(function (p) { return p.id === id; })[0] || null; }
  function label(s, id) { var p = byId(s, id); return p ? (p.short || p.name) : ''; }
  function valid(s, id) { return !!byId(s, id); }
  function roomObj(s, r) { return typeof r === 'string' ? (s.rooms || []).filter(function (x) { return x.id === r; })[0] : r; }
  function roomPid(s, r) { var o = roomObj(s, r); return o && valid(s, o.propertyId) ? o.propertyId : mainPid(s); }
  function roomsOf(s, pid, all) { return (s.rooms || []).filter(function (r) { return (all || r.active !== false) && roomPid(s, r) === pid; }); }
  function bookingRoomIds(b) {
    var ids = (b.rooms && b.rooms.length ? b.rooms.map(function (r) { return r && r.roomId; }) : [b.roomId]).filter(Boolean);
    return ids.filter(function (x, i) { return ids.indexOf(x) === i; });
  }
  function bookingPids(s, b) {
    var out = []; bookingRoomIds(b).forEach(function (id) { var p = roomPid(s, id); if (out.indexOf(p) < 0) out.push(p); });
    return out;
  }
  /* A booking with no room yet is shown under every property, so it is never hidden. */
  function bookingIn(s, b, pid) { if (!pid) return true; var p = bookingPids(s, b); return !p.length || p.indexOf(pid) >= 0; }
  function staffPid(s, st) { return st && valid(s, st.propertyId) ? st.propertyId : mainPid(s); }
  function expensePid(s, e) { return e && valid(s, e.propertyId) ? e.propertyId : mainPid(s); }

  /* Upgrade (runs at every start, changes only what is missing):
     - no properties yet → main property from the business details; a second one (Jolly Grant) only if a room
       called "villa" or "jolly" exists; its rooms move there.
     - rooms without a valid property → main property (a whole-house unit's rooms follow the unit).
     - staff without a property at the first upgrade → main property, flagged propAuto for the owner to check. */
  function ensure(s, at) {
    var changed = 0;
    if (!arr(s).length) {
      var jgRooms = (s.rooms || []).filter(function (r) { return /villa|jolly/i.test(r.name || ''); });
      s.properties = [{ id: MAIN_ID, name: s.businessName || 'Athulyam Homes', short: 'Ranipokhri', address: s.address || '', phone: s.phone || '',
        checkInTime: s.checkInTime || '', checkOutTime: s.checkOutTime || '', active: true, createdAt: at, updatedAt: at, seeded: true }];
      if (jgRooms.length) {
        s.properties.push({ id: JG_ID, name: '2BHK Mini Villa', short: 'Jolly Grant', address: JG_ADDRESS, phone: s.phone || '',
          checkInTime: s.checkInTime || '', checkOutTime: s.checkOutTime || '', active: true, createdAt: at, updatedAt: at, seeded: true });
        jgRooms.forEach(function (r) { r.propertyId = JG_ID; });
      }
      (s.staff || []).forEach(function (st) { if (!valid(s, st.propertyId)) { st.propertyId = MAIN_ID; st.propAuto = true; } });
      changed++;
    }
    var main = mainPid(s);
    (s.rooms || []).forEach(function (r) { if (!valid(s, r.propertyId)) { r.propertyId = main; changed++; } });
    (s.rooms || []).forEach(function (u) {
      (u.includes || []).forEach(function (id) { var r = roomObj(s, id); if (r && r.propertyId !== u.propertyId) { r.propertyId = u.propertyId; changed++; } });
    });
    return changed;
  }

  function cleanTime(t) { t = String(t || '').trim(); return t; }
  function validate(s, f, id) {
    var e = [], nm = String(f.name || '').trim(), sh = String(f.short || '').trim() || nm;
    if (!nm) e.push('Enter the property name.');
    var clash = arr(s).filter(function (p) { return p.id !== id && String(p.short || p.name).trim().toLowerCase() === sh.toLowerCase(); })[0];
    if (sh && clash) e.push('Another property is already called ' + sh + '.');
    if (f.active === false && id) {
      if (roomsOf(s, id).length) e.push('Move or switch off its rooms first (' + roomsOf(s, id).map(function (r) { return r.name; }).join(', ') + ').');
      var stf = (s.staff || []).filter(function (x) { return x.active !== false && staffPid(s, x) === id; });
      if (stf.length) e.push('Move its staff first (' + stf.map(function (x) { return x.name; }).join(', ') + ').');
      if (id === mainPid(s)) e.push('The main property cannot be switched off.');
    }
    return e;
  }
  /* f: {name, short, address, phone, checkInTime, checkOutTime, active}; ids: {id, at} */
  function save(s, f, ids, id) {
    var e = validate(s, f, id); if (e.length) return { errors: e };
    var p = id ? byId(s, id) : null;
    if (id && !p) return { errors: ['Property not found.'] };
    if (!p) { p = { id: ids.id, createdAt: ids.at }; if (!Array.isArray(s.properties)) s.properties = []; s.properties.push(p); }
    p.name = String(f.name).trim(); p.short = String(f.short || '').trim() || p.name; p.address = String(f.address || '').trim();
    p.phone = String(f.phone || '').trim(); p.checkInTime = cleanTime(f.checkInTime); p.checkOutTime = cleanTime(f.checkOutTime);
    p.active = f.active !== false; p.updatedAt = ids.at; delete p.seeded;
    return { prop: p };
  }
  /* Move a room to a property. A whole-house unit takes its rooms with it; a room inside a unit cannot leave it alone. */
  function moveRoom(s, roomId, pid) {
    var r = roomObj(s, roomId); if (!r) return { errors: ['Room not found.'] };
    if (!valid(s, pid)) return { errors: ['Pick a property.'] };
    var unit = (s.rooms || []).filter(function (u) { return (u.includes || []).indexOf(r.id) >= 0; })[0];
    if (unit && unit.propertyId !== pid) return { errors: [r.name + ' is part of ' + unit.name + '. Move ' + unit.name + ' instead — its rooms go with it.'] };
    r.propertyId = pid; var moved = [r.name];
    (r.includes || []).forEach(function (id) { var x = roomObj(s, id); if (x) { x.propertyId = pid; moved.push(x.name); } });
    return { ok: true, moved: moved };
  }
  function setStaffProperty(st, pid) { st.propertyId = pid; delete st.propAuto; }
  function unchecked(s) { return (s.staff || []).filter(function (x) { return x.propAuto; }); }

  /* Read-only view of the data for one property (Home, lists, reports). Never save through it. */
  function scope(data, pid) {
    var s = data.settings;
    if (!pid || !valid(s, pid)) return data;
    var rooms = (s.rooms || []).filter(function (r) { return roomPid(s, r) === pid; });
    var ss = {}; Object.keys(s).forEach(function (k) { ss[k] = s[k]; }); ss.rooms = rooms;
    var bookings = (data.bookings || []).filter(function (b) { return bookingIn(s, b, pid); }), ids = {};
    bookings.forEach(function (b) { ids[b.id] = 1; });
    return {
      settings: ss, bookings: bookings,
      payments: (data.payments || []).filter(function (p) { return ids[p.bookingId]; }),
      expenses: (data.expenses || []).filter(function (e) { return expensePid(s, e) === pid; }),
      queries: data.queries || [], meta: data.meta, deleted: data.deleted, _scope: pid
    };
  }

  var R = {
    JG_ADDRESS: JG_ADDRESS, list: list, mainPid: mainPid, byId: byId, label: label, valid: valid, roomPid: roomPid, roomsOf: roomsOf,
    bookingRoomIds: bookingRoomIds, bookingPids: bookingPids, bookingIn: bookingIn, staffPid: staffPid, expensePid: expensePid,
    ensure: ensure, validate: validate, save: save, moveRoom: moveRoom, setStaffProperty: setStaffProperty, unchecked: unchecked, scope: scope
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = R; return; }
  window.AHPropRules = R;
})();
