# Block Renderers 实施拆分

**状态**：任务拆分已确认，已开票，按依赖实施。计划 ID 链接到实际 Issue。组件任务在本页维护，本体任务与 46 项决策索引见 [Vsidian 联合计划（本轮审阅版）](https://github.com/ONEGAYI/vsidian/blob/aa19c02db826223242c4e7cad9d881e78a87ab0d/docs/specs/batch-2026-12-block-renderers.md)。

[首版规格](block-renderers.md) · [领域与 ADR](../../CONTEXT.md) · [跟踪约定](../agents/issue-tracker.md)

## 交付顺序

先用真实样例确认便携资源能离线交付、原生工具链能受控执行。P1–P3 由本体准备来源、资源、设置服务。P4 以无需外部下载的 WaveDrom 打通首个消费流程，再分别加入便携与系统 TikZ。每项 API 自首次发行即稳定，组件不依赖私有实现。分阶段开发不拆分首个正式版本的双引擎目标。

## 工作单元

`Rxx` 属于本仓库，`Vxx` 属于本体。以 `Blocked by` 列为准，阶段是推荐排期；每个单元同时交付用户可见结果、最小验收样例和失败证据。P0 交付可重现验证记录，不作功能已完成的声明。

| ID | 阶段 | 目标与范围 | Blocked by | 验收与证据 |
| --- | --- | --- | --- | --- |
| [R00](https://github.com/ONEGAYI/vsidian-block-renderers/issues/2) | P0 | 选定便携引擎与 WaveDrom 发行物 | — | 记录候选来源、对应版本、各文件再分发条件、包体、运行依赖和离线结果。在目标页面实测中文、数学、宏、三类 WaveDrom；不达标列出阻塞样例和替代方案。 |
| [R01](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1) | P0 | 验证原生绘图管线与隔离边界 | — | 以完整文档和外部数据验证从源到 SVG 的实际组合、字体与诊断；分别记录本机和远端的授权外读取、外部命令、超时和清场结果。无法约束的路线不得进入自动执行。 |
| [R02](https://github.com/ONEGAYI/vsidian-block-renderers/issues/3) | P4 | 一个附加组件中跑通首张时序图 | [R00](https://github.com/ONEGAYI/vsidian-block-renderers/issues/2)、[V10](https://github.com/ONEGAYI/vsidian/issues/800) | 真实安装后，`wavedrom` 在实时预览、阅读和引用中出图；进入源码不启动渲染，退出后按需呈现。停用恢复普通围栏，内置 Mermaid 不受影响。提交 timing 样例。 |
| [R03](https://github.com/ONEGAYI/vsidian-block-renderers/issues/4) | P4 | 补齐寄存器、逻辑电路与数据语法 | [R02](https://github.com/ONEGAYI/vsidian-block-renderers/issues/3) | register、logic 与 timing 三份样例覆盖严格和宽松数据；函数等可执行表达式被拒绝，坏块不影响同页其他图。 |
| [R04](https://github.com/ONEGAYI/vsidian-block-renderers/issues/5) | P4 | 切换渲染类型、别名和设置作用域 | [R02](https://github.com/ONEGAYI/vsidian-block-renderers/issues/3)、[V09](https://github.com/ONEGAYI/vsidian/issues/799) | 开关不控制展开，停用仍可配置；大小写、增删别名、冲突、热切换和工作区覆盖均有可见结果。WaveDrom 显示已内置；不接管通用语言。 |
| [R05](https://github.com/ONEGAYI/vsidian-block-renderers/issues/6) | P5 | 打通 TikZ 缺包到便携出图 | [R04](https://github.com/ONEGAYI/vsidian-block-renderers/issues/5)、[V06](https://github.com/ONEGAYI/vsidian/issues/797)、[V08](https://github.com/ONEGAYI/vsidian/issues/792) | 点击提示后自动展开并定位，下载或导入后原文档恢复。联网机备齐、脱机机复制、切换兼容版、损坏包和确认移除均实测；不触发后台自动下载。 |
| [R06](https://github.com/ONEGAYI/vsidian-block-renderers/issues/7) | P5 | 便携引擎绘制三类输入和科研样例 | [R05](https://github.com/ONEGAYI/vsidian-block-renderers/issues/6) | basic、chinese 验证裸指令、已有环境、导言区、中文、数学、库和自定义宏；完整文档给出系统引擎入口而非自动切换。 |
| [R07](https://github.com/ONEGAYI/vsidian-block-renderers/issues/8) | P6 | 显式切换到系统引擎并绘制完整文档 | [R01](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1)、[R06](https://github.com/ONEGAYI/vsidian-block-renderers/issues/7)、[V11](https://github.com/ONEGAYI/vsidian/issues/801)、[V12](https://github.com/ONEGAYI/vsidian/issues/802) | 两组依赖互斥，未选方案不报警；逐项识别、取消、手填、保存和复查行为符合规格。普通片段与完整文档分别验证，导言区互不覆盖，记录 circuitikz、pgfplots 实际结果。 |
| [R08](https://github.com/ONEGAYI/vsidian-block-renderers/issues/9) | P6 | 授权读取真实来源的外部依赖 | [R07](https://github.com/ONEGAYI/vsidian-block-renderers/issues/8)、[V13](https://github.com/ONEGAYI/vsidian/issues/803) | external-data 覆盖同目录、上级目录、绝对路径、单文件、引用 B 和 SSH。未授权保留源码；授权后出图；无来源、越界、撤权与断连不能借用已有结果。 |
| [R09](https://github.com/ONEGAYI/vsidian-block-renderers/issues/11) | P7 | 失败时保留源码并准确定位错误 | [R03](https://github.com/ONEGAYI/vsidian-block-renderers/issues/4)、[R07](https://github.com/ONEGAYI/vsidian-block-renderers/issues/8) | 两类语法及两条 TikZ 路线显示短错误、可展开日志和重新渲染；包装偏移映射正确，外部或导言错误不跳错行，邻图继续可用。 |
| [R10](https://github.com/ONEGAYI/vsidian-block-renderers/issues/12) | P7 | 复用结果并对真实依赖自动失效 | [R08](https://github.com/ONEGAYI/vsidian-block-renderers/issues/9)、[V14](https://github.com/ONEGAYI/vsidian/issues/804) | 重开命中磁盘缓存，清理不卸载资源；同码不同来源不串图。改动依赖只刷新关联可见图，屏外推迟、编辑中不编译，撤权或迟到响应不回显旧图。 |
| [R11](https://github.com/ONEGAYI/vsidian-block-renderers/issues/10) | P7 | 让原稿配色与超宽波形都可读 | [R03](https://github.com/ONEGAYI/vsidian-block-renderers/issues/4)、[R06](https://github.com/ONEGAYI/vsidian-block-renderers/issues/7) | 每种类型独立设置四档外观与两档宽度；明暗切换保留显式颜色，正文长波形横滚，TikZ 等比例缩小，弹窗可查看完整图。 |
| [R12](https://github.com/ONEGAYI/vsidian-block-renderers/issues/13) | P8 | 实际消费公共单图操作和 Markdown 目录转换 | [R10](https://github.com/ONEGAYI/vsidian-block-renderers/issues/12)、[R11](https://github.com/ONEGAYI/vsidian-block-renderers/issues/10)、[V15](https://github.com/ONEGAYI/vsidian/issues/805)、[V17](https://github.com/ONEGAYI/vsidian/issues/807) | 两类图与 Mermaid 同页分别复制图片、SVG、围栏并导出 SVG/PNG。目录转换按设置出图，拒绝或失败保留原围栏和警告，单篇保持既有语义。 |
| [R13](https://github.com/ONEGAYI/vsidian-block-renderers/issues/14) | P8 | PDF 中保留真实来源的图形 | [R10](https://github.com/ONEGAYI/vsidian-block-renderers/issues/12)、[R11](https://github.com/ONEGAYI/vsidian-block-renderers/issues/10)、[V18](https://github.com/ONEGAYI/vsidian/issues/808) | 在包含嵌入的 mixed 样例上检查 PDF 本身，覆盖选区、未保存改动、部分授权、批量与合并；无权限图以源码保留，其他图成功。 |
| [R14](https://github.com/ONEGAYI/vsidian-block-renderers/issues/15) | P9 | 双引擎首版联合验收 | [R09](https://github.com/ONEGAYI/vsidian-block-renderers/issues/11)、[R12](https://github.com/ONEGAYI/vsidian-block-renderers/issues/13)、[R13](https://github.com/ONEGAYI/vsidian-block-renderers/issues/14) | 用实际 VSIX、干净配置、升级副本与脱机副本验证规格第 7 节全部样例。记录系统、宿主、本体/API 与组件版本、截图或产物、未验组合及原因；交回本体 V19。 |

## 交接规则

- [R14 联合验证记录](../research/r14.md)列出交给 [V19](https://github.com/ONEGAYI/vsidian/issues/809) 的实装组合、逐例结果与复验命令。
- 本体先给出公开调用面与可消费的构建，组件用真实样例验证；如接口缺失，回填相应 V 任务，不在组件里复制平台服务。
- 变更按契约测试、最小实现、实际消费验证推进。出现兼容缺口时记录受影响的引擎、输入和范围，不把一种引擎的成功当作另一种的结果。
- 合并与发布另行授权。资源发行先核对许可及文件清单；双引擎、离线迁移、授权、诊断和导出未满足前不得宣称正式交付。
