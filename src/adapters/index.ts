import type { GuardedBrowser } from '../browser.ts';
import { AuchanAdapter } from './auchan.ts';
import { CarrefourAdapter } from './carrefour.ts';
import type { StoreAdapter } from './types.ts';

interface AdapterEntry {
  name: string;
  /** Home page; the setup page offers it as the store URL. */
  url: string;
  hosts: string[];
  /** The site turns headless browsers away: always run this store in a visible window. */
  visibleOnly?: boolean;
  create: (b: GuardedBrowser) => StoreAdapter;
}

const REGISTRY: AdapterEntry[] = [
  { name: 'Auchan', url: 'https://www.auchan.fr', hosts: ['auchan.fr'], create: (b) => new AuchanAdapter(b) },
  { name: 'Carrefour', url: 'https://www.carrefour.fr', hosts: ['carrefour.fr'], visibleOnly: true, create: (b) => new CarrefourAdapter(b) },
];

export function supportedSites(): string[] {
  return REGISTRY.flatMap((r) => r.hosts);
}

export interface StoreInfo {
  name: string;
  url: string;
  host: string;
}

export function supportedStores(): StoreInfo[] {
  return REGISTRY.map((r) => ({ name: r.name, url: r.url, host: r.hosts[0] }));
}

export function findAdapter(host: string): AdapterEntry | undefined {
  const h = host.toLowerCase();
  return REGISTRY.find((r) => r.hosts.some((x) => h === x || h.endsWith(`.${x}`)));
}
