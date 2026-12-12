# Vsidian Block Renderers

Vsidian 的代码块渲染附加组件。首批面向 **TikZ** 科研绘图与 **WaveDrom** 数字时序图、寄存器位域图和逻辑电路图。

**当前阶段**：规格与实施规划。尚无可安装版本。计划以独立 VSIX 分发，扩展 ID 为 `ONEGAYI.vsidian-block-renderers`。

在实时预览中，进入围栏编辑源码，离开后再看到图形。WaveDrom 随包提供，TikZ 可选便携运行包或系统 LaTeX。图形在本地或对应远程宿主渲染，笔记源码不发给在线绘图服务。

## 从哪里开始

- 想看首版支持什么、缺少资源怎么办：[产品规格与验收样例](docs/specs/block-renderers.md)。
- 想了解为什么只装一个组件、TikZ 为什么有两种引擎：[术语与架构决策](CONTEXT.md)。
- 准备参与开发：[双仓任务与依赖](docs/specs/implementation.md) · [GitHub Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues)。
- 需要复用资源、权限、设置或导出能力：通用 API 归 [Vsidian 本体](https://github.com/ONEGAYI/vsidian)；本仓库只描述消费需求。
