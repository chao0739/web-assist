import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Paths {
  home: string;
  prefs: string;
  history: string;
  profile: string;
  ledger: string;
}

/** Data folder: --home flag > WEB_ASSIST_HOME > ~/.web-assist */
export function resolvePaths(home?: string): Paths {
  const root = resolve(home ?? process.env.WEB_ASSIST_HOME ?? join(homedir(), '.web-assist'));
  return {
    home: root,
    prefs: join(root, '偏好.md'),
    history: join(root, 'history'),
    profile: join(root, 'browser-profile'),
    ledger: join(root, 'session.json'),
  };
}

/** Package root (works from src/ under tsx/node and from dist/ after build). */
export function packageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
}

export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
