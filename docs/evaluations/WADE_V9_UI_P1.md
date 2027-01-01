# Wade V9 界面对齐 · P1 验收记录

2027-01-01 · `noodle` 当前工作区 · [实施清单](../superpowers/plans/2027-01-01-wade-v9-ui-p1.md) · [原型索引](../product/wade-v9-ui-inventory.md) · [P0 验收](WADE_V9_UI_P0.md)

**十个模块均已完成本地截图对比和功能回归。** [浏览原型、P0、P1 三栏对照](../../output/playwright/ui-p1/review/index.html)或[下载离线图册](../../output/playwright/Wade-V9-P1-Review.zip)，解压后打开 `index.html`。可筛选模块、切换桌面和手机、点击放大、查看长图。左右方向键切换场景。

对照基线取自本轮开始时的 P0 工作区，包含 `f610eae` 之后尚未提交的 P0 改动。保留原有题包、课堂账号边界、评分、分享和撤权规则，未改后端与依赖。截图来自本机 Chrome、临时服务和合成账号。图册和日志保存在 Git 忽略的 `output/playwright` 目录。

## 逐模块结果

| 模块与场景数 | 画面和行为 | 主要 Playwright 用例 |
|---|---|---|
| [我的与设置 · 12](../../output/playwright/ui-p1/review/index.html#me) | 六个页签、个人简介、最多四件作品、奖章、逐题证据和提示次数、近七天练习及本机心情。五种排版预设和五种字体支持[实时试读](../../output/playwright/ui-p1/review/index.html#settings)。保留四项起点检查、连续字号、语音和学校档案同步 | me-practice、student-navigation、two-stories、learner-sync、site-accessibility |
| [写作 · 7](../../output/playwright/ui-p1/review/index.html#write) | 按实际文类和草稿筛选、随机选题、自填教师题。理解、构思、初稿、修改、反馈可接续。初稿与修订独立，自填任务只供个人使用 | short-email、student-workflows、rubric-writing |
| [词汇 · 12](../../output/playwright/ui-p1/review/index.html#pack2) | 词包来源、复制、收藏、多行校对、六种练习。正式复习每轮最多五词，错词和自由练习可访问整包且不改到期日。学校端按服务器日期显示全部到期词 | student-workflows、two-stories、word-assignment |
| [校测与 DSE · 15](../../output/playwright/ui-p1/review/index.html#school) | 校测日程、短练习、DSE 七个栏目、[限时模拟](../../output/playwright/ui-p1/review/index.html#mock-start)与交卷回看。保留计时、恢复、改期和撤回 | mock-practice、me-practice |
| [游戏 · 7](../../output/playwright/ui-p1/review/index.html#games) | 分组目录、推荐、暂停续玩、逐题反馈与班级墙。私人练习和班级分享各自遵循原有权限 | games-privacy、me-practice |
| [中文科 · 8](../../output/playwright/ui-p1/review/index.html#cn-home) | 独立配色和进度、阅读对照、文言、字词、写作及个人页。中英文练习数据分开 | subject-isolation、extension-navigation |
| [教材 · 4](../../output/playwright/ui-p1/review/index.html#d-materials) | 文库、只读预览、带材料进入布置、学校 PDF 逐页遮挡和确认。保留教师身份、参考材料用途与上传边界 | demo-classroom、pdf-redaction、shelf-materials、material-demo |
| [量规 · 2](../../output/playwright/ui-p1/review/index.html#p-rubrics) | 并排查看模板和编辑副本，已发布版本独立保留。演示文库允许 1000 字符，超过发布上限 500 字符时提示修改，保留原文 | demo-classroom、rubric-writing |
| [布置 · 4](../../output/playwright/ui-p1/review/index.html#p-assign) | 阅读、写作、词包和考试分别核对内容与收件范围，保留题包、分组、帮助上限、截止日期和接收版本 | school-classroom、demo-classroom、word-assignment、mock-practice |
| [家校沟通 · 3](../../output/playwright/ui-p1/review/index.html#p-inbox) | 编写与历史并排，教师预览后确认发送，家长在授权会话内回复。演示家庭笔记继续私存 | school-inbox、family-release、p0-journey |

## 画面与尺寸

- 图册收录 **74 个场景**，对应 60 个不同的原型状态。所有 P1 场景均有 1440 × 900 和 375 × 812 截图，53 个另有 27px 英文与繁中截图。68 个有对应的 P0 场景。自填题目和五种新增个人练习没有 P0 画面，22 个场景没有对应的手机原型样本，均在图册中标明。[图册自检](../../output/playwright/ui-p1/review-check.log)验证了 692 张图片解码、筛选、切换、放大与键盘操作。
- [跨模块测量](../../output/playwright/ui-p1/after/results.json)覆盖 38 个页面，分别在 320、375、760、761、1020、1021、1280、1440 像素宽度下检查英文默认字号、英文 27px 和繁中 27px。912 次检查均为单一可见主区域，未发现横向溢出或所查控件超出左右边界。
- [写作和词汇](../../output/playwright/ui-p1/study/latest/measure.json)另做 304 次测量。桌面目录宽 1080，三张卡片各宽 348，间隔 18。构思和翻卡宽 680，写作主栏与提纲宽 642 和 402。[校测、游戏、中文科](../../output/playwright/ui-p1/practice/latest.log)另核对 31 个桌面及手机场景，中文阅读主辅栏宽 606 和 450。
- [教学和家校](../../output/playwright/ui-p1/school/latest/metrics.json)另测 11 个场景、8 种宽度、两种语言、两档字号，共 352 次。教材、量规与布置主辅栏约 642 和 402，消息双栏约 569 和 475。以上专项测量和跨模块抽样有交集。

## 回归与修复

- [全套浏览器结果](../../output/playwright/ui-p1/verify/all-results.json)和[执行日志](../../output/playwright/ui-p1/verify/all-browsers.log)覆盖 4 次阅读演练、11 项演示用例、2 项手动求助回退用例、录制流程校验和 19 组学校试点用例。录制校验没有覆盖已有视频。四个账号、两台模拟设备的联测确认个人第 3 版、家庭可见第 2 版和班级第 2 版各自独立。
- [普通版五项回归](../../output/playwright/ui-p1/verify/normal.log)覆盖材料入口、导航、学生工作流、个人练习和短邮件。[普通版材料回归](../../output/playwright/ui-p1/verify/material.log)另验证本机 OCR、语音、键盘操作、刷新恢复、模糊图片回退、替换和删除。
- 普通版、Wade 演示版、手动求助回退版、学校试点版均通过 TypeScript 与 Vite 构建。[自动化测试](../../output/playwright/ui-p1/verify/final-tests.log)通过 Python 1133 项及 19 个子测试、Node 312 项。试点版现有 PDF 分块为 501.34 kB，仍有 Vite 体积警告。
- 回归中修正了设置页返回位置和焦点、自填作文进入作品架的条件、翻卡正面的单词标题、学习记录的题号以及超过五词的自由练习。复测还确认跨档案访问不会显示他人的自填作文，复制词包后批量加词不会改动原包。

## 适配范围

保留 LexiGuide 品牌、现有内容和授权。写作题库没有统一的年级与每日话题数据，按真实文类和草稿提供筛选。自建词没有可靠音节信息时按字母拼词。奖章、进度和提示次数取自已有记录。近七天图表按设备上的已完成引导练习和每篇故事的最后一次完成统计。

排版比较实验、新场景游戏、外部游戏对接及完整中文题库按[分期方案](../product/wade-v9-ui-alignment.md#6安排开发和验证)留在 P2。本次验证限本地 Chrome 和合成数据，未在真实学校环境、实体移动设备或真人读屏操作下验收。
