#!/usr/bin/env node
// Entry point for `web-assist-mcp`: runs the MCP server on stdio.
import { runMcpServer } from './mcp-server.ts';

const argv = process.argv.slice(2);
const home = argv.includes('--home') ? argv[argv.indexOf('--home') + 1] : undefined;
runMcpServer({ home, headless: argv.includes('--headless') ? true : undefined }).catch((e) => {
  console.error(e);
  process.exit(1);
});
