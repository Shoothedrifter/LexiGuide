# Wade V9 界面对齐 · P2 验收记录

2027-01-01 · `noodle` 当前工作区 · [实施清单](../superpowers/plans/2027-01-01-wade-v9-ui-p2.md) · [原型索引](../product/wade-v9-ui-inventory.md) · [P1 验收](WADE_V9_UI_P1.md)

[打开三栏对照](../../output/playwright/ui-p2/review/index.html) · [下载离线图册](../../output/playwright/Wade-V9-P2-Review.zip)

图册并排展示 V9 原型、P1 基线和 P2 实现。可按模块筛选，按左右方向键换页，切换手机、桌面或只看改造后。点击截图可放大，手机和桌面均可查看长图。离线包解压后打开 `Wade-V9-P2/index.html`。

基线来自本轮开始时保存的 P1 工作区，含 `f610eae` 之后未提交的 P0 和 P1 改动。原型编号指向同一功能或交互阶段，文字、真实数据、校内导航和权限沿用 LexiGuide。截图采用本机 Chrome、临时服务和合成账号，图册与日志保存在 Git 忽略的 `output/playwright` 目录。

## 六个模块

| 模块与场景数 | 已验证的交互 | 主要 Playwright 用例 |
|---|---|---|
| [排版试读 · 8](../../output/playwright/ui-p2/review/index.html#fit) | 从设置进入三轮短文、理解题和舒适度选择。时间过短、字号变化或偏好并列时不给建议。可退出、重做或明确应用，保留字体和字号。时钟模拟每篇 24 秒，结果只供本次试读 | layout-trial、me-practice |
| [阅读文库 · 9](../../output/playwright/ui-p2/review/index.html#shelf) | 个人书架有 2 篇原有引导阅读和 11 篇原创自主阅读。支持搜索、按主题、年级、进度、文类和篇幅筛选、随机选书、预读、听读与续读。[学校书架](../../output/playwright/ui-p2/review/index.html#school-search)只检索当前账号可见的题包 | library、student-workflows、two-stories、measurement、cross-pack-support |
| [教师游戏 · 8](../../output/playwright/ui-p2/review/index.html#make-game) | 可使用草稿、已发布版本或粘贴词表制作拼写、词义、考前复习三类游戏。教师先试玩，再经原有词包核对和班级确认布置。学生可在指定版本上自练，试玩不写班级结果。[外部游戏](../../output/playwright/ui-p2/review/index.html#sites)检查地址并提供纯英文词表 | word-assignment、extension-navigation |
| [场景练习 · 16](../../output/playwright/ui-p2/review/index.html#games2) | 对应 101–115。11 类原练习接入港湾、夜市、雾夜、鲨鱼湾、接字母和音节、组词、货柜、电车、位置与证据等画面。验证暂停恢复、键盘选取、撤销、无计时操作和减少动态效果。渡轮支线、秘密故事与解谜仅供本页练习，班级墙沿用原有分享规则 | games-privacy、me-practice |
| [中文科 · 15](../../output/playwright/ui-p2/review/index.html#chinese2) | 对应 116–130。补充记叙文与实用文选句、释词、文言听读和背默、一字多义、部件砌字、排句、周记及个人进度。校内四组同步练习独立保留。粤语朗读取决于本机音色 | subject-isolation、extension-navigation、[窄屏触控](../../output/playwright/ui-p2/final/cn-touch.log) |
| [家庭周报 · 13](../../output/playwright/ui-p2/review/index.html#family-week) | 四个页内入口连接家庭建议、[五项技能](../../output/playwright/ui-p2/review/index.html#family-progress)、作品和词单。验证阅读例题、授权写作定稿、六类家庭情境、切换孩子、离线清除、撤回及恢复。切换至信箱不会自动带出私人内容 | family-release、rubric-writing、p0-journey、[双周与多版本](../../output/playwright/ui-p2/family/after.log) |

## 截图和交互复核

- **69 个场景，58 个不同的原型状态。** 每个 P2 场景都有 1440 × 900 和 375 × 812 截图、两种宽度的长图，以及英文和繁中界面下的 27px 截图。中文科的原文和练习语言保持繁中。46 个场景有 P1 对应入口，28 个有手机原型。缺失的原型或基线截图在对应栏标明。[图册自检](../../output/playwright/ui-p2/review-check.log)覆盖 681 张图片解码、逐页切换、筛选、放大和键盘操作。离线压缩包已核对文件清单与完整性。
- [排版试读](../../output/playwright/ui-p2/personal/after/metrics.json)、[文库](../../output/playwright/ui-p2/study/after/metrics.json)、[教师游戏](../../output/playwright/ui-p2/teacher/after/metrics.json)在 320、375、760、761、1020、1021、1280 和 1440 像素下测量默认字号、英文 27px 和繁中 27px。[家庭周报](../../output/playwright/ui-p2/family/after/metrics.json)另测繁中默认字号。共 1016 次测量，均只有一个可见主区域，未发现页面或所查控件横向越界。
- [场景练习](../../output/playwright/ui-p2/game/after.log)和[中文科](../../output/playwright/ui-p2/cn/after.log)另测 320、375、760、761、1020、1021、1440 像素下的两种界面语言和 27px 字号，未发现页面横向溢出。中文科在 320px 触屏模拟下另验选句、词语弹窗、文言、部件砌字、周记和个人页。
- 独立复核后修复了四处问题。直接打开自主阅读即创建书签，预读链接消失后焦点回到同一书卡，文言大字按钮实际切换字号，家长只打开词单时不会请求作文。[逐篇回归](../../output/playwright/ui-p2/final/entire-library.log)遍历 11 篇自主阅读的 33 个选项，每篇都有唯一正确选项和依据段落，刷新后 11 篇均保留已读状态，未向 API 写入数据。

## 数据和内容边界

- [题包清单](../../backend/lexiguide/content/manifest.json)中的 10 份练习草稿仍未发布。新增个人读物只在浏览器内保存自测记录。学校书架不展示私人读物、未获准题包或独立测量内容。试读给出的排版建议未经真人测评验证。
- 教师工具在本地检查六个支持站点的 HTTPS 路径，移除查询参数和片段，拒绝嵌入代码。预览时不连接第三方，教师需主动打开外站。没有自动对外发布、同步成绩或独立游戏发布接口。
- 新增中文内容和场景支线供自练，仍需学科教师审核。周记等临时内容不跨设备同步，也不会交给教师。保留原有题组的正式保存和科目隔离。
- [家庭周报接口](../../backend/lexiguide/family_reports.py)增加获准阅读版本的香港提交日期和两个连续七天窗口的技能计数。每项作业只用最近的有效分享版本计数，显示使用提示、重试或略过的题数及总题数。三项阅读技能有同类记录才能比较，长词朗读、写作和整学期趋势缺少可比依据。没有为原型 161 开放家长拼写判分，也不推算私人词汇熟练度。授权写作详情按分享版本和量规版本展示，接口未提供提交日期。

## 最终构建与回归

- [普通版](../../output/playwright/ui-p2/final/normal-build.log)、[Wade 演示版](../../output/playwright/ui-p2/final/wade-build.log)、[手动求助回退版](../../output/playwright/ui-p2/final/rollback-build.log)和[学校试点版](../../output/playwright/ui-p2/final/pilot-build.log)均通过 TypeScript 和 Vite 构建。试点版已有的 PDF 分块仍为 501.34 kB，触发 Vite 体积警告。
- [自动化测试](../../output/playwright/ui-p2/final/test.log)通过 Python 1134 项及 19 个子测试、Node 314 项。[浏览器全套结果](../../output/playwright/ui-p2/final/all-results.json)与[执行日志](../../output/playwright/ui-p2/final/all-browsers.log)覆盖 4 次阅读演练、13 项演示用例、2 项手动求助回退、录制流程校验和 19 组学校试点回归。录制校验没有覆盖已有视频。四账号双设备联测中，个人第 3 版、家庭可见第 2 版、班级第 2 版保持独立。
- [普通版七项回归](../../output/playwright/ui-p2/final/normal.log)验证材料入口、学生导航与工作流、个人练习、短邮件、试读和文库。[普通版材料专项](../../output/playwright/ui-p2/final/material.log)另验证本机 OCR、语音、键盘、刷新恢复、模糊图片回退、替换及删除。[试读与书签复测](../../output/playwright/ui-p2/final/extra-results.json)包括中途更改字号和偏好并列。
- 测试限本机 Chrome 和合成数据。未在真实学校账号、实体移动设备、真人读屏或第三方游戏站点上验收。未提交、推送或部署。
