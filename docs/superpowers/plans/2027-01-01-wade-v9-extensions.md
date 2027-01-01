# E · 教学功能扩展与扩容 · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal**　根据试点数据选择词包、写作、考试、家校沟通等增量，逐项验证。

**Architecture**　各功能复用已授权的任务、版本和汇总接口。每个功能可单独关闭，扩容以负载测量为依据。

**Tech Stack**　React 18、TypeScript、Vite、Python 3.11、FastAPI、SQLite、pytest、Node ≥22.18、Playwright CLI。LangGraph 继续用于受约束的导师会话。

**Spec**　[Wade V9 缺口分析](../../product/wade-v9-gap-analysis.md) · [PRD 与评估](<../../product/PRD and evaluation.md>) · [交接与运行说明](../../DEVELOPER_HANDOFF.md)

## Global Constraints

- 基线 `noodle@d2c783e`。业务改动走 Python 默认入口。保留旧作答、旧题包版本与已交版本，演示与试点数据隔离。
- 英语 F1–F3 优先。每题至多 4 级提示，不代答、不代写、不做诊断或个人排名。独立测量与训练分开。375px 宽度和键盘操作均需检查。
- 真实学生接入需校方和监护人同意。未获准时仅用虚构身份和合成材料。原始录音不持久化。未批准的外部处理路径关闭。
- 本文描述计划。未勾选表明尚未交付。新增路径、接口、阈值和工程估时属于提案。每个任务单独验证，提交信息用简体中文，代码标识和专有名词保留英文。

---

[返回总计划与验收表](2027-01-01-wade-v9.md) · P0（原 P2） · 8 项任务 · 37–62 工程人日

**进度（2027-01-01）**　按本轮要求提前实施。起点 `noodle@af1fe0c`，应用候选 `087805d`。E01–E07 已在合成名册逐项验证，E08 完成两档本机测量。勾选只代表表述的工程范围。真实用户、未签核内容和任意外部 PDF 均未开放。见[逐项验收记录](../../evaluations/WADE_V9_EXTENSIONS.md)、[授权与回退](../../operations/PILOT_DATA.md)和[扩容条件](../../operations/PILOT_SCALE.md)。

## 任务清单

