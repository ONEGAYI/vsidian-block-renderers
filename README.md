<div align="center">

# Vsidian Block Renderers

**写下纯文本源码，离开代码块即刻成图——在 Vsidian 笔记里直接画波形、电路与论文级 TikZ 插图**

告别「切外部软件画图 → 导出 PNG → 手动贴回笔记」的同步折磨。<br>
笔记里永远只保留可编辑的纯文本源码，所有绘图都在本地完成，不上传云端。

![Vsidian Add-on](https://img.shields.io/badge/Vsidian%20Add--on-API%201.9.0%2B-ec682e?style=flat-square)
![VS Code](https://img.shields.io/badge/VS%20Code-1.82.3%2B-2b1d14?style=flat-square)
![WaveDrom](https://img.shields.io/badge/WaveDrom-3.11.1%20%E5%86%85%E7%BD%AE-1a56db?style=flat-square)
![TikZ](https://img.shields.io/badge/TikZ-%E4%BE%BF%E6%90%BA%E7%A6%BB%E7%BA%BF%20%C2%B7%20%E7%B3%BB%E7%BB%9F%20LaTeX-0d8a8a?style=flat-square)
![Version](https://img.shields.io/badge/Version-v0.2.0-7c6858?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-62a87c?style=flat-square)

[眼见为实](#眼见为实) · [核心场景](#核心场景) · [极速上手](#极速上手) · [进阶配置与离线迁移](#进阶配置与离线迁移) · [本地构建与发布](#本地构建)

</div>

<p align="center">
  <img src="docs/images/readme/hero.gif" alt="Vsidian Block Renderers — 写下纯文本源码，离开代码块即刻成图" width="100%">
</p>

## 眼见为实

![以前在纯文本源码里靠脑补，现在离开代码块即可在 Vsidian 中原位成图](docs/images/readme/before-after.png)

| 以前要怎么折腾 | 现在直接做到 | 你只需怎么写 |
| --- | --- | --- |
| 读芯片笔记时盯着一堆 JSON 脑补时序，改一个周期就得重画截图 | 离开代码块即出矢量波形、寄存器与逻辑门，长帧横向滚动且与 Mermaid 和平共存 | 写一段 `wavedrom` 或 `wavejson`（支持带注释、单引号的 JSON5） |
| 为了一张公式或电路图装几 GB 的 LaTeX，或导出图片后改一行数据就全图过时 | 默认便携引擎免装 TeX Live 离线出图；切到系统 LaTeX 可直接读取 CSV 数据表与子图 | 写一段 `tikz` 或 `tikzjax`（甚至一条 `\draw` 指令就能成图） |
| 写错语法整页空白、深色模式把论文配色反花、导出报告还得一张张另存 | 错块保留源码并直跳出错行、默认保留论文原色、右键复制图片或一键导出 Markdown / PDF | 像平时一样维护纯文本笔记，其余交给组件 |

## 核心场景

### 第一幕：WaveDrom 硬件速写板——时序、寄存器、逻辑门随装随画

写数字电路、总线协议或芯片寄存器文档时，再也不用在编辑器和绘图软件之间来回导出贴图。

![WaveDrom 三类硬件电路图与安全错块隔离实拍](docs/images/readme/scene-wavedrom.png)

- **一套数据语法画齐三类图**：在 `wavedrom` 或 `wavejson` 代码块中写 `signal`（[时序波形](examples/wavedrom/timing.md)）、`reg`（[寄存器位域](examples/wavedrom/register.md)）或 `assign`（[逻辑门电路](examples/wavedrom/logic.md)），同时兼容严格 JSON 与带注释、单引号、尾逗号的 JSON5。
- **开箱即用，超长帧不挤扁**：随包内置 WaveDrom 3.11.1，装完立刻出图；超宽总线默认横向滚动（从 `Start` 顺滑看到 `Stop`），深浅色外观自动跟随编辑器。
- **安全只解析数据，错块不牵连邻图**：拒绝执行函数或表达式脚本；语法有误时在原位保留源码与错因提示，同页其余图形照常显示。

把下面这段贴进 Vsidian 笔记，光标离开代码块即可看到波形（把 `B` 改成 `C` 会即时刷新）：

```wavedrom
{
  signal: [
    { name: 'clk',  wave: 'P...' },
    { name: 'data', wave: 'x34x', data: ['A', 'B'] },
  ],
}
```

### 第二幕：TikZ 双引擎工作台——轻装离线，也能无缝接入完整 TeX Live

平时记笔记想要免安装的轻便体验，写论文又离不开完整的宏包与外部实验数据？两种引擎按需二选一，同一套笔记写法无缝覆盖。

![TikZ 便携引擎与系统 LaTeX 双引擎实拍对比](docs/images/readme/scene-tikz-engines.png)

- **默认「便携引擎」免装系统 LaTeX**：无需配置本机 TeX 环境，在设置页点一次「下载」或离线导入 ZIP 运行包，即可离线绘制[基础图形](examples/tikz/basic.md)、[中文与数学公式](examples/tikz/chinese.md)、[circuitikz 电路](examples/tikz/circuitikz.md)与 [pgfplots 折线图](examples/tikz/pgfplots.md)。
- **切到「系统 LaTeX」复用完整论文项目**：已装 TeX Live 2025 时，接入本机或 Remote SSH 上的 XeLaTeX 与 dvisvgm，直接渲染含 `\documentclass` 的[完整文档](examples/tikz/basic.md#完整文档)，并按相对路径读取[外部 CSV 采样表、子图和 PNG 图例](examples/tikz/external-data.md)。
- **数据修改即热更新，跨笔记互不串味**：修改[采样表](examples/tikz/points.csv)后，视口内的图形自动重画；在[同页混排](examples/mixed.md)中，主文与嵌入笔记即使引用同名子图文件，也会各自按所在笔记目录独立解析与授权。

甚至只需写一条绘图指令，就能直接成图（已有 `tikzpicture` 环境也可直接粘贴）：

```tikz
\draw[blue, thick] (0,0) circle (0.6cm);
```

### 第三幕：不打断写作的日常细节——实时互动、精准排错与随处带走

从写草稿、查编译报错，到复制进周报或整库导出 PDF，全流程都留在你熟悉的写作节奏里。

![实时预览互动、精准报错定位与多格式导出闭环](docs/images/readme/scene-workflow.png)

- **移入改源码，离开即成图**：实时预览悬停图形即可点「编辑源码」或「弹窗查看」（支持放大与拖动）；阅读模式、文档嵌入与悬停引用同样直接呈现图形。
- **报错不丢源码，一键直跳正文行号**：遇到 [TikZ 错例](examples/tikz/basic.md#定位绘图错误)或 [WaveDrom 错例](examples/wavedrom/timing.md#反例不能用表达式生成波形)时原位保留代码；实时预览支持「定位错误」直达真实出错行，无需展开日志即可「复制日志」，「重新渲染」只重试这一块。
- **配色克制，随时带去汇报与归档**：WaveDrom 默认跟随编辑器、TikZ 默认保留原始配色（不反转作者指定的笔色）；右键可「复制图片」「复制 SVG 源码」或「复制源码」，弹窗可另存 **SVG / PNG**，目录导出通用 Markdown 与导出 PDF 均自动转换图形。

## 极速上手

1. **安装扩展**（分别安装配套 Vsidian 本体与本组件）：
   - **Vsidian 本体**：安装 `1.18+` 正式版（提供附加组件 API `1.9.0+`，可从 [Vsidian Releases](https://github.com/ONEGAYI/vsidian/releases) 或 VS Code 扩展市场获取）；更早的 `v1.17.0`（API `1.8.0`）不含配套图形渲染服务，不能替代。
   - **本组件**：从 VS Code 扩展市场搜索安装 **Vsidian Block Renderers**（`ONEGAYI.vsidian-block-renderers`），或从本仓库 [Releases](https://github.com/ONEGAYI/vsidian-block-renderers/releases) 下载 `.vsix` 安装（源码构建见下方[本地构建](#本地构建)）。
2. **立即画第一张 WaveDrom 波形**：打开仓库样例 [examples/wavedrom/timing.md](examples/wavedrom/timing.md) 或新建 Markdown 笔记贴入 WaveDrom 代码块，离开代码块即刻出图。
3. **按需启用 TikZ**（两种路线任选其一，打开笔记不会自动触发下载）：
   - **便携引擎**（推荐轻装）：打开 [examples/tikz/portable.md](examples/tikz/portable.md) → 点「前往 TikZ 设置」→ 在「TikZ 运行包」点「下载」→ 返回笔记即可成图。
   - **系统 LaTeX**（已装 TeX Live 2025）：在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」展开 TikZ，选「系统 LaTeX」，分别配置 XeLaTeX 和 dvisvgm 路径并保存，回到笔记点「允许执行」。支持合并确认的 Vsidian 会一次列出尚未授权的程序；旧版可能分别询问。

### 运行前提速查

| 想画什么 | 代码块语言标识（不区分大小写） | 运行前提 |
| --- | --- | --- |
| 时序波形、寄存器位域、逻辑门电路 | `wavedrom`、`wavejson`（可自定义别名） | 随组件内置 WaveDrom 3.11.1，装完即用 |
| TikZ 片段、中文公式、电路、折线图 | `tikz`、`tikzjax`（可自定义别名） | 默认「便携引擎」：单次下载或导入离线 ZIP（TikZJax Next 0.4.0，亦兼容 0.3.0） |
| 完整 `\documentclass` 文档、引用外部 CSV / 子图 / PNG | 同上 | 切换「系统 LaTeX」：配置本机或远端 TeX Live 2025 的 XeLaTeX 与 dvisvgm 并授权 |

> 在「Vsidian 设置 → 第三方组件」停用本组件，所有图形代码块会立即恢复为普通代码块显示。

## 进阶配置与离线迁移

<details>
<summary><strong>离线与内网迁移（ZIP 导出/导入、资源目录与自定义镜像源）</strong></summary>

- **ZIP 原包迁移**：在联网电脑打开「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers → 资源与迁移」，点「下载全部」（无需先启用 TikZ），再点「导出当前版本 ZIP」或「导出全部版本 ZIP」。将 ZIP 带到目标电脑后点「导入 ZIP」即可；装有多个版本时，可在 TikZ 行选定版本后点「使用此版本」。
- **直接复制目录**：也可直接把资源目录内的 `tikz` 文件夹复制到目标电脑的资源目录下。每个版本目录只保留同版上游的 `main.js` 和 `styles.css`（例如 `tikz/0.4.0/`）。更改资源目录路径不会自动搬移旧文件。
- **下载源配置**：支持「自动选择」「GitHub Releases（官方源）」与「自定义 HTTPS 镜像地址」（不含账号密码、`?` 参数或 `#` 锚点）。下载源与资源目录仅保存在当前电脑或远端主机。
- 详见 [R05 实装记录](docs/research/r05.md)与 [R14 脱机导入与升级](docs/research/r14.md#复验)。

</details>

<details>
<summary><strong>自定义代码块语言标识、导言区、外观与工作区独立覆盖</strong></summary>

- **自定义代码块别名**：在设置页展开 WaveDrom 或 TikZ，在「代码块语言标识」中输入新别名（例如 `Clock`）并按回车，已打开笔记里的 `clock` 代码块会随即改为波形。点击别名旁的 `×` 可移除，主标识（`wavedrom` / `tikz`）始终保留；每种类型最多 31 个别名，单个不超过 64 字符，系统保留名（`latex`、`tex`、`json`、`mermaid`）不能用作别名。详见 [R04 设置与实装验证](docs/research/r04.md)。
- **共享导言区**：常用宏包、库与宏定义可写入「便携导言区」或「系统 LaTeX 导言区」，自动插入每个 TikZ 片段的代码块声明之前；含 `\documentclass` 的完整文档会保留自身类与导言，且只取第一页。详见 [R06 验证记录](docs/research/r06.md)与 [R07 兼容范围](docs/research/r07.md#出图与兼容范围)。
- **外观与超宽图形**：WaveDrom 与 TikZ 的「外观」（跟随编辑器 / 原始配色 / 浅色 / 深色）和「超宽图形」（横向滚动 / 等比缩小）均支持独立调整。WaveDrom 内显式写下的 `config.skin: 'default'` 或 `'dark'` 优先；TikZ 不会反转作者指定的笔色。详见 [R11 实装验证](docs/research/r11.md)与[采样时间轴样例](examples/tikz/appearance.md)。
- **工作区覆盖与恢复**：切到「当前工作区」即可仅为当前项目覆盖引擎、导言区、开关、别名或外观；随时可点对应的「恢复用户默认」或「跟随用户默认」撤销单项目覆盖。
- **系统工具路径核对**：在「系统 LaTeX」中分别为 XeLaTeX 和 dvisvgm 点「配置」时，「自动识别」只填草稿，多候选可按版本与完整路径选择或手填，核对后点「保存」；路径只保存在当前运行环境，「重新检测」不会改写已存路径。
- **绘图库与字体**：支持动态清单的 Vsidian 会从所选 TeX Live 安装中识别 TikZ/PGF 库、绘图包的依赖和配套字体。更新安装后可点「重新检测」，回到图表点「重新渲染」。依赖变化时会重新请求执行授权。旧版宿主仍沿用 0.1.1 的固定范围，需同时更新 Vsidian 和本组件。
- **看懂缺失提示**：「当前 TeX Live 安装中未找到」时核对拼写、安装版本或补装宏包；「已安装，但不在渲染白名单」表示隔离环境看不到它，重复安装无效。「已在渲染白名单」时展开详细日志检查加载错误。无法确定文件名或核实文件索引时不会推断未安装。

</details>

<details>
<summary><strong>单图复制、通用 Markdown / PDF 导出与渲染缓存管理</strong></summary>

- **单图复制与另存**：在实时预览右键任意图形，可选「复制图片」（适合贴进文档或 PPT）、「复制 SVG 源码」（便于二次矢量编辑）或「复制源码」（取回代码块原文）；在弹窗查看界面可将单张图另存为 **SVG 或 PNG**。详见 [R12 单图与 Markdown 实装](docs/research/r12.md)。
- **导出通用 Markdown**：导出工作区或文件夹时，Vsidian 默认把 WaveDrom 与 TikZ 图转换为可独立打开的 SVG。若「图形格式」首选 PNG，本组件仍提供 SVG 并在导出日志提示格式回退。如需保留原代码块，请在「Vsidian 设置 → 导出」关闭「转换嵌入图稿和组件图形代码块」（Mermaid 由「渲染 Mermaid」单独控制）。仅导出当前单篇笔记时，图形默认保留源码。
- **导出 PDF**：主文与嵌入笔记中的图形均按实际来源转换。使用系统 LaTeX 时，PDF 与目录导出会集中列出本次涉及的文件与程序供勾选授权；未获授权或绘制失败的图会保留源码并提示，不影响其余图形导出。详见 [R13 PDF 实装](docs/research/r13.md)。
- **渲染缓存与自动更新**：重开笔记时，组件会按来源、配置与外部依赖复用已有图形（系统 TikZ 仍会核验文件与程序授权）。屏外图形滚回视口才重画，正在编辑的代码块等待光标离开后更新；删除外部文件会在原处提示缺失路径，恢复后自动重绘。可在「资源与迁移 → 渲染缓存」查看磁盘和内存占用，点「清理缓存」不会删除 TikZ 运行包。详见 [R10 验证记录](docs/research/r10.md)。

</details>

<a id="本地构建"></a>

<details>
<summary><strong>本地构建、测试验证与自动发布（开发者）</strong></summary>

### 本地构建与打包

使用 Node 24 与 npm 11。若本机尚未安装 Playwright 对应浏览器，请在安装依赖后运行 `npx playwright install chromium --only-shell`。

```powershell
npm ci --ignore-scripts --registry=https://registry.npmjs.org/
npm test
npm exec --yes --package=@vscode/vsce@4.1.1 -- npm run package
```

构建产物为 `dist/block-renderers.vsix`，扩展 ID 为 `ONEGAYI.vsidian-block-renderers`。`docs/media-src/` 下的宣传动画与海报合成源码随仓库维护，但由 `package.json` 的 `"files"` 白名单自动排除，不会打入 `.vsix` 包体（重绘说明见 [hero/README.md](docs/media-src/hero/README.md) 与 [posters/README.md](docs/media-src/posters/README.md)）。

### 隔离实装与导出测试

- 基础与实装回归见 [R02 编辑与引用](docs/research/r02.md)、[R03 三类图与错误隔离](docs/research/r03.md)和 [R14 脱机导入与升级](docs/research/r14.md#复验)。
- 按 R12、R13 的环境说明备好测试宿主、运行包和 XeLaTeX 后，可执行：
  - `npm run test:images`（单图复制与另存）
  - `npm run test:markdown`（通用 Markdown 导出）
  - `node test/installedPdf.mjs`（便携 PDF）与 `node test/installedPdf.mjs --system`（系统 PDF）

### 自动构建与发布

- **CI**：[ci.yml](.github/workflows/ci.yml) 在指向 `main` 的 PR 和 `main` 推送上运行（支持手动触发）。Linux 负责类型检查、打包、单测与无头 Chromium 绘制回归，Windows 单独检查桌面隔离。可从运行记录下载 `vsix` 试装（PR 产物不用于上架）。
- **正式发版**：先确认配套的 Vsidian 版本已发布，更新组件版本并等待 `main` 同一提交的 CI 通过。推送与组件版本一致的 `vX.Y.Z` 标签后，[release.yml](.github/workflows/release.yml) 会把验证过的 VSIX 附到 GitHub Release，再把同一包体上传到 VS Code Marketplace（直接在 GitHub 发布正式 Release 也会触发检查）。不发布预发行版或 `tikz-*` 运行包到市场；若同名附件已存在且内容不同则中止流程，不覆盖。
- **首次配置**：GitHub 的 `marketplace` 环境仅允许 `v*` 标签与 `main` 分支。在 [Marketplace 发布者后台](https://marketplace.visualstudio.com/manage/publishers/) 为 `ONEGAYI` 配置 [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing)（Repository owner：`ONEGAYI`；Repository：`vsidian-block-renderers`；Workflow：`release.yml`；Environment：`marketplace`），无需保存 PAT。
- **补发**：若市场上传失败，修正后重跑失败任务，或在 Actions → Release → Run workflow 从 `main` 输入原标签；找不到对应产物时先重跑该提交的 CI，不移动标签。

</details>

## 使用边界与延伸文档

- **纯本地渲染，不上传源码**：WaveDrom 与两种 TikZ 引擎都在本机（或 Remote SSH 远端主机）执行，不会把笔记源码发往任何在线渲染服务；仅在你主动下载 TikZ 运行包时联网请求所选下载源。
- **双引擎二选一，不自动回退**：便携引擎与系统 LaTeX 需按需选择，不会自动切换。便携引擎不读取外部文件，引用外部数据或完整 `\documentclass` 文档请切换至系统 LaTeX；系统引擎在隔离目录运行，可用宏包与字体以[已核验的安装范围](docs/research/r07.md#出图与兼容范围)和 [Remote SSH 支持范围](docs/research/r08.md)为准。
- **受限模式与显式授权**：VS Code 受限模式下会禁用系统 LaTeX。切换引擎或保存工具路径均不等于授权；首次执行时请核对系统程序和适用范围，读取越界文件需另外确认。可在「Vsidian 设置 → 权限管理」撤销。
- **版本与兼容提示**：本组件需配套 [Vsidian 1.18+](https://github.com/ONEGAYI/vsidian/releases)（附加组件公开 API `1.9.0+`；更早的 `v1.17.0` 仅含 API `1.8.0`，不含所需图形渲染与导出服务）。实测平台组合与未验范围见 [R14 双引擎联合验证](docs/research/r14.md#受测组合)。

| 你想了解什么 | 直达入口 |
| --- | --- |
| 首版功能范围、缺少资源时的行为与样例索引 | [产品规格与验收样例](docs/specs/block-renderers.md) · [样例目录](examples/) |
| 版本更新记录与变更说明 | [CHANGELOG.md](CHANGELOG.md) |
| 为什么只装一个组件、TikZ 为何采用双引擎 | [术语与架构决策](CONTEXT.md) |
| 实测平台、宿主截图与双引擎联测记录 | [双引擎联合验证（R14）](docs/research/r14.md) |
| 参与开发或反馈问题 | [双仓任务与依赖](docs/specs/implementation.md) · [GitHub Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues) |
| 复用设置、权限、资源或导出能力开发新组件 | [Vsidian 附加组件开发指南](https://github.com/ONEGAYI/vsidian/blob/main/docs/addons/developer-guide.md) |

---

基于 [MIT License](LICENSE) 开源；内置第三方运行依赖许可见打包产物中的 `THIRD-PARTY-NOTICES.txt`。
