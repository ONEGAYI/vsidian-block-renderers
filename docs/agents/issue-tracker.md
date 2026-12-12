# 任务跟踪：GitHub Issues

使用 [ONEGAYI/vsidian-block-renderers 的 Issues](https://github.com/ONEGAYI/vsidian-block-renderers/issues)，读写均用 `gh`。在本仓库由 `origin` 定位；跨目录显式指定 `-R ONEGAYI/vsidian-block-renderers`。标题、正文和评论默认中文。

## 读取与发布

- 列表：`gh issue list --state open --json number,title,labels,assignees`。
- 详情：`gh issue view <编号> --comments --json number,title,body,labels,assignees,comments`。编号也可能对应 PR，先辨认类型。
- 搜索同一目标和相同任务编号，避免重复开票。获授权后再发布：`gh issue create --title "类型: 简述" --body-file <UTF-8正文文件>`。多行正文使用真实换行。
- 更新：`gh issue comment <编号> --body-file <UTF-8正文文件>`；查看已有标签用 `gh label list`，调整标签用 `gh issue edit <编号> --add-label <标签>`。
- 交付时附验证结果、已知限制和关联 PR；满足验收并获关闭授权后用 `gh issue close <编号> --comment "交付与验证摘要"`。不因子任务完成自动关闭总览。
- PR 用于代码审查，不作为外部需求分诊入口。创建仓库、推送、开票、合并是不同授权。

## 两个仓库如何分工

[组件规格](../specs/block-renderers.md)与[实施拆分](../specs/implementation.md)保留决策和验收口径。任务编号 `Rxx` 是组件工作单元，`Vxx` 是本体工作单元，都不是 GitHub 编号。

- 引擎、UI 组合、渲染调度、案例与组件验收在此仓库。通用服务、稳定契约、图片与 Jieba 迁移、公共图形交互在 [ONEGAYI/vsidian](https://github.com/ONEGAYI/vsidian/issues)，跨仓操作显式指定 `-R ONEGAYI/vsidian`。
- 票面保留任务 ID、用户结果、`Blocked by:`、验收条件和验证入口。跨仓引用用 `ONEGAYI/仓库名#编号`；依赖能用 GitHub 原生关系时同步登记，否则保留正文关系。未发布前使用任务 ID，不虚构票号。
- 上游交付和下游消费分别验证。只有阻塞已解除且验收明确的任务才可认领。
