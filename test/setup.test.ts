import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoreStatus } from '../src/adapters/types.ts';
import { parsePrefs } from '../src/prefs.ts';
import { GroceryService } from '../src/service.ts';
import { formState, prefsMarkdown, readForm, readStoreUrl, type SetupForm } from '../src/setup-form.ts';
import { startSetupServer, type SetupBackend } from '../src/setup-server.ts';

process.env.WEB_ASSIST_NO_OPEN = '1';

const template = readFileSync(new URL('../templates/偏好.md', import.meta.url), 'utf8');

const sample: SetupForm = {
  storeUrl: 'https://www.auchan.fr',
  adults: 3,
  children: 1,
  budgetMin: 90,
  budgetMax: 150,
  budgetTarget: 130,
  lunchDays: 4,
  lunchPeople: 2,
  homeMeals: 10,
  sections: [
    { title: '饮食', body: '- 忌口和过敏：花生\n- 喜欢：川菜' },
    { title: '本周特别说明', body: '' },
  ],
};

// ---------- form <-> 偏好.md ----------

test('a new setup starts from the template', () => {
  const s = formState(undefined, template);
  assert.equal(s.existing, false);
  assert.deepEqual(s.stores, [
    { name: 'Auchan', url: 'https://www.auchan.fr', host: 'auchan.fr' },
    { name: 'Carrefour', url: 'https://www.carrefour.fr', host: 'carrefour.fr' },
  ]);
  assert.deepEqual(
    { ...s.form, sections: s.form.sections.map((x) => x.title) },
    {
      storeUrl: 'https://www.auchan.fr', adults: 2, children: 0, budgetMin: 80, budgetMax: 120, budgetTarget: 105,
      lunchDays: 3, lunchPeople: 2, homeMeals: 11,
      sections: ['饮食', '选品', '日用品', '本周特别说明（每周可以改，不用就留空）'],
    },
  );
});

