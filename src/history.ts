// Purchase history: one JSON record (for code) + one Markdown file (for people) per run.

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface HistoryItem {
  name: string;
  qty: number;
  price: number;
  category?: string;
  ref?: string;
  /** true when this run added it; false when it was already in the cart. */
  addedByAgent?: boolean;
}

export interface HistoryRecord {
  date: string; // YYYY-MM-DD
  store: string;
  total: number;
  items: HistoryItem[];
  /** Essential ids bought this run (see ESSENTIALS). */
  essentials: string[];
  menu?: string;
  notes?: string;
}

export interface Essential {
  id: string;
  label: string;
  cycleWeeks: number;
  /** Matched against French product names. */
  pattern: RegExp;
  firstWeek?: boolean;
}

export const ESSENTIALS: Essential[] = [
  { id: 'toilet_paper', label: '卫生纸', cycleWeeks: 3, pattern: /papier toilette/i, firstWeek: true },
  { id: 'paper_towel', label: '厨房纸', cycleWeeks: 3, pattern: /essuie[- ]tout/i },
  { id: 'dish_soap', label: '洗洁精', cycleWeeks: 5, pattern: /liquide vaisselle/i, firstWeek: true },
  { id: 'laundry', label: '洗衣液', cycleWeeks: 5, pattern: /lessive/i },
  { id: 'bin_bags', label: '垃圾袋', cycleWeeks: 4, pattern: /sacs? poubelle/i, firstWeek: true },
  { id: 'toothpaste', label: '牙膏', cycleWeeks: 5, pattern: /dentifrice/i },
  { id: 'hand_soap', label: '洗手液', cycleWeeks: 5, pattern: /savon.*mains|lavage des mains|gel lavant mains/i },
  { id: 'oil', label: '食用油', cycleWeeks: 3, pattern: /huile d'olive|huile de colza|huile de tournesol/i },
];

export function detectEssentials(names: string[]): string[] {
  return ESSENTIALS.filter((e) => names.some((n) => e.pattern.test(n))).map((e) => e.id);
}

/**
 * Cart lines the agent read itself (a store whose cart this software cannot
 * open), checked before they go into a record. `price` is the line total in euros.
 */
export function readSuppliedItems(input: unknown): HistoryItem[] {
  if (!Array.isArray(input)) throw new Error('items 必须是一个列表：[{ name, qty, price }, …]。');
  if (input.length > 300) throw new Error('items 太多了（最多 300 行）。');
  return input.map((raw, i) => {
    const where = `items 第 ${i + 1} 行`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${where}不是一个对象。`);
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (!name) throw new Error(`${where}缺少商品名 name。`);
    if (typeof r.qty !== 'number' || !Number.isInteger(r.qty) || r.qty < 1 || r.qty > 999) {
      throw new Error(`${where}（${name}）的数量 qty 必须是 1 到 999 的整数。`);
    }
    if (typeof r.price !== 'number' || !Number.isFinite(r.price) || r.price < 0 || r.price > 10000) {
      throw new Error(`${where}（${name}）的 price 必须是这一行的总价（欧元，数字）。`);
    }
    const item: HistoryItem = { name, qty: r.qty, price: Math.round(r.price * 100) / 100 };
    if (typeof r.category === 'string' && r.category.trim()) item.category = r.category.trim().slice(0, 80);
    if (typeof r.ref === 'string' && r.ref.trim()) item.ref = r.ref.trim().slice(0, 80);
    if (typeof r.addedByAgent === 'boolean') item.addedByAgent = r.addedByAgent;
    return item;
  });
}

export async function loadHistory(dir: string, limit = 3): Promise<HistoryRecord[]> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const json = files.filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  const out: HistoryRecord[] = [];
  for (const f of json) {
    try {
      out.push(JSON.parse(await readFile(join(dir, f), 'utf8')) as HistoryRecord);
    } catch {
      // skip unreadable records
    }
  }
  return limit > 0 ? out.slice(0, limit) : out;
}

export interface EssentialStatus {
  id: string;
  label: string;
  lastBought?: string;
  weeksSince?: number;
  due: boolean;
  reason: string;
}

export function essentialsStatus(history: HistoryRecord[], today: string): EssentialStatus[] {
  const todayMs = Date.parse(today);
  return ESSENTIALS.map((e) => {
    const last = history
      .filter((h) => h.essentials?.includes(e.id) || h.items.some((i) => e.pattern.test(i.name)))
      .map((h) => h.date)
      .sort()
      .pop();
    if (!last) {
      if (history.length === 0 && e.firstWeek) {
        return { id: e.id, label: e.label, due: true, reason: '第一周，默认补' };
      }
      return {
        id: e.id, label: e.label, due: false,
        reason: e.id === 'oil' ? '没有购买记录，不自动补，请在报告里提醒用户' : '没有购买记录；如果偏好里写了常用，可以考虑补',
      };
    }
    const weeks = Math.floor((todayMs - Date.parse(last)) / (7 * 86400000));
    const due = weeks >= e.cycleWeeks;
    return {
      id: e.id, label: e.label, lastBought: last, weeksSince: weeks, due,
      reason: due ? `上次 ${last}，已 ${weeks} 周（周期约 ${e.cycleWeeks} 周）` : `上次 ${last}，${weeks} 周前，还不用补`,
    };
  });
}

function money(n: number): string {
  return `${n.toFixed(2).replace('.', ',')} €`;
}

export function renderHistoryMarkdown(rec: HistoryRecord): string {
  const lines = [
    `# 买菜记录 ${rec.date}`,
    '',
    `商店：${rec.store}`,
    `**购物车总价：${money(rec.total)}**（未结账）`,
    '',
  ];
  if (rec.menu) lines.push('## 菜单', '', rec.menu.trim(), '');
  lines.push('## 购物车商品', '', '| 类别 | 商品 | 数量 | 价格 | 本次加入 |', '|---|---|---|---|---|');
  for (const i of rec.items) {
    lines.push(`| ${i.category ?? ''} | ${i.name} | ${i.qty} | ${money(i.price)} | ${i.addedByAgent === false ? '原有' : '是'} |`);
  }
  lines.push('');
  const ess = ESSENTIALS.filter((e) => rec.essentials.includes(e.id)).map((e) => e.label);
  lines.push('## 本次补的日用品', '', ess.length ? ess.map((e) => `- ${e}`).join('\n') : '- 无', '');
  if (rec.notes) lines.push('## 备注', '', rec.notes.trim(), '');
  return lines.join('\n');
}

export async function saveHistory(dir: string, rec: HistoryRecord): Promise<{ json: string; md: string }> {
  await mkdir(dir, { recursive: true });
  const json = join(dir, `${rec.date}.json`);
  const md = join(dir, `${rec.date}.md`);
  await writeFile(json, JSON.stringify(rec, null, 2), 'utf8');
  await writeFile(md, renderHistoryMarkdown(rec), 'utf8');
  return { json, md };
}

export function historySummary(history: HistoryRecord[]): string {
  if (!history.length) return '没有历史记录（第一周）。';
  return history
    .map((h) => {
      const top = h.items.slice(0, 40).map((i) => `${i.name}×${i.qty}`).join('；');
      return `- ${h.date}：${money(h.total)}，${h.items.length} 种。${top}${h.menu ? `\n  菜单：${h.menu.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`;
    })
    .join('\n');
}
