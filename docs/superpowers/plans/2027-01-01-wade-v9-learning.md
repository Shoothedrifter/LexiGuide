# C · 版本化题库与跨篇学习 · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal**　学生跨篇继承同一技能的支援，教师能布置经过审核的题包，独立测量有可比的未见题。

**Architecture**　题包分公共正文、私有判据和发布清单。把内容难度、技能支援与测量模式分别保存，在开始作答时冻结版本。

**Tech Stack**　React 18、TypeScript、Vite、Python 3.11、FastAPI、SQLite、pytest、Node ≥22.18、Playwright CLI。LangGraph 继续用于受约束的导师会话。

**Spec**　[Wade V9 缺口分析](../../product/wade-v9-gap-analysis.md) · [PRD 与评估](<../../product/PRD and evaluation.md>) · [交接与运行说明](../../DEVELOPER_HANDOFF.md)

## Global Constraints

- 基线 `noodle@d2c783e`。业务改动走 Python 默认入口。保留旧作答、旧题包版本与已交版本，演示与试点数据隔离。
- 英语 F1–F3 优先。每题至多 4 级提示，不代答、不代写、不做诊断或个人排名。独立测量与训练分开。375px 宽度和键盘操作均需检查。
- 真实学生接入需校方和监护人同意。未获准时仅用虚构身份和合成材料。原始录音不持久化。未批准的外部处理路径关闭。
- 本文描述计划。未勾选表明尚未交付。新增路径、接口、阈值和工程估时属于提案。每个任务单独验证，提交信息用简体中文，代码标识和专有名词保留英文。

---

[返回总计划与验收表](2027-01-01-wade-v9.md) · P0 · 7 项任务 · 24–38 工程人日

**2027-01-01 进度**　C01–C07 已在隔离合成环境逐项验证。见[工程验收记录](../../evaluations/WADE_V9_LEARNING.md)及[题库分批覆盖和校审清单](../../evaluations/WADE_V9_CONTENT.md)。勾选代表对应工程或验证步骤已执行。未勾选部分涉及真实教学签核、实际时长和线下复核，仍禁止向真实学生发放。阶段 B 已占用 004，C 的数据库迁移为 005–008。

## 任务清单

