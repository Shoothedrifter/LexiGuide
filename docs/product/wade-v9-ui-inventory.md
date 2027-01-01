# Wade V9 逐页核对索引

2027-01-01 · [分析与适配建议](wade-v9-ui-alignment.md) · [本机截图图册](../../output/playwright/ui-alignment/index.html)

从可见入口遍历到 39 个原型路由，选取 170 个有区分度的页面状态。桌面按 1440 × 900 采样，其中 78 个状态另有 375 × 812 样本，覆盖全部 39 个路由。章节内页面按任务排列。多种题目、文案和同构弹窗合并说明。

表中高度为原型文档总高，单位为 CSS 像素，包含上下留白。弹窗沿用背景页高度。手机列的「—」表示未为该状态配对。“个人或演示 / 试点”列是 LexiGuide **相关场景**，从左至右为个人或演示、试点，不代表功能等价。「—」表示未找到匹配画面。试点的「工作区」包含不同角色和折叠状态，查看图册可辨认。截图位于本机忽略目录，直接读本文和主报告不依赖截图。

## 学生首页与全局控件

把第一项可执行任务放进主卡。试点沿用计划顺序、锁定和换题权限，个人演示沿用最近阅读。角色切换只保留在虚构演示。

相关实现 · WelcomeScreen · TodayPlan · StudentHeader · DeviceSettings

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [001 · 初访推荐](../../output/playwright/ui-alignment/index.html#home) | `#home` | 2263 | 3865 | `#student-home` / 工作区 | 试点首项按钮在手机 y=1029。推荐卡直接打开同一项，提前到首屏。演示保留最近阅读。 |
| [002 · 续读与题号](../../output/playwright/ui-alignment/index.html#studentback) | `#home` | 2174 | — | `#student-home` / 工作区 | 主卡和计划行共用题号与继续动作，返回时沿用原作答和帮助档位。 |
| [003 · 阅读完成后的首页](../../output/playwright/ui-alignment/index.html#cnreturn) | `#home` | 2003 | — | `#student-home` / 工作区 | 完成后允许今天结束。已完成不能再次记入任务数，下一项按真实计划产生。 |
| [004 · 繁中界面](../../output/playwright/ui-alignment/index.html#homezh) | `#home` | 2146 | — | `#student-home` / 工作区 | 繁中只切界面语言。保留英文原文、活动编号、进度和时长。 |
| [005 · 模拟登录与身份选择](../../output/playwright/ui-alignment/index.html#auth) | `#home` | 2174 | 3480 | `#demo` / 登录 | 学校使用已有的一次性邀请。不要移植原型的点选角色登录。 |
| [006 · 学科切换](../../output/playwright/ui-alignment/index.html#subject) | `#home` | 2174 | 3480 | `#practice` / `#preview-chinese` | 学科入口与界面语言拆开。切学科保留原题，中文科关闭时不显示空入口。 |
| [007 · 全站字号与排版](../../output/playwright/ui-alignment/index.html#type) | `#home` | 2174 | 3480 | `#me/settings` / 工作区 | 把五档字号放在顶栏，完整排版继续接受旧值。大字下保留可操作的导航和弹窗。 |
| [008 · 浮动求助入口](../../output/playwright/ui-alignment/index.html#pip) | `#home` | 2174 | 3480 | — / 工作区 | 首页浮窗和题内按钮复用求助面板，按场景裁剪动作。试点配图只展示题内澄清。 |
| [009 · 添加考期](../../output/playwright/ui-alignment/index.html#newtest) | `#home` | 2174 | — | — / `#preview-exams` | 表单收集测验名、日期和范围。沿用香港日期和改期冲突校验，区分个人与教师日程。 |

## 建档与起点

保留原有学生标识、同步冲突和草稿归属。年龄、性别与新的信心量表没有直接对应字段。计量用的独立题继续单列。

相关实现 · ProfileForm · LearnerProfile · StartingCheck

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [010 · ①昵称](../../output/playwright/ui-alignment/index.html#onboard) | `#welcome` | 1009 | 929 | `#me/profile` / 工作区 | 现有档案可改成逐步填写。编辑已有资料保持同一学生身份和草稿。 |
| [011 · ②年级](../../output/playwright/ui-alignment/index.html#onboard1) | `#welcome` | 1009 | 929 | `#me/profile` / 工作区 | 现有档案可改成逐步填写。编辑已有资料保持同一学生身份和草稿。 |
| [012 · ③年龄与性别](../../output/playwright/ui-alignment/index.html#onboard2) | `#welcome` | 1009 | 1059 | — / — | 现有档案没有对应字段。先不采集年龄与性别，保留跳过能力。 |
| [013 · ④学习困难](../../output/playwright/ui-alignment/index.html#onboard3) | `#welcome` | 1009 | 1115 | — / 工作区 | 困难选项映射已有多选字段，未填写不能推断为没有困难。 |
| [014 · ⑤信心自评](../../output/playwright/ui-alignment/index.html#onboard4) | `#welcome` | 1015 | 1422 | `#me/progress` / — | 长期信心和单次活动的信心口径不同，不能直接混用。 |
| [015 · ⑥帮助偏好](../../output/playwright/ui-alignment/index.html#onboard5) | `#welcome` | 1009 | 929 | `#me/settings` / 工作区 | 保留偏好与考试可以使用的工具之间的区别。 |
| [016 · ⑦兴趣](../../output/playwright/ui-alignment/index.html#onboard6) | `#welcome` | 1009 | 929 | — / 工作区 | 只按已填兴趣给选择。不为不支持的标签制造推荐。 |
| [017 · ⑧目标与时长](../../output/playwright/ui-alignment/index.html#onboard7) | `#welcome` | 1009 | 994 | — / 工作区 | 目标和时长分开保存，保留现有 5 分钟选项。 |
| [018 · 建档摘要与去向](../../output/playwright/ui-alignment/index.html#onboard8) | `#welcome` | 1009 | 968 | `#me/setup` / 工作区 | 摘要给继续与起点入口。换机冲突先让学生确认要保留的记录。 |
| [019 · 四项起点检查](../../output/playwright/ui-alignment/index.html#check2) | `#check` | 1009 | 1077 | `#check` / 工作区 | 四项可单独开始。保留较长阅读检查和已提交回看，不能并入测量题池。 |
| [020 · 阅读检查](../../output/playwright/ui-alignment/index.html#checkread) | `#check` | 1009 | — | `#check` / 工作区 | 短文和选项按宽屏左右、手机上下排。保留短版四题与长版入口。 |
| [021 · 词汇检查](../../output/playwright/ui-alignment/index.html#checkword) | `#check` | 1009 | — | `#check` / 工作区 | 词汇按现有六词逐题保存，允许回到未完成位置。 |
| [022 · 造句检查](../../output/playwright/ui-alignment/index.html#checkwrite) | `#check` | 1009 | — | `#check` / 工作区 | 三句按顺序积累，返回后恢复同一份答案。 |
| [023 · 看图口述自评](../../output/playwright/ui-alignment/index.html#checkspeak) | `#check` | 1009 | — | `#check` / 工作区 | 看图口述采用自评，只有获准时才显示录音操作。 |

## 阅读与材料

书架展示获准题包，预读不写作答。正文和问题共享同一个作答实例。手机先给问题摘要，再跳到相应段落。独立题遵循服务端允许的工具。

相关实现 · StudentPages · ReadingPreview · StudentReading · ReadingHelp · StoryWord · PhotoReview

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [024 · 书架与推荐](../../output/playwright/ui-alignment/index.html#read) | `#read` | 2679 | 5049 | `#read` / 工作区 | 手机第一张列表卡始于 y=1577。优先呈现推荐、当前条件与结果，次要筛选折叠。 |
| [025 · 展开文类与长度](../../output/playwright/ui-alignment/index.html#filtermore) | `#read` | 2830 | — | `#read` / 工作区 | 按获准题包计算真实数量与筛选项，保留清除筛选、返回位置和空态。 |
| [026 · 选定城市主题](../../output/playwright/ui-alignment/index.html#topicfilters) | `#read` | 1446 | — | `#read` / 工作区 | 按获准题包计算真实数量与筛选项，保留清除筛选、返回位置和空态。 |
| [027 · 预读与预测](../../output/playwright/ui-alignment/index.html#read-intro) | `#reader` | 1600 | 2893 | `#read/preview` / 工作区 | 预测可略过。预读、听读与正式作答分开记，续读时不强迫重新预测。 |
| [028 · 第一题与原文](../../output/playwright/ui-alignment/index.html#question2) | `#reader` | 1600 | 2849 | `#read-city` / 工作区 | 原型手机问题卡始于 y=2107。采用桌面双栏，手机保留现有先见题干和双向跳转。 |
| [029 · 原文查词](../../output/playwright/ui-alignment/index.html#gloss) | `#reader` | 1525 | 2708 | — / 工作区 | 词义层关闭后焦点回原词。跨断点时重算位置，避免把桌面浮层留在手机屏外。 |
| [030 · 篇内排版](../../output/playwright/ui-alignment/index.html#readingtools) | `#reader` | 2000 | — | `#me/settings` / 工作区 | 复用全站排版值，在原题预览。调整样式不得重建作答。 |
| [031 · 四档帮助](../../output/playwright/ui-alignment/index.html#helplevel) | `#reader` | 2000 | — | `#read-city` / 工作区 | 仅允许选择当前题和教师授权的档位，展示限制原因。 |
| [032 · 词素标记](../../output/playwright/ui-alignment/index.html#morph) | `#reader` | 2000 | — | `#read-city` / 工作区 | 词素、音节、词性属于不同标记。保留当前互斥设置，独立题尊重禁用项。 |
| [033 · 三类困难](../../output/playwright/ui-alignment/index.html#lost) | `#reader` | 2000 | — | `#read-city` / 工作区 | 题意、词义和步骤分开。澄清和请求下一条提示分开记录。 |
| [034 · 题意解释](../../output/playwright/ui-alignment/index.html#clarify) | `#reader` | 1600 | — | `#read-city` / 工作区 | 题意、词义和步骤分开。澄清和请求下一条提示分开记录。 |
| [035 · 主动提示](../../output/playwright/ui-alignment/index.html#hintone) | `#reader` | 1600 | — | `#read-city` / 工作区 | 每次只请求已允许的下一条提示，失败重试保持同一事件。 |
| [036 · 选句模式](../../output/playwright/ui-alignment/index.html#pickstart) | `#reader` | 1600 | — | `#read-city` / 工作区 | 进入选句、高亮与最终确认分开。若记录把握度，需要新字段。 |
| [037 · 选句后确认把握](../../output/playwright/ui-alignment/index.html#picked) | `#reader` | 1600 | — | `#read-city` / 工作区 | 进入选句、高亮与最终确认分开。若记录把握度，需要新字段。 |
| [038 · 理由输入与引用](../../output/playwright/ui-alignment/index.html#q1reason) | `#reader` | 1600 | — | `#read-city` / 工作区 | 引用紧邻理由。保留草稿、修订和教师复核，反馈后再推进。 |
| [039 · 解释反馈](../../output/playwright/ui-alignment/index.html#q1done) | `#reader` | 1600 | — | `#read-city` / 工作区 | 引用紧邻理由。保留草稿、修订和教师复核，反馈后再推进。 |
| [040 · 减少帮助建议](../../output/playwright/ui-alignment/index.html#q2fresh) | `#reader` | 1600 | — | `#read-city` / 工作区 | 减辅建议沿用现有达标规则。接受、保持和撤销都要可达。 |
| [041 · 第二题与求助入口](../../output/playwright/ui-alignment/index.html#readresume) | `#reader` | 1600 | — | `#read-city` / 工作区 | 续读回到对应题序和阶段。末题完成与查看结果不重复统计。 |
| [042 · 末题完成操作](../../output/playwright/ui-alignment/index.html#thirdcheck) | `#reader` | 1600 | — | `#read-city` / 工作区 | 续读回到对应题序和阶段。末题完成与查看结果不重复统计。 |
| [043 · 完篇反思与推荐下一篇](../../output/playwright/ui-alignment/index.html#readingend) | `#reader` | 1588 | 2169 | `#me/progress` / 工作区 | 反思、下一篇和今天结束分别可选。看教师视角仅在演示出现。 |
| [044 · 无帮助预读](../../output/playwright/ui-alignment/index.html#independenttext) | `#reader` | 1600 | — | `#read/preview` / 工作区 | 独立模式先执行当前策略。听读、提示、中文帮助和句框均不得从其他入口绕行。 |
| [045 · 无帮助作答](../../output/playwright/ui-alignment/index.html#independentquestion) | `#reader` | 1600 | — | `#read-city` / 工作区 | 独立模式先执行当前策略。听读、提示、中文帮助和句框均不得从其他入口绕行。 |
| [046 · 题内求助面板](../../output/playwright/ui-alignment/index.html#piptalk) | `#reader` | 1600 | — | — / 工作区 | 题内浮窗只列当前允许的操作，关闭时回到原题的触发位置。 |
| [047 · 作业照片遮挡](../../output/playwright/ui-alignment/index.html#photo2) | `#upload` | 1009 | 1390 | `#materials` / `#pilot-photo` | 普通版材料与试点照片流程分开。检查遮挡和重绘后再确认，取消不发送文件。 |
| [048 · 切换遮挡状态](../../output/playwright/ui-alignment/index.html#photoagain) | `#upload` | 1009 | — | `#materials` / `#pilot-photo` | 普通版材料与试点照片流程分开。检查遮挡和重绘后再确认，取消不发送文件。 |

## 写作

把文类目录和五步导航放到既有编辑器外。个人两稿、课堂版本、量规修订和家庭分享分别受控。自动建议不可呈现为教师成绩。

相关实现 · StudentPages · WritingStudio · RubricEditor

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [049 · 写作目录](../../output/playwright/ui-alignment/index.html#write) | `#write` | 1094 | 2325 | `#write` / `#preview-writing` | 年级与文类筛选来自有权限的任务，保留个人草稿和课堂来源。 |
| [050 · 自填教师题目](../../output/playwright/ui-alignment/index.html#wfree) | `#write` | 1094 | — | — / `#preview-writing` | 自填题与每日话题使用个人写作入口，传递题目和来源，不擅自创建教师指派。 |
| [051 · 今日话题](../../output/playwright/ui-alignment/index.html#daily) | `#write` | 1199 | — | `#write/task/story/understand` / — | 自填题与每日话题使用个人写作入口，传递题目和来源，不擅自创建教师指派。 |
| [052 · ①理解题意](../../output/playwright/ui-alignment/index.html#write1) | `#write` | 1199 | 1383 | `#write/task/story/understand` / `#preview-writing` | 理解题目、读者和要求后再进入计划。考试式写作不默认提供句首或口述。 |
| [053 · ②四条计划](../../output/playwright/ui-alignment/index.html#wplan) | `#write` | 1071 | 1241 | `#write/task/story/plan` / `#preview-writing` | 四格计划跟随同一份草稿保存，支持中途离开、返回和跨语言查看。 |
| [054 · ③初稿与句首帮助](../../output/playwright/ui-alignment/index.html#wdraft2) | `#write` | 1009 | 1878 | `#write/task/story/write` / `#preview-writing` | 宽屏编辑器与计划并排，窄屏帮助折叠，避免输入时丢失选区。 |
| [055 · ④改善与三项自查](../../output/playwright/ui-alignment/index.html#wrevise) | `#write` | 1009 | 1635 | `#write/task/story/improve` / `#preview-writing` | 复制初稿和编辑二稿分开。三项自查来自实际任务要求。 |
| [056 · ⑤反馈与量规](../../output/playwright/ui-alignment/index.html#feedback2) | `#write` | 1371 | — | `#write/task/story/feedback` / `#preview-writing` | 原型显示示例反馈。试点对照为提交前复核。保留教师批阅、版本和家庭分享的独立状态。 |

## 词包与复习

保留个人、查词与课堂词包的来源，卡片调度和课堂完成分别写入。六个入口应直达同一轮练习的不同模式。

相关实现 · WordPacks · WordReviews · WordRound

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [057 · 词包总览](../../output/playwright/ui-alignment/index.html#words) | `#words` | 1009 | 1219 | `#words` / `#preview-words` | 汇总到期词、私人包、查词来源和班级包。标明练习与作业分别记录。 |
| [058 · 查词包与六种模式](../../output/playwright/ui-alignment/index.html#pack2) | `#words` | 1199 | 1954 | `#words/seed-shelf` / `#preview-words` | 将六种已有练习做成包内直达入口。只有可编辑的词才显示修改和删除。 |
| [059 · 新建与批量加词](../../output/playwright/ui-alignment/index.html#newpack) | `#words` | 1009 | — | `#words` / `#preview-words` | 新建和批量添加在个人包内进行，先预览重复或错误词条。试点配图为现有空词包。 |
| [060 · 教师词包](../../output/playwright/ui-alignment/index.html#unit) | `#words` | 1044 | — | `#words/seed-shelf` / `#preview-words` | 教师配图是准备和发布视角。学生只能在获准版本上练习或制作允许的副本。 |
| [061 · 学习与选义](../../output/playwright/ui-alignment/index.html#learn2) | `#words` | 1009 | 929 | — / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |
| [062 · 翻卡自评](../../output/playwright/ui-alignment/index.html#cards) | `#words` | 1009 | 929 | `#words/seed-shelf/cards/…` / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |
| [063 · 词义配对](../../output/playwright/ui-alignment/index.html#match) | `#words` | 1009 | 978 | — / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |
| [064 · 音节组词](../../output/playwright/ui-alignment/index.html#build) | `#words` | 1009 | 929 | — / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |
| [065 · 听辨选义](../../output/playwright/ui-alignment/index.html#listen) | `#words` | 1009 | 929 | `#words/seed-shelf` / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |
| [066 · 拼写与记忆](../../output/playwright/ui-alignment/index.html#spell) | `#words` | 1009 | 929 | — / `#preview-words` | 六个练习共享一轮的来源与恢复位置。翻面、听音、重新排列和提交分别处理。 |

## 我的与排版

六个页签继续使用原有返回栈。习惯推断、心情和展示分别授权。排版测试只给建议，须确认后才改变设备设置。

相关实现 · MePages · LearningDetails · DailyProgress · GameWall · TextControls

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [067 · 个人主页与展示](../../output/playwright/ui-alignment/index.html#me) | `#me` | 1247 | 2176 | `#me` / `#preview-games` | 个人作品和奖励以已有记录为准。主页装饰不覆盖阅读底色。 |
| [068 · 个人答案与设置](../../output/playwright/ui-alignment/index.html#setup) | `#me` | 1914 | 2458 | `#me/setup` / 工作区 | 从单项编辑返回设置页，保留语音伙伴、输入偏好和设备排版。 |
| [069 · 学习变化与记录](../../output/playwright/ui-alignment/index.html#progress2) | `#me` | 1524 | 2456 | `#me/progress` / 工作区 | 活动次数、提示量和首次独立正确分别显示。数据不足时保留样本量。 |
| [070 · 学习习惯与控制](../../output/playwright/ui-alignment/index.html#habits) | `#me` | 1497 | 2281 | `#me/habits` / 工作区 | 习惯记录只由学生开启，可关闭或删除。试点观察需要至少 14 个阅读日。 |
| [071 · 奖章目录](../../output/playwright/ui-alignment/index.html#trophies) | `#me` | 1300 | 2241 | `#me/trophies` / `#preview-games` | 只显示可验证的获得状态。游戏展示和奖章条件仍须分别定义。 |
| [072 · 努力、心情与班墙](../../output/playwright/ui-alignment/index.html#mood) | `#me` | 1194 | 2086 | `#me/mood` / `#preview-wall` | 学生心情保持私有。右侧配图是教师管理班墙的画面，不能用它替代学生发布界面。 |
| [073 · 排版测试介绍](../../output/playwright/ui-alignment/index.html#fit) | `#fit` | 1009 | 1021 | — / 工作区 | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [074 · 三篇测试准备](../../output/playwright/ui-alignment/index.html#fit1) | `#fit` | 1009 | — | — / — | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [075 · 试读](../../output/playwright/ui-alignment/index.html#fitshow) | `#fit` | 1009 | — | — / — | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [076 · 理解题](../../output/playwright/ui-alignment/index.html#fitquiz) | `#fit` | 1009 | — | — / — | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [077 · 舒适度选择](../../output/playwright/ui-alignment/index.html#ft0fansw) | `#fit` | 1009 | — | — / — | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [078 · 过快无法比较的结果](../../output/playwright/ui-alignment/index.html#fitresult) | `#fit` | 1009 | — | — / — | 当前只有设备排版。新增试读需要三轮样文、理解和感受反馈，过快时允许没有结论。 |
| [079 · 实时排版设计](../../output/playwright/ui-alignment/index.html#style) | `#style` | 1918 | 2937 | `#me/settings` / 工作区 | 左侧样张、右侧控制，保留字号、字距、行距和行长的原值。应用前允许恢复。 |

## 校测与 DSE

保留计划日期、延时选项、服务端计时与独立作答。主导航先分校测和 DSE，再展开七个子页。原型题数、分数与可开放内容独立核对。

相关实现 · PracticeHub · MockPractice · MockPaper

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [080 · 校测目录](../../output/playwright/ui-alignment/index.html#school2) | `#exams` | 1148 | 1737 | `#practice/school` / `#preview-exams` | 将校测和 DSE 分层，保留个人考期、教师日程、日期冲突与撤回。 |
| [081 · 故事语法](../../output/playwright/ui-alignment/index.html#gen) | `#drill` | 1009 | 929 | `#practice/school` / `#preview-exams` | 五种校测短练按题型调整输入。试点对照是目录，不能据此认定逐题交互相同。 |
| [082 · 阅读推断](../../output/playwright/ui-alignment/index.html#readingtest) | `#drill` | 1009 | — | `#practice/school` / `#preview-exams` | 五种校测短练按题型调整输入。试点对照是目录，不能据此认定逐题交互相同。 |
| [083 · 段落修改](../../output/playwright/ui-alignment/index.html#writingtest) | `#drill` | 1009 | — | — / `#preview-exams` | 五种校测短练按题型调整输入。试点对照是目录，不能据此认定逐题交互相同。 |
| [084 · 分段听写](../../output/playwright/ui-alignment/index.html#dict) | `#drill` | 1009 | — | — / `#preview-exams` | 五种校测短练按题型调整输入。试点对照是目录，不能据此认定逐题交互相同。 |
| [085 · 口头表达](../../output/playwright/ui-alignment/index.html#oral) | `#drill` | 1009 | — | — / `#preview-exams` | 五种校测短练按题型调整输入。试点对照是目录，不能据此认定逐题交互相同。 |
| [086 · ①学习路线](../../output/playwright/ui-alignment/index.html#dse2) | `#exams` | 1610 | 2308 | `#practice/dse` / `#preview-exams` | 路线依据现有起点。分卷练习保留返回目录的位置，训练结果与正式成绩分开。 |
| [087 · ②分卷练习](../../output/playwright/ui-alignment/index.html#practice) | `#exams` | 1167 | — | `#practice/dse` / `#preview-exams` | 路线依据现有起点。分卷练习保留返回目录的位置，训练结果与正式成绩分开。 |
| [088 · 练习·作者态度](../../output/playwright/ui-alignment/index.html#dseinfer) | `#drill` | 1009 | — | — / `#preview-exams` | 作者态度、语境词义、写作计划与口述分别跳转对应练习，完成后回原分卷。 |
| [089 · 练习·语境词义](../../output/playwright/ui-alignment/index.html#dsevocab) | `#drill` | 1009 | — | — / `#preview-exams` | 作者态度、语境词义、写作计划与口述分别跳转对应练习，完成后回原分卷。 |
| [090 · 练习·写作提纲](../../output/playwright/ui-alignment/index.html#dsepart) | `#write` | 1071 | — | `#write/task/story/plan` / `#preview-exams` | 作者态度、语境词义、写作计划与口述分别跳转对应练习，完成后回原分卷。 |
| [091 · 练习·口述](../../output/playwright/ui-alignment/index.html#dsespeak) | `#drill` | 1009 | — | — / `#preview-exams` | 作者态度、语境词义、写作计划与口述分别跳转对应练习，完成后回原分卷。 |
| [092 · ③话题](../../output/playwright/ui-alignment/index.html#topics) | `#exams` | 1047 | — | `#practice/dse` / `#preview-exams` | 话题与技巧使用已有内容。按试卷分组，避免从示例生成学生水平。 |
| [093 · ④答题技巧](../../output/playwright/ui-alignment/index.html#tips) | `#exams` | 1009 | — | — / `#preview-exams` | 话题与技巧使用已有内容。按试卷分组，避免从示例生成学生水平。 |
| [094 · ⑤迷你模拟设置](../../output/playwright/ui-alignment/index.html#mock) | `#exams` | 1009 | 1198 | — / `#preview-exams` | 保留不限时、20 分钟和 25 分钟选项，区分练习设置和正式考试安排。 |
| [095 · 模拟阅读](../../output/playwright/ui-alignment/index.html#mockstart) | `#mock` | 1009 | 1066 | — / `#preview-exams` | 试点样本是两题阅读加一次写作。题数按实际试卷，服务端计时与重交规则不变。 |
| [096 · 模拟写作](../../output/playwright/ui-alignment/index.html#endexam) | `#mock` | 1009 | — | — / `#preview-exams` | 试点样本是两题阅读加一次写作。题数按实际试卷，服务端计时与重交规则不变。 |
| [097 · 模拟结果与错题](../../output/playwright/ui-alignment/index.html#examresult) | `#mock` | 1009 | — | — / `#preview-exams` | 试点样本是两题阅读加一次写作。题数按实际试卷，服务端计时与重交规则不变。 |
| [098 · ⑥试卷介绍](../../output/playwright/ui-alignment/index.html#exam) | `#exams` | 1252 | — | — / `#preview-exams` | 介绍、独立阅读和应考支持分开。试点模拟卷与独立阅读只在部分限制上相关。 |
| [099 · 模拟独立读文](../../output/playwright/ui-alignment/index.html#examstart) | `#reader` | 1600 | — | `#read-city` / `#preview-exams` | 介绍、独立阅读和应考支持分开。试点模拟卷与独立阅读只在部分限制上相关。 |
| [100 · ⑦应考支持](../../output/playwright/ui-alignment/index.html#help) | `#exams` | 1069 | — | — / `#preview-exams` | 介绍、独立阅读和应考支持分开。试点模拟卷与独立阅读只在部分限制上相关。 |

## 游戏与练习

按训练目标匹配现有两步练习。图示、道具、故事、速度与奖励属于不同的扩展工作，不能把题型相近当作玩法一致。

相关实现 · GameLibrary · game-catalog · GameWall

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [101 · 推荐、四组游戏与港湾](../../output/playwright/ui-alignment/index.html#games2) | `#games` | 3521 | 6267 | `#practice/game` / `#preview-games` | 原型有四组游戏和港湾故事。试点有 11 种两步练习，可按目标重组。故事与装饰另做。 |
| [102 · 入场道具选择](../../output/playwright/ui-alignment/index.html#market) | `#play` | 1009 | — | — / `#preview-games` | 词义和错词复习可复用。入场道具、雾量、连胜和奖励属于新玩法。 |
| [103 · 夜市选义](../../output/playwright/ui-alignment/index.html#marketplay) | `#play` | 1009 | — | — / `#preview-games` | 词义和错词复习可复用。入场道具、雾量、连胜和奖励属于新玩法。 |
| [104 · 雾夜辨词](../../output/playwright/ui-alignment/index.html#fogplay) | `#play` | 1009 | — | — / `#preview-games` | 词义和错词复习可复用。入场道具、雾量、连胜和奖励属于新玩法。 |
| [105 · 鲨鱼湾拼写](../../output/playwright/ui-alignment/index.html#shark) | `#play` | 1009 | 1272 | `#practice/game` / `#preview-games` | 拼写与音节排序已有训练，接字母和动态关卡要补键盘和无计时操作。 |
| [106 · 接字母](../../output/playwright/ui-alignment/index.html#catchplay) | `#play` | 1177 | — | — / `#preview-games` | 拼写与音节排序已有训练，接字母和动态关卡要补键盘和无计时操作。 |
| [107 · 招牌拼音节](../../output/playwright/ui-alignment/index.html#parts) | `#play` | 1009 | — | `#practice/game` / `#preview-games` | 拼写与音节排序已有训练，接字母和动态关卡要补键盘和无计时操作。 |
| [108 · 货柜分词性](../../output/playwright/ui-alignment/index.html#port) | `#play` | 1030 | — | — / `#preview-games` | 词性、排句、介词可复用现有判题。容器、车厢和位置图需新增视觉状态。 |
| [109 · 电车排句](../../output/playwright/ui-alignment/index.html#tramplay) | `#play` | 1009 | — | — / `#preview-games` | 词性、排句、介词可复用现有判题。容器、车厢和位置图需新增视觉状态。 |
| [110 · 介词与位置](../../output/playwright/ui-alignment/index.html#cat) | `#play` | 1009 | — | — / `#preview-games` | 词性、排句、介词可复用现有判题。容器、车厢和位置图需新增视觉状态。 |
| [111 · 案件证据板](../../output/playwright/ui-alignment/index.html#caseplay) | `#play` | 1009 | — | — / `#preview-games` | 证据和通告题可复用。案件板与连续决策需要单独内容，游戏得分不并入阅读测量。 |
| [112 · 渡轮告示决策](../../output/playwright/ui-alignment/index.html#path) | `#play` | 1009 | — | — / `#preview-games` | 证据和通告题可复用。案件板与连续决策需要单独内容，游戏得分不并入阅读测量。 |
| [113 · 设计或解开谜题](../../output/playwright/ui-alignment/index.html#clue) | `#clue` | 1009 | 1109 | — / `#preview-games` | 现有线索练习为私人谜题。解读他人内容前需要定义分享范围和撤回。 |
| [114 · 编写线索](../../output/playwright/ui-alignment/index.html#makeclue) | `#clue` | 1063 | — | — / `#preview-games` | 现有线索练习为私人谜题。解读他人内容前需要定义分享范围和撤回。 |
| [115 · 解读别人的线索](../../output/playwright/ui-alignment/index.html#solveclue) | `#clue` | 1009 | — | — / `#preview-games` | 现有线索练习为私人谜题。解读他人内容前需要定义分享范围和撤回。 |

## 中文科

切换学科与切换界面语言独立处理。中文科保持单独的练习进度。文言、词素和写作优先适配已审核内容，原型示例只作布局参照。

相关实现 · ChineseSubject · ChinesePassage

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [116 · 中文主页](../../output/playwright/ui-alignment/index.html#chinese2) | `#cnhome` | 1708 | 2730 | `#practice/chinese` / `#preview-chinese` | 中文首页整合四组样例和真实进度。默书计划与中文作业有数据后再显示。 |
| [117 · 记叙文预读](../../output/playwright/ui-alignment/index.html#cnread) | `#cnread` | 1130 | 2027 | `#practice/chinese` / `#preview-chinese` | 叙事与实用文共用阅读框架。粤语、词语间隔、语境解释和选句分别接入中文题包。 |
| [118 · 记叙文选句](../../output/playwright/ui-alignment/index.html#cnquestion) | `#cnread` | 1130 | — | `#practice/chinese` / `#preview-chinese` | 叙事与实用文共用阅读框架。粤语、词语间隔、语境解释和选句分别接入中文题包。 |
| [119 · 实用文预读](../../output/playwright/ui-alignment/index.html#cntrip) | `#cnread` | 1093 | — | `#practice/chinese` / `#preview-chinese` | 叙事与实用文共用阅读框架。粤语、词语间隔、语境解释和选句分别接入中文题包。 |
| [120 · 实用文作答](../../output/playwright/ui-alignment/index.html#cntrip2) | `#cnread` | 1093 | — | `#practice/chinese` / `#preview-chinese` | 叙事与实用文共用阅读框架。粤语、词语间隔、语境解释和选句分别接入中文题包。 |
| [121 · 词语解释](../../output/playwright/ui-alignment/index.html#cnwordinfo) | `#cnread` | 1093 | — | — / `#preview-chinese` | 叙事与实用文共用阅读框架。粤语、词语间隔、语境解释和选句分别接入中文题包。 |
| [122 · 文言听读](../../output/playwright/ui-alignment/index.html#cnwen) | `#cnwen` | 1093 | 1354 | — / `#preview-chinese` | 逐句听读与注释沿用中文内容。音色缺失时保留纯文本。 |
| [123 · 文言释义](../../output/playwright/ui-alignment/index.html#cnexplain) | `#cnwen` | 1093 | — | — / `#preview-chinese` | 逐句听读与注释沿用中文内容。音色缺失时保留纯文本。 |
| [124 · 换部首](../../output/playwright/ui-alignment/index.html#cnword) | `#cnword` | 1093 | 1150 | — / `#preview-chinese` | 部首、语境和砌字分别定义选项与判据，不能套用英文音节拼写规则。 |
| [125 · 一字两义](../../output/playwright/ui-alignment/index.html#cnwords) | `#cnword` | 1093 | — | — / `#preview-chinese` | 部首、语境和砌字分别定义选项与判据，不能套用英文音节拼写规则。 |
| [126 · 部件砌字](../../output/playwright/ui-alignment/index.html#cncompose) | `#cnword` | 1093 | — | — / `#preview-chinese` | 部首、语境和砌字分别定义选项与判据，不能套用英文音节拼写规则。 |
| [127 · 口语转书面语](../../output/playwright/ui-alignment/index.html#cnwrite) | `#cnwrite` | 1093 | 1150 | — / `#preview-chinese` | 口语转换、排句和周记使用独立草稿。教师提交入口按真实接收范围开放。 |
| [128 · 句子铁路](../../output/playwright/ui-alignment/index.html#cnorder) | `#cnwrite` | 1093 | — | — / `#preview-chinese` | 口语转换、排句和周记使用独立草稿。教师提交入口按真实接收范围开放。 |
| [129 · 周记](../../output/playwright/ui-alignment/index.html#cnfree) | `#cnwrite` | 1093 | — | — / `#preview-chinese` | 口语转换、排句和周记使用独立草稿。教师提交入口按真实接收范围开放。 |
| [130 · 中文个人页](../../output/playwright/ui-alignment/index.html#cnprofile) | `#me` | 1222 | 2131 | `#me` / `#preview-chinese` | 保留中文学习进度，个人外观可共用，英文题目和统计不被覆盖。 |

## 教师工作台

把待办、班级报告和个人干预分层。进入原题再返回时，保留班级、周期和未确认的档位。提醒、批回与分享都需要单独确认。

相关实现 · TeacherToday · ClassTrends · LearnerReport · SkillSupport · TeacherInbox

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [131 · 今日与待办](../../output/playwright/ui-alignment/index.html#teacher) | `#class` | 2559 | 4363 | 演示课堂 / 工作区 | 先呈现班级与需要跟进的事项。只读摘要不可提前启动班报决策计时。 |
| [132 · 繁中教师首页](../../output/playwright/ui-alignment/index.html#teacherzh) | `#class` | 2220 | — | 演示课堂 / 工作区 | 先呈现班级与需要跟进的事项。只读摘要不可提前启动班报决策计时。 |
| [133 · 家长收件箱](../../output/playwright/ui-alignment/index.html#inbox) | `#inbox` | 1416 | 2550 | — / `#preview-messages` | 桌面家庭列表与会话并排，手机切屏。联系人变化时隔离草稿和私人笔记。 |
| [134 · 作文批回弹窗](../../output/playwright/ui-alignment/index.html#mark2) | `#class` | 2349 | 4380 | 演示课堂 / `#preview-writing` | 批阅对齐作品和量规版本。退还学生与向家庭发布分别确认。 |
| [135 · 班报·本周](../../output/playwright/ui-alignment/index.html#teacher-report) | `#report` | 1675 | 2585 | 演示课堂 / 工作区 | 周、学期、近十二个月均注明样本量和实际覆盖时间。缺失基线不能画成零分。 |
| [136 · 班报·本学期](../../output/playwright/ui-alignment/index.html#reportterm) | `#report` | 2394 | — | 演示课堂 / 工作区 | 周、学期、近十二个月均注明样本量和实际覆盖时间。缺失基线不能画成零分。 |
| [137 · 班报·近十二个月](../../output/playwright/ui-alignment/index.html#reportyear) | `#report` | 1796 | — | 演示课堂 / 工作区 | 周、学期、近十二个月均注明样本量和实际覆盖时间。缺失基线不能画成零分。 |
| [138 · 学生技能与干预](../../output/playwright/ui-alignment/index.html#studentreport2) | `#student` | 2035 | 3047 | 演示课堂 / 工作区 | 从技能追溯到原题，返回保留班级、周期和选中项。教师身份由服务器确认。 |
| [139 · 阅读完成后查看教师视角](../../output/playwright/ui-alignment/index.html#classjump) | `#student` | 1862 | — | 演示课堂 / 工作区 | 从技能追溯到原题，返回保留班级、周期和选中项。教师身份由服务器确认。 |
| [140 · 支持卡与会面笔记](../../output/playwright/ui-alignment/index.html#support) | `#support` | 1886 | 3253 | 演示课堂 / 工作区 | 课堂支持安排、会面记录和考试许可分别处理。现有技能档位只覆盖其中一部分。 |

## 教师备课与发布

按任务类型接回各模块自己的发布流程，统一预览与收件人核对。未配题的材料保持附件身份。助手只创建可复核草稿。

相关实现 · ClassLibrary · PublishWork · SchoolClassroom · RubricEditor · TeacherInbox

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [141 · 教材与文库](../../output/playwright/ui-alignment/index.html#teacher-materials) | `#materials` | 3935 | 5644 | 演示课堂 / `#preview-pdf` | 教材、参考附件与可计分题包分开。教师预览保持只读和原身份。右侧为受限 PDF 工房。 |
| [142 · 学生视角预览](../../output/playwright/ui-alignment/index.html#materialsview) | `#mat` | 1431 | 1947 | 演示课堂 / `#preview-pdf` | 教材、参考附件与可计分题包分开。教师预览保持只读和原身份。右侧为受限 PDF 工房。 |
| [143 · 词包生成游戏](../../output/playwright/ui-alignment/index.html#gamecreate) | `#gmake` | 1229 | 2156 | — / `#preview-words` | 复用词包检查与预览，发布游戏还需最低词数、题型、版本和受众校验。 |
| [144 · 外部游戏与词包导出](../../output/playwright/ui-alignment/index.html#links) | `#links` | 1329 | 1964 | — / — | 新增外部链接或导出需要来源与字段审核，不能把嵌入代码直接放进课堂页面。 |
| [145 · 量规目录及新增](../../output/playwright/ui-alignment/index.html#teacher-rubrics) | `#rubrics` | 1119 | 2128 | 演示课堂 / `#preview-writing` | 复制形成新草稿，旧作业保留原量规快照，导入先检查分行描述和分值。 |
| [146 · 复制量规](../../output/playwright/ui-alignment/index.html#rubriccopy) | `#rubrics` | 1119 | — | 演示课堂 / `#preview-writing` | 复制形成新草稿，旧作业保留原量规快照，导入先检查分行描述和分值。 |
| [147 · 布置阅读](../../output/playwright/ui-alignment/index.html#teacher-assign) | `#assign` | 1009 | 1606 | 演示课堂 / 工作区 | 统一预览和收件人核对，阅读、写作、词包、考试继续使用各自的发布与权限规则。 |
| [148 · 布置写作](../../output/playwright/ui-alignment/index.html#setwrite2) | `#assign` | 1209 | 1984 | 演示课堂 / `#preview-writing` | 统一预览和收件人核对，阅读、写作、词包、考试继续使用各自的发布与权限规则。 |
| [149 · 布置词包](../../output/playwright/ui-alignment/index.html#setvocab) | `#assign` | 1009 | 1606 | 演示课堂 / `#preview-words` | 统一预览和收件人核对，阅读、写作、词包、考试继续使用各自的发布与权限规则。 |
| [150 · 布置考试](../../output/playwright/ui-alignment/index.html#setexam) | `#assign` | 1009 | 1680 | — / `#preview-exams` | 统一预览和收件人核对，阅读、写作、词包、考试继续使用各自的发布与权限规则。 |
| [151 · 从报告进入布置](../../output/playwright/ui-alignment/index.html#teacheract) | `#assign` | 1009 | — | 演示课堂 / 工作区 | 统一预览和收件人核对，阅读、写作、词包、考试继续使用各自的发布与权限规则。 |
| [152 · 班级问答与备课](../../output/playwright/ui-alignment/index.html#teacher-helper) | `#helper` | 1097 | 1736 | 演示课堂 / `#preview-messages` | 复用报告依据和备课草稿，生成结果先复核。发送、发布和通知不由助手自动完成。 |
| [153 · 备课草稿](../../output/playwright/ui-alignment/index.html#prepplan) | `#helper` | 1097 | — | 演示课堂 / `#preview-messages` | 复用报告依据和备课草稿，生成结果先复核。发送、发布和通知不由助手自动完成。 |

## 家长

先显示已获准的一条建议。周报、共享版本与私人笔记分栏。只显示分享范围内的内容，未分享、记录不足和撤回不能显示成零分。

相关实现 · FamilyWeek · SchoolClassroom · TeacherInbox · FamilySchool

| 画面与证据编号 | 原型路由 | 桌面高 | 手机高 | 个人或演示 / 试点 | 对齐时核对 |
|---|---|---:|---:|---|---|
| [154 · 本周结论与家庭行动](../../output/playwright/ui-alignment/index.html#parent) | `#parent` | 3255 | 5964 | 演示课堂 / 工作区 | 先给家庭一个可执行的建议，展开查看获准依据。无授权或资料不足时不推断趋势。 |
| [155 · 繁中家庭周报](../../output/playwright/ui-alignment/index.html#parentzh) | `#parent` | 3121 | — | 演示课堂 / 工作区 | 先给家庭一个可执行的建议，展开查看获准依据。无授权或资料不足时不推断趋势。 |
| [156 · 展开困难案例](../../output/playwright/ui-alignment/index.html#familyneed) | `#parent` | 2965 | — | 演示课堂 / 工作区 | 先给家庭一个可执行的建议，展开查看获准依据。无授权或资料不足时不推断趋势。 |
| [157 · 记录说明与数据权利](../../output/playwright/ui-alignment/index.html#privacy) | `#parent` | 3415 | — | — / 工作区 | 先给家庭一个可执行的建议，展开查看获准依据。无授权或资料不足时不推断趋势。 |
| [158 · 作品目录](../../output/playwright/ui-alignment/index.html#parent-pwork) | `#pwork` | 1012 | 1417 | 演示课堂 / 工作区 | 作品与词单只按已分享的版本和字段展示，保留筛选与返回位置。 |
| [159 · 词单与熟悉度](../../output/playwright/ui-alignment/index.html#pwords) | `#pwork` | 1829 | 2572 | 演示课堂 / 工作区 | 作品与词单只按已分享的版本和字段展示，保留筛选与返回位置。 |
| [160 · 阅读批改详情](../../output/playwright/ui-alignment/index.html#pdetail2) | `#pitem` | 1786 | 2751 | 演示课堂 / 工作区 | 按阅读、拼写、量规展示获准内容。仅分享例题时不取整份答案，改交不替换已分享版本。 |
| [161 · 拼写批改详情](../../output/playwright/ui-alignment/index.html#pdetail1) | `#pitem` | 1232 | — | 演示课堂 / — | 按阅读、拼写、量规展示获准内容。仅分享例题时不取整份答案，改交不替换已分享版本。 |
| [162 · 写作量规与评语](../../output/playwright/ui-alignment/index.html#pdetail3) | `#pitem` | 1123 | — | 演示课堂 / `#preview-writing` | 按阅读、拼写、量规展示获准内容。仅分享例题时不取整份答案，改交不替换已分享版本。 |
| [163 · 第二篇阅读详情](../../output/playwright/ui-alignment/index.html#familywork) | `#pitem` | 1786 | — | 演示课堂 / 工作区 | 按阅读、拼写、量规展示获准内容。仅分享例题时不取整份答案，改交不替换已分享版本。 |
| [164 · 六类家庭情境](../../output/playwright/ui-alignment/index.html#parent-tips) | `#tips` | 1856 | 3231 | 演示课堂 / 工作区 | 情境建议与个人报告分开。选择一种情境不应给孩子增加诊断或学习标签。 |
| [165 · 更换情境](../../output/playwright/ui-alignment/index.html#ptip) | `#tips` | 1853 | — | 演示课堂 / 工作区 | 情境建议与个人报告分开。选择一种情境不应给孩子增加诊断或学习标签。 |
| [166 · 学校沟通与记录](../../output/playwright/ui-alignment/index.html#parent-school) | `#school` | 2526 | 3863 | 演示课堂 / `#preview-messages` | 四种意图只改变表单与草稿。保留消息预览、明确发送和私人笔记。约见请求不等于日历已预约。 |
| [167 · 提问](../../output/playwright/ui-alignment/index.html#pask) | `#school` | 2071 | — | 演示课堂 / `#preview-messages` | 四种意图只改变表单与草稿。保留消息预览、明确发送和私人笔记。约见请求不等于日历已预约。 |
| [168 · 好消息](../../output/playwright/ui-alignment/index.html#pgood) | `#school` | 2071 | — | 演示课堂 / `#preview-messages` | 四种意图只改变表单与草稿。保留消息预览、明确发送和私人笔记。约见请求不等于日历已预约。 |
| [169 · 约见](../../output/playwright/ui-alignment/index.html#pmeet) | `#school` | 2210 | — | 演示课堂 / `#preview-messages` | 四种意图只改变表单与草稿。保留消息预览、明确发送和私人笔记。约见请求不等于日历已预约。 |
| [170 · 从作业追问教师](../../output/playwright/ui-alignment/index.html#pteach) | `#school` | 2071 | — | 演示课堂 / `#preview-messages` | 四种意图只改变表单与草稿。保留消息预览、明确发送和私人笔记。约见请求不等于日历已预约。 |
