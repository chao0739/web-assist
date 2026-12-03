// First-run setup as a local web page: fill in preferences, then log in.
//
// A small HTTP server on 127.0.0.1 serves one page. The page saves 偏好.md
// through the service, then asks for the login window (a real Chrome window
// the USER types into). When the user closes that window the server checks the
// store status and the page shows the result.
//
// The server only listens on the loopback interface, on a random port, under a
// random path; it rejects other Host headers (DNS rebinding) and non-JSON
// posts. It can do exactly what `init`/`check`/`login`/`status` can do — there
// is nothing here that touches the cart.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StoreStatus } from './adapters/types.ts';
import type { SetupFormState } from './setup-form.ts';
import { SETUP_PAGE } from './setup-page.ts';

/** The part of GroceryService the setup page needs (tests pass a fake). */
export interface SetupBackend {
  setupForm(): Promise<SetupFormState & { file: string }>;
  saveSetup(input: unknown): Promise<{ ok: boolean; file: string; errors: string[] }>;
  /** `supported: false` when the saved store has no adapter: it can be logged in to, not shopped on. */
  check(): Promise<{ ok: boolean; supported?: boolean; errors: string[] }>;
  openLoginWindow(): Promise<{ closed: Promise<void> }>;
  status(): Promise<StoreStatus>;
}

export interface SetupSnapshot {
  /** form: filling in · login: the login window is open · checking: reading the store status · done: see `ready` */
  phase: 'form' | 'login' | 'checking' | 'done';
  /** 偏好.md was written during this setup */
  saved: boolean;
  ready?: boolean;
  /** done, but the store has no adapter yet, so its status cannot be read */
  unsupported?: boolean;
  summary?: string;
  problem?: string;
}

export interface SetupHandle {
  url: string;
  snapshot(): SetupSnapshot;
  /** Settles when the page is finished with, or left idle, or close() is called. */
  done: Promise<SetupSnapshot>;
  close(): Promise<void>;
}

export interface SetupOptions {
  /** Open the page in the user's default browser (default true; WEB_ASSIST_NO_OPEN=1 turns it off). */
  open?: boolean;
  /** Stop after this long without any request from the page, unless the login window is open. */
  idleMs?: number;
}

const MAX_BODY = 200_000;

/** Opens a URL in the user's default browser. Returns false when it could not even try. */
export function openInBrowser(url: string): boolean {
  if (process.env.WEB_ASSIST_NO_OPEN === '1') return false;
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => undefined);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function describe(s: StoreStatus): string {
  const cart = s.cartCount === null ? '' : `，购物车里现有 ${s.cartCount} 件${s.cartTotal === null ? '' : `（${s.cartTotal.toFixed(2)} €）`}`;
  return `已登录${s.userName ? `（${s.userName}）` : ''}：${[s.mode, s.store].filter(Boolean).join(' ') || s.site}${cart}。`;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error('内容太长');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export async function startSetupServer(backend: SetupBackend, opts: SetupOptions = {}): Promise<SetupHandle> {
  const token = randomBytes(16).toString('hex');
  const prefix = `/s/${token}/`;
  const idleMs = opts.idleMs ?? 10 * 60_000;
  const state: SetupSnapshot = { phase: 'form', saved: false };
  let lastSeen = Date.now();
  let closed = false;
  let finish!: (s: SetupSnapshot) => void;
  const done = new Promise<SetupSnapshot>((resolve) => (finish = resolve));

  const busy = () => state.phase === 'login' || state.phase === 'checking';
  const result = (patch: Partial<SetupSnapshot>) => {
    delete state.ready;
    delete state.unsupported;
    delete state.summary;
    delete state.problem;
    Object.assign(state, patch);
  };

  const verify = async (): Promise<void> => {
    result({ phase: 'checking' });
    try {
      const c = await backend.check();
      if (c.supported === false) return result({ phase: 'done', ready: false, unsupported: true, problem: c.errors.join(' ') });
      const s = await backend.status();
      result(s.ready ? { phase: 'done', ready: true, summary: describe(s) } : { phase: 'done', ready: false, problem: s.problem });
    } catch (e) {
      result({ phase: 'done', ready: false, problem: (e as Error).message });
    }
  };

  const login = async (): Promise<void> => {
    try {
      const w = await backend.openLoginWindow();
      result({ phase: 'login' });
      void w.closed.then(() => (closed ? undefined : verify()));
    } catch (e) {
      result({ phase: 'done', ready: false, problem: (e as Error).message });
    }
  };

  const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  const server = createServer((req, res) => {
    void (async () => {
      const port = (server.address() as AddressInfo).port;
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return send(res, 403, { error: 'forbidden' });
      const path = (req.url ?? '').split('?')[0];
      if (!path.startsWith(prefix)) return send(res, 404, { error: 'not found' });
      lastSeen = Date.now();
      const route = `${req.method} ${path.slice(prefix.length)}`;

      if (route === 'GET ') return send(res, 200, SETUP_PAGE, 'text/html; charset=utf-8');
      if (route === 'GET api/state') return send(res, 200, state);
      if (route === 'GET api/form') return send(res, 200, await backend.setupForm());
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'json only' });
      const body = await readJson(req);

      switch (route) {
        case 'POST api/save': {
          if (busy()) return send(res, 409, { ok: false, errors: ['登录窗口还开着，请先在那边完成并关掉窗口。'] });
          const r = await backend.saveSetup(body);
          if (r.ok) state.saved = true;
          return send(res, 200, r);
        }
        case 'POST api/login':
          if (!busy()) await login();
          return send(res, 200, state);
        case 'POST api/check':
          if (!busy()) void verify();
          return send(res, 200, state);
        case 'POST api/edit':
          if (!busy()) result({ phase: 'form' });
          return send(res, 200, state);
        case 'POST api/finish':
          res.once('finish', () => void close());
          return send(res, 200, state);
        default:
          return send(res, 404, { error: 'not found' });
      }
    })().catch((e: Error) => {
      if (!res.headersSent) send(res, 500, { error: e.message });
      else res.end();
    });
  });

  const idle = setInterval(() => {
    if (!busy() && Date.now() - lastSeen > idleMs) void close();
  }, Math.min(30_000, idleMs));
  idle.unref();

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    clearInterval(idle);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    finish({ ...state });
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${prefix}`;
  if (opts.open !== false) openInBrowser(url);
  return { url, snapshot: () => ({ ...state }), done, close };
}
