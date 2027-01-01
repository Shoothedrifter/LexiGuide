# Wade V9 界面对齐 · P0 验收记录

2027-01-01 · 当前工作区 `noodle` · 改造前基线 `f610eae` · [实施清单](../superpowers/plans/2027-01-01-wade-v9-ui.md) · [逐页分析](../product/wade-v9-ui-alignment.md)

**五个模块已完成本地回归。** 375 × 812 下，学校版学生可以直接开启今日第一项，教师可以直接打开班报，家长可以先看到获准的本周建议。前后对照使用相同语言、视口和合成账号条件，保留产品现有的书目、学习记录、身份与分享规则。

[打开原型、改造前、改造后三栏对照](../../output/playwright/ui-candidate/review/index.html) · [下载离线包](../../output/playwright/Wade-V9-P0-Review.zip) · [原型画面编号](../product/wade-v9-ui-inventory.md)

## 首屏变化

下表记录元素上边缘距页面顶部的距离，单位为 CSS 像素。默认字号、英文界面，手机底栏从 y = 746 开始。学生和教师按钮高 51 像素，均完整显示在底栏上方。

| 375 × 812 场景 | 改造前 | 改造后 | 复验 |
|---|---:|---:|---|
| [学校版学生 · 开启第一项](../../output/playwright/ui-candidate/review/index.html#p-student) | 1029 | 398 | 扩展全开，点击主卡和第一行指向同一任务 |
| [个人版预读 · 准备作答](../../output/playwright/ui-candidate/review/index.html#d-read-preview) | 1044 | 634 | 浏览和预测不提前创建作答 |
| [教师 · 打开班报](../../output/playwright/ui-candidate/review/index.html#p-today-live) | 829 | 240 | 首页预览零次访问，首次打开写入一次 |
| [家长 · 获准的本周内容](../../output/playwright/ui-candidate/review/index.html#p-family-live) | 1381 | 129 | 先给可执行的家庭建议，再查看共享作业与版本 |

[1440 × 900 个人阅读页](../../output/playwright/ui-candidate/review/index.html#d-read-city)的正文与问题同顶对齐。原文宽度从 645 调为 607 像素，列间距从 43 调为 24 像素，问题栏从 561 调为 449 像素。手机优先展示题干，通过原文和问题之间的双向跳转保留当前作答。

## 逐模块验收

| 模块 | 已实现和保留的行为 | 主要 Playwright 回归 |
|---|---|---|
| 三端框架 | 共用页头、语言和阅读设置。760 像素及以下使用底栏，761–1020 使用 184 像素侧栏，更宽时使用 216 像素侧栏。学校入口由角色和开关决定，演示角色切换保持独立 | student-navigation、extension-navigation、site-accessibility、site-accessibility-pilot、demo-classroom |
| 学生首页 | 推荐、续读、编号计划和调整原因取自现有状态。保留教师锁定、到期冲突、部分完成、活动和材料入口 | wade-entry、plan-reasons、daily-progress、student-workflows、p0-journey |
| 书架与阅读 | 按可读目录筛选，保留预读、词义、求助、选句、理由、计分与回看。切换学科时隔离未提交内容。修复关闭词义层以及 PDF 延迟载入时的键盘焦点问题 | two-stories、city-reading、reading-help、reading-pip、measurement、cross-pack-support、word-assignment、subject-isolation、pdf-redaction |
| 教师今日 | 只读摘要与待办提前。查看原题再返回保留班级、周期和访问记录。取消干预不写入，确认后才提交。班级列表临时失败时隐藏学生数据，重新授权后恢复原访问。拒绝访问或移除班级会清除旧访问 | teacher-intervention、school-classroom、school-inbox |
| 家庭周报与共享作品 | 按当前孩子显示已授权建议、例题、词单和版本。分别处理无分享、证据不足和刷新失败。复验第 2 版已分享、第 3 版未分享、撤回、刷新和同账号重绑，旧版本未重新出现 | family-release、p0-journey、额外重绑复验 |

## 截图和复跑

- 图册覆盖 21 个场景，各有 1440 × 900 和 375 × 812 的改造前后截图。原型编号包括 001、002、024、027、028、037、038、043、131、135、138、147、154、158、160。002、037、038 缺少对应手机原型截图，图册保留空位。部分长页定位到目标组件。可按角色筛选、放大或查看长图。
- 默认字号逐场景检查 320、375、760、761、1020、1021、1280、1440 共八种宽度，168 组均符合导航宽度及单一主区域要求。九个核心场景另以英文和繁中 27 像素字号检查 144 组。两组均未发现超过 1 像素的页面横向溢出。放大后允许换行与纵向滚动。
- [完整浏览器结果](../../output/playwright/ui-candidate/verify/all-results.json)包含 4 次阅读演练、11 个演示用例、2 个手动求助回退用例、录制流程检查和 19 组试点用例，均通过。录制检查未覆盖已有视频。另用普通版复验材料能力开启、关闭、服务不可用和书架直达，以及导航与学生流程。
- [普通版材料回归](../../output/playwright/ui-candidate/verify/material.log)使用本机 OCR、语音和临时合成材料，验证了目标与信心选择、引用与对话、刷新恢复、反思、模糊原图回退、替换和删除。[家庭重绑记录](../../output/playwright/ui-candidate/verify/binding.log)另列四账号、双设备的版本隔离复验。
- 普通版、演示版、手动求助回退版、试点版均通过 TypeScript 与 Vite 构建。Python 通过 1133 项及 19 个子测试，Node 通过 309 项。试点版现有 PDF 分块为 501.34 kB，Vite 提示超过 500 kB。
- 图册、离线包、截图和运行日志保存在本机 Git 忽略的 `output/playwright/`。解压离线包后打开其中的 `index.html` 即可查看，图册不依赖后端服务。

从项目根目录按[实施清单的复跑准备](../superpowers/plans/2027-01-01-wade-v9-ui.md#复跑准备)定义构建与检查函数。以下命令独立输出新结果，避免覆盖本轮图册和验收日志。

```sh
export UI_OUT=output/playwright/ui-p0-rerun
mkdir -p "$UI_OUT"
npm test
npm run build -- --outDir "$UI_OUT/normal"
build_ui_candidate
check_ui_suite all
```

## 适用范围

- 本轮仅实施 UI 计划的 P0。保留 LexiGuide 品牌、现有题包、题目语言与评分规则。首页 Pip 提供分角色的本地操作指引。答题内继续使用原有帮助策略。没有新增外部模型调用、题包、诊断分数或后端权限。
- 学校版未提交的阅读草稿按工作区保留在内存中，刷新后以已保存记录为准。教师班级列表重新验权失败时，未确认的表单输入可能随报告关闭而清空。
- 验收使用本机 Chromium、临时数据库及合成账号，未使用真实学校数据。真机、实体屏幕阅读器及真实课堂体验仍需另行验收。
