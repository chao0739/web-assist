// Functions that run INSIDE the carrefour.fr page (passed to page.evaluate).
// They must be self-contained: no imports, no references to module scope.
// Selectors were mapped from the live site on 2026-12-03 (Drive, logged in).
//
// Products are identified by their EAN (the `data-testid` of a card);
// `/p/x-<EAN>` redirects to the product's real page.

import type { DomCart, DomHeader, DomProduct, DomProductPage } from './auchan-dom.ts';

export type { DomCart, DomHeader, DomProduct, DomProductPage };

/** True on the "Vérifions que vous n'êtes pas un robot" page. The adapter stops there. */
export function isChallengePage(): boolean {
  if (document.querySelector('[data-testid="mainbar"], [data-testid="checkout-unified-header"]')) return false;
  const text = `${document.title} ${(document.body?.textContent ?? '').slice(0, 2000)}`;
  return /Un instant|Just a moment|pas un robot|n.êtes pas un robot|Verify you are human/i.test(text);
}

export function extractHeader(): DomHeader {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string | null | undefined): number | null => {
    const m = (s ?? '').replace(/\s/g, '').match(/\d+(?:[.,]\d{1,2})?/);
    return m ? Number(m[0].replace(',', '.')) : null;
  };
  const bar = document.querySelector('[data-testid="mainbar"]');
  // logged in: <button aria-label="Bonjour, vous êtes connecté en tant que Chao">Bonjour Chao</button>
  const acct = [...(bar?.querySelectorAll('button[aria-label], a[aria-label]') ?? [])].find((e) =>
    /connect[ée]e? en tant que/i.test(e.getAttribute('aria-label') ?? ''),
  );
  const userName = acct
    ? norm((acct.getAttribute('aria-label') ?? '').replace(/^.*en tant que/i, '')) || norm(acct.textContent).replace(/^Bonjour,?\s*/i, '')
    : '';
  // the chosen service is the only pill with a store name and a check mark
  const pill = document.querySelector('[data-testid="pill"].pill--active');
  const cartBtn = document.querySelector('[data-testid="mainbar-item-cart"]');
  const amount = cartBtn?.querySelector('[data-testid="mainbar-item-cart_amount"]');
  const qty = cartBtn?.querySelector('[data-testid="mainbar-item-cart_quantity"]');
  return {
    loggedIn: !!acct,
    userName,
    mode: pill ? norm(pill.querySelector('.pill__informations-title')?.textContent) : '',
    store: pill ? norm(pill.querySelector('.pill__informations-bottom__text')?.textContent) : '',
    // an empty cart shows only "Mon panier": no amount, no badge
    cartTotal: amount ? money(amount.textContent) : cartBtn ? 0 : null,
    cartCount: qty ? Number(norm(qty.textContent).replace(/\D/g, '')) || 0 : cartBtn ? 0 : null,
  };
}

