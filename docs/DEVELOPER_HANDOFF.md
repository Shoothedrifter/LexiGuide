# LexiGuide 开发交接手册

**给子潇和后续开发者 · 2026-12-31 · 代码基线 `293333f` · 设计参照 Wade V9**

LexiGuide 面向香港初中 F1–F3 有英语阅读困难、包括读写障碍的学生。学生读一篇短文，自己选出证据句，再用自己的话解释。遇到困难可以逐步求助，也可以决定下次少用一点帮助。教师看到首次选择、提示、重试及理由，可以据此决定下一步教什么。学生能否在另一篇文章中独立找到证据，是后续试点要回答的问题。

**2027-01-01 更新**　[阶段 B](evaluations/WADE_V9_SAFETY.md)和[阶段 C](evaluations/WADE_V9_LEARNING.md)已提供独立试点入口，可用虚构名册演练邀请登录、按用途授权、两篇旧文跨篇练习、班级作业、跨设备进度、测量与复核。候选材料和真实身份流程仍待签核。下文有关存储和功能的旧说明以 2026-12-31 演示版为基线。试点数据请以[操作与恢复说明](operations/PILOT_DATA.md)为准。

## 1. 第一天把项目跑起来

从仓库根目录执行。开发环境需要 Node ≥22.18、Python 3.11 和 uv；仓库包含 npm 与 uv 锁文件。子潇在自己的克隆中检出已有远端分支即可。

```bash
git fetch origin
git switch zixiao
npm ci
uv sync --frozen --python 3.11
npm run dev
```

打开 `http://localhost:5273`。从同一来源访问 `/api/health`，应看到 `ok: true`。无模型密钥时 `mode` 为 `template`，可以完成证据阅读、教师报告、词卡、写作及虚构课堂走查。开发启动器等 Python 就绪后再启动 Vite。前端固定 5273，API 默认从 3001 找空闲端口，实际端口看终端。显式配置的 `PORT` 遇到占用会报错。[启动脚本](../scripts/dev.mjs) · [配置与命令](../package.json)

| 先走一遍 | 操作 | 看到什么算走通 |
|---|---|---|
| 两个窗口看同一次阅读 | 新浏览器档案 → Home → Start reading → Open live teacher report。保持报告窗口打开，回学生页取一次提示、选句、提交理由 | 教师窗口出现同一题的提示、选择与理由。学生页进 Settings 再回来，仍在原题。刷新报告后事件数不增加 |
| 个人练习与学校作业 | Home → Demo classroom → Create demo classroom。将 teacher、Robin 的 student、Robin 和 Kit 的 parent 链接分别放入独立浏览器上下文。教师在 Set work 发给 Robin 一份 Short email | Robin 能交版本 1。改本机草稿后，教师仍只看到已交版本。教师批回并勾选分享后，Robin 的家庭可见，Kit 的家庭看不到。再交新版，家庭仍看最后获分享的一版 |
| 查词到复习 | 在《A New City》的个人 Guided 阅读中先勾选一句，再查 bench → Back to sentence → Words → Words from my reading → 翻卡 | 原句仍被勾选；词卡保留课名和原句。一次有效复习只更新一次到期日 |

使用虚构昵称和合成作业。演示角色链接和报告链接仅供这次走查，链接本身就带访问能力。个人首页的 **Use my schoolwork** 打开学生自己的材料阅读器；老师分配的任务从演示课堂的 **My classwork** 打开。

## 2. 项目进度与依据

| 代码节点 | 已落地的变化 | 对接手的影响 |
|---|---|---|
| `74a1e56` → `77ba95b` | 《A New City》三题证据阅读、实时报告、四档帮助、可撤销的帮助变化和《On the Ferry》独立题 | V7 导航审计停在这个节点，可用它查当时的问题及预期返回路径 |
| `1e38ce6` | 接通学生五个 Tab、来源返回、阅读选句和练习草稿恢复 | 审计中“Read 没有目录”“信心页刷新回首页”等条目已有后续实现 |
| `5ef5440` | 加入《The Seed Shelf》、配套词卡、五步写作与虚构课堂；短邮件同时支持个人练习与教师指派 | 审计所列的作业模型已有演示实现。新增内容要覆盖多篇并行和同题不同指派 |
| `293333f` | Me 六个子页、练习与起点检查恢复、访客建档选择、焦点和来源返回的回归验收 | 可在这版复现下文的账户边界、版本行为和演示范围 |

