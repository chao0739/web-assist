// Weekly quantity targets, scaled from household size, home meals and lunchboxes.
// Baselines follow the French PNNS and the Chinese dietary guidelines and were
// calibrated so that 2 adults × 14 home meals reproduces the original plan
// (veg 5–6 kg, fruit 3.5–4 kg, poultry 0.8–1 kg, red meat ≤ 500 g …).

import type { BasicPrefs } from './prefs.ts';

export interface Target {
  key: string;
  label: string;
  amount: string;
  note: string;
}

const CHILD_FACTOR = 0.6;

function r(n: number, step: number): number {
  return Math.round(n / step) * step;
}
function kg(a: number, b: number): string {
  const lo = r(a, 0.1);
  const hi = r(b, 0.1);
  return lo === hi ? `约 ${lo.toFixed(1)} kg` : `约 ${lo.toFixed(1)}–${hi.toFixed(1)} kg`;
}
function g(a: number, b: number): string {
  const lo = r(a, 50);
  const hi = r(b, 50);
  return lo === hi ? `约 ${lo} g` : `约 ${lo}–${hi} g`;
}

export function computeTargets(basic: BasicPrefs): Target[] {
  const eaters = basic.adults + CHILD_FACTOR * basic.children;
  const home = basic.homeMeals * eaters; // home-cooked main-meal portions
  const boxes = basic.lunchboxes.total; // lunchbox portions
  const t: Target[] = [];

  t.push({
    key: 'veg', label: '蔬菜', amount: kg(home * 0.18 + boxes * 0.15, home * 0.21 + boxes * 0.15),
    note: '至少 6 种：深绿叶菜/十字花科 + 红橙色 + 洋葱大蒜；后半周用耐放或冷冻蔬菜。便当用耐复热的（西兰花、四季豆、胡萝卜、彩椒）。',
  });
  t.push({
    key: 'fruit', label: '水果', amount: kg(eaters * 7 * 0.25, eaters * 7 * 0.29),
    note: '至少 4 种，应季为主，耐放（苹果、橙子）+ 易坏（香蕉、浆果）搭配。',
  });
  t.push({
    key: 'starch', label: '米 / 意面（干重）', amount: kg(home * 0.06 + boxes * 0.075, home * 0.075 + boxes * 0.075),
    note: '优先全谷物；看历史记录，有存货就少买。',
  });
  t.push({
    key: 'bread_oats', label: '面包 / 燕麦', amount: `全麦面包约 ${Math.max(1, Math.round(eaters))} 袋，燕麦 ${eaters <= 2 ? 500 : 1000} g`,
    note: '早餐用；面包可冷冻。',
  });
  t.push({
    key: 'fish', label: '鱼', amount: `每周 2 次，${g(eaters * 2 * 140, eaters * 2 * 180)}`,
    note: '至少 1 次富脂鱼（三文鱼、鲭鱼、沙丁鱼）。新鲜的前几天吃，冷冻的放后半周。便当里不放鱼。',
  });
  t.push({
    key: 'poultry', label: '禽肉', amount: g(eaters * 400 + boxes * 80, eaters * 500 + boxes * 120),
    note: '鸡胸/鸡腿；便当的主要蛋白质来源。',
  });
  t.push({
    key: 'red_meat', label: '红肉', amount: `≤ ${r(eaters * 250, 50)} g`,
    note: '牛肉或猪肉，选瘦的。',
  });
  t.push({
    key: 'eggs', label: '蛋', amount: `${Math.round(eaters * 6 + boxes)}–${Math.round(eaters * 9 + boxes)} 个`,
    note: '',
  });
  t.push({
    key: 'legumes', label: '豆类', amount: `至少 ${boxes >= 3 ? 3 : 2} 次`,
    note: '干/罐装扁豆、鹰嘴豆、红豆，或豆腐。',
  });
  t.push({
    key: 'dairy', label: '奶制品',
    amount: `牛奶 ${r(eaters * 1, 0.5)}–${r(eaters * 1.5, 0.5)} L，原味酸奶 ${Math.round(eaters * 4)}–${Math.round(eaters * 6)} 杯，奶酪 ${Math.max(1, Math.round(eaters / 2))}–${Math.max(1, Math.round(eaters))} 块`,
    note: '每人每天约 2 份。',
  });
  t.push({
    key: 'nuts', label: '坚果', amount: g(eaters * 100, eaters * 125), note: '原味无盐。',
  });
  t.push({
    key: 'oil', label: '油脂 / 调味品', amount: '按历史记录判断',
    note: '橄榄油或菜籽油只在 3 周以上没买时补；调味品只在很久没买时补 1–2 样。没有历史记录就不买，在报告里提醒用户。',
  });
  return t;
}

export function targetsMarkdown(targets: Target[]): string {
  const rows = targets.map((t) => `| ${t.label} | ${t.amount} | ${t.note} |`);
  return ['| 类别 | 本周目标量（全家合计） | 说明 |', '|---|---|---|', ...rows].join('\n');
}
