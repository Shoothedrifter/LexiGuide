# B · 试点身份、授权与数据生命周期 · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal**　在任何真实学生接入前，验证身份、数据归属、保留期、撤销和敏感能力开关。

**Architecture**　试点与演示隔离部署。试点延用单进程 FastAPI 和事务存储，服务端判定每次读写的用户范围。

**Tech Stack**　React 18、TypeScript、Vite、Python 3.11、FastAPI、SQLite、pytest、Node ≥22.18、Playwright CLI。LangGraph 继续用于受约束的导师会话。

**Spec**　[Wade V9 缺口分析](../../product/wade-v9-gap-analysis.md) · [PRD 与评估](<../../product/PRD and evaluation.md>) · [交接与运行说明](../../DEVELOPER_HANDOFF.md)

## Global Constraints

- 基线 `noodle@d2c783e`。业务改动走 Python 默认入口。保留旧作答、旧题包版本与已交版本，演示与试点数据隔离。
- 英语 F1–F3 优先。每题至多 4 级提示，不代答、不代写、不做诊断或个人排名。独立测量与训练分开。375px 宽度和键盘操作均需检查。
- 真实学生接入需校方和监护人同意。未获准时仅用虚构身份和合成材料。原始录音不持久化。未批准的外部处理路径关闭。
- 本文描述计划。未勾选表明尚未交付。新增路径、接口、阈值和工程估时属于提案。每个任务单独验证，提交信息用简体中文，代码标识和专有名词保留英文。

---

[返回总计划与验收表](2027-01-01-wade-v9.md) · P0 · 7 项任务 · 19–31 工程人日

## 2027-01-01 工程验收