代码回答“现在会发生什么”，原型回答“交互希望做到什么”，验收记录回答“当时走过哪些路径”。V7 审计链接指向另一份原型；本手册另行打开了这次指定的 **Wade prototype V9**，抽查了学生、教师、家庭及中文学科页面。原型里的 Chloe、班级成绩、时间与消息均是展示数据。[V9 公网原型](https://www.perplexity.ai/computer/a/fb7d560b-cc04-42f2-98f4-fb26dc654119) · [V7 导航审计](product/wade-v7-navigation-audit.md) · [仓库首轮验收](evaluations/WADE_V7_FIRST_PASS.md) · [产品需求与取舍](<product/PRD and evaluation.md>)

## 3. 功能地图：从界面找到代码

| 入口 | 仓库现在能做什么 | V9 参照与剩余范围 |
|---|---|---|
| **Home** | 主卡直达最近文章或原题，显示今日已完成的技能种类；另有到期词包、每日写作、起点检查和材料入口。[首页](../src/components/GoalSetter/WelcomeScreen.tsx) | V9 按年级、题材和曾求助的技能解释推荐，可换难度或主题。当前首页依据最近文章和本机记录，尚无完整推荐算法 |
| **Read** | 书架有《A New City》《The Seed Shelf》，每篇三题。可先预读、写预测，也可从首页直达。两篇各自续做；只有 City 配一题《On the Ferry》。[书架](../src/components/Student/StudentPages.tsx) · [题包注册](../backend/lexiguide/reading_lessons.py) | V9 展示 13 篇 F1–F6 文章，可按题材、年级、帮助、文类与长度筛选。实测从推荐文章经 Read first 进入首题，可选句或求提示。上线新文章还需题面、理由判据、提示与教学复核 |
| **Write** | 个人题有 My Best Day、One thing I noticed 和 A seed swap invitation。五步为 Understand → Plan（四条笔记）→ Write → Improve → Feedback。短邮件分开保留两稿的主题和正文，个人稿可离开续写，指派稿可显式交教师。[任务目录](../src/lib/writing-tasks.ts) · [写作工作区](../src/components/Writing/WritingStudio.tsx) | V9 有按年级、用途和文类选题的目录，也可打开教师任务。本地反馈是任务标准、自查与两稿对看，尚无跨文类自动评分 |
| **Words** | 读中查词带回原句，词包支持新建、编辑、星标、翻卡和听词选义。一次最多复习五个到期词。Seed Shelf 自带 shelf、label、notebook 三张来源卡。[词包界面](../src/components/Words/WordPacks.tsx) · [复习调度](../src/lib/word-packs.ts) | V9 展示个人查词包、课堂包、复习入口。V7 还描述配对和拼音节等多种方式。本地个人复习与教师布置的词汇造句各有入口 |
| **Me 与 Settings** | My page 展示档案与个人背景；How I learn 看最近课文的实际帮助记录；Trophies 从已完成课文产生；My learning 汇总会话、阅读和起点检查；Effort and mood 允许本人记录并清除当日感受；Set up 可编辑档案、进入设置。[Me](../src/components/Student/MePages.tsx) · [学习记录与心情](../src/components/Student/LearningDetails.tsx) | V9 另有作品展示、装扮与班内可见选项。当前个人页和心情留在本机。公开展示、习惯推断和长期趋势需要数据及授权 |
| **练习与起点** | 校测找线索、DSE 读通知、Word builder、中文短文找证据各有一项原创练习。阅读、词汇、写作、口语四项起点检查可分别暂离、修改与完成；口语项是自评。[练习目录](../src/lib/practice-catalog.ts) · [起点检查](../src/components/Practice/StartingCheck.tsx) | V9 的 DSE 有七个子页，游戏大厅包含 Shark Bay、Container Port 等，中文学科另有主頁、閱讀、文言、字詞、寫作、我。当前的短练成绩和完成数只描述对应任务，尚无 DSE 等级换算或完整中文课程 |
| **教师** | 两条入口：某次阅读的只读报告；虚构课堂中的 Today、Reports、Materials、Rubrics、Set work、Support cards 和 Classroom helper。可保存文本材料及量规，向一个或两个演示学生发阅读、写作、词汇或独立题，查看已交版本、写私有支持备注、批回并选择家庭分享。[课堂视图](../src/components/Classroom/DemoClassroom.tsx) · [服务端投影](../backend/lexiguide/demo_classroom.py) | V9 有周、学期、12 个月报告、建议分组、消息和备课 Pip。本地 helper 通过已交／待批事实回答固定问题。真实班级汇总、消息投递和生成式备课待建 |
| **家庭** | 虚构家庭可看本孩子最近获分享的作品版本和反馈，按类型查看过去作品，读取静态支持建议；会面笔记可编辑和复制。[家庭视图](../src/components/Classroom/DemoClassroom.tsx) · [会面笔记](../src/components/Classroom/FamilySchool.tsx) | V9 有 This week、Her work、How to help、School；作品页还展示词单和不同类型练习，首页有家校消息。接真实家庭前需实现关系绑定、同意及相应的数据投影 |
| **SRL 导师、语音与个人材料** | 旧版自我调节学习（SRL）仍可经写作、词汇等活动进入：定目标、信心前测、受约束的提问、反思、信心后测。个人材料可上传或粘贴、校对 OCR、选段、围绕原文对话，点击引用返回原修订／页／段。[会话控制](../src/hooks/useApp.ts) · [材料阅读器](../src/components/MaterialReader/MaterialReader.tsx) | V9 的 Ask Pip 是上下文入口。现有导师、八位朗读角色和停顿时主动给出两项帮助的 Pip 是三个不同功能；后者仍在模块计划中 |

## 4. 阅读、反馈与统计的判定规则

### 一道题怎样变成教师看到的记录

1. **预读与作答。** 预读、预测、回目录可以先完成。进入正式阅读时取该学习者、该题包的 `attempt`。在界面上勾选证据只改草稿，确认提交才写入 `pick`。每个动作有请求编号、版本、题号和顺序号。
2. **从证据到解释。** 服务端先判断句子，再给解释入口。理由按归一化后的预设可接受表达匹配；一次未匹配可修改，第二次仍未匹配标记 `review`，交给教师复核并可继续。普通模式两次选错后可请求教师跟进并继续。保留学生原话，未匹配本身不足以判定学生不理解。
3. **教师回看。** 报告区分未见提示而首次选对、请求提示次数、重选次数、提交理由、待复核项和独立题。Full 档自动展示第一条提示也会影响“未见提示”口径，主动点取提示另计次数。教师链接只读该次作答，学生端继续哪一篇由自己的活动索引决定。[事件处理](../backend/lexiguide/evidence_reading.py) · [教师报告](../src/components/EvidenceReading/TeacherReport.tsx)

| 帮助档位 | 证据阅读当前能力 |
|---|---|
| 4 · Full | 可听读、中文题目、句框，最多四条提示。题目打开即展示中文和第一条提示预览 |
| 3 · Guided | 常规阅读默认档。可主动听读、看中文题目、取句框，最多四条提示。个人常规阅读在 3、4 档开放已配词义的词条 |
| 2 · Light | 可主动听读、看中文题目，最多两条提示，无句框 |
| 1 · Exam-ready | 题面仅英文，关闭学习性朗读、中文帮助、句框和提示；进入时停止受限播放。界面仍可用繁中。常规阅读选到 1 档仍属常规训练 |

**改变帮助由学生决定。** 连续两题均首次选对、每题主动提示最多一次且理由获接受，才建议降一档。同题取到第三次提示或第二次选错可建议升一档。接受、保持、主动调整和撤销分别记事件。Full 的自动展示与主动取用分开记录。提示设计从题干关键词、原文位置逐步缩小范围，最后用另一段文本举例；避免把本题正确句或理由写进提示。SRL 对话另有连续三次评估的难度调整，两套计数各自维护。[帮助状态机](../backend/lexiguide/reading_help.py) · [SRL 状态机](../backend/lexiguide/state.py)

**独立题计分。** 《On the Ferry》在同一次 City 作答中单列。分母在首次选句或主动转助时产生，分子要求全程独立且首次选对。下列四种情形是改报告时的最小回归集。[口径实现](../backend/lexiguide/reading_help.py) · [已有回归](../backend/tests/test_evidence_reading.py)

| 学生行为 | 独立题记录 |
|---|---|
| 打开后未选、未求助，退出 | 缺测，不计入分母 |
| 首选前转到 Guided，后来选对 | `0/1`，保留 `before-pick` |
| 全程独立，首次选错，后来改对 | `0/1`。首次记录保留；若随后转助，另记 `after-pick` |
| 全程独立，首次选对 | `1/1`。普通三题训练、四技能起点检查另行统计 |

### 声音、语言和教学反馈

- 证据阅读由学生启动听读，界面 EN／繁中、题目中文帮助、语音识别语言和所学学科分别设置。进入独立题后，即使系统允许语音，仍服从题内策略。写作的 Independent writing 走键入，关闭口述、草稿朗读和拼写检查。旧 SRL 聊天仍可能按设置朗读新回复，修改自动播放前须分别走查这几个入口。[阅读工作区](../src/components/EvidenceReading/StudentReading.tsx) · [顶层会话与播放](../src/App.tsx)
- 设置有 16–24 px 字号、四种阅读底色、三种阅读布局，另有语速、声音和输入偏好。Me 的五种主页背景只改变个人页。最大字号、375 px、仅键盘、焦点回到触发按钮以及系统减少动态效果，都应纳入相关页面的验收。[设置](../src/components/Settings/SettingsScreen.tsx) · [学生导航](../src/components/Student/StudentNav.tsx)
- 苏格拉底导师一次只问一个简短问题，根据学生已说的内容和原文线索追问。避免代答、改写作文、复问已经给出的事实或替学生推断感受。普通导师走生成、校验、独立判定、至多一次修复、必要时本地兜底；材料导师只允许从服务端候选问题中选编号。新增“解释理由”的模型前，PRD 要求用至少 50 条真实风格的理由验证，包括拼写困难和中英混写，并保留不确定时交教师的路径。[导师规则](../skills/socratic-tutor/SKILL.md) · [Agent 架构](architecture/PYTHON_AGENT_ARCHITECTURE.md) · [产品需求](<product/PRD and evaluation.md>)
- 奖章依据可观察的行为，颜色是舒适偏好。产品取舍排除了个体排行榜、诊断筛查、机器作文打分和开放式学生聊天。游戏为可选练习，允许学生按需要求助。旧 README 中的“默认自动播报／20 分钟”和新版 PRD 的短阅读体验适用于不同流程；现有 SRL 服务的 20 分钟是软提醒，默认最多 60 轮。[产品取舍](<product/PRD and evaluation.md>) · [服务配置](../backend/lexiguide/config.py)

## 5. 数据放在哪里，改动会影响谁

| 数据 | 权威位置与标识 | 修改时要保留的行为 |
|---|---|---|
| 学生档案、外观、草稿与进度 | 浏览器 `localStorage` 保存档案／设置、个人作文、词包、练习结果等；`sessionStorage` 用于访客标识、部分位置、回合和冲突恢复。个人工作按学习者和任务区分；显示与声音偏好是浏览器设置。[本地存储](../src/lib/store.ts) · [访客迁移清单](../src/lib/learner-work.ts) | 编辑昵称／年级保留 `studentId`。建档时由学生选择是否带入本标签页的访客工作，已有目标记录不得被覆盖；新增题包或任务要检查迁移清单。清浏览器数据、换设备均会影响个人续做 |
| 阅读索引与正式事件 | 浏览器保存题包对应的 attempt、选句或理由草稿；正式事件在 `DATA_DIR/sessions/evidence-reading.sqlite3`。题包版本绑定 attempt；报告另有只读 token。[本机索引](../src/components/EvidenceReading/reading-api.ts) · [服务端事件](../backend/lexiguide/evidence_reading.py) | 同一请求重试复用 `requestId` 和原 `version`；冲突取新快照。已有 City 的存储键和 `#read-city`、`#city-report/<token>` 仍可用 |
| 教师作业、提交、批回与分享 | `DATA_DIR/sessions/demo-classrooms.sqlite3` 存班级、角色令牌、作业、每位学生的提交版本与操作回执。发布时固定所选题包及引用的材料／量规。个人稿按学习者＋任务，指派稿按角色 token＋作业 ID。[课堂服务](../backend/lexiguide/demo_classroom.py) | 个人题与同名作业不能串稿。交短邮件时含主题、正文和 `expectedVersion`；相同内容重试不增版本，仅改主题可产生新版。过期版本交不同内容需刷新，本机草稿可恢复。教师批回当前提交，可选择分享该版。家庭只读对应孩子已分享版本和评语，看不到其他孩子、私有备注或未交稿 |
| SRL 会话 | Python `FileSessionStore` 将会话状态及回执原子写入 `DATA_DIR/sessions/` 下的 JSON。服务端快照决定阶段、轮数和反思顺序；浏览器保留恢复标识及相应本机记录。[会话服务](../backend/lexiguide/service.py) · [存储](../backend/lexiguide/store.py) | 失败重试同一操作，避免生成第二次导师回复。暂离可继续同一会话，End 进入反思。当前单 Python worker，增加副本前需迁移版本条件写、回执、锁和材料队列 |
| 私有材料与引用 | 材料在 `DATA_DIR/materials/`；签名访客 Cookie 确认所有者。引用固定 materialId、revision、pageNumber、segmentId。PDF 优先取文字层，照片／扫描页本机 OCR；每个 OCR 选段要求对照原图确认。[材料服务](../backend/lexiguide/materials.py) · [材料设计](architecture/MATERIAL_LEARNING_DESIGN.md) | 资料与个人课堂草稿分属不同权限域。上传默认上限 15 MiB，PDF 最多 10 页，材料默认保留 7 天。删除材料需同步撤销关联会话。发送前设备端遮挡姓名、班别和分数仍是试点缺口 |

**导航与幂等。** 浏览器后退、前进、刷新、看上一题、改字号及 Save and leave 都是常见操作。返回时要恢复来源、题号、选句、草稿和必要的滚动／焦点；外部直达且无来源时回所属目录。只有显式动作才写学习事件或交稿。词卡答对的间隔依次为 1、3、7、21 天，答错次日重练，重复查同词保留出处及原到期日。改 URL、存储键或提交协议前先看导航和词包回归。[导航实现](../src/lib/student-navigation.ts) · [词卡调度](../src/lib/word-packs.ts) · [导航回归](../scripts/check-student-navigation.playwright.js)

## 6. 服务入口与运行约束

React／TypeScript／Vite 负责页面、输入、音频和本地草稿。Node 启动器监督 Python；运行中的业务 API 在 `backend/lexiguide/`。仓库还有旧 `server/` TypeScript 实现和对照测试，改后端行为时先走 Python 请求入口。新课文可参考 Seed Shelf：公共原文、稳定句 ID 与词义放共享题包，私有证据与理由判据放 Python。发布新版本时要让旧 attempt 和教师作业仍能解析原版本。[前端分派](../src/App.tsx) · [FastAPI 入口](../backend/lexiguide/app.py) · [公共题包](../shared/seed-shelf.json) · [服务端题库](../backend/lexiguide/reading_lessons.py)

| 从哪里排查 | 协议与常见定位点 |
|---|---|
| `GET /api/health` | 公开健康检查。所有其他业务 API 要带 `X-LexiGuide-Client: web`。此头是客户端约束；实际访问范围另由资源、Cookie 或角色令牌决定 |
| `/api/evidence-reading` | `POST /open` 创建或恢复 attempt；`POST /{attempt}/actions` 校验版本并追加事件；`GET /reports/{token}?after=<version>` 长轮询。无新事件时可仅返回版本。网络恢复不应重新提交答案 |
| `/api/demo-classrooms` | `POST` 创建一间虚构课堂。对 `/view` 的 GET／POST 带 `X-Demo-Classroom` 角色令牌。服务端检查角色与学生范围后投影；新增家庭字段时同时查教师、孩子本人、另一家庭的响应 |
| `/api/sessions` | 建会话后支持 `turns`、`end`、`reflection`、`finish`；变更按 `requestId`、`expectedVersion` 恢复或排除并发。模型与工具只参与提问，阶段和难度仍由服务端决定 |
| `/api/materials` | 先 `POST /access` 建材料访客 Cookie，再上传、取状态、读修订页和预览。写操作还校验与 `MATERIAL_ORIGIN` 一致的 Origin。生产环境需配置页面 HTTPS 来源；首页根据 health 的 `materials` 能力显示入口 |
| `/api/tts`、`/api/asr` | 后端代理语音。麦克风在 localhost 或 HTTPS 使用，设备权限和浏览器能力影响降级路径。材料阅读使用本地语音；缺语音时要保留文字流程 |

**环境与隐私。** `SILICONFLOW_API_KEY`、可选的 `SILICONFLOW_TTS_API_KEY` 都留在后端。材料联网选题 `MATERIAL_MODEL_ENABLED` 与联网排版 `MATERIAL_LAYOUT_MODEL_ENABLED` 默认关闭；前者可使用选中片段和近期对话，后者可使用提取的页面文字，启用前需明确材料获准的处理范围。OCR 依赖 Tesseract，部署镜像安装英文及繁／简中文字库。本地检查可用 `tesseract --list-langs`。香港演示部署使用 HTTPS、团队访问口令和持久卷；正式学生身份、监护人同意、访问／删除流程和处理方约定仍需落实。[配置实现](../backend/lexiguide/config.py) · [部署说明](operations/HONG_KONG_DEPLOYMENT.md) · [材料验收](evaluations/MATERIAL_DEMO_VALIDATION.md)

**三个常见排查起点**

- **首页缺少材料按钮**：在页面的同一来源打开 `/api/health`。如果没有 `materials: true`，检查后端运行模式及 `MATERIAL_ORIGIN`；如果取到 403，检查请求头、页面 Origin 和访客 Cookie。这个入口与模型是否配置密钥相互独立。
- **教师窗口里没有刚才的选择**：先确认学生已经提交选句，再从该次阅读打开带 token 的报告。直接打开空的 `#city-report` 会按当前浏览器最近文章查找作答；观察指定学生时应从那份作业的 Open reading evidence 进入。
- **修改后遇到 409**：阅读检查 attempt、pack、version；短邮件检查对应作业的最新提交版本。先保留本机草稿并拉取服务器快照，再决定是否提交修改。原请求响应丢失时按原编号重试，换新编号可能把一次学习动作记两次。

## 7. 下一轮可接手的工作

下表是按当前基线给两位开发者的建议顺序。前两项分别适合内容和交互方向，可以独立评审；真实学校接入另开里程碑。

| 建议任务 | 从哪里动手、依赖谁 | 可以验收的终点 |
|---|---|---|
| **子潇首个 PR 备选：补一篇可布置的阅读** | 与教学内容负责人 Cintia 确认原创／授权正文、技能、证据句、可接受理由、四条渐进提示和另一篇文本里的示例。按 Seed Shelf 接公共资源、服务端版本、前端书架、教师选文和词包。[题库计划](wade-v5/01-content.md) | 同一学生交替做新旧文章且两边各自续做；教师指派读取指定版本；报告中的题目、原句和理由都来自该篇。首次在学生页打开不返回答案键 |
| **比赛演示缺口：阅读停顿时的 Pip** | 从 `StudentReading` 的选句／解释、播放、录音和页面可见状态接入，先同 Noodle 核对事件口径。PRD 提议同时超过 45 秒和该生同类步骤中位数的 2 倍才提示，样本不足保留主动求助。[Pip 计划](wade-v5/08-pip.md) | 可控时钟覆盖冷启动、临界点、后台和持续听读；“我在想”后静默 90 秒；弹层不抢焦点，收起后仍是原草稿。提示本身不改变独立成绩 |
| **试点前置：身份、同意、材料与家庭权限** | Noodle 与校方确认学生－班级、教师－班级、监护人－孩子的绑定与撤销，确认查阅、删除、保留周期和上传前遮挡。演示角色继续用虚构资料。[身份计划](wade-v5/09-identity.md) · [材料计划](wade-v5/12-schoolwork.md) · [家庭计划](wade-v5/14-family.md) | 两个班、两个家庭交叉验证；更换设备能恢复获准的数据，关系撤销后失去访问。原始个人资料、教师私记和未分享稿不进入家庭响应 |
| **试点内容与证据：从一次独立题到六周对照** | 教学团队准备可比文章及理由样本。产品计划提出扩到 12 篇经校审文本，并在起点和六周后比较无辅助首次正确率。[事件与测量计划](wade-v5/03-events.md) · [教师报告计划](wade-v5/05-teacher-report.md) | 同时列有效人数、题数、转助时点与缺测；提示减少时核对独立正确率是否持平或上升。目标值与实测结果分别标注 |
| **内容扩展：V9 写作、词汇、游戏和中文学科** | 按一项可完成的任务扩展，每次确定来源、离开方式、存储键和反馈标准。先复用五步写作、带原句词卡或中文原创短练。[写作](wade-v5/13-writing.md) · [词汇](wade-v5/10-words.md) · [练习](wade-v5/15-practice.md) | 每一新入口都有内容、完成态、暂停恢复和返回路径。涉及 DSE 解释、年级映射或教学成效的文案，经教学复核再显示 |

## 8. 改完怎样验证

```bash
# 阅读或课堂相关的快速回归
npm run test:python -- backend/tests/test_evidence_reading.py backend/tests/test_demo_classroom.py

# 完整 Python + Node 回归，以及生产构建
npm test
npm run build

# 检查生产入口；在构建成功后执行
npm start
```

本次文档核对在 `293333f` 上重跑了上面两份 Python 测试，**21 项通过**。仓库最近一次 Me 与练习验收另外记录了生产构建通过、Python 739 项及 19 项子测试、Node 298 项，以及四套浏览器流程通过。这是已有验收记录，本次没有重跑全量、浏览器用例或真实模型评测。[首轮验收记录](evaluations/WADE_V7_FIRST_PASS.md)

浏览器脚本要对已启动的本地页面逐套运行，以免并发打满开发服务限流。在已装 Playwright CLI 的环境，先执行 `playwright-cli open http://localhost:5273`，再执行例如 `playwright-cli run-code --filename scripts/check-two-stories.playwright.js`。按修改内容选回归路径：

| 改动 | 优先运行 |
|---|---|
| 文章、帮助档位、独立题、教师实时性 | [City 阅读双窗口](../scripts/check-city-reading.playwright.js) · [帮助与独立题](../scripts/check-reading-help.playwright.js) · [两篇阅读隔离](../scripts/check-two-stories.playwright.js) |
| 导航、Me、显示偏好、访客迁移 | [五 Tab 与草稿](../scripts/check-student-navigation.playwright.js) · [Me 与练习](../scripts/check-me-practice.playwright.js) · [学生跨模块流程](../scripts/check-student-workflows.playwright.js) |
| 教师发布、家庭投影、个人稿与指派稿 | [虚构课堂多角色](../scripts/check-demo-classroom.playwright.js) · [短邮件两个入口](../scripts/check-short-email.playwright.js) |
| 材料解析、OCR 与出处 | [材料浏览器演示](../scripts/check-material-demo.playwright.js) · [材料后端测试](../backend/tests/test_materials.py) |

涉及模型、提示词或护栏的修改另行评测。历史同版本 Run14 的 139 条输出中仍有 3 条语义不确定，正常对话兜底率 28.125%，P50 为 4.171 秒，两项均超过当轮门槛。真实模型评测会调用付费上游并产生待复核报告；对外说明应采用对应版本的实测数据。普通自动测试、阅读事件回归和真人教学成效是三种证据。[真实模型评测与原始门槛](evaluations/TEACHING_QUALITY_E2E_EVALUATION.md)

**协作约定。** `main` 是本交接的基线，Noodle 和子潇分别已有 `noodle`、`zixiao` 分支。commit 信息使用简体中文，函数名、变量名及专有名词保留英文。建议每个 PR 写明所改入口、影响的数据或计分口径，以及实际跑过的验收路径。模块状态发生变化时，同步更新本手册的基线与相应条目，并保留历史审计原文。
