# D · 三端应用与六周验证 · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal**　用同一组获准事实支持今日任务、教师跟进、家庭周报和六周配对分析。

**Architecture**　保留原始事件，按角色提供专用查询结果。先以合成数据重放六周，获准后再采集真实基线。

**Tech Stack**　React 18、TypeScript、Vite、Python 3.11、FastAPI、SQLite、pytest、Node ≥22.18、Playwright CLI。LangGraph 继续用于受约束的导师会话。

**Spec**　[Wade V9 缺口分析](../../product/wade-v9-gap-analysis.md) · [PRD 与评估](<../../product/PRD and evaluation.md>) · [交接与运行说明](../../DEVELOPER_HANDOFF.md)

## Global Constraints

- 基线 `noodle@d2c783e`。业务改动走 Python 默认入口。保留旧作答、旧题包版本与已交版本，演示与试点数据隔离。
- 英语 F1–F3 优先。每题至多 4 级提示，不代答、不代写、不做诊断或个人排名。独立测量与训练分开。375px 宽度和键盘操作均需检查。
- 真实学生接入需校方和监护人同意。未获准时仅用虚构身份和合成材料。原始录音不持久化。未批准的外部处理路径关闭。
- 本文描述计划。未勾选表明尚未交付。新增路径、接口、阈值和工程估时属于提案。每个任务单独验证，提交信息用简体中文，代码标识和专有名词保留英文。

---

[返回总计划与验收表](2027-01-01-wade-v9.md) · P0 · 5 项任务 · 17–27 工程人日

**进度（2027-01-01）**　D01–D04 功能及本机验收、D05 合成演练已完成。[逐项验收和放行条件](../../evaluations/WADE_V9_PILOT.md)列明测试、缺陷、回退和未完成的真实观察。工作区使用独立的试点组件，沿用普通站及演示站的原有数据边界。测试脚本中带有试点身份的流程由 `scripts/check-pilot.py` 自动建立隔离的 HTTPS 服务和名册。

## 任务清单

