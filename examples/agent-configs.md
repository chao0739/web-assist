# 在各个 agent 里接入 web-assist

运行条件只有两个：**Node.js ≥ 22.18** 和本机的 **Google Chrome**（或 Edge）。
仓库里已经提交了打包好的 `bundle/`（程序本体 + 精简版 playwright-core），所以**不需要 `npm install`**。

数据目录默认是 `~/.web-assist`（偏好文件、历史记录、浏览器登录配置都在这里），不管从哪种方式接入都共用这一份。
想放到别处，就设环境变量 `WEB_ASSIST_HOME`。

---

## 方式一：装成插件（推荐，任何文件夹、任何对话都能用）
这个仓库本身就是一个 **Agent Plugins 1.0** 插件（根目录 `plugin.json` + `mcp.json` + `skills/`），
并带了 Claude、Codex、Antigravity 各自需要的文件。装一次，**Skill（工作流程）和 MCP 工具一起装上**。

| Agent | 安装 | 状态 |
|---|---|---|
| **Claude Code** | 终端：`claude plugin marketplace add chao0739/web-assist`，再 `claude plugin install web-assist@web-assist`。<br>或在会话里：`/plugin install web-assist --marketplace chao0739/web-assist`（Claude Code ≥ 2.1.275） | ✅ 已实测：安装后在别的文件夹里 MCP 服务显示 Connected |
| **Codex** | `codex plugin marketplace add chao0739/web-assist`，然后在 Codex / ChatGPT 桌面版的插件面板里安装 web-assist | 未实测（按官方文档：根目录 `plugin.json` + `.agents/plugins/marketplace.json`） |
| **GitHub Copilot CLI / VS Code** | Copilot CLI 里：`/plugin install chao0739/web-assist` | 未实测（按 Agent Plugins 1.0 文档） |
| **Antigravity** | 先 `git clone https://github.com/chao0739/web-assist`，再 `agy plugin install ./web-assist` | 未实测（按官方文档：根目录 `plugin.json` + `mcp_config.json`） |
| Cursor | 官方插件文档没能核实，先用方式二或方式三 | — |

插件相关文件：
| 文件 | 给谁用 |
|---|---|
| `plugin.json`、`mcp.json`、`skills/web-assist/SKILL.md` | Agent Plugins 1.0 标准（Codex、Copilot/VS Code 等） |
| `mcp_config.json` | Antigravity 插件 |
| `.claude-plugin/plugin.json`、`.claude-plugin/mcp.json`、`.claude-plugin/marketplace.json` | Claude Code 插件和市场 |
| `.agents/plugins/marketplace.json` | Codex 插件市场 |

更新插件：Claude Code 运行 `claude plugin marketplace update web-assist`，再 `claude plugin update web-assist@web-assist`；其他 agent 在插件面板里更新。

---

## 方式二：在本仓库里打开（不安装，只在这个文件夹里生效）
用 agent 打开这个文件夹，它会读仓库里的项目级配置。第一次会请你确认信任文件夹或批准服务。

| Agent | 仓库里的文件 | 第一次打开时 |
|---|---|---|
| Claude Code | `.mcp.json`（规则从 `CLAUDE.md` → `AGENTS.md` 读取） | 批准项目 MCP 服务 |
| WorkBuddy / CodeBuddy | `.mcp.json`（文档写的是项目根目录 `.mcp.json`，未实测） | 批准 |
| Codex | `.codex/config.toml` | 把文件夹设为受信任（trusted），否则 Codex 会忽略项目配置 |
| Antigravity | `.agents/plugins/web-assist/`（工作区插件） | 信任工作区 |
| VS Code（Copilot） | `.vscode/mcp.json` | 点「Start」启动服务 |
| Cursor | `.cursor/mcp.json` | 在 MCP 设置里启用 |
| Gemini CLI | `.gemini/settings.json` | 信任文件夹 |

注意：如果同时装了插件（方式一）又在本仓库里打开，会出现两个同名的 web-assist 服务。它们共用一个浏览器配置，
同一时间只能有一个在用浏览器；用一个就行。

---

## 方式三：手写全局配置
在 agent 的全局 MCP 配置里加一个 stdio 服务，三种启动方式任选：

| 方式 | command | args |
|---|---|---|
| **本地仓库**（推荐，启动最快） | `node` | `["<项目路径>/bundle/web-assist.mjs", "mcp", "--headless"]` |
| 直接从 GitHub | `npx` | `["-y", "-p", "github:chao0739/web-assist", "web-assist-mcp", "--headless"]`（需要 git；第一次几十秒；Windows 上有的 agent 要写成 `cmd /c npx ...`） |
| 发布到 npm 之后 | `npx` | `["-y", "-p", "@chao0739/web-assist", "web-assist-mcp", "--headless"]` |

各 agent 的写法（以「本地仓库」为例）：
- **Claude Code**：`claude mcp add web-assist -- node "<项目路径>/bundle/web-assist.mjs" mcp --headless`
- **Codex**（`~/.codex/config.toml`）：
  ```toml
  [mcp_servers.web-assist]
  command = "node"
  args = ["<项目路径>/bundle/web-assist.mjs", "mcp", "--headless"]
  startup_timeout_sec = 60
  tool_timeout_sec = 180
  ```
- **Antigravity**（`~/.gemini/config/mcp_config.json`）、**WorkBuddy**（`~/.workbuddy/mcp.json`）、Cursor、Cline、Gemini CLI 等：
  ```json
  {
    "mcpServers": {
      "web-assist": { "command": "node", "args": ["<项目路径>/bundle/web-assist.mjs", "mcp", "--headless"] }
    }
  }
  ```
- Skill：把 `skills/web-assist/` 复制到 agent 的 skills 目录（如 `~/.claude/skills/`、`~/.codex/skills/`、`~/.agents/skills/`）。

---

## 只能跑命令行的 agent
让 agent 读 `skills/web-assist/SKILL.md`，用命令行完成同样的流程：
```
node <项目路径>/bundle/web-assist.mjs plan
node <项目路径>/bundle/web-assist.mjs status --json --headless
node <项目路径>/bundle/web-assist.mjs search "filet de poulet" --json --headless
node <项目路径>/bundle/web-assist.mjs add C1351964 --qty 2 --json --headless
node <项目路径>/bundle/web-assist.mjs cart --json --headless
node <项目路径>/bundle/web-assist.mjs save-history --menu-file menu.md --notes "..."
```
注意：有的 agent（如 Codex）会把命令行放进沙箱，不允许访问 `~/.web-assist`、启动 Chrome 和联网，每次都要你批准。用 MCP（方式一或二）可以避开。

## 每周自动运行
用 agent 自带的定时功能（例如 Claude Code 的 scheduled tasks、Codex Automations），提示词写：
「按 web-assist skill 完成本周买菜：选品并加入购物车，不要结账。」
