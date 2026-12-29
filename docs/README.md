# 项目文档

项目设计、实施记录和评测报告集中在此目录。运行与环境配置从[项目 README](../README.md)开始。

## 推荐阅读顺序

1. [项目 README](../README.md)：产品定位、当前架构、运行和配置。
2. [Python Agent 架构与迁移说明](PYTHON_AGENT_ARCHITECTURE.md)：FastAPI、LangGraph、模块职责和执行约束。
3. [教学质量修复与完整端到端评测](TEACHING_QUALITY_E2E_EVALUATION.md)：最终版本的五组真实模型评测、剩余性能问题及证据边界。

## 产品迭代

[Wade V5 功能优先级、系统缺口与 16 份执行计划](wade-v5/README.md)以 2026-12-29 的工程基线为准，覆盖比赛、学校试点和后续功能。

## 架构与功能设计

| 文档 | 内容 |
|---|---|
| [Python Agent 架构](PYTHON_AGENT_ARCHITECTURE.md) | 当前 Python 后端、Agent 编排、迁移边界与运行方式 |
| [材料学习设计](MATERIAL_LEARNING_DESIGN.md) | 材料上传、辅助阅读、OCR、引用与学习流程；保留提案时的实现背景 |

## Python Agent 评测

| 文档 | 内容 |
|---|---|
| [教学质量完整评测](TEACHING_QUALITY_E2E_EVALUATION.md) | 最新的同版本完整评测与教学保护修复结果 |
| [Python 端到端评测](PYTHON_AGENT_E2E_EVALUATION.md) | 迁移后的首轮验证与当时发现的问题 |
| [Agent 工具评测](AGENT_TOOL_EVALUATION.md) | 真实工具调用、技能权限、阶段限制与路径边界 |

## 历史材料与模型评测

| 文档 | 内容 |
|---|---|
| [材料演示验收](MATERIAL_DEMO_VALIDATION.md) | 合成材料演示、OCR 测量和早期真实导师验证 |
| [通用导师发布评测](GENERAL_TUTOR_RELEASE_EVALUATION.md) | 原 TypeScript 实现的正常与对抗评测 |
| [模型池发布评测](MODEL_POOL_RELEASE_EVALUATION.md) | 原模型池复测及历史基线对照 |
| [阅读答案保护评测](READING_ANSWER_GUARD_EVALUATION.md) | 原 TypeScript 实现的阅读答案泄漏场景与定向修复 |

## 接手资料与早期重构记录

以下文档保留项目早期状态与 TypeScript 服务端重构背景。当前实现以项目 README 和 Python Agent 架构说明为准。

| 文档 | 内容 |
|---|---|
| [开发起步指引](DEV_START_HERE.md) | 早期开发阅读顺序和工作安排 |
| [项目扫描报告](PROJECT_SCAN_REPORT.md) | 早期代码与外部研究资料清单 |
| [服务端重构设计](superpowers/specs/2026-12-11-agent-server-mvp-design.md) | 2026-12-11 的设计规格与验收标准 |
| [服务端重构实施计划](superpowers/plans/2026-12-11-agent-server-mvp.md) | 对应设计的实施步骤 |
| [服务端重构实施记录](superpowers/reports/2026-12-11-agent-server-mvp-progress.md) | 实施进展与当时的评测结果 |

早期模型探测原始记录：[模型探测](superpowers/reports/2026-12-11-model-probe.json)、[快速模型探测](superpowers/reports/2026-12-11-fast-model-probe.json)。
