import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeTargets } from '../src/targets.ts';
import { detectEssentials, essentialsStatus, loadHistory, readSuppliedItems, saveHistory, type HistoryRecord } from '../src/history.ts';
import { GroceryService } from '../src/service.ts';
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

test('cart lines supplied by the agent are checked before they are recorded', () => {
  assert.deepEqual(
    readSuppliedItems([
      { name: '  Lait Demi-Écrémé\n CARREFOUR 1L ', qty: 2, price: 2.16, ref: '3276554163158', addedByAgent: true, extra: 'ignored' },
      { name: 'Papier toilette', qty: 1, price: 3.999, category: 'Hygiène', addedByAgent: false },
    ]),
    [
      { name: 'Lait Demi-Écrémé CARREFOUR 1L', qty: 2, price: 2.16, ref: '3276554163158', addedByAgent: true },
      { name: 'Papier toilette', qty: 1, price: 4, category: 'Hygiène', addedByAgent: false },
    ],
  );
  assert.deepEqual(readSuppliedItems([]), []);
  assert.throws(() => readSuppliedItems('lait x2'), /列表/);
  assert.throws(() => readSuppliedItems([{ qty: 1, price: 1 }]), /第 1 行缺少商品名/);
  assert.throws(() => readSuppliedItems([{ name: 'Lait', qty: 1, price: 1 }, { name: 'Riz', qty: 0, price: 1 }]), /第 2 行（Riz）的数量/);
  assert.throws(() => readSuppliedItems([{ name: 'Lait', qty: 1.5, price: 1 }]), /数量/);
  assert.throws(() => readSuppliedItems([{ name: 'Lait', qty: 1, price: '1,08 €' }]), /总价/);
  assert.throws(() => readSuppliedItems([{ name: 'Lait', qty: 1, price: -1 }]), /总价/);
});

test('save-history takes a cart the agent read itself, without opening a browser', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wa-hist-'));
  const svc = new GroceryService({ home });
  await svc.saveSetup({
    storeUrl: 'https://www.carrefour.fr', adults: 2, children: 0, budgetMin: 80, budgetMax: 120, budgetTarget: 100,
    lunchDays: 0, lunchPeople: 0, homeMeals: 14, sections: [],
  });
  const r = await svc.saveHistory({
    menu: '周一 番茄炒蛋',
    items: [
      { name: 'Lait Demi-Écrémé 1L', qty: 2, price: 2.16, ref: '3276554163158', addedByAgent: true },
      { name: 'Papier toilette x12', qty: 1, price: 4.5, addedByAgent: false },
      { name: 'Liquide vaisselle', qty: 1, price: 1.75, addedByAgent: true },
    ],
    total: 9.81,
  });
  assert.equal(r.record.store, 'www.carrefour.fr');
  assert.equal(r.record.total, 9.81, 'the total the site shows (bag deposit included), not the sum of the lines');
  assert.deepEqual(r.record.essentials, ['dish_soap'], 'what the user had put in the cart is not counted as bought by this run');
  assert.equal(r.record.items.length, 3);
  assert.deepEqual((await loadHistory(svc.paths.history, 1))[0], JSON.parse(JSON.stringify(r.record)));

  const noTotal = await svc.saveHistory({ items: [{ name: 'Riz', qty: 2, price: 3.1 }, { name: 'Lait', qty: 1, price: 1.08 }] });
  assert.equal(noTotal.record.total, 4.18);
  await assert.rejects(svc.saveHistory({ items: [{ name: 'Riz', qty: 2, price: 3.1 }], total: '4 €' }), /total/);
  await assert.rejects(svc.saveHistory({ items: [{ name: '', qty: 2, price: 3.1 }] }), /商品名/);
  await assert.rejects(svc.saveHistory({ total: 5 }), /items/);
  assert.deepEqual(svc.violations(), [], 'no browser was started');
  await svc.close();
});
