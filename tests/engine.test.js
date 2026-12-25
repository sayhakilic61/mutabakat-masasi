'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/engine.js');

const file = (rows) => M.readLedger('Tarih;Açıklama;Referans;Tutar\n' + rows.map((r) => r.join(';')).join('\n')).rows;
const run = (l, r, o) => M.reconcile(file(l), file(r), o);
const types = (x) => x.groups.map((g) => g.type);

test('tutar kuruşa çevrilir, kayan nokta hatası yok', () => {
  const c = { '1.234,56': 123456, '1,234.56': 123456, '-89,99 TL': -8999, '₺1.250': 125000, '12,5': 1250, '0,29': 29, '(45,00)': -4500, '45,00-': -4500, '1.234.567,89': 123456789, 'abc': null, '': null, '1.2.3': null };
  for (const [k, v] of Object.entries(c)) assert.equal(M.parseAmount(k), v, k);
  assert.equal(M.parseAmount('0,10') + M.parseAmount('0,20'), 30);
});

test('borç/alacak sütunları ve banka üst bilgisi', () => {
  const r = M.readLedger('ÖRNEK BANKA\n\nİşlem Tarihi;Açıklama;Borç;Alacak;Bakiye\n05.03.2026;KIRA;9.000,00;;1,00\n06.03.2026;TAHSILAT;;500,00;2,00').rows;
  assert.deepEqual(r.map((x) => x.a), [-900000, 50000]);
  assert.equal(r[0].line, 3);
});

test('birebir eşleşme valör farkını tolere eder, sınırı aşanı açık bırakır', () => {
  assert.deepEqual(types(run([['05.03.2026', 'ABC TEKSTIL', '', '100,00']], [['03.03.2026', 'Abc Tekstil', '', '100,00']])), ['exact']);
  assert.equal(run([['25.03.2026', 'X', '', '100,00']], [['03.03.2026', 'Y', '', '100,00']]).openLeft.length, 1);
});

test('aynı tutarlı satırlar doğru sahibine gider', () => {
  const r = run([['05.03.2026', 'HAVALE DENIZ GIDA', '', '1.000,00'], ['05.03.2026', 'HAVALE KAYA INSAAT', '', '1.000,00']], [['05.03.2026', 'Kaya İnşaat', '', '1.000,00'], ['05.03.2026', 'Deniz Gıda', '', '1.000,00']]);
  assert.deepEqual(r.groups.map((g) => [g.left[0].i, g.right[0].i]).sort(), [[0, 1], [1, 0]]);
});

test('toplu tahsilat: 1 banka satırı = 3 fatura', () => {
  const r = run([['10.03.2026', 'EFT DENIZ GIDA', '', '3.650,75']], [['09.03.2026', 'Deniz Gıda', 'F-10441', '1.200,25'], ['09.03.2026', 'Deniz Gıda', 'F-10442', '950,50'], ['10.03.2026', 'Deniz Gıda', 'F-10443', '1.500,00'], ['10.03.2026', 'Kaya İnşaat', 'F-10444', '777,00']]);
  assert.deepEqual(types(r), ['batch']); assert.equal(r.groups[0].right.length, 3); assert.equal(r.openRight.length, 1);
});

test('parçalı ödeme: 2 banka satırı = 1 fatura', () => {
  const r = run([['10.03.2026', 'KAYA INSAAT', 'F-20551', '4.000,00'], ['12.03.2026', 'KAYA INSAAT', 'F-20551', '6.000,00']], [['10.03.2026', 'Kaya İnşaat', 'F-20551', '10.000,00']]);
  assert.deepEqual(types(r), ['split']); assert.equal(r.totals.diff, 0);
});

test('birden fazla kombinasyon tutuyorsa tahmin yapmaz, bildirir', () => {
  const r = run([['10.03.2026', 'POS', '', '300,00']], [['10.03.2026', 'a1', '', '100,00'], ['10.03.2026', 'b1', '', '200,00'], ['10.03.2026', 'c1', '', '120,00'], ['10.03.2026', 'd1', '', '180,00']]);
  assert.equal(r.groups.length, 0); assert.equal(r.hints.length, 1);
});

test('komisyon, yer değişen rakam, eksik ödeme ve sıfır hatası açıklanır', () => {
  assert.match(M.explain(98500, 100000), /%1,50 kesinti/);
  assert.match(M.explain(564000, 546000), /yer değiştirmiş/);
  assert.match(M.explain(50000, 100000), /eksik ödeme/);
  assert.match(M.explain(100000, 1000000), /sıfır/);
  const r = run([['10.03.2026', 'x', 'F-30771', '564,00']], [['10.03.2026', 'y', 'F-30771', '546,00']]);
  assert.deepEqual(types(r), ['diff']); assert.equal(r.groups[0].diff, 1800);
});

test('giden ödeme gelen tahsilatla eşleşmez', () => {
  assert.equal(run([['10.03.2026', 'A', 'F-40001', '-100,00']], [['10.03.2026', 'A', 'F-40001', '100,00']]).groups.length, 0);
});

test('mükerrer kayıt işaretlenir', () => {
  const r = run([['10.03.2026', 'A', 'F-50001', '100,00']], [['10.03.2026', 'A', 'F-50001', '100,00'], ['10.03.2026', 'A', 'F-50001', '100,00']]);
  assert.equal(r.openRight.length, 1); assert.equal(r.twinsRight.length, 1);
});

