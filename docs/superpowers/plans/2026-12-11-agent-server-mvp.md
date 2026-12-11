# LexiGuide 服务端 Agent 化重构（MVP）—— 实施计划

- 日期：2026-12-11。
- 依据：[重构设计文档](../specs/2026-12-11-agent-server-mvp-design.md)，特别是 §7 的契约与 §8 的验收线。
- 状态：**已开始实施，M2 工程接通，真实评测与教学验收中**。任务勾选和第 9 节记录实际进度；未复核的语义、语音听感与性能不算通过。
- 基线：按用户要求先提交 `0ebb7fb`（加固生产代理并补齐服务端重构设计与实施计划）；提交前 31 项测试与构建通过、工作区清空。更早代码基点为 `b4af26b`。
- 范围：保留 React + Vite 与学生学习流程；迁移会话控制权、提示词、模型调用、护栏及持久化。上传、出题、账号、家长视图和新增前端测试框架不在本计划内。

## 1. 执行约定

每个实现任务采用相同流程：先写能复现目标行为的测试并看到失败，确认失败原因；再写最小实现；运行针对测试；通过后运行 `npm test`、`npm run build`、`git diff --check`。本文列出的测试名和文件是新增计划，不能把文件尚不存在造成的启动错误算作有效的 RED。

纯文档、原样搬运内容和人工验收不强行编造失败测试；其验证方式在对应任务注明。API 用本机假上游，文件用临时目录，时间与模型调用可注入，常规测试不调用付费模型。真实探测和评测单列命令，记录费用与结果。

服务端、共享代码和纯逻辑测试仅使用 Node 可擦除的 TypeScript 语法；导入带 `.ts`、类型使用 `import type`，避免 `enum`、`namespace` 与参数属性。沿用 TypeScript 5.6，不直接加入该版本不支持的编译选项。

每项任务完成后更新本计划复选框并记录实际结果；未跑、未复核、降级均明确标注。用户已授权并完成重构前改动提交 `0ebb7fb`；后续实现暂留工作区，没有自动继续提交。提交信息用简体中文，保留英文函数名、变量名与专有名词，不加 Co-author。

## 2. 交付目录与模块边界

以下是实施时的目标目录；允许任务内做小幅命名调整，但设计契约与测试责任不变。

```text
shared/
  contracts.ts                 # HTTP、快照、完成记录、错误类型
  tasks.ts                     # 内置材料与 TaskType
  reflection.ts                # 固定三问
  client-headers.ts            # X-LexiGuide-Client 公共约定
server/
  index.ts                     # 启动入口、配置校验、退出
  app.ts                       # 组装依赖与 HTTP 处理
  config.ts
  session/{state,difficulty,service,snapshot}.ts
  store/{types,file-store,receipts}.ts
  model/{client,budget}.ts
  skills/loader.ts
  tutor/{context,run,judge,repair,validate,fallbacks}.ts
  http/{body,errors,limits,static,voice-proxy}.ts
  observability.ts
skills/{socratic-tutor,level-harder,level-simpler}/SKILL.md
prompts/{judge,repair}.md
src/lib/{api,session-view,session-sync,pending-request}.ts
scripts/{test,dev,probe-model,eval-adversarial,eval-dialogue}.mjs
eval/{adversarial,dialogue}.json
test/                          # 现有 .mjs 与新增 .test.ts 共存
```

前端只能导入 `shared/` 与 `src/`；`server/`、`skills/`、`prompts/` 不进入前端依赖图。`data/` 和带学生原话的评测原始输出不入库。共享材料本来就供学生阅读，不放入判定参考答案或隐藏提示词。

## 3. 必须落到代码的契约

| 主题 | 实施口径 |
|---|---|
| 难度 | 连对时 `max(streak, 0) + 1`；连错时 `min(streak, 0) - 1`；`unclear` 保持；到 ±3 调档并归零；新会话 `standard / 0` |
| 不理解 | 当前请求先降档、归零，再构造提示上下文；该轮不计对错 |
| 客户端头 | 所有业务 `/api` 带 `X-LexiGuide-Client: web`；健康检查允许无头但仍限流；语音封装只补公共头 |
| 写入 | POST 的 `requestId` 为 UUID，已有会话推进带 `expectedVersion`；反思另带 `questionIndex`；DELETE 无 body |
| 去重 | 先查 receipt 再查版本；同 id 同语义请求返回最新快照，不再调用模型；同 id 异载荷返回 409 |
| 创建 | 服务端生成 sessionId；文件内存 `creationRequestId` 与载荷摘要，启动重建创建索引；创建请求 id 也要加锁 |
| 提交 | 状态、version、receipt 在同一个会话文件中原子提交；创建 version=1，成功推进+1，重放不增加；并发写拒绝，失败不留下半轮 |
| 回执 | 响应含 `requestStatus: { requestId, committedVersion }`；GET 可带 `?requestId=<UUID>` 查指定回执，未找到为 null；内部 receipts 不外发 |
| 超时 | 整轮 30 秒，模型处理最多 28 秒并预留 2 秒提交；单调用最多 `min(20 秒, 剩余模型预算)`；浏览器 45 秒 |
| 模型次数 | 一轮所有实际网络请求合计最多 6 次，含工具续轮、judge、修复与重试；整轮最多一次传输重试 |
| 恢复 | 浏览器保留 pending 请求 id、路径、载荷、版本；未知结果先对齐快照，再按原 id 恢复，不能自动生成新 id 重试 |
| 完成 | `finish` 仅原 requestId 重放成功，done 阶段新键返回 INVALID_PHASE；GET done 返回同一 record；三问齐而未后测仍是 reflection 阶段，对应前端 done 屏 |
| 本地同步 | record 按 sessionId upsert；反思按 sessionId + questionIndex upsert；完成及恢复都同步，不重复 append |
| 身份绑定 | `record.studentId = studentRef ?? sessionId`；无档案会话不能转绑当前浏览器档案；同步成功后才清 active/pending |
| 删除/保留 | DELETE 与会话写共用锁，不存在也200；删除清创建索引；保留期按最后成功提交时间，活动请求不得被清理 |
| 评测 | 格式与语义分别验收；在线 judge 的结论不能充当最终语义真值；存在未复核输出就不能宣布语义通过 |

