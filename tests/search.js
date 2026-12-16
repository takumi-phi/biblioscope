// Biblioscope 書名検索の試験: node tests/search.js （要 Playwright + Chromium）
// Google Books への通信は page.route で模擬応答に差し替える（実際の外部通信はしない）。
const http = require('http'), fs = require('fs'), path = require('path');
const {chromium} = require('playwright');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const SAMPLE = {items: [
  {volumeInfo: {title: '差異と反復', authors: ['ジル・ドゥルーズ', '財津理'], publisher: '河出書房新社', publishedDate: '2007-10-05'}},
  {volumeInfo: {title: '差異と反復', authors: ['ジル・ドゥルーズ', '財津理'], publisher: '河出書房新社', publishedDate: '2007-10-05'}},
  {volumeInfo: {title: '差異と反復 下', authors: ['ジル・ドゥルーズ'], publisher: '河出書房新社', publishedDate: '2007'}},
  {volumeInfo: {title: '<img src=x onerror=alert(1)>', authors: [{bad: 1}], publishedDate: 2020}},
  {volumeInfo: {}},
]};

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port, url = origin + '/index.html';
  const b = await chromium.launch();
  const ctx = await b.newContext({acceptDownloads: true});
  const errs = [], csp = [], sent = [];
  let mode = 'ok';
  await ctx.route('https://www.googleapis.com/**', route => {
    sent.push(route.request().url());
    if (mode === '429') return route.fulfill({status: 429, contentType: 'application/json', body: '{"error":{"code":429}}', headers: {'access-control-allow-origin': '*'}});
    if (mode === '403') return route.fulfill({status: 403, contentType: 'application/json', body: '{"error":{"code":403}}', headers: {'access-control-allow-origin': '*'}});
    if (mode === 'empty') return route.fulfill({status: 200, contentType: 'application/json', body: '{"totalItems":0}', headers: {'access-control-allow-origin': '*'}});
    if (mode === 'down') return route.abort('internetdisconnected');
    return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE), headers: {'access-control-allow-origin': '*'}});
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (/Content Security Policy/.test(t)) csp.push(t); else if (!/^Failed to load resource/.test(t)) errs.push(t); } });
  p.on('dialog', d => { errs.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(url);
  await p.evaluate(() => localStorage.clear()); await p.reload();
  ok(sent.length === 0, '開いただけでは通信しない');

  await p.click('#lookup');
  ok((await p.textContent('#lookupMsg')).includes('先に書名'), '書名が空なら通信せず案内');
  ok(sent.length === 0, '空の検索は通信しない');

  await p.fill('#claim', '送ってはいけない本文');
  await p.fill('#book', '差異と反復');
  await p.click('#lookup');
  await p.waitForSelector('#bookResults button');
  const u = new URL(sent[0]);
  ok(u.origin + u.pathname === 'https://www.googleapis.com/books/v1/volumes', '通信先はGoogle Books');
  ok(u.searchParams.get('q') === 'intitle:差異と反復' && !u.searchParams.has('key'), '送るのは書名だけ（キー未設定）');
  ok(!sent[0].includes(encodeURIComponent('送ってはいけない')), 'メモ本文は送らない');
  const items = await p.locator('#bookResults button').allTextContents();
  ok(items.length === 3, '重複・書名なしを除いて候補3件 ' + items.length);
  ok(items.some(t => t.includes('<img')) && await p.locator('#bookResults img').count() === 0, '候補はテキストとして表示（HTMLとして解釈しない）');
  await p.locator('#bookResults button').first().click();
  ok(await p.inputValue('#book') === '差異と反復', '選ぶと書名を入れる');
  ok(await p.inputValue('#author') === 'ジル・ドゥルーズ、財津理', '著者を入れる');
  ok(await p.inputValue('#edition') === '河出書房新社 / 2007', '版に出版社 / 年');
  ok(await p.inputValue('#claim') === '送ってはいけない本文', '本文はそのまま');
  ok(await p.locator('#bookResults button').count() === 0, '選んだら候補を閉じる');
  await p.click('button[type=submit]'); await p.waitForTimeout(300);
  ok(await p.locator('#notes article').count() === 1, '検索で埋めたまま保存できる');

  // APIキー
  await p.click('#lookupSettings summary');
  await p.fill('#booksKey', 'TESTKEY123'); await p.click('#saveKey');
  await p.reload();
  ok(await p.inputValue('#booksKey') === 'TESTKEY123', 'APIキーを端末に保存');
  await p.fill('#book', '差異'); await p.click('#lookup'); await p.waitForSelector('#bookResults button');
  ok(new URL(sent[sent.length - 1]).searchParams.get('key') === 'TESTKEY123', 'キーがあれば付けて送る');
  await p.click('#reset');
  ok(await p.locator('#bookResults button').count() === 0, '「新規に戻る」で候補を消す');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#json')]);
  ok(!fs.readFileSync(await dl.path(), 'utf8').includes('TESTKEY123'), 'APIキーはJSONバックアップに含めない');

  // 失敗時
  mode = '429'; await p.fill('#book', '差異'); await p.click('#lookup'); await p.waitForTimeout(300);
  ok((await p.textContent('#lookupMsg')).includes('このキーの1日の上限'), 'キーありの429はキーの上限として案内');
  mode = '403'; await p.click('#lookup'); await p.waitForTimeout(300);
  ok((await p.textContent('#lookupMsg')).includes('APIキーが使えませんでした'), 'キーが無効（403）なら確認を促す');
  await p.evaluate(() => { document.getElementById('lookupSettings').open = true; });
  await p.fill('#booksKey', ''); await p.click('#saveKey');
  await p.evaluate(() => { document.getElementById('lookupSettings').open = false; });
  mode = '429'; await p.click('#lookup'); await p.waitForTimeout(300);
  const m429 = await p.textContent('#lookupMsg');
  ok(m429.includes('APIキーの設定が必要') && m429.includes('この本を登録'), 'キーなしの429はキー設定とプリセットへ誘導');
  ok(await p.evaluate(() => document.getElementById('lookupSettings').open), 'キーなしの429で設定欄を開く');
  ok(new URL(sent[sent.length - 1]).searchParams.get('key') === null, 'キーを消したら送らない');
  mode = 'empty'; await p.click('#lookup'); await p.waitForTimeout(300);
  ok((await p.textContent('#lookupMsg')).includes('見つかりません'), '0件の案内');
  mode = 'down'; await p.click('#lookup'); await p.waitForTimeout(300);
  ok((await p.textContent('#lookupMsg')).includes('通信できません'), 'オフライン時の案内');
  ok(!(await p.isDisabled('#lookup')), '失敗後もボタンが戻る');

  // CSP：Google Books以外への通信はブラウザが止める
  const blocked = await p.evaluate(() => fetch('https://example.com/').then(() => false, () => true));
  ok(blocked, 'Google Books以外への通信はCSPで遮断');
  ok(csp.length >= 1, 'CSP違反として記録される');

  ok(errs.length === 0, 'JSエラーなし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