| 编号 | 可独立验收的成果 | 前置任务 | 工程人日 |
|---|---|---|---:|
| [E01](#e01) | 让教师词包进入个人复习与可选游戏 | C04 D01 | 4–7 |
| [E02](#e02) | 五步写作接分项量规与教师批改 | C04 C05 D04 | 5–8 |
| [E03](#e03) | 校测日程、倒排复习与分卷模拟 | C06 D02 | 5–8 |
| [E04](#e04) | 家校双向消息与教师备课助手 | D03 D04 | 5–8 |
| [E05](#e05) | 扩充练习、作品展示与过程奖励 | E01 D04 | 4–7 |
| [E06](#e06) | 逐页脱敏 PDF 和教材制作 | B06 C01 C04 | 4–7 |
| [E07](#e07) | 中文科独立验证 | C01 C07 D05 | 4–7 |
| [E08](#e08) | 按实测负载决定是否扩容 | B07 D03 | 6–10 |

## 技术边界与测试样例

### 各扩展的独立开关

未通过验收的功能不显示可用入口，同时在后端禁用对应操作。灰度范围按学校与活动类型配置。回退时关闭模块入口和 API。学生可在当前授权和期限内另走核身下载，已撤权或到期的内容立即排除。新模块的进度、成绩与版本相互隔离。

```python
def activity_key(learner, subject, source, task, revision):
    return learner, subject, source, task, revision

key = activity_key("demo-A", "en", "practice", "words", 1)
assert key != activity_key("demo-A", "en", "assignment-7", "words", 1)
assert key != activity_key("demo-A", "zh-Hant", "practice", "words", 1)
assert key != activity_key("demo-A", "en", "practice", "words", 2)
```

**选项顺序**　若复习脱节明显，先做 E01。教师批改负担高时先做 E02。若学校只需阅读试点，可暂不开放消息、游戏、中文科和 PDF。E08 由性能数据触发，基础设施不达标时可提前处理。

## 逐项实施

文件路径相对仓库根目录。已有文件的短名见[总计划文件索引](2027-01-01-wade-v9.md#files)。新测试和脚本随任务创建。每项先运行新增用例确认当前实现缺少预期行为，再改动并重跑。已具备行为时保留通过的回归，不人为制造失败。试点入口统一在 `PilotWorkspace.tsx`、`PreviewPage.tsx`。演示及普通入口保留原有存储和交互。各模块沿用试点会话、名册和授权，独立表保存训练内容，避免混入正式测量。先运行 `npm run build:pilot`，再在仓库根目录执行以下函数定义。试点脚本自动建立本机临时 HTTPS 服务、空库与合成名册。

```sh
check_lexiguide_preview() {
  PILOT_CHECK="$1" npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
}
check_lexiguide_preview extension-navigation
npm run test:python -- backend/tests/test_pilot_extensions.py backend/tests/test_extension_restore.py
```

<a id="e01"></a>

### E01　让教师词包进入个人复习与可选游戏

**分工建议**　全栈＋教学　·　**预计** 4–7 人日　·　**依赖**　[C04](2027-01-01-wade-v9-learning.md#c04) / [D01](2027-01-01-wade-v9-outcomes.md#d01)

**涉及文件**　backend/lexiguide/word_reviews.py、src/components/Student/WordReviews.tsx、src/components/EvidenceReading/StudentReading.tsx、015_words.sql

**接口与约束**　`POST /api/me/word-reviews` 接收 `cardId,packVersion,reviewId,mode,result`。同一复习标识只推进一次，按香港学习日算到期。

- [x] 在 `backend/tests/test_word_reviews.py` 中加入验收场景。连续成功四轮，再答错，切设备补发。课堂再次派发同词，回原文检查原句。
- [x] 记录改动前的结果，逐项对照以下预期。成功间隔依次为 1/3/7/21 天；答错次日再练；复习不因重复派发清零。
- [x] 保留独立造句任务，增加有版本的课堂词包和来源句。支持批量输入校对、复制、删除、星标。按词条关联教师派发和个人查词，分开记录掌握状态与作业完成。
- [x] 先发布同一词包的学习、翻卡、配对、拼音节、听辨与可选拼写。错词可进入短练，教师可从一表生成释义、拼写、考前复习三类活动。
- [x] **通过条件**　每轮至多 5 个到期词，允许非拼写路径完成，课堂仅收授权结果，独立测量不出现查词。

```sh
npm run test:python -- backend/tests/test_word_reviews.py
check_lexiguide_preview word-assignment
```

<a id="e02"></a>

### E02　五步写作接分项量规与教师批改

**分工建议**　全栈＋教学　·　**预计** 5–8 人日　·　**依赖**　[C04](2027-01-01-wade-v9-learning.md#c04) / [C05](2027-01-01-wade-v9-learning.md#c05) / [D04](2027-01-01-wade-v9-outcomes.md#d04)

**涉及文件**　backend/lexiguide/rubrics.py、src/components/Classroom/RubricEditor.tsx、016_rubrics.sql

**接口与约束**　`POST /api/pilot/submissions/{id}/feedback` 接收 `submissionVersion,rubricVersion,lines[],strength,nextStep,requestId`。分数由教师输入并按维度验证。

- [x] 在 `backend/tests/test_rubric_versions.py` 中加入验收场景。交一封带主题邮件后改量规，再仅改主题重交。尝试旧版批回、维度超分、未分享查看。
- [x] 记录改动前的结果，逐项对照以下预期。旧稿仍展示原量规；重交 v2；错版 409，超分拒绝。家长只见已分享稿，无机器作文评分或代写。
- [x] 量规维度、描述、满分、版本与任务的文类、读者、字数和必写点一起发布。优先邮件、记叙文、短评，其他 8 类同样提供待审样例。
- [x] 学生动笔前读标准，保留四条计划、两稿和自查。教师逐项批回一个优点和一个下一步，反馈绑定提交版本。独立写作禁语音和拼写检查。
- [x] **通过条件**　通过短邮件、个人稿和课堂稿隔离回归。11 类各有任务、两稿和批回样例，均处于待审状态。
- [ ] **开放条件**　每个新增文类至少有一套已审任务、两稿和一份批回样例，按[审核表](../../evaluations/WADE_V9_EXTENSIONS.md#writing)分批签核。

```sh
npm run test:python -- backend/tests/test_rubric_versions.py
check_lexiguide_preview rubric-writing
# 另在已打开的本机 Wade 演示站回归原流程
playwright-cli run-code --filename scripts/check-short-email.playwright.js
```

<a id="e03"></a>

### E03　校测日程、倒排复习与分卷模拟

**分工建议**　全栈＋教学　·　**预计** 5–8 人日　·　**依赖**　[C06](2027-01-01-wade-v9-learning.md#c06) / [D02](2027-01-01-wade-v9-outcomes.md#d02)

**涉及文件**　backend/lexiguide/exam_plans.py、src/components/Practice/{MockPractice,MockPaper}.tsx、017_exams.sql

**接口与约束**　`GET /api/me/exams` 返回已生效日程，`mockAttempt` 固定模式、限时、允许工具、题组和开始时间。独立练习结果与正式测量分库或分来源。

- [x] 在 `backend/tests/test_exam_plans.py` 中加入验收场景。跨香港午夜推进展示窗口，重载限时模拟、尝试启动听读和中文提示，再回普通练习。
- [x] 记录改动前的结果，逐项对照以下预期。生效前不显示，改期不重复，重载不重置时间，受限能力被后端拒绝。模拟结果不混入六周数据。
- [x] 学生可自建，教师可向指定班级发布，选择立即、提前 7 天或 14 天展示。按校测内容生成预算内步骤，支持撤回、改期和同日冲突。
- [x] 先做校测 5 类短练和 DSE 原创阅读＋写作迷你模拟，再逐项开放路线、分卷练习、主题、技巧、模拟、试卷认识和安排说明。计时默认关闭，显式选择 20 或 25 分钟。
- [x] **通过条件**　学生可选择无计时路径。只报告本次题目表现，不换算正式成绩或承诺考试安排。

```sh
npm run test:python -- backend/tests/test_exam_plans.py
check_lexiguide_preview mock-practice
```

<a id="e04"></a>

### E04　家校双向消息与教师备课助手

**分工建议**　全栈＋校方　·　**预计** 5–8 人日　·　**依赖**　[D03](2027-01-01-wade-v9-outcomes.md#d03) / [D04](2027-01-01-wade-v9-outcomes.md#d04)

**涉及文件**　backend/lexiguide/{school_messages,teacher_drafts}.py、src/components/Classroom/TeacherInbox.tsx、018_messages.sql

**接口与约束**　`POST /api/pilot/threads/{id}/messages` 以 `requestId` 去重，`POST /api/pilot/teacher-drafts` 仅返回 `draft,sources`，无发送副作用。

- [x] 在 `backend/tests/test_school_messages.py` 中加入验收场景。编辑一份会面笔记、生成辅助草稿、尝试重复发送合成消息、撤销监护关系并重开。
- [x] 记录改动前的结果，逐项对照以下预期。草稿产生消息数=0；使用测试收件箱确认发送后=1；撤销后无法读取或回复；无外部邮件或推送。
- [x] 先交付校内收件箱、结构化主题、历史回复、未读和联系人。会面笔记仍为私人草稿。教师助手先回答班级事实，再按模板做分层文本、讲义、短课与通知草稿。
- [x] 接收人由有效师生与监护关系推导。每次读取和发送都重新授权。助手展示事实来源，任何通知或材料必须经教师预览及主动确认。未批准模型只使用模板。
- [x] **通过条件**　教师看见来源与待回事项，家长不能跨孩子读线程。未获校方批准的通知渠道保持关闭。

```sh
npm run test:python -- backend/tests/test_school_messages.py
check_lexiguide_preview school-inbox
```

<a id="e05"></a>

### E05　扩充练习、作品展示与过程奖励

**分工建议**　前端＋教学　·　**预计** 4–7 人日　·　**依赖**　[E01](#e01) / [D04](2027-01-01-wade-v9-outcomes.md#d04)

**涉及文件**　backend/lexiguide/games.py、src/lib/game-catalog.ts、src/components/Practice/{GameLibrary,GameWall}.tsx、019_games.sql

**接口与约束**　`activityId,contentVersion,goal,progress,completed` 独立保存，`showcase` 只引用主动选中的至多 4 项，不含帮助记录。

- [x] 在 `scripts/check-games-privacy.playwright.js` 中加入验收场景。重复完成同一活动、刷新中途进度、用另一班查看作品、撤回后再打开。
- [x] 记录改动前的结果，逐项对照以下预期。同一完成只奖励一次，恢复原题，默认不可见。无个人排名、公开分数、倒计时或速度奖励。
- [x] 按教学目标分三批提供 V9 对应入口。先做释义、错词、拼写，再做音节、构词、词性、句序、介词，最后做证据推断、读通知和自编线索。每种有独立样例和反馈。
- [x] 复用练习存档和题包，奖励重读、解释与主动尝试，允许退出。作品精选与装扮优先私有。班级墙仅在获准时启用固定短语、教师暂停与作品撤回。
- [x] **通过条件**　逐批核实 3＋5＋3 种活动均可进入、暂停、完成、回看和返回。未获准的社交功能保持关闭。

```sh
npm run test:python -- backend/tests/test_games.py
check_lexiguide_preview games-privacy
```

<a id="e06"></a>

### E06　逐页脱敏 PDF 和教材制作

**分工建议**　材料工程＋教学　·　**预计** 4–7 人日　·　**依赖**　[B06](2027-01-01-wade-v9-pilot-safety.md#b06) / [C01](2027-01-01-wade-v9-learning.md#c01) / [C04](2027-01-01-wade-v9-learning.md#c04)

**涉及文件**　backend/lexiguide/pdf_materials.py、src/lib/redact-pdf.ts、src/components/MaterialReader/PdfReview.tsx、scripts/make-pdf-exercise.py、020_pdf.sql

**接口与约束**　`reviewedPages[{page,blob,reviewed}]` 通过后按遮挡衍生物建新修订，引用仍按修订、页和段定位。只对可公开的版本提供学生预览。

- [x] 在 `backend/tests/test_pdf_materials.py` 中加入验收场景。生成 2 页合成 PDF，第二页含隐藏文字、注释和身份字段。先只核对第一页，再发送合格衍生物。
- [x] 记录改动前的结果，逐项对照以下预期。漏审一页 ⇒ 文件请求=0；下载及提取结果无隐藏字段。二次失败、取消及删除不残留预览或可读引用。
- [x] 对内置两页合成件在设备端逐页审阅，移除隐藏文字层、注释与元数据，按批准策略只传重绘后的安全页。任一页未核对则整份阻断，保留既有页数和大小上限。
- [x] 照片和 PDF 分开开关。教师用合成件独立核验使用权、用途、难度建议和试题审核。学生私人材料不得自动转班级题库。
- [x] **通过条件**　核对图片与文字层、OCR 低置信提示、可用性、删除和版本回跳。真实 PDF 继续禁用。
- [ ] **开放条件**　校方批准来源和处理策略，并单独验证真实版式、设备、脱敏效果、残留与访问范围。

```sh
npm run test:python -- backend/tests/test_pdf_materials.py backend/tests/test_materials.py
check_lexiguide_preview pdf-redaction
```

<a id="e07"></a>

### E07　中文科独立验证

**分工建议**　中文教学＋前端　·　**预计** 4–7 人日　·　**依赖**　[C01](2027-01-01-wade-v9-learning.md#c01) / [C07](2027-01-01-wade-v9-learning.md#c07) / [D05](2027-01-01-wade-v9-outcomes.md#d05)

**涉及文件**　backend/lexiguide/chinese.py、backend/lexiguide/content/zh-Hant/、src/components/Practice/{ChineseSubject,ChinesePassage}.tsx、021_chinese.sql

**接口与约束**　`subject=en|zh-Hant` 独立于 `uiLocale`，所有进度键和技能汇总维度带学科。

- [x] 在 `scripts/check-subject-isolation.playwright.js` 中加入验收场景。英文阅读停在第二题，切繁中、再切中文科完成一题并返回英文。
- [x] 记录改动前的结果，逐项对照以下预期。切界面语言不切学科；英文仍在第二题；中文成绩不进入英文推荐、独立测量或考试统计。
- [x] 用原创白话和自编仿文言样例验证阅读，并验证辨形辨义、口语转书面语、粤语听读入口与写作步骤。
- [ ] 取得获准文言篇章，由中文教师独立审核内容、证据、反馈和支援策略。
- [x] 建立主頁、閱讀、文言、字詞、寫作、我六入口，使用学科标识隔离阅读位置、任务和技能。内容不足时仅开放已完成流程并保留预览标识。
- [ ] **通过条件**　中文教师签核的样例可闭环才开放对应入口，工时只含首轮样例，完整学科需独立估算。

```sh
npm run test:python -- backend/tests/test_chinese.py
check_lexiguide_preview subject-isolation
```

<a id="e08"></a>

### E08　按实测负载决定是否扩容

**分工建议**　后端＋运维　·　**预计** 6–10 人日　·　**依赖**　[B07](2027-01-01-wade-v9-pilot-safety.md#b07) / [D03](2027-01-01-wade-v9-outcomes.md#d03)

**涉及文件**　scripts/measure-pilot-load.py、backend/tests/test_multiworker_recovery.py、docs/operations/PILOT_SCALE.md

**接口与约束**　保存 `requestId,expectedVersion,seq` 语义。监听通知只作加速，缺通知仍按序号补拉。回退要求清点增量并补回旧库。

- [x] 在 `backend/tests/test_multiworker_recovery.py` 中加入验收场景。用合成数据在两实例间交替写同一请求，并在一实例提交后停止它，重开教师端。
- [x] 记录改动前的结果，逐项对照以下预期。同一请求一次生效，旧版 409，事件无缺口，当前 OCR 不设持久队列，忙时返回 429，原请求人重试。已记录延迟与恢复时间，未达标不得扩大试点。
- [x] 先用 6 和 24 名合成学生各配 1 名教师，测报告延迟、写入冲突、OCR 并发与拒绝、重启恢复和写锁等待。保留单 worker。
- [ ] 在获准同时在线人数和目标网络条件下复测，确认学校可接受的恢复及 OCR 等待目标。
- [ ] 只有负载或可用性不达标时，先迁移共享事务库的会话版本和回执，再接共享材料队列及跨进程报告通知。影子读核对，短时停写后切换，避免双主写入。
- [ ] **迁移触发后**　验证队列重启不重复发布。迁移前后按主体与任务核对数目、分母、授权和删除清单，回退演练通过。估算仅覆盖小规模迁移验证，正式基础设施另评。

```sh
npm run test:python -- backend/tests/test_multiworker_recovery.py
.venv/bin/python scripts/measure-pilot-load.py --learners 6
.venv/bin/python scripts/measure-pilot-load.py --learners 24
```

完成每项后，将命令输出、测试环境、失败项和回退方法写入验收记录。只暂存该任务的文件，检查 `git diff --cached --check` 后以简体中文提交。整阶段放行须再通过总计划中的阶段验收。
