// Biblioscope 本のプリセットの試験: node tests/presets.js （要 Playwright + Chromium）
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-presets-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const pick = async (p, title) => { await p.fill('#book', title); await p.dispatchEvent('#book', 'change'); };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port, url = origin + '/index.html';
  const b = await chromium.launch();
  const errs = [], reqs = [], dialogs = [];
  const ctx = await b.newContext({acceptDownloads: true});
  ctx.on('request', r => reqs.push(r.url()));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await p.goto(url); await p.evaluate(() => localStorage.clear()); await p.reload();

  ok((await p.textContent('#presetCount')) === '(0)', '最初は登録0冊');
  await p.click('#addPreset');
  ok((await p.textContent('#lookupMsg')).includes('先に書名'), '書名が空なら登録しない');

  await p.fill('#book', '差異と反復'); await p.fill('#author', 'ジル・ドゥルーズ'); await p.fill('#translator', '財津理'); await p.fill('#edition', '河出文庫 / 2007'); await p.fill('#volume', '上');
  await p.click('#addPreset');
  ok((await p.textContent('#lookupMsg')).includes('登録しました'), '「この本を登録」で登録');
  await p.fill('#book', '社会システム'); await p.fill('#author', 'ニクラス・ルーマン'); await p.fill('#translator', '馬場靖雄'); await p.fill('#edition', ''); await p.fill('#volume', '');
  await p.click('#addPreset');
  ok((await p.textContent('#presetCount')) === '(2)', '2冊登録');
  ok(await p.evaluate(() => [...document.querySelectorAll('#books option')].map(o => o.value).includes('差異と反復')), '書名の候補に出る');

  // 新規に戻して、書名を選ぶだけで入る
  await p.click('#reset');
  for (const f of ['book', 'author', 'translator', 'edition', 'volume']) await p.fill('#' + f, '');
  await pick(p, '差異と反復');
  ok(await p.inputValue('#author') === 'ジル・ドゥルーズ' && await p.inputValue('#translator') === '財津理' && await p.inputValue('#edition') === '河出文庫 / 2007' && await p.inputValue('#volume') === '上', '書名を選ぶと著者・訳者・版・巻が入る');
  // 別の本に切り替えると前の本の書誌を残さない
  await pick(p, '社会システム');
  ok(await p.inputValue('#author') === 'ニクラス・ルーマン' && await p.inputValue('#edition') === '' && await p.inputValue('#volume') === '', '別の登録本に切り替えると書誌も入れ替わる');
  await p.fill('#claim', '主張'); await p.click('button[type=submit]'); await p.waitForTimeout(300);
  ok(await p.locator('#notes article').count() === 1, 'そのまま保存できる');

  // 更新
  await pick(p, '差異と反復'); await p.fill('#volume', '下'); await p.click('#addPreset');
  ok((await p.textContent('#lookupMsg')).includes('更新しました') && (await p.textContent('#presetCount')) === '(2)', '同じ書名は上書き更新（重複しない）');

  // 再読込後も残る
  await p.reload();
  ok((await p.textContent('#presetCount')) === '(2)', '再読込後も登録が残る');

  // バックアップと復元
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#json')]);
  const bk = path.join(tmp, 'bk.json'); fs.copyFileSync(await dl.path(), bk);
  const j = JSON.parse(fs.readFileSync(bk, 'utf8').slice(1));
  ok(j.version === 2 && Array.isArray(j.books) && j.books.length === 2, 'JSONバックアップに登録した本を含める');
  const ctx2 = await b.newContext(); const q = await ctx2.newPage();
  q.on('pageerror', e => errs.push(e.message)); q.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await q.goto(url);
  dialogs.length = 0;
  await q.setInputFiles('#file', bk); await q.waitForTimeout(300);
  ok(dialogs.some(m => m.includes('登録した本 2冊（新規 2冊）')), '読込確認に登録した本の件数');
  ok((await q.textContent('#presetCount')) === '(2)', '空の端末に登録した本も復元');
  await pick(q, '差異と反復');
  ok(await q.inputValue('#volume') === '下', '復元した登録で書誌が入る');
  // v1形式（books なし）も従来どおり読める
  fs.writeFileSync(path.join(tmp, 'v1.json'), JSON.stringify({version: 1, notes: j.notes}));
  await q.setInputFiles('#file', path.join(tmp, 'v1.json')); await q.waitForTimeout(300);
  ok((await q.textContent('#presetCount')) === '(2)', 'booksのないJSONでも登録は消えない');
  // 壊れた登録データは無視
  await q.evaluate(() => localStorage.setItem('biblioscope.books.v1', JSON.stringify([{book: ''}, 3, null, {book: '有効', author: 5}])));
  await q.reload();
  ok((await q.textContent('#presetCount')) === '(1)', '壊れた登録は除外して表示');
  await ctx2.close();

  // 削除（メモは消えない）
  await p.locator('#presetBox summary').click();
  await p.locator('#presetList div').filter({hasText: '社会システム'}).getByRole('button', {name: '削除'}).click();
  ok((await p.textContent('#presetCount')) === '(1)' && await p.locator('#notes article').count() === 1, '登録を削除してもメモは残る');

  ok(reqs.every(u => u.startsWith(origin + '/') || u.startsWith('blob:')), '外部通信なし');
  ok(errs.length === 0, 'JSエラーなし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