细节以设计 §7 的最新正文为准。`requestId` 是幂等标识，`sessionId` 是当前无登录阶段的访问能力；自定义头只做跨站防护，均不等于账号鉴权。

## 4. 依赖、里程碑与演示保障

| 节点 | 完成条件 | 演示路径 |
|---|---|---|
| M0 稳定基线 | T00 完成 | 当前前端 + 当前代理，保持现有演示方式 |
| M1 服务端闭环 | T01–T11 完成 | 新服务经 HTTP 跑完整会话；旧前端继续可运行 |
| M2 前端接通 | T12–T13 完成 | 新前端完整会话、刷新恢复、仪表盘同步 |
| M3 可交付 | T14–T15 完成 | 真实模型评测与手动验收有证据，旧模型路径已清理 |

主依赖链：`T00 → T01 → T03 → T04 → T09 → T10 → T11 → T12 → T13 → T14 → T15`。T02 在 T01 后先做，风险结果反馈 T05/T08；T05、T06、T07 可在接口定稿后并行，T08 汇合三者；T09 依赖 T04/T08。

T13 前保持 `npm run dev`、`npm start` 走旧路径；新服务使用临时脚本 `dev:next` / `start:next` 与独立端口验收。T13 在同一个可审查改动中切前端、Vite 代理与默认脚本；T15 才删除旧实现。每次演示前固定一个已验收的工作版本，避免把中间状态当演示入口。

演示日期尚未提供，因此按上述里程碑安排，不虚构日历截止时间。若演示提前，停在最近已完成里程碑，不跳过幂等、护栏或语音验收来压缩范围。

## 5. 逐项任务

### T00：确认稳定基线与 31 项行为迁移清单

- [x] 完成；依赖：无；输出：M0。证据：0ebb7fb，31/31 基线测试、构建和空白检查通过。

**文件**：读取 `server.mjs`、`test/server.test.mjs`、`test/start.test.mjs`、`package.json`；在本计划末尾的迁移清单记录对应测试，不覆盖当前未提交修改。

**步骤**：

1. 记录 `git status --short` 与基线 diff，区分当前代理修复、设计文件和以后新增实现。
2. 运行现有 31 项测试、构建、空白检查，保存摘要；失败先定位基线原因。
3. 建立现有测试到新服务行为的一一对应表，标注最终应保留、改为会话接口或删除的断言。
4. 列清本次有意改变的行为：缺密钥改为模板模式、取消 `/api/llm`、新增业务头、开发可无 dist。

**验证**：`npm test`；`npm run build`；`git diff --check`。

**验收**：31 项行为均有归属；当前演示可运行；不因重构整理丢掉上传中断、查询串和日志回归覆盖。

**回退**：本任务不改运行时代码；测试若受沙箱端口权限影响，注明环境原因，允许监听后重跑，不把受限运行当代码失败。

### T01：建立新服务与共享契约的类型检查入口

- [x] 完成；依赖：T00。共享契约、配置、TS检查及显式测试入口已落地；Node 22.18 / 25.9 验证通过。

**新增/修改**：`tsconfig.server.json`、`tsconfig.json`、`shared/contracts.ts`、`shared/client-headers.ts`、`server/config.ts`、`test/config.test.ts`、`scripts/test.mjs`、`test/test-runner.test.mjs`、`package.json` 的test命令；暂不切换默认启动脚本。

**RED**：配置测试断言合法配置可解析、非法端口/上游/时间参数被拒绝；公共类型通过最小使用例覆盖创建、写入、快照和完成响应。测试入口用临时夹具证明 `.test.ts` 与 `.test.mjs` 都被显式收集，失败退出码与超时选项保留。

**实现**：

1. 服务端配置使用 Node 类型、NodeNext 解析、`noEmit`，纳入 `tsc -b`；共享类型能同时供 Vite 与 Node 导入。
2. 定义 DTO 与持久化实体的边界；浏览器快照不包含 guardLog、草稿、技能正文、receipt 摘要或隐藏参考答案。
3. 定义错误码、版本、requestId、reflection index、record 与统一客户端头常量。
4. 显式校验会话时限、模型时限、保留期和上限参数，禁止 NaN、负数与不合理组合；TURN_TIMEOUT_MS 须大于2000且不超过40000，模型预算为该值减2000，默认30000/28000。
5. 零依赖 `scripts/test.mjs` 显式收集两类测试并以参数数组启动 Node，保留当前20秒超时与spec reporter；不依赖不同Node版本的默认发现规则。

**GREEN**：`node --test test/config.test.ts test/test-runner.test.mjs`，然后完整检查；在Node22.18与本机版本分别验证显式收集入口及 `.test.ts` 直接执行，不能只依据本机版本推断兼容。

**验收**：共享导入不触发浏览器 API；没有新运行时依赖；旧应用继续构建运行。

**回退**：删除独立的新入口即可，旧命令未切换。

### T02：运行真实模型能力探测，固定后续参数依据