export function extractSearchResults(limit: number): DomProduct[] {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string | null | undefined): number | null => {
    const m = (s ?? '').replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/);
    return m ? Number(m[1].replace(',', '.')) : null;
  };
  const cards = [...document.querySelectorAll('article.product-list-card-plp-grid-new')];
  return cards.slice(0, limit).map((a) => {
    const href = a.querySelector('[data-testid="product-card-primary-link"]')?.getAttribute('href') ?? '';
    const tid = a.getAttribute('data-testid') ?? '';
    const ref = /^\d{8,14}$/.test(tid) ? tid : ((href.split(/[?#]/)[0].match(/(\d{8,14})$/) ?? [])[1] ?? '');
    const text = norm(a.textContent);
    const promos = [...a.querySelectorAll('[data-testid="product-card-badges-section"] .sticker-promo__text')].map((e) => norm(e.textContent));
    const input = a.querySelector('[data-testid="quantity-button-input"] input') as HTMLInputElement | null;
    const buyBtn = a.querySelector('[data-testid="product-card-cta-section"] .add-to-cart button');
    return {
      ref,
      name: norm(a.querySelector('[data-testid="product-card-title-container"] h3')?.textContent) || norm(a.querySelector('[data-testid="product-card-primary-link"]')?.textContent),
      size: [...a.querySelectorAll('[data-testid="product-card-details-section"] .c-tag')].map((e) => norm(e.textContent)).filter(Boolean).join(' · '),
      price: money(a.querySelector('[data-testid="product-price__amount--main"]')?.textContent),
      unitPrice: norm(a.querySelector('.product-list-card-plp-grid-new__per-unit-label')?.textContent),
      promo: [...new Set(promos)].filter(Boolean).join(' / '),
      sponsored: !!a.querySelector('.product-list-card-plp-grid-new__sponsored') || /Sponsoris/i.test(text),
      available: (!!buyBtn || !!input) && !/Indisponible|Rupture|Épuisé|Bient[ôo]t dispo/i.test(text),
      inCart: input ? Number(input.value || input.getAttribute('value')) || 0 : 0,
    };
  });
}

export function extractProductPage(): DomProductPage {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string | null | undefined): number | null => {
    const m = (s ?? '').replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/);
    return m ? Number(m[1].replace(',', '.')) : null;
  };
  // The offer box exists twice (desktop + mobile layout); read the one on screen.
  const boxes = [...document.querySelectorAll('[data-testid="delivery-choice"]')];
  const box = boxes.find((b) => (b as HTMLElement).offsetParent !== null) ?? boxes[0] ?? null;
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
  const refOf = (s: string) => (s.split(/[?#]/)[0].match(/(\d{8,14})\/?$/) ?? [])[1];
  const counter = box?.querySelector('[data-testid="quantity-counter"] .quantity-counter__value');
  const inCart = counter ? Number(norm(counter.childNodes[0]?.textContent ?? counter.textContent).replace(/\D/g, '')) || 0 : 0;
  const unit = [...(box?.querySelectorAll('.delivery-choice__price p') ?? [])].map((p) => norm(p.textContent)).find((t) => /€\s*\//.test(t)) ?? '';
  const unavailable = /Indisponible|Rupture|Épuisé/i.test(norm(box?.textContent));
  return {
    ref: refOf(location.pathname) ?? refOf(canonical) ?? '',
    name: norm(document.querySelector('h1')?.textContent),
    price: money(box?.querySelector('[data-testid="product-price__amount--main"]')?.textContent),
    unitPrice: unit,
    inCart,
    addable: !!box && !unavailable && !!box.querySelector('.add-to-cart button'),
  };
}

/**
 * Reads the cart from the side panel the header's cart button opens (same
 * markup as the cart page, so this also works there). `total` is what
 * Carrefour would charge: it includes the returnable-bag deposit.
 */
export function extractCart(): DomCart {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string | null | undefined): number | null => {
    const m = (s ?? '').replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/);
    return m ? Number(m[1].replace(',', '.')) : null;
  };
  const root: ParentNode = document.querySelector('.basket-panel') ?? document;
  const lines = [...root.querySelectorAll('[data-testid="basket-product-item"]')].map((it) => {
    const card = it.querySelector('.product-card-basket');
    const tid = card?.getAttribute('data-testid') ?? '';
    const href = it.querySelector('[data-testid="product-card-title"]')?.getAttribute('href') ?? '';
    const value = it.querySelector('[data-testid="quantity-counter"] .quantity-counter__value');
    const qty = value ? Number(norm(value.childNodes[0]?.textContent ?? value.textContent).replace(/\D/g, '')) || 1 : 1;
    return {
      ref: /^\d{8,14}$/.test(tid) ? tid : ((href.split(/[?#]/)[0].match(/(\d{8,14})$/) ?? [])[1] ?? ''),
      name: norm(it.querySelector('[data-testid="product-card-title"]')?.textContent),
      size: norm(it.querySelector('.c-tag')?.textContent),
      unitPrice: norm(it.querySelector('.product-card-basket__per-unit-label')?.textContent),
      qty,
      lineTotal: money(it.querySelector('[data-testid="product-price__amount--main"]')?.textContent),
      section: '',
    };
  });
  const empty = !!root.querySelector('[data-testid="empty-basket"], [data-testid="empty-basket-title"]');
  const total =
    money(root.querySelector('[data-testid="checkout-cta-priced_amount"]')?.textContent) ??
    money(root.querySelector('.checkout-unified-recap__subtotal .amount-display')?.textContent);
  return { lines: lines.filter((l) => l.ref), total: total ?? (empty ? 0 : null) };
}
