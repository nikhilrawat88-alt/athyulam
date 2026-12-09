/* Athulyam Homes Guest Manager — Welcome & house rules PDF (version 2.2.0).
   Made on the phone: each A4 page is drawn on a canvas (so ₹, Hindi and the brand fonts work) and the pages are
   wrapped into a small PDF as JPEG images. No library and no internet needed. window.AHWelcomePdf.make(opts) → Promise<Blob>. */
(function () {
  'use strict';
  var W = 1240, H = 1754, M = 96; /* A4 at 150 dpi */
  var C = { green: '#1f3d2b', ivory: '#faf6ee', gold: '#b89a5a', ink: '#2b2b2b', muted: '#6a726b', line: '#e6e0d2' };
  var SANS = '"Inter", -apple-system, "Segoe UI", Roboto, sans-serif', SERIF = '"Playfair Display", Georgia, serif';

  function newPage(pages) {
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d'); if (!cx) throw new Error('this phone could not draw the PDF page'); cx.fillStyle = C.ivory; cx.fillRect(0, 0, W, H); cx.textBaseline = 'top';
    pages.push(cv); return cx;
  }
  function wrap(cx, text, maxW) {
    var out = [];
    String(text || '').split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        var t = line ? line + ' ' + w : w;
        if (cx.measureText(t).width > maxW && line) { out.push(line); line = w; }
        else if (cx.measureText(t).width > maxW) { /* one very long word (a link): cut it */
          var part = ''; for (var i = 0; i < w.length; i++) { if (cx.measureText(part + w[i]).width > maxW) { out.push(part); part = ''; } part += w[i]; } line = part;
        } else line = t;
      });
      out.push(line);
    });
    return out;
  }
  function drawQr(cx, qr, x, y, size) {
    var n = qr.getModuleCount(), cell = size / (n + 4);
    cx.fillStyle = '#fff'; cx.fillRect(x, y, size, size); cx.fillStyle = '#14261c';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) cx.fillRect(Math.floor(x + (c + 2) * cell), Math.floor(y + (r + 2) * cell), Math.ceil(cell), Math.ceil(cell));
  }

  function layout(o) {
    var pages = [], cx = newPage(pages), y = 0;
    function header(first) {
      cx.fillStyle = C.green; cx.fillRect(0, 0, W, first ? 250 : 120);
      cx.fillStyle = C.gold; cx.fillRect(0, first ? 250 : 120, W, 6);
      cx.fillStyle = '#fff'; cx.font = '600 ' + (first ? 58 : 40) + 'px ' + SERIF; cx.fillText(o.name || 'Athulyam Homes', M, first ? 62 : 38);
      if (first) { cx.font = '500 30px ' + SANS; cx.fillStyle = '#e9dfc6'; cx.fillText(o.title || 'Welcome & house rules', M, 150); }
      y = first ? 300 : 160;
    }
    function ensure(h) { if (y + h > H - M - 40) { footer(); cx = newPage(pages); header(false); } }
    function footer() {
      cx.font = '400 20px ' + SANS; cx.fillStyle = C.muted;
      cx.fillText((o.footer || '') + (o.footer ? '  ·  ' : '') + 'Page ' + pages.length, M, H - M + 30);
    }
    function heading(t) {
      ensure(230); y += 18; /* keep a heading with its first lines */ cx.font = '600 36px ' + SERIF; cx.fillStyle = C.green; cx.fillText(t, M, y); y += 52;
      cx.fillStyle = C.gold; cx.fillRect(M, y, 80, 4); y += 22;
    }
    function para(t, opts) {
      opts = opts || {}; var font = (opts.bold ? '600 ' : '400 ') + (opts.size || 27) + 'px ' + SANS; cx.font = font;
      var indent = opts.bullet ? 34 : 0, lh = Math.round((opts.size || 27) * 1.45);
      wrap(cx, t, W - 2 * M - indent).forEach(function (ln, i) {
        ensure(lh); cx.font = font; cx.fillStyle = opts.color || C.ink;
        if (opts.bullet && i === 0) { cx.fillStyle = C.gold; cx.beginPath(); cx.arc(M + 9, y + lh / 2 - 3, 6, 0, 7); cx.fill(); cx.fillStyle = opts.color || C.ink; }
        cx.fillText(ln, M + indent, y); y += lh;
      });
      y += opts.after || 6;
    }
    header(true);
    if (o.greeting) { para(o.greeting, { size: 30, bold: true }); }
    if (o.stay) para(o.stay, { color: C.muted, after: 18 });

    if (o.wifiName) {
      heading('Wi-Fi');
      var box = 230; ensure(box + 20);
      var top = y; cx.fillStyle = '#f1e9d6'; cx.fillRect(M, top, W - 2 * M, box);
      if (o.wifiQr) drawQr(cx, o.wifiQr, W - M - box + 15, top + 15, box - 30);
      cx.fillStyle = C.muted; cx.font = '400 24px ' + SANS; cx.fillText('Network', M + 30, top + 34); cx.fillText('Password', M + 30, top + 122);
      cx.fillStyle = C.ink; cx.font = '600 36px ui-monospace, Menlo, monospace'; cx.fillText(o.wifiName, M + 30, top + 66); cx.fillText(o.wifiPass || '(no password)', M + 30, top + 154);
      y = top + box + 14;
      if (o.wifiQr) para('Scan the code with your phone camera to join.', { size: 22, color: C.muted, after: 10 });
    }
    (o.sections || []).forEach(function (s) {
      if (!s || !(s.lines || []).length) return;
      heading(s.h);
      s.lines.forEach(function (l) { para(l, { bullet: s.bullets !== false }); });
    });
    if ((o.menu || []).length) {
      heading('Food menu');
      if (o.menuNote) para(o.menuNote, { color: C.muted, after: 12 });
      o.menu.forEach(function (cat) {
        ensure(90); y += 8; cx.font = '600 28px ' + SANS; cx.fillStyle = C.green; cx.fillText(cat[0], M, y); y += 44;
        cat[1].forEach(function (it) {
          cx.font = '400 26px ' + SANS; var price = it[1] ? '₹' + Number(it[1]).toLocaleString('en-IN') : '';
          var pw = cx.measureText(price).width, lines = wrap(cx, it[0], W - 2 * M - pw - 40);
          lines.forEach(function (ln, i) {
            ensure(38); cx.font = '400 26px ' + SANS; cx.fillStyle = C.ink; cx.fillText(ln, M, y);
            if (i === 0 && price) { cx.fillStyle = C.ink; cx.font = '600 26px ' + SANS; cx.fillText(price, W - M - pw, y); cx.font = '400 26px ' + SANS; }
            y += 38;
          });
          cx.fillStyle = C.line; cx.fillRect(M, y + 2, W - 2 * M, 1); y += 10;
        });
      });
    }
    if ((o.contact || []).length) { heading('Need anything?'); o.contact.forEach(function (l) { para(l, { bullet: false }); }); }
    footer();
    return pages;
  }

  function toBytes(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(new Uint8Array(r.result)); }; r.onerror = function () { rej(r.error); }; r.readAsArrayBuffer(blob); });
  }
  function jpeg(cv, q) {
    return new Promise(function (res, rej) {
      if (cv.toBlob) cv.toBlob(function (b) { b ? res(b) : rej(new Error('Could not draw the page')); }, 'image/jpeg', q);
      else { var u = cv.toDataURL('image/jpeg', q), bin = atob(u.split(',')[1]), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); res(new Blob([a], { type: 'image/jpeg' })); }
    }).then(toBytes);
  }
  /* A plain PDF 1.4: one JPEG image filling each A4 page. */
  function pdfFrom(images) {
    var enc = function (s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
    var parts = [], offs = [], len = 0, n = images.length;
    function put(x) { var b = typeof x === 'string' ? enc(x) : x; parts.push(b); len += b.length; }
    function obj(id, body) { offs[id] = len; put(id + ' 0 obj\n'); body(); put('\nendobj\n'); }
    put('%PDF-1.4\n%âãÏÓ\n');
    var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(1, function () { put('<< /Type /Catalog /Pages 2 0 R >>'); });
    obj(2, function () { put('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>'); });
    images.forEach(function (img, i) {
      var p = 3 + i * 3, im = p + 1, ct = p + 2, content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      obj(p, function () { put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>'); });
      obj(im, function () { put('<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.length + ' >>\nstream\n'); put(img); put('\nendstream'); });
      obj(ct, function () { put('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
    });
    var total = 3 + n * 3, xref = len, x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
    put(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function make(o) {
    var ready = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]) : Promise.resolve();
    return ready.then(function () {
      var pages = layout(o);
      return pages.reduce(function (p, cv) { return p.then(function (arr) { return jpeg(cv, 0.72).then(function (b) { arr.push(b); return arr; }); }); }, Promise.resolve([]));
    }).then(pdfFrom);
  }
  window.AHWelcomePdf = { make: make, _layout: layout, _pdfFrom: pdfFrom };
})();
