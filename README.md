# Web Assist：让任意 AI agent 帮你买菜（只加购物车，不结账）

你用自然语言写偏好，agent 按营养和预算定一周菜单、在超市网站上比价选品、加进购物车，并核对总价、记录历史。
**结账由你自己完成**，软件里根本没有结账功能。

目前支持：**Auchan（auchan.fr）**，全程由本软件完成；**Carrefour（carrefour.fr）**只有搜索比价由本软件完成，加购和核对要靠能操作你常用 Chrome 的 agent（见「家乐福怎么用」）。其他超市可以按同样的接口加适配器。

## 最快的开始方式：把这个仓库的链接发给 agent
把 `https://github.com/chao0739/web-assist` 发给你的 agent（Claude Code、Codex、Gemini CLI……），说「帮我设置」。
agent 会运行一条命令，然后你的浏览器里会弹出一个**设置页面**：
1. 在页面里选商店（也可以选「其他网站」手动填网址，见下面的说明），填人数、预算、带饭，用自然语言写饮食和选品偏好，点保存；
2. 页面随即弹出一个 Chrome 窗口，**你自己**在里面登录商店、选好门店，然后关掉窗口；
3. 页面显示「设置完成」。回到 agent 说「帮我完成本周买菜」。

> **给 agent 的说明**：用户把这个链接发给你、或让你设置 web-assist 时，运行
> `npx -y -p github:chao0739/web-assist web-assist setup --json`
> （已经克隆了仓库就用 `node bundle/web-assist.mjs setup --json`；接了 MCP 就调用 `grocery_setup`）。
> 命令会立即返回设置页面的地址，页面由后台进程提供，并已在用户的浏览器里打开。把地址告诉用户，
> 等用户说完成后用 `status` 确认。不要替用户填写表单或登录；完整规则见 [AGENTS.md](AGENTS.md)。

## 分工
| 谁 | 负责 |
|---|---|
| 你 | 在偏好文件里写商店网址和偏好；在软件打开的 Chrome 窗口里自己登录、选门店；最后检查购物车、选取货时间、付款 |
| agent + 本软件 | 读偏好和历史，算本周目标量；定菜单（含带饭）；搜索比价选品；逐件加购并核对；控制预算；保存记录；写报告 |

## 安装
只需要 **Node.js ≥ 22.18** 和本机的 **Google Chrome**（或 Edge，设 `WEB_ASSIST_BROWSER_CHANNEL=msedge`）。
仓库里提交了打包好的 `bundle/`，不用 `npm install`。

**推荐：装成 agent 插件**，装一次，任何文件夹、任何对话都能用，Skill 和 MCP 工具一起装上。比如 Claude Code：
```
claude plugin marketplace add chao0739/web-assist
claude plugin install web-assist@web-assist
```
或在 Claude Code 会话里：`/plugin install web-assist --marketplace chao0739/web-assist`。
Codex、Copilot/VS Code、Antigravity 的装法和其他接入方式见 [examples/agent-configs.md](examples/agent-configs.md)。

也可以不安装：用 agent 直接打开本仓库文件夹，仓库里的项目级配置会让它找到 `web-assist` 服务（只在这个文件夹里有效）。

## 第一次使用
在 agent 里说「帮我设置 web-assist」，agent 会调用 `grocery_setup`（`web-assist setup`）打开上面说的设置页面，填表、登录都在那里完成。
设置页面只在你这台电脑上（`127.0.0.1`，随机端口和随机地址），十分钟没人用会自己关掉；想改偏好或重新登录，再运行一次就行。

手动填写的网站：可以保存偏好，也可以在弹出的窗口里登录，但 agent 还不能在上面搜索和加购，要等这家超市有了适配器才行。网址只保留 https 的网站首页。

不想用页面、想直接改文件的话，按下面做（命令行写法在括号里，`web-assist` 即 `node bundle/web-assist.mjs`）：
1. 创建偏好文件：agent 调用 `grocery_init`（`web-assist init`），生成 `~/.web-assist/偏好.md`。
2. 打开 `偏好.md`，按模板用自然语言填写（说明见下）。
3. 检查：`grocery_check_prefs`（`web-assist check`），确认程序读懂了人数、预算、带饭这些数字。
4. 登录：`grocery_login`（`web-assist login`）会打开一个 Chrome 窗口。**你自己**在里面登录 auchan.fr、选好 Drive / 自提 / 配送门店，然后关掉窗口。登录状态保存在 `~/.web-assist/browser-profile`，agent 和软件都看不到你的密码。
5. 确认：`grocery_status`（`web-assist status`）应显示已登录、门店和购物车金额。

之后说「按 web-assist skill 完成本周买菜」即可。

## 偏好文件怎么写
标题固定，内容用自然语言写。只有「基本」一节要「- 名称：内容」一行一项，程序只从这一节读数字：

| 行 | 例子 | 程序读出 |
|---|---|---|
| 商店网址 | `https://www.auchan.fr` | 只允许访问这个网站 |
| 人数 | `2 个成年人`、`两个大人一个孩子` | 按人头算目标量（孩子按 0.6） |
| 每周预算 | `80 到 120 欧，最好 105 左右`、`最多 120 欧` | 上限（硬限制）、下限、目标 |
| 带饭 | `每周 3 天，两个人都带`、`不带` | 便当份数 |
| 在家正餐 | `每周 11 顿（7 晚餐 + 4 午餐）` | 在家做的正餐顿数 |

读不懂时程序会停下，告诉你改哪一行，不会猜。
「饮食」「选品」「日用品」「本周特别说明」这几节随便写，agent 会原文阅读并遵守（忌口、喜欢吃什么、请客、家里还剩什么……）。

