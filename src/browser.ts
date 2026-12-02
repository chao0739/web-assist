// Browser layer: the user's installed Chrome, driven by Playwright, with its
// own persistent profile so the user's login survives between runs. The user
// logs in by hand in that window; this code never sees a password.

import { chromium, type BrowserContext, type Locator, type Page } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { assertClickable, assertNavigable, GuardError, isAllowedHost, isForbiddenUrl } from './guard.ts';

export interface BrowserOptions {
  profileDir: string;
  headless: boolean;
  allowedHosts: string[];
  /** Login mode: the user drives the window; no host restriction. */
  userDriven?: boolean;
}

export class GuardedBrowser {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly allowedHosts: string[];
  readonly violations: string[] = [];

  private constructor(context: BrowserContext, page: Page, allowedHosts: string[]) {
    this.context = context;
    this.page = page;
    this.allowedHosts = allowedHosts;
  }

  static async launch(opts: BrowserOptions): Promise<GuardedBrowser> {
    await mkdir(opts.profileDir, { recursive: true });
    let context: BrowserContext;
    try {
      context = await chromium.launchPersistentContext(opts.profileDir, {
        channel: process.env.WEB_ASSIST_BROWSER_CHANNEL ?? 'chrome',
        headless: opts.headless,
        viewport: opts.headless ? { width: 1366, height: 900 } : null,
        locale: 'fr-FR',
      });
    } catch (e) {
      const msg = String((e as Error).message);
      if (/ProcessSingleton|profile.*in use|user data directory is already in use/i.test(msg)) {
        throw new Error('浏览器配置正被另一个 web-assist 进程使用（比如 MCP 服务或 login 窗口还开着）。请先关掉它再试。');
      }
      if (/executable doesn't exist|chrome.*not found|Chromium distribution/i.test(msg)) {
        throw new Error('没找到本机 Chrome。请安装 Google Chrome，或设置环境变量 WEB_ASSIST_BROWSER_CHANNEL=msedge 改用 Edge。');
      }
      throw e;
    }
    const page = context.pages()[0] ?? (await context.newPage());
    const gb = new GuardedBrowser(context, page, opts.allowedHosts);
    if (!opts.userDriven) await gb.installGuards();
    return gb;
  }

  private async installGuards(): Promise<void> {
    // Abort any navigation to checkout/payment pages, whoever triggers it.
    await this.context.route(
      (url) => isForbiddenUrl(url.toString()),
      async (route) => {
        const req = route.request();
        if (req.isNavigationRequest()) {
          this.violations.push(`blocked navigation: ${req.url()}`);
          await route.abort('blockedbyclient');
        } else {
          await route.continue();
        }
      },
    );
    // Off-site navigation (e.g. a link on the page): record it and go back.
    this.page.on('framenavigated', async (frame) => {
      if (frame !== this.page.mainFrame()) return;
      const url = frame.url();
      if (url.startsWith('about:') || url.startsWith('chrome')) return;
      if (!isAllowedHost(url, this.allowedHosts)) {
        this.violations.push(`left allowed site: ${url}`);
        await this.page.goBack().catch(() => undefined);
      }
    });
    // Never accept browser dialogs (confirm/alert) on the user's behalf.
    this.page.on('dialog', (d) => void d.dismiss().catch(() => undefined));
  }

  async goto(url: string): Promise<void> {
    assertNavigable(url, this.allowedHosts);
    try {
      await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (e) {
      // Some pages (e.g. the cart) reload themselves once right after loading.
      if (!/interrupted by another navigation/i.test(String((e as Error).message))) throw e;
      await this.page.waitForLoadState('domcontentloaded', { timeout: 30000 });
    }
    if (this.violations.length && isForbiddenUrl(this.page.url())) {
      throw new GuardError('页面被重定向到结账相关页面，已拦截。');
    }
    await this.dismissCookieBanner();
  }

  /** Cookie banners: always the most privacy-preserving choice. */
  async dismissCookieBanner(): Promise<void> {
    const refuse = this.page
      .locator('button, a')
      .filter({ hasText: /^(continuer sans accepter|tout refuser|refuser tout|refuser|reject all)$/i })
      .first();
    try {
      if (await refuse.isVisible({ timeout: 1500 })) await refuse.click({ timeout: 3000 });
    } catch {
      // no banner
    }
  }

  /** Click with the forbidden-control check applied to the element's own label. */
  async safeClick(locator: Locator): Promise<void> {
    const label = `${(await locator.getAttribute('aria-label').catch(() => null)) ?? ''} ${(await locator.innerText().catch(() => '')) ?? ''}`;
    assertClickable(label);
    await locator.click({ timeout: 10000 });
  }

  async close(): Promise<void> {
    await this.context.close().catch(() => undefined);
  }
}

export { GuardError };