| 编号 | 可独立验收的成果 | 前置任务 | 工程人日 |
|---|---|---|---:|
| [C01](#c01) | 把散落的双篇注册改为版本化题包目录 | A01 | 3–4 |
| [C02](#c02) | 分批交付校审题库与独立测量材料 | C01 | 2–4 |
| [C03](#c03) | 按技能跨篇继承帮助并尊重学生选择 | A01 B04 C01 | 4–6 |
| [C04](#c04) | 将演示作业升级为按班级授权的发布与提交 | A05 B04 C01 | 5–8 |
| [C05](#c05) | 建档、起点检查和跨设备进度 | B03 C01 | 4–6 |
| [C06](#c06) | 锁定独立测量和教师复核口径 | B04 C01 C03 | 3–5 |
| [C07](#c07) | 补齐双语、可读性和粤语帮助 | A04 C01 | 3–5 |

## 技术边界与测试样例

### 题包发布与学习政策

[现有题包](../../../backend/lexiguide/reading_lessons.py)和[前端书架](../../../src/lib/reading-lessons.ts)各有注册逻辑。改造后，公共目录由签核清单生成。下例为建议字段，版本号沿用现有 City 题包。年级与签核状态为测试夹具，不能当作教学定级结果。

```json
{
  "packId":"reading-01","version":"reading-01.v1","grade":"F2",
  "purpose":"practice","reviewStatus":"draft","skills":["explicit-evidence"],
  "questionIds":["friends","routine","feeling"]
}
```

**帮助决策顺序**。先确定可用能力，再计算建议。独立测量的获准例外要归入单独统计组。按当前允许能力过滤所有响应，包括此前已显示的提示、翻译和句框。教师锁定和学生操作冲突时立即重取最新政策，保留旧事件但不得再展示受限内容。

```python
def next_level(streak, hints, retries, level, locked=False):
    if locked:
        return None
    if hints >= 3 or retries >= 2:
        return level + 1 if level < 4 else None
    return level - 1 if streak >= 2 and level > 1 else None

assert next_level(2, 1, 0, 3) == 2
assert next_level(2, 1, 0, 3, locked=True) is None
assert next_level(0, 3, 0, 3) == 4
```

函数只产生建议。调用方在选证据阶段检查增辅，在完成题目且解释通过后检查减辅。连续计数只含同一技能、首选正确、主动取提示不超过一次且理由通过的题。独立题不参与训练连续计数。另将自动预览与取提示分栏显示。

**回退**　按清单停止分配问题版本，未开始的任务可撤回重发，已提交作品仍绑定原版。暂停新建议并沿用上次已确认档位。若涉及泄题则立即关闭受影响题包和测量入口，并将受影响样本标为已曝光。

## 逐项实施

文件路径相对仓库根目录。已有文件的短名见[总计划文件索引](2027-01-01-wade-v9.md#files)。新测试和脚本随任务创建。每项先运行新增用例确认当前实现缺少预期行为，再改动并重跑。已具备行为时保留通过的回归，不人为制造失败。普通站和演示站脚本需先启动本地服务并用 Playwright CLI 打开目标实例。试点脚本通过 check-pilot.py 自建临时 HTTPS 服务和虚构名册，先运行 npm run build:pilot。

<a id="c01"></a>

### C01　把散落的双篇注册改为版本化题包目录

**分工建议**　全栈＋教学　·　**预计** 3–4 人日　·　**依赖**　[A01](2027-01-01-wade-v9-demo.md#a01)

**涉及文件**　新增 backend/lexiguide/pack_catalog.py、backend/lexiguide/content/manifest.json、scripts/validate-packs.py；修改 reading_lessons.py、city_lesson.py、src/lib/reading-lessons.ts、pyproject.toml、Dockerfile

**接口与约束**　`GET /api/packs?grade=&topic=&genre=&length=` 返回 `{packId,version,title,grade,topic,wordCount,skills}[]`。`resolve_pack(packId,version)` 返回不可变对象。旧 `pack` 仍解析原版本。

- [x] 在 `backend/tests/test_pack_catalog.py` 中加入验收场景。给同一文章建两个版本，改第 2 版的句序，再删除翻译、写错证据 ID 和重复题号。
- [x] 记录改动前的结果，逐项对照以下预期。三种不合格包都拒绝发布；旧作答仍解析 v1；学生清单和 dist 无私有判据；旧版两篇读写回归通过。
- [x] 目录记录稳定内容 ID、版本、年级、题材、长度、用途、校审状态和权利来源。题目保存稳定 ID、技能、双语问题、证据集合、理由样例、4 级渐进提示和异文示例。独立题与练习分池。
- [x] 将 City、Seed 和 Ferry 经适配器读入。前端只取发布的公共字段，私有答案、理由、未开放提示及未见测量正文不进入静态包。保留历史 hash 和版本，撤下版本停止新建，旧题按批准范围只读回看。
- [x] **通过条件**　源代码、wheel 和容器都能找到目录。书架与教师选文共用同一清单，预览不创建作答。

```sh
npm run test:python -- backend/tests/test_pack_catalog.py
playwright-cli run-code --filename scripts/check-two-stories.playwright.js
```

<a id="c02"></a>

### C02　分批交付校审题库与独立测量材料

**分工建议**　教学牵头＋工程　·　**预计** 2–4 人日　·　**依赖**　[C01](#c01)

**涉及文件**　backend/lexiguide/content/、scripts/validate-packs.py；新增 docs/evaluations/WADE_V9_CONTENT.md、backend/tests/test_pack_coverage.py

**接口与约束**　清单要求 `reviewStatus=approved`、来源、复核人、复核日、适用范围和 `purpose=practice|baseline|weekly|endline`。测量分配由服务端执行。

- [x] 在 `backend/tests/test_pack_coverage.py` 中加入验收场景。把未审稿、重复正文、缺提示或在练习中暴露的独立题混入清单。
- [x] 已生成 2、6、12 篇累计覆盖表，候选常规文本 12 篇 36 题。基线、周练、终测各 3 题，跨池重复为 0。发布检查因缺真实签核按预期失败。
- [ ] 以已审可用数量为准，先复核现有 2 篇，再扩到 6 篇、12 篇常规文本。按 F1–F3、找事实、语境词义、推断排列覆盖表。V9 的第 13 个目录项和 F4–F6 内容不计为试点必要数量。
- [ ] 另备基线和第 6 周同技能等难未见 A/B 组，记录可比依据和曝光清单。周练另出题，不能复用 A/B。先教学盲答，再独立复核多解、提示泄题、混合语言和低阅读负担。
- [ ] **通过条件**　每一分批均生成覆盖表和未通过原因，样例不得冒充已审内容。12 篇只计常规文本，测量题另计。教学编写和复核工时另排。

```sh
npm run test:python -- backend/tests/test_pack_coverage.py
```

<a id="c03"></a>

### C03　按技能跨篇继承帮助并尊重学生选择

**分工建议**　后端＋前端　·　**预计** 4–6 人日　·　**依赖**　[A01](2027-01-01-wade-v9-demo.md#a01) / [B04](2027-01-01-wade-v9-pilot-safety.md#b04) / [C01](#c01)

**涉及文件**　新增 backend/lexiguide/skill_progress.py、backend/lexiguide/migrations/005_skills.sql；修改 reading_help.py、evidence_reading.py、ReadingHelp.tsx、TeacherReport.tsx

**接口与约束**　`resolve_support(context, skillId) → {level,listen,chinese,frame,hintLimit,policyVersion,reason}`；`PUT /api/pilot/learners/{id}/support/{skillId}` 带 `expectedVersion`。

- [x] 在 `backend/tests/test_skill_progress.py` 中加入验收场景。在甲文接受 3→2，乙文首题同技能，次题改为推断。另起教师锁档、旧请求和转助用例。
- [x] 记录改动前的结果，逐项对照以下预期。乙同技能=2，未见技能=3；锁定后学生不可越限，冲突返回 409；独立测量默认 1；拒绝后不立即重复提议。
- [x] 将全局 `SKILL` 降为旧版默认值，新题读取自己的 `skillId`。按学习者、技能和策略版本保存上次确认档、连续成功、决定及生效时间。题内按当前技能读取，打开作答时冻结起始状态。
- [x] 优先顺序为测量限制、获准例外、作业上限、教师锁定、学生确认、默认 Guided。限制冲突从严。降辅沿用 2 次基线，增加帮助仍按 3 次提示或 2 次选错。策略变更、拒绝和撤销防止旧事件重复触发。
- [x] **通过条件**　旧作答按当时版本重放。拒绝或撤销不污染其他学生、技能、测量题或 SRL 对话难度。老师可看到依据和解除锁定。

```sh
npm run test:python -- backend/tests/test_skill_progress.py
PILOT_CHECK=cross-pack-support npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="c04"></a>

### C04　将演示作业升级为按班级授权的发布与提交

**分工建议**　全栈　·　**预计** 5–8 人日　·　**依赖**　[A05](2027-01-01-wade-v9-demo.md#a05) / [B04](2027-01-01-wade-v9-pilot-safety.md#b04) / [C01](#c01)

**涉及文件**　新增 backend/lexiguide/{assignments,submissions}.py、backend/lexiguide/migrations/006_classwork.sql、src/components/Classroom/SchoolClassroom.tsx；修改 PublishWork.tsx、ClassLibrary.tsx、DemoClassroom.tsx、src/App.tsx

**接口与约束**　`POST /api/pilot/assignments`、`POST /api/pilot/assignments/{id}/start`、`POST /api/pilot/assignments/{id}/submissions`，提交 `expectedVersion,requestId`。`return` 与 `share` 指向确定版本。

- [x] 在 `backend/tests/test_pilot_assignments.py` 中加入验收场景。给一组学生布置 v1，发布后改组和升级文章。学生交两版，老师只分享第一版，并发重交第一版。
- [x] 记录改动前的结果，逐项对照以下预期。当时名单有任务，新加入者无旧作业；离班者无访问权。个人练习不抵交，重复提交不增版，旧版本提交不同内容 ⇒ 409。
- [x] 在试点库建立作业、分组、接收人快照、提交版本、批回与分享记录。演示适配原组件，试点以授权会话访问。发布时固定包、材料、量规、到期日、辅助上限及接收名单，使用香港本地日期展示。
- [x] 支持整班、小组、个人。机构文本可先作为附件，转成可评分任务必须创建校审题包。首次领取才建作答，避免布置时就计为开始。按作业与学生隔离个人练习。退班后即时禁读。
- [x] **通过条件**　学生主页可见待交和批回，教师看到同一份阅读证据。其他家庭零可见，已分享版本不随学生后续改稿改变。

```sh
npm run test:python -- backend/tests/test_pilot_assignments.py
PILOT_CHECK=school-classroom npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="c05"></a>

### C05　建档、起点检查和跨设备进度

**分工建议**　全栈＋教学　·　**预计** 4–6 人日　·　**依赖**　[B03](2027-01-01-wade-v9-pilot-safety.md#b03) / [C01](#c01)

**涉及文件**　新增 backend/lexiguide/learner_profile.py、src/lib/learner-sync.ts；修改 ProfileForm.tsx、StartingCheck.tsx、src/lib/{learner-work,store}.ts、src/hooks/usePracticeProgress.ts、src/components/Student/MePages.tsx

**接口与约束**　`GET/PUT /api/me/profile`、`PUT /api/me/progress/{activityId}`，均含版本。按 `learnerId,activityId,source,revision` 同步当前步骤和已确认回应，服务端解析用户。

- [x] 在 `backend/tests/test_learner_profile.py` 中加入验收场景。从设备甲部分完成 2 项，设备乙续做；在共用设备切换到另一学生；离线修改与旧版本并发。
- [x] 记录改动前的结果，逐项对照以下预期。进度只归本人；跳过不推断低能力；取消修改保留已交版本；409 保留本地副本供选择，不静默覆盖。
- [x] 在服务端保存代号、年级、目标、可用时长、兴趣、困难和偏好。设备上的字号与音色独立。支持跳过偏好、查看用途和重新评估。旧本机草稿按人确认归属后才导入，访客和课堂草稿分开。
- [x] 起点检查已实现阅读 4 题、词汇 6 词、写作 3 句、口语图片自评和 3 篇延伸阅读。结果只建议起点，独立测量另走 C06。
- [ ] 教师校审 3 篇延伸阅读并实测约 10 分钟的目标。
- [x] **通过条件**　换设备恢复阅读题号、起点回应和偏好。设备退出清理敏感草稿。档案不采集诊断，口语自评不触发录音。

```sh
npm run test:python -- backend/tests/test_learner_profile.py
PILOT_CHECK=learner-sync npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="c06"></a>

### C06　锁定独立测量和教师复核口径

**分工建议**　数据＋教学＋后端　·　**预计** 3–5 人日　·　**依赖**　[B04](2027-01-01-wade-v9-pilot-safety.md#b04) / [C01](#c01) / [C03](#c03)

**涉及文件**　新增 backend/lexiguide/measurement.py、eval/reading-reasons.json、backend/tests/test_measurement.py；修改 reading_help.py、evidence_reading.py、TeacherReport.tsx

**接口与约束**　`score_probe(events, accommodations) → {num,den,missing,transfer,cohort}`。评理由输出限定 `accepted|needs_step|unsure`；超时或不确定转人工，输入只含授权题文、问题、证据和理由。

- [x] 在 `backend/tests/test_measurement.py` 中加入验收场景。依次输入独立首次对、先错后对、选前转助、未选退出、获准朗读后答对。
- [x] 记录改动前的结果，逐项对照以下预期。主组 1/3，缺测 1，获准安排另列 1/1。首选后转助按当前 check_result 记 0/1 并标 after-pick。重复事件不得扩大分母。
- [x] 每名学生的基线、周练和终测锁定题组与技能。只读首次匹配、转助和退出事件。自动提供、主动取提示、中文释义和朗读分别记录。获准辅助另列，缺测不填零。
- [x] 把未匹配理由送教师复核，保留原判、复核和原因。先用 ≥50 条仿学生样例覆盖拼写、粵英混合、同义改写、误答和无关输入。模型评理由仅在批准后单独启用，不能回写首选。
- [x] **通过条件**　训练与独立分栏。公开误判和待复核数，未通过教学复核时仅用预审规则。两次无法匹配仍允许继续，复核不篡改历史答案。

```sh
npm run test:python -- backend/tests/test_measurement.py
playwright-cli run-code --filename scripts/check-reading-help.playwright.js
PILOT_CHECK=measurement npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

<a id="c07"></a>

### C07　补齐双语、可读性和粤语帮助

**分工建议**　前端＋教学　·　**预计** 3–5 人日　·　**依赖**　[A04](2027-01-01-wade-v9-demo.md#a04) / [C01](#c01)

**涉及文件**　修改 src/components/Settings/SettingsScreen.tsx、src/lib/{store,tts-playback}.ts、src/styles/dyslexia.css、StoryWord.tsx；新增 src/lib/text-style.ts、scripts/check-site-accessibility.playwright.js

**接口与约束**　`TextStyle` 独立于 `Help`；`resolveHelpAudio(lang, voices) → voice|null`。新增模块用相同双语词典，缺翻译在测试中报出键名。

- [x] 在 `scripts/check-site-accessibility.playwright.js` 中加入验收场景。用无粤语声音设备、最长繁中标签、375px 宽和字号 150% 重跑阅读、写作、课堂和家庭页。
- [x] 记录改动前的结果，逐项对照以下预期。正文无横向截断，主操作键盘可达，焦点可见；朗读原词无分隔符。无声音时仍能完成。
- [x] 补齐 A04 未覆盖的设置、练习、写作、词汇、课堂表单、错误与空态。分别提供字号、字距、行距、字重、行宽与字体预览及恢复默认。已接入音节、词素和词性标注，独立题关闭。
- [ ] 校方复核两篇旧文中的 6 处示例标注，并在实体设备核验粤语发音。
- [x] 支持设备粤语帮助或获准的预录短句。无声音时显示文字与重试。读屏使用未拆分的原词，选择、查词和朗读仍引用原句 ID。独立档关掉学习辅助但保留排版。
- [x] **通过条件**　帮助语言与学习内容限制分开。切换排版和音色不增加提示次数，不降低能力估计，无未经批准的外部朗读请求。

```sh
playwright-cli run-code --filename scripts/check-site-accessibility.playwright.js
PILOT_CHECK=site-accessibility-pilot npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
```

完成每项后，将命令输出、测试环境、失败项和回退方法写入验收记录。只暂存该任务的文件，检查 `git diff --cached --check` 后以简体中文提交。整阶段放行须再通过总计划中的阶段验收。
