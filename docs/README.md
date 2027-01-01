# 项目文档

子潇先读[当前版本交接](ZIXIAO_HANDOFF.md)，了解 P3.1 基线、回归命令和 P3.2 任务。

新同学先读[开发交接手册](DEVELOPER_HANDOFF.md)，从双窗口阅读与课堂作业走查开始，再按模块查当前功能、数据规则和待办。运行与环境配置见[项目 README](../README.md)。

## 目录分类

| 目录 | 查找内容 |
|---|---|
| [product](<product/PRD and evaluation.md>) | Wade 产品决策、优先级、试点与验收指标 |
| [wade-v5](wade-v5/README.md) | 与在线原型对照的开发路线和各模块执行计划 |
| [architecture](architecture/PYTHON_AGENT_ARCHITECTURE.md) | 当前服务架构、材料学习流程 |
| [operations](operations/HONG_KONG_DEPLOYMENT.md) | 香港演示环境的部署与运维 |
| [evaluations](evaluations/TEACHING_QUALITY_E2E_EVALUATION.md) | 按评测对象保存的验收记录与历史基线 |
| [archive](archive/DEV_START_HERE.md) 与 [superpowers](superpowers/specs/2026-12-11-agent-server-mvp-design.md) | 早期项目扫描、服务端设计、实施历史与实验数据 |

本机导出的视觉预览位于 `prototypes/`，由 Git 忽略。在线交互参照见 [Wade V5](https://www.perplexity.ai/computer/a/d981b063-514e-4341-b295-e8a01c3ce76c)。

## 推荐阅读顺序

1. [项目 README](../README.md)：产品定位、当前架构、运行和配置。
2. [Python Agent 架构与迁移说明](architecture/PYTHON_AGENT_ARCHITECTURE.md)：FastAPI、LangGraph、模块职责和执行约束。
3. [教学质量修复与完整端到端评测](evaluations/TEACHING_QUALITY_E2E_EVALUATION.md)：最终版本的五组真实模型评测、剩余性能问题及证据边界。

## 产品迭代

[Wade V9 界面对齐方案](product/wade-v9-ui-alignment.md) · [39 个路由与 170 个页面状态](product/wade-v9-ui-inventory.md) · [首批实施清单](superpowers/plans/2027-01-01-wade-v9-ui.md) · [P0 界面验收与三栏对照](evaluations/WADE_V9_UI_P0.md) · [P1 实施清单](superpowers/plans/2027-01-01-wade-v9-ui-p1.md) · [P1 十个模块验收与三栏对照](evaluations/WADE_V9_UI_P1.md) · [P2 实施清单](superpowers/plans/2027-01-01-wade-v9-ui-p2.md) · [P2 六个模块验收与三栏对照](evaluations/WADE_V9_UI_P2.md)

[P0–P2 界面复查](evaluations/WADE_V9_UI_REAUDIT.md) · [318 条画面与组件差异](product/wade-v9-ui-reaudit-index.md) · [P3 界面优化实施计划](superpowers/plans/2027-01-02-wade-v9-ui-p3.md) · [P3.0 家校沟通与阅读提示验收](evaluations/WADE_V9_UI_P3_0.md) · [P3.1 五个模块验收](evaluations/WADE_V9_UI_P3_1.md)

[P0 A–E 联调与 G01–G13 整体验收](evaluations/WADE_V9_ACCEPTANCE.md) · [Wade V9 总计划](superpowers/plans/2027-01-01-wade-v9.md) · [阶段 A 演示验收](evaluations/WADE_V9_DEMO.md) · [阶段 B 试点安全验收](evaluations/WADE_V9_SAFETY.md) · [阶段 C 学习验收](evaluations/WADE_V9_LEARNING.md) · [阶段 D 三端与六周演练](evaluations/WADE_V9_PILOT.md) · [阶段 E 教学扩展验收](evaluations/WADE_V9_EXTENSIONS.md) · [容量与扩容条件](operations/PILOT_SCALE.md) · [题库校审](evaluations/WADE_V9_CONTENT.md) · [试点数据操作与恢复](operations/PILOT_DATA.md)

[Wade V9 演示版工程验收](evaluations/WADE_V9_DEMO.md)记录 A01–A06 实现、九项检查、双窗口计时、回退构建和待签认事项。

[Wade V9 分阶段开发计划](superpowers/plans/2027-01-01-wade-v9.md)记录比赛演示、试点安全、跨篇学习、三端评估与教学扩展的原优先级及本轮实施结果，包含 33 项任务和 13 条验收标准。

[Wade V9 与现有系统的架构及功能差距](product/wade-v9-gap-analysis.md)对照 2027-01-01 的三端原型与仓库实现，列出跨篇帮助、课堂材料、数据留存及试点验收的关键差异。

[Wade V5 功能优先级、系统缺口与 16 份执行计划](wade-v5/README.md)以 2026-12-29 的工程基线为准，覆盖比赛、学校试点和后续功能。

## 架构与功能设计

| 文档 | 内容 |
|---|---|
| [Python Agent 架构](architecture/PYTHON_AGENT_ARCHITECTURE.md) | 当前 Python 后端、Agent 编排、迁移边界与运行方式 |
| [材料学习设计](architecture/MATERIAL_LEARNING_DESIGN.md) | 材料上传、辅助阅读、OCR、引用与学习流程；保留提案时的实现背景 |

## Python Agent 评测

| 文档 | 内容 |
|---|---|
| [教学质量完整评测](evaluations/TEACHING_QUALITY_E2E_EVALUATION.md) | 最新的同版本完整评测与教学保护修复结果 |
| [Python 端到端评测](evaluations/PYTHON_AGENT_E2E_EVALUATION.md) | 迁移后的首轮验证与当时发现的问题 |
| [Agent 工具评测](evaluations/AGENT_TOOL_EVALUATION.md) | 真实工具调用、技能权限、阶段限制与路径边界 |

## 历史材料与模型评测

| 文档 | 内容 |
|---|---|
| [材料演示验收](evaluations/MATERIAL_DEMO_VALIDATION.md) | 合成材料演示、OCR 测量和早期真实导师验证 |
| [通用导师发布评测](evaluations/GENERAL_TUTOR_RELEASE_EVALUATION.md) | 原 TypeScript 实现的正常与对抗评测 |
| [模型池发布评测](evaluations/MODEL_POOL_RELEASE_EVALUATION.md) | 原模型池复测及历史基线对照 |
| [阅读答案保护评测](evaluations/READING_ANSWER_GUARD_EVALUATION.md) | 原 TypeScript 实现的阅读答案泄漏场景与定向修复 |

## 接手资料与早期重构记录

以下文档保留项目早期状态与 TypeScript 服务端重构背景。当前实现以项目 README 和 Python Agent 架构说明为准。

| 文档 | 内容 |
|---|---|
| [开发起步指引](archive/DEV_START_HERE.md) | 早期开发阅读顺序和工作安排 |
| [项目扫描报告](archive/PROJECT_SCAN_REPORT.md) | 早期代码与外部研究资料清单 |
| [服务端重构设计](superpowers/specs/2026-12-11-agent-server-mvp-design.md) | 2026-12-11 的设计规格与验收标准 |
| [服务端重构实施计划](superpowers/plans/2026-12-11-agent-server-mvp.md) | 对应设计的实施步骤 |
| [服务端重构实施记录](superpowers/reports/2026-12-11-agent-server-mvp-progress.md) | 实施进展与当时的评测结果 |

早期模型探测原始记录：[模型探测](superpowers/reports/2026-12-11-model-probe.json)、[快速模型探测](superpowers/reports/2026-12-11-fast-model-probe.json)。
