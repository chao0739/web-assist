#!/usr/bin/env node
// MCP server (stdio). Works with Claude Code, Codex, Antigravity, WorkBuddy
// and any other MCP client. One browser stays open for the whole session.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { GroceryService, HARD_RULES } from './service.ts';
import { GuardError } from './guard.ts';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

async function wrap(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    const r = await fn();
    return { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }] };
  } catch (e) {
    const err = e as Error;
    return {
      isError: true,
      content: [{ type: 'text', text: `${err instanceof GuardError ? '[已拦截] ' : '[出错] '}${err.message}` }],
    };
  }
}

export async function runMcpServer(opts: { home?: string; headless?: boolean } = {}): Promise<void> {
  const svc = new GroceryService(opts);
  const server = new McpServer(
    { name: 'web-assist', version: '0.1.0' },
    {
      instructions: [
        '帮用户按偏好选购一周食物和日用品，只加入购物车，绝不结账。',
        '第一次使用：grocery_init 创建偏好文件 → 用户填写 → grocery_check_prefs；没登录时 grocery_login 打开窗口让用户自己登录。',
        '流程：grocery_plan → grocery_status → 列菜单 → 逐类 grocery_search + grocery_add → grocery_cart 核对 → grocery_save_history → 报告。',
        ...HARD_RULES,
      ].join('\n'),
    },
  );

  server.registerTool(
    'grocery_init',
    {
      description: '第一次使用时调用：如果还没有偏好文件，就按模板创建 ~/.web-assist/偏好.md，并返回它的路径。已有文件时不会覆盖。创建后请让用户用自然语言填写，再调用 grocery_check_prefs。',
      inputSchema: {},
    },
    () => wrap(() => svc.init()),
  );

  server.registerTool(
    'grocery_check_prefs',
    { description: '检查用户偏好文件（偏好.md）的「基本」一节能否被程序读懂，返回读到的人数、预算、带饭等，或需要用户修改的行。', inputSchema: {} },
    () => wrap(() => svc.check()),
  );

  server.registerTool(
    'grocery_login',
    {
      description:
        '为用户打开一个可见的 Chrome 窗口（商店网站）。由用户自己在窗口里登录、选门店，然后关掉窗口；你不要也不能代填任何账号密码。调用后立即返回；窗口关掉之前其他浏览器工具会提示「登录窗口还开着」。在 grocery_status 显示未登录或没选门店时使用。',
      inputSchema: {},
    },
    () => wrap(async () => {
      await svc.openLoginWindow();
      return '已打开登录窗口。请告诉用户：在弹出的 Chrome 窗口里自己登录、选好门店/取货方式，然后关掉窗口；之后再调用 grocery_status 确认。';
    }),
  );

  server.registerTool(
    'grocery_plan',
    {
      description: '生成本周采购计划：硬性规则、家庭与预算、各类目标量、该补的日用品、最近历史、用户偏好原文。每次运行先调用它。',
      inputSchema: {},
    },
    () => wrap(async () => (await svc.plan()).markdown),
  );

  server.registerTool(
    'grocery_status',
    {
      description: '打开商店网站，返回是否已登录、门店/取货方式、购物车件数和金额、预算。ready=false 时不要继续加购：把 problem 告诉用户，可以调用 grocery_login 打开窗口让用户自己登录。',
      inputSchema: {},
    },
    () => wrap(() => svc.status()),
  );

  server.registerTool(
    'grocery_search',
    {
      description: '在商店站内搜索商品（用法语关键词效果最好，如 "brocoli"、"filet de poulet"）。返回 ref、名称、规格、价格、单价（€/kg）、促销、是否可加购、购物车已有数量。',
      inputSchema: { query: z.string().min(1), limit: z.number().int().min(1).max(40).optional() },
    },
    ({ query, limit }) => wrap(() => svc.search(query, limit ?? 12)),
  );

  server.registerTool(
    'grocery_add',
    {
      description: '把 search 结果里的商品（ref）加入购物车 qty 件。逐件核对购物车金额，失败自动重试一次；加入后超过预算上限会被拒绝。',
      inputSchema: { ref: z.string().min(1), qty: z.number().int().min(1).max(12).optional() },
    },
    ({ ref, qty }) => wrap(() => svc.add(ref, qty ?? 1)),
  );

  server.registerTool(
    'grocery_cart',
    { description: '读取购物车明细和总价，标出哪些是本次运行加的、是否超预算。', inputSchema: {} },
    () => wrap(() => svc.cart()),
  );

  server.registerTool(
    'grocery_decrease',
    {
      description: '减少购物车里某商品的数量。只能减少本次运行自己加的商品，用户原有的商品会被拒绝。',
      inputSchema: { ref: z.string().min(1), qty: z.number().int().min(1).max(12).optional() },
    },
    ({ ref, qty }) => wrap(() => svc.decrease(ref, qty ?? 1)),
  );

  server.registerTool(
    'grocery_save_history',
    {
      description: '保存本周记录（自动读取购物车明细，并记下本周菜单和备注，如缺货、替换、提醒）。下周的计划会用它判断补货和换菜。',
      inputSchema: { menu: z.string().optional(), notes: z.string().optional() },
    },
    ({ menu, notes }) => wrap(async () => {
      const r = await svc.saveHistory({ menu, notes });
      return { saved: r.md, total: r.record.total };
    }),
  );

  const shutdown = async () => {
    await svc.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('close', shutdown);

  await server.connect(new StdioServerTransport());
}
