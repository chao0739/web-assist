// Runs the Carrefour in-page extractors against saved HTML in headless Chrome.
// Skipped automatically when no local Chrome is available.
//
// The cards in carrefour-search.html are real markup from the live site
// (2026-12-03, images and icons removed); the header, the offer box and the
// cart panel are rebuilt from the structure read on the logged-in site.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { extractCart, extractHeader, extractProductPage, extractSearchResults, isChallengePage } from '../src/adapters/carrefour-dom.ts';
import { findAdapter } from '../src/adapters/index.ts';

let browser: Browser | undefined;
let page: Page;
let skip: string | false = false;

before(async () => {
  try {
    browser = await chromium.launch({ channel: process.env.WEB_ASSIST_BROWSER_CHANNEL ?? 'chrome', headless: true });
    page = await browser.newPage();
  } catch (e) {
    skip = `no local Chrome: ${(e as Error).message.split('\n')[0]}`;
  }
});
after(async () => {
  await browser?.close();
});

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('carrefour is registered and never runs headless', () => {
  const entry = findAdapter('www.carrefour.fr');
  assert.equal(entry?.name, 'Carrefour');
  assert.equal(entry?.visibleOnly, true);
  assert.equal(findAdapter('www.auchan.fr')?.visibleOnly, undefined);
});

test('search results', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('carrefour-search.html'));
  const items = await page.evaluate(extractSearchResults, 10);
  assert.equal(items.length, 4);
  assert.deepEqual(items[0], {
    ref: '3276554163158', name: "Lait Demi-Écrémé CARREFOUR CLASSIC'", size: '1L', price: 1.05, unitPrice: '1.05 € / L',
    promo: '-15% Mardi PASS', sponsored: false, available: true, inCart: 0,
  });
  assert.equal(items[1].ref, '3533631574000');
  assert.equal(items[1].sponsored, true);
  assert.ok(items[1].price !== null && items[1].available);
  assert.deepEqual([items[2].ref, items[2].inCart, items[2].available], ['3560071013257', 2, true], 'card of a product already in the cart');
  assert.deepEqual([items[3].available, items[3].price], [false, null], 'no buy button');
  assert.equal((await page.evaluate(extractSearchResults, 2)).length, 2);
});

test('header: logged in, store, cart', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('carrefour-search.html'));
  assert.deepEqual(await page.evaluate(extractHeader), {
    loggedIn: true, userName: 'Marie', mode: 'Drive', store: 'Drive Exemple', cartTotal: 3.59, cartCount: 3,
  });
});

test('header: logged out, no store, empty cart', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('carrefour-cart.html'));
  assert.deepEqual(await page.evaluate(extractHeader), {
    loggedIn: false, userName: '', mode: '', store: '', cartTotal: 0, cartCount: 0,
  });
});

test('product page: reads the offer box on screen, not the hidden mobile copy', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('carrefour-product.html'));
  assert.deepEqual(await page.evaluate(extractProductPage), {
    ref: '3276554163158', name: "Lait Demi-Écrémé CARREFOUR CLASSIC'", price: 1.08, unitPrice: '1.08 € / L', inCart: 2, addable: true,
  });
  assert.deepEqual(
    await page.locator('[data-testid="delivery-choice"]').filter({ visible: true }).first().locator('[data-testid="quantity-counter-increment"]').count(),
    1,
    'the adapter clicks + in the visible box',
  );
});

test('cart panel: lines and the total Carrefour would charge', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('carrefour-cart.html'));
  const c = await page.evaluate(extractCart);
  assert.equal(c.total, 4.96, 'total with the bag deposit, not the 3,91 € subtotal');
  assert.equal(c.lines.length, 2);
  assert.deepEqual(c.lines[0], {
    ref: '3276554163158', name: "Lait Demi-Écrémé CARREFOUR CLASSIC'", size: 'la bouteille 1L', unitPrice: '1.08 € / L', qty: 2, lineTotal: 2.16, section: '',
  });
  assert.deepEqual([c.lines[1].ref, c.lines[1].qty, c.lines[1].lineTotal], ['3560071013257', 1, 1.75]);
});

test('cart panel: empty', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent('<div class="basket-panel"><div data-testid="empty-basket"><p data-testid="empty-basket-title">Votre panier est vide...</p></div></div>');
  assert.deepEqual(await page.evaluate(extractCart), { lines: [], total: 0 });
  await page.setContent('<div class="basket-panel"></div>');
  assert.deepEqual(await page.evaluate(extractCart), { lines: [], total: null }, 'still loading: no total yet');
});

test('robot check page is recognised', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent('<title>Un instant…</title><body><h1>C’est une formalité… si vous êtes un humain !</h1><p>Vérifions ensemble que vous n’êtes pas un robot.</p></body>');
  assert.equal(await page.evaluate(isChallengePage), true);
  await page.setContent(fixture('carrefour-search.html'));
  assert.equal(await page.evaluate(isChallengePage), false);
});
