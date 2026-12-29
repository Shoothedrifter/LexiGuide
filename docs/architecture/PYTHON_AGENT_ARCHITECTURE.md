# LexiGuide Python Agent 架构与迁移说明

更新：2026-12-17。

## 1. 项目现状与重构边界

重构前的项目并非没有后端。`server/index.ts`、`server/app.ts` 和 `server/session/service.ts` 已实现 Node.js / TypeScript 服务端：会话状态机、版本检查与幂等回执、文件持久化、模型池、答案保护、材料上传、PDF / OCR、所有者签名 Cookie 和语音代理。React 通过 `/api` 调用这些能力。

原有 tutor 也具备模型驱动的 `load_skill` 工具循环，但编排由自定义 TypeScript 逻辑实现，没有使用 Python Agent 框架。此次重构把 API、会话业务、模型调用、Agent 编排及材料解析迁到 Python；React / TypeScript 前端和现有 HTTP JSON 契约继续使用。

迁移期间保留 `server/`，用于旧实现回归和对照，避免删除当前仍在修改的阅读答案保护代码。默认启动与真实会话评测改为 Python，Python 不通过 HTTP 或子进程调用旧 TypeScript 业务服务。

## 2. 框架选择

| 方案 | 能力与适配判断 | 本项目决策 |
|---|---|---|
| LangGraph + LangChain 模型 / 工具组件 | 明确的状态、节点、条件边和工具循环，可把确定性检查与模型决策放在同一图中 | 采用；直接建 `StateGraph`，精确控制检查、修复次数、调用预算和材料路径 |
| LangChain `create_agent` | 提供模型调用工具的高层 Agent 循环与中间件 | 适合通用任务；本项目直接使用 LangGraph 表达更具体的教学与答案保护规则 |
| OpenAI Agents SDK | Agent、工具、handoff、guardrails、会话与 tracing 组件较完整 | 可实现，但当前需求侧重单个受约束导师的明确流程，没有必须引入的多 Agent handoff |
| Pydantic AI / pydantic-graph | 类型化依赖、输出与 Python 图编排 | 可行；此次选择 LangGraph 的显式状态图和 LangChain 模型适配组合 |

