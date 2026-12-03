#!/usr/bin/env node
// MCP server (stdio). Works with Claude Code, Codex, Antigravity, WorkBuddy
// and any other MCP client. One browser stays open for the whole session.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { GroceryService, HARD_RULES } from './service.ts';
import { GuardError } from './guard.ts';
import { openInBrowser, startSetupServer, type SetupHandle } from './setup-server.ts';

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
        '第一次使用（或用户说「帮我设置」）：调用 grocery_setup，它会在用户的浏览器里打开设置页面，用户在页面里填写偏好，保存后会弹出 Chrome 窗口让用户自己登录；之后用 grocery_status 确认。',
        '用户更想直接改文件时：grocery_init 创建偏好文件 → 用户填写 → grocery_check_prefs；没登录时 grocery_login 打开窗口让用户自己登录。',
        '流程：grocery_plan → grocery_status → 列菜单 → 逐类 grocery_search + grocery_add → grocery_cart 核对 → grocery_save_history → 报告。',
        '商店是 carrefour.fr 时不一样：本软件的窗口里登录不了家乐福，grocery_login / grocery_add / grocery_cart / grocery_decrease 不要用。只用 grocery_plan、grocery_search、grocery_save_history；加购和核对按技能说明（skills/web-assist/SKILL.md）「家乐福」一节，在用户常用的 Chrome 里做（需要能操作用户 Chrome 的工具，用户自己登录），再把读到的购物车明细作为 items / total 传给 grocery_save_history。没有这类工具就如实告诉用户只能搜索比价。下面的规则在那里同样适用，但没有代码把关，要自己遵守。',
        ...HARD_RULES,
      ].join('\n'),
    },
  );

  let setup: SetupHandle | undefined;
  server.registerTool(
    'grocery_setup',
    {
      description:
        '第一次使用、或用户想改偏好/重新登录时调用：在用户的默认浏览器里打开本机的设置页面。用户在页面里填写商店、人数、预算、带饭和饮食偏好（保存为 偏好.md），保存后页面会弹出一个 Chrome 窗口让用户自己登录商店、选门店。调用后立即返回页面地址和当前进度；你不要替用户填写或登录。用户说完成后，调用 grocery_status 确认。',
      inputSchema: {},
    },
    () => wrap(async () => {
      if (setup) openInBrowser(setup.url);
      else {
        const h = await startSetupServer(svc);
        setup = h;
        void h.done.then(() => {
          if (setup === h) setup = undefined;
        });
      }
      return {
        url: setup.url,
        progress: setup.snapshot(),
        next: '请告诉用户：设置页面已在浏览器里打开（没有自动打开就手动打开上面的地址，它只在这台电脑上有效）。在页面里填写偏好并保存，然后在弹出的 Chrome 窗口里自己登录、选好门店、关掉窗口。用户说完成后，调用 grocery_status 确认。',
      };
    }),
  );

  server.registerTool(
    'grocery_init',
    {
      description: '用户想直接编辑文件而不用设置页面时调用：如果还没有偏好文件，就按模板创建 ~/.web-assist/偏好.md，并返回它的路径。已有文件时不会覆盖。创建后请让用户用自然语言填写，再调用 grocery_check_prefs。',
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
      description:
        '保存本周记录（自动读取购物车明细，并记下本周菜单和备注，如缺货、替换、提醒）。下周的计划会用它判断补货和换菜。只有当购物车是你自己在别处读到的（按技能说明在用户常用的浏览器里操作家乐福时），才传 items（每行 name、qty、price=这一行的总价，可选 category、ref、addedByAgent）和 total（网站显示的购物车总价）；这时软件不再自己读购物车。',
      inputSchema: {
        menu: z.string().optional(),
        notes: z.string().optional(),
        items: z.array(z.object({
          name: z.string(),
          qty: z.number(),
          price: z.number(),
          category: z.string().optional(),
          ref: z.string().optional(),
          addedByAgent: z.boolean().optional(),
        })).optional(),
        total: z.number().optional(),
      },
    },
    ({ menu, notes, items, total }) => wrap(async () => {
      const r = await svc.saveHistory({ menu, notes, items, total });
      return { saved: r.md, total: r.record.total };
    }),
  );

  const shutdown = async () => {
    await setup?.close();
    await svc.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('close', shutdown);

  await server.connect(new StdioServerTransport());
}
