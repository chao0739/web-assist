// The committed bundle is what agent plugins run (no npm install there), so it
// must match the sources and must actually serve MCP.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
// @ts-expect-error plain JS build script
import { sourceHash } from '../scripts/bundle.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('committed bundle is built from the current sources', () => {
  const built = readFileSync(join(root, 'bundle', 'source-hash.txt'), 'utf8').trim();
  assert.equal(built, sourceHash(), 'bundle/ is stale — run `npm run bundle` and commit the result');
});

test('vendored playwright-core matches the installed dependency', () => {
  const v = (p: string) => JSON.parse(readFileSync(join(root, p, 'package.json'), 'utf8')).version;
  assert.equal(v('bundle/vendor/playwright-core'), v('node_modules/playwright-core'));
});

test('bundle serves MCP over stdio and stays up', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wa-bundle-'));
  const client = new Client({ name: 'bundle-test', version: '0' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [join(root, 'bundle', 'web-assist.mjs'), 'mcp', '--headless', '--home', home] }),
  );
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 10);
    const r = await client.callTool({ name: 'grocery_check_prefs', arguments: {} });
    const body = JSON.parse((r.content as { text: string }[])[0].text);
    assert.equal(body.ok, false, 'empty home has no preferences file');
  } finally {
    await client.close();
  }
});