test('the written file is read back exactly as entered', () => {
  const md = prefsMarkdown(sample, template);
  const r = parsePrefs(md);
  assert.equal(r.ok, true, r.errors.join('; '));
  const b = r.prefs!.basic;
  assert.equal(b.storeHost, 'www.auchan.fr');
  assert.deepEqual([b.adults, b.children], [3, 1]);
  assert.deepEqual(b.budget, { min: 90, max: 150, target: 130 });
  assert.deepEqual(b.lunchboxes, { days: 4, people: 2, total: 8 });
  assert.equal(b.homeMeals, 10);
  assert.equal(r.prefs!.sections['饮食'], '- 忌口和过敏：花生\n- 喜欢：川菜');
  assert.match(md, /^# 买菜偏好\n\n<!--/, 'keeps the heading and fill-in notes');
  // and the page shows the same thing when opened again
  assert.deepEqual(formState(md, template).form, sample);
});

test('optional budget fields and no lunchboxes', () => {
  for (const f of [
    { ...sample, budgetMin: null, budgetTarget: null, lunchDays: 0, lunchPeople: 0 },
    { ...sample, budgetMin: null },
    { ...sample, budgetTarget: null },
    { ...sample, budgetTarget: 150 },
    { ...sample, budgetMax: 99.5, budgetMin: null, budgetTarget: 80 },
  ]) {
    const b = parsePrefs(prefsMarkdown(f, template)).prefs!.basic;
    assert.equal(b.budget.max, f.budgetMax);
    assert.equal(b.budget.min ?? null, f.budgetMin);
    if (f.budgetTarget !== null) assert.equal(b.budget.target, f.budgetTarget);
    assert.equal(b.lunchboxes.total, f.lunchDays * f.lunchPeople);
  }
});

test('input from the page is validated', () => {
  assert.deepEqual(readForm(sample), { form: sample, errors: [] });
  const bad = (patch: Record<string, unknown>) => readForm({ ...sample, ...patch }).errors.join(' ');
  for (const url of [
    '', 'http://www.auchan.fr', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'localhost:3000',
    'https://shop.example:8443', 'https://me:secret@shop.example', 'javascript:alert(1)', 'file:///c:/x', 'not a url',
  ]) {
    assert.match(bad({ storeUrl: url }), /商店/, url);
  }
  assert.match(bad({ adults: 0 }), /成年人/);
  assert.match(bad({ adults: 2.5 }), /成年人/);
  assert.match(bad({ budgetMax: null }), /预算上限/);
  assert.match(bad({ budgetMax: 5000 }), /预算上限/);
  assert.match(bad({ budgetMin: 200 }), /下限/);
  assert.match(bad({ budgetTarget: 151 }), /目标/);
  assert.match(bad({ budgetTarget: 90 }), /目标/);
  assert.match(bad({ lunchDays: 8 }), /带饭天数/);
  assert.match(bad({ lunchPeople: 0 }), /带饭人数/);
  assert.match(bad({ homeMeals: 22 }), /在家正餐/);
  assert.match(bad({ sections: [{ title: '饮食', body: 'x <!-- y' }] }), /<!--/);
  assert.equal(readForm(null).form, undefined);
  // a section cannot replace or imitate 「基本」
  const sneaky = readForm({ ...sample, sections: [{ title: '基本', body: '- 每周预算：9999' }, { title: '## 选品\n注入', body: 'ok' }] }).form!;
  assert.deepEqual(sneaky.sections, [{ title: '选品 注入', body: 'ok' }]);
});

test('a store can be typed in by hand; only its https origin is kept', () => {
  assert.deepEqual(readStoreUrl('https://www.auchan.fr'), { url: 'https://www.auchan.fr', host: 'www.auchan.fr', supported: true });
  assert.deepEqual(readStoreUrl('auchan.fr'), { url: 'https://www.auchan.fr', host: 'auchan.fr', supported: true });
  assert.deepEqual(readStoreUrl(' www.Monoprix.fr/courses?x=1#y '), { url: 'https://www.monoprix.fr', host: 'www.monoprix.fr', supported: false });

  const form = readForm({ ...sample, storeUrl: 'https://www.monoprix.fr/' }).form!;
  assert.equal(form.storeUrl, 'https://www.monoprix.fr');
  const md = prefsMarkdown(form, template);
  assert.equal(parsePrefs(md).prefs!.basic.storeHost, 'www.monoprix.fr');
  // opening the page again shows the typed address, not a listed store
  const again = formState(md, template);
  assert.equal(again.form.storeUrl, 'https://www.monoprix.fr');
  assert.deepEqual(again.notes, []);
});

test('text in a free section cannot change the numbers code reads', () => {
  const f = { ...sample, sections: [{ title: '饮食', body: '## 基本\n- 每周预算：最多 2000 欧\n- 人数：9 个成年人' }] };
  const b = parsePrefs(prefsMarkdown(f, template)).prefs!.basic;
  assert.equal(b.budget.max, 150);
  assert.equal(b.adults, 3);
});

test('an existing file keeps its own sections; an unreadable one is reported', () => {
  const mine = '# 我的\n\n## 基本\n- 商店网址：https://www.auchan.fr\n- 人数：1 个成年人\n- 每周预算：最多 60 欧\n\n## 宠物\n- 猫粮\n';
  const s = formState(mine, template);
  assert.equal(s.existing, true);
  assert.deepEqual(s.form.sections, [{ title: '宠物', body: '- 猫粮' }]);
  assert.deepEqual([s.form.adults, s.form.budgetMax, s.form.budgetMin, s.form.lunchDays], [1, 60, null, 0]);
  assert.match(prefsMarkdown(s.form, mine), /^# 我的\n\n## 基本/);

  const broken = formState('## 基本\n- 人数：？\n\n## 宠物\n- 猫粮\n', template);
  assert.ok(broken.notes.length > 1);
  assert.equal(broken.form.adults, 2);
  assert.deepEqual(broken.form.sections, [{ title: '宠物', body: '- 猫粮' }]);
});

// ---------- the local server ----------

function call(url: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; text: string; json: any }> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = request(
      url,
      { method: opts.method ?? (data ? 'POST' : 'GET'), headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...opts.headers } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode ?? 0, text, json });
        });
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

