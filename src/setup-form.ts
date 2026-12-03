// The setup page's form <-> 偏好.md.
//
// The store can be one with an adapter or any https site the user types in. A
// site without an adapter can be saved and logged in to, but the shopping tools
// refuse it until an adapter exists (GroceryService.check says so).
//
// The form has structured fields for the 「基本」 section (the only part code
// reads) and one free-text box per other section. Writing goes through
// parsePrefs again: a file is only produced when the parser reads back exactly
// the numbers the user typed, so the page can never save something the rest of
// the program would misread.

import { findAdapter, supportedStores, type StoreInfo } from './adapters/index.ts';
import { parsePrefs, splitSections } from './prefs.ts';

export interface SetupForm {
  storeUrl: string;
  adults: number;
  children: number;
  budgetMin: number | null;
  budgetMax: number;
  budgetTarget: number | null;
  /** 0 = no lunchboxes */
  lunchDays: number;
  lunchPeople: number;
  homeMeals: number;
  sections: { title: string; body: string }[];
}

export interface SetupFormState {
  form: SetupForm;
  stores: StoreInfo[];
  /** true when an existing 偏好.md was loaded into the form */
  existing: boolean;
  /** problems found in the existing file (the form then starts from defaults) */
  notes: string[];
}

const MAX_BODY = 20_000;
const MAX_SECTIONS = 20;

