// Biblioscope スモークテスト: node tests/smoke.js （要 Playwright + Chromium）
// index.html をローカルHTTPで配信し、v0.2のデータ保全・入力欄・出力・CSPを確認する。
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const {chromium} = require('playwright');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioscope-'));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); });
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
(async()=>{
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,url=origin+'/index.html';
const b=await chromium.launch();const ctx=await b.newContext({acceptDownloads:true});
const errs=[];const reqs=[];
ctx.on('request',r=>reqs.push(r.url()));
const A=await ctx.newPage();A.on('pageerror',e=>errs.push(e.message));A.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
const dialogs=[];A.on('dialog',d=>{dialogs.push(d.message());d.accept()});
await A.goto(url);
// seed v0.1-format data incl. one broken note
await A.evaluate(()=>{localStorage.clear();localStorage.setItem('biblioscope.notes.v1',JSON.stringify([{id:'old1',book:'社会システム',author:'ルーマン',page:'p.1',claim:'旧主張',created:'2026-01-01T00:00:00.000Z',updated:'2026-01-01T00:00:00.000Z',priority:false},{id:'bad',book:''},null]))});
await A.reload();
ok(await A.locator('#notes article').count()===1,'破損2件を除外して正常な1件を表示');
ok((await A.textContent('#alert')).includes('壊れたメモ 2 件'),'破損件数をバナー表示');
ok(await A.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('biblioscope.rescue.'))),'元データを退避キーへ');
ok(await A.isVisible('#rescue'),'退避データ出力ボタン表示');
// two tabs
const B=await ctx.newPage();B.on('dialog',d=>d.accept());B.on('pageerror',e=>errs.push(e.message));await B.goto(url);
await A.fill('#book','本A');await A.fill('#claim','Aの主張');await A.click('button[type=submit]');
await B.fill('#book','本B');await B.fill('#claim','Bの主張');await B.click('button[type=submit]');
await A.waitForTimeout(300);
const stored=await A.evaluate(()=>JSON.parse(localStorage.getItem('biblioscope.notes.v1')).map(n=>n.book).sort());
ok(JSON.stringify(stored)===JSON.stringify(['本A','本B','社会システム']),'2タブ保存で両方残る '+stored);
ok(await A.locator('#notes article').count()===3,'タブAにタブBの変更が反映');
// draft
await A.fill('#book','下書き本');await A.fill('#quote','「引用」(p.3)');
await A.reload();
ok(await A.inputValue('#quote')==='「引用」(p.3)','書きかけを再読込後に復元');
await A.click('#reset');
// new fields + md
await A.fill('#book','差異と反復');await A.fill('#author','ドゥルーズ');await A.fill('#translator','財津理');await A.fill('#edition','河出文庫');await A.fill('#volume','上');await A.fill('#page','p.42');await A.fill('#claim','主張X');await A.fill('#quote','「q」(p.42)');
await A.press('#claim','Control+Enter');
ok(await A.inputValue('#translator')==='財津理'&&await A.inputValue('#claim')==='','保存後に訳者を引き継ぎ本文はクリア');
await A.fill('#page','p.50');await A.fill('#claim','主張Y');await A.click('button[type=submit]');
await A.press('#search','Control+Enter');
ok(await A.locator('#notes article').count()===5,'検索欄のCtrl+Enterで保存されない');
await A.fill('#search','Ｐ.42');
ok(await A.locator('#notes article').count()===1,'NFKC/大小無視検索');await A.fill('#search','');
const [md]=await Promise.all([A.waitForEvent('download'),A.click('#md')]);
const mdRaw=fs.readFileSync(await md.path(),'utf8');ok(mdRaw[0]==='\uFEFF','Markdown 先頭にUTF-8 BOM');const mdt=mdRaw.slice(1);
ok((mdt.match(/^## 差異と反復$/gm)||[]).length===1,'Markdown 書籍単位で見出し1つ');
ok(/`ID [0-9a-f]{8}` · 作成 \d{4}-\d{2}-\d{2}/.test(mdt),'Markdown ID・日付');
ok(mdt.includes('> 「q」(p.42)')&&mdt.includes('訳者：財津理'),'Markdown 引用・訳者');
// backup + delete resurrection
ok((await A.textContent('#backup')).includes('まだありません'),'未バックアップ警告');
const [js]=await Promise.all([A.waitForEvent('download'),A.click('#json')]);
const backupPath=await js.path();const bjRaw=fs.readFileSync(backupPath,'utf8');ok(bjRaw[0]==='\uFEFF','JSON 先頭にUTF-8 BOM（Safariの文字化け対策）');const bj=JSON.parse(bjRaw.slice(1));
ok(bj.version===2&&bj.notes.length===5,'JSON v2 出力');
ok((await A.textContent('#backup')).includes('最終バックアップ'),'最終バックアップ日時表示');
fs.copyFileSync(backupPath,path.join(tmp,'bk.json'));
// v1 format file too
fs.writeFileSync(path.join(tmp,'v1.json'),JSON.stringify({version:1,notes:bj.notes}));
await A.locator('#notes article').filter({hasText:'本A'}).getByText('削除').click();
ok(await A.locator('#notes article').count()===4,'削除');
dialogs.length=0;await A.setInputFiles('#file',path.join(tmp,'bk.json'));await A.waitForTimeout(300);
ok(dialogs.some(m=>m.startsWith('5件を読み込みます')),'BOM付きJSONを読み込める');
ok(await A.locator('#notes article').count()===4,'古いv2 JSON読込で削除メモが復活しない');
await A.setInputFiles('#file',path.join(tmp,'v1.json'));await A.waitForTimeout(300);
ok(await A.locator('#notes article').count()===4,'v1 JSON読込でも復活しない');
// deletion propagates to tab B
await B.waitForTimeout(200);ok(await B.locator('#notes article').count()===4,'削除が別タブにも反映');
// 紅莉栖班レビュー対応：同時保存・タブ別下書き・同名異版
const before=await A.evaluate(()=>JSON.parse(localStorage.getItem('biblioscope.notes.v1')).length);
const burst=(P,tag)=>P.evaluate(t=>{for(let i=0;i<10;i++){document.getElementById('book').value=t+i;document.getElementById('form').requestSubmit()}},tag);
await Promise.all([burst(A,'同時A'),burst(B,'同時B')]);await A.waitForTimeout(800);
const after=await A.evaluate(()=>JSON.parse(localStorage.getItem('biblioscope.notes.v1')).length);
ok(after===before+20,'2タブで10件ずつ同時保存して20件とも残る '+before+'→'+after);
await A.fill('#claim','Aの下書き');await B.fill('#claim','Bの下書き');
await A.reload();ok(await A.inputValue('#claim')==='Aの下書き','タブAの下書きがタブBに上書きされない');
await B.close();
const C=await ctx.newPage();C.on('dialog',d=>d.accept());C.on('pageerror',e=>errs.push(e.message));await C.goto(url);
ok(await C.inputValue('#claim')==='Bの下書き','閉じたタブの下書きを新しいタブで引き取る');
const D=await ctx.newPage();D.on('pageerror',e=>errs.push(e.message));await D.goto(url);
ok(await D.inputValue('#claim')==='','開いているタブの下書きは引き取らない');
await D.close();
await A.fill('#claim','');await A.click('#reset');
for(const tr of ['訳者甲','訳者乙']){await A.fill('#book','同名書');await A.fill('#author','著者');await A.fill('#translator',tr);await A.fill('#edition','');await A.fill('#volume','');await A.fill('#claim','c');await A.click('button[type=submit]');}
await A.waitForTimeout(200);
const [md2]=await Promise.all([A.waitForEvent('download'),A.click('#md')]);
const m2=fs.readFileSync(await md2.path(),'utf8');
ok(m2.includes('## 同名書（著者 / 訳者甲 訳）')&&m2.includes('## 同名書（著者 / 訳者乙 訳）'),'Markdown 同名の異訳を別見出しに');
ok(errs.length===0,'JSエラー/CSP違反なし '+errs.join('|'));
ok(reqs.every(u=>u.startsWith(origin+'/')||u.startsWith('blob:')),'外部リクエストなし');
await b.close();server.close();console.log(fail?'FAILURES '+fail:'ALL OK');process.exit(fail?1:0)})();
