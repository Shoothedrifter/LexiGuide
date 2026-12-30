# Wade V7 首轮演示验收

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
