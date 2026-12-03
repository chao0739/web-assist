// Runs the in-page extractors against saved HTML in headless Chrome.
// Skipped automatically when no local Chrome is available.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { extractCart, extractHeader, extractSearchResults } from '../src/adapters/auchan-dom.ts';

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

test('search results', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('auchan-search.html'));
  const items = await page.evaluate(extractSearchResults, 10);
  assert.equal(items.length, 3);
  assert.deepEqual(
    { ref: items[0].ref, name: items[0].name, size: items[0].size, price: items[0].price, unit: items[0].unitPrice, inCart: items[0].inCart, available: items[0].available, sponsored: items[0].sponsored },
    { ref: 'C1351964', name: 'Carottes', size: '1 kg', price: 1.25, unit: '1,25€ / kg', inCart: 1, available: true, sponsored: false },
  );
  assert.equal(items[1].price, 1.31, 'discounted price wins over the struck-through one');
  assert.equal(items[1].sponsored, true);
  assert.match(items[1].promo, /-34%/);
  assert.equal(items[1].inCart, 0);
  assert.equal(items[2].available, false, 'Bientôt dispo has no add button');
});

test('header: logged in, store, cart', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('auchan-search.html'));
  assert.deepEqual(await page.evaluate(extractHeader), {
    loggedIn: true, userName: 'Marie', mode: 'Retrait', store: 'Auchan Drive Exemple', cartTotal: 8.63, cartCount: 9,
  });
});

test('header: logged out, no store', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('auchan-cart.html'));
  const h = await page.evaluate(extractHeader);
  assert.equal(h.loggedIn, false);
  assert.match(h.store, /Choisir/);
});

test('cart lines and total', async (t) => {
  if (skip) return t.skip(skip);
  await page.setContent(fixture('auchan-cart.html'));
  const c = await page.evaluate(extractCart);
  assert.equal(c.total, 4.22);
  assert.equal(c.lines.length, 2);
  assert.deepEqual(c.lines[0], {
    ref: 'C1868203', name: 'Poivrons prix bas', size: '2 pièces', unitPrice: '0,50 €/ pce', qty: 3, lineTotal: 2.97, section: 'Fruits, légumes',
  });
  assert.equal(c.lines[1].qty, 1);
  assert.equal(c.lines[1].name, 'Carottes', 'promo flap is not part of the name');
  assert.equal(c.lines[1].unitPrice, '1,25 €/ kg', 'unit price, not the promo flap in front of it');
});
