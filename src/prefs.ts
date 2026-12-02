// Parse the user's natural-language preferences file (偏好.md).
//
// Only the 「基本」 section is read by code, and only for the few numbers the
// guardrails and the quantity calculator need. Everything else is handed to
// the agent verbatim. When a required number cannot be read, parsing fails
// with a message that says exactly which line to fix — it never guesses.

export interface BasicPrefs {
  storeUrl: string;
  storeHost: string;
  adults: number;
  children: number;
  budget: { min?: number; max: number; target: number };
  lunchboxes: { days: number; people: number; total: number };
  homeMeals: number;
}

export interface Prefs {
  basic: BasicPrefs;
  /** Section title -> raw text, for every section except 「基本」. */
  sections: Record<string, string>;
  raw: string;
}

export interface PrefsResult {
  ok: boolean;
  prefs?: Prefs;
  errors: string[];
  warnings: string[];
}

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 俩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** Turn Chinese numerals (一 … 九十九) into Arabic digits so regexes can read them. */
export function normalizeNumbers(text: string): string {
  let s = text.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  s = s.replace(/([一二两三四五六七八九]?)十([一二三四五六七八九]?)/g, (_m, a: string, b: string) => {
    const tens = a ? CN_DIGITS[a] : 1;
    const ones = b ? CN_DIGITS[b] : 0;
    return String(tens * 10 + ones);
  });
  s = s.replace(/[零一二两俩三四五六七八九]/g, (c) => String(CN_DIGITS[c]));
  return s;
}

