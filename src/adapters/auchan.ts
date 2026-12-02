import type { GuardedBrowser } from '../browser.ts';
import { assertWithinBudget, GuardError } from '../guard.ts';
import { extractCart, extractHeader, extractProductPage, extractSearchResults } from './auchan-dom.ts';
import type { AddResult, Cart, DecreaseResult, Product, StoreAdapter, StoreStatus } from './types.ts';

const BASE = 'https://www.auchan.fr';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class AuchanAdapter implements StoreAdapter {
  readonly id = 'auchan';
  readonly label = 'Auchan';
  readonly hosts = ['auchan.fr'];
  private readonly b: GuardedBrowser;

  constructor(browser: GuardedBrowser) {
    this.b = browser;
  }

  private get page() {
    return this.b.page;
  }

  private async onSite(): Promise<void> {
    if (!this.page.url().includes('auchan.fr')) await this.b.goto(`${BASE}/`);
  }

  /**
   * The header fills the cart amount asynchronously: right after load it shows
   * €0.00, the real amount arrives ~1–2 s later. Wait for the network to calm
   * down, then for the amount to hold steady, before trusting it — the budget
   * check and add verification depend on it.
   */
  private async header() {
    await this.page.waitForSelector('.cartAmount, button.a-headerMenuBtn', { timeout: 15000 }).catch(() => undefined);
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    let prev = await this.page.evaluate(extractHeader);
    let steady = 0;
    const start = Date.now();
    while (Date.now() - start < 10000) {
      await sleep(500);
      const cur = await this.page.evaluate(extractHeader);
      if (cur.cartTotal === prev.cartTotal && cur.cartCount === prev.cartCount) {
        if (++steady >= 4) return cur;
      } else steady = 0;
      prev = cur;
    }
    return prev;
  }

  async status(): Promise<StoreStatus> {
    await this.b.goto(`${BASE}/`);
    const h = await this.header();
    let problem: string | undefined;
    if (!h.loggedIn) problem = '没有登录 auchan.fr。请运行 web-assist login（或让 agent 调用 grocery_login），在弹出的 Chrome 窗口里自己登录并选好门店。';
    else if (!h.store || /choisir/i.test(h.store)) problem = '还没选门店/取货方式。请运行 web-assist login（或让 agent 调用 grocery_login），在窗口里选好 Drive / 自提 / 配送。';
    return { site: 'auchan.fr', ...h, ready: !problem, problem };
  }

  private async requireReady(): Promise<void> {
    await this.onSite();
    const h = await this.header();
    if (!h.loggedIn) throw new GuardError('没有登录 auchan.fr，停止操作。请运行 web-assist login（或调用 grocery_login）登录后重试。');
    if (!h.store || /choisir/i.test(h.store)) throw new GuardError('还没选门店/取货方式，停止操作。请运行 web-assist login（或调用 grocery_login）选好门店后重试。');
  }

  async search(query: string, limit = 12): Promise<Product[]> {
    await this.b.goto(`${BASE}/recherche?text=${encodeURIComponent(query)}`);
    await this.page
      .waitForSelector('article.product-thumbnail, article[itemtype*="Product"]', { timeout: 15000 })
      .catch(() => undefined);
    // in-cart quantities on the cards are filled in asynchronously, like the header
    await this.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined);
    const items = await this.page.evaluate(extractSearchResults, Math.max(1, Math.min(limit, 40)));
    return items.filter((p) => p.ref).map((p) => ({ ...p, url: `${BASE}/p/pr-${p.ref}` }));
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

  async add(ref: string, qty: number, budgetMax: number): Promise<AddResult> {
    if (!/^[A-Z]?\d+$/i.test(ref)) throw new GuardError(`商品编号 ${ref} 格式不对，应来自 search 结果里的 ref（如 C1351964）。`);
    if (!Number.isInteger(qty) || qty < 1 || qty > 12) throw new GuardError('数量必须是 1–12 的整数。');
    await this.requireReady();
    await this.b.goto(`${BASE}/p/pr-${ref}`);
    await this.page.waitForSelector('.offer-selector__add2cart-wrapper, h1', { timeout: 15000 }).catch(() => undefined);
    const info = await this.page.evaluate(extractProductPage);
    const name = info.name || ref;
    if (!info.addable) {
      return { ref, name, unitPrice: info.price, requested: qty, added: 0, qtyInCart: info.inCart, cartTotalBefore: null, cartTotalAfter: null, ok: false, message: '这个商品现在不能加购（缺货或不在本门店售卖），请换同类商品。' };
    }
    const before = await this.header();
    if (info.price === null) throw new GuardError(`读不到 ${name} 的价格，为了守住预算不加购。`);
    assertWithinBudget(before.cartTotal ?? 0, info.price * qty, budgetMax);

    const btn = this.page.locator('.offer-selector__add2cart-wrapper .quantity-selector__button--add').first();
    let added = 0;
    let last = { total: before.cartTotal, count: before.cartCount };
    for (let i = 0; i < qty; i++) {
      await this.b.safeClick(btn);
      let changed = await this.waitForCartChange(last);
      if (!changed) {
        // one retry, as the task rules require
        await this.b.safeClick(btn);
        changed = await this.waitForCartChange(last);
      }
      if (!changed) break;
      added++;
      last = { total: changed.cartTotal, count: changed.cartCount };
    }
    const after = await this.page.evaluate(extractProductPage);
    const ok = added === qty;
    return {
      ref, name, unitPrice: info.price, requested: qty, added, qtyInCart: after.inCart,
      cartTotalBefore: before.cartTotal, cartTotalAfter: last.total, ok,
      message: ok ? `已加入 ${added} 件` : `只加入了 ${added}/${qty} 件，购物车没有变化，已跳过剩下的`,
    };
  }

  async cart(): Promise<Cart> {
    await this.b.goto(`${BASE}/checkout/cart/`);
    // The cart page reloads itself once and fills its lines asynchronously.
    // Read until the header says the cart is loaded and the page agrees with it.
    const h = await this.header();
    const deadline = Date.now() + 20000;
    let c = { lines: [] as Cart['lines'], total: null as number | null };
    while (Date.now() < deadline) {
      await this.page.waitForSelector('article.cart-item__wrp, .sticky-receipt__line', { timeout: 5000 }).catch(() => undefined);
      try {
        c = await this.page.evaluate(extractCart);
      } catch {
        await sleep(500); // execution context destroyed by the self-reload
        continue;
      }
      const qty = c.lines.reduce((s, l) => s + l.qty, 0);
      const emptyCart = (h.cartCount ?? 0) === 0;
      if (emptyCart || (c.total !== null && c.lines.length > 0 && (h.cartCount === null || qty === h.cartCount))) break;
      await sleep(700);
    }
    return { ...c, count: c.lines.reduce((s, l) => s + l.qty, 0) };
  }

  async decrease(ref: string, qty: number): Promise<DecreaseResult> {
    await this.requireReady();
    let removed = 0;
    let name = ref;
    for (let i = 0; i < qty; i++) {
      const c = await this.cart();
      const line = c.lines.find((l) => l.ref === ref);
      if (!line) break;
      name = line.name;
      const item = this.page.locator('article.cart-item__wrp').filter({ has: this.page.locator(`a[href*="pr-${ref}"]`) }).first();
      const minus = item.locator('button[aria-label^="Enlever une quantit"]').first();
      const target = (await minus.count()) ? minus : item.locator('.cart-item__remove').first();
      const before = await this.header();
      await this.b.safeClick(target);
      // removing the last unit may ask for confirmation inside the page
      const confirmBtn = this.page.locator('button').filter({ hasText: /^(supprimer|oui|retirer)$/i }).first();
      if (await confirmBtn.isVisible({ timeout: 1500 }).catch(() => false)) await this.b.safeClick(confirmBtn);
      const changed = await this.waitForCartChange({ total: before.cartTotal, count: before.cartCount });
      if (!changed) break;
      removed++;
    }
    const h = await this.header();
    return {
      ref, name, removed, cartTotalAfter: h.cartTotal, ok: removed === qty,
      message: removed === qty ? `已减少 ${removed} 件` : `只减少了 ${removed}/${qty} 件`,
    };
  }
}
