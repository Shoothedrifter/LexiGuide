# Wade V7 首轮演示验收

本轮沿用[导航报告第七节](../product/wade-v7-navigation-audit.md#七导航修复清单与验收顺序)的优先级。教师和家庭使用独立的虚构课堂。校测、DSE 技能、游戏和中文阅读各交付一项可操作的原创练习。

| 顺序 | 可以从哪里进入 | 验收结果 |
|---|---|---|
| 1 · Me | Me → Set up → Edit learner profile | 保存昵称和年级后仍是同一学生 ID。取消可恢复原值。首次建档可带入本标签页的阅读、词包和草稿。个人页装饰、阅读纸色和语音使用独立设置。 |
| 2 · Read | Read → Read first → I am ready；Home → Continue question | 预读、预测和返回书架不创建作答。已有选句或理由可继续。上一题的只读回看不重复提交。独立题继续按既有策略投影受限内容。 |
| 3 · Words | 在 Guided 练习里查 bench → Back to sentence → Words from my reading | 查词记录一次词义帮助，返回原句仍勾选原证据。词包保存来源句，支持新增、编辑、星标、听辨选义和翻卡。以固定学习日实测答对后的 1、3、7、21 天间隔和答错后次日再练。 |
| 4 · Write | Write → Compose · My Best Day；Home → Daily writing topic | Understand、四条计划、草稿、修订、自查和反馈各有返回。Save and leave 后可刷新续写，反馈并列显示初稿和修订稿。教师题按作业分别保存。 |
| 5 · 虚构课堂 | Home → Demo classroom → Create demo classroom | 独立角色链接可在不同浏览器打开。教师发布作业时固定材料及量规，学生显式交稿。已实测指定学生的首次选句出现在教师实时报告。教师可看提交版本，选择批回和分享。家庭只读取该孩子获分享的版本；同班另一家庭看不到。 |
| 6 · 原创练习 | Home → More practice；Home / Me → Starting check | 校测练习找线索，DSE 技能练习读通知，Word builder 拼词后回语境，中文练习读短文找证据。每项可暂停、刷新、看结果和返回。阅读、词汇、写作、口语起点检查分别保存回应。 |

**数据位置。** 个人资料、词包、作文和练习进度按本机学习者保存。虚构课堂的分配、提交版本和批回保存在服务端；分享对应角色的演示链接可跨浏览器访问。教师私人备注与未获分享的提交不会出现在家长返回数据中。

**复验入口。** 在本机启动应用后，用项目已有的 Playwright CLI 对以下脚本运行 `run-code --filename`。生产构建通过。Python 736 项测试、19 项子测试及 Node 298 项测试通过。各套浏览器用例单独运行，避免密集测试共同耗尽开发服务每分钟的请求配额。

- [学生导航与九次作答动作](../../scripts/check-student-navigation.playwright.js)
- [预读、身份、词卡、作文和原创练习](../../scripts/check-student-workflows.playwright.js)
- [五个浏览器上下文中的量规、交稿与家长分享](../../scripts/check-demo-classroom.playwright.js)
- [四档帮助、独立题及返回原练习](../../scripts/check-reading-help.playwright.js)
- [课堂隔离、重复请求、版本和家庭可见性](../../backend/tests/test_demo_classroom.py)

**后续内容。** 扩充可选文章、词条、文类及学科题库，需要逐项补齐材料来源、题面、判据和教学复核。这里的 DSE 结果只记录该原创任务的正确题数。正式考试等级映射、学校账号、真实监护关系及向校外发送消息均属于后续交付。

## 第二篇常规阅读《The Seed Shelf》

从 Read 进入《The Seed Shelf》，可先读原文、写预测，再完成三道证据题。三题分别要求学生找出种子架的位置、分辨种子的方法和登记领豆种的方式。每题有四条分档开放的提示。Words 中的配套词包提供 shelf、label 和 notebook 三张带原句的词卡。《On the Ferry》继续作为《A New City》的独立练习。

| 验收情形 | 可观察结果 |
|---|---|
| 两篇均已选句，随后分别填写理由 | 来回切换后每篇保留原来的选择和理由。经 Settings 返回或从 Home 续做，会回到对应文章和题目。 |
| 在不同学习日复习两个词包，再回原文查同一词 | shelf 和 bench 保留各自的复习日期。再次查词不会重复添加，也不会重置日期。 |
| 完成《The Seed Shelf》时《A New City》停在第二题 | 书架上同时显示两种状态。两个教师报告分别展示本篇的问题、原句、提示和已提交的理由。 |
| 虚构教师给 Robin 布置《The Seed Shelf》 | 发布时记录文章版本。Robin 的首次选句出现在这份作业的教师报告里，个人练习保留自己的进度。 |

[双篇阅读浏览器验收](../../scripts/check-two-stories.playwright.js) · [虚构课堂浏览器验收](../../scripts/check-demo-classroom.playwright.js) · [服务端作答与旧记录回归](../../backend/tests/test_evidence_reading.py)

## 短邮件的个人练习和课堂作业

个人从 Write 选择 **A seed swap invitation (short email)**。教师从演示课堂的 **Set work → Writing task → Short email** 布置同一题。学生要给新同学 Sam 写邀请邮件，交代种子交换活动的时间、地点、携带物品，并请对方回复。

| 验收情形 | 观察结果 |
|---|---|
| 在同一个学生浏览器交替写个人题和教师作业 | 两边各有四条提纲、初稿主题和正文、修订稿主题和正文。从各自入口续做，刷新仍能回到对应步骤。 |
| 修订后返回初稿继续写 | 再回到修订页时，已写好的修订主题和正文完整保留。回顾页能同时读到两稿。 |
| 课堂邮件交第一版，再在本机改约见时间 | 独立教师浏览器刷新后仍只看到已交的第一版。学生交第二版后，教师能查看新版，并在 Previous submissions 中打开第一版。正文保留原有分段。 |
| 重试提交、仅改主题、或用旧版本并发提交 | 相同内容重试不会增加版本。只改主题可以交新版。过期版本提交不同内容时，服务端提示刷新，学生的本机草稿可继续修改。 |

[短邮件双入口浏览器验收](../../scripts/check-short-email.playwright.js) · [提交版本与角色可见性测试](../../backend/tests/test_demo_classroom.py)

## Me 和练习模块验收

2026-12-30 在在线 Wade V7 中逐一打开了 Me 的六个子页，并实测 My learning → Take a test 到起点检查目录、Me → Games 到游戏大厅。本地验收使用 375px 宽的浏览器和独立演示数据。学校练习、DSE、拼词游戏和中文阅读按首轮约定，各验收一项原创练习。[原型导航对照](../product/wade-v7-navigation-audit.md)

| 验收路径 | 实测结果 |
|---|---|
| Me 六个子页 → 刷新 → 浏览器后退、前进 | 子页和选中 Tab 对应。个人主页背景、当天心情与阅读偏好分别保存。编辑资料可以保存或取消。 |
| My page → Games / School practice；My learning、Set up 或 DSE → Starting check | 可从原入口进入，逐层返回。游戏返回 My page 后键盘焦点落回 Games。直接打开练习或起点检查详情，返回目录后可回首页。 |
| 四类练习 → 暂离 → 继续 → 核对 → 完成 → 重看结果 | 未核对的选项、拼了一半的词、题号和反馈在刷新后保留。学校练习答对一题显示 1 / 2。重玩拼词不会重置学校练习的成绩。 |
| 阅读、词汇、写作、口语四项起点检查 → 停下 → 续答 → 完成 | My learning 显示 4 / 4 已完成。回看和暂存修改保留完成数；取消修改恢复上次提交，保存修改才更新答案。同档案的两个标签页可以看到题内修改。 |
| 访客先练习 → Me 建档；阅读或辅导中暂离 → 返回 | 同意带入时恢复访客的拼词进度与写作检查草稿；取消勾选时新档案从未作答开始。阅读设置返回原题，辅导暂停后仍为同一会话和草稿。 |
| 完成《The Seed Shelf》→ Me → Trophies / How I learn | 奖章显示实际完成的课文，学习记录显示该课文的提示使用次数。 |

生产构建通过。Python 739 项测试及 19 项子测试、Node 298 项测试通过。四套浏览器验收均通过。[Me 与练习](../../scripts/check-me-practice.playwright.js) · [五 Tab 和原题返回](../../scripts/check-student-navigation.playwright.js) · [两篇阅读与学习记录](../../scripts/check-two-stories.playwright.js) · [既有学生流程](../../scripts/check-student-workflows.playwright.js)