这是针对 LexiGuide 业务约束的工程选择，不是框架性能排名。官方依据：[LangGraph overview](https://docs.langchain.com/oss/python/langgraph/overview)、[LangChain agents](https://docs.langchain.com/oss/python/langchain/agents)、[OpenAI Agents SDK](https://openai.github.io/openai-agents-python/)、[Pydantic graph](https://ai.pydantic.dev/graph/)。

## 3. 目标架构与职责

```mermaid
flowchart TD
    UI[React / TypeScript 前端] -->|现有 /api JSON| API[Python FastAPI]
    API --> SVC[SessionService 事务与访问控制]
    SVC --> GRAPH[LangGraph Tutor]
    GRAPH --> LC[LangChain ChatOpenAI / 模型池]
    GRAPH --> SKILL[只读 load_skill 工具]
    SVC --> STORE[FileSessionStore 原子 JSON + 回执]
    API --> MAT[Python 材料服务]
    MAT --> PARSE[独立解析进程: pypdf / PDFium / Pillow / Tesseract]
    MAT --> EVIDENCE[固定 revision 的页与片段证据]
    EVIDENCE --> GRAPH
    API --> VOICE[Python 语音上游代理]
```

- `backend/lexiguide/app.py`：HTTP 参数与请求头检查、限流、同源材料接口、静态文件、语音代理、客户端断开处理。
- `service.py`：请求摘要、访问权限、版本与重放检查、调用 tutor、统一持久化提交点。
- `state.py`：SRL 阶段、连续正确 / 错误后的难度调整、提示降档、反思顺序和完成记录；模型没有权限直接修改这些状态。
- `store.py`：私密目录、兼容现有 JSON、进程内并发排斥、临时文件写入与原子替换、索引恢复及清理。
- `agent.py` 及 `agent_*.py`：真实 LangGraph 执行图、受限工具、上下文、模型池、格式与阅读答案检查、独立 judge、一次修复和本地兜底。
- `materials.py`：所有者签名、上传去重、解析队列、逐页发布、OCR 审阅、引用定位与删除取消。
- `config.py` / `contracts.py` / `errors.py`：启动配置验证、持久化实体约束、统一错误协议。

Node 仅承担前端工具链、兼容 `npm` 的启动管理和回归 / 评测脚本。实际业务请求由 Python 处理。

## 4. Agent 的执行约束

图在每次 tutor 调用时实际执行，模型可以根据公开的技能目录决定是否调用 `load_skill`，工具结果返回图内后再次生成。工具只读取已登记技能，不具备文件任意读取、命令执行或任意网络访问权限。

普通任务执行路径为：准备上下文 → 模型生成 ↔ 工具执行 → 格式及阅读答案检查 → 独立 judge → 必要时一次修复并重新检查 → 安全输出或本地兜底。工具回合、模型 HTTP 尝试和总时间均有上限。认证、余额等不可恢复错误不会无限换模型。

阅读护栏保留现有未提交修复的规则，包括：尚未回答的问题、结尾感受、同义词与否定表达、搬家动作与目的地，以及学生已经自己回答后可使用的信息。检测到草稿泄露答案时，修复上下文中剔除该草稿。

教学质量独立于答题正确性与泄漏判定。judge 严格返回 `student_answer`、`leaks_answer`、`quality_issue`、`question_check`，质量问题同样进入一次修复。问题证据包含索取信息及旧问题/学生事实索引；服务端校验索引边界并拒绝任何已问或已答证据，不依赖模型的 none 标签。生成、判定、修复共享学生自述、近期问题与按原始行边界编号的 `sourceLines`；错误原文定位及没有匹配成员的事实筛选使用 `ungrounded-source` 分类。`quality_guard.py` 和 `question_memory.py` 在发布前检查个人暗示、已答信息、重复问法及自带答案，非材料兜底只选择通过这些护栏的未用学习方法。完整验证与证据版本见 [教学质量评测记录](../evaluations/TEACHING_QUALITY_E2E_EVALUATION.md)。

模型候选仍受阶段配置、六次 HTTP 尝试和整轮时限约束。当前轮已暂时失败的模型排到该阶段健康候选之后，保留全部原候选；下一轮恢复配置顺序，不跨学生共享学习状态。

材料模式使用单独路径：从选中页与段落构造本地安全问题 → 可选模型选择问题编号 → 验证编号 → 输出对应本地问题。模型自由生成的材料答案不会直接返回学生。`MATERIAL_MODEL_ENABLED=0` 继续是默认值。

未配置密钥时，API 和执行图仍可运行，显式返回模板兜底。健康检查的 `model` 表示已经配置密钥，不保证外部模型当时可用。

## 5. 状态、持久化与重试

业务会话与 LangGraph 单轮工作状态分开管理：

1. `SessionState` 是权威业务状态，包含版本、对话、难度、反思和请求回执，兼容现有 camelCase JSON。
2. 图内状态只在本轮请求中携带上下文、消息、工具结果、预算、判定与修复信息。
3. 图成功返回后，由 `SessionService` 一次性提交新状态及回执；模型错误和提交前取消不会增加业务版本。
4. 已开始的原子写入会完成，客户端可用原 `requestId` 查询或重放确认结果。

本轮没有另建 LangGraph checkpoint 数据库。当前每次图执行都是有上限的短事务，业务已有会话恢复与幂等机制；重复持久化完整图消息会引入第二份学习内容存储。将来需要跨重启恢复长任务或图内人工暂停时，再明确接入持久化 checkpointer 并定义其保留与删除策略。

当前文件存储只支持单个后端 worker。不能直接使用多个 Uvicorn worker 或多个副本：进程内锁无法协调它们。扩容时应把状态、版本条件写入、唯一创建键与幂等回执一起迁到事务数据库，并使用共享材料队列。

## 6. 保留的接口与数据行为

- `/api/sessions`、`/:id/turns`、`/end`、`/reflection`、`/finish` 和删除接口维持现有字段、阶段及错误结构。
- 业务 API 继续要求 `X-LexiGuide-Client: web`；`GET /api/health` 公开。
- `expectedVersion` 处理并发更新；相同 `requestId` 和相同载荷重放，相同 ID 但不同载荷返回冲突。
- 材料签名沿用 `data/materials/.visitor-key` 的 HMAC 格式；页面来源、所有者、固定 revision、OCR 审阅确认和引用均在服务端校验。
- OCR 默认使用本机 Tesseract；PDF 文字解析和页面预览使用原生 Python 依赖。删除材料会撤销引用并清理关联会话。
- 快照仅公开浏览器所需字段，不返回 guardLog、模型上下文、摘要或 Cookie 所有者标识。
- 语音代理不向上游转发 Cookie、客户端鉴权头或代理身份头；角色参考音频保存在 Python 包内。

## 7. 实施与验收清单

| 阶段 | 实施内容 | 验收方法 |
|---|---|---|
| 运行环境 | Python ≥3.11、`pyproject.toml`、`uv.lock`、独立虚拟环境 | `uv sync --frozen --python 3.11` |
| 业务核心 | 配置、契约、纯状态转移、文件仓储、事务服务 | 核心状态 / 存储测试；现有 JSON 兼容性只读校验 |
| Agent | LangGraph、LangChain 模型适配、ToolNode、安全检查与预算 | 假模型驱动完整图分支，验证工具循环、修复、泄露拦截与兜底 |
| 材料 | Python PDF / 图片 / OCR、签名访问与清理 | 真实 PDF 和图片解析；权限、审阅、队列、删除 / 超时测试 |
| HTTP | FastAPI 会话、材料、语音、静态资源 | 完整会话和材料来源集成测试；错误不提交、重放、冲突、越权与上游头检查 |
| 启动 | `npm run dev` / `npm start` 切换 Python，保留就绪握手和端口选择 | 真实子进程健康检查、启动失败、`.env`、端口冲突和信号收尾测试 |
| 评测 | 会话评测使用 Python 服务，版本指纹包含 Python 策略代码 | 假模型 / 模板评测集成与原报告复核测试 |
| 前端 | 保留现有 API 客户端与页面 | TypeScript / Vite 构建及既有浏览器契约测试 |

自动测试使用假上游，不要求模型密钥。真实模型的教学质量与延迟评测需要另外运行现有评测命令并人工复核；旧 TypeScript 实现的放行报告不能视为新 Python 后端的质量认证。

## 8. 本地运行

```bash
npm install
uv sync --frozen --python 3.11
npm run dev
```

前端默认 `http://localhost:5273`，Python API 默认 `http://localhost:3001`。自动选空闲端口与显式 `PORT` 的优先级保持一致。现有 `.env` 继续由服务端读取；更换框架不要求把密钥放到前端。

```bash
npm test                 # Python 后端 + 现有 Node 回归测试
npm run test:python      # Python 后端行为测试
npm run test:node        # 前端契约、启动器与旧实现对照回归
npm run build
npm start                # Python API 同时托管 dist/
```

如果已有旧开发进程，先结束该进程后重新运行 `npm run dev`，进程不会因为磁盘上的启动脚本被修改而自行切换后端语言。