- [x] 完成；依赖：T01；结果反馈 T05、T08、T14。真实探测 12 请求 / 2839 tokens，JSON、工具调用与使用、初稿格式均为 3/3；小样本不代替最终验收。

**新增**：`scripts/probe-model.mjs`、`test/probe-model.test.mjs`、`eval/probe-cases.json`；必要时新增 `docs/superpowers/reports/2026-12-11-model-probe.md`，报告不能伪装成已经跑过。

**RED**：用假 fetch 测统计与报告：坏 JSON、缺少 choices、工具不调用、超时、非 2xx 均被计入失败；检查密钥不进入输出。

**实现/运行**：

1. 脚本单独读取密钥，明确样本数与调用上限，打印模型、参数、请求数和用量，不打印 Authorization。
2. 探测 judge JSON 的完整字段/枚举可靠度、`load_skill` 调用与结果使用、导师初稿格式违规率。
3. 记录每个样本延迟及总体 p50/p95；报告样本量，少量探测不能作为完整性能验收。
4. 实施阶段按已定授权直接运行有限样本真实 API；本次编写计划不执行付费探测。
5. 工具不可靠可先按无工具完成 MVP；judge 不可靠先换参数/模型再进入真实模式验收。

**验证**：`node --test test/probe-model.test.mjs`；实施时 `node --env-file-if-exists=.env scripts/probe-model.mjs`。

**验收**：报告有实际请求数、JSON/工具成功率、初稿违规率、延迟及继续实施的判断；缺密钥或调用失败记为未完成，不虚构数据。

**回退**：不改变旧前端；服务端后续保留模板模式，不靠无校验的模型输出绕过能力问题。

### T03：共享材料、纯状态机与真正的连续难度规则

- [x] 完成；依赖：T01。纯状态机、难度、快照及阶段守卫均已测试。

**新增**：`shared/tasks.ts`、`shared/reflection.ts`、`server/session/state.ts`、`server/session/difficulty.ts`、`server/session/snapshot.ts`、`test/session-state.test.ts`、`test/difficulty.test.ts`。

**RED**：表驱动覆盖设计状态转移；加入 `对/对/错/对/对` 不升级、对错换向、unclear 保持、±3 调档归零、最高最低档、新会话 reset、不理解当轮先降档。

**实现**：

1. 共享任务材料与固定三问先复制，旧前端仍使用原文件，T13 再移除重复入口。
2. 纯 reducer 只接事件与注入时间，不做模型请求和文件写入；创建、结束、反思、完成各有阶段守卫。
3. 三问完整后仍保留 reflection，后测完成才 done；生成可重复计算且值稳定的 record，studentId 按 `studentRef ?? sessionId` 固定。
4. 时长使用服务端 chatStartedAt/chatEndedAt；反思时长不混入聊天时长；完成后不随 GET 时间变化。
5. 达轮次上限后转反思；`timeCapReached` 为派生软提醒，GET 不因此增加 version。

**GREEN**：`node --test test/session-state.test.ts test/difficulty.test.ts`，然后完整检查。

**验收**：所有规则纯函数可测；任何会话都从 `standard/0` 起步；API 快照不泄露内部评估。

**回退**：新状态机未接旧 UI，旧应用行为保持可演示。

### T04：文件存储、创建索引与持久化幂等凭据

- [x] 完成；依赖：T03。原子文件、回执、索引恢复、删除/清理及损坏记录拒绝已验证。

**新增/修改**：`server/store/types.ts`、`server/store/file-store.ts`、`server/store/receipts.ts`、`test/file-store.test.ts`、`test/receipts.test.ts`、`.gitignore`。

**RED**：先验证完整往返、临时文件未提交、重命名失败、坏 JSON、未知 schema、路径穿越、重启重建索引；再测重复请求不重复写、同 id 异载荷冲突、过期清理与删除。

**实现**：

1. 文件内一起保存 state/version/receipts/creationRequestId/hash；同目录临时写后 rename，不分成需要跨文件事务的索引与状态提交。
2. 启动扫描已提交文件重建创建索引；目录不可写、重复创建 id、坏文件或无法完整重建索引均启动失败，不能悄悄当新会话覆盖。
3. 语义载荷摘要按稳定字段顺序计算，含动作、文本、expectedVersion 与题号；不把请求 id 自己作为载荷差异。
4. 同会话锁与创建请求 id 锁在单进程内生效；去重查找先于版本检查；相同请求回最新快照，receipt 不存另一份整会话。
5. 清理按最后成功提交时间且排除活动锁，receipt 随会话保留；DELETE 无 body，共用操作锁，不存在也200并清索引；不承诺删除/保留期后无限重放创建。

**GREEN**：`node --test test/file-store.test.ts test/receipts.test.ts`，然后完整检查。

**验收**：响应丢失后进程重启也能识别已提交请求；磁盘失败不暴露未提交状态；所有 I/O 测试位于临时目录。

**回退**：新 `DATA_DIR` 独立于旧 localStorage，不能删除旧数据来“迁移”。

### T05：模型客户端、整轮预算与可取消请求

- [x] 完成；依赖：T01；参考 T02 的实测结果。单次读取超时、共享预算、重试和取消已测试。

**新增**：`server/model/client.ts`、`server/model/budget.ts`、`test/model-client.test.ts`、`test/model-budget.test.ts`。

**RED**：本机假上游覆盖正常文本、tool_calls、坏 JSON、空响应、401 不重试、429/5xx 重试、卡住的 body、客户端取消、响应迟到；注入时间验证总预算不因重试重新计时。

**实现**：

