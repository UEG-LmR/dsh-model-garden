# 模型花园 · Model Garden

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)
[![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.3%2B-176b4d)](https://github.com)
![AI Generated](https://img.shields.io/badge/AI%20Generated-DeepSeek%20Harness-6b4eff)

**简体中文** · [English](README.en.md)

> 🤖 **AI 生成声明（AI-Generated Notice）**
>
> 本模块（包括宿主入口、浏览器客户端、样式、文案、测试、构建脚本、图标以及本 README 文档）由 **AI（DeepSeek Harness 智能体）生成**，并经人工在真实 DeepSeek Harness 桌面 / Web 环境中安装、运行与交互验证。源码、测试与提交历史中保留有 AI 辅助开发痕迹；使用、二次修改或再分发时请知悉这一来源。

`dsh-model-garden`（模型花园）是面向 **DeepSeek Harness（DSH）Web / 桌面端** 的输入框模型选择插件。它用一块信息密度更高的「多供应商模型面板」替换输入框右下角的默认模型按钮：所有已配置的供应商并排成卡片纵向排列，支持即时搜索、收藏夹、思考强度滑杆与多智能体协作（Agent Teams）开关。

本插件 **复用宿主内置的模型目录（`ctx.modelDirectories`）和会话选择状态**，不额外请求任何模型接口、不建立独立的模型配置，也不修改任何供应商密钥。

![模型花园面板实际运行截图](docs/preview.png)

> 上图为插件在真实 DeepSeek Harness 桌面端中打开时的面板截图（展示了标题栏统计、范围页签、搜索框、「思考强度」滑杆、「多智能体协作」开关与供应商卡片列表）。

---

## 目录

- [核心特性](#核心特性)
- [运行环境与依赖](#运行环境与依赖)
- [安装方式](#安装方式)
  - [方式一：通过插件管理器（GUI 或 plugin_manager）](#方式一通过插件管理器gui-或-plugin_manager)
  - [方式二：手动链接到本地 profile](#方式二手动链接到本地-profile)
  - [关闭与卸载](#关闭与卸载)
- [使用说明与界面详解](#使用说明与界面详解)
  - [触发按钮](#触发按钮)
  - [面板顶栏：标题、统计、页签与刷新](#面板顶栏标题统计页签与刷新)
  - [搜索框](#搜索框)
  - [思考强度卡片](#思考强度卡片)
  - [多智能体协作卡片](#多智能体协作卡片)
  - [供应商卡片与模型行](#供应商卡片与模型行)
  - [底部状态栏与轻提示（Toast）](#底部状态栏与轻提示toast)
- [键盘快捷键与无障碍](#键盘快捷键与无障碍)
- [排序、搜索与显示规则](#排序搜索与显示规则)
- [工作原理与架构](#工作原理与架构)
  - [目录结构](#目录结构)
  - [客户端加载与 Slot 挂载](#客户端加载与-slot-挂载)
  - [与宿主的数据流](#与宿主的数据流)
  - [乐观更新与并发保护](#乐观更新与并发保护)
  - [性能细节](#性能细节)
- [数据、隐私与权限](#数据隐私与权限)
- [已知限制与注意事项](#已知限制与注意事项)
- [开发与构建](#开发与构建)
- [许可证：MITNC-1.1](#许可证mitnc-11)

---

## 核心特性

1. **多供应商卡片并排总览**：不再逐层进入下拉子菜单。每家供应商一张卡片，一眼看清当前选中模型、各模型默认思考强度、模型描述与标签。
2. **DeepSeek 优先排序与本地化**：`deepseek-account` 固定排第一（名称按当前语言显示为「DeepSeek 账号 / DeepSeek Account」），`deepseek-official` 排第二，其余供应商保持宿主目录返回的原有顺序。
3. **即时加权搜索 + 模糊子序列匹配**：
   - 支持按模型名称、模型 ID、供应商名称或模型描述搜索；
   - 多关键词以空格分隔，按 **AND（同时满足）** 规则过滤；
   - 除前缀/子串匹配外，还支持 **子序列模糊匹配**（例如输入 `c4s` 可以命中 `claude-4-sonnet`）。
4. **收藏供应商（星标）**：点击卡片右上角星标即可收藏/取消收藏，配合「收藏」页签快速收敛到常用供应商。
5. **ChatGPT 风格思考强度滑杆 + 刻度快捷键**：
   - 拖动时滑块与预览文案连续跟随指针，**松手才吸附到最近档位并提交**，避免拖动途中反复触发模型请求；
   - 下方刻度按钮可直接点选；默认档位旁带 `★` 标记；
   - 支持乐观更新，点下立即生效于界面，失败自动回滚。
6. **多智能体协作（Agent Teams）一键开关**：
   - 与原生 Agent Teams 状态实时同步；
   - 防止误关：如果当前会话已经使用过模型（`modelSelection.lastUsed` 非空），关闭时会弹出内联确认框，说明「对话中途关闭会影响缓存复用并停止共享任务工具」。
7. **完整的键盘操作与无障碍语义**：`↑` / `↓` 跨供应商卡片移动高亮、`Enter` 选中、`Esc` 关闭并归还焦点；滑杆支持方向键、`PageUp`/`PageDown`、`Home`/`End`；按钮带 `aria-label`、`aria-expanded`、`role="switch"`、`role="slider"` 等语义属性。
8. **细粒度故障与状态反馈**：
   - 部分供应商加载失败时顶部黄色警告横幅列出前 2 个失败来源及「另有 N 个供应商加载失败」；
   - 会话被另一个 DSH 实例占用（错误码 `session/writer-held`）时，给出明确中文/英文指引提示关闭另一个实例，而不是只丢一个晦涩错误码；
   - 无结果、无收藏、无当前供应商、目录加载中均有对应空态文案与一键重置按钮。
9. **模型徽章（Badge）**：若模型元数据带有 `badge`（例如「新」「限免」等标签），会在触发按钮或模型名称旁显示彩色标签（颜色色调自动归一化到宿主支持的色系）。
10. **中英文双语 & 自适应布局**：跟随 DSH 界面语言自动切换中/英文；浮层水平居中于触发按钮并自动判断向上/向下弹出；视口 `≤ 600px` 时顶部两张功能卡切换为上下单列，移动端（宿主 `useMobile()` 为真）自动隐藏底部快捷键提示且不自动聚焦搜索框（避免弹出软键盘遮挡面板）。

---

## 运行环境与依赖

| 项目 | 要求 |
| --- | --- |
| DeepSeek Harness 版本 | `^0.3.0-rc.3`（`package.json` 中 `engines.dsh` 声明；已在 `0.3.0-rc.3` 实测通过） |
| 运行平台 | DSH Web 界面与 DSH 桌面客户端（`dsh.client.platform = "web"`，`immediately: true`） |
| Node.js（仅开发/构建/测试时需要） | 支持原生 `node:test` 的现代 Node（开发使用 Node `v24.22.3`）；**安装和运行本插件不需要用户安装 Node 或执行构建脚本** |
| 外部运行时依赖 | 无（`client.js` 已预构建并提交到仓库，仅外部引用宿主提供的 `'react'`） |

本插件声明的客户端依赖（`dsh.client.inject`）：

- `@deepseek-ai/dsh-client-locale`（多语言文案）
- `@deepseek-ai/dsh-client-ui-conversation`（输入框 `conversation.input.model` 插槽）
- `@deepseek-ai/dsh-client-ui-model-selection`（`modelDirectories` 模型目录与选择服务）
- `@deepseek-ai/dsh-client-ui-agent-team`（`remote.agentTeams` 多智能体协作远程接口）

> 以上均为 DSH 官方默认自带的内置模块。如果某个 profile 精简掉了 Agent Teams 或模型目录服务，本插件对应功能会不可用（「多智能体协作」卡片在对应投影 `agentTeam` 不存在时自动隐藏）。

---

## 安装方式

> 本插件会把仓库根目录的 `cordis.patch.yml` 作为 bundle patch 挂载（`id: model-garden`），并通过 `priority: -10` 抢占输入框的 `conversation.input.model` 插槽（原生模型选择器优先级为 `0`），因此**无需手动修改 profile 的 `cordis.patch.yml` 插件列表**，只需把包加入 profile 的依赖与 `dsh.profile.bundles` 即可。

### 方式一：通过插件管理器（GUI 或 plugin_manager）

1. 打开 DSH 的 **设置 → 插件**（Plugins），进入「添加插件 / 从 GitHub 或本地安装」入口（或在支持的环境中调用 `plugin_manager` 的 `install_bundle`）。
2. 填入以下任意一种安装源：
   - **GitHub 公开仓库**（仓库地址：[UEG-LmR/dsh-model-garden](https://github.com/UEG-LmR/dsh-model-garden)，可填 `github:UEG-LmR/dsh-model-garden`、`https://github.com/UEG-LmR/dsh-model-garden` 或 `https://github.com/UEG-LmR/dsh-model-garden.git`）：
     - 仓库内已提交构建好的 `client.js`，从 Git 安装时 **不需要** 执行构建脚本，也不会触发 pnpm 的 `allowBuilds` 构建确认弹窗。
     - 需要锁定分支或提交时可在末尾加 `#分支名` 或 `#<40 位 commit SHA>`。
   - **本地目录绝对路径**：填写你克隆或解压后的本仓库绝对路径（例如 `F:/path/to/dsh-model-garden`，也可带 `file:` 或 `link:` 前缀；本地路径不接受相对路径）。
   - **打包好的 `.tgz` tarball 路径或 HTTP(S) tarball URL**（如果你自行执行了 `npm pack` / `pnpm pack`）。
3. 安装完成后，确认它出现在已安装 bundle 列表中并处于启用状态。
4. 回到会话输入框，点击右下角的模型按钮即可看到「模型花园」。若界面仍显示旧选择器，刷新一次 Web 页面（或重启桌面客户端窗口）即可。

### 方式二：手动链接到本地 profile

如果你习惯直接管理 `~/.dsh/profiles/<profile>`（桌面版默认 profile 目录是 `~/.dsh/profiles/desktop`）：

1. 将本仓库放到本地固定位置（注意不要放进会被清理的临时目录），例如 `F:/AI Did/things/dsh-model-garden`。
2. 编辑 profile 目录下的 `package.json`：
   - 在 `dependencies` 中加入（Windows 路径建议写正斜杠 `/`）：
     ```json
     "dsh-model-garden": "link:F:/AI Did/things/dsh-model-garden"
     ```
   - 在 `dsh.profile.bundles` 数组末尾加入：
     ```json
     "dsh-model-garden"
     ```
3. 在 profile 目录执行 `pnpm install`（或重启 DSH，让宿主按 profile 依赖解析）。
4. 确认 profile 的 `node_modules/dsh-model-garden` 指向本仓库目录。刷新页面后即可使用。

> **为什么仓库里直接带了 `client.js`？**
> `link:` 本地链接和从 Git 安装时，pnpm/DSH 不会自动替你跑 `npm run build`。本仓库把 `build-client.mjs` 的产物 `client.js` 一并纳入版本控制，开箱即用。修改 `src/` 后请运行 `npm run build` 重新生成并一起提交。

### 关闭与卸载

- 在「设置 → 插件」中停用或移除 `dsh-model-garden` 即可（手动安装的用户把 profile `package.json` 中 `dependencies` 与 `dsh.profile.bundles` 里的 `dsh-model-garden` 删除并重新 `pnpm install`）。
- **停用后的变化**：
  - 输入框立即/刷新后恢复为宿主原生的模型选择器；
  - 你当前已经选好的模型和思考强度**不会被重置**；
  - 本机浏览器 `localStorage` 中收藏的供应商列表不会被主动删除，只是不再显示（重新安装后会恢复显示）；
  - 本插件自身不注册任何后台定时任务、网络代理或全局快捷键，停用无残留后台行为。

---

## 使用说明与界面详解

### 触发按钮

位于输入框右侧原本模型按钮的位置（容器类名 `.dmg-trigger`，带 `data-dsh-model-garden-trigger="true"`）。从左到右依次是：

- 三层圆柱层叠图标（`.dmg-triggerIcon`，其显隐由宿主 CSS 变量 `--dsh-composer-model-icon-display` 控制）；
- 当前模型的徽章（仅当当前模型在目录中、定义了 `badge` 且 `resolveText(badge.text)` 非空时显示，类名 `dmg-tag dmg-badgeTrigger`）；
- 当前模型名称（尚未加载完成时显示「加载模型… / Loading models…」，找不到名称时显示「选择模型 / Select model」）；
- 思考强度段（如 `· High`；**仅在 `effortLabel` 存在时渲染**，没有思考强度标签时整段连同分隔符一起省略）；
- 下拉箭头（面板打开时旋转）。

鼠标悬停或屏幕阅读器朗读的 `aria-label` 为：

- 有思考强度时：`选择模型，当前 {model}，思考强度 {effort}`（英文 `Select model, current {model}, reasoning {effort}`）
- 无思考强度时：`选择模型，当前 {model}`（英文 `Select model, current {model}`）

点击按钮切换面板开/关；未打开时按 `ArrowDown` 或 `Enter` 打开（面板已打开时这两个键在触发按钮上不重复触发）。面板打开期间按钮的 `aria-expanded="true"`、`aria-haspopup="dialog"`、`aria-controls` 指向面板 DOM id；宿主提交选择期间 `aria-busy="true"`。

- 原生 `title` 与 `aria-label` 同为上面的 `triggerAria`。
- 当会话被移除、非实时（`!live`）或处于 `inert` 状态时，宿主传入的 `locked` 为 `true`，触发按钮变为原生 `disabled`。注意：宿主特意让「缺少凭证/模型不可用」等业务阻断保持模型按钮可点，因此这类情况下你依然可以打开面板切换模型。
- 一次性（不可续聊）子代理会话中 `available` 为 `false`，组件直接不渲染任何 DOM（触发按钮也不显示），与宿主原生选择器规则一致。

### 面板顶栏：标题、统计、页签与刷新

面板（`role="dialog"`，`aria-modal="false"`，即非模态对话框，不遮挡输入框其余区域）第一行包含：

- **标题与统计**：
  - 标题：`模型花园`（英文界面为 `Model Garden`）；
  - 未筛选时显示 `{providers} 个供应商 · {models} 个模型`；
  - 搜索中或处于非「全部」页签时显示 `匹配 {matched}/{total} 个模型 · {visible} 个供应商`，一眼看出过滤掉了多少内容。
- **三个范围页签**（`role="tablist"`）：
  - `全部`（All）：显示所有已加载的供应商卡片。
  - `当前供应商`（Current）：只显示当前会话所选模型所属的供应商卡片。如果该供应商不在已加载目录里，显示空态提示「未找到当前模型所属的供应商」。
  - `收藏`（Favorites）：只显示你打过星标的供应商卡片。若还没收藏过任何供应商（且已加载出供应商组），会提示「还没有收藏供应商，点击卡片右上角的星标即可收藏」。注意：**收藏的单位是供应商（卡片），不是单个模型**。
  - 页签使用 roving tabindex（当前选中的页签 `tabIndex=0`，其余 `-1`），`aria-controls` 指向下方 `role="tabpanel"` 的列表容器。
- **刷新按钮**：图标按钮（悬停提示「刷新模型列表 / Reload model catalog」），点击重新调用宿主模型目录的 `load()`，用于刚在设置里新增/修改了自定义供应商模型后手动刷新。加载中图标旋转并暂时禁用点击。

**列表空态与重置筛选**（`emptyStateKey` 优先级）：

1. 首次加载中且尚未有任何供应商组（`status === 'loading' && groups.length === 0`）→ 显示「正在加载模型目录…」。
2. 只要搜索词非空（`query.trim()` 非空，无论当前在哪个页签）→ 「没有找到匹配的模型」。
3. 否则若处于「收藏」页签且已有供应商组 → 「还没有收藏供应商，点击卡片右上角的星标即可收藏」。
4. 否则若处于「当前供应商」页签 → 「未找到当前模型所属的供应商」。
5. 其余情况（例如尚未配置任何供应商）→ 「暂无可用模型，请先在设置中配置供应商」。

处于空态且 `scope !== 'all'` 或搜索词非空时，下方会显示「重置筛选 / Reset filters」按钮：点击后切回「全部」页签、清空搜索词并把焦点放回搜索框。

### 搜索框

- 占位文案：`搜索模型名称、供应商或描述…`（英文 `Search models, providers or descriptions…`）。
- 非移动端（`useMobile()` 为假，无该 hook 时回退判断 `window.innerWidth >= 760`）下，打开面板约 20ms 后自动聚焦搜索框，直接打字即可过滤，无需先点鼠标；移动端不自动聚焦以免唤起软键盘。
- 输入非空时右侧出现 `×` 清空按钮（「清空搜索」），点击清空并保持焦点在输入框。
- 搜索与当前范围页签叠加生效。例如在「收藏」页签下搜索 `flash`，只会在收藏的供应商中查找名称/ID/描述含 `flash` 的模型。
- 输入框是原生 `<input type="search">`（`aria-label` 为「搜索模型 / Search models」，`aria-controls` 指向模型列表容器）。中文输入法（IME）组词期间的方向键、`Enter`、`Esc`（`event.isComposing` 或 `keyCode === 229`）会被原样放行给输入法，不会触发选模型或关面板；每次修改搜索词或点击页签都会清空键盘高亮，避免残留指向不可见行的高亮。

### 思考强度卡片

位于面板中上部左侧（英文界面标题 `Reasoning effort`，宽屏占约 1.35 份宽度）：

- 右上角 `.dmg-effortNow` 实时显示当前生效的思考强度名称（例如 `High`、`Medium`、`默认`）。
- **滑杆（`role="slider"`）**：
  - 按当前模型 `reasoning.efforts` 列表顺序排列档位；
  - 拖动时（仅响应鼠标左键或单指触摸，`pointerdown` 后锁定指针捕获）滑块与填充进度按指针位置平滑移动（轨道左右各留 8px 内缩），右上角文案、刻度按钮高亮与 `aria-valuetext` **实时预览**，但不发起选择请求；
  - 松开鼠标/手指（`pointerup`）后，滑块**停留在松手的位置**（不会弹回刻度点），同时选择结果按 `Math.round(frac × (档位数 - 1))` 吸附到最近的档位；如果吸附结果与已提交档位相同，则**不发请求**（no-op 跳过）；
  - 点击轨道任意位置本质是一次「按下 + 松开」，因此同样只在松手时提交一次对应档位（滑块视觉停在点击处）；系统手势取消（`pointercancel`）则不提交并回弹到当前生效档位；
  - 键盘方向键、`PageUp`/`PageDown`、`Home`/`End` 调整时清除松手停留位置，滑块回到标准离散档位刻度；档位在首/尾夹紧不回绕，目标档位与已提交档位相同时不重复发请求。
- **刻度按钮（`.dmg-tick`）**：滑杆下方一排小字按钮，点击直接切到对应档位（再次点击当前档位也会因 no-op 判断跳过），带 `★` 后缀的是该模型的默认思考强度；当前激活档位带 `aria-pressed="true"` 与高亮样式。
- **特殊规则**：
  - 对 DeepSeek 官方两条线路（`deepseek-account`、`deepseek-official`）会隐藏 `off`（关闭思考）档位——除非该模型本身默认就是 `off`（此时保留，避免界面无对应项）；
  - 任何供应商只要模型声明了 `reasoning.efforts` 但未声明 `defaultEffort`（默认思考强度），都会在最左侧额外提供一档「默认 / Default」（`key = provider-default`），选中它表示让供应商/宿主自行决定（提交时不携带 `reasoningEffort`）；
  - 如果模型未提供任何思考强度档位，卡片显示提示「当前模型未提供可切换的思考强度档位」；尚未选择模型时显示「选择一个模型后可调整思考强度」。

### 多智能体协作卡片

位于思考强度卡片右侧（宽屏约占 1 份网格宽度，思考强度卡占 1.35 份），**仅在非子代理会话且宿主提供 `agentTeam` 投影时显示**。子代理身份由宿主 `useSession(s => s?.subagent != null)` 与 `useSessions(s => s?.byId?.[sessionId]?.origin === 'subagent')` 双重判断（可续聊子代理会话同样不显示这张卡片）。

- 标题：`多智能体协作`（英文 `Agent teamwork`）。标题右侧依次是：
  - 状态小标签：中文显示 **「开」/「关」**、英文显示 **`On` / `Off`**（`.dmg-teamOnLabel`，`data-on` 为 `true` 时显示品牌蓝，否则显示灰色）；
  - 开关（`role="switch"`、`aria-checked`）。
- 下方说明文案：
  - 开启时：「已开启：共享任务板，支持多智能体分工协作」
  - 关闭时：「已关闭：单智能体直接执行，响应开销更低」
- **防误关确认**：向关闭方向切换时，若 `modelSelection` 投影已存在且 `modelSelection.lastUsed` 非 `null`/`undefined`（`shouldConfirmTeamDisable`），不会立即关闭，而是弹出 `role="alertdialog"` 内联确认框（`aria-label` 为「确认关闭协作？」/ `Disable teamwork?`）：
  - 正文：「对话中途关闭会影响缓存复用并停止共享任务工具。」
  - 按钮（靠右排列）：左边是普通样式的 `取消` / `Cancel`，右边是红底危险样式的 `确认关闭` / `Disable`（`.dmg-btnDanger`）。
  - 确认框出现后焦点自动移到「取消」按钮；按 `Esc` **只关闭确认框**（不关整个模型面板）并把焦点还给开关；`Tab` / `Shift+Tab` 在两个按钮之间循环；点击「取消」或点击面板外部也会取消确认框并把焦点还给开关。全新空白会话（`lastUsed` 为空）关闭协作不会弹确认框，直接执行。
- 切换期间开关禁用（`teamPending`），`modelSelection` 投影尚未就绪或会话 `locked` 时开关也禁用。若宿主 `remote.agentTeams.setEnabled` 返回失败或抛异常，卡片下方的说明文案会替换为红字 `协作设置保存失败：{message}`（`role="alert"`，英文 `Could not save teamwork setting: {message}`）；开关本身始终读取宿主 `agentTeam` 投影的真实状态，不使用本地假开关状态。

### 供应商卡片与模型行

每张供应商卡片（`.dmg-card`）包含：

- **卡片头**：
  - 状态圆点（当前供应商为品牌蓝、其他为灰色）+ 供应商显示名（`deepseek-account` 本地化为「DeepSeek 账号 / DeepSeek Account」，其他为 `group.name || group.id`）；卡片头吸顶（`position: sticky; top: 0`），当前供应商卡片外框也带品牌色高亮（`data-current="true"`）；
  - 模型计数：未过滤时显示模型总数（如 `23`）；过滤时显示 `命中数/总数`（如 `2/23`）；
  - 当 `state.current.provider === group.id`（当前选中模型属于该供应商）时，显示 info 色调标签 `当前`（Current）；
  - 右侧星标按钮：空心星表示未收藏，实心星（暖黄色 `--dsw-alias-state-warn-primary`）表示已收藏，带 `aria-pressed` 与本地化 `aria-label`/`title`（「收藏 xxx」/「取消收藏 xxx」）。
- **模型行（`.dmg-modelRow`，整行可点）**：
  - 左侧：模型显示名（若有模型徽章则紧跟徽章）+ 灰色小字模型描述（鼠标悬停可看完整 `title`）；
  - 右侧：该模型的**默认思考强度标签**（有 `reasoning.efforts` 且非空时：有 `defaultEffort` 显示对应名称（找不到则原样显示 id），没有 `defaultEffort` 显示本地化「默认 / Default」；无思考强度信息则不显示该标签），以及选中时的品牌蓝对勾 `✓`；
  - 当前选中的那一行带 `data-selected="true"`、`aria-pressed="true"` 和品牌色描边背景；键盘/悬停高亮写入 `data-highlighted="true"`（非选中行叠加 hover 背景，`:focus` 行另带内描边）。
  - 模型行采用 roving tabindex：整列模型只有一行 `tabIndex="0"`（优先级：当前键盘高亮行 → 当前选中模型行 → 第一行），其余为 `-1`，因此按 `Tab` 不会在几十个模型行之间逐个跳转。
  - 注意：点击模型行切换模型时，会采用该模型声明的 `defaultEffort` 作为思考强度（如果模型声明了的话）。如果想改用其他档位，选中后再用上方滑杆调整即可。

点击任意模型行：

1. 如果点的正是当前已选中的模型（`provider` 与 `model` 都相同）→ 直接关闭面板并在下一帧把焦点还给触发按钮，不发请求；
2. 否则提交切换 → 成功后自动关闭面板并聚焦回触发按钮；失败则保持面板打开（若你中途按 `Esc` 手动关了面板，迟到的失败也会通过底部居中 Toast 告诉你），原因同时显示在面板顶部红色横幅与底部 Toast 中。

提交切换期间模型行不会变灰或禁用（只有触发按钮的 `aria-busy="true"`），你可以立刻改点另一行；宿主 `ModelDirectory` 内部的 `generation` 计数器保证只有最后一次选择生效，过期返回不会覆盖新选择。

### 底部状态栏与轻提示（Toast）

- **底部状态栏**：
  - 左侧：仅当 `state.current` 非空时显示，模板为 `footer.selected`（中/英文分别为 `当前：{model}` / `Current: {model}`），其中 `{model}` 的拼接规则是：能匹配到所属供应商则先写 `${group.displayName} / `，再写 `${currentModel?.name || state.current.model}`，若 `effortLabel` 非空再追加 ` · ${effortLabel}`（例如 `当前：DeepSeek 账号 / DeepSeek-V4.1-Flash · High`；`state.current` 为 `null` 时左侧为空）；
  - 右侧：非移动端显示 `滚轮滚动列表 · ↑↓ 切换模型 · Enter 选择 · Esc 关闭`（英文 `Wheel scroll · ↑↓ switch · Enter select · Esc close`）；移动端（`useMobile()` 为真）渲染为空字符串自动隐藏。
- **Toast 轻提示**：
  - 视觉形态：在 `position: fixed; bottom: 28px` 处**相对整个浏览器视口**底部居中弹出圆角提示条（文案模板 `操作失败：{message}` / `Action failed: {message}`），渲染在 `.dmg-panel` 之外，因此即使面板随后关闭它依然可见，**3.2 秒**后自动消失；`pointer-events: none` 不遮挡鼠标点击。
  - 读屏播报去重：面板打开时出现的失败 Toast 默认不带 `role="status"`/`aria-live`（避免与面板内已经在播报的 `role="alert"` 红色错误横幅重复朗读）；如果 Toast 在 3.2 秒存活期内面板被关闭（`open` 变为 `false`，或失败发生时面板已经关闭），它会自动升级为 `role="status" aria-live="polite"` 并重新挂载，确保关闭面板后读屏器依然能播报错误原因。
- **错误与警告横幅**：
  - 红色横幅（`role="alert"`）：当 `lastAction === 'load'` 且目录报错时显示目录加载失败并附「重试 / Retry」按钮（点击重新 `load()`）；当 `lastAction === 'select'` 且最近一次模型/思考强度切换失败时显示 `操作失败：{message}`。若错误码为 `session/writer-held`，文案替换为本地化指引「当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。」。点击刷新按钮会清除旧的 `selectError` 并把 `lastAction` 复位为 `'load'`。
  - 黄色横幅（`role="status"`）：只要有供应商加载失败条目 `state.failures` 非空就显示（不受 `lastAction` 影响），最多展开前 2 条 `{name} 加载失败：{message}`（其中 `deepseek-account` 的 `{name}` 也用本地化名称），超出 2 条时追加 ` · 另有 {failures.length - 2} 个供应商加载失败`。

---

## 键盘快捷键与无障碍

| 焦点位置 | 按键 | 行为 |
| --- | --- | --- |
| 触发按钮 | `Enter` / `ArrowDown` | 打开面板 |
| 触发按钮 | `Escape`（面板打开时） | 关闭面板，焦点留在触发按钮上（不额外移动焦点） |
| 面板内（非确认框状态） | `Escape` | 关闭面板、清理未确认状态，并在下一帧（rAF）将焦点还给触发按钮 |
| 协作关闭确认框内 | `Escape` | **只取消确认框**（保持协作开启），不关闭整个面板，并把焦点还给协作开关 |
| 协作关闭确认框内 | `Tab` / `Shift+Tab` | 在「取消」与「确认关闭」两个按钮之间正/反向循环，焦点不会跑出确认框 |
| 搜索框 / 模型行 | `ArrowDown` / `ArrowUp` | 在所有**当前可见、过滤后**的模型行列表中向下/向上循环移动高亮（跨供应商卡片连续编号，首尾回绕），并自动滚动到可见区域。在模型行上按方向键会把键盘焦点一并移到目标行；在搜索框上按方向键焦点留在输入框（可继续打字过滤） |
| 搜索框 | `Enter` | 选择当前键盘高亮行；若尚未按过方向键（无高亮行），默认选可见结果的第 1 行；无搜索结果时不动作 |
| 模型行按钮 | `Enter` | 激活**焦点所在的这一行本身**（即使鼠标刚悬停在其他行也不会误选邻行） |
| 范围页签（`role="tab"`） | `ArrowRight` / `ArrowLeft` | 在「全部 / 当前供应商 / 收藏」三个页签间向后/向前循环切换、清空高亮并聚焦新选中的页签 |
| 滑杆、开关、星标、刷新等其他控件 | `ArrowUp` / `ArrowDown` / `Enter` | **面板不拦截**，保留控件原生行为（滑杆方向键见下 3 行） |
| 思考强度滑杆（获得焦点时） | `ArrowLeft` / `ArrowDown` / `PageDown` | 切到上一档思考强度 |
| 思考强度滑杆（获得焦点时） | `ArrowRight` / `ArrowUp` / `PageUp` | 切到下一档思考强度 |
| 思考强度滑杆（获得焦点时） | `Home` / `End` | 切到最低档 / 最高档 |
| 中文输入法组词期间 | `Esc` / `Enter` / 方向键 | 一律放行给输入法候选框（`isComposing` / `keyCode === 229` 检查），面板完全不处理 |
| 面板外部（聊天输入框等） | 任意按键 | 面板绝不拦截（`keydown` 捕获处理首先检查事件目标必须在面板 DOM 内） |

无障碍细节：

- 面板使用 `role="dialog"` + `aria-labelledby` 指向标题，`aria-modal="false"`（不锁死屏幕其余区域，点击外部即关闭）。
- 浮层优先通过宿主提供的 `useDocumentPortal()` Portal 渲染（避免被外层 `overflow` 裁剪；测试/非标准环境下退化为普通内联 `<div>`），`keydown` 捕获统一挂在 Portal 容器上（宿主 Portal 负责把捕获事件桥接回来）。
- 页签使用 `role="tab"`、`aria-selected` 与 `aria-controls`；列表外层容器 `role="tabpanel"` 且 `aria-labelledby` 指向当前选中页签；模型行使用 `aria-pressed` 表示是否当前选中；星标按钮、清空按钮、开关与刷新按钮均有中文/英文 `aria-label`。
- 思考强度滑杆实现 `role="slider"`、`aria-orientation="horizontal"`、`aria-valuemin="0"`、`aria-valuemax`、`aria-valuenow`（0 起始索引）、`aria-valuetext`（朗读当前档位名称而非纯数字）。
- 触发按钮仅在 `:focus-visible`（键盘聚焦）时显示外发光圈，鼠标点击不出现突兀边框。

---

## 排序、搜索与显示规则

### 1. 供应商顺序

`orderGroups()`（`src/logic.mjs`）按以下规则排序：

1. `deepseek-account`（`displayName` 本地化为「DeepSeek 账号 / DeepSeek Account」）永远第一；
2. `deepseek-official` 第二（`displayName` 保留 `group.name || group.id`，不强行改名）；
3. 其他所有供应商 `displayName` 取 `group.name || group.id`，并保持宿主 `groups` 数组原顺序（`providerRank` 打分 0/1/2 后做稳定排序）。
4. 非法条目（非对象、无字符串 `id`、无 `models` 数组）会被自动过滤忽略，不会导致面板崩溃。

### 2. 模型搜索打分规则

`scoreModel()` 将查询词去首尾空白、转小写并按空白拆成多个 term（空查询直接得 `0` 分，视为全部命中且保持原顺序）。**每一个 term 都必须在以下至少一个字段中命中**，否则该模型直接淘汰（AND 逻辑）：

| 字段 | 权重 |
| --- | --- |
| 模型名称 `model.name` | `3` |
| 模型 ID `model.id` | `2.5` |
| 供应商名称（`displayName + name`） | `1.8` |
| 模型描述 `model.description` | `1` |

每个 term 在单个字段上的命中分数（取所有字段中的最高分）：

- **前缀匹配**（字段开头就是这个词，`indexOf(term) === 0`）：`12 × 权重`（例如名称权重下 `3 × 12 = 36` 分）
- **子串匹配**（包含该词但不在开头，`indexOf(term) > 0`）：`6 × 权重`（例如名称权重下 `3 × 6 = 18` 分）
- **子序列匹配**（仅当该字段不含连续子串时才尝试；字符按顺序出现但中间可有其他字符，如 `c4s` → `claude-4-sonnet`）：`2 × 权重`

单个 term 在所有字段中取最高分，多个 term 的分数相加为该模型总分。同一供应商卡片内，命中的模型按总分从高到低排列；同分保持宿主返回的原始顺序。**过滤后没有任何模型命中的供应商卡片会整张隐藏**（所以搜索某个模型时，不会看到一堆空卡片）。顶部统计的 `{total}` 与 `{matched}` 分别对应当前 scope 页签范围内过滤前的模型总数和命中后的模型总数。

### 3. 徽章颜色色调（Badge tone）归一化

`normalizeBadgeTone()` 将模型 `badge.tone` 映射到安全值（`data-tone` 属性驱动 CSS 配色）：

- 直接支持：`neutral`、`outline`、`solid`、`quiet`、`success`、`info`、`warning`、`danger`（不区分大小写）；
- 别名映射：`brand` / `primary` / `accent` → `info`；
- 其他未知值 → `neutral`。

### 4. 浮层定位与尺寸

- 尺寸上限：CSS 宽度为 `min(840px, calc(100vw - 24px))`；JS 定位时上限宽度取 `min(840, window.innerWidth - 20)`、上限高度取 `min(650, window.innerHeight - 24)`（未超出上限时以内容实际高度为准，并在算好坐标前保持 `visibility: hidden` 防止闪烁）。面板为纵向 flex 布局，头部/搜索框/功能卡固定，只有 `.dmg-rail` 列表区弹性滚动。
- 水平方向：以触发按钮中心居中（`left = rect.left + rect.width/2 - width/2`），并夹紧在距视口左右边缘 `10px` 以内。
- 垂直方向：面板与触发按钮间距 `8px`，距视口上下边缘至少 `10px`。计算触发按钮上方空间 `spaceAbove`（`rect.top - 18`）和下方空间 `spaceBelow`（`innerHeight - rect.bottom - 18`）：上方空间 ≥ `min(320px, 面板高度)` 或上方空间 ≥ 下方空间时**向上弹出**（适合输入框在屏幕底部的常见场景），否则向下弹出；若向上弹出但上方空间不足以放下完整面板且 ≥ 220px，则将面板内联 `max-height` 压缩到上方可用高度。
- 重定位时机：窗口 `resize`、捕获阶段 `scroll`（页面/容器滚动都能跟上）、`ResizeObserver` 观测面板尺寸变化（通过 `requestAnimationFrame` 合并），以及搜索词、页签、收藏数量、移动状态、确认框开关、供应商组数变化时自动重新计算。面板 `z-index: 1100`、`contain: layout style`。

### 5. 滚轮行为

为了让鼠标悬停在面板控件上时也能顺畅滚动模型列表（而不是误滚背后的聊天窗口），插件在打开面板期间在 `document` 上以非 passive + capture 方式监听 `wheel`，仅在**确实需要接管**时调用 `preventDefault()` + `stopPropagation()`：

- 鼠标在面板内（`.dmg-panel` 内，含 `.dmg-rail` 列表本身、顶栏或思考强度卡片等区域）、`.dmg-rail` 存在纵向溢出（`scrollHeight > clientHeight`），且沿滚动方向尚未到边界时 → 直接修改 `.dmg-rail` 的 `scrollTop`（外层 `.dmg-railWrap` 是 `overflow: hidden` 的定界容器，真正滚动的是内层 `.dmg-rail`），并阻止事件传给背后的聊天窗口；
- **按住 `Ctrl` + 滚轮（触控板双指捏合缩放）会放行**，不拦截浏览器的缩放操作；
- `deltaY === 0`（例如纯横向触控板滑动）会放行；
- **滚到顶部继续向上滚、滚到底部继续向下滚会放行**（判断条件：向上 `rail.scrollTop <= 0`，向下 `rail.scrollTop >= maxTop - 0.5`，其中 `maxTop = scrollHeight - clientHeight`；带橡皮筋/边界滚动习惯的系统可正常反馈，也不会卡住外层页面）；鼠标在面板外部也会放行；
- 行模式滚轮（`deltaMode === 1`，如部分鼠标/浏览器）按 `deltaY × 18` 换算为像素；关闭面板后监听器自动移除。

---

## 工作原理与架构

### 目录结构

```text
dsh-model-garden/
├── package.json          # 包清单：DSH bundle/client 声明、engines.dsh、MITNC license 字段、files
├── cordis.patch.yml      # Bundle patch：insert id=model-garden, name=dsh-model-garden
├── host.js               # Host 端入口：导出 name='model-garden' 与空 apply(ctx)（纯客户端插件）
├── client.js             # 预构建的浏览器产物（window.__ModuleLoader__.load(...) 格式）
├── build-client.mjs      # 零依赖构建脚本：把 src/{logic,locales,view}.mjs + client.css 拼成 client.js
├── check.mjs             # 静态自检脚本：检查打包文件存在、语法、require 白名单、样式与 slot 优先级
├── icon.svg              # 插件图标（36×36 绿色三瓣花 SVG，约 470B）
├── LICENSE               # MITNC-1.1 完整许可证原文
├── .gitattributes        # 统一文本 LF 换行、PNG 按二进制处理
├── .gitignore            # 忽略 node_modules/、*.tgz、*.log、.DS_Store、Thumbs.db
├── README.md             # 本文档（简体中文）
├── README.en.md          # 英文文档
├── locale/
│   ├── zh.json           # 插件详情页中文元数据（meta.title / meta.description）
│   └── en.json           # 插件详情页英文元数据
├── docs/
│   └── preview.png       # 真实运行面板预览截图（供 README / GitHub 展示）
├── src/
│   ├── logic.mjs         # 纯函数逻辑（排序、搜索打分、过滤、思考强度选项、收藏/确认判断），无 DOM/React 依赖
│   ├── locales.mjs       # 界面文案字典：导出 NS='model-garden' 与 zh / en（各 48 个键，测试保证一一对应）
│   ├── view.mjs          # React 视图（不使用 JSX，直接 createElement，避免引入外部构建工具）
│   └── client.css        # 面板全部样式（前缀统一 .dmg-，颜色使用宿主 --dsw-* 设计变量以适配深浅主题）
└── tests/
    ├── logic.test.mjs    # 纯函数逻辑与文案键一致性测试（基于 node:test + node:assert/strict）
    └── view.test.mjs     # 针对预构建产物 client.js 的无依赖视图测试（自带迷你 React hooks / DOM 运行时）
```

仓库中可执行的源码、构建/自检脚本与测试文件顶部均带有 MITNC-1.1 要求的两行权利管理标识注释。

### 客户端加载与 Slot 挂载

DSH 的 Web 客户端通过 `window.__ModuleLoader__.load({ id, factory, meta })` 加载第三方插件的浏览器 bundle。`build-client.mjs` 完成以下工作：

1. 读取 `src/logic.mjs`、`src/locales.mjs`、`src/view.mjs`，用正则去掉 `import` 行并把行首 `export const` / `export function` 转成局部声明（`build-client.mjs` 本身不打包任何第三方模块）；
2. 把三者按顺序拼进一个闭包工厂函数，外部依赖仅 `require('react')`（解构出 `createElement`（别名 `h`）、`useState`、`useEffect`、`useLayoutEffect`、`useMemo`、`useRef`、`useId`、`useCallback`、`useSyncExternalStore`）；`client.js` 使用官方 `window.__ModuleLoader__.load({ id, factory, meta })` 包装，因此纯函数测试直接对 `src/logic.mjs` 做 Node ESM 导入，视图测试（`tests/view.test.mjs`）则通过 `vm` 沙箱模拟 `window.__ModuleLoader__.load` 执行预构建的 `client.js`；
3. 将 `src/client.css` 原样编码为字符串放进 `meta().stylesheets['src/client/model-garden.css'].text()`，交给宿主样式注入器管理（无需额外 `<link>` 网络请求）；
4. 模块导出 `{ name: 'model-garden', inject: ['locale', 'slots', 'modelDirectories', 'sessions', 'remote', 'remote.models'], apply }`。

`apply(ctx)` 做两件事：

1. `ctx.locale.register('model-garden', { zh, en })` 注册中/英文案字典（随插件卸载自动清理）；
2. 注入 `[slots, modelDirectories, sessions, remote, remote.agentTeams]`，向插槽 `'conversation.input.model'` 注册 `ModelGarden` 组件：
   - `priority: -10`（优先于原生选择器的 `0`，从而替换输入框默认模型按钮）；
   - `locale: 'model-garden'`，`module: 'dsh-model-garden'`；
   - `inject: sessionId => ...` 为每个会话实例提供 props：
     - `directory` / `load` / `select` / `resolveText`：`directory` 为 `directoryFor(sessionId).store`；`load` 内部调用 `directory.load().catch(() => {})`（仅在 `available` 时执行，拒绝异常吞掉、由 store 的 `status`/`error` 呈现）；`select` 调用 `directory.select(selection)` 原样透传宿主结果；`resolveText` 包装 `ctx.locale.resolveText`；
     - `available`：通过 `sessions.subagentAddress(sessionId)` 判断——非子代理或 `mode === 'continuable'` 的可续聊子代理为 `true`；一次性（不可续聊）子代理返回 `available: false`。组件在 `!available` 时直接 `return null` 不渲染任何 DOM；即便绕过 UI 调用 `select`，也会被 `inject` 层拦截并返回 `{ ok: false, error: { code: 'unavailable', message: 'Model selection unavailable' } }`；
     - `selectTeamMode(sid, enabled)`：调用 `ctx.remote.agentTeams.setEnabled(sid, enabled)`，`response.ok` 为真返回 `null`，业务失败返回 `response.error?.message || 'unknown'`，抛异常时捕获并返回错误消息字符串。

其余 props 由宿主插槽运行时注入：`locked` 与 `sessionId` 来自宿主输入框渲染 `conversation.input.model` 时传入，`t` 来自注册的 `locale: 'model-garden'` 命名空间，`useSession`、`useSessions`、`useProjection`、`useMobile`、`useDocumentPortal` 由宿主 slots 运行时标准提供。

`host.js` 极简：只导出 `export const name = 'model-garden'` 与空的 `export function apply(ctx) {}`。模型目录、鉴权、会话持久化全部交给宿主已有的后端能力，本插件**不新增任何 Host HTTP/RPC 路由**，也不读取配置文件。

### 与宿主的数据流

- **模型目录快照**：`useSyncExternalStore(cb => directory.subscribe(cb), () => directory.getSnapshot())` 订阅宿主模型目录 store。快照字段包括：
  - `groups`：按供应商分组的模型列表（每个模型含 `id`、`name`、`description`、`badge`、`reasoning: { efforts: [{id, name}], defaultEffort }`）；
  - `current`：当前会话选中的 `{ provider, model, reasoningEffort }`（未选择时可为 `null`）；
  - `status`：`'idle' | 'loading' | 'ready' | 'selecting' | 'error'`；
  - `pending`：当前正在提交的选择（非 `null` 表示忙碌，映射到触发按钮的 `aria-busy`；模型行不随 `pending` 禁用）；
  - `error`：目录加载或最近一次选择的错误字符串（宿主 store 写的是 `${code}: ${message}`；插件展示切换失败时优先使用 `select` 返回 Promise 里的 `result.error.message` 与 `result.error.code`，因此能精确识别 `result.error.code === 'session/writer-held'` 映射为本地化友好文案，而不会被字符串前缀干扰）；
  - `failures`：部分供应商加载失败数组（元素含 `id`、`name`、`message`）；
  - `retainedEffort`：当模型元数据中没有 `reasoning` 对象（`reasoning === undefined`）时保留展示的思考强度文本。
- **思考强度当前值推导**：
  - 有效档位 `effectiveEffort = shownCurrent?.reasoningEffort ?? reasoning?.defaultEffort`（`shownCurrent` 在乐观更新期间用乐观值覆盖，否则用宿主 `state.current`）；
  - `effortLabel`（触发按钮与底栏显示）：找不到当前模型（`currentModel` 为空）→ `undefined`（触发按钮不渲染强度段）；模型无 `reasoning` 字段 → `state.retainedEffort`；`effectiveEffort` 为 `undefined` → 本地化「默认 / Default」；否则在 `reasoning.efforts` 中查 `id === effectiveEffort` 的 `name`，找不到则原样显示 `effectiveEffort`；
  - `activeEffort`（滑杆与刻度高亮）由 `activeEffortKey()` 决定：先匹配 `currentEffort ?? defaultEffort`，匹配不到再回退到标记 `isDefault` 的选项或 `provider-default` / 首项；右上角 `.dmg-effortNow` 与刻度按钮高亮显示 `activeEffort` 对应选项的 `label`（回退为 `effortLabel`）。
- **自动加载时机**：组件挂载且 `available` 为真时自动调用一次 `load()`；之后每次 `open` 变为 `true` 也会调用一次 `load()` 并清空行高亮。点击顶栏刷新按钮会调用 `reload()`：把 `lastAction` 设为 `'load'`、清空 `selectError` 后重新执行 `load()`。
- **多智能体协作状态**：读取 `useProjection('agentTeam')` 的 `enabled` 字段；「已使用过模型」判断读取 `useProjection('modelSelection')` 的 `lastUsed` 字段；是否为子代理由 `useSession(s => s?.subagent != null)` 与 `useSessions(...)` 的 `origin === 'subagent'` 双重判断。

### 乐观更新与并发保护

思考强度调整（`applyEffortChoice`）针对「连续拖动滑杆可能快速切换多档」的场景专门做了并发处理：

1. 提交时立即写入 `optimisticSelection`（`{ seq, modelKey, selection, matches }`），让滑杆和标签立刻显示目标档位，**不等待网络往返**，也**不设置阻塞式 `busy` 锁**让用户无法连续微调；
2. 用自增序号 `seq`（`effortSeqRef`）标记每次请求。乐观态只对同一 `modelKey`（`${provider}::${model}`）生效，切到别的模型不会被旧乐观值污染；当宿主快照 `state.current` 满足 `matches`（`provider`、`model` 与有效思考强度一致）时清除乐观态；若 1800ms 内宿主仍未追上（例如被外部修改覆盖），定时器兜底清除对应 `seq` 的过期乐观态；
3. 宿主 `ModelDirectory.select()` 内部本身也有 `generation` 计数：旧请求晚返回时不会覆盖宿主 store 状态；
4. 只有**最新一次请求**（返回时 `effortSeqRef.current === seq`）收到 `{ ok: false }` 或抛异常时，才回滚乐观态、设置红色错误横幅并弹出 Toast；较早请求的迟到失败会被静默忽略，不会打断后续成功的微调。

切换整个模型（`chooseModel`）采用更保守的本地状态策略：提交期间触发按钮显示 `aria-busy`（模型行不禁用），成功后关闭面板并把焦点还给触发按钮；失败时若面板仍开着则保留面板并显示顶部红色横幅 + Toast（若已被关闭则弹 Toast）。宿主投影更新前界面上的选中态始终以真实 `state.current` 为准，不做假高亮。

### 性能细节

- **拖动滑杆零 setState**：`pointermove` 期间只修改轨道 DOM 上的 CSS 变量 `--dmg-frac`、`data-dragging`、`aria-valuenow`、`aria-valuetext`、右上角 `.dmg-effortNow` 文本和刻度按钮的 `dmg-tickActive` class（预览档位未变化时跳过重复 DOM 写入），避免每次像素移动都触发整棵 React 模型列表重渲染。可用轨道宽度 `--dmg-usable-w`（轨道宽度减去 16px 内缩）通过 `ResizeObserver` 提前写入 CSS 变量，拖动开始时缓存一次 `getBoundingClientRect()`，避免拖动中的 layout thrashing；React `style` 中的 `--dmg-frac` 也从 ref 读取，防止中途无关重渲染把滑块拉回旧档位。
- **隔离 backdrop-filter 模糊层**：面板半透明背景与 `backdrop-filter` 放在独立的 `::before` 伪元素层上（`z-index: -1`、`pointer-events: none`），滑杆内部每帧更新不会重算整个面板的背景模糊。
- **模型行 roving tabindex**：列表中只有一行 `tabIndex=0`（键盘高亮行优先，其次当前选中行，再次首行）；鼠标划过行时用 `setHighlightedKey(current => current === rowKey ? current : rowKey)` 更新高亮（值不变时 React 直接 bail out 不重渲染），并辅以 CSS `:hover` / `:focus` 反馈。
- **列表高度受控与吸顶标题**：`.dmg-panel` 固定最大高度并 `overflow: hidden`，`.dmg-railWrap` 弹性伸缩（`overflow: hidden; overscroll-behavior: contain`），内部 `.dmg-rail` 独立纵向滚动，卡片头 `position: sticky; top: 0` 吸顶，外层区域不随模型数量撑破屏幕。
- **图标零外部依赖**：所有图标（圆柱、时钟、多人协作、星标、对勾、放大镜、刷新箭头等）均为内联 `createElement('svg', ...)`，不引入 `dsh-client-ui-primitives` 或任何第三方图标库（`check.mjs` 专门校验 `client.js` 中不含该包且 `require(...)` 只有 `'react'`）。

---

## 数据、隐私与权限

- **不发任何额外网络请求**：插件本身不调用 `fetch`、不请求任何第三方接口、不上报遥测。所有模型列表拉取和模型切换请求都由宿主原生的 `modelDirectories` 与 `remote.agentTeams` 服务发起。
- **本地存储内容**：仅在浏览器 `window.localStorage` 中读写 **一个 key**：

  | Key | 值格式 | 用途 |
  | --- | --- | --- |
  | `dsh-model-garden:favorites:v1` | JSON 字符串数组，例如 `["deepseek-account","openai"]`（元素为供应商 ID） | 记录星标收藏的供应商 |

- **存储容错**：如果浏览器处于隐私模式、禁用 localStorage、配额已满或 JSON 被手动改坏，读取时返回 `[]`、写入时静默忽略（均有 `try / catch` 保护）。存储不可用时星标仍在 React 内存 state 中正常变化（仅刷新页面后不持久），不会抛出异常导致面板崩溃；JSON 中混入的非字符串元素会被自动过滤掉。
- **不读取敏感信息**：不读取 API Key、不读取凭证文件、不修改 `hosts`、代理或网络设置。
- **子代理隔离**：对一次性（非 `continuable`）子代理会话，`available` 为 `false`，组件不渲染且 `select` 在包装层被硬屏蔽，避免误改子代理模型导致运行异常；可续聊子代理（`continuable`）可正常切换模型，但同样不显示「多智能体协作」开关卡片。唯一会触发的宿主侧拉取是挂载与每次打开面板时各调用一次目录 `load()`（由宿主决定缓存与请求策略）。

---

## 已知限制与注意事项

1. **模型目录来源于宿主，不管理供应商账号本身**：新增 API Key、配置 OpenAI 兼容 Base URL 等仍需去 DSH「设置 → 模型/供应商」里完成；配置好后可点击本面板的「刷新模型列表」按钮重新拉取。
2. **收藏以供应商为单位**：目前收藏夹（Favorites）收藏的是供应商卡片，而不是单个具体模型。星标记录保存在浏览器 localStorage，因此**跨浏览器/跨设备不自动同步**，清除站点数据会清空星标。
3. **切换模型会带上该模型的默认思考强度**：点击一个新模型时提交的 `reasoningEffort` 是该模型的 `defaultEffort`。如果你上一个模型用的是 `Max`，切到一个默认 `Medium` 的新模型后强度会变为 `Medium`——切完后再用顶部滑杆调一下即可。
4. **思考强度滑杆的松手位置保持**：为了让滑块跟手，拖动松手后滑块视觉位置停在松手点（而高亮档位是最近离散档）。当通过键盘、点击刻度按钮或外部切换了思考强度时，滑块会回到标准档位刻度位置。
5. **非模态面板与滚轮接管**：面板打开时 `aria-modal="false"`，点击面板和触发按钮之外的任何区域都会关闭面板（并取消尚未确认的关闭协作弹窗）。滚轮在面板内且列表可继续滚动时会滚动内部模型列表而非背景聊天流，列表滚到顶/底后继续滚则放行；如需缩放页面请用 `Ctrl + 滚轮`。
6. **多智能体协作开关可用条件**：仅在非子代理会话（可续聊与不可续聊子代理均隐藏）且宿主挂载了 Agent Teams（存在 `agentTeam` 投影）时显示。如果 `modelSelection` 投影尚未就绪或会话 `locked`，开关会暂时禁用。关闭确认只针对「已使用过模型」（`lastUsed` 非空）的会话；全新空白会话关闭协作不会弹确认框。
7. **一次性子代理会话中不显示按钮**：对于 `subagentAddress` 模式不是 `continuable` 的会话（例如一次性派出的任务子代理），`available` 为 `false`，组件完全不渲染（输入框内也不显示触发按钮，与宿主原生选择器一致），`load()` 与 `select()` 均不向宿主目录发出调用。
8. **多实例同时操作同一会话**：如果同时开着另一个 `dsh web` 或桌面端窗口占用当前会话的写锁，切换模型会被宿主以 `session/writer-held` 拒绝。本插件会明确提示你关闭其他正在运行的 DSH 实例后重试。
9. **响应式断点与移动端适配**（三个维度相互独立）：
   - **视口宽度 `≤ 600px`**（纯 CSS `@media`）：顶部「思考强度 + 多智能体协作」网格 `.dmg-topGrid`（默认 `1.35fr 1fr`）变为上下单列；
   - **视口宽度 `≤ 560px`**（纯 CSS `@media`）：面板内边距收紧为 `10px 10px 8px`（默认 `14px 14px 10px`），CSS `max-height` 改为 `calc(100dvh - 24px)`（默认 `min(650px, calc(100dvh - 32px))`）；
   - **触屏粗指针**（`@media (pointer: coarse)`）：搜索框字号放大到 `16px`，避免移动浏览器聚焦输入框时自动放大页面；
   - **`mobile` 标志**（宿主 `useMobile()` 返回值，无该 hook 时回退 `window.innerWidth < 760`）：仅控制底部快捷键提示是否隐藏、打开面板时是否自动聚焦搜索框。桌面窗口宽度介于 600px–760px 之间时，顶栏已是双列但快捷键提示会隐藏、不自动聚焦搜索框。
10. **语言范围**：界面文案内置简体中文与英文（命名空间 `model-garden`，各 48 个键，通过 `ctx.locale.register` 注册）。其他语言的界面环境下具体回退到哪一种语言由宿主 locale 服务的回退链决定。供应商名称（除 `deepseek-account` 固定本地化外）、模型名称、模型描述与思考强度档位名来自供应商/宿主元数据，原样展示不强行翻译。

---

## 开发与构建

本仓库不依赖任何第三方 npm 包（`devDependencies` 为空），直接用 Node 内置模块即可构建和测试：

```bash
# 1. 重新生成浏览器 bundle（src/ 改动后必须执行，并提交 client.js）
node build-client.mjs

# 2. 静态自检：检查 package.json files 都存在、无 isolation.script、
#    client.js 语法正确、bundle id 与包名一致、只 require('react')、
#    priority -10 存在、核心 CSS 已打入产物
node check.mjs

# 3. 运行全部测试（node:test：纯函数单测 + client.js 视图交互测试）
node --test tests/*.test.mjs
# 或合并运行：
npm test
```

当前共 **17 项测试全部通过**（`tests/logic.test.mjs` 9 项 + `tests/view.test.mjs` 8 项）。视图测试覆盖：非模态键盘隔离、中文输入法组词期间按键放行、聚焦模型行 `Enter` 精确激活本行、协作开关中英「开 / 关」「On / Off」标签与确认框 `Esc` 焦点恢复、关闭面板后 Toast 升级为 `role="status"` 播报、`.dmg-rail` 滚轮边界放行与不可用会话隐藏触发按钮等。

> **重要**：`tests/view.test.mjs` 读取的是已构建的 `client.js`（而非直接 import `src/view.mjs`）。修改 `src/` 后务必**先运行 `node build-client.mjs` 再运行测试**，否则测到的是旧产物。同时提交前请一并提交更新后的 `client.js`——从 GitHub 安装的用户不会运行构建脚本，直接用仓库里的 `client.js`。

如果你本地没有全局 `npm`，可以直接用 Node 执行上面三条 `node ...` 命令，效果完全等价。也可使用 `npm run build`、`npm run check`、`npm test`。

### 如何修改代码

- **改界面布局 / 交互**：编辑 `src/view.mjs`（注意它是纯 `h(...)` 函数调用，不支持 JSX 语法，也不要在文件顶部写 `import` 依赖其他未打包模块）。
- **改搜索 / 排序 / 档位规则**：优先编辑 `src/logic.mjs`，保持纯函数无副作用，并在 `tests/logic.test.mjs` 补充测试用例。
- **改界面文字**：同时修改 `src/locales.mjs` 中的 `zh` 和 `en`（单元测试会强制检查两者键集合完全相同）。插件详情页描述则编辑 `locale/zh.json` 与 `locale/en.json`。
- **改样式**：编辑 `src/client.css`，尽量使用宿主 CSS 变量（如 `var(--dsw-alias-bg-layer-3)`、`var(--dsw-alias-label-primary)`、`var(--dsw-alias-border-l2)`）以保证深色/浅色主题都不刺眼。
- **打包文件清单**：本仓库不发布到 npm 注册表，但通过目录 / Git / tarball 安装时会读取 `package.json` 的 `files` 白名单（`host.js`、`client.js`、`cordis.patch.yml`、`README.md`、`README.en.md`、`LICENSE`、`locale`、`docs`、`icon.svg`）与 `exports` 入口。可用 `npm pack --dry-run` 或 `pnpm pack --dry-run` 预览实际打包的文件（注意 `.gitignore` 已忽略 `*.tgz`）。
- **插件详情页如何显示这份文档**：`locale/zh.json` 与 `locale/en.json` 提供详情页标题与简介（`meta.title`、`meta.description`），本插件**不声明 `meta.detail`**（声明 `meta.detail` 会让详情页改用单独的小说明文件而非完整 README，且文件缺失会直接报错）。在 DSH「设置 → 插件」里打开 `dsh-model-garden` 详情页时，宿主按以下顺序查找说明文档：
  1. `locale/<语言链>.json` 的 `meta.detail`（本仓库未设置 → 跳过）；
  2. DSH Desktop 的本地化 README 查找：英文界面优先找到 `README.en.md`；中文界面会找 `README.zh.md` / `README.zh-CN.md` 等（本仓库未单独建这些文件 → 未命中）；
  3. 回退读取包根目录 `README.md`（因此中文界面显示中文 `README.md`）。
  详情页支持 Markdown 图片（`docs/preview.png` 已包含在 `files` 中，会随包安装）；原始 HTML 标签会被省略，指向包内其他 `.md` 的相对链接会显示为文本，跨语言阅读请访问 GitHub 仓库页切换 `README.md` / `README.en.md`。

---

## 许可证：MITNC-1.1

本模块采用 **[MITNC-1.1（MIT + No Capture License）](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)** 许可证，完整法律文本见仓库根目录 [`LICENSE`](LICENSE)。协议原文作者为 [@lotar_vk](https://x.com/lotar_vk)（The Shop）。

### 一句话理解这个协议

> **`NC` 的意思是 No Capture（禁止「圈地捕获」），不是 Creative Commons 的 NonCommercial（非商业用途）！**
> 对**所有不属于「被排除方（Excluded Party）」的个人、团队和公司**：商业使用、修改、分叉、私有化部署、打包转售都 **100% 免费**，权利范围与 MIT 许可证完全一致。

### 对普通用户和开发者意味着什么

- ✅ **你可以**：自由下载、使用、修改、合并、发布、再分发、再授权、销售本插件；把它集成进商业项目；写插件扩展；把代码用于内部工具。无需付费，无需申请许可。
- ✅ **你必须做到（再分发义务，见 §1）**：在再分发的副本或重要部分中保留 `LICENSE` 中的版权行、完整的许可证文本、`SPDX-License-Identifier` 和权利保留标识（Rights Management Information，例如源文件顶部的两行注释）。移除这些标识属于违约行为。
- 🚫 **谁是被排除方（Excluded Party）？（见 §2(a)）**
  许可证针对的不是「商业公司」或「用 AI 写代码」，而是同时满足以下条件的实体及其受控集团（Controlled Group，含其在职员工履职范围内的行为）：
  1. **用公开第三方作品训练（或委托训练）通用/基础 AI 模型**；并且
  2. 存在以下两类「捕获」行为之一：
     - **非对称的研究限制**：封禁、降级或以法律风险打击公众对本模型（或等价物）进行合法的代码安全等研究，而内部或特权群体却能不受限使用；
     - **非对称的 VIP 门控**：只向邀请制、审查制、政府指定或排他性伙伴提供与前沿能力等价的服务，而公众无法获得同等能力。
  （安全港 Safe Harbors 见 §2(b)，30 天连续公开纠正补救机制见 §2(e)，托管/分发中介仅在涉事传播范围内承担责任。）
- 📜 **这是什么性质的开源协议？**
  - 严格意义上属于 **Source-Available（源码可得）**，而非 OSI 认证的开源许可证（因为 OSI OSD §5 禁止歧视特定群体，而 MITNC 排除了特定行为主体）。GitHub 会在仓库许可证栏显示为 **`Other`**。
  - 与 **GPL / AGPL** copyleft 许可证不兼容，也不适合放入仅接受 OSI 许可证的发行版仓库（如 Debian `main`、Fedora、CRAN 等）。
- 🏷️ **本仓库如何标记 MITNC-1.1**：
  - 根目录 `LICENSE` 使用官方 `v1.1` 原文，仅按官方说明将版权行替换为 `Copyright (c) 2026 dsh-model-garden contributors`；
  - `package.json` 中按 npm 自定义许可证规范写作 `"license": "SEE LICENSE IN LICENSE"`；
  - 源文件顶部带有两行独立标识（注意从不把 `|` 拼进 SPDX 行）：
    ```text
    SPDX-License-Identifier: LicenseRef-MITNC-1.1
    Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
    ```
  - 以上说明仅为帮助理解的通俗摘要，**不构成法律意见**；一切权利义务以 [`LICENSE`](LICENSE) 原文为准。
