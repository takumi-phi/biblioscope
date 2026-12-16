// Biblioscope 空からの復元・狭い画面の試験: node tests/restore.js （要 Playwright + Chromium）
// 1) メモ・削除記録のある環境AからJSONを書き出し、保存領域が空の環境B（新しいブラウザ文脈）で読み込む。
//    iPadのSafariタブ→ホーム画面アプリへの移行、Safariの7日制限で消えた後の復元を想定。
// 2) iPhone幅（320/390/430px）で横はみ出しがなく、入力欄が16px以上（iOSのフォーカス時自動拡大を防ぐ）か。
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-restore-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const FIELDS = ['id','book','author','translator','edition','volume','page','topic','claim','quote','concept','question','connection','priority','created','updated'];
const pick = n => Object.fromEntries(FIELDS.map(k => [k, n[k]]));
const byId = a => [...a].sort((x, y) => x.id < y.id ? -1 : 1).map(pick);
const watch = (p, errs, dialogs) => { p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { dialogs.push(d.message()); d.accept(); }); };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const b = await chromium.launch();
  const errs = [], dialogs = [];

  // 環境A：メモを作り、1件削除してからJSONを書き出す
  const ctxA = await b.newContext({acceptDownloads: true});
  const A = await ctxA.newPage(); watch(A, errs, dialogs);
  await A.goto(url);
  const sample = [
    {book: '差異と反復', author: 'ドゥルーズ', translator: '財津理', edition: '河出文庫', volume: '上', page: 'p.42', topic: '反復', claim: '主張😀「引用符」\n改行あり', quote: '「q」(p.42)', concept: '差異', question: '疑問', connection: '接続', priority: true},
    {book: '社会システム', author: 'ルーマン', page: '第1章', claim: '主張2'},
    {book: '消すメモ', claim: 'あとで消す'},
  ];
  for (const s of sample) {
    for (const [k, v] of Object.entries(s)) {
      if (k === 'priority') { if (v) await A.check('#priority'); } else await A.fill('#' + k, v);
    }
    await A.click('button[type=submit]');
    await A.click('#reset');
  }
  await A.locator('#notes article').filter({hasText: '消すメモ'}).getByRole('button', {name: '削除'}).click();
  await A.waitForTimeout(300); // 保存はWeb Locks経由で非同期
  const srcNotes = await A.evaluate(() => JSON.parse(localStorage.getItem('biblioscope.notes.v1')));
  const srcDel = await A.evaluate(() => JSON.parse(localStorage.getItem('biblioscope.deleted.v1') || '{}'));
  ok(srcNotes.length === 2 && Object.keys(srcDel).length === 1, '環境A：メモ2件・削除記録1件');
  const [dl] = await Promise.all([A.waitForEvent('download'), A.click('#json')]);
  const bk = path.join(tmp, 'backup.json'); fs.copyFileSync(await dl.path(), bk);

  // 環境B：保存領域が空
  const ctxB = await b.newContext();
  const B = await ctxB.newPage(); watch(B, errs, dialogs);
  await B.goto(url);
  ok(await B.evaluate(() => (JSON.parse(localStorage.getItem('biblioscope.notes.v1') || '[]')).length === 0), '環境B：保存データなしで開始');
  ok(await B.locator('#notes article').count() === 0, '環境B：一覧0件');
  dialogs.length = 0;
  await B.setInputFiles('#file', bk); await B.waitForTimeout(300);
  ok(dialogs.some(m => m.startsWith('2件を読み込みます') && m.includes('新規 2件')), '空の状態で読込確認ダイアログ（新規2件）');
  ok(await B.locator('#notes article').count() === 2, '復元後の一覧2件');
  await B.reload();
  const got = await B.evaluate(() => JSON.parse(localStorage.getItem('biblioscope.notes.v1')));
  ok(got.length === 2, '再読込後も2件保持');
  ok(JSON.stringify(byId(got)) === JSON.stringify(byId(srcNotes)), '全項目（ID・日時・絵文字・改行含む）が元と一致');
  const gotDel = await B.evaluate(() => JSON.parse(localStorage.getItem('biblioscope.deleted.v1') || '{}'));
  ok(JSON.stringify(gotDel) === JSON.stringify(srcDel), '削除記録も復元');
  ok(await B.locator('#notes article').filter({hasText: '精読候補'}).count() === 1, '精読候補フラグが復元');
  await B.check('#onlyPriority');
  ok(await B.locator('#notes article').count() === 1, '復元後に「精読候補のみ」で絞り込める');
  await B.uncheck('#onlyPriority');
  // 復元した環境で編集・追加ができる
  await B.fill('#book', '復元後の新規'); await B.click('button[type=submit]'); await B.waitForTimeout(300);
  await B.reload();
  ok(await B.locator('#notes article').count() === 3, '復元後に新規保存でき、再読込で3件');
  // 同じJSONを再度読んでも重複しない
  dialogs.length = 0;
  await B.setInputFiles('#file', bk); await B.waitForTimeout(300);
  ok(await B.locator('#notes article').count() === 3, '同じJSONの再読込で重複しない');
  await ctxA.close(); await ctxB.close();

  // 狭い画面
  for (const w of [320, 390, 430]) {
    const ctx = await b.newContext({viewport: {width: w, height: 800}, isMobile: true, hasTouch: true});
    const p = await ctx.newPage(); watch(p, errs, dialogs);
    await p.goto(url);
    await p.evaluate(() => localStorage.setItem('biblioscope.notes.v1', JSON.stringify([{id: 'a1b2c3d4e5', book: 'とても長い書名'.repeat(8), author: 'Averyveryverylongauthornamewithoutanyspaces'.repeat(2), claim: '長文'.repeat(80), priority: true, created: '2026-12-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z'}])));
    await p.reload();
    const r = await p.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll('body *')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && (x.right > W + 1 || x.left < -1); }).map(e => e.tagName + '#' + e.id);
      const small = [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),textarea,select')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id);
      return {W, sw: document.documentElement.scrollWidth, over, small};
    });
    ok(r.sw <= r.W && r.over.length === 0, w + 'px：横はみ出しなし ' + r.over.slice(0, 5).join(','));
    ok(r.small.length === 0, w + 'px：入力欄16px以上（iOS自動拡大防止） ' + r.small.join(','));
    await ctx.close();
  }
  ok(errs.length === 0, 'JSエラーなし ' + errs.join('|'));
  await b.close(); server.close();
  console.log(fail ? 'FAILURES ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
