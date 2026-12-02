# 在各个 agent 里接入 web-assist

下面的 `<项目路径>` 换成本项目所在目录（例如
`C:/Users/you/Documents/web-assist`），先在项目里运行一次 `npm install && npm run build`。
发布到 npm 之后，可以把 `node <项目路径>/dist/mcp.js` 换成 `npx -y -p @chao0739/web-assist web-assist-mcp`（包名 `@chao0739/web-assist`，命令名仍是 `web-assist` / `web-assist-mcp`）。

数据目录默认是 `~/.web-assist`（偏好文件、历史记录、浏览器登录配置都在这里）。
想放到别处，就在下面的配置里加环境变量 `WEB_ASSIST_HOME`。

## Claude Code
项目根目录 `.mcp.json`，或运行 `claude mcp add web-assist -- node <项目路径>/dist/mcp.js`：
```json
{
  "mcpServers": {
    "web-assist": { "command": "node", "args": ["<项目路径>/dist/mcp.js"] }
  }
}
```
Skill：把 `skills/web-assist/` 复制到 `~/.claude/skills/`。

## Codex（CLI / IDE）
`~/.codex/config.toml`：
```toml
[mcp_servers.web-assist]
command = "node"
args = ["<项目路径>/dist/mcp.js"]
startup_timeout_sec = 30
tool_timeout_sec = 180
```
Skill：把 `skills/web-assist/` 复制到 `~/.codex/skills/`。在本仓库里运行时 Codex 会自动读 `AGENTS.md`。

## Google Antigravity
Agent 面板 → `…` → MCP Servers → Manage → View raw config，编辑 `mcp_config.json`：
```json
{
  "mcpServers": {
    "web-assist": { "command": "node", "args": ["<项目路径>/dist/mcp.js"] }
  }
}
```
在本仓库里工作时 Antigravity 会读 `AGENTS.md`；也可以把 `skills/web-assist/SKILL.md` 的内容放进它的 rules / workflows。

## WorkBuddy（以及其他支持 MCP 的 agent：Cursor、Cline、Gemini CLI …）
在它的 MCP 设置里添加一个 stdio 服务，格式和上面相同：
```json
{
  "mcpServers": {
    "web-assist": { "command": "node", "args": ["<项目路径>/dist/mcp.js"] }
  }
}
```

## 不支持 MCP、只能跑命令行的 agent
让 agent 读 `skills/web-assist/SKILL.md`，用命令行完成同样的流程：
```
node <项目路径>/dist/cli.js plan
node <项目路径>/dist/cli.js status --json
node <项目路径>/dist/cli.js search "filet de poulet" --json
node <项目路径>/dist/cli.js add C1351964 --qty 2 --json
node <项目路径>/dist/cli.js cart --json
node <项目路径>/dist/cli.js save-history --menu-file menu.md --notes "..."
```
注意：命令行每条命令都会开关一次浏览器，比 MCP 慢；同一时间只能有一个进程使用浏览器配置。

## 每周自动运行
用 agent 自带的定时功能（例如 Claude Code 的 scheduled tasks、Codex Automations），提示词写：
「按 web-assist skill 完成本周买菜：选品并加入购物车，不要结账。」
