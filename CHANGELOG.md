# 更新日志

本文件记录 **Vsidian Block Renderers** 的所有用户可见版本变更。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.2.1] - 2026-12-19

Vsidian Block Renderers 换上了蓝紫折带图标，功能和设置保持不变。

### 改进

- 在 VS Code 扩展列表和 Marketplace 中，可通过方波叠层图标辨认 Block Renderers。（[#24](https://github.com/ONEGAYI/vsidian-block-renderers/pull/24)）

## [0.2.0] - 2026-12-14

本版本支持系统 LaTeX 在支持动态清单的 Vsidian 宿主（1.21.0 / 附加组件 API 1.10.0 起）上按当前 TeX Live 安装自动发现绘图库、传递依赖和整族字体，并完善缺失提示以区分未安装、白名单限制、加载失败与无法核实；旧版宿主沿用 0.1.1 的固定范围。

### 新功能

**按当前 TeX Live 安装动态发现绘图库与字体**（[#22](https://github.com/ONEGAYI/vsidian-block-renderers/pull/22)）

- 系统 LaTeX 在支持动态清单的 Vsidian 宿主上按真实工具路径读取 TeX Live 包数据库（精简安装仅按目录文件索引发现），自动加载 TikZ/PGF 库、绘图包、传递依赖和整族字体，换用其他库、字号或字形不再依赖样例图恰好用过哪些文件。
- 更新 TeX Live 安装后点「重新检测」并回到图表「重新渲染」即可生效，依赖变化时会重新请求执行授权；旧版宿主缺少动态清单接口时仍沿用 `0.1.1` 的固定范围，便携渲染不查询系统安装。

### 改进

- 找不到库、宏包或字体时，在正文、取图与导出诊断中明确区分「当前 TeX Live 安装中未找到」「已安装，但不在渲染白名单」「已在渲染白名单但加载失败」和「无法核实」，保留原始日志与可确认的源码行号（[#22](https://github.com/ONEGAYI/vsidian-block-renderers/pull/22)）。

## [0.1.1] - 2026-12-14

本补丁版本修复系统 LaTeX 绘制混合字号电路图被误拒的问题，完善 SVG 校验与解码失败的引擎原因提示及日志保留，并确保首次缓存与失败重试均以成功解码为前提。

### 修复

- 修复系统 LaTeX（`dvisvgm`）绘制混合字号电路图生成多层缩放字形引用时误报失败的问题，同时继续拦截循环、悬空、图外及跨类型引用（#20）。
- SVG 校验或解码失败时标明所用引擎和具体原因，按当前界面语言切换显示，并在详细日志中保留本次编译与转换输出及退出码（#20）。
- 正文与弹窗首次取图仅在图像解码成功后写入缓存；绘图失败后手动「重新渲染」会跳过此前缓存的旧图并继续核验来源与程序授权（#20）。

## [0.1.0] - 2026-12-13

Vsidian Block Renderers 首个正式版本，为 Vsidian 1.18+ 提供本地 WaveDrom 与双引擎 TikZ 代码块原位绘图、精准排错、外观定制及多格式导出能力。

### 新功能

**WaveDrom 硬件电路图随包本地绘制**（#3、#4、#16）

- 随组件内置 WaveDrom 3.11.1，支持 `wavedrom` 与 `wavejson` 代码块在实时预览、阅读模式、文档嵌入与悬停引用中原位出图
- 完整覆盖时序波形（`signal`）、16/32 位寄存器位域（`reg`）与逻辑门电路（`assign`），同时兼容严格 JSON 与 JSON5（注释、单引号、尾逗号）
- 仅解析声明式纯数据，拒绝函数与表达式脚本；出错代码块原位保留源码并隔离，不牵连同页其余图形

**TikZ 双引擎工作台与离线迁移**（#6、#7、#8、#9、#15、#16）

- 默认提供免安装系统 LaTeX 的「便携引擎」（TikZJax Next 0.4.0，兼容 0.3.0），支持单条绘图指令、完整 `tikzpicture` 环境、中文标注、数学公式、`circuitikz` 电路与 `pgfplots` 折线图
- 内置「资源与迁移」面板，支持自动选择、GitHub Releases（官方源）与自定义 HTTPS 镜像地址下载，支持导出当前或全部版本 ZIP、离线导入与多版本切换
- 可按用户或当前工作区显式切换至「系统 LaTeX」（本机或 Remote SSH 的 TeX Live 2025 XeLaTeX + dvisvgm），支持含 `\documentclass` 的完整文档以及外部 CSV 采样表、子图 `.tex` 与 PNG 图例，按来源笔记目录独立解析与授权

**设置管理、排错定位、外观定制与智能缓存**（#5、#10、#11、#12、#17）

- 在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」支持按渲染类型独立开关、自定义不区分大小写的代码块语言别名（修改后已打开笔记即时生效），并支持按「当前工作区」独立覆盖或一键恢复用户默认
- 支持为 WaveDrom 与 TikZ 分别配置外观（跟随编辑器 / 原始配色 / 浅色 / 深色）和超宽图形布局（横向滚动 / 等比缩小），不反转作者显式指定的笔色，悬停可打开弹窗放大与拖动查看
- 绘图失败时保留源码，实时预览支持「定位错误」直达真实出错行，无需展开即可一键「复制日志」，「重新渲染」仅重试当前出错代码块
- 按来源笔记、配置与外部依赖分区分级缓存，外部文件修改后视口内图形自动热更新，可在设置页查看磁盘/内存占用并清理缓存

**单图复制与通用 Markdown / PDF 导出**（#13、#14、#16）

- 实时预览右键支持「复制图片」「复制 SVG 源码」「复制源码」，弹窗查看支持将单张图另存为 SVG 或 PNG
- 目录导出通用 Markdown 与导出 PDF 自动按实际来源笔记转换图形；使用系统 LaTeX 时导出前集中列出所需文件与程序授权，未授权或失败的图形保留源码且不阻断其余内容导出

### 文档与分发

- 提供展示海报式 `README.md`、覆盖两类渲染与混排场景的 `examples/` 样例库，以及可复现的宣传动图与海报源码（`docs/media-src/`，不打入 VSIX）（#18）
- 采用 MIT 开源许可证，并配置 GitHub Actions CI 与 VS Code Marketplace OIDC 自动发布流程（#16）

> ⚠️ **版本前提**：需配合 [Vsidian 1.18+](https://github.com/ONEGAYI/vsidian/releases)（附加组件公开 API `1.9.0+`）与 VS Code `1.82.3+` 使用；更早的 Vsidian `v1.17.0`（API `1.8.0`）不含配套图形渲染与导出服务。

> ℹ️ **隐私与授权边界**：WaveDrom 与两种 TikZ 引擎均在本机或 Remote SSH 远端主机完成渲染，不向在线服务上传源码；系统 LaTeX 在受限模式下禁用，首次执行外部程序或读取笔记目录外文件需逐项确认，随时可在「Vsidian 设置 → 权限管理」撤销。

<!-- 变更链接 -->
[0.2.1]: https://github.com/ONEGAYI/vsidian-block-renderers/compare/v0.2.0...v0.2.1
[0.1.1]: https://github.com/ONEGAYI/vsidian-block-renderers/compare/v0.1.0...v0.1.1
[0.2.0]: https://github.com/ONEGAYI/vsidian-block-renderers/compare/v0.1.1...v0.2.0
[0.1.0]: https://github.com/ONEGAYI/vsidian-block-renderers/commits/v0.1.0