## 命令
| 命令 | 作用 |
|---|---|
| `web-assist plan` | 本周计划：规则、预算、各类目标量、该补的日用品、历史、偏好原文 |
| `web-assist status` | 登录、门店、购物车金额 |
| `web-assist search <关键词>` | 搜商品，返回 ref、规格、价格、€/kg、促销 |
| `web-assist add <ref> --qty N` | 加购，逐件核对，超预算拒绝 |
| `web-assist cart` | 购物车明细和总价 |
| `web-assist decrease <ref> --qty N` | 减少本次加的商品 |
| `web-assist save-history --menu-file f --notes t` | 保存本周记录（购物车由软件读取；加 `--items-file 明细.json` 则改用 agent 自己读到的明细，见「家乐福怎么用」） |
| `web-assist setup` | 打开设置页面：填写偏好，保存后弹出登录窗口（后台运行，命令立即返回；`--foreground` 等到结束，`--no-open` 不自动开浏览器） |
| `web-assist init` / `check` / `login` | 创建偏好文件 / 检查偏好 / 打开登录窗口 |
| `web-assist mcp` | 作为 MCP 服务运行（MCP 工具名 `grocery_*`，共 11 个） |

所有命令都支持 `--json` 和 `--home <数据目录>`。

## 写在代码里的安全规则
- 没有结账、支付、预约时间段的功能；浏览器访问 `/checkout/` 下除购物车外的任何页面、支付、订阅页面都会被拦截。
- 含「Valider / Commander / Payer / Créneau / S'abonner / Vider mon panier」等字样的按钮一律拒绝点击。
- 只能访问偏好里的商店网址；页面跳到别的网站会被退回。
- 加购前检查：加入后总价不能超过预算上限。
- 只能减少本次（当天）自己加的商品，用户原有的商品不动。
- Cookie 弹窗选「Continuer sans accepter / Tout refuser」；网页弹出的确认框一律取消。
- 不碰密码：登录由你在窗口里手动完成；没登录或没选门店时，所有购物车操作都会停止。

## 家乐福怎么用
家乐福的登录页有人机验证，在本软件自己打开的 Chrome 窗口里登录不了，所以分成两半：
- **本软件**：计划（`plan`）、搜索比价（`search`）、保存记录（`save-history`）。
- **agent 在你常用的 Chrome 里**：检查登录和门店、加购、核对购物车。这需要 agent 有能操作你自己 Chrome 的工具（目前写进技能说明的是 Claude in Chrome 扩展）；你先在自己的 Chrome 里登录 carrefour.fr、选好门店，并允许 agent 操作这个网站。

具体步骤写在 [skills/web-assist/SKILL.md](skills/web-assist/SKILL.md) 的「家乐福」一节。要知道的三点：
- **这一半没有代码把关**。上一节的规则（拦截结账页面和按钮、预算检查、只减自己加的）只在本软件的浏览器窗口里生效；在你的 Chrome 里，这些规则写在技能说明里，由 agent 自己遵守。做完后请照常自己检查购物车。
- agent 把在购物车面板里读到的明细交给 `save-history`（`items` / `total`，或 `--items-file`），历史记录和下周的补货判断照常工作。
- 没有这类工具的 agent 只能帮你搜索比价、列清单，加购要你自己来。

## 数据放在哪里
`~/.web-assist/`（可用 `WEB_ASSIST_HOME` 改）：
- `偏好.md`：你的偏好
- `history/YYYY-MM-DD.json` 和 `.md`：每周记录，用于判断日用品补货、让菜单有变化
- `browser-profile/`：Chrome 登录配置（只在本机）
- `session.json`：当天本次运行加了哪些商品

## 开发
```
npm install       # 装依赖并编译 dist/（npm 包用）
npm run bundle    # 重新生成 bundle/（插件用，改了 src/ 后必须运行并提交）
npm test          # 单元测试、页面解析测试、bundle 是否过期、bundle 能否提供 MCP
node src/cli.ts plan --home ./tmp-home   # 不编译直接跑源码
```
新增超市：实现 `src/adapters/types.ts` 里的 `StoreAdapter`，在 `src/adapters/index.ts` 注册，再加上页面解析测试。

## 已知限制
- Auchan 改版后选择器可能失效，到时需要更新 `src/adapters/auchan-dom.ts`，测试会帮你发现。
- **Carrefour**：
  - carrefour.fr 会对无界面浏览器弹出人机验证，所以这个适配器只在可见的 Chrome 窗口里运行（即使配置里写了 `--headless`）。遇到验证时所有工具都会停下，由你自己在窗口里完成；本软件不会、也不应该去绕过它。
  - 2026-12-03 实测：在本软件打开的登录窗口里**登录不了**家乐福（登录页有 Cloudflare 验证）。没登录时只能搜索，`add`、`cart`、`decrease` 都会被拦下，所以加购改在你常用的 Chrome 里做（见「家乐福怎么用」）。适配器里这三项是按登录后的真实页面结构写的，有页面快照测试，但**没有在真实网站上通过本软件跑过**。
  - 设置页面里选家乐福时，保存后弹出的登录窗口同样登录不了，页面会显示「还没登录」：这是预期的，直接关掉窗口即可。
  - 「家乐福怎么用」里的整套流程（agent 在你的 Chrome 里加购）只手动走通过单件商品的加、减和读购物车，还没有完整跑过一周的采购。
  - 购物车总价含「可退还购物袋押金」（按件计），加购前算不出来：每加一件都会重新核对总价，超过预算上限就把这一件撤回。
- 网站可能偶尔要求重新登录，这时运行 `web-assist login` 即可。
- 同一时间只能有一个进程使用浏览器配置：MCP 服务开着时，不要再用命令行操作浏览器。