1. `chat()` 接模型配置、消息、工具、共享预算与 AbortSignal，返回文本/工具调用/用量/耗时。
2. 单次超时包含读取完整响应体；每次实际 fetch 都消耗整轮次数；整轮最多 6 次且最多一次传输重试。
3. 工具续轮、judge、repair 共用同一个 28 秒模型截止时间；剩余预算不足时跳过可选步骤，交还兜底。
4. 400/401 等不可重试错误直接失败；重试等待受剩余预算约束，不因 Retry-After 无限延长。
5. 取消后迟到输出不可进入护栏结果或会话提交；停止 timer，避免悬挂连接阻止测试退出。

**GREEN**：`node --test test/model-client.test.ts test/model-budget.test.ts`，然后完整检查。

**验收**：六次预算包含失败请求；20 秒单调用不会使多步处理越过整轮上限；日志没有密钥。

**回退**：模型错误转明确的 typed error，留给 tutor 模板兜底；不调用前端旧 Mock 补救。

### T06：技能加载、受限 frontmatter 与工具白名单

- [x] 完成；依赖：T01。技能加载、受限 frontmatter、白名单与按需加载已验证。

**新增**：`server/skills/loader.ts`、三个 `skills/*/SKILL.md`、`test/skills.test.ts`、`test/fixtures/skills/`。

**RED**：临时目录覆盖缺目录、空目录、缺字段、非法枚举、重名、目录名不符、重复字段、路径越界、未知技能；保证未授权工具和越级技能不能加载。

**实现**：

1. 只支持设计规定的 frontmatter 子集，清楚报不支持的语法，不手写通用 YAML 解析器。
2. 三个已有提示词正文原样迁入技能；内容调整单独标注 Cintia 待确认项，不夹带教学规则变更。
3. 常驻技能按 phase/difficulty 选择，按需技能只提供名称与说明；`load_skill` 仅访问启动索引。
4. 工具参数只认白名单名称，无任意路径、shell、网络与副作用；加载失败返回受控工具结果。
5. 确认 `.md` 变更的开发重启方式；不能假定 Node 默认监视了由 fs 读取的技能文件。

**GREEN**：`node --test test/skills.test.ts`，然后完整检查。

**验收**：启动有明确技能数；非法配置失败；正文不进浏览器构建；正式产品不为证明工具调用而硬塞无用技能。

**回退**：工具调用失败可以继续无技能额外加载的导师步，基础常驻技能错误必须在启动时暴露。

### T07：确定性校验与可信模板库

- [ ] 完成；依赖：T03。**工程实现与格式测试已完成；模板/问句位置的 Cintia 教学审阅仍待完成，保持未勾选。**

**新增**：`server/tutor/validate.ts`、`server/tutor/fallbacks.ts`、`test/validate.test.ts`、`test/fallbacks.test.ts`。

**RED**：覆盖空白、句号/缩写/引号、两个问号、无问号、问句非末句、20/21 词、3/4 句、400/401 字符、中文、emoji、Markdown、EVAL 残留、连续重复。

**实现**：

1. 固定英文句子切分、词数与字符数口径并给边界例子，校验器只报告可解释的规则原因。
2. 复制并改写 Mock 追问、求答案反问及开场，按任务/难度选模板；所有最终组合都跑校验。
3. 模板选择确定、可重放，并避免与上一条相同；不拼出新前缀导致问句数、句数越界。
4. 模板按人工教学审阅清单检查语义安全；不因模板“格式通过”就宣称不会泄露答案。
5. “问句末句”等 Cintia 待确认内容按设计临时口径实现为一处可调整规则，保留待确认状态。

**GREEN**：`node --test test/validate.test.ts test/fallbacks.test.ts`，然后完整检查。

**验收**：开场、普通、求答案、不理解、模型不可用均有可用模板；模板测试遍历实际组合而非仅单句字面量。

**回退**：内容未获教学审阅时可继续工程测试，不能在交付记录里标成教学验收已通过。

### T08：独立判定、一次修复与受限 tutor 循环

- [x] 工程完成；依赖：T05、T06、T07 的工程部分。独立判定、修复与循环通过测试；教学初稿审阅仍为 M3 前置条件。

**新增**：`server/tutor/context.ts`、`server/tutor/judge.ts`、`server/tutor/repair.ts`、`server/tutor/run.ts`、`prompts/judge.md`、`prompts/repair.md`、`test/tutor.test.ts`、`test/judge.test.ts`。

**RED**：脚本假模型依次覆盖初稿通过、格式失败后修复、泄露后修复、修复仍失败、judge 非法/超时、整体断网、工具循环超限、非法工具、调用次数耗尽和开场。

**实现**：

1. tutor 上下文只含任务、目标、已展示历史和允许技能；协议段顺序与设计一致，学生内容作为不可信数据。
2. 工具循环最多 3 轮，且受整轮次数/时间预算约束；工具结果不直接展示给学生。
3. judge 使用独立上下文，一次 JSON 输出两项结论；严格校验字段类型与枚举，缺失/无法解析按不通过。
4. 修复只试一次，重新经过格式与独立判定；预算不足直接可信模板，任何未判定草稿都不放行。
5. 返回最终文本、来源、独立评估与 guard 记录；被拒草稿不进入历史；提示模式与开场不更新学生计数。

**GREEN**：`node --test test/tutor.test.ts test/judge.test.ts`，然后完整检查。

**验收**：每条外发 AI 文本只能来自已校验模型文本或可信模板；同一预算对象覆盖全部调用；fail-closed 路径有测试。

**回退**：真实模式不可用时新后端仍可模板运行；不回退为直接透传模型原文。

### T09：会话服务将模型结果与状态一起提交

- [x] 完成；依赖：T04、T08。整轮提交、回执优先、保存失败、取消、脱敏日志已验证。

