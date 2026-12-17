// Biblioscope 文献ノート書き出しページの試験: node tests/export.js （要 Playwright + Chromium）
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const page = fs.readFileSync(path.join(__dirname, '..', 'export.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-export-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(page); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const n = (id, book, extra = {}) => ({id, book, author: '', translator: '', edition: '', volume: '', page: '', topic: '', claim: '', quote: '', concept: '', question: '', connection: '', priority: false, created: '2026-12-17T00:00:00.000Z', updated: '2026-12-17T00:00:00.000Z', ...extra});
// 素朴なCSVパーサ（試験用）
function parseCsv(s) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\r') {}
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  return rows;
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const b = await chromium.launch(), ctx = await b.newContext({acceptDownloads: true});
  const errs = [], reqs = [];
  ctx.on('request', r => reqs.push(r.url()));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(origin + '/export.html');
  const notes = [
    n('aaaaaaaa-1', '大衆の反逆', {author: 'オルテガ・イ・ガセット', translator: '佐々木孝', edition: '岩波文庫 / 2020', page: 'p.12', topic: '大衆の定義', claim: '主張1', quote: '「一行目」\n「二行目」', question: '自分の疑問', priority: true}),
    n('bbbbbbbb-2', '大衆の反逆', {author: 'オルテガ・イ・ガセット', translator: '佐々木孝', edition: '岩波文庫 / 2020', page: 'p.40', topic: '貴族', claim: '主張2', created: '2026-12-18T00:00:00.000Z'}),
    n('cccccccc-3', '同名書', {author: 'A', translator: '甲'}),
    n('dddddddd-4', '同名書', {author: 'A', translator: '乙'}),
    n('eeeeeeee-5', '=HYPERLINK("x")', {author: '著者, "引用符"'}),
    n('ffffffff-6', ''),
  ];
  fs.writeFileSync(path.join(tmp, 'bk.json'), '\uFEFF' + JSON.stringify({version: 2, notes, deleted: [], books: []}));
  await p.setInputFiles('#file', path.join(tmp, 'bk.json'));
  await p.waitForSelector('#out:not([hidden])');
  ok((await p.textContent('#msg')).startsWith('4冊（メモ 5件）'), '書名なしを除き、書名・著者・訳者・版で4冊に分ける');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]);
  const raw = fs.readFileSync(await dl.path(), 'utf8');
  ok(raw[0] === '\uFEFF', 'CSVの先頭にBOM（Excel・Safariでの文字化け防止）');
  const rows = parseCsv(raw.slice(1));
  ok(rows[0].join(',') === '文献名,著者,版・訳者,対象範囲,読書状態,階層,再読,要旨', '見出しは文献ノートDBのプロパティ名');
  const taishu = rows.find(r => r[0] === '大衆の反逆');
  ok(taishu && taishu[1] === 'オルテガ・イ・ガセット' && taishu[2] === '岩波文庫 / 2020 / 佐々木孝 訳', '著者・版・訳者');
  ok(taishu[3] === 'p.12、p.40' && taishu[4] === '点検読書' && taishu[5] === '点検' && taishu[6] === 'Yes' && taishu[7] === '大衆の定義 / 貴族', '対象範囲・読書状態・階層・再読・要旨');
  ok(rows.filter(r => r[0] === '同名書').length === 2, '同名の異訳は別の行');
  const inj = rows.find(r => r[0].includes('HYPERLINK'));
  ok(inj && inj[0] === "'=HYPERLINK(\"x\")" && inj[1] === '著者, "引用符"', '式として解釈されない／カンマ・引用符を正しく囲む');
  ok(rows.length === 5, '見出し＋4行');
  const ta = await p.getByLabel('大衆の反逆の本文用Markdown').inputValue();
  ok(ta.includes('### p.12 · 大衆の定義 ★精読候補') && ta.includes('`ID aaaaaaaa`'), '本文Markdown：箇所・精読候補・短いID');
  ok(ta.indexOf('**著者の主張**') < ta.indexOf('**疑問・批判（自分の解釈）**') && ta.includes('> 「一行目」\n> 「二行目」'), '本文Markdown：著者側→自分の解釈の順、引用は引用ブロック');
  await p.check('#onlyPriority');
  ok((await p.textContent('#msg')).startsWith('1冊'), '精読候補を含む本だけに絞れる');
  fs.writeFileSync(path.join(tmp, 'bad.json'), 'nope');
  await p.setInputFiles('#file', path.join(tmp, 'bad.json')); await p.waitForTimeout(200);
  ok((await p.textContent('#msg')).includes('読めませんでした') && await p.isHidden('#out'), '壊れたJSONは案内');
  ok(reqs.every(u => u.startsWith(origin + '/') || u.startsWith('blob:')), '外部通信なし');
  ok(errs.length === 0, 'JSエラー/CSP違反なし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
