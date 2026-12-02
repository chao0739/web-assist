import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeNumbers, parseBudget, parseLunchboxes, parsePeople, parsePrefs } from '../src/prefs.ts';

const template = readFileSync(new URL('../templates/偏好.md', import.meta.url), 'utf8');

test('template parses into the expected household', () => {
  const r = parsePrefs(template);
  assert.equal(r.ok, true, r.errors.join('; '));
  const b = r.prefs!.basic;
  assert.equal(b.storeHost, 'www.auchan.fr');
  assert.equal(b.adults, 2);
  assert.deepEqual(b.budget, { min: 80, max: 120, target: 105 });
  assert.deepEqual(b.lunchboxes, { days: 3, people: 2, total: 6 });
  assert.equal(b.homeMeals, 11);
  assert.ok('饮食' in r.prefs!.sections);
  assert.ok(!Object.keys(r.prefs!.sections).some((k) => k.startsWith('基本')));
});

test('chinese numerals are normalised', () => {
  assert.equal(normalizeNumbers('两个大人一个孩子'), '2个大人1个孩子');
  assert.equal(normalizeNumbers('十五'), '15');
  assert.equal(normalizeNumbers('二十'), '20');
  assert.equal(normalizeNumbers('１２０欧'), '120欧');
});

test('people with children', () => {
  assert.deepEqual(parsePeople('两个大人一个孩子'), { adults: 2, children: 1 });
  assert.deepEqual(parsePeople('3'), { adults: 3, children: 0 });
  assert.equal(typeof parsePeople('我们家'), 'string');
});

test('budget phrasings', () => {
  assert.deepEqual(parseBudget('最多 120 欧'), { min: undefined, max: 120, target: 102 });
  assert.deepEqual(parseBudget('€90-130'), { min: 90, max: 130, target: 110 });
  assert.deepEqual(parseBudget('120 欧以内，目标 100'), { min: undefined, max: 120, target: 100 });
  assert.equal(typeof parseBudget('看情况'), 'string');
  assert.equal(typeof parseBudget('5000'), 'string');
});

test('lunchboxes', () => {
  assert.deepEqual(parseLunchboxes('每周 3 天，两个人都带', 2).result, { days: 3, people: 2, total: 6 });
  assert.deepEqual(parseLunchboxes('周一到周三，只有我带，3 天', 2).result, { days: 3, people: 1, total: 3 });
  assert.deepEqual(parseLunchboxes('不带', 2).result, { days: 0, people: 0, total: 0 });
  const r = parseLunchboxes('每周 4 天', 2);
  assert.equal(r.result.total, 8);
  assert.ok(r.warning);
});

test('missing required lines produce actionable errors, never guesses', () => {
  const r = parsePrefs('# 买菜偏好\n## 基本\n- 商店网址：https://www.auchan.fr\n- 带饭：不带\n');
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('人数')));
  assert.ok(r.errors.some((e) => e.includes('每周预算')));
});

test('missing basic section', () => {
  const r = parsePrefs('# 偏好\n随便写写');
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /基本/);
});

test('html comments in the template are ignored', () => {
  const r = parsePrefs('## 基本\n<!-- - 人数：9 -->\n- 商店网址：auchan.fr\n- 人数：1 人\n- 每周预算：60 欧\n');
  assert.equal(r.ok, true);
  assert.equal(r.prefs!.basic.adults, 1);
  assert.equal(r.prefs!.basic.storeUrl, 'https://auchan.fr');
});
