/*
 * Mutabakat Masası - eşleştirme motoru
 * Saf fonksiyonlar: DOM yok, ağ yok, bağımlılık yok. Tutarlar kuruş (tam sayı) olarak tutulur; kayan nokta hatası olmaz.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mutabakat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400000, MAX_ROWS = 20000;
  const TR = { 'ı': 'i', 'İ': 'i', 'ş': 's', 'Ş': 's', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  const fold = (s) => String(s).replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => TR[c]).toLowerCase();

  // ---------- CSV okuma ----------
  function parseCSV(text, delim) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const endRow = () => { row.push(cell.trim()); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
      else if (c === delim) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n') { endRow(); if (rows.length > MAX_ROWS) throw new Error(`Dosya ${MAX_ROWS.toLocaleString('tr-TR')} satır sınırını aşıyor. Dönemi bölüp tekrar dene.`); }
      else if (c !== '\r') cell += c;
    }
    endRow();
    return rows;
  }

  function detectDelimiter(text) {
    const head = text.split('\n').slice(0, 40).join('\n');
    let best = ';', top = -1;
    for (const d of [';', '\t', ',', '|']) {
      const n = new Map();
      for (const r of parseCSV(head, d)) if (r.length >= 2) n.set(r.length, (n.get(r.length) || 0) + 1);
      const score = Math.max(0, ...n.values());
      if (score > top) { best = d; top = score; }
    }
    return best;
  }

  function parseDate(raw, monthFirst) {
    const s = String(raw).trim();
    let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T ].*)?$/.exec(s), y, mo, d;
    if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else {
      m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?:[T ].*)?$/.exec(s);
      if (!m) return null;
      [d, mo, y] = monthFirst ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]];
      if (y < 100) y += 2000;
    }
    const t = Date.UTC(y, mo - 1, d), dt = new Date(t);
    return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? t : null;
  }

  /** "1.234,56" -> 123456 (kuruş) */
  function parseAmount(raw) {
    let s = String(raw).replace(/[\s\u00a0]/g, '').replace(/(TRY|TL|₺|USD|EUR|\$|€)/gi, '').replace(/[−–]/g, '-'), sign = 1;
    if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
    if (s.endsWith('-')) { sign = -1; s = s.slice(0, -1); }
    if (s[0] === '-') { sign = -1; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const dot = s.lastIndexOf('.'), com = s.lastIndexOf(',');
    let int = s, dec = '';
    if (dot >= 0 && com >= 0) { const p = Math.max(dot, com); int = s.slice(0, p); dec = s.slice(p + 1); }
    else if (dot >= 0 || com >= 0) {
      const parts = s.split(dot >= 0 ? '.' : ',');
      const thousands = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3 && parts[0] !== '0';
      if (!thousands) { if (parts.length > 2) return null; [int, dec] = parts; }
    }
    if (/[.,]/.test(dec)) return null;
    const n = Number(int.replace(/[.,]/g, '')) * 100 + Math.round(Number('0.' + (dec || '0')) * 100);
    return Number.isSafeInteger(n) ? sign * n : null;
  }

  function columns(rows) {
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const h = rows[i].map(fold), pick = (re, not) => h.findIndex((x) => re.test(x) && !(not && not.test(x)));
      const c = { header: i, date: pick(/tarih|date/), debit: pick(/borc|debit|cikan/), credit: pick(/alacak|credit|giren/), amount: pick(/tutar|amount|meblag/, /bakiye|balance/) };
      c.ref = pick(/referans|dekont|fatura no|belge no|siparis|\bref\b|evrak|reference|invoice/);
      c.desc = pick(/aciklama|description|unvan|cari|musteri|detay|islem/, /tarih|date|tutar|\bno\b|tipi/);
      if (c.date >= 0 && (c.amount >= 0 || c.debit >= 0 || c.credit >= 0)) return c;
    }
    return null;
  }

  /** CSV -> [{ i, line, t, a (kuruş), desc, ref }] */
  function readLedger(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const rows = parseCSV(text, detectDelimiter(text)), c = columns(rows);
    if (!c) throw new Error('Başlık satırında Tarih ve Tutar (ya da Borç/Alacak) sütunları bulunamadı.');
    const body = rows.slice(c.header + 1);
    const mf = body.some((r) => { const m = /^(\d{1,2})[-./](\d{1,2})[-./]\d{2,4}/.exec(r[c.date] || ''); return m && +m[2] > 12; });
    const out = []; let skipped = 0;
    body.forEach((r, k) => {
      const t = parseDate(r[c.date] || '', mf);
      let a = c.amount >= 0 ? parseAmount(r[c.amount] || '') : null;
      if (a === null) {
        const d = c.debit >= 0 ? parseAmount(r[c.debit] || '') : null, cr = c.credit >= 0 ? parseAmount(r[c.credit] || '') : null;
        if (cr) a = Math.abs(cr); else if (d) a = -Math.abs(d);
      }
      if (t === null || !a) { skipped++; return; }
      const get = (x) => (x >= 0 ? (r[x] || '').replace(/\s+/g, ' ').slice(0, 160) : '');
      out.push({ i: out.length, line: c.header + 2 + k, t, a, desc: get(c.desc), ref: get(c.ref) });
    });
    if (!out.length) throw new Error('Dosyada okunabilen hareket yok.');
    return { rows: out, skipped };
  }

  // ---------- benzerlik ----------
  // Referans: içinde en az 4 rakam olan parçalar (FTR-2026-0147, 88412...). Tarih ve yıl sayılmaz.
  function refTokens(row) {
    const set = new Set();
    for (const w of fold(row.ref + ' ' + row.desc).split(/[^a-z0-9-]+/)) {
      const digits = w.replace(/\D/g, '').replace(/^0+/, '');
      if (digits.length >= 4 && !/^20\d\d$/.test(digits)) set.add(digits);
    }
    return set;
  }
  const STOP = new Set('ltd sti san tic ve anonim limited sirketi as havale eft fast gelen giden odeme odemesi tahsilat fatura bedeli no ile icin'.split(' '));
  const words = (row) => new Set(fold(row.desc).split(/[^a-z]+/).filter((w) => w.length > 2 && !STOP.has(w)));
  function affinity(x, y) {
    let ref = 0; for (const r of x.refs) if (y.refs.has(r)) ref = 1;
    let common = 0; for (const w of x.words) if (y.words.has(w)) common++;
    const name = common / Math.max(1, Math.min(x.words.size, y.words.size));
    return { ref, name };
  }

  // ---------- alt küme toplamı ----------
  /** Toplamı target olan en küçük (2..max) alt kümeyi bulur. Birden fazla çözüm varsa { ambiguous:true }. */
  function subset(items, target, max, budget) {
    const list = items.filter((x) => Math.sign(x.a) === Math.sign(target) && Math.abs(x.a) < Math.abs(target)).sort((p, q) => Math.abs(q.a) - Math.abs(p.a));
    const T = Math.abs(target), v = list.map((x) => Math.abs(x.a)), tail = new Array(v.length + 1).fill(0);
    for (let i = v.length - 1; i >= 0; i--) tail[i] = tail[i + 1] + v[i];
    let steps = budget || 200000, hits = [];
    const walk = (i, left, pick, size) => {
      if (hits.length > 1 || --steps < 0) return;
      if (left === 0) { if (pick.length === size) hits.push(pick.slice()); return; }
      if (pick.length === size || i >= v.length || tail[i] < left || v[i] * (size - pick.length) < left) return;
      if (v[i] <= left) { pick.push(i); walk(i + 1, left - v[i], pick, size); pick.pop(); }
      walk(i + 1, left, pick, size);
    };
    for (let size = 2; size <= max; size++) {
      hits = []; walk(0, T, [], size);
      if (steps < 0) return null; // arama bitmedi: emin olmadan öneri yapma
      if (hits.length === 1) return { rows: hits[0].map((k) => list[k]) };
      if (hits.length > 1) return { ambiguous: true };
    }
    return null;
  }

  // ---------- mutabakat ----------
  /**
   * left: banka, right: defter. opts: { days: valör farkı, fee: izin verilen kesinti oranı (0.03 = %3) }
   * Dönen gruplar: { type, left:[], right:[], diff, days, why }
   */
  function reconcile(left, right, opts) {
    const days = opts && opts.days !== undefined ? opts.days : 3, fee = opts && opts.fee !== undefined ? opts.fee : 0.035;
    const prep = (l) => l.map((x) => ({ ...x, refs: refTokens(x), words: words(x) }));
    const L = prep(left), R = prep(right), usedL = new Set(), usedR = new Set(), groups = [], hints = [];
    const gap = (x, y) => Math.round(Math.abs(x.t - y.t) / DAY);
    const add = (type, l, r, why) => {
      l.forEach((x) => usedL.add(x.i)); r.forEach((x) => usedR.add(x.i));
      const sum = (g) => g.reduce((a, x) => a + x.a, 0);
      groups.push({ type, left: l, right: r, diff: sum(l) - sum(r), days: Math.max(0, ...l.flatMap((x) => r.map((y) => gap(x, y)))), why });
    };
    const clean = (list) => list.map(({ refs, words: w, ...x }) => x);

    // 1) Birebir: aynı tutar. En güçlü kanıt önce eşleşir, böylece aynı tutarlı satırlar birbirini çalmaz.
    const byAmount = new Map();
    R.forEach((y) => { if (!byAmount.has(y.a)) byAmount.set(y.a, []); byAmount.get(y.a).push(y); });
    const pairs = [];
    for (const x of L) for (const y of byAmount.get(x.a) || []) {
      const g = gap(x, y), f = affinity(x, y);
      if (g > days && !(f.ref && g <= 45)) continue;
      pairs.push({ x, y, g, f, s: f.ref * 100 + f.name * 40 - g });
    }
    pairs.sort((p, q) => q.s - p.s || p.x.i - q.x.i || p.y.i - q.y.i);
    for (const { x, y, g, f } of pairs) {
      if (usedL.has(x.i) || usedR.has(y.i)) continue;
      add('exact', [x], [y], [f.ref ? 'referans aynı' : f.name >= 0.5 ? 'ad benziyor' : 'yalnızca tutar ve tarih tutuyor', g ? `${g} gün fark` : 'aynı gün'].join(', '));
    }

    // 2) Aynı referans, farklı tutar: kesinti, eksik ödeme ya da yazım hatası
    for (const x of L) {
      if (usedL.has(x.i)) continue;
      const y = R.find((r) => !usedR.has(r.i) && Math.sign(r.a) === Math.sign(x.a) && affinity(x, r).ref);
      if (!y) continue;
      // Aynı referanslı başka satırlar varsa bu parçalı ödemedir, 3. adıma bırak
      if (L.filter((l) => !usedL.has(l.i) && affinity(l, y).ref).length > 1 || R.filter((r) => !usedR.has(r.i) && affinity(x, r).ref).length > 1) continue;
      add('diff', [x], [y], explain(x.a, y.a));
    }

    // 3) Toplu tahsilat ve parçalı ödeme: bir satır = birden çok satırın toplamı
    const many = (one, pool, usedOne, usedPool, flip) => {
      for (const x of one) {
        if (usedOne.has(x.i)) continue;
        const free = pool.filter((y) => !usedPool.has(y.i) && (gap(x, y) <= days || affinity(x, y).ref));
        const strong = free.filter((y) => { const f = affinity(x, y); return f.ref || f.name >= 0.5; });
        let hit = strong.length > 1 ? subset(strong, x.a, 8) : null, why = 'ad ya da referans ortak';
        if (!hit && free.length <= 60) { hit = subset(free, x.a, 5); why = 'toplam tutuyor, elle doğrula'; }
        if (!hit) continue;
        if (hit.ambiguous) { hints.push({ side: flip ? 'right' : 'left', row: clean([x])[0] }); continue; }
        const label = `${hit.rows.length} satırın toplamı, ${why}`;
        if (flip) add('split', hit.rows, [x], label); else add('batch', [x], hit.rows, label);
      }
    };
    many(L, R, usedL, usedR, false);
    many(R, L, usedR, usedL, true);

    // 4) Kesintili geçen tahsilat (POS komisyonu, havale ücreti): küçük fark + ad benzerliği
    for (const x of L) {
      if (usedL.has(x.i)) continue;
      const c = R.filter((y) => !usedR.has(y.i) && Math.sign(y.a) === Math.sign(x.a) && gap(x, y) <= days && Math.abs(x.a - y.a) <= Math.abs(y.a) * fee && affinity(x, y).name >= 0.5);
      if (c.length === 1) add('diff', [x], [c[0]], explain(x.a, c[0].a));
    }

    // Aynı tarafta mükerrer kayıt şüphesi: eşleşmeyen satırın birebir ikizi var mı?
    const twins = (list, used) => list.filter((x) => !used.has(x.i) && list.some((y) => y.i !== x.i && y.a === x.a && gap(x, y) <= 1 && ((x.refs.size && affinity(x, y).ref) || (x.desc && x.desc === y.desc)))).map((x) => x.i);
    const openL = L.filter((x) => !usedL.has(x.i)), openR = R.filter((y) => !usedR.has(y.i));
    const sum = (l) => l.reduce((a, x) => a + x.a, 0);
    return {
      groups: groups.map((g) => ({ ...g, left: clean(g.left), right: clean(g.right) })),
      openLeft: clean(openL), openRight: clean(openR), twinsLeft: twins(L, usedL), twinsRight: twins(R, usedR), hints,
      totals: { left: sum(L), right: sum(R), diff: sum(L) - sum(R), openLeft: sum(openL), openRight: sum(openR), matchedDiff: groups.reduce((a, g) => a + g.diff, 0) }
    };
  }

  function explain(bank, book) {
    const d = Math.abs(bank - book), a = String(Math.abs(bank)), b = String(Math.abs(book));
    // Rakam yer değişimi klasik yazım hatasıdır: 5.460 yerine 5.640. Fark her zaman 9'a bölünür.
    if (d % 9 === 0 && a.length === b.length && [...a].sort().join('') === [...b].sort().join('')) return 'rakamlar yer değiştirmiş olabilir';
    if (Math.abs(bank) === Math.abs(book) * 10 || Math.abs(book) === Math.abs(bank) * 10) return 'bir sıfır eksik ya da fazla olabilir';
    const pct = (d / Math.abs(book)) * 100;
    if (Math.abs(bank) < Math.abs(book)) return pct <= 5 ? `%${pct.toFixed(2).replace('.', ',')} kesinti: komisyon ya da masraf olabilir` : 'eksik ödeme';
    return 'fazla ödeme';
  }

  // ---------- dışa aktarma ----------
  const tl = (k) => (k < 0 ? '-' : '') + String(Math.floor(Math.abs(k) / 100)) + ',' + String(Math.abs(k) % 100).padStart(2, '0');
  const iso = (t) => { const d = new Date(t).toISOString(); return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`; };
  // =, +, -, @ ile başlayan metin Excel'de formül olarak çalışabilir; başına ' konur.
  const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+,\d\d$/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const NAMES = { exact: 'Birebir', diff: 'Tutar farklı', batch: 'Toplu tahsilat', split: 'Parçalı ödeme' };

  function toCSV(res) {
    const out = [['Durum', 'Grup', 'Kaynak', 'Satır', 'Tarih', 'Açıklama', 'Referans', 'Tutar', 'Grup farkı', 'Not']];
    const put = (st, g, src, x, diff, why) => out.push([st, g, src, x.line, iso(x.t), x.desc, x.ref, tl(x.a), diff, why]);
    res.groups.forEach((g, k) => { g.left.forEach((x) => put(NAMES[g.type], k + 1, 'Banka', x, tl(g.diff), g.why)); g.right.forEach((x) => put(NAMES[g.type], k + 1, 'Defter', x, tl(g.diff), g.why)); });
    res.openLeft.forEach((x) => put('Açık', '', 'Banka', x, '', res.twinsLeft.includes(x.i) ? 'mükerrer olabilir' : 'defterde yok'));
    res.openRight.forEach((x) => put('Açık', '', 'Defter', x, '', res.twinsRight.includes(x.i) ? 'mükerrer olabilir' : 'bankada yok'));
    return '\uFEFF' + out.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('Bu bir Excel dosyası. Excel\'de "Farklı Kaydet > CSV" ile çevirip tekrar dene.');
    if (b[0] === 0x25 && b[1] === 0x50) throw new Error('Bu bir PDF. CSV olarak indirip tekrar dene.');
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1254').decode(b); }
  }

  return { parseCSV, parseDate, parseAmount, readLedger, refTokens, subset, reconcile, explain, toCSV, decode, tl, iso, NAMES, DAY };
});
