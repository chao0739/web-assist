import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeTargets } from '../src/targets.ts';
import { detectEssentials, essentialsStatus, loadHistory, saveHistory, type HistoryRecord } from '../src/history.ts';
import type { BasicPrefs } from '../src/prefs.ts';

const base: BasicPrefs = {
  storeUrl: 'https://www.auchan.fr', storeHost: 'www.auchan.fr', adults: 2, children: 0,
  budget: { min: 80, max: 120, target: 100 }, lunchboxes: { days: 0, people: 0, total: 0 }, homeMeals: 14,
};

test('2 adults × 14 meals reproduces the original weekly plan', () => {
  const t = Object.fromEntries(computeTargets(base).map((x) => [x.key, x.amount]));
  assert.equal(t.veg, '约 5.0–5.9 kg');
  assert.equal(t.fruit, '约 3.5–4.1 kg');
  assert.equal(t.poultry, '约 800–1000 g');
  assert.equal(t.red_meat, '≤ 500 g');
  assert.equal(t.eggs, '12–18 个');
});

test('lunchboxes raise poultry, eggs and legumes', () => {
  const t = Object.fromEntries(
    computeTargets({ ...base, homeMeals: 11, lunchboxes: { days: 3, people: 2, total: 6 } }).map((x) => [x.key, x.amount]),
  );
  assert.equal(t.poultry, '约 1300–1700 g');
  assert.equal(t.eggs, '18–24 个');
  assert.equal(t.legumes, '至少 3 次');
});

test('essentials detection and restock cycle', () => {
  assert.deepEqual(detectEssentials(['AUCHAN Papier toilette 12 rouleaux', 'POUCE Liquide vaisselle citron 1l']).sort(), ['dish_soap', 'toilet_paper']);
  const first = essentialsStatus([], '2026-12-02');
  assert.deepEqual(first.filter((e) => e.due).map((e) => e.id).sort(), ['bin_bags', 'dish_soap', 'toilet_paper']);
  const hist: HistoryRecord[] = [{ date: '2026-12-02', store: 'auchan', total: 92.5, items: [], essentials: ['toilet_paper', 'dish_soap', 'bin_bags'] }];
  const in3w = essentialsStatus(hist, '2026-12-23');
  assert.equal(in3w.find((e) => e.id === 'toilet_paper')!.due, true);
  assert.equal(in3w.find((e) => e.id === 'bin_bags')!.due, false);
  assert.equal(in3w.find((e) => e.id === 'oil')!.due, false);
});

test('history round trip writes json + markdown and loads newest first', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gc-hist-'));
  await saveHistory(dir, { date: '2026-11-25', store: 'auchan', total: 80, items: [], essentials: [] });
  const r = await saveHistory(dir, {
    date: '2026-12-02', store: 'auchan', total: 92.5, essentials: ['toilet_paper'], menu: '周三 三文鱼',
    items: [{ name: 'Carottes 1 kg', qty: 1, price: 1.25, category: 'Fruits, légumes', addedByAgent: true }],
  });
  const md = await readFile(r.md, 'utf8');
  assert.match(md, /92,50 €/);
  assert.match(md, /卫生纸/);
  const h = await loadHistory(dir, 3);
  assert.deepEqual(h.map((x) => x.date), ['2026-12-02', '2026-11-25']);
});
