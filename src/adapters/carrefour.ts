// Carrefour (carrefour.fr). Differences from Auchan that shape this adapter:
// - The site answers headless browsers with a robot check, so this adapter only
//   runs in a visible window (see `visibleOnly` in adapters/index.ts). If the
//   check shows up anyway, every tool stops and the user is asked to pass it
//   themselves — this code never touches it.
// - A product is its EAN; `/p/x-<EAN>` redirects to the product page.
// - The cart is read from the side panel behind the header's cart button, so
//   the checkout funnel (`/cart/...`) is never opened.
// - The cart total includes a returnable-bag deposit per article, which is not
//   known before adding: the budget is checked again after every unit and the
//   unit is taken back out if it went over.

import type { Locator } from 'playwright-core';
import type { GuardedBrowser } from '../browser.ts';
import { assertWithinBudget, GuardError } from '../guard.ts';
import { extractCart, extractHeader, extractProductPage, extractSearchResults, isChallengePage } from './carrefour-dom.ts';
import type { AddResult, Cart, DecreaseResult, Product, StoreAdapter, StoreStatus } from './types.ts';

const BASE = 'https://www.carrefour.fr';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Logging in to carrefour.fr fails in the window this software opens (the login
// page has a robot check), so the messages point at the flow in the skill
// instead of at `web-assist login`.
const LOGIN_HELP =
  '家乐福的登录页有人机验证，在本软件打开的窗口里登录不了：搜索（search）可以照常用；加购和核对请按技能说明「家乐福」一节，在用户常用的 Chrome 里做（用户自己登录、选门店），没有这类工具时由用户自己加购。';
const CHALLENGE_HELP = '请在本软件弹出的 Chrome 窗口里自己完成验证，然后再试。';

export class CarrefourAdapter implements StoreAdapter {
  readonly id = 'carrefour';
  readonly label = 'Carrefour';
  readonly hosts = ['carrefour.fr'];
  private readonly b: GuardedBrowser;

  constructor(browser: GuardedBrowser) {
    this.b = browser;
  }

  private get page() {
    return this.b.page;
  }

  /** Every navigation goes through here: stop dead on the robot check. */
  private async go(url: string): Promise<void> {
    await this.b.goto(url);
    await this.page.waitForSelector('[data-testid="mainbar"]', { timeout: 15000 }).catch(() => undefined);
    if (await this.page.evaluate(isChallengePage)) {
      throw new GuardError(`carrefour.fr 要求人机验证，已停止。本软件不会代为通过验证。${CHALLENGE_HELP}`);
    }
  }

  private async onSite(): Promise<void> {
    const url = this.page.url();
    if (!/^https:\/\/www\.carrefour\.fr\//.test(url) || /\/cart(\/|$)/.test(new URL(url).pathname)) await this.go(`${BASE}/`);
  }

  /** The header's cart amount arrives after load; wait until it holds steady. */
  private async header() {
    await this.page.waitForSelector('[data-testid="mainbar-item-cart"]', { timeout: 15000 }).catch(() => undefined);
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    let prev = await this.page.evaluate(extractHeader);
    let steady = 0;
    const start = Date.now();
    while (Date.now() - start < 10000) {
      await sleep(500);
      const cur = await this.page.evaluate(extractHeader);
      if (cur.cartTotal === prev.cartTotal && cur.cartCount === prev.cartCount && cur.loggedIn === prev.loggedIn) {
        if (++steady >= 4) return cur;
      } else steady = 0;
      prev = cur;
    }
    return prev;
  }

  async status(): Promise<StoreStatus> {
    await this.go(`${BASE}/`);
    const h = await this.header();
    let problem: string | undefined;
    if (!h.loggedIn) problem = `本软件的窗口里没有登录 carrefour.fr。${LOGIN_HELP}`;
    else if (!h.store) problem = '还没选门店/取货方式：请用户自己在窗口里选好（Drive 或配送）。';
    return { site: 'carrefour.fr', ...h, ready: !problem, problem };
  }

  private async requireReady(): Promise<void> {
    await this.onSite();
    const h = await this.header();
    if (!h.loggedIn) throw new GuardError(`本软件的窗口里没有登录 carrefour.fr，停止操作。${LOGIN_HELP}`);
    if (!h.store) throw new GuardError('还没选门店/取货方式，停止操作：请用户自己在窗口里选好（Drive 或配送）。');
  }

  async search(query: string, limit = 12): Promise<Product[]> {
    await this.go(`${BASE}/s?q=${encodeURIComponent(query)}`);
    await this.page.waitForSelector('article.product-list-card-plp-grid-new', { timeout: 15000 }).catch(() => undefined);
    await this.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined);
    const items = await this.page.evaluate(extractSearchResults, Math.max(1, Math.min(limit, 40)));
    return items.filter((p) => p.ref).map((p) => ({ ...p, url: `${BASE}/p/x-${p.ref}` }));
  }

  private async waitForCartChange(before: { total: number | null; count: number | null }, ms = 10000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      await sleep(500);
      const h = await this.page.evaluate(extractHeader);
      if (h.cartTotal !== before.total || h.cartCount !== before.count) return h;
    }
    return null;
  }

  /** The offer box on screen (the page also carries a hidden mobile copy). */
  private offerBox(): Locator {
    return this.page.locator('[data-testid="delivery-choice"]').filter({ visible: true }).first();
  }

  /** "X a bien été ajouté au panier" covers the page after the first unit: close it, buy nothing from it. */
  private async dismissAddedDialog(): Promise<void> {
    const cont = this.page.locator('.post-add-to-cart-modal .post-add-to-cart-modal__button-continue').first();
    if (await cont.isVisible({ timeout: 2500 }).catch(() => false)) {
      await this.b.safeClick(cont);
      await cont.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined);
    }
  }

  async add(ref: string, qty: number, budgetMax: number): Promise<AddResult> {
    if (!/^\d{8,14}$/.test(ref)) throw new GuardError(`商品编号 ${ref} 格式不对，应来自 search 结果里的 ref（8–14 位数字的条码，如 3276554163158）。`);
    if (!Number.isInteger(qty) || qty < 1 || qty > 12) throw new GuardError('数量必须是 1–12 的整数。');
    await this.requireReady();
    await this.go(`${BASE}/p/x-${ref}`);
    await this.page.waitForSelector('[data-testid="delivery-choice"], h1', { timeout: 15000 }).catch(() => undefined);
    const info = await this.page.evaluate(extractProductPage);
    const name = info.name || ref;
    if (!info.addable || info.ref !== ref) {
      return { ref, name, unitPrice: info.price, requested: qty, added: 0, qtyInCart: info.inCart, cartTotalBefore: null, cartTotalAfter: null, ok: false, message: '这个商品现在不能加购（缺货、不在本门店售卖，或页面不是这个商品），请换同类商品。' };
    }
    const before = await this.header();
    if (info.price === null) throw new GuardError(`读不到 ${name} 的价格，为了守住预算不加购。`);
    assertWithinBudget(before.cartTotal ?? 0, info.price * qty, budgetMax);

    const box = this.offerBox();
    const first = box.locator('.add-to-cart button').filter({ hasText: /ajouter au panier/i }).first();
    const plus = box.locator('[data-testid="quantity-counter-increment"]').first();
    let added = 0;
    let overBudget = false;
    let last = { total: before.cartTotal, count: before.cartCount };
    for (let i = 0; i < qty; i++) {
      const click = async () => {
        await this.b.safeClick((await plus.isVisible().catch(() => false)) ? plus : first);
        const changed = await this.waitForCartChange(last);
        await this.dismissAddedDialog();
        return changed;
      };
      // one retry, as the task rules require
      const changed = (await click()) ?? (await click());
      if (!changed) break;
      added++;
      last = { total: changed.cartTotal, count: changed.cartCount };
      if ((changed.cartTotal ?? 0) > budgetMax + 1e-9) {
        // fees pushed the real total over the cap: take this unit back out
        overBudget = true;
        await this.b.safeClick(box.locator('[data-testid="quantity-counter-decrement"]').first());
        const undone = await this.waitForCartChange(last);
        if (undone) {
          added--;
          last = { total: undone.cartTotal, count: undone.cartCount };
        }
        break;
      }
    }
    const after = await this.page.evaluate(extractProductPage);
    const ok = added === qty;
    return {
      ref, name, unitPrice: info.price, requested: qty, added, qtyInCart: after.inCart,
      cartTotalBefore: before.cartTotal, cartTotalAfter: last.total, ok,
      message: ok
        ? `已加入 ${added} 件`
        : overBudget
          ? `只加入了 ${added}/${qty} 件：再加一件，含袋子押金的总价会超过预算上限 ${budgetMax.toFixed(2)} €${(last.total ?? 0) > budgetMax ? '（撤回失败，请用 decrease 减少）' : '，已撤回'}`
          : `只加入了 ${added}/${qty} 件，购物车没有变化，已跳过剩下的`,
    };
  }

  private panel(): Locator {
    return this.page.locator('.basket-panel');
  }

  private async openPanel(): Promise<void> {
    const content = this.panel().locator('[data-testid="basket-product-list"], [data-testid="empty-basket"]').first();
    if (await content.isVisible().catch(() => false)) return;
    await this.b.safeClick(this.page.locator('[data-testid="mainbar-item-cart"]').first());
    await content.waitFor({ state: 'visible', timeout: 10000 });
  }

  private async closePanel(): Promise<void> {
    const close = this.panel().locator('[data-testid="basket-panel-close-button"]').first();
    if (await close.isVisible().catch(() => false)) await this.b.safeClick(close).catch(() => undefined);
  }

  /** Reads the open panel until it agrees with the header's article count. */
  private async readPanel(expectedCount: number | null): Promise<Cart> {
    const deadline = Date.now() + 15000;
    let c = await this.page.evaluate(extractCart);
    while (Date.now() < deadline) {
      const count = c.lines.reduce((s, l) => s + l.qty, 0);
      if (c.total !== null && (expectedCount === null || count === expectedCount)) break;
      await sleep(600);
      c = await this.page.evaluate(extractCart);
    }
    return { ...c, count: c.lines.reduce((s, l) => s + l.qty, 0) };
  }

  async cart(): Promise<Cart> {
    await this.onSite();
    const h = await this.header();
    if (h.cartCount === 0) return { lines: [], total: 0, count: 0 };
    await this.openPanel();
    try {
      return await this.readPanel(h.cartCount);
    } finally {
      await this.closePanel();
    }
  }

  async decrease(ref: string, qty: number): Promise<DecreaseResult> {
    if (!/^\d{8,14}$/.test(ref)) throw new GuardError(`商品编号 ${ref} 格式不对。`);
    await this.requireReady();
    let removed = 0;
    let name = ref;
    let h = await this.header();
    try {
      for (let i = 0; i < qty && (h.cartCount ?? 0) > 0; i++) {
        await this.openPanel();
        const c = await this.readPanel(h.cartCount);
        const line = c.lines.find((l) => l.ref === ref);
        if (!line) break;
        name = line.name;
        const item = this.panel()
          .locator('[data-testid="basket-product-item"]')
          .filter({ has: this.page.locator(`.product-card-basket[data-testid="${ref}"]`) })
          .first();
        // "Retirer 1 …" above one unit, "Supprimer … du panier" for the last one
        await this.b.safeClick(item.locator('[data-testid="quantity-counter-decrement"]').first());
        const changed = await this.waitForCartChange({ total: h.cartTotal, count: h.cartCount });
        if (!changed) break;
        removed++;
        h = changed;
      }
    } finally {
      await this.closePanel();
    }
    return {
      ref, name, removed, cartTotalAfter: h.cartTotal, ok: removed === qty,
      message: removed === qty ? `已减少 ${removed} 件` : `只减少了 ${removed}/${qty} 件`,
    };
  }
}
