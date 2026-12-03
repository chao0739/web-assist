// Hard safety rules, enforced in code so they hold no matter which agent or
// model drives the tools. There is deliberately no checkout/payment function
// anywhere in this package; these checks stop the browser from getting there
// by accident (or by a prompt-injected page) as well.

export class GuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardError';
  }
}

/** Host equals an allowed host or is a subdomain of it. */
export function isAllowedHost(url: string, allowedHosts: string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return allowedHosts.some((h) => {
    const base = h.toLowerCase().replace(/^www\./, '');
    return host === base || host.endsWith(`.${base}`);
  });
}

/**
 * Pages the browser must never navigate to: every checkout step after the
 * cart page, payment, order confirmation, slot booking, subscriptions.
 */
export function isForbiddenUrl(url: string): boolean {
  let path: string;
  try {
    const u = new URL(url);
    path = decodeURIComponent(u.pathname).toLowerCase();
  } catch {
    return false;
  }
  if (/^\/checkout(\/|$)/.test(path) && !/^\/checkout\/cart\/?$/.test(path)) return true;
  return /(paiement|payment|\/pay\/|\/commande|\/order|creneau|créneau|\/slot|abonnement|subscription|souscri)/.test(path);
}

const FORBIDDEN_CONTROL =
  /(valider|commander|commande|payer|paiement|checkout|cr[ée]neau|confirmer|r[ée]server|souscri|abonne|s'abonner|accepter les (cgv|conditions)|vider mon panier|mettre de c[ôo]t[ée]|donner \d|faire un don|place order|pay now|subscribe)/i;

/** Text or aria-label of a button/link the agent may never press. */
export function isForbiddenControl(label: string): boolean {
  return FORBIDDEN_CONTROL.test(label.replace(/\s+/g, ' '));
}

export function assertNavigable(url: string, allowedHosts: string[]): void {
  if (!isAllowedHost(url, allowedHosts)) {
    throw new GuardError(`拒绝访问 ${url}：只允许访问偏好文件里的商店网址（${allowedHosts.join(', ')}）。`);
  }
  if (isForbiddenUrl(url)) {
    throw new GuardError(`拒绝访问 ${url}：这是结账/支付/预约相关页面，本软件不做结账。`);
  }
}

export function assertClickable(label: string): void {
  if (isForbiddenControl(label)) {
    throw new GuardError(`拒绝点击「${label.trim().slice(0, 80)}」：结账、支付、预约、订阅类按钮一律不点。`);
  }
}

/** Budget check before adding: projected cart total must stay within the hard max. */
export function assertWithinBudget(currentTotal: number, addCost: number, max: number): void {
  const projected = Math.round((currentTotal + addCost) * 100) / 100;
  if (projected > max + 1e-9) {
    throw new GuardError(
      `拒绝加购：加入后购物车约 ${projected.toFixed(2)} €，超过预算上限 ${max.toFixed(2)} €。请换便宜的规格或减少数量。`,
    );
  }
}