function preambleOf(markdown: string): string {
  const i = markdown.search(/^##\s+/m);
  return (i === -1 ? markdown : markdown.slice(0, i)).trim();
}

function otherSections(markdown: string): { title: string; body: string }[] {
  return splitSections(markdown).filter((s) => !s.title.startsWith('基本'));
}

/** Form contents for the page: the user's existing file if there is one, else the template. */
export function formState(existing: string | undefined, template: string): SetupFormState {
  const stores = supportedStores();
  const t = parsePrefs(template);
  if (!t.ok || !t.prefs) throw new Error(`templates/偏好.md 无法解析：${t.errors.join('; ')}`);
  const fromBasic = (b: NonNullable<typeof t.prefs>['basic'], sections: SetupForm['sections']): SetupForm => ({
    // a supported store is shown as its list entry; anything else is kept as typed
    storeUrl: findAdapter(b.storeHost)?.url ?? b.storeUrl,
    adults: b.adults,
    children: b.children,
    budgetMin: b.budget.min ?? null,
    budgetMax: b.budget.max,
    budgetTarget: b.budget.target,
    lunchDays: b.lunchboxes.days,
    lunchPeople: b.lunchboxes.days ? b.lunchboxes.people : Math.min(b.adults, 2),
    homeMeals: b.homeMeals,
    sections,
  });
  const defaults = fromBasic(t.prefs.basic, otherSections(template));
  if (existing === undefined) return { form: defaults, stores, existing: false, notes: [] };

  const notes: string[] = [];
  const mine = otherSections(existing);
  const sections = mine.length ? mine : defaults.sections;
  const r = parsePrefs(existing);
  if (!r.ok || !r.prefs) {
    notes.push('原来的偏好文件「基本」一节读不懂，下面先填了默认值，请检查后保存：', ...r.errors);
    return { form: { ...defaults, sections }, stores, existing: true, notes };
  }
  return { form: fromBasic(r.prefs.basic, sections), stores, existing: true, notes };
}

/**
 * The store's address: its https home page. Only the origin is kept (no path,
 * query or credentials), and it must be a public host name — not an IP address,
 * a port or a single-label name like "localhost".
 */
export function readStoreUrl(value: unknown): { url: string; host: string; supported: boolean } | string {
  const text = String(value ?? '').trim();
  if (!text) return '「商店」请选一家，或者填写网站地址。';
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return `「商店」里的 ${text.slice(0, 80)} 不是有效网址，请写成 https://www.example.com 这样。`;
  }
  if (u.protocol !== 'https:') return '「商店」网址要以 https:// 开头。';
  if (u.username || u.password || u.port) return '「商店」只填网站首页地址，不要带账号、密码或端口。';
  const host = u.hostname.toLowerCase();
  if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host)) return '「商店」请填购物网站的域名，例如 https://www.example.com。';
  const adapter = findAdapter(host);
  return { url: adapter ? adapter.url : u.origin, host, supported: adapter !== undefined };
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Validates untrusted input from the page. Returns a clean form or the list of problems. */
export function readForm(input: unknown): { form?: SetupForm; errors: string[] } {
  const errors: string[] = [];
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;

  const int = (key: string, label: string, min: number, max: number): number => {
    const n = num(o[key]);
    if (n === null || !Number.isInteger(n) || n < min || n > max) {
      errors.push(`「${label}」请填 ${min} 到 ${max} 之间的整数。`);
      return min;
    }
    return n;
  };
  const money = (key: string, label: string, required: boolean): number | null => {
    const n = num(o[key]);
    if (n === null) {
      if (required) errors.push(`「${label}」请填一个金额。`);
      return null;
    }
    if (n < 10 || n > 2000) {
      errors.push(`「${label}」请填 10 到 2000 欧之间的金额。`);
      return null;
    }
    return Math.round(n * 100) / 100;
  };

  const store = readStoreUrl(o.storeUrl);
  if (typeof store === 'string') errors.push(store);
  const storeUrl = typeof store === 'string' ? '' : store.url;

  const adults = int('adults', '成年人', 1, 12);
  const children = int('children', '孩子', 0, 12);
  const budgetMax = money('budgetMax', '预算上限', true) ?? 0;
  const budgetMin = money('budgetMin', '预算下限', false);
  const budgetTarget = money('budgetTarget', '目标金额', false);
  if (budgetMax) {
    if (budgetMin !== null && budgetMin >= budgetMax) errors.push('「预算下限」要小于上限；不需要下限就留空。');
    if (budgetTarget !== null && budgetTarget > budgetMax) errors.push('「目标金额」不能超过上限。');
    if (budgetTarget !== null && budgetMin !== null && budgetTarget <= budgetMin) errors.push('「目标金额」要大于下限。');
  }
  const lunchDays = int('lunchDays', '带饭天数', 0, 7);
  const lunchPeople = lunchDays ? int('lunchPeople', '带饭人数', 1, 12) : 0;
  const homeMeals = int('homeMeals', '在家正餐', 0, 21);

  const sections: SetupForm['sections'] = [];
  const raw = Array.isArray(o.sections) ? o.sections.slice(0, MAX_SECTIONS) : [];
  for (const s of raw as Record<string, unknown>[]) {
    const title = String(s?.title ?? '').replace(/[\r\n]+/g, ' ').replace(/^#+\s*/, '').trim().slice(0, 80);
    if (!title || title.startsWith('基本')) continue;
    const body = String(s?.body ?? '').replace(/\r\n/g, '\n');
    if (body.length > MAX_BODY) errors.push(`「${title}」太长了（最多 ${MAX_BODY} 字）。`);
    if (/<!--|-->/.test(body)) errors.push(`「${title}」里请不要写 <!-- 或 -->。`);
    sections.push({ title, body: body.trim() });
  }

  if (errors.length) return { errors };
  return {
    errors,
    form: { storeUrl, adults, children, budgetMin, budgetMax, budgetTarget, lunchDays, lunchPeople, homeMeals, sections },
  };
}

function basicLines(f: SetupForm): string[] {
  const budget =
    (f.budgetMin !== null ? `${f.budgetMin} 到 ${f.budgetMax} 欧` : `最多 ${f.budgetMax} 欧`) +
    (f.budgetTarget !== null ? `，最好 ${f.budgetTarget} 左右` : '');
  return [
    `- 商店网址：${f.storeUrl}`,
    `- 人数：${f.adults} 个成年人${f.children ? `，${f.children} 个孩子` : ''}`,
    `- 每周预算：${budget}`,
    `- 带饭：${f.lunchDays ? `每周 ${f.lunchDays} 天，${f.lunchPeople} 个人带` : '不带'}`,
    `- 在家正餐：每周 ${f.homeMeals} 顿，不含带饭`,
  ];
}

/**
 * Builds 偏好.md from a validated form. `base` is the file being replaced (or
 * the template): its heading and fill-in notes above the first section are kept.
 * Throws when the parser would not read back what the user entered.
 */
export function prefsMarkdown(f: SetupForm, base: string): string {
  const md = [
    preambleOf(base) || '# 买菜偏好',
    '',
    '## 基本（必填）',
    ...basicLines(f),
    ...f.sections.flatMap((s) => ['', `## ${s.title}`, s.body]),
    '',
  ].join('\n');

  const r = parsePrefs(md);
  const b = r.prefs?.basic;
  const same =
    r.ok && b !== undefined &&
    b.storeUrl === f.storeUrl &&
    b.adults === f.adults &&
    b.children === f.children &&
    b.budget.max === f.budgetMax &&
    (b.budget.min ?? null) === f.budgetMin &&
    (f.budgetTarget === null || b.budget.target === f.budgetTarget) &&
    b.lunchboxes.days === f.lunchDays &&
    (f.lunchDays === 0 || b.lunchboxes.people === f.lunchPeople) &&
    b.homeMeals === f.homeMeals;
  if (!same) throw new Error(`生成的偏好文件没能按原样读回，未保存。${r.errors.join('；')}`);
  return md;
}