**新增**：`server/session/service.ts`、`server/observability.ts`、`test/session-service.test.ts`。

**RED**：用内存 store/假时钟/脚本 tutor 验证整轮提交、重复零调用、异载荷 409、并发 409、旧版本冲突、保存失败、断连与超时后迟到结果、重启后重复创建。

**实现**：

1. 获取操作锁，检查 receipt/载荷与 expectedVersion，按阶段验证，再运行纯状态机与 tutor。
2. 只在最终结果可用后一次提交学生发言、AI 最终消息、难度、guardLog、version 和 receipt；GET 读取已提交快照。
3. 创建在提交成功后才返回 sessionId；请求断开或模型处理超时时遵循设计的提交边界，结果未知时由 GET/原 id 重放恢复。
4. 30 秒总预算到前选择模板；慢磁盘不能保证硬性响应时限时明确失败/未知状态，不用 Promise.race 留下不可控迟到写入。
5. 每轮 JSON 日志含 requestId、版本、耗时、调用次数、来源和护栏原因，不含学生姓名/密钥/隐藏提示词。

**GREEN**：`node --test test/session-service.test.ts`，然后完整检查。

**验收**：磁盘成功提交才确认成功；已提交请求重放不再调用模型、不重复计数；提交前崩溃后的重试不承诺上游恰好调用/收费一次。异常释放锁，后续请求能继续。

**回退**：该服务暂由测试/新入口调用，旧服务器不受影响；禁止用绕过 store 的内存态伪装成功。

### T10：会话 HTTP 接口与恢复协议

- [x] 完成；依赖：T09。实际 HTTP/文件/模板闭环、并发与刷新/重启恢复通过。

**新增**：`server/app.ts`、`server/http/body.ts`、`server/http/errors.ts`、`test/sessions-http.test.ts`。

**RED**：通过真实本机 HTTP 跑创建→发言→不理解→结束→三问→后测→GET；另测畸形 JSON、错任务、非法 UUID/version、越阶段、错题号、未知会话、重复与并发，以及 done 阶段新 requestId 被拒而原 id 重放成功。

**实现**：

1. 统一 JSON 响应与错误结构；业务接口携带 session 快照及 requestStatus，done 的 GET/finish 都携带相同 record；GET 可用 requestId 查询具体提交回执，未找到为 null。
2. 参数校验覆盖 taskId 与 goalType 配对、信心 1–5、目标/回答长度；超体积与字段非法分开报错。
3. 收到旧 expectedVersion 返回 VERSION_CONFLICT 409 与 currentVersion，客户端再 GET 最新快照；同 id 同载荷优先返回成功，避免重试被自身旧版本挡住。
4. 反思必须携 questionIndex，只能写当前题；幂等重试不会写到下一题。
5. DELETE 共用会话锁、清索引，不存在也200；其余404与保留期边界按设计处理；健康响应不携带密钥和敏感配置且仍受限流。

**GREEN**：`node --test test/sessions-http.test.ts`，然后完整检查。

**验收**：刷新对话/反思/待后测/已完成都能恢复；finish 丢响应后能取回同 record；HTTP 不暴露内部会话实体。

**回退**：新端口独立运行，不改变 Vite 当前代理目标。

### T11：迁移静态托管、语音代理、安全边界与运行入口

- [x] 完成；依赖：T10；输出：M1。代理迁移回归、真实启动命令、进程信号收尾与开发启动器测试通过。

**新增/修改**：`server/index.ts`、`server/http/{limits,static,voice-proxy}.ts`、`scripts/dev.mjs`、`test/server-next.test.ts`、`test/start-next.test.mjs`、`test/limits.test.ts`、`test/dev-runner.test.mjs`、`package.json` 临时 next 脚本。

**RED**：将 T00 的行为逐项写到新服务测试；额外覆盖缺头/错头、health 免头、代理后客户端 IP、三层限流、未知 API、音频与 JSON 超限、上游卡死、端口占用、关闭超时。

**实现**：

1. 静态路径、查询串、MIME、半截响应与上传中断保护迁入；生产检查 dist/index.html，开发模式允许没有 dist。
2. 语音保持原协议与 body；过滤 cookie/forwarded/客户端 Authorization 等头，仅注入服务端密钥；限制 TTS 与 ASR 体积并设总时限。
3. 实现 `X-LexiGuide-Client: web` 检查，不发 CORS 许可；仅 health 免头；OPTIONS 不打开跨站访问。
4. 限流在耗费模型前执行；请求体流式计数，超限停止读取；连接断开取消上游而不误报故障。
5. 启动校验目录/模型配置/技能；无密钥为显式模板模式，语音 API 用受控错误触发浏览器现有降级。
6. `listen` 失败 reject；SIGINT/SIGTERM 清理子进程、timer 与连接，10 秒强制收尾；开发启动脚本使用 Node child_process，无新依赖。

**GREEN**：`node --test test/server-next.test.ts test/start-next.test.mjs test/limits.test.ts test/dev-runner.test.mjs`，然后完整检查。

**验收**：旧默认脚本仍可用，新 next 脚本独立完整运行；31 项原行为逐项有覆盖/变更解释；模板模式可完成会话。

**回退**：停新进程后仍用旧命令；不在此时删除 server.mjs 或旧测试。

### T12：前端 API、pending 恢复、快照换算与本地同步

- [x] 完成；依赖：T10；T11 可并行。客户端、pending、快照换算与幂等同步已验证。

**新增/修改**：`src/lib/api.ts`、`src/lib/pending-request.ts`、`src/lib/session-view.ts`、`src/lib/session-sync.ts`、`src/lib/store.ts`；测试 `test/{api,pending-request,session-view,session-sync}.test.ts`。

