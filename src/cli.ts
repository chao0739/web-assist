#!/usr/bin/env node
// web-assist CLI — usable by any agent that can run shell commands.
// Every command prints JSON with --json, otherwise readable Chinese text.

import { readFile } from 'node:fs/promises';
import { GroceryService } from './service.ts';
import { GuardError } from './guard.ts';

const HELP = `web-assist — 让 agent 帮你选品并加购物车（不结账）

用法：web-assist <命令> [参数] [--home 目录] [--json] [--headless]

  init                    创建数据目录和偏好文件模板（~/.web-assist/偏好.md）
  check                   检查偏好文件「基本」一节能否读懂
  plan                    生成本周采购计划（目标量、预算、日用品、历史、偏好原文）
  login                   打开 Chrome 窗口，你自己登录并选门店，关掉窗口即结束
  status                  查看登录、门店、购物车金额
  search <关键词> [--limit N]   搜索商品，返回 ref、名称、规格、价格、单价
  add <ref> [--qty N]     加购（逐件核对购物车金额，超预算会被拒绝）
  cart                    读取购物车明细和总价
  decrease <ref> [--qty N]  减少本次运行自己加的商品
  save-history [--menu-file 文件] [--notes 文字]  保存本周记录（自动读取购物车）
  mcp                     以 MCP 服务方式运行（stdio）

数据目录：--home > 环境变量 WEB_ASSIST_HOME > ~/.web-assist
本软件没有结账功能。检查购物车、选取货时间、付款请你自己在网站上完成。`;

function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (['json', 'headless', 'help'].includes(key) || next === undefined || next.startsWith('--')) flags[key] = true;
      else {
        flags[key] = next;
        i++;
      }
    } else pos.push(a);
  }
  return { pos, flags };
}

function money(n: number | null | undefined): string {
  return n === null || n === undefined ? '?' : `${n.toFixed(2)} €`;
}

async function main(): Promise<number> {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const cmd = pos[0];
  if (!cmd || flags.help || cmd === 'help') {
    console.log(HELP);
    return 0;
  }
  if (cmd === 'mcp') {
    const { runMcpServer } = await import('./mcp-server.ts');
    await runMcpServer({ home: flags.home as string | undefined, headless: flags.headless === true ? true : undefined });
    // runMcpServer returns once connected; keep serving until the client
    // disconnects (its own shutdown handler exits the process).
    await new Promise<never>(() => {});
  }
  const json = flags.json === true;
  const svc = new GroceryService({ home: flags.home as string | undefined, headless: flags.headless === true ? true : undefined });
  const out = (data: unknown, text: string) => console.log(json ? JSON.stringify(data, null, 2) : text);
  const num = (v: unknown, d: number) => (v === undefined || v === true ? d : Number(v));

  try {
    switch (cmd) {
      case 'init': {
        const r = await svc.init();
        out(r, `${r.created ? '已创建' : '已存在'}偏好文件：${r.prefs}\n请按模板用自然语言填写，然后运行 web-assist check。`);
        return 0;
      }
      case 'check': {
        const r = await svc.check();
        if (json) out(r, '');
        else if (r.ok && r.prefs) {
          const b = r.prefs.basic;
          console.log(
            [
              `偏好文件可以读懂：${r.file}`,
              `- 商店：${b.storeHost}`,
              `- 人数：${b.adults} 个成年人${b.children ? ` + ${b.children} 个孩子` : ''}`,
              `- 预算：${b.budget.min ?? '-'} 到 ${b.budget.max} €，目标 ${b.budget.target} €`,
              `- 带饭：${b.lunchboxes.days} 天 × ${b.lunchboxes.people} 人 = ${b.lunchboxes.total} 份`,
              `- 在家正餐：每周 ${b.homeMeals} 顿`,
              ...r.warnings.map((w) => `注意：${w}`),
            ].join('\n'),
          );
        } else console.log(`偏好文件需要修改（${r.file}）：\n- ${r.errors.join('\n- ')}`);
        return r.ok ? 0 : 2;
      }
      case 'plan': {
        const r = await svc.plan();
        out(r.data, r.markdown);
        return 0;
      }
      case 'login': {
        console.log('正在打开 Chrome 窗口。请在窗口里登录、选好门店/取货方式，完成后关掉窗口。');
        await svc.login();
        console.log('窗口已关闭，登录状态已保存。可以运行 web-assist status 确认。');
        return 0;
      }
      case 'status': {
        const s = await svc.status();
        out(
          s,
          s.ready
            ? `已登录（${s.userName}），${s.mode} ${s.store}，购物车 ${s.cartCount ?? '?'} 件 ${money(s.cartTotal)}，预算上限 ${s.budget.max} €`
            : `还不能操作：${s.problem}`,
        );
        return s.ready ? 0 : 3;
      }
      case 'search': {
        const q = pos.slice(1).join(' ');
        const items = await svc.search(q, num(flags.limit, 12));
        out(
          items,
          items.length
            ? items
                .map((p) => `${p.ref}  ${p.name} ${p.size} | ${money(p.price)} | ${p.unitPrice}${p.promo ? ` | ${p.promo}` : ''}${p.sponsored ? ' | 广告' : ''}${p.available ? '' : ' | 不可加购'}${p.inCart ? ` | 购物车已有 ${p.inCart}` : ''}`)
                .join('\n')
            : `没有找到「${q}」`,
        );
        return 0;
      }
      case 'add': {
        const r = await svc.add(String(pos[1] ?? ''), num(flags.qty, 1));
        out(r, `${r.ok ? '✓' : '✗'} ${r.name}：${r.message}；购物车 ${money(r.cartTotalBefore)} → ${money(r.cartTotalAfter)}`);
        return r.ok ? 0 : 4;
      }
      case 'cart': {
        const c = await svc.cart();
        out(
          c,
          [
            ...c.lines.map((l) => `${l.ref}  ${l.name} ${l.size} ×${l.qty}  ${money(l.lineTotal)}${l.ref in c.addedThisRun ? '  (本次加)' : ''}`),
            `合计 ${c.count} 件，总价 ${money(c.total)}（上限 ${c.budget.max} €${c.overBudget ? '，已超出！' : ''}）`,
          ].join('\n'),
        );
        return 0;
      }
      case 'decrease': {
        const r = await svc.decrease(String(pos[1] ?? ''), num(flags.qty, 1));
        out(r, `${r.ok ? '✓' : '✗'} ${r.name}：${r.message}；购物车现在 ${money(r.cartTotalAfter)}`);
        return r.ok ? 0 : 4;
      }
      case 'save-history': {
        const menu = typeof flags['menu-file'] === 'string' ? await readFile(flags['menu-file'], 'utf8') : (flags.menu as string | undefined);
        const r = await svc.saveHistory({ menu, notes: flags.notes as string | undefined });
        out({ json: r.json, md: r.md, total: r.record.total }, `已保存：${r.md}（总价 ${money(r.record.total)}）`);
        return 0;
      }
      default:
        console.error(`未知命令：${cmd}\n\n${HELP}`);
        return 1;
    }
  } catch (e) {
    const err = e as Error;
    if (json) console.log(JSON.stringify({ error: err.message, guard: err instanceof GuardError }));
    else console.error(`${err instanceof GuardError ? '已拦截' : '出错'}：${err.message}`);
    return err instanceof GuardError ? 5 : 1;
  } finally {
    const v = svc.violations();
    if (v.length && !json) console.error(`安全拦截记录：\n- ${v.join('\n- ')}`);
    await svc.close();
  }
}

main().then((code) => process.exit(code));
