# Vsidian Block Renderers

在 Vsidian 中扩展声明式代码块渲染的独立 VSCode 附加组件。先读 [CONTEXT.md](CONTEXT.md)、相关 [ADR](docs/adr/) 和[产品规格](docs/specs/block-renderers.md)。

## Agent skills

### Issue tracker

使用 GitHub Issues 和 `gh`。本项目任务归 `ONEGAYI/vsidian-block-renderers`，平台能力归 `ONEGAYI/vsidian`。遵循[跟踪约定](docs/agents/issue-tracker.md)。[实施拆分](docs/specs/implementation.md)中的本地编号不是已发布的 Issue。

### Domain docs

采用单一上下文。术语、取舍与可验证行为分别落在根目录 `CONTEXT.md`、`docs/adr/` 与 `docs/specs/`，见[领域文档约定](docs/agents/domain.md)。

## 工程边界

- 本文件为通用规则唯一来源。中文撰写文档、提交和 PR；提交使用“类型: 简述”及说明变更与原因的正文。
- 只通过 Vsidian 公开 API 接入；通用能力缺口优先在本体解决。组件不依赖本体私有路径、DOM、测试钩子或未公开协议。
- 代码块的真实来源笔记决定路径和权限。不得把源码发给在线渲染服务，不从笔记或工作区设置接受外部程序路径。
- 用户设置进入 Vsidian 自有设置页，用户界面中英文同步。新增可执行行为先写失败契约测试再实现；图形交互检查真实绘制结果，不能只断言节点存在。
- Windows 实装测试统一走 `test/vscode.mjs` 的 `launchInstalled`。由它先将测试脚本送到独立窗口站和桌面，再安装、启动 VS Code。隔离失败就停止，不在用户桌面直接启动 Electron。普通浏览器测试使用无头模式。
- 保留他人修改；未获授权不发布 Issue、不推送、不合并。代码变更获推送授权后走 PR；长测试和构建首次运行即记录日志和退出码。