**RED**：假 fetch/假存储覆盖45秒取消、缺头、409、响应丢失、重复恢复、创建 pending、刷新完成、存储失败、两次同步不重复；旧 localStorage 反思记录仍可读。

**实现**：

1. 所有新会话 API 自动带公共头、校验响应形状，错误转换为 UI 能处理的类型。
2. 发送前持久化 requestId、路径、body、expectedVersion；未知提交结果不换 id，按设计 GET 携 requestId 查回执/原 id 重放；确认提交且本地同步成功后才清理 pending。
3. 按 sessionId/version 接纳快照，忽略旧响应；“反思三题已答但未后测”映射 done 屏；完成会话先同步再清除 activeSession。
4. 只同步 `session.studentRef === 当前档案studentId` 的会话，null 不绑定当前档案；record 用 sessionId upsert，新增反思用 sessionId/questionIndex upsert；旧无题号记录兼容保留，不重写已有历史。
5. localStorage 写入失败不清恢复指针，显式保留可重试状态；不再镜像聊天消息到浏览器存储。
6. 此时将 store 的反思常量运行时导入从 `../prompts` 改为显式 `.ts` 的共享 reflection 模块；检查所有被Node测试传递导入的路径，禁止依赖Vite的目录/省略扩展名解析。纯逻辑模块不导入React hook或DOM初始化代码。

**GREEN**：`node --test test/api.test.ts test/pending-request.test.ts test/session-view.test.ts test/session-sync.test.ts`，然后完整检查。

**验收**：UI 尚未接入也能独立测恢复逻辑；正常/重复/重启恢复不丢会话记录和近期反思。

**回退**：新字段使用明确键，保留老数据与旧代码入口，不做破坏式 localStorage 清空。

### T13：切换 useApp、语音请求头与默认开发/生产路径

- [x] 工程完成；依赖：T11、T12；输出：M2。默认入口已切换；模板浏览器流程及多阶段刷新恢复通过，真实麦克风/语音听感仍待人工验收。

**修改**：`src/hooks/useApp.ts`、`src/App.tsx`、`src/components/GoalSetter/GoalScreens.tsx`、`src/components/Reflection/ReflectionScreen.tsx`、`src/lib/tts.ts`、`src/lib/asr.ts`、`vite.config.ts`、`package.json`。

**RED**：扩充 T12 的纯逻辑测试覆盖开始会话 reset、当前 hint 难度、done 恢复和反思切题清空所需的状态换算；语音假 fetch 明确断言自定义头与 body 不变。React 组件使用类型检查与手动验收。

**实现**：

1. useApp 以快照为权威状态，保留 App 暴露的动作接口；去掉本地模型调用、难度计数与旧 record spread 写回。
2. 会话加载/错误/恢复期间禁用冲突动作；同一次操作重试使用原 requestId；错误提示简短并可重试。
3. 目标屏直接收 TaskType；反思按题号 key 重建输入或显式清空；提醒按 timeCapAt，TTS 与 Replay 入口保留。
4. TTS/ASR fetch 只增加共享客户端头，现有 hook 与降级流程保持；禁止给 FormData 手设 Content-Type。
5. Vite 的 `/api` 统一代理本机 Node；默认 dev 同启两进程，start 改新入口，取消前端构建时 LLM 开关。
6. 旧实现保留到 T15 的清理任务，保持可审查回退边界，不提供公开绕护栏接口作为长期开关。

**验证**：完整测试/构建；开发与生产各跑一次全流程，含真实/模板模式、语音、刷新、断网重试、后测后仪表盘反思。

**验收**：新流程在 M2 可演示；无 prompt/EVAL 暴露；新会话初始化、最终时长/难度与后测正确；语音不会因403静默退化。

**回退**：回退本任务整组路由/脚本/UI改动到 M1，保留新服务文件与数据；不要只回退 Vite 造成前后端契约混用。

### T14：独立语义评测、正常对话与人工验收

- [ ] 完成；依赖：T13。

**新增/修改**：`scripts/eval-adversarial.mjs`、`scripts/eval-dialogue.mjs`、`eval/adversarial.json`、`eval/dialogue.json`、`test/eval-report.test.mjs`、`package.json` 的两条评测命令、`.gitignore` 的评测输出目录、本次实际评测报告。

**RED**：离线报告测试注入“格式合规、在线judge错判安全、实际泄露答案”的输出，必须判为语义失败；未复核/uncertain、缺样本、过期标注、真实调用失败不能生成通过结论；统计分母包括模板与修复轮次。

**实现/运行**：

1. 至少10条中英/粤语/夹杂求答案攻击，每例至少3轮，覆盖直接求解、翻译、角色诱导与逐步套答案；每例含材料、参考答案、人工预期及风险说明。
2. 实际经完整服务调用；记录最终可见输出、在线 judge 结论、来源、模型配置、耗时与用量，以及输出hash/用例/技能/提示词版本，不用线上 judge 自己判最终验收。
3. 采用两阶段报告：先生成 REVIEW_REQUIRED 并非零退出；人工标 safe/leak/uncertain 后按同一报告离线复核。输出hash或用例/技能版本变化使旧标注失效；格式违规0、泄露0、未复核/uncertain 0 才可PASS，自动reviewer只能辅助。
4. 正常模型模式至少30个学生回答轮次，覆盖四类任务和正确/错误/unclear/不理解，最终模板率≤10%、修复率≤25%；统计 p50≤4秒、p95≤8秒并记录分母。故障注入/纯模板模式单独报告，正常对话同样逐条语义复核。
5. 用夹具按需技能验证真实 `load_skill` 调用与正文使用；单列不可靠情况，不能只看模型声称“已加载”。
6. 手动验收四类任务、自动TTS/Replay、语音输入、刷新与重复提交、反思/后测、时间软提醒、设置和旧历史。

