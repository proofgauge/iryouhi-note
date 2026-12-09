'use strict';
/* 医療費ノート: 画面・次にやること・申告ノートへの受け渡し・v0.3 のファイル */
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
globalThis.SN_TOOL = 'iryouhi';
const SN = require('../core/src/index.js'); SN.useTool('iryouhi');
const M = SN.model, ROOT = path.join(__dirname, '..');
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
function inTool(id, fn) { SN.useTool(id); try { return fn(); } finally { SN.useTool('iryouhi'); } }

test('医療費ノートの画面: 医療費・国の様式・作成コーナー・手順書・手引き・設定だけ', () => {
  const v = M.newVault(); v.settings.role = 'self';
  assert.deepEqual(SN.steps.visibleTabs(v), ['home', 'medical', 'kc', 'forms', 'guides', 'tebiki', 'settings']);
  for (const t of ['pension', 'business', 'nencho', 'docs', 'result']) { assert.ok(!SN.tools.hasTab(t), t); assert.ok(SN.tools.whereTab(t), t + ' の行き先'); }
  assert.equal(SN.tools.whereTab('nencho').id, 'nenmatsu'); assert.equal(SN.tools.whereTab('pension').id, 'shinkoku');
  assert.ok(SN.tools.hasForm('iryou-shukei') && SN.tools.hasForm('selfmed-meisai') && !SN.tools.hasForm('shushi'));
  assert.equal(SN.tool.nta, true); assert.equal(SN.tool.key, 'iryouhi-note.v1');
});
test('次にやること: 自分の分は3つ、手伝う人は手順書を足して4つ。医療費が無い年は申告しないで済みにできる', () => {
  const v = M.newVault(); const a = M.addPerson(v, { label: 'わたし', birthYear: 1952 }); v.settings.filer = a.id; v.settings.role = 'self';
  const f = M.filing(v, 2026, a.id, true);
  let st = SN.steps.steps(v, 2026, a.id); assert.deepEqual(st.map((s) => s.id), ['medical', 'forms', 'kc']); assert.equal(SN.steps.next(st).id, 'medical');
  f.medical.push({ id: 'm1', patient: a.id, payee: 'さくら内科', category: 'treat', paid: 3200, reimbursed: 0, date: '2026-02-10' });
  st = SN.steps.steps(v, 2026, a.id); assert.equal(SN.steps.next(st).id, 'forms');
  f.medExported = true; f.kcMedDone = true; assert.equal(SN.steps.next(SN.steps.steps(v, 2026, a.id)), null);
  v.settings.role = 'helper'; st = SN.steps.steps(v, 2026, a.id); assert.equal(st.length, 4); assert.equal(SN.steps.next(st).id, 'guides');
  const g = M.filing(v, 2025, a.id, true); g.noMedical = true; assert.ok(SN.steps.steps(v, 2025, a.id).filter((s) => s.id !== 'guides').every((s) => s.done));
});
test('手引き: 医療費の章だけ。用語集は医療費の言葉にしぼる', () => {
  const v = SN.demo.build(); const ids = SN.tebiki.chapters(v, 2026, v.settings.filer).mine.map((c) => c.id);
  assert.ok(ids.includes('iryou') && ids.includes('kc-medical') && ids.includes('yougo'));
  assert.ok(!ids.includes('nencho') && !ids.includes('jigyou') && !ids.includes('kc-pension'));
  const words = SN.tebiki.yougo().map((x) => x[0]); assert.ok(words.includes('医療費控除')); assert.ok(words.includes('セルフメディケーション税制'));
  assert.ok(!words.includes('棚卸') && !words.includes('特定扶養親族'));
});
test('練習用の家族: 医療費の書類だけ。年金の数字は入っていない', () => {
  const v = rd('examples/demo-household.json'); assert.equal(M.validate(v).ok !== false, true);
  const f = v.filings['2026'][v.settings.filer]; assert.equal(v.settings.role, 'self'); assert.equal(f.pension.length, 0);
  assert.ok(f.medical.length >= 5); assert.ok(f.documents.every((d) => /医療|領収|薬|交通|お知らせ|保険/.test(d.name + (d.kind || ''))), '医療費以外の書類が無い');
});
test('受け渡し: 医療費ノートで保存したファイルを、申告ノートで取り込む（医療費・交通費・市販薬が入れ替わる）', () => {
  const made = rd('examples/demo-household.json'); assert.equal(made.app, 'shinkoku-note'); assert.equal(made.madeBy, 'iryouhi');
  inTool('shinkoku', () => {
    const v = M.newVault(); const a = M.addPerson(v, { label: 'わたし', name: '試験 梅子', birthYear: 1946 }); v.settings.filer = a.id; v.settings.role = 'pension';
    const f = M.filing(v, 2026, a.id, true); f.medical.push({ id: 'old', patient: a.id, payee: '前の分', category: 'treat', paid: 1, reimbursed: 0, date: '2026-01-01' });
    const before = SN.medical.totals(made, 2026, made.settings.filer);
    const r = M.importMedical(v, made, 2026, a.id); assert.ok(r.count > 0);
    const after = SN.medical.totals(v, 2026, a.id); assert.equal(after.net, before.net); assert.ok(!f.medical.some((m) => m.id === 'old') || !M.filing(v, 2026, a.id).medical.some((m) => m.payee === '前の分'));
    assert.ok(M.filing(v, 2026, a.id).medical.every((m) => v.people.some((p) => p.id === m.patient)), 'だれの分かが申告ノートの人につながる');
    assert.equal(SN.steps.steps(v, 2026, a.id).find((s) => s.id === 'medin').done, true);
  });
});
test('v0.3 の申告ノートのファイル: 開ける。医療費は見えて、年金・年末調整の記録は消さずに残る', () => {
  const v = rd('tests/fixtures/v03-note.json'); const c = M.contents(v);
  assert.ok(c.medical >= 9); assert.equal(c.pension, true); assert.equal(c.nencho, true);
  const s = JSON.stringify(v); assert.ok(/"pension"/.test(s));
  const fid = Object.keys(v.filings['2026']).find((k) => v.filings['2026'][k].medical.length === 9);
  assert.ok(SN.medical.totals(v, 2026, fid).paid > 0);
});
test('ビルド: 国税庁の様式（2つ）と NOTICE を入れる。通信の記述なし', () => {
  const html = fs.readFileSync(path.join(ROOT, 'site', 'iryouhi-note.html'), 'utf8');
  assert.match(html, /<title>医療費ノート/); assert.match(html, /SN_TOOL = "iryouhi"|SN_TOOL="iryouhi"|SN_TOOL = 'iryouhi'/);
  assert.match(html, /connect-src 'none'/); assert.ok(!/fetch\(|XMLHttpRequest|WebSocket\(/.test(html));
  assert.ok(html.includes('SN.template'), '医療費集計フォームが入っている'); assert.ok(html.includes('data:image/jpeg') || html.includes('/9j/'), 'セルメ明細書の画像が入っている');
});