[验收记录、命令和回退](../../evaluations/WADE_V9_SAFETY.md) · [数据操作手册](../../operations/PILOT_DATA.md) · [独立试点部署](../../operations/HONG_KONG_DEPLOYMENT.md#独立学校试点候选环境)

B01–B07 已在 `noodle@1c36239` 通过合成数据集成验收。勾选只代表已验证的工程范围。试点通过独立前端入口和后端白名单接入，未批准的来源直接关闭。当前只有阅读写入学习事实，未接入的来源不产生数据。真实身份、同意、备份和上线仍须人工核验。

## 任务清单

| 编号 | 可独立验收的成果 | 前置任务 | 工程人日 |
|---|---|---|---:|
| [B01](#b01) | 修复零天语义并区分原始记录与统计期限 | 可先行 | 1–2 |
| [B02](#b02) | 隔离试点部署并接入有期限的登录会话 | B01 | 4–6 |
| [B03](#b03) | 绑定资源、校验同意并覆盖全部读取入口 | B02 | 4–6 |
| [B04](#b04) | 在作答提交时同步产生可留存的最小统计 | B03 | 3–5 |
| [B05](#b05) | 实现可核对的导出、删除与恢复约束 | B04 | 3–5 |
| [B06](#b06) | 逐项控制材料上传与外部处理 | B03 | 3–5 |
| [B07](#b07) | 试点候选环境的恢复与授权演练 | B05 B06 | 1–2 |

## 技术边界与测试样例

### 数据库与部署边界

- 试点维护独立的 `DATA_DIR` 与 `pilot.sqlite3`，连接启用外键。为 [ReadingStore](../../../backend/lexiguide/evidence_reading.py#L185) 注入试点库路径，原演示继续用旧的两份库。演示令牌、访客材料和未确认归属的本地数据不批量迁入。
- 试点初始化按 `schema_migrations(version,applied_at)` 顺序执行业务迁移。迁移前关闭写入并备份，在副本验证记录数、外键、恢复与重复启动。旧版接口先保持可读，新字段采用新增表，再启用新写入。
- 阅读写入在同一连接事务内产生事实。题目正文、理由和原始事件到期后，获准汇总仍需独立到期。统计不依赖原作答的级联外键；学生删除需显式删除两边。试点用户、角色、确认记录、学习事实和作答关联只能由服务器指定。

```sql
CREATE TABLE IF NOT EXISTS attempt_context (
  attempt_id TEXT PRIMARY KEY, learner_id TEXT NOT NULL, source TEXT NOT NULL,
  assignment_id TEXT, pack_version TEXT NOT NULL, policy_version TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_facts (
  source TEXT NOT NULL, stream_id TEXT NOT NULL, seq INTEGER NOT NULL,
  learner_id TEXT NOT NULL, activity_id TEXT NOT NULL, kind TEXT NOT NULL,
  question_id TEXT, skill_id TEXT, pack_version TEXT, policy_version TEXT,
  purpose TEXT, cohort TEXT, support_level INTEGER CHECK (support_level BETWEEN 1 AND 4),
  first_pick INTEGER CHECK (first_pick IN (0,1)),
  transfer TEXT CHECK (transfer IN ('before-pick','after-pick')),
  elapsed_ms INTEGER CHECK (elapsed_ms >= 0), occurred_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL, outcome_code TEXT,
  PRIMARY KEY (source, stream_id, seq)
);
CREATE INDEX IF NOT EXISTS facts_learner_time ON learning_facts(learner_id, occurred_ms);
CREATE UNIQUE INDEX IF NOT EXISTS facts_first_pick
  ON learning_facts(source,stream_id,question_id) WHERE first_pick=1;
```

用版本化枚举约束 `kind` 和 `outcome_code`，从 `attempt_context` 获取归属。拒绝客户端提供的他人 ID。对跨库来源，先以写入方的事务回执为依据补投，再按唯一键消费。无法提供原子回执的旧来源保持只读，不能假定两份存储一起提交。

**跨期限回放。** 每条用于比较的阅读事实保留题号、技能、测量用途、组别、策略及题包版本。试点前仅为获准纳入评估的学生代号生成题目分配表，用于核算缺测。已分配但未作答的学生也要出现在覆盖率统计中。

| 原事件 | 统计字段与去重 | 第 42 天仍可复验的结论 |
|---|---|---|
| 首选错，再选对 | 首次 `pick` 写 `first_pick=1,outcome_code=retry`，后续正确写 `first_pick=0,outcome_code=matched` | 首选错误计 0/1，后续选对仍能单独统计 |
| 先求助或首选后转助 | 发生 `use-help` 写 `transfer`，同一题按事件序号判定先后 | 两类均为已尝试，转助时点分列，均不进独立正确分子 |
| 提示、改述、停顿与自动预览 | 分别标 `hint`、`clarify`、`pause-choice`、`hint-offered`。同一源事件的附带动作不能再占用同一序号，可用派生来源 `reading-offer` 关联原序号 | 只有 `hint` 计主动取提示。重放时禁止重复计数 |
| 计划已分配，未开始或只打开 | 以分配表左连接作答和事实，区分撤回、技术丢失和有效缺测 | 可报告计划题数与覆盖率。统计过期显示“超出可用范围”，不当作未答 |

样例 DDL 只展示作答关联与事件事实。B04 同步加入 `measurement_allocations(learner_id, wave, item_version, purpose, cohort, status, expires_ms)`，以学生、轮次和题目版本为联合主键。C06 负责填入经分配的题组。删除前先记录匿名验收计数，使用合成数据验证原始记录清理前后，授权窗口内的统计逐项一致。

```python
DAY_MS = 86_400_000

def is_expired(updated_ms, now_ms, days):
    if days < 0:
        raise ValueError("days")
    return days > 0 and now_ms - updated_ms > days * DAY_MS

assert not is_expired(0, 1000, 0)
assert not is_expired(0, 30 * DAY_MS, 30)
assert is_expired(0, 30 * DAY_MS + 1, 30)
```

**回退**　数据或权限异常时先停止试点写入和外发，切只读维护页。修复代码后从最后一致快照恢复并对账，重放撤销和删除清单。不得用无需登录的演示服务读取试点数据。

## 逐项实施

文件路径相对仓库根目录。已有文件的短名见[总计划文件索引](2027-01-01-wade-v9.md#files)。新测试和脚本随任务创建。每项先运行新增用例确认当前实现缺少预期行为，再改动并重跑。已具备行为时保留通过的回归，不人为制造失败。B02 和 B07 的浏览器模块共用临时 HTTPS 服务、合成名册及匿名邀请管道，请从仓库根目录用下方统一入口运行。

<a id="b01"></a>

### B01　修复零天语义并区分原始记录与统计期限

**分工建议**　后端＋运维　·　**预计** 1–2 人日　·　**依赖**　可先行

**涉及文件**　backend/lexiguide/{config,app,store,demo_classroom,evidence_reading}.py；新增 backend/lexiguide/retention.py

**接口与约束**　`is_expired(updated_ms, now_ms, days) → bool`。保留 `SESSION_RETENTION_DAYS`、`MATERIAL_RETENTION_DAYS`，增加 `PILOT_SUMMARY_DAYS`，须覆盖 42 天和获准复核窗口。

- [x] 在 `backend/tests/test_retention_policy.py` 中加入验收场景。同一时钟建课堂、会话、阅读，设 0 后前进一秒，再用 30 天重放边界。
- [x] 记录改动前的结果，逐项对照以下预期。days=0 ⇒ 不过期；days=30 时 elapsed=30天 ⇒ 可读；多 1ms ⇒ 过期。启动与周期清理一致。
- [x] 提取统一保留期判断，覆盖课堂创建、初始化、访问和定时清理。保持会话与阅读的现有零天语义。材料保留期独立，禁止把零天规则套给材料。
- [x] 在演示中 0 表示跳过该类过期清理。试点配置强制正数，原始作答与最小化统计分设期限。每类记录指定起算点、时区和到期处理。
- [x] **通过条件**　保留默认 30/7 天行为，演示角色可重开，配置非法时拒绝启动。若校方批准期限不足以测六周，停止该测量范围，禁止私自延长。

```sh
npm run test:python -- backend/tests/test_retention_policy.py
```

<a id="b02"></a>

### B02　隔离试点部署并接入有期限的登录会话

**分工建议**　后端＋前端＋校方　·　**预计** 4–6 人日　·　**依赖**　[B01](#b01)

**涉及文件**　新增 backend/lexiguide/{identity,pilot_db}.py、backend/lexiguide/migrations/001_identity.sql、src/components/Student/SignIn.tsx；修改 config.py、app.py、src/App.tsx、Dockerfile、pyproject.toml

**接口与约束**　`POST /api/auth/redeem`、`GET /api/me`、`POST /api/auth/logout`；`Principal(userId,schoolId,roles)` 来自服务端会话。`GET /api/health` 只公开能力，不含身份。

- [x] 在 `backend/tests/test_pilot_identity.py` 中加入验收场景。同一邀请由两个浏览器同时兑换，再注销成功会话，并用演示链接访问试点。
- [x] 记录改动前的结果，逐项对照以下预期。同时兑换仅一次成功；注销后 /api/me ⇒ 401；pilot 的 /api/demo-classrooms ⇒ 404；未配置身份源时不允许进入试点。
- [x] 新增 `APP_PROFILE=demo|pilot`。分开域名、数据目录与凭据。试点建议由学校核验名单，教师经受控邀请开通，家长与学生分别兑换一次性邀请。复用成熟认证库或已批准的校方身份源，授权关系由本系统掌握。
- [x] 建立用户、学校、班级、成员、监护绑定和会话表。邀请短期、一次性使用，服务端只存校验值。会话使用安全 Cookie、同源写入校验、过期和注销。试点默认禁止未接入授权的接口，演示角色路由不注册。
- [x] **通过条件**　同一学生换设备可恢复本人的服务端身份。共用设备退出后看不到上一用户资料。安装包包含迁移脚本，空库与升级各跑一次。

```sh
npm run test:python -- backend/tests/test_pilot_identity.py
npm run build:pilot
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="b03"></a>

### B03　绑定资源、校验同意并覆盖全部读取入口

**分工建议**　后端＋校方　·　**预计** 4–6 人日　·　**依赖**　[B02](#b02)

**涉及文件**　新增 backend/lexiguide/{access_policy,consents}.py、backend/lexiguide/migrations/002_access.sql；修改 app.py、evidence_reading.py、materials.py、service.py、src/lib/api.ts、src/components/EvidenceReading/reading-api.ts

**接口与约束**　`authorize(principal, action, resource, purpose) → scope`，授权缺失拒绝。`POST /api/consents/{id}/revoke` 使相关授权立即失效。只读报告切到 `GET /api/pilot/attempts/{id}/report`。

- [x] 在 `backend/tests/test_pilot_access.py` 中加入验收场景。建立两个学校、每校两个班、两个家庭、一个无关联家长。长轮询挂起时撤销任教关系。
- [x] 记录改动前的结果，逐项对照以下预期。本人自练可读；同班教师只读授权范围；无关班级和家庭取不到记录；撤销后旧链接、在途响应和重连均无数据。
- [x] 建立版本化用途同意、任教和监护的生效与撤销记录，服务端生成资源归属。试点禁用客户端任填的学生身份。校方和监护人同意分别记录版本、用途、时间与撤销。
- [x] 覆盖 open、action、长轮询首次和返回前、报告、会话恢复、材料读写与预览、语音及导出。试点不返回可凭链接单独读取的报告。禁用未批准上游和未接入权限的旧接口。
- [x] **通过条件**　覆盖读、写、下载、恢复与删除的正反例。授权失败无副作用，响应不透露其他学生。首次试点只开放已检查操作，默认关闭外部模型、远程语音和材料。

```sh
npm run test:python -- backend/tests/test_pilot_access.py
```

<a id="b04"></a>

### B04　在作答提交时同步产生可留存的最小统计

**分工建议**　后端＋数据　·　**预计** 3–5 人日　·　**依赖**　[B03](#b03)

**涉及文件**　新增 backend/lexiguide/{learning_facts,projection}.py、backend/lexiguide/migrations/003_facts.sql；修改 evidence_reading.py、app.py

**接口与约束**　`append_fact(db, fact)` 唯一键 `(source,streamId,seq)`。`attempt_context` 固定主体和版本。原始事件到期只保留获准摘要，主体主动删除走 B05。

- [x] 在 `backend/tests/test_learning_facts.py` 中加入验收场景。模拟事实写入异常、同请求重放、重复消费与运行到第 42 天。
- [x] 记录改动前的结果，逐项对照以下预期。写事实失败 ⇒ 原事件也回滚；相同请求重放 ⇒ 1 条；D42 原作答可已过期，授权汇总仍为初始值；统计到期后不可查。
- [x] 试点把阅读表、作答关联和事实表放在同一 SQLite 数据库。沿用旧表结构，添加关联表，避免破坏现有按位置写入。事实表按来源去重，不随原始作答到期级联删除。
- [x] 在 `ReadingStore.submit` 同一事务写入事件与事实。其余来源走各自事务内的待投递表，消费者幂等。保留任务来源、时间、技能、题包、独立首选、提示与转助，排除文本、原图、音频和令牌。
- [x] **通过条件**　服务端时间与客户端重试不改变分母。未关联的旧记录不自动归入学生，独立统计可从合成事件重算一致。

```sh
npm run test:python -- backend/tests/test_learning_facts.py
```

<a id="b05"></a>

### B05　实现可核对的导出、删除与恢复约束

**分工建议**　后端＋前端＋运维　·　**预计** 3–5 人日　·　**依赖**　[B04](#b04)

**涉及文件**　新增 backend/lexiguide/data_rights.py、src/components/Student/DataRights.tsx、docs/operations/PILOT_DATA.md；修改 store.py、materials.py、src/lib/{store,learner-work}.ts

**接口与约束**　`POST /api/me/data-requests` 接受 `export|erase` 和 `requestId`，`GET /api/me/data-requests/{id}` 返回 `pending|running|done|failed`，敏感下载重新鉴权。

- [x] 在 `backend/tests/test_data_rights.py` 中加入验收场景。建两名学生并交错分享版本，删除甲时让第二步失败一次，重试后恢复一份旧备份。
- [x] 记录改动前的结果，逐项对照以下预期。甲的报告、附件、汇总及旧令牌均失效；乙的记录和统计不变；重放删除后甲不复现；导出不含教师私记。
- [x] 受理本人或获授权监护人的范围限定申请，记录处理状态。导出只含本人的获准内容，过滤私记、答案键与他人信息。撤销时先禁读，删除获准后执行清理，二者分开。
- [x] 建立可重试删除任务，依次处理派生统计、原始事件、作业、会话、材料、令牌与可达缓存，记录备份失效时间。恢复备份前重放删除清单。在线设备清缓存，离线设备下次登录清理并说明限制。
- [x] **通过条件**　每类存储都有测试和责任人。删除未完成不得显示成功。检查访问日志无路径令牌、学号、作文、语音或材料正文。

```sh
npm run test:python -- backend/tests/test_data_rights.py
```

<a id="b06"></a>

### B06　逐项控制材料上传与外部处理

**分工建议**　全栈＋测试　·　**预计** 3–5 人日　·　**依赖**　[B03](#b03)

**涉及文件**　新增 src/lib/redact-photo.ts、src/components/MaterialReader/PhotoReview.tsx；修改 MaterialReader.tsx、src/lib/material-api.ts、materials.py、app.py、src/lib/asr.ts

**接口与约束**　`GET /api/health` 暴露 `materialModes`；`prepareRedactedPhoto(file, masks) → Blob`。服务端按权限和实测格式接收，端侧勾选不能证明图片安全，无法保证时关闭。

- [x] 在 `backend/tests/test_pilot_materials.py` 中加入验收场景。合成页眉、手写边角、页中分数，另造无权角色、取消、崩溃重启、供应方关闭场景。
- [x] 记录改动前的结果，逐项对照以下预期。确认前文件请求=0；导出图像经像素检查无可见原字，元数据无原件；提取后源文件与 PNG 均为 0；上游关闭时调用=0。
- [x] 提供关闭、仅合成演示、已批准图片三种策略。关闭时导航、深链、上传和恢复接口同步拒绝。照片在设备端转正、裁切、框选遮盖再扁平导出，清除元数据和原文件名。
- [x] 核对姓名、班别、分数，未确认区域或无法确定结果时阻断。只发送重编码后的图片。试点关闭服务端持久图像预览，提取完成、失败、取消及重启清理均清除图像。未批准 PDF、粘贴文本、语音或联网排版各自保持关闭。
- [x] **通过条件**　实测低置信 OCR 仍须核对，允许在本机短时查看已遮挡图。照片验收失败只开放预审文本任务，保留材料专项阻断，禁止写成照片已通过。

```sh
npm run test:python -- backend/tests/test_pilot_materials.py
# 统一入口会登录有权限的合成学生并执行 check-photo-redaction.playwright.js
npm run build:pilot
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="b07"></a>

### B07　试点候选环境的恢复与授权演练

**分工建议**　运维＋测试＋校方　·　**预计** 1–2 人日　·　**依赖**　[B05](#b05) / [B06](#b06)

**涉及文件**　新增 docs/evaluations/WADE_V9_SAFETY.md、scripts/check-pilot-boundaries.playwright.js；修改 docs/operations/HONG_KONG_DEPLOYMENT.md

**接口与约束**　证据页包含 `buildId, migrationVersion, enabledCapabilities, retention, negativeCases, restoration, reviewer`。只记录批准凭据的内部引用。

- [x] 在 `scripts/check-pilot-boundaries.playwright.js` 中加入验收场景。将一份未批准的功能配置为启用，另用缺同意的身份打开阅读。
- [x] 记录改动前的结果，逐项对照以下预期。前者启动拒绝或能力关闭；后者不创建作答。恢复后无跨班访问，也不能把演示角色当作学校用户。
- [x] 在隔离环境用虚构名单走完登录、换设备、分享、撤销、导出、删除、备份恢复。记录提供方用途、是否留存及批准依据。
- [ ] 真人准入前由校方及监护流程负责人复查实际名册、批准记录、撤回渠道与期限，以最终候选版本重跑并签认。
- [x] 按数据类记录原件、派生物、期限、删除方式和失效链接。逐项标明开放、关闭、阻断。原版本回滚必须保留访问控制与删除清单。
- [x] **通过条件**　有任一越权、意外外发或删除后复现则阻断试点。该检查只放行合成数据集成，真人开始前须以最终版本重跑并核验实际同意。

```sh
npm run build:pilot
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

完成每项后，将命令输出、测试环境、失败项和回退方法写入验收记录。只暂存该任务的文件，检查 `git diff --cached --check` 后以简体中文提交。整阶段放行须再通过总计划中的阶段验收。
