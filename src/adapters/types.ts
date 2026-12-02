// What every store adapter must provide. Add a new supermarket by writing one
// class that implements this interface and registering it in adapters/index.ts.
// There is intentionally no checkout / payment / slot method.

export interface StoreStatus {
  site: string;
  loggedIn: boolean;
  userName: string;
  /** e.g. "Retrait" / "Livraison" */
  mode: string;
  store: string;
  cartTotal: number | null;
  cartCount: number | null;
  ready: boolean;
  problem?: string;
}

export interface Product {
  ref: string;
  name: string;
  size: string;
  price: number | null;
  unitPrice: string;
  promo: string;
  sponsored: boolean;
  available: boolean;
  inCart: number;
  url: string;
}

export interface CartLine {
  ref: string;
  name: string;
  size: string;
  unitPrice: string;
  qty: number;
  lineTotal: number | null;
  section: string;
}

export interface Cart {
  lines: CartLine[];
  total: number | null;
  count: number;
}

export interface AddResult {
  ref: string;
  name: string;
  unitPrice: number | null;
  requested: number;
  added: number;
  qtyInCart: number;
  cartTotalBefore: number | null;
  cartTotalAfter: number | null;
  ok: boolean;
  message: string;
}

export interface DecreaseResult {
  ref: string;
  name: string;
  removed: number;
  cartTotalAfter: number | null;
  ok: boolean;
  message: string;
}

export interface StoreAdapter {
  readonly id: string;
  readonly label: string;
  readonly hosts: string[];
  status(): Promise<StoreStatus>;
  search(query: string, limit: number): Promise<Product[]>;
  /** Adds `qty` units of `ref`, one click at a time, verifying the cart total after each. */
  add(ref: string, qty: number, budgetMax: number): Promise<AddResult>;
  cart(): Promise<Cart>;
  decrease(ref: string, qty: number): Promise<DecreaseResult>;
}
