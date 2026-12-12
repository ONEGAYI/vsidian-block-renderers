# Vsidian Block Renderers

在 [Vsidian](https://github.com/ONEGAYI/vsidian) 里写 Markdown 围栏，离开围栏就能看到波形、电路或论文插图。笔记里仍是可编辑的源码，不用另存和同步图片。绘图在执行机完成，不把源码发往在线渲染服务。

## 安装与选择引擎

**开发版 0.1.0**，尚未正式发布。先在 VS Code 中从 VSIX 安装配套的 Vsidian 开发版，再安装[本地构建](#本地构建)的 `dist/block-renderers.vsix`。本轮实测的是 VS Code 1.82.3 和 Vsidian 1.17.0 开发构建 `8e1dc668`；仅凭相同的版本号不能确定已具备所需的图形服务。

| 想画什么 | 围栏标识 | 需要准备什么 |
| --- | --- | --- |
| [时序](examples/wavedrom/timing.md)、[寄存器](examples/wavedrom/register.md)、[逻辑门](examples/wavedrom/logic.md) | `wavedrom`、`wavejson` | WaveDrom 3.11.1 随组件安装 |
| [TikZ 片段](examples/tikz/basic.md)、[中文与公式](examples/tikz/chinese.md)、[电路](examples/tikz/circuitikz.md)、[折线图](examples/tikz/pgfplots.md) | `tikz`、`tikzjax` | 默认用便携引擎。下载或导入 TikZJax Next 0.4.0，也可沿用 0.3.0 |
| 上述 TikZ 图、完整文档、[引用外部文件的图](examples/tikz/external-data.md) | 同上 | 选择系统 LaTeX，配置 TeX Live 2025 的 XeLaTeX 和 dvisvgm，并按提示授权 |

围栏标识不区分大小写。两种 TikZ 引擎选其一，不会自动切换。实测组合、未验范围与截图见[双引擎联合验证](docs/research/r14.md)。

## 先试一张 WaveDrom 波形

打开[时序图样例](examples/wavedrom/timing.md)，或把以下内容贴入笔记：

```wavedrom
{"signal":[{"name":"clk","wave":"P..."},{"name":"data","wave":"x34x","data":["A","B"]}]}
```

在实时预览中悬停图形，点「编辑源码」。把 `B` 改成 `C`，离开围栏即可看到新波形。阅读、嵌入和悬停引用也能显示图形。在「Vsidian 设置 → 附加组件」停用本组件可恢复普通代码块。

每块选择一种数据：时序图用 `signal`，寄存器用 `reg`，逻辑电路用 `assign`。两种围栏标识 `wavedrom` 和 `wavejson` 都接受严格 JSON 和 JSON5（单引号、无引号键名、注释、尾逗号）。函数、调用和表达式不会执行，出错的块保留源码。

## 第一次画 TikZ

打开[便携样例](examples/tikz/portable.md)，点「前往 TikZ 设置」。页面会展开 TikZ，定位到「TikZ 运行包」。点「下载」取用上游原件，完成后回到笔记即可看到带中文和公式的两个节点。打开笔记本身不会触发下载。

一条绘图指令也可以单独成图：

```tikz
\draw[blue, thick] (0,0) circle (0.6cm);
```

已有 `tikzpicture` 环境时直接粘贴；宏包、库和宏定义可以放在绘图指令之前。重复用到的声明可在「TikZ → 便携导言区」保存，当前工作区可以覆盖用户默认值。见[三种输入](examples/tikz/basic.md)、[中文与数学](examples/tikz/chinese.md)和 [R06 验证记录](docs/research/r06.md)。

**脱机使用**：在联网机的「资源与迁移」中点「下载全部」，无需先启用 TikZ。点「导出当前版本」或「全部导出为 ZIP」，把 ZIP 原包带到目标机，点「导入 ZIP」。有多个已安装版本时，在 TikZ 行中选定版本后点「使用此版本」。

也可以直接复制资源目录内的 `tikz` 文件夹，放到目标机的资源目录下。每版只保留同版上游的 `main.js` 和 `styles.css`，例如 `tikz/0.4.0/`。更改目录不会搬走旧文件。所需本体构建和验证方式见 [R05 实装记录](docs/research/r05.md)。

## 已装 TeX Live，或要画完整文档

1. 在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」展开 TikZ，选「系统 LaTeX」。只在一个项目里使用时，先切到「当前工作区」。不必下载便携包。
2. 分别点 XeLaTeX 和 dvisvgm 的「配置」。「自动识别」只填草稿，多个结果可按版本和完整路径选择，也可手填。核对后点「保存」。两条路径只保存在执行机；「重新检测」不改路径。
3. 返回笔记，点「允许执行」，逐项核对当前笔记和两个程序。取消时保留源码。切换引擎、保存程序路径都不等于授权。

片段使用独立的「系统 LaTeX 导言区」。含 `\documentclass` 的[完整文档](examples/tikz/basic.md#完整文档)保留自己的类与导言，只取第一页。系统引擎在隔离目录中运行，可用的宏包和字体限于[已核验的安装文件](docs/research/r07.md#出图与兼容范围)。

**用外部数据绘图**：打开[采样表、子图和 PNG 图例](examples/tikz/external-data.md)。路径相对写有围栏的笔记，即使它被另一篇笔记嵌入。单独打开文件也可以；首次读取目录外的文件时，点「允许读取」核对目标，再分别允许程序执行。撤销请到「Vsidian 设置 → 权限管理」。Remote SSH 使用远端文件和工具，支持范围见 [R08 实装记录](docs/research/r08.md)。

试试[同页混排](examples/mixed.md)：复制整个 `examples` 目录，保留子目录结构。在系统引擎下，分别允许主文和通道 B 执行后，应看到上升的橙柱和下降的蓝柱。便携引擎不读取外部文件，即使两份 `trace.tex` 都在，也会报告找不到文件；波形、采样窗口和 Mermaid 仍可查看。

## 数据改了，图何时更新？

试着修改[采样表](examples/tikz/points.csv)的最后一行。引用这张表的系统 TikZ 图会自动更新；屏外的图滚回视口才重画，正在编辑的围栏等光标离开。删除引用文件会在原处显示缺失的路径，恢复文件后重新出图。

重开笔记时，组件会按来源、配置和依赖复用已有图形。系统 TikZ 仍要检查文件和程序授权。「资源与迁移 → 渲染缓存」可查看磁盘和内存占用，点「清理缓存」不会移除运行包。所需本体版本和复验方式见 [R10 验证记录](docs/research/r10.md)。

## 修正绘图错误

打开 [TikZ 错例](examples/tikz/basic.md#定位绘图错误)或 [WaveDrom 错例](examples/wavedrom/timing.md#反例不能用表达式生成波形)。绘图失败时会保留源码。展开「详细日志」查看原始错误，或直接点「复制日志」复制这一块的完整日志，无需先展开。「重新渲染」只重试这一块。

实时预览中，点「定位错误」可直接编辑出错行。行号从围栏内第一行算起。如果错误来自设置里的导言区，请到对应引擎的导言区修改。阅读模式、无法确定源码行或本体未提供定位功能时不显示定位按钮。见 [R09 验证记录](docs/research/r09.md)。

## 看长波形，保留论文配色

在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」分别展开 WaveDrom 或 TikZ。两项设置可单独改，切到「当前工作区」后还能选「继承」恢复用户默认值。

- **外观**：WaveDrom 默认跟随编辑器，TikZ 默认保留原始配色。也可固定为浅色或深色。作者指定的笔色不会反转，波形里明确写下的 `config.skin: 'default'` 或 `'dark'` 优先。
- **超宽图形**：[长波形](examples/wavedrom/timing.md#长波形横向查看完整一帧)默认横向滚动，从 `Start` 读到 `Stop`；[采样时间轴](examples/tikz/appearance.md)默认等比缩小。悬停图形，点「弹窗查看」可看整图、放大或拖动。

见 [R11 两种引擎的实装验证](docs/research/r11.md)。

## 把图带到别处

在实时预览里右键一张图。要贴到报告，选「复制图片」；要编辑矢量图，选「复制 SVG 源码」；想带走原来的绘图指令，选「复制源码」即可取得围栏内的原文。也可以在图表弹窗中把单张图另存为 **SVG 或 PNG**。

- **导出通用 Markdown**：导出工作区或文件夹时，Vsidian 默认把两类图转成可独立打开的 SVG。若「图形格式」首选 PNG，组件仍提供 SVG，导出日志会提示格式回退。想保留围栏，在「Vsidian 设置 → 导出」关闭「转换嵌入图稿和组件图形代码块」；Mermaid 由「渲染 Mermaid」单独控制。只导出当前笔记时，图形都保留源码。
- **导出 PDF**：主文或嵌入笔记中的图都按实际来源转换。使用系统 LaTeX 时，PDF 和目录导出会集中列出所需的文件和程序。只勾选本次允许的项目；未获授权或绘制失败的图保留源码并提示，其他图仍会导出。

这些操作需要含对应输出服务的 Vsidian 开发版。复验见 [R12 单图与 Markdown](docs/research/r12.md)和 [R13 PDF](docs/research/r13.md)。

## 本地构建

使用 Node 24 和 npm 11。本机没有 Playwright 对应浏览器时，在安装依赖后运行 `npx playwright install chromium --only-shell`。

```powershell
npm ci --ignore-scripts --registry=https://registry.npmjs.org/
npm test
npm exec --yes --package=@vscode/vsce@4.1.1 -- npm run package
```

产物为 `dist/block-renderers.vsix`，扩展 ID 为 `ONEGAYI.vsidian-block-renderers`。隔离实装测试见 [R02 编辑与引用](docs/research/r02.md)、[R03 三类图与错误隔离](docs/research/r03.md)和 [R14 脱机导入与升级](docs/research/r14.md#复验)。

按 R12、R13 的环境说明备好测试宿主、运行包和 XeLaTeX。用 `npm run test:images` 检查单图，用 `npm run test:markdown` 检查通用 Markdown。PDF 分别运行 `node test/installedPdf.mjs`（便携）与 `node test/installedPdf.mjs --system`（系统）。

## 自动构建与发布

[CI](.github/workflows/ci.yml) 在指向 `main` 的 PR 和 `main` 推送上运行，也可手动触发。Linux 负责类型检查、打包、单测和无头 Chromium 绘制回归，Windows 单独检查桌面隔离。可从运行记录下载 `vsix` 产物试装。PR 产物不用于上架。

**正式发版**：先确认配套的 Vsidian 版本已发布，更新组件版本并等 `main` 同一提交的 CI 通过。推送与组件版本一致的 `vX.Y.Z` 标签，[Release](.github/workflows/release.yml) 会把验证过的 VSIX 附到 GitHub Release，再把相同的包上传到 VS Code Marketplace。直接在 GitHub 发布正式 Release 也会触发检查。不发布预发行版或 `tikz-*` 运行包到市场；已上传的同名附件若不同，流程停止，不覆盖。

**首次配置**：GitHub 的 `marketplace` 环境只允许 `v*` 标签和 `main` 分支。在 [Marketplace 发布者后台](https://marketplace.visualstudio.com/manage/publishers/) 为 `ONEGAYI` 配置 [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing)：Repository owner 为 `ONEGAYI`，Repository 为 `vsidian-block-renderers`，Workflow 为 `release.yml`，Environment 为 `marketplace`。无需保存 PAT。

**补发**：如果市场上传失败，修正后重跑失败的任务；也可在 Actions → Release → Run workflow 从 `main` 输入原标签。找不到对应产物时，先重跑该提交的 CI，不移动标签。

## 换一个围栏标识

在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」展开 WaveDrom，输入 `Clock` 并按回车。已打开笔记里的 `clock` 围栏会随即改为波形。点别名旁的 × 可以移除它，主标识 `wavedrom` 始终保留。开关只控制是否出图，关闭后仍能编辑别名。

需要只改当前项目时，先切到「当前工作区」。开关和别名可分别恢复继承。下载源和资源目录只保存在执行机上。详见 [R04 设置与实装验证](docs/research/r04.md)。

## 从哪里开始

- 想看首版支持什么、缺少资源怎么办：[产品规格与验收样例](docs/specs/block-renderers.md)。
- 想了解为什么只装一个组件、TikZ 为什么有两种引擎：[术语与架构决策](CONTEXT.md)。
- 准备参与开发：[双仓任务与依赖](docs/specs/implementation.md) · [GitHub Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues)。
- 需要复用资源、权限、设置或导出能力：参见 [Vsidian 附加组件开发指南](https://github.com/ONEGAYI/vsidian/blob/main/docs/addons/developer-guide.md)。
