// Biblioscope 集計ページの試験: node tests/stats.js （要 Playwright + Chromium）
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const page = fs.readFileSync(path.join(__dirname, '..', 'stats.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-stats-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(page); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const n = (id, book, created, extra = {}) => ({id, book, author: '', translator: '', edition: '', volume: '', page: '', topic: '', claim: 'ひみつの本文', quote: '', concept: '', question: '', connection: '', priority: false, created, updated: created, ...extra});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const b = await chromium.launch(), ctx = await b.newContext();
  const errs = [], reqs = [];
  ctx.on('request', r => reqs.push(r.url()));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(origin + '/stats.html');
  const notes = [
    n('a', '大衆の反逆', '2026-12-16T14:59:00.000Z', {page: 'p.1'}),            // 12/16 23:59 JST → 期間外
    n('b', '大衆の反逆', '2026-12-16T15:00:00.000Z', {page: 'p.2', priority: true}), // 12/17 00:00 JST
    n('c', '大衆の反逆', '2026-12-17T00:00:00.000Z', {quote: '「q」'}),          // 12/17
    n('d', '差異と反復', '2026-12-18T23:00:00.000Z'),                            // 12/19 08:00 JST
    n('e', '差異と反復', '2026-12-30T14:59:00.000Z'),                            // 12/30 23:59 JST
    n('f', '差異と反復', '2026-12-30T15:00:00.000Z'),                            // 12/31 → 期間外
    n('g', '壊れ', 'not-a-date'),
  ];
  fs.writeFileSync(path.join(tmp, 'bk.json'), '\uFEFF' + JSON.stringify({version: 2, notes, deleted: [], books: []}));
  await p.setInputFiles('#file', path.join(tmp, 'bk.json'));
  await p.waitForSelector('#out:not([hidden])');
  ok(await p.textContent('#total') === '4件', '期間中のメモ4件（日本時間で期間を判定、日付の壊れたメモは除外）');
  ok(await p.textContent('#days') === '3日 / 14日', 'メモがある日 3日 / 14日');
  ok(await p.textContent('#perDay') === '1.3件', '1日あたり1.3件');
  ok(await p.textContent('#prio') === '1件', '精読候補1件');
  const rows = await p.locator('#byDay tr').allTextContents();
  ok(rows.length === 14 && rows[0].startsWith('12/17（木）2') && rows[2].startsWith('12/19（土）1') && rows[13].startsWith('12/30（水）1'), '日ごとの件数（曜日つき・14行）');
  const fields = await p.locator('#byField tr').allTextContents();
  ok(fields.some(t => t === 'ページ・章1件25%') && fields.some(t => t === '引用1件25%') && fields.some(t => t === '著者の主張4件100%') && fields.some(t => t === '研究接続0件0%'), '欄ごとの記入率');
  const books = await p.locator('#byBook tr').allTextContents();
  ok(books[0] === '大衆の反逆21' && books[1] === '差異と反復20', '本ごとの件数・精読候補');
  ok(!(await p.textContent('body')).includes('ひみつの本文'), 'メモの本文は表示しない');
  await p.fill('#to', '2026-12-17'); await p.dispatchEvent('#to', 'change');
  ok(await p.textContent('#total') === '2件' && await p.locator('#byDay tr').count() === 1, '期間を変えると集計し直す');
  await p.fill('#to', '2026-12-01'); await p.dispatchEvent('#to', 'change');
  ok((await p.textContent('#msg')).includes('確かめて') && await p.isHidden('#out'), '開始日が終了日より後なら案内');
  fs.writeFileSync(path.join(tmp, 'bad.json'), '{oops');
  await p.setInputFiles('#file', path.join(tmp, 'bad.json')); await p.waitForTimeout(200);
  ok((await p.textContent('#msg')).includes('読めませんでした'), '壊れたJSONは案内');
  ok(reqs.every(u => u.startsWith(origin + '/')), '外部通信なし');
  ok(errs.length === 0, 'JSエラー/CSP違反なし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
