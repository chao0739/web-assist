# 在各个 agent 里接入 web-assist

## 三种启动方式（下面每个 agent 的配置里任选一种）

| 方式 | command | args | 说明 |
|---|---|---|---|
| **直接从 GitHub**（推荐，不用 clone） | `npx` | `["-y", "-p", "github:chao0739/web-assist", "web-assist-mcp"]` | 需要电脑上有 git；第一次会下载并编译，几十秒。指定版本：`github:chao0739/web-assist#v0.1.0` |
| 本地源码 | `node` | `["<项目路径>/dist/mcp.js"]` | 先在项目里运行一次 `npm install`（会自动编译） |
| 发布到 npm 之后 | `npx` | `["-y", "-p", "@chao0739/web-assist", "web-assist-mcp"]` | 包名 `@chao0739/web-assist`，命令名仍是 `web-assist` / `web-assist-mcp` |

下面的示例用的是「本地源码」方式，把 `command` 和 `args` 换成上表任意一行即可。
命令行同理：`npx -y -p github:chao0739/web-assist web-assist status`。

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