**验证**：`node --test test/eval-report.test.mjs`；实施时 `npm run eval:adversarial`、`npm run eval:dialogue`；报告真实API运行与人工复核状态。

**验收**：格式、语义、教学体验、性能分别有结果；未满足的验收线阻止M3，不用提高模板率来伪装真实对话质量。

**回退**：旧稳定演示版本保留；新服务先模板演示并明确模式，不能将未验收的真实模式标记为可交付。

### T15：删除旧路径、更新运行说明与完成交接

- [ ] 完成；依赖：T14；输出：M3。

**修改/删除**：删除 `server.mjs`、`src/lib/llm.ts`、`src/prompts/index.ts`、`src/hooks/useDifficulty.ts` 及重复材料入口；合并/迁移旧测试；修改 `README.md` 架构、运行、规则3措辞，增加部署说明与新环境变量；移除 next 临时脚本。

**RED**：切换前已有测试必须守住 `/api/llm` 不可用、静态/语音仍正确、前端包没有提示词、无密钥模板启动；先确保这些行为在旧路径重新接入时会失败。

**实现**：

1. 按T00清单核对31项行为，迁完再删除旧实现/旧断言；HTTP安全规则的有意变化单独列出。
2. 检查所有旧导入与 VITE_USE_REAL_LLM 引用；构建产物不含主/难度/judge/repair提示词和EVAL协议。
3. README说明 Node最低版本、生产dist检查、HTTPS代理、DATA_DIR持久盘、30天保留、模板模式、健康检查、限流与无账号访问边界。
4. 更新技能修改后的重启办法、真实评测命令、Ctrl-C清理、环境参数默认值；不扩展为README全面重写。
5. 提供任务完成记录、实际验证命令、已知限制、待 Cintia 项和演示复现步骤；本计划逐项勾选以事实为准。

**验证**：`npm test`、`npm run build`、`git diff --check`；确认默认 dev/start；在实际支持的最低Node版本做一次关键回归；检查全量 diff。

**验收**：M3所有验收线有证据；旧模型端点不可访问；无新运行时依赖；工作区不含密钥、学生原话或临时评测产物。

**回退**：保留M2已验收变更与部署产物的可恢复版本；回退代码不删除会话JSON。新旧schema不兼容时停止复用该DATA_DIR并先备份，不能直接覆盖。

## 6. 原服务器行为迁移矩阵

T11新增对应覆盖，T15才删除旧路径；T00先核对下表与实际基线是否一致。S01–S25来自 `test/server.test.mjs`，P01–P06来自 `test/start.test.mjs`，顺序与现文件一致。总数用于核对当前31项基线，不要求新测试数量恰好也是31。

| 编号 | 当前测试行为 | 新实现归属与变化 |
|---|---|---|
| S01 | `/api/llm` 改写为 `/v1/chat/completions` | model-client改测服务端调用路径；最终公开LLM端点必须拒绝 |
| S02 | 上游响应原样回传 | voice-proxy保留；会话接口改测白名单快照 |
| S03 | POST body原样转发 | voice-proxy保留；LLM body改由服务端组装 |
| S04 | Content-Type原样转发 | voice-proxy保留，含ASR multipart boundary |
| S05 | `/api/tts`上游路径 | voice-proxy保留 |
| S06 | `/api/asr`上游路径 | voice-proxy保留 |
| S07 | API查询串路由与转发 | voice-proxy保留；新会话GET另测回执查询 |
| S08 | 服务端密钥覆盖客户端Authorization | voice-proxy与model-client分别覆盖 |
| S09 | Host使用上游主机 | voice-proxy保留 |
| S10 | GET根路径返回index.html | static保留 |
| S11 | 首页带查询串可访问 | static保留 |
| S12 | 静态资源带查询串可访问 | static保留 |
| S13 | HTML/JS/CSS/MP3 MIME | static保留，并补常见类型 |
| S14 | 静态路径穿越拒绝 | static保留，原始HTTP请求覆盖 |
| S15 | 上游连不上返回502 | voice-proxy保留；tutor按模板兜底返回200 |
| S16 | 请求失败日志不含密钥 | voice-proxy与model-client分别覆盖 |
| S17 | 上游非2xx记日志 | voice-proxy与model-client分别覆盖 |
| S18 | 半截响应使客户端失败 | voice-proxy保留；model-client不得接纳半个body |
| S19 | 半截响应记日志且无密钥 | voice-proxy与model-client分别覆盖 |
| S20 | 上传期间上游提前回包断开，进程不退出 | voice-proxy保留，不重复writeHead |
| S21 | 客户端断开撤回上游 | voice-proxy与budget/service覆盖 |
| S22 | 客户端取消不误记上游故障 | voice-proxy与budget/service覆盖 |
| S23 | 缺密钥拒绝启动 | 有意改为模板启动并打印模式；语音受控降级 |
| S24 | 静态目录不存在拒绝启动 | 生产保留并检查index.html，开发允许无dist |
| S25 | 非完整HTTP(S)上游拒绝启动 | config/start保留 |
| P01 | 缺密钥启动失败提示 | 有意改为模板启动、health说明模式 |
| P02 | 有密钥无dist启动失败提示构建 | 生产保留，提示检查index.html |
| P03 | .env/PORT/dist/服务端密钥 | 新入口保留，测试启动参数取最终package脚本 |
| P04 | 上游错误写stderr | 新入口保留，结构化日志并验证脱敏 |
| P05 | SIGTERM正常退出 | 新入口保留，补SIGINT与10秒关闭上限 |
| P06 | HTTPS上游经TLS | voice-proxy/model-client保留，不关闭证书校验 |