test('hiçbir satır kaybolmaz ve fark her zaman açıklanır (200 rastgele defter)', () => {
  let seed = 5; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 200; k++) {
    const mk = () => Array.from({ length: 1 + rnd(25) }, () => [`${String(1 + rnd(28)).padStart(2, '0')}.03.2026`, ['DENIZ GIDA', 'KAYA INSAAT', 'POS'][rnd(3)], rnd(3) ? '' : 'F-' + (10000 + rnd(12)), (rnd(5) ? '' : '-') + (1 + rnd(40)) + ',50']);
    const l = mk(), r = mk(), x = run(l, r);
    const ids = (s, open) => x.groups.flatMap((g) => g[s].map((q) => q.i)).concat(x[open].map((q) => q.i)).sort((a, b) => a - b);
    assert.deepEqual(ids('left', 'openLeft'), l.map((_, i) => i)); assert.deepEqual(ids('right', 'openRight'), r.map((_, i) => i));
    assert.equal(x.totals.diff, x.totals.matchedDiff + x.totals.openLeft - x.totals.openRight);
  }
});

test('doğruluk: gerçeği bilinen 100 yapay ay', () => {
  let seed = 77; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const firms = 'DENIZ GIDA,KAYA INSAAT,ALTIN TEKSTIL,CINAR LOJISTIK,MAVI KIRTASIYE,GUNES ENERJI,DOGU TARIM,YILDIZ MEDIKAL'.split(',');
  let ok = 0, wrong = 0, total = 0;
  for (let k = 0; k < 100; k++) {
    const L = [], R = [], truth = new Map(); let no = 10000 + rnd(80000);
    const d = (x) => `${String(Math.min(28, x)).padStart(2, '0')}.03.2026`, amt = () => 5000 + rnd(900000), f = (a) => M.tl(a);
    for (let j = 0; j < 40; j++) {
      const firm = firms[rnd(8)], day = 1 + rnd(25), kind = rnd(10), withRef = rnd(2);
      if (kind < 7) { const a = amt(), n = no++; R.push([d(day), firm, 'F-' + n, f(a)]); L.push([d(day + rnd(3)), 'HAVALE ' + firm + (withRef ? ' F-' + n : ''), '', f(a)]); truth.set(L.length - 1, [R.length - 1]); }
      else if (kind < 9) { const parts = Array.from({ length: 2 + rnd(3) }, amt), ids = parts.map((a) => { R.push([d(day), firm, 'F-' + no++, f(a)]); return R.length - 1; }); L.push([d(day + rnd(3)), 'EFT ' + firm, '', f(parts.reduce((a, b) => a + b))]); truth.set(L.length - 1, ids); }
      else { L.push([d(day), 'HAVALE ' + firm, '', f(amt())]); truth.set(L.length - 1, []); }
    }
    const x = run(L, R), got = new Map(x.groups.flatMap((g) => g.left.map((q) => [q.i, g.right.map((z) => z.i).sort((a, b) => a - b)])));
    for (const [i, want] of truth) { const g = got.get(i) || []; total++; if (String(g) === String(want)) ok++; else if (g.length) wrong++; }
  }
  console.log(`dogru=${(ok / total * 100).toFixed(1)}% yanlis_eslesme=${(wrong / total * 100).toFixed(2)}% (${total} satir)`);
  assert.ok(ok / total > 0.97 && wrong / total < 0.01);
});

test('büyük dosya: 10.000 + 10.000 satır', () => {
  const rows = (s) => Array.from({ length: 10000 }, (_, i) => [`${String(1 + i % 28).padStart(2, '0')}.${String(1 + i % 12).padStart(2, '0')}.2026`, 'FIRMA ' + s, 'F-' + (100000 + i), String(100 + (i * 7919) % 90000) + ',00']);
  const t = Date.now(), x = run(rows('A'), rows('B')); assert.equal(x.openLeft.length, 0); assert.ok(Date.now() - t < 15000, String(Date.now() - t));
});

test('dışa aktarma: Excel formül enjeksiyonu engellenir, tutarlar bozulmaz', () => {
  const csv = M.toCSV(run([['10.03.2026', '=HYPERLINK("http://x")', '@ref', '-100,00']], [['20.01.2026', 'b', '', '5,00']]));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`)); assert.ok(csv.includes(";'@ref;-100,00;"));
});

test('Excel ve PDF anlaşılır hata verir, bozuk girdi çökertmez', () => {
  assert.throws(() => M.decode(Uint8Array.from([0x50, 0x4b]).buffer), /Excel/); assert.throws(() => M.decode(Uint8Array.from([0x25, 0x50]).buffer), /PDF/);
  for (const s of ['', ';;;', 'a;b\n1;2', 'Tarih;Tutar\nx;y']) assert.throws(() => M.readLedger(s), /bulunamadı|okunabilen/);
});

test('güvenlik: ağ yok, dış kaynak yok, HTML enjeksiyon kapısı yok', () => {
  const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = ['engine.js', 'app.js'].map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8')).join('\n');
  assert.match(html, /default-src 'none'/); assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(src|href)="https?:[^"]+\.(js|css)/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage/);
});
