// Functions that run INSIDE the auchan.fr page (passed to page.evaluate).
// They must be self-contained: no imports, no references to module scope.
// Selectors were mapped from the live site on 2026-12-02.

export interface DomProduct {
  ref: string;
  name: string;
  size: string;
  price: number | null;
  unitPrice: string;
  promo: string;
  sponsored: boolean;
  available: boolean;
  inCart: number;
}

export interface DomHeader {
  loggedIn: boolean;
  userName: string;
  mode: string;
  store: string;
  cartTotal: number | null;
  cartCount: number | null;
}

export interface DomCartLine {
  ref: string;
  name: string;
  size: string;
  unitPrice: string;
  qty: number;
  lineTotal: number | null;
  section: string;
}

export interface DomCart {
  lines: DomCartLine[];
  total: number | null;
}

export interface DomProductPage {
  ref: string;
  name: string;
  price: number | null;
  unitPrice: string;
  inCart: number;
  addable: boolean;
}

export function extractHeader(): DomHeader {
  const money = (s: string | null | undefined): number | null => {
    const m = (s ?? '').replace(/\s/g, '').match(/\d+(?:[.,]\d{1,2})?/);
    return m ? Number(m[0].replace(',', '.')) : null;
  };
  const txt = (sel: string) => (document.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const acct = document.querySelector('button.a-headerMenuBtn');
  const loggedIn = !!acct && acct.classList.contains('isLogged');
  const count = txt('.header-cart__badge');
  return {
    loggedIn,
    userName: loggedIn ? (acct?.textContent ?? '').replace(/\s+/g, ' ').trim() : '',
    mode: txt('.context-header__pos-type').replace(/:$/, ''),
    store: txt('.context-header__pos'),
    cartTotal: money(txt('.cartAmount')),
    cartCount: count ? Number(count.replace(/\D/g, '')) : document.querySelector('.cartAmount') ? 0 : null,
  };
}

export function extractSearchResults(limit: number): DomProduct[] {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const prices = (s: string) =>
    [...s.replace(/\s/g, '').matchAll(/(\d+(?:[.,]\d{1,2})?)€(?!\/)/g)].map((m) => Number(m[1].replace(',', '.')));
  const cards = [...document.querySelectorAll('article.product-thumbnail, article[itemtype*="Product"]')];
  return cards.slice(0, limit).map((a) => {
    const href = a.querySelector('a[href*="/pr-"]')?.getAttribute('href') ?? '';
    const ref = (href.match(/pr-([A-Z]?\d+)/i) ?? [])[1] ?? '';
    const text = norm((a as HTMLElement).innerText ?? a.textContent);
    const priceEls = [...a.querySelectorAll('.product-price')].map((e) => norm(e.textContent));
    const priceVals = priceEls.flatMap(prices);
    const unit = (text.match(/\d+(?:,\d+)?\s*€\s*\/\s*(?:kg|l|pce|pièce|unité|m)\b/i) ?? [''])[0];
    const promo = [...a.querySelectorAll('.product-discount-label, .product-flap__label, [class*=promo]')]
      .map((e) => norm(e.textContent))
      .filter((t) => /achet|payé|sur le|%|prix choc|promo|-\d/i.test(t))
      .join(' / ');
    const input = a.querySelector('.quantity-selector__input') as HTMLInputElement | null;
    const addBtn = a.querySelector('.quantity-selector__button--add');
    return {
      ref,
      name: norm(a.querySelector('.product-thumbnail__description')?.textContent) || norm(a.querySelector('a[href*="/pr-"]')?.textContent),
      size: [...a.querySelectorAll('.product-attribute')].map((e) => norm(e.textContent)).join(' · '),
      price: priceVals.length ? Math.min(...priceVals) : null,
      unitPrice: norm(unit),
      promo,
      sponsored: /Sponsoris/i.test(text),
      available: !!addBtn && !/Bient[ôo]t dispo|Indisponible|Rupture/i.test(text),
      inCart: input && input.value ? Number(input.value) || 0 : 0,
    };
  });
}

export function extractProductPage(): DomProductPage {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string) => {
    const m = s.replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/);
    return m ? Number(m[1].replace(',', '.')) : null;
  };
  const w = document.querySelector('.offer-selector__add2cart-wrapper') ?? document;
  const big = w.querySelector('.product-price--large') ?? w.querySelector('.product-price');
  const input = w.querySelector('.quantity-selector__input') as HTMLInputElement | null;
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? location.pathname;
  return {
    ref: (canonical.match(/pr-([A-Z]?\d+)/i) ?? location.pathname.match(/pr-([A-Z]?\d+)/i) ?? [])[1] ?? '',
    name: norm(document.querySelector('h1')?.textContent),
    price: money(norm(big?.textContent)),
    unitPrice: norm(w.querySelector('.product-price--smaller')?.textContent),
    inCart: input && input.value ? Number(input.value) || 0 : 0,
    addable: !!w.querySelector('.quantity-selector__button--add'),
  };
}

export function extractCart(): DomCart {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const money = (s: string | null | undefined) => {
    const m = (s ?? '').replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/);
    return m ? Number(m[1].replace(',', '.')) : null;
  };
  const lines = [...document.querySelectorAll('article.cart-item__wrp')].map((it) => {
    const href = it.querySelector('a[href*="/pr-"]')?.getAttribute('href') ?? '';
    const desc = it.querySelector('.cart-item__description');
    let name = norm(it.querySelector('.cart-item__brand')?.textContent);
    if (desc) {
      const clone = desc.cloneNode(true) as Element;
      clone.querySelectorAll('.product-attributes__item, .cart-item__flap, .cart-item__price').forEach((e) => e.remove());
      name = norm(clone.textContent) || name;
    }
    const qtyInput = it.querySelector('.quantity-selector__number, .quantity-selector__input') as HTMLInputElement | null;
    const flaps = [...it.querySelectorAll('.cart-item__flap')].map((e) => norm(e.textContent));
    let section = '';
    let p: Element | null = it;
    while (p && !section) {
      const h = p.querySelector(':scope > h2, :scope > header h2');
      if (h) section = norm(h.textContent);
      const prev = p.previousElementSibling;
      if (!section && prev && prev.tagName === 'H2') section = norm(prev.textContent);
      p = p.parentElement;
      if (p && p.tagName === 'BODY') break;
    }
    return {
      ref: (href.match(/pr-([A-Z]?\d+)/i) ?? [])[1] ?? '',
      name,
      size: [...it.querySelectorAll('.product-attributes__item')].map((e) => norm(e.textContent)).join(' · '),
      // a line can carry several flaps (e.g. "10 % Cagnottés" before the unit price)
      unitPrice: flaps.find((t) => /€\s*\//.test(t)) ?? '',
      qty: qtyInput && qtyInput.value ? Number(qtyInput.value) || 1 : 1,
      lineTotal: money(it.querySelector('.cart-item__price')?.textContent),
      section,
    };
  });
  const totalLine = [...document.querySelectorAll('.sticky-receipt__line')].find((l) => /^\s*Total(?![a-zà-ÿ])/i.test(l.textContent ?? ''));
  return {
    lines: lines.filter((l) => l.ref || l.lineTotal !== null),
    total: money(totalLine?.querySelector('.bolder')?.textContent ?? totalLine?.textContent),
  };
}
