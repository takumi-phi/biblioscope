// すべての試験を順に実行する: node tests/all.js （要 Playwright + Chromium）
const {spawnSync} = require('child_process'), path = require('path');
const files = ['smoke', 'restore', 'presets', 'sync', 'search', 'stats', 'export'];
let failed = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f + '.js')], {encoding: 'utf8'});
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = out.split('\n').filter(l => l.startsWith('FAIL'));
  const passes = out.split('\n').filter(l => l.startsWith('PASS')).length;
  console.log((r.status === 0 ? 'OK   ' : 'NG   ') + f + '.js  PASS ' + passes + (fails.length ? '  ' + fails.join(' / ') : ''));
  if (r.status !== 0) { failed.push(f); if (!fails.length) console.log(out.slice(-800)); }
}
console.log(failed.length ? 'FAILURES: ' + failed.join(', ') : 'ALL OK');
process.exit(failed.length ? 1 : 0);
