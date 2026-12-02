import type { GuardedBrowser } from '../browser.ts';
import { AuchanAdapter } from './auchan.ts';
import type { StoreAdapter } from './types.ts';

interface AdapterEntry {
  hosts: string[];
  create: (b: GuardedBrowser) => StoreAdapter;
}

const REGISTRY: AdapterEntry[] = [{ hosts: ['auchan.fr'], create: (b) => new AuchanAdapter(b) }];

export function supportedSites(): string[] {
  return REGISTRY.flatMap((r) => r.hosts);
}

export function findAdapter(host: string): AdapterEntry | undefined {
  const h = host.toLowerCase();
  return REGISTRY.find((r) => r.hosts.some((x) => h === x || h.endsWith(`.${x}`)));
}