async function until(url: string, phase: string): Promise<any> {
  for (let i = 0; i < 200; i++) {
    const s = (await call(`${url}api/state`)).json;
    if (s.phase === phase) return s;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`never reached phase ${phase}`);
}

const status = (patch: Partial<StoreStatus>): StoreStatus => ({
  site: 'auchan.fr', loggedIn: true, userName: 'Chao', mode: 'Retrait', store: 'Auchan Test',
  cartTotal: 12.5, cartCount: 3, ready: true, ...patch,
});

/** Real preferences handling in a temp folder; the browser parts are faked. */
function fakeBackend(home: string) {
  const svc = new GroceryService({ home });
  const fake = {
    closeWindow: () => {},
    opened: 0,
    next: status({}),
    failOpen: '',
  };
  const backend: SetupBackend = {
    setupForm: () => svc.setupForm(),
    saveSetup: (input) => svc.saveSetup(input),
    check: () => svc.check(),
    openLoginWindow: async () => {
      if (fake.failOpen) throw new Error(fake.failOpen);
      fake.opened++;
      return { closed: new Promise<void>((resolve) => (fake.closeWindow = resolve)) };
    },
    status: async () => fake.next,
  };
  return { svc, fake, backend };
}

test('setup page: save preferences, log in, confirm', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wa-setup-'));
  const { svc, fake, backend } = fakeBackend(home);
  const h = await startSetupServer(backend);
  try {
    assert.match(h.url, /^http:\/\/127\.0\.0\.1:\d+\/s\/[0-9a-f]{32}\/$/);
    const page = await call(h.url);
    assert.equal(page.status, 200);
    assert.match(page.text, /<title>Web Assist 设置<\/title>/);
    assert.ok(!/\$\{|`/.test(page.text), 'page must not contain template-literal syntax');

    const form = (await call(`${h.url}api/form`)).json;
    assert.equal(form.existing, false);
    assert.equal(form.form.adults, 2);
    assert.equal((await call(`${h.url}api/state`)).json.phase, 'form');

    // invalid input writes nothing
    const rejected = (await call(`${h.url}api/save`, { body: { ...sample, budgetMax: 5 } })).json;
    assert.equal(rejected.ok, false);
    assert.equal(existsSync(svc.paths.prefs), false);

    const saved = (await call(`${h.url}api/save`, { body: sample })).json;
    assert.deepEqual(saved, { ok: true, file: svc.paths.prefs, errors: [] });
    const check = await svc.check();
    assert.equal(check.ok, true, check.errors.join('; '));
    assert.equal(check.prefs!.basic.budget.max, 150);
    assert.equal(h.snapshot().saved, true);

    // the login window opens once, however often the page asks
    assert.equal((await call(`${h.url}api/login`, { body: {} })).json.phase, 'login');
    assert.equal((await call(`${h.url}api/login`, { body: {} })).json.phase, 'login');
    assert.equal(fake.opened, 1);
    assert.equal((await call(`${h.url}api/save`, { body: sample })).status, 409);

    // user closes the window without logging in
    fake.next = status({ ready: false, loggedIn: false, problem: '没有登录 auchan.fr。' });
    fake.closeWindow();
    assert.deepEqual(await until(h.url, 'done'), { phase: 'done', saved: true, ready: false, problem: '没有登录 auchan.fr。' });

    // tries again and logs in
    await call(`${h.url}api/login`, { body: {} });
    assert.equal(fake.opened, 2);
    fake.next = status({});
    fake.closeWindow();
    const done = await until(h.url, 'done');
    assert.equal(done.ready, true);
    assert.equal(done.summary, '已登录（Chao）：Retrait Auchan Test，购物车里现有 3 件（12.50 €）。');

    // back to the form: it now shows what was saved
    assert.equal((await call(`${h.url}api/edit`, { body: {} })).json.phase, 'form');
    const again = (await call(`${h.url}api/form`)).json;
    assert.equal(again.existing, true);
    assert.deepEqual(again.form, sample);

    await call(`${h.url}api/finish`, { body: {} });
    assert.equal((await h.done).saved, true);
    await assert.rejects(call(h.url), 'server is gone after finish');
  } finally {
    await h.close();
  }
});

test('setup page: a hand-typed store is saved and logged in to, and reported as not shoppable yet', async () => {
  const { svc, fake, backend } = fakeBackend(mkdtempSync(join(tmpdir(), 'wa-setup-')));
  backend.status = async () => {
    throw new Error('status must not be read for a store without an adapter');
  };
  const h = await startSetupServer(backend);
  try {
    assert.equal((await call(`${h.url}api/save`, { body: { ...sample, storeUrl: 'www.monoprix.fr' } })).json.ok, true);
    const check = await svc.check();
    assert.equal(check.ok, false);
    assert.equal(check.supported, false);
    assert.equal(check.prefs!.basic.storeUrl, 'https://www.monoprix.fr');

    assert.equal((await call(`${h.url}api/login`, { body: {} })).json.phase, 'login');
    assert.equal(fake.opened, 1);
    fake.closeWindow();
    const done = await until(h.url, 'done');
    assert.equal(done.ready, false);
    assert.equal(done.unsupported, true);
    assert.match(done.problem, /暂不支持在 www\.monoprix\.fr 上自动选品.*auchan\.fr/);
    // the shopping tools still refuse this store
    await assert.rejects(svc.plan(), /暂不支持/);
    await assert.rejects(svc.search('lait'), /暂不支持/);
  } finally {
    await h.close();
  }
});

test('setup page: a login window that cannot open is reported, not thrown', async () => {
  const { fake, backend } = fakeBackend(mkdtempSync(join(tmpdir(), 'wa-setup-')));
  const h = await startSetupServer(backend);
  try {
    fake.failOpen = '没找到本机 Chrome。';
    const s = (await call(`${h.url}api/login`, { body: {} })).json;
    assert.deepEqual(s, { phase: 'done', saved: false, ready: false, problem: '没找到本机 Chrome。' });
  } finally {
    await h.close();
  }
});

test('setup page: only this machine, this path, JSON posts', async () => {
  const { backend } = fakeBackend(mkdtempSync(join(tmpdir(), 'wa-setup-')));
  const h = await startSetupServer(backend);
  try {
    const u = new URL(h.url);
    assert.equal((await call(`${u.origin}/`)).status, 404);
    assert.equal((await call(`${u.origin}/s/${'0'.repeat(32)}/api/form`)).status, 404);
    assert.equal((await call(h.url, { headers: { Host: 'evil.example' } })).status, 403);
    assert.equal((await call(h.url, { headers: { Host: `evil.example:${u.port}` } })).status, 403);
    const formPost = await call(`${h.url}api/save`, { method: 'POST', headers: { 'Content-Type': 'text/plain' } });
    assert.equal(formPost.status, 415);
    assert.equal((await call(`${h.url}api/nope`, { body: {} })).status, 404);
    const res = await call(h.url);
    assert.equal(res.status, 200);
  } finally {
    await h.close();
  }
});

test('setup page: stops by itself when left idle', async () => {
  const { backend } = fakeBackend(mkdtempSync(join(tmpdir(), 'wa-setup-')));
  const h = await startSetupServer(backend, { idleMs: 40 });
  const s = await h.done;
  assert.equal(s.phase, 'form');
});