function numbersIn(text: string): number[] {
  return [...normalizeNumbers(text).matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.')));
}

export function splitSections(markdown: string): { title: string; body: string }[] {
  const text = markdown.replace(/<!--[\s\S]*?-->/g, '');
  const parts = text.split(/^##\s+/m);
  return parts.slice(1).map((p) => {
    const nl = p.indexOf('\n');
    const title = (nl === -1 ? p : p.slice(0, nl)).trim();
    const body = nl === -1 ? '' : p.slice(nl + 1).trim();
    return { title, body };
  });
}

function basicLines(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of body.split('\n')) {
    const m = line.match(/^\s*[-*]?\s*([^:：]+?)\s*[:：]\s*(.*)$/);
    if (m) out.set(m[1].trim(), m[2].trim());
  }
  return out;
}

function findValue(lines: Map<string, string>, keys: string[]): string | undefined {
  for (const [k, v] of lines) if (keys.some((key) => k.includes(key))) return v;
  return undefined;
}

export function parsePeople(value: string): { adults: number; children: number } | string {
  const s = normalizeNumbers(value);
  const kid = s.match(/(\d+)\s*(?:个|位|名)?\s*(?:孩子|儿童|小孩|宝宝|小朋友|kids?|enfants?)/i);
  const children = kid ? Number(kid[1]) : 0;
  const rest = kid ? s.replace(kid[0], ' ') : s;
  const adult = rest.match(/(\d+)\s*(?:个|位|名)?\s*(?:成年人|成人|大人|人|adultes?|adults?)/i) ?? rest.match(/(\d+)/);
  if (!adult) return '「人数」这一行没读到成年人数量，请写成：- 人数：2 个成年人';
  const adults = Number(adult[1]);
  if (adults < 1 || adults > 12) return `「人数」读到 ${adults} 个成年人，超出 1–12 的范围，请检查。`;
  return { adults, children };
}

export function parseBudget(value: string): BasicPrefs['budget'] | string {
  const s = normalizeNumbers(value);
  const nums = numbersIn(s);
  if (nums.length === 0) return '「每周预算」这一行没找到数字，请写成：- 每周预算：80 到 120 欧，最好 105 左右';
  const max = Math.max(...nums);
  if (max < 10 || max > 2000) return `「每周预算」读到上限 ${max} 欧，不在 10–2000 欧之间，请检查。`;
  const targetMatch = s.match(/(?:最好|目标|理想|大约|大概|控制在|左右)\s*(\d+(?:[.,]\d+)?)/) ?? s.match(/(\d+(?:[.,]\d+)?)\s*(?:欧|€|eur)?\s*左右/i);
  let target: number;
  let min: number | undefined;
  if (targetMatch) {
    target = Number(targetMatch[1].replace(',', '.'));
    const others = nums.filter((n) => n !== target && n !== max);
    min = others.length ? Math.min(...others) : undefined;
  } else if (nums.length >= 3) {
    const sorted = [...nums].sort((a, b) => a - b);
    min = sorted[0];
    target = sorted[1];
  } else if (nums.length === 2) {
    min = Math.min(...nums);
    target = Math.round((min + max) / 2);
  } else {
    target = Math.round(max * 0.85);
  }
  if (target > max) target = max;
  if (min !== undefined && min >= max) min = undefined;
  return { min, max, target };
}

export function parseLunchboxes(value: string | undefined, adults: number): { result: BasicPrefs['lunchboxes']; warning?: string } {
  if (!value || /^(无|没有|不带|0|否|不需要)/.test(value.trim())) return { result: { days: 0, people: 0, total: 0 } };
  const s = normalizeNumbers(value);
  const dayM = s.match(/(\d+)\s*(?:天|日|days?|jours?)/i) ?? s.match(/(\d+)/);
  if (!dayM) return { result: { days: 0, people: 0, total: 0 }, warning: '「带饭」这一行没读到天数，按不带饭处理。' };
  const days = Math.min(7, Number(dayM[1]));
  let people: number | undefined;
  const pm = s.replace(dayM[0], ' ').match(/(\d+)\s*(?:个)?\s*人/);
  if (pm) people = Number(pm[1]);
  else if (/都带|全家|大家|每个人/.test(s)) people = adults;
  else if (/只有我|我一个|就我|一个人/.test(s)) people = 1;
  let warning: string | undefined;
  if (people === undefined) {
    people = adults;
    warning = `「带饭」没写几个人带，按全部 ${adults} 个成年人处理。`;
  }
  return { result: { days, people, total: days * people }, warning };
}

export function parseHomeMeals(value: string | undefined, lunchboxDays: number): { meals: number; warning?: string } {
  if (value) {
    const s = normalizeNumbers(value);
    const m = s.match(/(\d+)\s*顿/) ?? s.match(/(\d+)/);
    if (m) return { meals: Math.min(21, Number(m[1])) };
  }
  const meals = 14 - lunchboxDays;
  return { meals, warning: `没读到「在家正餐」，按每周 ${meals} 顿（14 顿午晚餐减去带饭天数）处理。` };
}

export function parsePrefs(markdown: string): PrefsResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sections = splitSections(markdown);
  const basicSection = sections.find((s) => s.title.startsWith('基本'));
  if (!basicSection) {
    return { ok: false, errors: ['没找到「## 基本」这一节。请按模板保留这个标题。'], warnings };
  }
  const lines = basicLines(basicSection.body);

  const urlValue = findValue(lines, ['商店网址', '网址', '网站', '商店']);
  let storeUrl = '';
  let storeHost = '';
  const urlMatch = urlValue?.match(/https?:\/\/[^\s)）]+/) ?? urlValue?.match(/(?:www\.)?[a-z0-9-]+\.[a-z.]{2,}/i);
  if (!urlMatch) {
    errors.push('「商店网址」这一行没找到网址，请写成：- 商店网址：https://www.auchan.fr');
  } else {
    storeUrl = urlMatch[0].startsWith('http') ? urlMatch[0] : `https://${urlMatch[0]}`;
    try {
      storeHost = new URL(storeUrl).hostname.toLowerCase();
    } catch {
      errors.push(`「商店网址」里的 ${urlMatch[0]} 不是有效网址。`);
    }
  }

  const peopleValue = findValue(lines, ['人数', '几口人', '家庭']);
  let adults = 0;
  let children = 0;
  if (!peopleValue) errors.push('缺少「人数」这一行，请加上：- 人数：2 个成年人');
  else {
    const p = parsePeople(peopleValue);
    if (typeof p === 'string') errors.push(p);
    else ({ adults, children } = p);
  }

  const budgetValue = findValue(lines, ['预算']);
  let budget: BasicPrefs['budget'] = { max: 0, target: 0 };
  if (!budgetValue) errors.push('缺少「每周预算」这一行，请加上：- 每周预算：80 到 120 欧，最好 105 左右');
  else {
    const b = parseBudget(budgetValue);
    if (typeof b === 'string') errors.push(b);
    else budget = b;
  }

  const lb = parseLunchboxes(findValue(lines, ['带饭', '便当']), adults || 1);
  if (lb.warning) warnings.push(lb.warning);
  const hm = parseHomeMeals(findValue(lines, ['在家正餐', '在家吃', '在家做']), lb.result.days);
  if (hm.warning) warnings.push(hm.warning);

  if (errors.length) return { ok: false, errors, warnings };

  const other: Record<string, string> = {};
  for (const s of sections) if (s !== basicSection) other[s.title] = s.body;

  return {
    ok: true,
    errors,
    warnings,
    prefs: {
      basic: { storeUrl, storeHost, adults, children, budget, lunchboxes: lb.result, homeMeals: hm.meals },
      sections: other,
      raw: markdown,
    },
  };
}
