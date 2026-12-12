# R00 · WaveDrom 与便携 TikZ 离线验证

2026-12-12 · [#2](https://github.com/ONEGAYI/vsidian-block-renderers/issues/2) · [首版基线](../specs/block-renderers.md#3-围栏引擎与兼容性) · [离线分发决策](../adr/0002-tikz-engines-and-distribution.md)

- **WaveDrom 选 3.11.1**。默认皮肤和浏览器脚本共 102,189 B，时序、寄存器、逻辑电路均能离线画出。R02 的选型前置已满足，真实接入还依赖 V10。
- **TikZ 验证选 @rod2ik/tikzjax 1.6.0 的单文件 Worker**。数学、宏和箭头实测通过；原版加载器不能直接用。原生中文编译失败，显式声明两个汉字并加载本地字体后可读。
- **暂不允许发布这套 TikZ 资源**。缺完整授权材料和匹配的源文件；也未证明通用中文、任意笔记输入的资源隔离。下文列出 R05/R06 继续前要解决的问题。
- **后续选型优先验证 TikZJax Next**。下文的离线对照可直接处理两段中文混排，无须逐字编写导言；未命中的文件走结构化错误。资源再分发仍需核查。

## 本机复现

Windows 11 25H2（26200）、Node 24.20.0、npm 11.6.4、Playwright 1.62.1 / Chromium Headless Shell 151.0.7922.34。仓库根目录执行：

~~~powershell
cd probes/portable
npm ci --ignore-scripts --no-audit --no-fund
npx playwright install chromium --only-shell
New-Item -ItemType Directory -Force out | Out-Null
npm test *>out/test.log
"EXIT=$LASTEXITCODE" >>out/test.log
Get-Content out/test.log
~~~

依赖和浏览器只在准备期下载；本机已有匹配的 Chromium，跳过了浏览器安装。断网后在探针目录运行最后四行。测试约 12 秒，含等待原版入口失败的 10 秒。结果为 **9 项通过**：1 项离线加载、6 项渲染和 2 项预期失败对照。检查以下产物：

- [输入样例](../../probes/portable/probe.html)全部内联，使用固定数据，不读笔记。不要直接双击 HTML，须由[探针](../../probes/portable/probe.mjs)装配响应头和资源。
- `out/page.jpg` 为实绘预览；`out/report.json` 记录请求、字体、Worker、错误、标签与深色像素；`out/console.log` 含中文错误；`out/inventory.json` 逐项列出文件、字节和访问记录；`out/bundle.json` 是探针入口打包依赖。原版对照在 `out/stock/`。这些本地文件不提交。
- 复用 [Vsidian aa19c02 的编辑器 CSP](https://github.com/ONEGAYI/vsidian/blob/aa19c02db826223242c4e7cad9d881e78a87ab0d/src/host/editorCsp.ts)，资源域代入 `https://resources.invalid`，文档另域。Chromium 离线、新建上下文、禁止 Service Worker；先确认未拦截的空请求返回 `ERR_INTERNET_DISCONNECTED`，再只从磁盘响应白名单，其余拒绝。主路径加载 17 项、1 个 Blob Worker，拒绝 0、页面脚本错误 0。这里验证的是目标 CSP 下的真实浏览器绘制；未安装 VSIX，未验证 VS Code 资源桥、组件 API 或导出。

## 绘图和失败证据

[契约测试](../../probes/portable/probe.test.mjs)在字体就绪后截取 SVG，统计 RGB 和小于 480 的像素并核对标签；排除损坏图标。下列像素数为本机 2 倍采样值，跨平台不作逐像素相等断言。另目检页面确认字形、上标、箭头和连线。

| 样例 | 观察 | 深色像素 |
| --- | --- | ---: |
| timing · `clk`、`data` | 时钟、交叉阴影及 A/B 两段总线可见 | 4,490 |
| register · 16 bit | DATA[7:0]、MODE[14:8]、EN[15] 边界及名称清晰 | 6,787 |
| logic · `Y = (A & B) \| C` | 与、或两级，A/B/C 到 Y 连线完整 | 1,521 |
| math · `$x^2+1$` | 正确上标，未出现缺字框 | 310 |
| macro · `\newcommand{\port}[1]{\textbf{#1}}` | 粗体 IN、OUT 节点，`arrows.meta` 的 Stealth 箭头 | 1,280 |
| 原生 `\node[draw] {中文};` | `inputenc Error`，U+4E2D 未定义，`input.dvi` 未生成 | — |
| 相同节点，加中文导言 | 同一 Worker 在上例失败后仍绘出“中文”，加载两个本地 WOFF2 分片 | 508 |

**同页样式**：首次混排虽生成 SVG，数学与宏却都是方框，TeX 字体请求为零。[默认皮肤](https://github.com/wavedrom/wavedrom/blob/a134dbe735c280a4798bbb7d86ca44eaf68cfb84/skins/default.js)的全局 `text` 规则覆盖了图内字体。将各 WaveDrom 图放入独立 Shadow Root 后，4 个 Computer Modern 字体均加载。此版 DVI 输出用私用区码点，测试只还原已知样例的 ASCII 标签；复制或导出时不能丢字体。R02 应在挂载前隔离样式。

**脚本入口**：WaveDrom 只向 [RenderWaveForm](https://github.com/wavedrom/wavedrom/blob/a134dbe735c280a4798bbb7d86ca44eaf68cfb84/lib/render-wave-form.js) 传数据对象，不使用 [含 new Function 的求值路径](https://github.com/wavedrom/wavedrom/blob/a134dbe735c280a4798bbb7d86ca44eaf68cfb84/lib/eva-source.js)。宽松数据解析及拒绝表达式留给 R03。

**Worker 对照**：[上游 blob 模式](https://rod2ik.github.io/tikzjax/api-reference/#workermode)取到 `run-tex.js` 后，[threads 1.7.0](https://github.com/andywer/threads.js/blob/v1.7.0/src/master/implementation.browser.ts#L38-L42) 又包装成 `importScripts(blob:…)`，报 `Failed to execute 'importScripts'`，未请求 WASM，四个 TikZ 样例均为损坏图标。[VS Code 的 Worker 限制](https://code.visualstudio.com/api/extension-guides/webview#using-web-workers)也排除了这条路线。[探针入口](../../probes/portable/single-worker.js)直接用未改动的 [run-tex.js](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/src/run-tex.js) 建原生 Blob Worker，再由 `threads.spawn` 调用 `load` 和 `texify`，不需 JS eval 或放开脚本源。

## 候选文件、体积和分发条件

以 [npm 锁文件](../../probes/portable/package-lock.json)和本次实取内容为准，单位为磁盘字节（`.gz` 未展开）。六张图合计 **3,866,791 B**，含 44,922 B 探针入口，不含网页、许可、配套源码和未访问的宏包或字体。不是可发布 ZIP 的大小。

引擎日志为 e-TeX 3.141592653-2.6，预载 latex 格式日期 2026-07-17，LaTeX2e 2025-11-01、L3 2026-01-19。运行时由 Worker 解压原始 gzip 字节，不依赖系统 LaTeX；资源桥不能先做 HTTP 解压。字体依赖本地 CSS 及 WOFF2。

| 来源和文件 | B | 分发前必须满足 |
| --- | ---: | --- |
| [wavedrom 3.11.1](https://github.com/wavedrom/wavedrom/tree/a134dbe735c280a4798bbb7d86ca44eaf68cfb84) · `wavedrom.min.js`、`skins/default.js` | 58,780 + 43,409 | [MIT](https://github.com/wavedrom/wavedrom/blob/a134dbe735c280a4798bbb7d86ca44eaf68cfb84/LICENSE)：保留版权及许可全文。按同包未压缩脚本模块清单，一并保留 bit-field 1.12.0、logidrom 1.3.0、onml 2.5.0、tspan 0.4.0 的 MIT 声明。 |
| [@rod2ik/tikzjax 1.6.0](https://github.com/rod2ik/tikzjax/tree/8228128a03112efd735309bdaa292cca5a3500df) · `dist/run-tex.js` | 526,318 | [包声明 GPL-3.0+](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/package.json)；交付 [GPLv3](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/LICENSE)、版权、修改说明及匹配的完整对应源码与构建脚本。保留 `run-tex.js.LICENSE.txt` 及嵌入依赖的许可、免责等条款。DVI 依赖见下。 |
| 同包 `tex.wasm.gz`、`core.dump.gz` | 121,173 + 2,777,702 | [web2js 构建链](https://rod2ik.github.io/tikzjax/development/web2js-integration/)的[生成器声明 GPL-3.0](https://github.com/rod2ik/web2js/blob/main/package.json)不能代替输出文件许可。查齐匹配的引擎源、格式快照内 LaTeX/PGF 等版本与各自授权。解压后分别 526,378 和 163,840,000 B，勿按下载量估算 Worker 内存。 |
| 同包 `tex_files/l3backend-dvips.def.gz` | 6,318 | 文件头：LaTeX Project，2025-10-09，[LPPL 1.3c+](https://www.latex-project.org/lppl/lppl-1-3c/)。明示 l3backend 整套文件须一起分发；本包只带其中一个后端文件。 |
| 同目录 `pgflibraryarrows.meta.code.tex.gz`、`tikzlibraryarrows.meta.code.tex.gz` | 7,681 + 48 | 前者文件头允许 LPPL 或 GPL，保留 Till Tantau 版权并核对匹配的 [PGF](https://ctan.org/pkg/pgf) 许可与完整性要求。后者是[上游单行转接](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/tikzlibraryarrows.meta.code.tex)，无独立许可头，按同包审查。 |
| 同包 `fonts.min.css`；`fonts/{cmmi10,cmr7,cmr10,cmbx10}.woff2` | 10,518；13,452 + 11,020 + 10,796 + 10,640 | CSS 按同包审查。[字体生成脚本](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/installFonts.mjs)从 BaKoMa OTF 转换；[BaKoMa 条款](https://mirrors.ctan.org/fonts/cm/ps-type1/bakoma/LICENCE)要求修改版附原址、作者、版权及许可，条文列举 Type 1 / TrueType，仍需确认 OTF 来源与转换授权。 |
| [@fontsource-variable/noto-sans-sc 5.3.2](https://www.npmjs.com/package/@fontsource-variable/noto-sans-sc/v/5.3.2) · `index.css`、`files/noto-sans-sc-{118,119}-wght-normal.woff2` | 101,698 + 45,992 + 76,324 | 包附 OFL-1.1；保留包内声明和[原字体版权及许可](https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt)，字体不单卖，修改遵守保留名称要求。两片仅为样例实取，完整 CSS 与 101 片合计 4,602,242 B。 |
| `out/single.js` · 本地 esbuild 0.28.2 生成 | 44,922 | 仅探针使用。若复用，依 `bundle.json` 保留 threads 1.7.0、ms 2.1.3、debug 4.4.3、observable-fns 0.6.1、is-observable 2.1.0 的 MIT 声明。 |

原版对照另取 `tikzjax.min.js`（89,200 B）、`assets/broken-image.svg`（1,143 B），不含探针入口。二者按上游包审查，不进入所选组合。全部探针只记录候选，不在仓库复制上游产物。

## 备选：TikZJax Next 的独立 Worker

[上游固定提交 2ad35893](https://github.com/JackVinati/tikzjax-next/tree/2ad35893a16683062f6baf199a53b565e2cda6cc) 含引擎源、构建锁定输入、快照和 [NOTICE](https://github.com/JackVinati/tikzjax-next/blob/2ad35893a16683062f6baf199a53b565e2cda6cc/NOTICE)。本次只构建其 Worker、数据和字体样式，不加载 Obsidian、插件入口或笔记。源码和运行时不随探针提交。

在同一离线 Chromium 与编辑器 CSP 下直接使用上游字体样式时，SVG 已经出现中文和连线，但数学为方框，控制台记录 155 次字体策略拒绝。将样式内的 WOFF2 数据拆成资源域文件后，策略不变，加载 cmmi10、cmr10、cmr7，无额外请求和页面错误。Worker 为 504,676 B，启动负载的 JSON 为 4,098,429 B、264 份 TeX 文件。

![离线渲染的采样幅度、数学标注和信号输出，下面是失败后恢复绘制的宏样例](../../probes/portable/next-preview.jpg)

两个节点用不同汉字，不注入逐字声明。中间一例引用不存在的测试文件，得到 `missing-file`，同一 Worker 随后正常画出宏和上标。这里中文取自当前系统字形；脱机机缺少中文字体、导出后字形携带、恶意输入隔离仍须单独验证。实测只证明所列样例。

**复验**：按上文准备本探针环境。另在隔离目录取得上述精确提交，审阅其构建入口，在该目录用 `npm ci --ignore-scripts` 准备锁版构建依赖。回到 `probes/portable`，将 `TIKZ_NEXT_SOURCE` 设为该源码根的绝对路径，再运行 `node --test next.test.mjs`。未指定路径则显式跳过；[契约](../../probes/portable/next.test.mjs)对照[实际绘制](../../probes/portable/next.mjs)，输出 `out/next/report.json` 与 `page.jpg`。

**下游边界**：此组合替换了原 DVI 转换器，也提供了 Unicode 桥和来源清单，但实取的 `l3backend-dvips.def.gz`（2026-12-02）仍明确要求 l3kernel 整套分发。需在批准发行物之前补齐对应完整来源并核对 GPL、LPPL、字体及实际分发清单，不能只复制这 264 个运行文件。优先在 R05/R06 验证该组合，不据此上传第三方二进制。

## 原组合影响下游的三个阻塞

1. **R05 资源发行**：补齐 l3backend 整套及可重建源清单。[上游脚本](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/genTexFiles.js)按构建机 `kpsewhich` 结果取包，不保证同版本全套。另有 @rod2ik/dvi2html 0.0.7-beta7 [包声明 GPL-3.0](https://github.com/rod2ik/dvi2html/blob/5c7ee7365f9f94feea772e2ac48d97479049cfec/package.json)，但 [LICENSE 为 MIT](https://github.com/rod2ik/dvi2html/blob/5c7ee7365f9f94feea772e2ac48d97479049cfec/LICENSE)。取得上游澄清或换成授权可追溯的转换器，连同快照及字体复核后再批准资源清单。不能直接把 npm 包改名发到 Releases。
2. **R05 笔记隔离**：[上游文件读取](https://github.com/rod2ik/tikzjax/blob/8228128a03112efd735309bdaa292cca5a3500df/src/library.js#L112-L116)在宏包缺失后尝试 `fetch(filename)`。测试路由白名单不是扩展的权限边界。真实接入应只允许读取核准资源，移除任意路径回退，净化 SVG 后才可挂载；不可照搬固定样例的 HTML 解析。
3. **R06 中文基线**：导言只为 U+4E2D 和 U+6587 声明字符，固定 10 pt 字宽，以 DVI 坐标输出 SVG 文本。还需验证其他汉字、标点、字号、混排、变换及离线导出。若无法满足，另测 [SwiftLaTeX 的 XeTeX WASM](https://github.com/SwiftLaTeX/SwiftLaTeX/blob/master/README.md) 配本地 CJK 字体，重验依赖闭包、输出转换与授权；本次未测此组合。系统引擎只由用户显式切换。
