# Vsidian Block Renderers

在 [Vsidian](https://github.com/ONEGAYI/vsidian) 里用 Markdown 围栏画图。随包的 **WaveDrom** 可以绘制[时序图](examples/wavedrom/timing.md)、[寄存器位域图](examples/wavedrom/register.md)和[逻辑电路图](examples/wavedrom/logic.md)。**便携 TikZ** 首次使用时需下载或导入运行包。绘图在本地完成，源码不发往在线服务。

打开[时序图样例](examples/wavedrom/timing.md)，或把以下内容贴入笔记：

```wavedrom
{"signal":[{"name":"clk","wave":"P..."},{"name":"data","wave":"x34x","data":["A","B"]}]}
```

在实时预览中悬停图形，点「编辑源码」。把 `B` 改成 `C`，离开围栏即可看到新波形。阅读、嵌入和悬停引用也能显示图形。在「Vsidian 设置 → 附加组件」停用本组件可恢复普通代码块。

每块选择一种数据：时序图用 `signal`，寄存器用 `reg`，逻辑电路用 `assign`。两种围栏标识 `wavedrom` 和 `wavejson` 都接受严格 JSON 和 JSON5（单引号、无引号键名、注释、尾逗号）。函数、调用和表达式不会执行，出错的块保留源码。

**开发版 0.1.0**：随包提供 WaveDrom 3.11.1。围栏标识忽略大小写，别名需要含 V10 的本体开发版。扩展 ID 为 `ONEGAYI.vsidian-block-renderers`，尚未正式发布。

## 第一次画 TikZ

打开[便携样例](examples/tikz/portable.md)，点「前往 TikZ 设置」。页面会展开 TikZ，定位到「TikZ 运行包」。点「下载」取用上游原件，完成后回到笔记即可看到带中文和公式的两个节点。打开笔记本身不会触发下载。`tikz` 和 `tikzjax` 均忽略大小写。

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

片段使用独立的「系统 LaTeX 导言区」。含 `\documentclass` 的完整文档保留自己的类与导言，只取第一页。试试[完整文档](examples/tikz/basic.md#完整文档)、[RC 滤波器](examples/tikz/circuitikz.md)和[采样折线](examples/tikz/pgfplots.md)。系统引擎需要含 V11、V12 的本体开发版和 TeX Live 2025 的对应安装文件，不能任意调用整套安装环境。见 [R07 的组合和实测范围](docs/research/r07.md)。

**用外部数据绘图**：打开[采样表、子图和 PNG 图例](examples/tikz/external-data.md)。路径相对写有围栏的笔记，即使它被另一篇笔记嵌入。单独打开文件也可以；首次读取目录外的文件时，点「允许读取」核对目标，再分别允许程序执行。撤销请到「Vsidian 设置 → 权限管理」。Remote SSH 使用远端文件和工具，支持范围见 [R08 实装记录](docs/research/r08.md)。

## 数据改了，图何时更新？

试着修改[采样表](examples/tikz/points.csv)的最后一行。引用这张表的系统 TikZ 图会自动更新；屏外的图滚回视口才重画，正在编辑的围栏等光标离开。删除引用文件会在原处显示缺失的路径，恢复文件后重新出图。

重开笔记时，组件会按来源、配置和依赖复用已有图形。系统 TikZ 仍要检查文件和程序授权。「资源与迁移 → 渲染缓存」可查看磁盘和内存占用，点「清理缓存」不会移除运行包。所需本体版本和复验方式见 [R10 验证记录](docs/research/r10.md)。

## 修正绘图错误

打开 [TikZ 错例](examples/tikz/basic.md#定位绘图错误)或 [WaveDrom 错例](examples/wavedrom/timing.md#反例不能用表达式生成波形)。绘图失败时会保留源码，展开「详细日志」可查原始错误。「重新渲染」只重试这一块。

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

使用 Node 24、npm 11 和已加入 PATH 的 `vsce`（本次使用 3.9.1）。本机没有 Playwright 对应浏览器时，在安装依赖后运行 `npx playwright install chromium --only-shell`。

```powershell
npm ci --ignore-scripts --registry=https://registry.npmjs.org/
npm test
npm run package
```

产物为 `dist/block-renderers.vsix`。先安装匹配的 Vsidian，再安装组件；隔离实装测试见 [R02 编辑与引用](docs/research/r02.md)和 [R03 三类图与错误隔离](docs/research/r03.md)。

按 R12、R13 的环境说明备好测试宿主、运行包和 XeLaTeX。用 `npm run test:images` 检查单图，用 `npm run test:markdown` 检查通用 Markdown。PDF 分别运行 `node test/installedPdf.mjs`（便携）与 `node test/installedPdf.mjs --system`（系统）。

## 换一个围栏标识

在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」展开 WaveDrom，输入 `Clock` 并按回车。已打开笔记里的 `clock` 围栏会随即改为波形。点别名旁的 × 可以移除它，主标识 `wavedrom` 始终保留。开关只控制是否出图，关闭后仍能编辑别名。

需要只改当前项目时，先切到「当前工作区」。开关和别名可分别恢复继承。下载源和资源目录只保存在执行机上。详见 [R04 设置与实装验证](docs/research/r04.md)。

## 从哪里开始

- 想看首版支持什么、缺少资源怎么办：[产品规格与验收样例](docs/specs/block-renderers.md)。
- 想了解为什么只装一个组件、TikZ 为什么有两种引擎：[术语与架构决策](CONTEXT.md)。
- 准备参与开发：[双仓任务与依赖](docs/specs/implementation.md) · [GitHub Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues)。
- 需要复用资源、权限、设置或导出能力：参见 [Vsidian 附加组件开发指南](https://github.com/ONEGAYI/vsidian/blob/main/docs/addons/developer-guide.md)。
