# Vsidian Block Renderers

在 [Vsidian](https://github.com/ONEGAYI/vsidian) 里用 Markdown 围栏画 [时序图](examples/wavedrom/timing.md)、[寄存器位域图](examples/wavedrom/register.md)和[逻辑电路图](examples/wavedrom/logic.md)。WaveDrom 随包可用，不把源码发往在线服务。

打开[时序图样例](examples/wavedrom/timing.md)，或把以下内容贴入笔记：

```wavedrom
{"signal":[{"name":"clk","wave":"P..."},{"name":"data","wave":"x34x","data":["A","B"]}]}
```

在实时预览中悬停图形，点「编辑源码」。把 `B` 改成 `C`，离开围栏即可看到新波形。阅读、嵌入和悬停引用也能显示图形。在「Vsidian 设置 → 附加组件」停用本组件可恢复普通代码块。

每块选择一种数据：时序图用 `signal`，寄存器用 `reg`，逻辑电路用 `assign`。两种围栏标识 `wavedrom` 和 `wavejson` 都接受严格 JSON 和 JSON5（单引号、无引号键名、注释、尾逗号）。函数、调用和表达式不会执行，出错的块保留源码。

**开发版 0.1.0**：随包提供 WaveDrom 3.11.1。围栏标识忽略大小写，别名需要含 V10 的本体开发版。扩展 ID 为 `ONEGAYI.vsidian-block-renderers`，尚未正式发布。

## 本地构建

使用 Node 24、npm 11 和已加入 PATH 的 `vsce`（本次使用 3.9.1）。本机没有 Playwright 对应浏览器时，在安装依赖后运行 `npx playwright install chromium --only-shell`。

```powershell
npm ci --ignore-scripts --registry=https://registry.npmjs.org/
npm test
npm run package
```

产物为 `dist/block-renderers.vsix`。先安装匹配的 Vsidian，再安装组件；隔离实装测试见 [R02 编辑与引用](docs/research/r02.md)和 [R03 三类图与错误隔离](docs/research/r03.md)。

## 换一个围栏标识

在「Vsidian 设置 → 第三方组件 → Vsidian Block Renderers」展开 WaveDrom，输入 `Clock` 并按回车。已打开笔记里的 `clock` 围栏会随即改为波形。点别名旁的 × 可以移除它，主标识 `wavedrom` 始终保留。开关只控制是否出图，关闭后仍能编辑别名。

需要只改当前项目时，先切到「当前工作区」。开关和别名可分别恢复继承。TikZ 现阶段可以预设开关和别名，尚未提供绘图引擎。详见 [R04 设置与实装验证](docs/research/r04.md)。

## 从哪里开始

- 想看首版支持什么、缺少资源怎么办：[产品规格与验收样例](docs/specs/block-renderers.md)。
- 想了解为什么只装一个组件、TikZ 为什么有两种引擎：[术语与架构决策](CONTEXT.md)。
- 准备参与开发：[双仓任务与依赖](docs/specs/implementation.md) · [GitHub Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues)。
- 需要复用资源、权限、设置或导出能力：参见 [Vsidian 附加组件开发指南](https://github.com/ONEGAYI/vsidian/blob/main/docs/addons/developer-guide.md)。