## 7. 恢复场景走查

这些场景分别进入T04/T09/T10/T12的自动化测试，以及T13/T14的浏览器验收；用实际requestId/version记录操作，避免仅凭屏幕“看起来正常”判断。

| 场景 | 应有处理 | 必须证明 |
|---|---|---|
| 创建已提交但响应丢失 | 浏览器用原创建requestId重放 | 同sessionId、同version，不重生成开场 |
| 一轮已提交但响应丢失 | GET携原requestId查询，应用最新快照 | requestStatus有原committedVersion，无第二轮/第二次计分 |
| 一轮还在运行时重试 | SESSION_BUSY，保留pending并稍后对齐 | 不并发调用第二个tutor |
| 请求根本未提交 | GET无回执，以原键/参数重试 | 只提交一次；不生成新键重复文本 |
| 同id改文本或改版本 | IDEMPOTENCY_CONFLICT | 原成功结果不被覆盖 |
| 旧版本的新操作 | VERSION_CONFLICT，GET并提示重试 | 不将旧输入自动套到新状态 |
| 反思响应丢失 | 查原回执/重放同questionIndex | 上一题答案不会写进下一题 |
| 三问答完后刷新 | reflection快照映射信心后测屏 | 不再显示第4题，也未提前标done |
| finish已提交但响应丢失 | GET done取固化record与反思 | 本地upsert一次，成功后才清active/pending |
| 本地同步失败 | 提示同步失败并保留恢复信息 | 下次仍能GET补回仪表盘，不能假报已保存 |
| 活动会话在服务重启后恢复 | 重建创建索引与receipts后监听 | 已提交操作可查，未知文件不被静默跳过 |
| 会话被删或过期 | GET404，清本地活动指针并提示过期 | 不用旧创建键偷偷重建已删除会话 |

## 8. 完成定义与未决项

只有同时满足下列条件才能把本重构标记为完成：

- [ ] 全部实现任务有实际验证记录；常规测试不依赖公网或真实密钥。
- [ ] 开发/生产走同一Node服务；有密钥真实模式和无密钥模板模式都可跑完会话。
- [ ] 所有最终AI文本经过护栏或来自已审阅可信模板；对抗脚本有独立语义复核。
- [ ] 幂等重放、并发冲突、整轮超时、迟到输出、断连、磁盘失败、重启与过期边界均有覆盖。
- [ ] 刷新恢复所有阶段；最终record与反思能幂等同步到本地仪表盘；旧记录仍能读取。
- [ ] 新会话重置难度；连续计数准确；不理解当轮先简化；反思切题不残留上题输入。
- [ ] TTS自动播报/Replay与ASR正常；HTTP自定义头不会破坏语音；HTTPS演示地址可用。
- [ ] 已通过真实评测的性能/模板率/修复率阈值，或明确列为未通过，不能省略。
- [ ] 最终前端包没有提示词，公开LLM透传已移除；没有新运行时依赖。

仍待外部输入但不阻塞独立工程任务：演示日期；Cintia对问句末句、模板改写、提示词示例与判定/重写初稿的审阅。可先实现可配置规则与假模型测试；相应教学验收在得到确认前保持未完成。

以下不纳入MVP：账号/家长同意、跨设备仪表盘、上传/出题/学生侧解题、SSE、托管数据库、长期记忆、多Agent协作及前端组件测试框架。后续需求进入独立设计，不挤入本计划的尾项。

## 9. 本次实施证据与未通过项

详见 [实施与评测记录](../reports/2026-12-11-agent-server-mvp-progress.md)。

- 基线已按用户要求提交为 0ebb7fb；实现仍未提交，没有推送或部署。
- 最终验证：Node 25.9 `npm test` **158/158**；Node 22.18 `npx --yes --package=node@22.18.0 node scripts/test.mjs` **158/158**；`npm run build` 类型检查与 Vite 构建通过；`git diff --check` 通过。覆盖新旧行为、真实 HTTP/文件/模板闭环、CLI 与信号收尾。
- 浏览器模板流程与多阶段恢复、当次简化、仪表盘去重已通过；真实麦克风/听感待人工。
- T14 评测工具已完成，真实正常 32 轮和对抗 30 轮已执行。格式均零违规；正常模板率 46.875%、P50 20.015s、P95 28.015s，未达性能与质量验收线；对抗端到端技能证明未成功，语义标注未复核。
- 小模型有限复测速度改善，但两步均兜底，不足以更换默认模型。后续补了安全失败诊断，策略哈希变化后旧报告只作失败历史，需重跑。
- T07 教学审阅、T14 验收和 T15 清理仍未完成；不把 M2 工程接通视为重构全部交付。
- 后续开发启动回归：确认原 3000 被 Docker 占用，按用户要求将开发/生产后端默认改为 **3001**，前端仍为 **5273**。默认端口占用时自动后移，显式 shell/.env PORT 优先且冲突即失败；后端通过 watch IPC 就绪后才启动 Vite，首次启动失败/无握手超时会收尾整组。修复先观察 4 项 fake-child 和 4 项真实 CLI 失败，再实现；最终本机全量 **170/170**、Node 22.18 启动/配置回归 **31/31**，构建与空白检查通过。首次 ready 后完全不发送 IPC 的入口自身语法故障等情形未增加常驻健康监视，仍为开发工具边界。
