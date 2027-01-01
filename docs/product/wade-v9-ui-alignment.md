# LexiGuide 对齐 Wade V9 的界面方案

2027-01-01 · `noodle@f610eae` · [在线原型](https://www.perplexity.ai/computer/a/fb7d560b-cc04-42f2-98f4-fb26dc654119) · [170 个状态索引](wade-v9-ui-inventory.md) · [本机交互图册](../../output/playwright/ui-alignment/index.html) · [离线包](../../output/playwright/Wade-V9-UI-Atlas.zip)

**建议先统一三端导航和页面布局，把“今天从哪里开始”放到首屏。** 第一批用一篇真实可练的文章贯通学生开始或续读、教师查看依据与批回、家长查看获准版本。页面共用视觉组件，个人练习、演示课堂、学校试点仍分别管理账号、权限和学习记录。保留 LexiGuide 名称、标识和现有英文／繁中内容。本文记录改造前的对照和分期建议。[P0 验收记录](../evaluations/WADE_V9_UI_P0.md)、[P1 验收记录](../evaluations/WADE_V9_UI_P1.md)和 [P2 验收记录](../evaluations/WADE_V9_UI_P2.md)分别列出三轮实现、截图与复验结果。

| 最值得先看的对照 | 原型与现状 | 建议的第一步 |
|---|---|---|
| [001 首页](../../output/playwright/ui-alignment/index.html#home) | 原型先给一项推荐。演示版也有主卡，但试点先列出整组扩展。375 宽、扩展全开时，试点第一项的「开启任务」在 y=1029 | 把第一项可执行任务提到主卡，工具移入对应栏目。保留已有的任务排序、时长、原因和教师锁定 |
| [028 阅读](../../output/playwright/ui-alignment/index.html#question2) | 原型桌面把原文和问题并排。手机先排整篇原文，问题卡始于 y=2107。试点手机题干始于 y=384 | 桌面采用原型的双栏。手机保留先见问题的顺序，给问题与原文双向跳转 |
| [131 教师今日](../../output/playwright/ui-alignment/index.html#teacher) | 原型先指出需要跟进的人。试点先打开班报，另去写作、消息和考期查待办 | 班级选择后直接给出可核实的今日待办，点人回到原题。消息和评改分别读取获准摘要 |
| [154 家长本周](../../output/playwright/ui-alignment/index.html#parent) | 原型先说本周变化和在家做什么。试点样本先显示共享作业，家庭周报在 y=1226 | 把已分享建议提到首卡，点开查看同一版本的例题和词单。资料不足时说明可见范围 |

## 1　基线、证据与取舍

从「perplexity 设计」聊天与 [V7 导航走查](wade-v7-navigation-audit.md)延续四个决定。首页快捷开始和栏目目录分开，Me 六页可返回，查词和改排版回到原题，课堂提交与个人进度各有归属。外观和实际流程以本次 V9 在线原型为准。[早期差距清单](wade-v9-gap-analysis.md)记录开发前状态。此处以当前源码、运行画面和[阶段验收](../evaluations/WADE_V9_ACCEPTANCE.md)复核哪些功能已经存在。

- **原型**　Playwright 进入 Perplexity 内的应用画面，沿可见导航、链接、表单、页签和弹层逐步操作，剔除外层网站工具栏。发现 39 个业务路由，采集 170 个桌面状态，另有 78 个手机配对状态覆盖全部路由。相同模板的其他题目、年级、筛选组合和游戏关卡未逐一穷举。编号对应图册，原型 hash 仅用于定位，不能单独恢复所有步骤。
- **现状**　对照普通版材料入口、Wade 演示版和学校试点版。试点使用本机临时学校、虚构账号及合成材料，为观察扩展，在指定测试学校开启八项能力。包含学生作答、教师查看与指定分享、家庭查看，以及课堂作文两稿和批阅画面。实际学校默认可见项会更少。对照栏是最接近的相关操作，角色、数据与功能覆盖以说明为准。
- **读图方法**　先看同尺寸首屏，再看长图、控件分组和组件尺寸。尺寸来自浏览器计算值，单位为 CSS 像素，坐标按采样时视口取整。重复标签与类名合并展示，标题保留多次出现。长图用于核对顺序，固定栏按首屏核对。图册保存在本机忽略目录，可解压离线包打开 `index.html`。本文和索引可独立阅读。
- **证据边界**　原型中的班级、奖章、统计、登录、发布及建议是示例。单次按钮响应不能证明后台持久化、教学正确性或真实发送。既有验收记载常规候选 12 篇、独立测量 7 组，正式签核分别为 0/12 和 0/7。本次没有重新执行应用全量回归、校网、真机读屏或真实学校验收。

### 三种改法

| 做法 | 对齐程度和成本 | 对现有功能的影响 |
|---|---|---|
| 只改各页 CSS | 快速收敛颜色和字号。试点首屏、教师待办、家庭周报的顺序依旧分散 | 容易通过 CSS 改变视觉顺序，却保留错误的键盘顺序。跨页状态仍需单独处理 |
| **共用页面框架，在原模块上调整内容顺序** | **推荐。** 先完成页头、导航、内容宽度、任务卡、弹层和少量页面模板，再逐模块替换 | 保留原来的读取、保存、提交和鉴权入口。每个角色可独立切回原布局，能用同一组账号和题包前后对照 |
| 统一重写路由、任务与数据模型 | 短期改动面最大。即便得到一套路由，也仍需补教学内容、游戏场景和审核 | 个人草稿、学校版本、班级权限、过期记录和旧深链都需要迁移，收益不足以支持当前界面对齐工作 |

## 2　跨页面布局与组件规范

### 框架和断点

默认视口为 1440 × 900 和 375 × 812。表中是原型实测。正文建议以相同的边距、比例和折行逻辑实现，页面高度由文案和字体推动。

| 视口宽度 | 导航和主区 | 内容布局 |
|---|---|---|
| 1021 及以上 | 顶部深色角色栏高 56，浅色排版栏高 53。左栏 216，内距 22 / 14。主区从 x=216、y=109 起，最大宽度 1160，内距上 32、左右 40、下 130 | 1440 时内容左缘 x=256，宽 1080，右边另留 64。常规主次列 642 / 402，间距 36。并列卡 526 / 526，间距 28。阅读 607 / 449，间距 24，1021 时缩到 381 / 320 |
| 761–1020 | 左栏 184，主区内距 26 / 24 / 130。顶栏不变 | 1020 和 761 的阅读内容分别宽 788 和 529，均为单栏。卡片按内容最小宽度折行 |
| 760 及以下 | 导航移至底部，375 时高 66，顶部 y=746。学生学科按钮 343 × 54，位于排版栏下。主区从 y=173 起，内距 20 / 16 / 170 | 375 时可用宽度 343。清单单列，次要操作折行或放入展开区。150% 下导航实测高 69，需动态预留底栏、安全区与悬浮求助空间 |

**三处应主动修正。** 原型在 320 宽的首页和阅读页均测得文档宽 355。375 宽的首页开始按钮始于 y=774，初始位置落入底栏区域。桌面词义层保持打开再缩屏时出现横向溢出，直接在手机打开则正常。建议角色栏按需折行，缩小装饰而保留字号，主按钮排在长理由之前。词义层在重排时重新定位，窄屏改用底部面板。检查以主文档无横向滚动、焦点和主操作始终可达为准。

### 色彩、字体与控件

| 组件 | 原型实测与状态 | 在 LexiGuide 的处理 |
|---|---|---|
| 画布和表面 | 纸底 `#FAF6EC`，卡面 `#FFFDF8`，主字 `#1F2A28`，次字 `#56635F`，细边 `#DDD6C5` | 当前学生页为 `#F8F6EE`、主字 `#1F302E`、边线 `#D9D9CA`。统一默认变量，保留用户选定的背景和高可读模式，正文纸面也跟随偏好 |
| 动作与反馈 | 森绿 `#1F5C4F`、悬停 `#174539`、薄荷底 `#DFEAE3`。主卡黄 `#F6C445`、浅黄 `#FBE9B4`。强调赭色 `#A3482A`、浅底 `#F6E1D6` | 当前绿 `#174E47`、黄 `#FFCE65`。绿底主卡配黄按钮，浅底配绿按钮。选中、待复核、失败均加文字或图标，保留键盘焦点描边 |
| 文字等级 | 英文优先 Atkinson Hyperlegible Next，另有 Noto Sans HK、Verdana。正文 18/27.9，页题 30/36、手机 26/31，主卡题 34/40.8，区题 21/27.3，问题 23/29.9，文章 20/37 | 先用已有 Atkinson Hyperlegible Reader 与系统繁中字体验证换行，补字体前核实资源。标题字重 700，按钮 600。用相对字号，保留设备现有 16–27、字距、行距、行长及字体设置 |
| 任务卡与清单 | 常用圆角 6、10、16。卡片间常见 18，栏头内距 13 / 22。编号、图标、标题理由、时长和右侧动作各有位置 | 标题可换行，号码和图标不挤压正文，窄屏动作下移。已完成、可继续、锁定、稍后做分别呈现。可交互行只保留一个主点击目标，编辑、删除等按钮独立 |
| 按钮、筛选、进度 | 实心、描边、文字三级。常规按钮约高 51，内距 10 / 20，圆角 10。紧凑图标和选项按至少 44 的触达区设计 | 当前项标明 `aria-current`，筛选公开选中态。步骤条配“第几步／共几步”。提交中锁定重复操作，失败留草稿，成功把焦点送到结果或下一题 |
| 弹窗、求助、批阅 | 通用弹窗最大宽 680，窄屏左右留 16，长表单内部滚动。右下 Pip 首页约 149 × 63，题内缩小。对话框桌面 384 × 470，手机 351 × 520 | 复用关闭、取消、焦点归还和未保存提示。Pip 依据当前题和权限列可用操作，软键盘弹起后不盖住输入或提交。禁止提示的场景不从浮窗绕行 |

落点见[学生样式](../../src/components/GoalSetter/student-home.css)、[试点样式](../../src/components/Student/pilot.css)、[阅读样式](../../src/components/EvidenceReading/evidence.css)和[显示偏好](../../src/lib/text-style.ts)。把颜色和控件规则限定在新的页面容器内。现有 `.student-home` 同时承担整页最小高度和按钮重置，直接套到试点内层会引入多余高度并改写子组件。先拆分容器和控件规则，避免新增全局 `button` 或 `h1` 覆盖。

### 导航、身份与返回

| 情境 | 目标入口 | 必须保留 |
|---|---|---|
| 英文学生 | 首页、阅读、写作、词汇、我的。校测、游戏、课堂、材料和起点从相关内容卡或全部活动进入 | 个人版保留 `#student-home`、`#read`、`#write`、`#words`、`#me` 与原有深链。试点只显示获准项目，关闭的模块无空按钮 |
| 中文科学生 | 主页、阅读、文言、字词、写作、我 | 学科与 EN／繁中独立。切换界面语言保留题干原文和作答，切回英文恢复原题。六入口在窄屏可分行，避免缩小文字 |
| 教师 | 今日、报告、教材、量规、布置、Pip。消息由今日进入，支持卡由报告进入 | 演示原有独立工具仍可直达。试点保留当前班、周期、学生、作业版次和返回位置。只在明确行动时建立干预或提交记录 |
| 家长 | 本周、作品、如何帮助、学校 | 先选获准孩子。作品详情返回原筛选与列表位置。权限撤回时清理详情、预览和过期请求，不显示上一个孩子的内容 |
| 角色与登录 | 原型角色切换、年级试看和模拟登录只给演示。试点原位置显示已登录身份、语言、排版和退出 | 保留一次性邀请、服务端角色、学校授权、共享设备会话归属。演示课堂的座位链接不能进入学校工作区，教师预览不能代学生答题 |

[个人入口](../../src/App.tsx)和[试点入口](../../src/pilot.tsx)分别装配导航。借用 [StudentNav](../../src/components/Student/StudentNav.tsx) 与 [student-navigation](../../src/lib/student-navigation.ts) 的来源、焦点和历史栈设计。试点由 [PilotWorkspace](../../src/components/Student/PilotWorkspace.tsx) 先确定角色、学员、编辑状态和允许能力，再渲染栏目。[PreviewPage](../../src/components/Student/PreviewPage.tsx) 原有八个 `#preview-*` 地址继续可用。试点通过 `hashchange` 清理当前视图，接入新导航前要先保护未保存内容，不能直接挪用个人版跳转。

## 3　学生端逐页对齐

### 首页、建档与检查　001–023

**`#home`**　[初访](../../output/playwright/ui-alignment/index.html#home) → [续读](../../output/playwright/ui-alignment/index.html#studentback) → [完篇](../../output/playwright/ui-alignment/index.html#cnreturn)。原型首访桌面整页高 2263、手机 3865。同一位置随学习阶段变化，新用户看推荐依据和调整，续读显示题号，完成后可以停止或再做一步。

| 从上到下 | 原型布局 | 现状与适配 |
|---|---|---|
| 问候、时长、推荐 | 深绿主卡从 (256, 201) 起，1080 × 381，内距 30 / 32，文字和插图 806 / 190，间隔 20。带级别、预计用时、理由、开始、调易／调难／换主题／全部 | 演示页头高 68，主卡从 y=163 起，左右约 602 / 354，标题约 58。缩小题名与引文，保留最近阅读。试点标题约 62，扩展入口从 y=307 起，计划到 y=532 才出现。移走扩展目录，同一计划的第一项直接驱动主卡 |
| 今日计划 | y=600 起，编号行列出任务、时长、原因和操作 | 演示固定项目和试点动态项目分别供数。试点沿用 `/api/me/plan` 的顺序、`activityId`、日期、版本和 `locked`。主卡与列表共用打开回调。不要固定三项，分段、跳过、额外必做、计划过期、无任务都要可见 |
| 考期和模拟 | 添加测验弹层含名称、日期、五类范围。模拟区说明与两个入口约 336 / 673 | 复用校测日程和 DSE 目录。区分老师发布与个人添加，保留改期、撤回和冲突提醒。未获准考试时收起整块 |
| 学校作业、每日话题 | 作业与话题 631 / 421，间隔 28。前者有打开、已交、加照片，后者可写三句或收词 | 作业回到原班级与接收项，照片走脱敏。写作传入真实题目和来源，保存词时检查词包权限与去重。没有话题数据就只显示作业 |
| 游戏与起点 | 游戏示意和推荐约 570 / 439，底部给起点入口 | 推荐有依据时才说“有多少词待练”。把现有进度、提醒、全部活动、口语、原有目标会话和材料入口留在对应区。不要因对齐移除原有功能 |

接入位置为 [WelcomeScreen](../../src/components/GoalSetter/WelcomeScreen.tsx)、[TodayPlan](../../src/components/Student/TodayPlan.tsx)、[DailyProgress](../../src/components/Student/DailyProgress.tsx) 和 [SchoolClassroom](../../src/components/Classroom/SchoolClassroom.tsx)。手机演示版的开始按钮目前在 y=553，可作为首屏可达的参照。试点没有可用计划时显示重试或可练目录，不能伪造推荐。

**`#welcome`**　[010–018](../../output/playwright/ui-alignment/index.html#onboard) 为左对齐的 680 宽单问题向导。进度条、问题、输入或选项、上一步／下一步、跳过和朗读固定顺序。八步依次是昵称、年级、年龄与性别、困难、信心、帮助偏好、兴趣、目标与每日时长，最后展示摘要与下一站。[ProfileForm](../../src/components/Student/ProfileForm.tsx) 负责个人档案，[LearnerProfile](../../src/components/Student/LearnerProfile.tsx) 已有学校档案、同步和冲突处理。将现有字段分步展示，编辑单项回到原设置页，跳过不覆盖已填值。年龄、性别和新的信心量表暂不采集。保留快速进入阅读的路径。

**`#check`**　[019–023](../../output/playwright/ui-alignment/index.html#check2) 将阅读、词汇、造句、看图口述拆成四个可独立开始的入口。阅读用 642 / 402 的短文与选项，词汇突出一个词，造句连续积累，口述给图、时间说明和自评。保留 [StartingCheck](../../src/components/Practice/StartingCheck.tsx) 的个人草稿和学校已有的短版、长版、续做、重做和已交回看。口述自评无需默认录音。独立测量使用 [Measurement](../../src/components/EvidenceReading/Measurement.tsx) 原有入口、题池和计分口径。

### 阅读与材料　024–048

**`#read`**　[书架](../../output/playwright/ui-alignment/index.html#read) 顶部续读卡为封面、推荐说明、开始动作三列约 190 / 649 / 151。下方有随机、纸作业、六类主题、年级及帮助方式两栏、文类和长度折叠项，最后是三列 348 宽、间隔 18 的书卡。卡片含标题、导语、文类、词数、预计时长和级别。示例从 13 篇筛至 3 篇。手机首张列表卡到 y=1577 才出现，建议默认仅展示常用筛选、结果数和清空按钮。

[ReadingShelf](../../src/components/Student/StudentPages.tsx) 的 City、Seed 与试点获准目录沿用各自来源。先用现有元数据生成书卡和结果数，缺少标签的书可在全部中找到。没有材料的年级不做可点入口，筛空提供清除条件。保留继续到原题、从目录预读、练习无帮助三种语义。未见测量题不进入筛选、随机或推荐。

**`#reader`**　[预读](../../output/playwright/ui-alignment/index.html#read-intro) → [作答](../../output/playwright/ui-alignment/index.html#question2) → [选句](../../output/playwright/ui-alignment/index.html#picked) → [理由](../../output/playwright/ui-alignment/index.html#q1reason) → [反馈](../../output/playwright/ui-alignment/index.html#q1done) → [完篇](../../output/playwright/ui-alignment/index.html#readingend)。原型在同一路由内完成三题。试点样本的两栏约 645 / 561，起于 y=326。建议对齐原型 y=275 的 607 / 449 双栏和原文宽度。左侧工具栏与纸面一体，正文内距 26 / 34 / 34。右卡内距 22、行组间隔 14，短卡随滚动保持可见，长卡允许正常滚动。

| 步骤和组件 | 推荐适配 | 必须验收的行为 |
|---|---|---|
| 返回、题序、档位、预读 | 显示来源、篇名、进度和帮助档。预测提供句首、自由输入、先听及准备好了。继续任务恢复原阶段 | [ReadingPreview](../../src/components/EvidenceReading/ReadingPreview.tsx) 不提前记答。课堂与自练同篇仍有独立作答。返回书架保留筛选、滚动和焦点 |
| 正文工具 | 听读、文字、聚焦、音节、词素、词类按空间折行。点词显示解释、听词、收藏及返回原句。手机首屏给问题摘要与“去原文”，原文旁有“回到问题” | [StoryWord](../../src/components/EvidenceReading/StoryWord.tsx) 关闭归还词的位置。改语言、字体、全屏或折叠不丢选句和草稿。只装载一套交互和一个音频实例 |
| 档位、求助与提示 | 档位弹窗展示可用范围。把“没读懂”拆为解释题意、词义、步骤，另设下一条提示。Pip 指向当前允许的动作 | [QuestionHelp](../../src/components/EvidenceReading/QuestionHelp.tsx)、[ReadingHelp](../../src/components/EvidenceReading/ReadingHelp.tsx)、[PipPrompt](../../src/components/EvidenceReading/PipPrompt.tsx) 继续区分澄清、提示、自动预览和拒绝。独立题默认不露帮助，明确转助或获准例外按服务端规则 |
| 选择、确认、理由 | 进入选句态后高亮候选，可更换，确认后才核对。正确后显示引用、输入、按能力提供口述，反馈后再进入下一题 | [StudentReading](../../src/components/EvidenceReading/StudentReading.tsx) 沿用首次尝试、重选、修订、待复核与重试。若增加把握度，须另有保存字段。选句高亮、弹层开关和重复点击都不能新增尝试 |
| 减辅与完篇 | 可接受、保持或撤销，完篇提供反思、推荐、再读或今天结束 | 原型展示连续三次条件，当前项目沿用连续两题达标的既定规则。只重排已有建议。教师锁定和测量限制优先。正式学生不可从“看教师视角”进入教师数据 |

**`#upload`**　[047–048](../../output/playwright/ui-alignment/index.html#photo2) 以作业预览、姓名／班别／分数遮挡、发送前自检分步呈现。普通版保留 [MaterialReader](../../src/components/MaterialReader/MaterialReader.tsx) 的材料学习与出处跳转。试点的 [PhotoReview](../../src/components/MaterialReader/PhotoReview.tsx) 和 [PdfReview](../../src/components/MaterialReader/PdfReview.tsx) 分开处理。先本机检查遮挡、重绘结果和用途，再明确确认。取消清掉预览，未确认不得发送文件。真实照片和任意 PDF 的开放条件沿用原限制，示例遮挡不构成完整脱敏能力。

### 写作、词汇与个人空间　049–079

| 页面 | 原型构成 | 复用和补充 |
|---|---|---|
| [049–051 写作目录](../../output/playwright/ui-alignment/index.html#write) `#write` | 年级 F1–F6、全部和五类用途、抽题、自填教师题。F2 样本有八张任务卡，三列约 349，标示文类、字数、题目和来源 | 将个人任务、学校任务与恢复草稿放在同一目录，筛选项由现有题目生成。自填题只能建个人练习，不能生成教师指派或替教师设定评分标准。每日话题带回首页来源 |
| [052–056 五步编辑](../../output/playwright/ui-alignment/index.html#wdraft2) `#write` | 理解题意 → 四格计划 → 初稿 → 改善 → 反馈。前两步宽 680，写作与帮助 642 / 402。侧栏从计划与句首切换为三项自查，末页先给一项改法、量规和原稿 | 沿用 [WritingStudio](../../src/components/Writing/WritingStudio.tsx) 和 [RubricEditor](../../src/components/Classroom/RubricEditor.tsx)。统一步骤条与“保存并离开”，保留两稿、个人／课堂归属、版本及量规快照。手机将计划和句首折叠到编辑器旁。区分自查、教师已批和已发布，提交需主动确认 |
| [057–060 词包](../../output/playwright/ui-alignment/index.html#words) `#words` | 到期入口、查词包、课程包和自建包。三列 348，详情含六模式、收藏、听词、编辑、删除、复制和多行加词 | [WordPacks](../../src/components/Words/WordPacks.tsx) 管个人包，[WordReviews](../../src/components/Student/WordReviews.tsx) 管试点复习。卡面注明来源、待复习量、最近状态和原句。个人复制件才允许独立改写，不能覆盖老师发布的版本。批量加词先检查重复和无效行 |
| [061–066 单轮练习](../../output/playwright/ui-alignment/index.html#learn2) `#words` | 学习选义、翻卡自评、词义配对、音节组词、听辨、拼写。翻卡采用 680 宽单题，题序、听词、反馈和离开位置稳定 | 让目录直达 [WordRound](../../src/components/Student/WordRound.tsx) 对应模式。保留原有错词再练、无音频提示及课堂完成记录。个人卡片依[现行调度](../../src/lib/word-packs.ts)按 1、3、7、21 天复习，翻面、切换模式或返回不重复结算 |
| [067–072 我的](../../output/playwright/ui-alignment/index.html#me) `#me` | 顶部个人资料和快捷入口，下接六个页签。主页为作品架、奖章与设计区，作品和侧栏约 642 / 402。设置页把个人答案与各项检查分开 | [MePages](../../src/components/Student/MePages.tsx) 已有六个入口及五种个人背景。按原型顺序重排，旧地址仍有效。优先呈现可验证的进度和已有作品。装扮、公开范围、朗读人物、阅读纸色为不同设置 |
| [073–078 排版试读](../../output/playwright/ui-alignment/index.html#fit) `#fit` | 介绍三种样式 → 三轮准备、试读、理解题和舒适度 → 比较结果。采样出现“过快，无法比较” | 属于新增流程。先支持本机试读和手选。正式比较需可比短文、理解题、有效计时和无结论状态。只在用户确认后应用，不把阅读速度当学习成绩 |
| [079 排版设计](../../output/playwright/ui-alignment/index.html#style) `#style` | 左侧实时样张、右侧设置 642 / 402。五种预设、五种字体、字号、字距、行距、行长、纸色、墨色、粗体、重置及全站应用 | 复用 [DeviceSettings](../../src/components/Settings/DeviceSettings.tsx) 和 [SettingsScreen](../../src/components/Settings/SettingsScreen.tsx)。顶栏 90／100／115／130／150% 为快捷值，旧的连续值进入后不自动取整。保留试听、语速、输入语言和减少动态效果。手机把样张和正在调整的控件放在一起 |

**我的六个页签要分别定义数据来源。** 主页展示本人选定作品。学习习惯显示依据和观察开关，试点已有至少 14 个阅读日才显示时段规律的条件及删除入口。奖章按实际获得记录显示。我的学习按活动拆开次数、提示和独立表现，标明可用分母。努力与心情中主动填写的心情保持私有，班墙沿用 [GameWall](../../src/components/Practice/GameWall.tsx) 的发布范围。设置编辑个人答案并进入检查。没有真实记录时解释如何开始，不能填入原型的 7/30 奖章或四周曲线。

### 校测与 DSE　080–100

- [`#exams` 校测和 DSE](../../output/playwright/ui-alignment/index.html#school2)　用两级页签代替一次铺开所有选项。校测先给考期和五项训练，再给临考建议。DSE 下分路线、分卷练习、话题、技巧、迷你模拟、试卷介绍和应考支持。路线无起点数据时给检查入口。个人版从 [PracticeHub](../../src/components/Practice/PracticeHub.tsx) 接入，学校版保留 [MockPractice](../../src/components/Practice/MockPractice.tsx) 的八类视图、香港日期、按期显示和改期冲突。支持说明不能替代学校批准。
- [`#drill` 短练](../../output/playwright/ui-alignment/index.html#gen)　680 宽单题区。语法填空、阅读推断、段落修改用选项，听写要有重听与分段，口述显示话题和自评。DSE 作者态度、语境词义沿用短练模板，提纲跳到写作计划，模拟独立阅读回到阅读器。返回恢复分卷和话题，未授权的录音与帮助不展示。
- [`#mock` 模拟](../../output/playwright/ui-alignment/index.html#mockstart)　设置先选不限时、20 或 25 分钟。阅读为 642 / 402，写作为 680 单栏，结果按题回看。原型样本六题阅读加写作，试点样本两题加邀请写作。[MockPaper](../../src/components/Practice/MockPaper.tsx) 用实际题数、开始记录、剩余时间和提交状态。允许分步显示，切页和刷新不重置时钟。保留超时、断网恢复和防重交，不把自练结果写成正式测量。

### 游戏、练习与中文科　101–130

[`#games` 目录](../../output/playwright/ui-alignment/index.html#games2) 桌面高 3521。顶部推荐，其后按词义、拼写、句子和阅读目标分组，底部是港湾故事、章节、装饰与奖励。当前 [GameLibrary](../../src/components/Practice/GameLibrary.tsx) 为三列练习卡和主题切换。[现有目录](../../src/lib/game-catalog.ts) 有 11 类、每类两步。先调整分组、卡面、难度说明和继续入口。没有解锁数据时不绘制虚假的关卡进度。

| 原型操作 | 现有训练可复用的部分 | 需要单独设计或验证 |
|---|---|---|
| [`#play` 夜市、雾夜](../../output/playwright/ui-alignment/index.html#market) | Meaning match、Second look 提供词义和错词复习 | 原型先选提示、容错、加倍或不用道具，再进入场景和选项。道具效果、雾量与连胜没有等价记录 |
| [`#play` 鲨鱼湾、接字母、招牌](../../output/playwright/ui-alignment/index.html#shark) | Spelling desk 和 Syllable steps 覆盖拼写与排序。Word workshop 的构词练习另保留 | 接字母的时机、移动、碰撞与拼写回合需要新交互。提供键盘、无计时和减少动态效果的等价操作 |
| [`#play` 货柜、电车、位置](../../output/playwright/ui-alignment/index.html#tramplay) | Parts of speech、Sentence shuffle、Preposition path | 容器归类、车厢顺序、位置图要补画面和状态。拖放须有点击选取、移动与撤销 |
| [`#play` 案件、渡轮](../../output/playwright/ui-alignment/index.html#caseplay) | Evidence hunt、Notice board 已有依据选择 | 补线索板和情境决策。游戏提示和分数不可混入独立阅读成绩 |
| [`#clue` 出题和解题](../../output/playwright/ui-alignment/index.html#clue) | Make a clue 可写私人谜题 | 选秘密、写线索、读他人故事、回答分开呈现。分享给别人需要发布范围和撤回机制，先保留私人练习 |

中文科使用 [ChineseSubject](../../src/components/Practice/ChineseSubject.tsx) 的六入口和 [ChinesePassage](../../src/components/Practice/ChinesePassage.tsx) 的内容能力。当前有四组样例，不能据此承诺完整学科。繁中界面切换继续保留英文科进度。

| 页面 | 结构与交互 | 适配顺序 |
|---|---|---|
| [116 `#cnhome`](../../output/playwright/ui-alignment/index.html#chinese2) | 中文推荐 532 / 462、今天三步、默书与课堂 624 / 416、四张能力卡 | 先把已有四组任务按进度排入卡片。默书计划与中文课堂指派有独立来源后再接入 |
| [117–121 `#cnread`](../../output/playwright/ui-alignment/index.html#cnread) | 记叙文和实用文切换，左侧文章、粤语朗读、词距行距与查词，右侧预读至选句 | 复用阅读布局，保持中文内容、词边界、题目和进度独立。选择题与原文选句需分别定义判据 |
| [122–123 `#cnwen`](../../output/playwright/ui-alignment/index.html#cnwen) | 760 宽文言区，逐句听读、可点字词、释义和下一步 | 从已有样文接入逐句音频与注释。无对应音色时保留文本。新增释义和问题需校审 |
| [124–126 `#cnword`](../../output/playwright/ui-alignment/index.html#cnword) | 760 宽练习区，换部首、一字两义、听音砌字 | 共用模式切换和反馈，分别绑定部件选项、语境与组合判定。英文音节拆分不适用于汉字 |
| [127–129 `#cnwrite`](../../output/playwright/ui-alignment/index.html#cnwrite) | 口语转书面语、句子铁路、带句首提示的周记，含检查口语词和提交 | 先接已有写作任务，保持草稿。句序、口语词诊断、交给教师要分别补内容规则及接收人 |
| [130 中文 `#me`](../../output/playwright/ui-alignment/index.html#cnprofile) | 复用个人主页、作品、奖章和外观 | 展示中文科既有进度，个人外观可复用。英文与中文的练习分母、题号和推荐互不覆盖 |

## 4　教师端逐页对齐　131–153

### 先看待办，再追溯依据

| 页面 | 原型布局与组件 | 现状和建议 |
|---|---|---|
| [131–134 `#class` 今日](../../output/playwright/ui-alignment/index.html#teacher) | 桌面高 2559、手机 4363。日期班级、结论、布置和问 Pip 在上。四格指标各约 270 宽，后接家长消息、班级变化与跟进 642 / 402、进行中、作文批阅、考期、备课 | [TeacherToday](../../src/components/Classroom/TeacherToday.tsx) 打开报告后已有跟进、待交、待批、理由复核。把选择班级和必要摘要前移。消息、作文和考期经授权各给数量和直达链接。手机先排需要动作的学生。点开查看与确认提醒、批回分别处理 |
| [133 `#inbox` 家校消息](../../output/playwright/ui-alignment/index.html#inbox) | 家庭列表 270、会话 782，含待回复标志、消息气泡、输入和回复 | [TeacherInbox](../../src/components/Classroom/TeacherInbox.tsx) 已有联系人、主题、消息预览和私人笔记。窄屏从列表进单会话，返回恢复联系人。发送前核对家庭，未发送草稿不随切换串到其他人 |
| [135–137 `#report` 班报](../../output/playwright/ui-alignment/index.html#teacher-report) | 本周三块统计约 347 宽，接水平与帮助、分组、量规。学期加同一学生起点与当前、技能和行动。近十二个月保留可比趋势 | 演示沿用 [ClassTrends](../../src/components/Classroom/ClassTrends.tsx)，试点沿用班报周期。区分学生人数、任务数、有效题数和配对人数。标明实际覆盖日期，过期或缺基线时不绘制增长。跨量规统计需要同版同标准 |
| [138–139 `#student` 学生报告](../../output/playwright/ui-alignment/index.html#studentreport2) | 姓名和周期、技能分项、各技能帮助和锁定、每篇提示、阅读偏好、学生原话、事件与下一步，主次列 642 / 402 | [LearnerReport](../../src/components/Classroom/LearnerReport.tsx)、[SkillSupport](../../src/components/EvidenceReading/SkillSupport.tsx) 与 [TeacherReport](../../src/components/EvidenceReading/TeacherReport.tsx) 保留题目、证据、提示和尝试时间线。先查看再确认调档。返回保留班级、周期、访问记录及未确认选择 |
| [140 `#support` 支持卡](../../output/playwright/ui-alignment/index.html#support) | 切换学生、双列八项课堂安排、会面笔记和可见范围。含加时、听读、单段、大字、朗读安排、分步指引、口答和免抄写 | 现有支持档、已获准听读和教师笔记只覆盖一部分。新增项目先明确谁能记录、谁能看、何时生效。课堂建议或私人会面笔记不能直接授予考试便利或开放独立题工具 |

**避免阅读即写入。** 学校今日页原本由用户触发班报访问。若首页需要自动加载摘要，使用只读查询，保留现有访问和干预计时的起点。只挂载一个班报订阅，切班清理上一班请求。查看原题、复制摘要、预览消息、确认提醒和正式布置要分别有明确结果。

### 教材到发布

| 页面 | 原型布局与组件 | 复用边界与缺口 |
|---|---|---|
| [141 `#materials` 教材](../../output/playwright/ui-alignment/index.html#teacher-materials) | 长页高 3935。左侧添加、右侧说明，含标题、用途、年级、粘贴／文件、难度检查、使用权和去名确认。下方文库按年级列预览与布置 | 演示 [ClassLibrary](../../src/components/Classroom/ClassLibrary.tsx) 和学校 PDF 工房分别接入。分清可计分题包、教师文本、参考附件。未生成受审题目时仅作为参考。试点个人材料入口与教师同名页面分开解析 |
| [142 `#mat` 学生预览](../../output/playwright/ui-alignment/index.html#materialsview) | 阅读面板展示文章和工具。采样中导航切到学生视角 | 明确标注教师只读预览。保留教师身份、文库筛选及未保存表单，模拟排版和获准工具，不能创建学生作答或写进学生历史 |
| [143 `#gmake` 游戏生成](../../output/playwright/ui-alignment/index.html#gamecreate) | 642 / 402。先选拼写、词义或考前复习，再选包或粘贴、命名。右侧看词、下方看已发布 | 从教师词包的检查与预览开始。游戏还需校验最低词数、适用题型、内容版本、班级对象和撤回。没有游戏发布接口时保留正常词包布置 |
| [144 `#links` 外部游戏](../../output/playwright/ui-alignment/index.html#links) | 链接或嵌入代码、显示名、说明、班级列表、词包复制 | 新能力。先评估允许来源与可导出字段，预览纯词表。不能直接执行外部嵌入代码、传学生身份或默认对外发布 |
| [145–146 `#rubrics` 量规](../../output/playwright/ui-alignment/index.html#teacher-rubrics) | 左侧两个示例模板、使用／复制，右侧名称、每项上限、分行描述、文本导入与保存 | 试点已有 11 类候选和分项编辑，保留各项不同上限及版本。先提供只读模板和复制草稿，再做导入预览与逐行纠错。旧作业仍用发布时的量规 |
| [147–151 `#assign` 布置](../../output/playwright/ui-alignment/index.html#teacher-assign) | 642 / 402，两栏组织任务类型、具体内容与日期、对象和允许帮助。可由报告预填 | 统一外观和发布前核对。阅读走 [PublishWork](../../src/components/Classroom/PublishWork.tsx) 或试点课堂，写作走量规，词包走词汇，考试走日程。按各模块真实权限展示全班、小组或个人，不扩大发布范围 |
| [152–153 `#helper` 教师助手](../../output/playwright/ui-alignment/index.html#teacher-helper) | 左侧问答 667、右侧快捷区 381。四类班级问题，七类产出为量规、分级文本、家长消息、游戏、短课、工作纸和公告 | 先接现有课堂工具、班报依据和校内消息的备课草稿。没有来源的结论不提供。生成、编辑、预览、确认发布分开，未实现的产出按实际能力隐藏 |

布置表单只共享真正相同的字段。阅读选题包和版本，写作选文类、读者、字数、必写点与量规，词汇选词包和活动，考试填日期、范围、何时显示与复习说明。修改类型保留分支草稿，预览明确班级、接收者、任务、日期和允许工具。提交失败允许重试，收到成功回执后刷新列表和学生待办。批阅弹窗按同一提交版本显示原稿、量规与反馈，批回学生和分享家庭仍是两个决定。

## 5　家长端逐页对齐　154–170

| 页面 | 原型布局与组件 | 实施建议 |
|---|---|---|
| [154–157 `#parent` 本周](../../output/playwright/ui-alignment/index.html#parent) | 高 3255，手机 5964。首卡结论、建议和插图，四个页内锚点。三类困难可展开，后接四项数字、五项技能、学期摘要、已批作品、家庭对话、消息、考期、鼓励与数据说明 | [FamilyWeek](../../src/components/Classroom/FamilyWeek.tsx) 已有变化、困难、时间范围、作业与题数、共享例题、词单及建议。先用这些信息组成“一件能做的事”和一个例子。手机按需展开，其余锚点只在有内容时出现。五技能跨度与学期结论需要另外的数据依据 |
| [158–159 `#pwork` 作品与词单](../../output/playwright/ui-alignment/index.html#parent-pwork) | 作品可按阅读、拼写、写作筛选，行内为类型、标题来源、时间、结果、打开。词单按新词、学习中、快掌握、记住了筛选并支持听词 | 合并展示获准的共享条目，保留来源和版本。只有分享了词表时显示相应词，不能从私人复习记录推断熟练度。手机结果换行，不截断版本标识 |
| [160–163 `#pitem` 作品详情](../../output/playwright/ui-alignment/index.html#pdetail2) | 阅读左右约 468 / 584，原文与逐题反馈并排。拼写列目标词、作答和判定。写作依次为题目、作品、量规和教师评语。末尾可追问 | 按分享内容决定展示完整作品或指定例题。缺少授权时不查询完整原答。显示“共享版本”和日期，改交 v3 不替换已分享 v2。追问只预填允许引用的信息 |
| [164–165 `#tips` 家庭建议](../../output/playwright/ui-alignment/index.html#parent-tips) | 六类情境三列各 352，选中后给原因、三步、可说的话、避免事项、角色分工和与教师沟通 | 先展示随作业发布的生活建议及已审阅的通用说明。补齐作业冲突、慢读、默写、自我否定、难开始和易遗忘的内容后再成册。切换情境不写孩子的学习标签 |
| [166–170 `#school` 学校](../../output/playwright/ui-alignment/index.html#parent-school) | 左侧表单 569、右侧会话 475，下方联系人与常见问题。反映困难、提问、好消息和约见共四种意图，字段随选择变化 | 演示 [FamilySchool](../../src/components/Classroom/FamilySchool.tsx) 的私人记录与试点校内信箱分开。沿用预览、明确发送、校内收件人与私记。约见只是请求，不能显示为日历已预约。学校联系方式和问答按实际配置呈现 |

家长端共用同一份受众和版本校验。保留 `useFamilyRelease` 的撤权刷新和丢弃迟到响应，退出、解绑、监护关系变化、撤回及过期后清掉列表与详情。未分享、资料不足、离线和无权限使用不同提示。继续保留 [DataRights](../../src/components/Student/DataRights.tsx) 的同意、导出和删除入口。逐题作答、私人笔记与班级数据不随版式合并而扩大可见范围。

## 6　安排开发和验证

以下优先级只用于界面改造。正式教学、材料与真实数据的放行条件仍见[既有验收](../evaluations/WADE_V9_ACCEPTANCE.md)。[首批实施清单](../superpowers/plans/2027-01-01-wade-v9-ui.md)列出了改动位置、前置测试、实施次序与回退办法。

| 顺序 | 可独立验收的结果 | 需要补充的能力 |
|---|---|---|
| P0.1 框架与学生首页 | 两种运行入口复用页面框架。原有链接能回到原处，学生首屏能开始第一项，关闭的能力不出现 | 主要改前端布局与展示条件。沿用已有计划，不新建推荐算法 |
| P0.2 阅读与课堂 | 目录 → 预读 → 选句 → 理由 → 反馈 → 续读。教师能区分同篇个人与课堂作答，查看依据并批回 | 整理现有目录元数据、阅读样式和来源状态。题库扩量另排 |
| P0.3 教师与家庭 | 教师今日先给有依据的待办，已分享的家庭建议和例题直接可见。撤回后即时失效 | 先呈现现有班报和周报字段。消息、写作、考试的汇总若无只读接口，先提供独立入口，后补按班授权的数量查询 |
| P1 模块对齐 | 我的与设置、写作、词汇、校测、游戏、中文科，以及教材、量规、布置、家校沟通按上表接回原流程 | 每次改一个目录和它的详情，保留旧链接。新增跨模块推荐前先定义任务来源、完成事件、重复提交和统计口径 |
| P2 新功能与内容 | 逐项评估排版试读、完整文库、教师生成与外部游戏、场景玩法、完整中文内容、五技能家庭趋势 | 需要各自的内容、授权或状态模型。没有可用记录时不显示演示数字、虚构已分享作品和无法完成的按钮 |

### 改版前后用同一批任务复验

以下为分期复验清单，各轮实际执行范围见上方验收记录。现有用例位于 [scripts](../../scripts/)，表内为 `check-*.playwright.js` 的中间名。应保留原业务断言，在相同数据下增加布局与键盘断言。执行入口见[浏览器检查](../../scripts/check-wade-browsers.py)及[试点环境](../../scripts/check-pilot.py)。

| 验收对象 | 建议用例 | 放行条件 |
|---|---|---|
| 布局与导航 | student-navigation、student-workflows、wade-entry、me-practice、site-accessibility、site-accessibility-pilot、extension-navigation | 320、375、760、761、1020、1021、1280、1440 宽检查。默认和 27px、英文和繁中、键盘和触控。主文档无横滚，无浮窗遮挡，展开和关闭后焦点正确。375 × 812 默认字号下首页主操作完整可见 |
| 建档与计划 | learner-sync、plan-reasons、daily-progress | 两台设备冲突有选择，未保存可重试。无任务、必做、续做、完成、过期、部分完成分别有去向。只看计划或换题不产生作答 |
| 阅读与测量 | city-reading、reading-help、reading-pip、reading-rollback、two-stories、cross-pack-support、measurement | 英繁切换、断线重试、撤销减辅、教师锁档和转助保持原语义。原文与问题可来回，独立题不可借助全局控件越权。首次、重试和提示数前后一致 |
| 教师与家庭 | demo-classroom、school-classroom、teacher-intervention、family-release、school-inbox、p0-journey | 跑一次自练与同篇作业、改交、分享旧版、撤回、另班访问和旧标签换账号。姓名、作品、评语与统计只在本次允许的范围内出现 |
| 扩展 | short-email、rubric-writing、word-assignment、mock-practice、games-privacy、subject-isolation | 关、单开、组合开三种配置。作文同版批阅，词卡不重复计，模拟时钟连续，游戏结果隔离，换科可回原题 |
| 文件与身份 | material-demo、photo-redaction、pdf-redaction、pilot-login、pilot-boundaries | 依各脚本原有环境运行。照片和 PDF 未确认前文件请求为零，取消回收预览。功能关闭后深链与直接请求均不能恢复权限 |

**判定视觉差异时先对齐数据与任务。** 冻结相同字体、语言、授权和样例，记录页面结构、首个可操作位置、栏宽、换行、焦点和滚动。原型与当前系统的文章和姓名不同，不用整页像素相似度替代业务验证。若出现跨身份内容、重复提交、测量泄题、草稿丢失或无法退出的弹窗，停用该页新布局并按旧入口核对同一记录。视觉回退不得关闭鉴权、恢复旧快照或回滚已发生的学习行为。
