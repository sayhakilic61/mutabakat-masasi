/* Arayüz. Dosyadan gelen her metin textContent ile basılır; HTML olarak yorumlanmaz. */
(function () {
  'use strict';
  const M = window.Mutabakat, $ = (id) => document.getElementById(id);
  const money = (k) => (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('-', '−');
  const signed = (k) => (k > 0 ? '+' : '') + money(k);
  const day = (t) => new Date(t).toLocaleDateString('tr-TR', { timeZone: 'UTC', day: '2-digit', month: 'short' });
  const files = { left: null, right: null };
  let res = null, tab = 'open', shown = 0;
  const PAGE = 100;

  function el(tag, cls, txt, kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined && txt !== null) e.textContent = txt;
    (kids || []).forEach((k) => k && e.appendChild(k));
    return e;
  }

  const line = (x) => el('div', 'ln', null, [el('span', 'd', day(x.t)), el('span', 't', [x.desc, x.ref].filter(Boolean).join(' · ') || 'Açıklama yok'), el('span', 'a', money(x.a))]);
  function item(g) {
    const side = (cls, name, rows, none) => el('div', 'side ' + cls, null, [el('span', 'who', name), ...(rows.length ? rows.map(line) : [el('p', 'none', none)])]);
    return el('li', g.type, null, [
      el('p', 'why', null, [el('strong', '', g.title), el('span', '', g.why), g.diff ? el('span', 'gap', 'Fark ' + signed(g.diff)) : null]),
      el('div', 'pair', null, [side('bank', 'Banka', g.left, 'Bankada karşılığı yok'), side('book', 'Defter', g.right, 'Defterde karşılığı yok')])]);
  }

  function views() {
    const twinL = new Set(res.twinsLeft), twinR = new Set(res.twinsRight), hintL = new Set(res.hints.filter((h) => h.side === 'left').map((h) => h.row.i)), hintR = new Set(res.hints.filter((h) => h.side === 'right').map((h) => h.row.i));
    const note = (x, twin, hint, base) => twin.has(x.i) ? 'Aynısından bir tane daha var, mükerrer olabilir' : hint.has(x.i) ? 'Birden fazla kombinasyon tutuyor, elle seç' : base;
    const g = (t) => res.groups.filter((x) => t.includes(x.type)).map((x) => ({ ...x, title: M.NAMES[x.type] }));
    return {
      open: [...res.openLeft.map((x) => ({ type: 'open', title: 'Defterde yok', why: note(x, twinL, hintL, 'Bankaya girmiş, kayda alınmamış'), left: [x], right: [] })),
        ...res.openRight.map((x) => ({ type: 'open', title: 'Bankada yok', why: note(x, twinR, hintR, 'Kayıtlı ama para hareketi görünmüyor'), left: [], right: [x] }))]
        .sort((a, b) => Math.abs((b.left[0] || b.right[0]).a) - Math.abs((a.left[0] || a.right[0]).a)),
      diff: g(['diff']).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)), multi: g(['batch', 'split']), exact: g(['exact'])
    };
  }
  const TABS = [['open', 'Açık'], ['diff', 'Tutar farklı'], ['multi', 'Toplu ve parçalı'], ['exact', 'Birebir']];
  const TIPS = { open: 'Karşılığı bulunamayan satırlar, büyükten küçüğe.', diff: 'Aynı işlem olduğu belli ama tutarı farklı satırlar.', multi: 'Bir satırın karşı tarafta birden çok satıra bölündüğü eşleşmeler.', exact: 'Tutarı aynı eşleşmeler.' };

  function list(reset) {
    const rows = views()[tab];
    if (reset) { shown = 0; $('list').replaceChildren(); }
    $('list').append(...(rows.length ? rows.slice(shown, shown + PAGE).map(item) : [el('li', 'empty', 'Bu grupta satır yok.')]));
    shown += PAGE; $('more').hidden = shown >= rows.length; $('tip').textContent = TIPS[tab];
  }

  function render() {
    const t = res.totals, v = views(), n = res.openLeft.length + res.openRight.length;
    $('verdict').textContent = t.diff === 0 && !n && !v.diff.length ? 'Tutuyor. Fark yok.' : t.diff === 0 ? `Toplamlar eşit ama ${n + v.diff.length} kalem incelenmeli` : `Fark ${money(Math.abs(t.diff))}. ${t.diff > 0 ? 'Banka fazla' : 'Defter fazla'}.`;
    // Fark denklemi: bileşenler her zaman toplam farka eşittir (testle güvence altında)
    const term = (op, k, label, to) => {
      const b = el(to ? 'button' : 'div', 'term', null, [el('b', '', op + money(k)), el('span', '', label)]);
      if (to) { b.type = 'button'; b.addEventListener('click', () => pick(to)); }
      return b;
    };
    const s = (k) => (k < 0 ? '−' : '+'), abs = Math.abs;
    $('eq').replaceChildren(term('', t.left, 'Banka toplamı'), term('−', t.right, 'Defter toplamı'), term('= ', t.diff, 'Fark'), el('div', 'because', 'Çünkü'),
      term(s(t.openLeft), abs(t.openLeft), `${res.openLeft.length} satır defterde yok`, 'open'), term(s(-t.openRight), abs(t.openRight), `${res.openRight.length} satır bankada yok`, 'open'), term(s(t.matchedDiff), abs(t.matchedDiff), `${v.diff.length} eşleşmede tutar farklı`, 'diff'));
    $('tabs').replaceChildren(...TABS.map(([id, name]) => { const b = el('button', '', `${name} ${v[id].length}`); b.type = 'button'; b.setAttribute('aria-pressed', String(id === tab)); b.addEventListener('click', () => pick(id)); return b; }));
    $('out').hidden = false; list(true);
  }
  function pick(id) { tab = id; [...$('tabs').children].forEach((b, i) => b.setAttribute('aria-pressed', String(TABS[i][0] === id))); list(true); }

  const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'err' : ''; };
  function go() {
    if (!files.left || !files.right) { say(files.left || files.right ? 'Şimdi diğer dosyayı seç.' : ''); return; }
    const num = (id, d, max) => { const v = parseFloat($(id).value.replace(',', '.')); return Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : d; };
    try {
      res = M.reconcile(files.left.rows, files.right.rows, { days: num('days', 3, 30), fee: num('fee', 3.5, 20) / 100 });
      const sk = files.left.skipped + files.right.skipped;
      tab = res.openLeft.length + res.openRight.length ? 'open' : 'diff'; render();
      say(`${files.left.rows.length} banka, ${files.right.rows.length} defter satırı karşılaştırıldı.${sk ? ` ${sk} satır okunamadığı için dışarıda kaldı.` : ''}`, false);
    } catch (e) { $('out').hidden = true; say(e.message, true); }
  }
  async function load(side, file) {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Dosya 10 MB sınırını aşıyor.');
      files[side] = M.readLedger(M.decode(await file.arrayBuffer())); $('n-' + side).textContent = `${file.name}, ${files[side].rows.length} satır`; go();
    } catch (e) { files[side] = null; $('out').hidden = true; say((side === 'left' ? 'Banka dosyası: ' : 'Defter dosyası: ') + e.message, true); }
  }

  // Örnek: uydurma firmalar, bilerek konmuş hatalar
  const BANK = `İşlem Tarihi;Açıklama;Tutar
02.11.2026;HAVALE DENIZ GIDA F-10231;18.450,00
03.11.2026;EFT KAYA INSAAT;42.300,75
05.11.2026;POS MAVI KIRTASIYE;9.752,50
06.11.2026;HAVALE CINAR LOJISTIK F-10238;5.640,00
09.11.2026;EFT ALTIN TEKSTIL;27.500,00
10.11.2026;GUNES ENERJI F-10244;15.000,00
12.11.2026;GUNES ENERJI F-10244;10.000,00
13.11.2026;HAVALE YILDIZ MEDIKAL;7.120,00
16.11.2026;KIRA ODEMESI KASIM;-22.000,00
17.11.2026;HESAP ISLETIM UCRETI;-184,50
18.11.2026;HAVALE DOGU TARIM F-10251;12.960,00
20.11.2026;FAST GELEN AHMET Y;3.300,00`;
  const BOOK = `Tarih;Cari Ünvan;Fatura No;Tutar
02.11.2026;Deniz Gıda;F-10231;18.450,00
01.11.2026;Kaya İnşaat;F-10232;12.300,25
02.11.2026;Kaya İnşaat;F-10233;19.500,50
02.11.2026;Kaya İnşaat;F-10234;10.500,00
05.11.2026;Mavi Kırtasiye;F-10236;9.950,00
06.11.2026;Çınar Lojistik;F-10238;5.460,00
08.11.2026;Altın Tekstil;F-10240;27.500,00
10.11.2026;Güneş Enerji;F-10244;25.000,00
13.11.2026;Yıldız Medikal;F-10247;7.120,00
13.11.2026;Yıldız Medikal;F-10247;7.120,00
15.11.2026;Kasım kira ödemesi;;-22.000,00
18.11.2026;Doğu Tarım;F-10251;12.960,00
24.11.2026;Lale Ajans;F-10255;14.400,00`;

  ['left', 'right'].forEach((s) => {
    $('f-' + s).addEventListener('change', (e) => { load(s, e.target.files[0]); e.target.value = ''; });
    const d = $('d-' + s);
    d.addEventListener('dragover', () => d.classList.add('over')); d.addEventListener('dragleave', () => d.classList.remove('over'));
    d.addEventListener('drop', (e) => { d.classList.remove('over'); load(s, e.dataTransfer.files[0]); });
  });
  ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
  ['days', 'fee'].forEach((id) => $(id).addEventListener('change', go));
  $('demo').addEventListener('click', () => { files.left = M.readLedger(BANK); files.right = M.readLedger(BOOK); $('n-left').textContent = 'Örnek banka hareketleri'; $('n-right').textContent = 'Örnek defter kayıtları'; go(); });
  $('more').addEventListener('click', () => list(false));
  $('save').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([M.toCSV(res)], { type: 'text/csv;charset=utf-8' })), a = el('a');
    a.href = url; a.download = 'mutabakat-sonucu.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('copy').addEventListener('click', async () => {
    const f = (x) => `- ${M.iso(x.t)}  ${M.tl(x.a)}  ${[x.desc, x.ref].filter(Boolean).join(' / ')}`;
    const txt = ['Mutabakatta karşılığını bulamadığımız kalemler:', ...(res.openLeft.length ? ['', 'Bankada var, kayıtta yok:', ...res.openLeft.map(f)] : []), ...(res.openRight.length ? ['', 'Kayıtta var, bankada yok:', ...res.openRight.map(f)] : [])].join('\n');
    try { await navigator.clipboard.writeText(txt); $('copy').textContent = 'Kopyalandı'; } catch (e) { $('copy').textContent = 'Kopyalanamadı'; }
    setTimeout(() => { $('copy').textContent = 'Açık kalemleri kopyala'; }, 2000);
  });
  window.__ornek = { BANK, BOOK };
})();