| 编号 | 可独立验收的成果 | 前置任务 | 工程人日 |
|---|---|---|---:|
| [D01](#d01) | 形成可核算的跨任务学习记录 | B04 C04 C05 C06 | 4–6 |
| [D02](#d02) | 生成有理由且可调整的每日计划 | C02 C03 C05 D01 | 3–5 |
| [D03](#d03) | 教师从周报追到题目并完成干预 | C03 C04 D01 | 4–6 |
| [D04](#d04) | 家长只收到已获准的周报和作品 | B05 C04 D01 | 3–5 |
| [D05](#d05) | 完成试点准入演练与第 0 至 6 周评估 | A06 B07 C02 C06 C07 D02 D03 D04 | 3–5 |

## 技术边界与测试样例

### 数据口径和反例

| 指标 | 分子与分母 | 排除或另报 |
|---|---|---|
| 独立首次证据正确率 | 独立首次选对且全程未转助题数 ÷ 发生选句或明确转助的独立题数 | 只打开、跳过且未转助为缺测。获准朗读等单列。主分析按学生前后配对，另报合并题数比率 |
| 每篇提示 | 已完成常规文章中的主动提示次数 ÷ 已完成常规文章数 | 自动提供、查看题意、停顿回应单列。未完篇独立报告以检查流失偏差 |
| 完成率 | 唯一已完成任务 ÷ 同期已实际开始任务 | 以首次有效学习动作计开始。预览、布置、重试和重复打开不增加分母 |
| 有效时长 | 获准的前台活动区间合并后的秒数 | 按香港自然日切分，后台与空闲不累加，缺少上报显示未知，不推断能力 |
| 教师与学生反馈 | 选择下一动作耗时、愿意主动选用的人数 ÷ 有效受访人数 | 分别列实际样本量，记录缺答和观察条件，不以点击量替代意愿 |

```python
from fractions import Fraction
pairs = [((1, 2), (2, 2)), ((1, 2), (1, 2)), ((1, 2), None)]
valid = [(a, b) for a, b in pairs if a and b and a[1] and b[1]]
delta = [Fraction(*b) - Fraction(*a) for a, b in valid]
assert len(valid) == 2 and len(pairs) - len(valid) == 1
assert sum(delta) / len(delta) == Fraction(1, 4)
```

零分母显示“无有效样本”，不绘制 0% 或下降趋势。个体配对差值的平均与合并题数比率在题量不等时可能不同，要同时报告，并写明主指标口径。

**回退**　遇到重复计数、权限混淆或日期漂移，暂停受影响的报表和推荐，保留可授权的原始单题报告。用固定时钟和同一快照重建获准事实，对账通过后恢复。

## 逐项实施

文件路径相对仓库根目录。已有文件的短名见[总计划文件索引](2027-01-01-wade-v9.md#files)。新测试和脚本随任务创建。每项先运行新增用例确认当前实现缺少预期行为，再改动并重跑。已具备行为时保留通过的回归，不人为制造失败。浏览器命令先运行一次 `npm run build:pilot`，各组使用新建的临时数据库。

<a id="d01"></a>

### D01　形成可核算的跨任务学习记录

**分工建议**　数据＋全栈　·　**预计** 4–6 人日　·　**依赖**　[B04](2027-01-01-wade-v9-pilot-safety.md#b04) / [C04](2027-01-01-wade-v9-learning.md#c04) / [C05](2027-01-01-wade-v9-learning.md#c05) / [C06](2027-01-01-wade-v9-learning.md#c06)

**涉及文件**　新增 `backend/lexiguide/{activity_log,learning_summary}.py`、`src/lib/activity-events.ts` 和 `src/components/Student/DailyProgress.tsx`。通过 PilotWorkspace、LearnerProfile 和 StudentReading 接入，个人练习与普通站访客记录隔离。

**接口与约束**　`GET /api/me/summary?from=&to=` 返 `started,completed,activeSeconds,skills,coverage`。汇总层使用香港学习日，原始时间统一 UTC。缺少时间证据返回未知。

- [x] 在 `backend/tests/test_learning_summary.py` 中加入验收场景。同日完成 1 篇、1 次写作、1 轮 5 卡，重载并补发全部请求。再加入跨日和两个标签页重叠记录。
- [x] 记录改动前的结果，逐项对照以下预期。完成活动=3，涉及技能=3，复习卡数=5；重复回执无变化。跨午夜按当地日期拆分，重叠秒数不重复。
- [x] 把阅读、写作、词卡、练习、起点检查与获准的 SRL 完成纳入同一查询。每类定义开始、完成、退出与可重入条件。内容预览、布置作业、打开空页面不计开始。
- [x] 以服务端已确认的作答、版本或复习回执作为依据。暂存和跨设备恢复沿用 activityId。有效时间只计前台活动区间，空闲 60 秒截断，播放以真实进度为准，多标签重叠区间取并集。
- [x] **通过条件**　首页、Me 和授权教师统计在同一筛选条件下一致。历史无事件粒度的数据保留未知，心情与私人文本无统计入口。

```sh
npm run test:python -- backend/tests/test_learning_summary.py
PILOT_CHECK=daily-progress npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
```

<a id="d02"></a>

### D02　生成有理由且可调整的每日计划

**分工建议**　全栈＋产品　·　**预计** 3–5 人日　·　**依赖**　[C02](2027-01-01-wade-v9-learning.md#c02) / [C03](2027-01-01-wade-v9-learning.md#c03) / [C05](2027-01-01-wade-v9-learning.md#c05) / [D01](#d01)

**涉及文件**　新增 `backend/lexiguide/daily_plan.py` 和 `src/components/Student/TodayPlan.tsx`。从 PilotWorkspace 进入已有学习活动或续做。

**接口与约束**　`GET /api/me/plan?date=` 返回 `items[{activityId,reasonCode,evidenceCount,minutes,locked}]`。`POST /api/me/plan/choices` 保存调整，已开始题包不变。

- [x] 在 `backend/tests/test_daily_plan.py` 中加入验收场景。三篇样例中推断需帮助最多，设 15 分钟预算、2 个到期词和一份明天到期的作业，另跑无历史用户。
- [x] 记录改动前的结果，逐项对照以下预期。到期作业可见，推荐解释指向推断。计划总时长不超预算，超长必做项提示拆分。少于 3 篇不画趋势，未满 14 天不推断习惯。
- [x] 先显示未完成的明确任务和临近截止的作业，随后按最近三篇可比练习的薄弱技能选文，到期词汇和短练补足预算。主题只在适合程度相同的文本间排序。
- [x] 返回至多三步及每步依据。可调易、难、主题或忽略，教师固定项不被覆盖。连续两篇表现良好后仅提议更难文本，标准由版本化规则给出。无足够记录用年级和自选偏好。
- [x] **通过条件**　拒绝后保持原档，换主题不偷偷改难度。关闭及删除习惯记录后不再引用；漏练一天无惩罚。

```sh
npm run test:python -- backend/tests/test_daily_plan.py
PILOT_CHECK=plan-reasons npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
```

<a id="d03"></a>

### D03　教师从周报追到题目并完成干预

**分工建议**　全栈＋教师　·　**预计** 4–6 人日　·　**依赖**　[C03](2027-01-01-wade-v9-learning.md#c03) / [C04](2027-01-01-wade-v9-learning.md#c04) / [D01](#d01)

**涉及文件**　新增 `backend/lexiguide/teacher_reports.py` 和 `src/components/Classroom/{TeacherToday,ClassTrends,LearnerReport}.tsx`。从 PilotWorkspace 进入班报并返回原题。

**接口与约束**　`GET /api/pilot/classes/{classId}/summary?window=week|term|year`，返回 `coverage,counts,followUps,groups`。`followUps` 带 `skillId,evidenceRef,reasonCode`。

- [x] 在 `backend/tests/test_teacher_reports.py` 中加入验收场景。制造两人进步、两人退步但平均不变的班级，加缺席一周和一名转班学生。
- [x] 记录改动前的结果，逐项对照以下预期。无作答周显示缺测，平均稳定仍能发现具体困难。无权教师不可下钻。教师确认前无分组写入，提醒重试不重复。
- [x] 把待交、待批、待复核和需跟进分开，显示可查证的观察与下一步。按周、学期、近 12 个月查询已批准范围，注明实际覆盖日期和样本。
- [x] 从汇总下钻到获准的题目、提示和学生理由。对同技能近期反复求助提出临时分组，教师确认后才发布作业或固定支援；已过期原文只显示统计及到期说明。
- [x] 由打开班报到确认首次教学动作的计时、去重和下钻返回均已自动化验收。
- [ ] **真人验收**　目标 <30 秒。记录实际参与教师数、每次耗时及观察条件。当前 0 位，不能据自动化计时判断。

```sh
npm run test:python -- backend/tests/test_teacher_reports.py
PILOT_CHECK=teacher-intervention npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
```

<a id="d04"></a>

### D04　家长只收到已获准的周报和作品

**分工建议**　全栈＋教学　·　**预计** 3–5 人日　·　**依赖**　[B05](2027-01-01-wade-v9-pilot-safety.md#b05) / [C04](2027-01-01-wade-v9-learning.md#c04) / [D01](#d01)

**涉及文件**　新增 `backend/lexiguide/family_reports.py` 和 `src/components/Classroom/FamilyWeek.tsx`。在 SchoolClassroom 选择可见范围，在 PilotWorkspace 提供预览与家庭入口。

**接口与约束**　`GET /api/pilot/children/{id}/week` 返回 `summary,coverage,homePrompt,releasedItems`。撤回指定版本只改分享状态，立即使缓存失效。

- [x] 在 `backend/tests/test_family_reports.py` 中加入验收场景。甲交 v1，教师分享，学生改交 v2。另一家庭访问，教师撤回 v1。分别检查响应体和页面。
- [x] 记录改动前的结果，逐项对照以下预期。甲家庭先只见 v1，撤回后无作品；另一家庭从未见。所有响应无教师私记、草稿、私聊、心情、原始日志和有效报告令牌。
- [x] 周报用一句话概括变化、一条具体困难、一句粤语家庭提问。支持已分享作业、词单和情境建议。逐题示例需教师逐版确认，未分享时显示无可见内容。
- [x] 严格按监护关系、授权用途与已发版本生成字段白名单。原作答和教师报告链接默认不可见。明确处理重新提交、撤回分享、换监护人和过期。
- [x] **通过条件**　学生可预览家长可见内容。缺数据时无虚构趋势，少量题目避免能力定论。两种语言表述和权限一致。

```sh
npm run test:python -- backend/tests/test_family_reports.py
PILOT_CHECK=family-release npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
```

<a id="d05"></a>

### D05　完成试点准入演练与第 0 至 6 周评估

**分工建议**　产品＋数据＋校方　·　**预计** 3–5 人日　·　**依赖**　[A06](2027-01-01-wade-v9-demo.md#a06) / [B07](2027-01-01-wade-v9-pilot-safety.md#b07) / [C02](2027-01-01-wade-v9-learning.md#c02) / [C06](2027-01-01-wade-v9-learning.md#c06) / [C07](2027-01-01-wade-v9-learning.md#c07) / [D02](#d02) / [D03](#d03) / [D04](#d04)

**涉及文件**　新增 `scripts/eval-pilot.py`、`backend/lexiguide/pilot_metrics.py` 和 `backend/tests/test_pilot_metrics.py`。更新 Measurement、题包清单、013 迁移和导出授权，复用 B07 的恢复验收。结果见[阶段 D 验收记录](../../evaluations/WADE_V9_PILOT.md)。

**接口与约束**　`.venv/bin/python scripts/eval-pilot.py --fixture paired-six-weeks` 只读合成数据。输出配对人数、题数、首次正确率、请求提示、完成率、教师用时和访谈人数。

- [x] 在 `backend/tests/test_pilot_metrics.py` 中加入验收场景。合成 3 人，甲 1/2→2/2，乙 1/2→1/2，丙缺终测。重复导入一次，并交换客户端时区。
- [x] 记录改动前的结果，逐项对照以下预期。配对 2/3，基线 2/4，终测 3/4，变化 +25 个百分点，缺测 1 人；按人计算平均变化同为 +25 个百分点。
- [x] 用固定时钟跑 D0、D14、D30、D42 和统计到期后。冻结群组、分配、题包、规则、排除条件和缺测原因。已在最终候选重跑 B07，合成测量覆盖五个独立周次。
- [ ] 按参与人核验真实学校及监护人同意、用途、期限与退出流程。
- [ ] 获准后第 0 周用 A 组基线，第 1–5 周每周同技能独立题与教师复盘，第 2 周查教师使用，第 6 周用未见 B 组。可按班预先交叉 A/B。每周核对退出、缺测和辅助安排。
- [x] **通过条件**　三端和导出同口径一致，实际数据不足则报告不足。合成样本已对账。真实样本量为 0。
- [ ] 完成真实六周观察和效果复盘。观察期不计入工程工时，合成结果不得作为学习成效。

```sh
npm run test:python -- backend/tests/test_pilot_metrics.py
.venv/bin/python scripts/eval-pilot.py --fixture paired-six-weeks
```

完成每项后，将命令输出、测试环境、失败项和回退方法写入验收记录。只暂存该任务的文件，检查 `git diff --cached --check` 后以简体中文提交。整阶段放行须再通过总计划中的阶段验收。
