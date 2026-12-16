// Biblioscope 2端末の同期試験: node tests/sync.js （要 Playwright + Chromium）
// iPhone と iPad を別々の保存領域（ブラウザ文脈）とみなし、JSONの書き出し→読込を往復して両方が同じ内容になるか確かめる。
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-sync-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const b = await chromium.launch();
  const errs = [];
  const device = async () => {
    const ctx = await b.newContext({acceptDownloads: true}), p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto(url); return p;
  };
  const add = async (p, book, claim) => { await p.fill('#book', book); await p.fill('#claim', claim); await p.click('button[type=submit]'); await p.waitForTimeout(200); };
  const exportTo = async (p, name) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#json')]); const f = path.join(tmp, name); fs.copyFileSync(await d.path(), f); return f; };
  const importFrom = async (p, f) => { await p.setInputFiles('#file', f); await p.waitForTimeout(400); };
  const state = p => p.evaluate(() => ({
    notes: JSON.parse(localStorage.getItem('biblioscope.notes.v1')).map(n => n.id + ':' + n.claim).sort(),
    books: JSON.parse(localStorage.getItem('biblioscope.books.v1') || '[]').map(x => x.book).sort(),
  }));

  const phone = await device(), pad = await device();
  // 共通の出発点：iPadのメモをiPhoneへ
  await add(pad, '差異と反復', '共通1');
  await add(pad, '差異と反復', 'あとで消す');
  await importFrom(phone, await exportTo(pad, 'start.json'));
  ok((await state(phone)).notes.length === 2, '出発点：両端末に2件');

  // それぞれで1週間分の作業
  await add(phone, '社会システム', 'iPhoneで追加');
  await phone.fill('#book', '社会システム'); await phone.fill('#author', 'ルーマン'); await phone.click('#addPreset');
  await add(pad, '存在と時間', 'iPadで追加');
  await pad.locator('#notes article').filter({hasText: 'あとで消す'}).getByRole('button', {name: '削除'}).click(); await pad.waitForTimeout(300);
  await pad.locator('#notes article').filter({hasText: '共通1'}).getByRole('button', {name: '編集'}).click();
  await pad.fill('#claim', '共通1（iPadで修正）'); await pad.click('button[type=submit]'); await pad.waitForTimeout(300);

  // 週1回の同期：iPhone → iPad、iPad → iPhone
  await importFrom(pad, await exportTo(phone, 'phone.json'));
  await importFrom(phone, await exportTo(pad, 'pad.json'));
  const sp = await state(phone), sd = await state(pad);
  ok(JSON.stringify(sp) === JSON.stringify(sd), '同期後、両端末の内容が一致');
  ok(sp.notes.length === 3, '件数3（追加2・削除1が反映、重複なし） ' + sp.notes.length);
  ok(sp.notes.some(x => x.endsWith('共通1（iPadで修正）')) && !sp.notes.some(x => x.endsWith(':共通1')), '編集は新しい方が残る');
  ok(!sp.notes.some(x => x.includes('あとで消す')), 'iPadで消したメモはiPhoneでも消える');
  ok(sd.books.includes('社会システム'), 'iPhoneで登録した本がiPadにも入る');
  // もう一度同期しても変わらない
  await importFrom(pad, await exportTo(phone, 'phone2.json'));
  ok(JSON.stringify(await state(pad)) === JSON.stringify(sd), '2回同期しても重複しない');

  ok(errs.length === 0, 'JSエラーなし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
