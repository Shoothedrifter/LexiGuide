# 子潇的 LexiGuide 开发交接

2027-01-02 · 本轮基于 `main` 的 `232abe2` · 团队试用和比赛演示

P3.2 的建档、学习工具、游戏与中文、教师备课改动已通过功能回归。先在比赛版体验证据阅读和示例课堂。跨文章的支援选择与个性化阅读建议在独立学校试点中使用合成账号验证。[本轮验收与未完成范围](evaluations/WADE_V9_UI_P3.md) · [比赛部署](operations/HONG_KONG_DEPLOYMENT.md) · [原实施计划](superpowers/plans/2027-01-02-wade-v9-ui-p3.md)

## 取得代码并启动

在包含本轮改动的完整工作目录操作。基线提交不含本轮改动。若要继续开发，先检查本地修改，按团队约定在自己的分支同步最新 `main`。服务器专用压缩包请直接按部署手册运行。

```bash
git status --short
npm ci
uv sync --frozen --python 3.11
sh deploy/preview-wade.sh --build
```

需要 Node 22.18 或更高版本、Python 3.11、uv 和 Chrome。打开 [本机比赛预览](http://127.0.0.1:5491)，同源 `/api/health` 应返回 `{"ok":true,"mode":"template"}`。再次启动可省去 `--build`，按 Ctrl+C 停止。预览只绑定本机，数据在 `data/team-preview/wade-demo/`。热更新开发入口是 `VITE_WADE_DEMO=1 npm run dev`，普通版用 `VITE_WADE_DEMO=0 npm run dev`，两者默认使用 5273 端口。学校试点使用独立构建及临时服务。[启动脚本](../scripts/dev.mjs) · [构建配置](../vite.config.ts) · [开发手册](DEVELOPER_HANDOFF.md)

## 第一次走查

1. **学生**　从首页进入《A New City》，选证据句、查词、返回原句并提交解释。切到设置放大文字后返回，核对答题状态。独立题中检查辅助功能限制。[学生导航](../scripts/check-student-navigation.playwright.js)
2. **教师**　用试点用例打开班报，切换周期，先看统计和待办，再进入学生原题。返回后检查周期、焦点和干预选择。统计值要与当前授权班级的数据一致。[教师干预](../scripts/check-teacher-intervention.playwright.js)
3. **家长**　从周报进入作品目录，筛选后打开详情，再返回原作品。使用两个孩子的合成家庭，从孩子 B 的作品进入信箱，核对候选教师和预览中的孩子、班级、主题。切换对象后旧草稿和预览应清空。[家庭分享](../scripts/check-family-release.playwright.js) · [追问收件人](../scripts/check-family-contact.playwright.js)

## 本地回归

以下命令在仓库根目录执行。浏览器脚本使用一次性邀请和临时本地数据。先停止开发服务，准备 Playwright CLI 和本机 Chrome。运行前确认 `playwright-cli --version` 可用。若没有全局命令，可在当前终端用 `npx --yes --package @playwright/cli -c 'playwright-cli --version'` 检查，再用相同的 npx 包装方式运行浏览器总入口。

```bash
npm test
export PYTHONPATH=backend PYTHON_DOTENV_DISABLED=1
out=output/playwright/acceptance
mkdir -p "$out"
VITE_WADE_DEMO=0 npm run build
VITE_WADE_DEMO=1 npm run build -- --outDir "$out/wade"
VITE_WADE_DEMO=1 VITE_WADE_MANUAL_ONLY=1 npm run build -- --outDir "$out/rollback"
VITE_WADE_DEMO=0 npm run build:pilot
PILOT_CHECK=family-contact .venv/bin/python scripts/check-pilot.py dist-pilot
npx --yes --package @playwright/cli -c '.venv/bin/python scripts/check-wade-browsers.py --suite all' > "$out/browser.json"
```

本轮通过 Python 1,138 项及 19 个子测试、Node 314 项，浏览器覆盖 4 次阅读演练、13 项演示、2 项回退、录制流程及 20 组试点。试点构建的 PDF 分块约 501 kB，Vite 有体积提示。浏览器验证使用本机 Chromium 和模拟移动视口。[P3.2 功能验收记录](evaluations/WADE_V9_UI_P3.md) · [浏览器入口](../scripts/check-wade-browsers.py)

## 接手时重点看这些边界

- **家校追问**　作品缺少可唯一确定教师的班级或会话标识，家长须明确选人。阅读按家庭周报 ETag 校验，其他周报内容变化也可能要求重新打开作品。写作按作品和版本校验。保留撤回监听及确认发送步骤。[信箱](../src/components/Classroom/TeacherInbox.tsx) · [授权监听](../src/components/Classroom/FamilyRelease.ts)
- **移动端**　阅读提示按底栏实际高度避让。改导航时复测 760/761 px、短横屏、27 px 字号和两个按钮的实际点击。文库在 375 px 下有 13 本书，列表约 3299 px，首卡约 234 px。[P3.0 验收](evaluations/WADE_V9_UI_P3_0.md) · [阅读提示测试](../scripts/check-reading-pip.playwright.js)
- **学习记录**　自练、正式作业和独立测量各有保存与权限规则。模拟卷切题沿用同一次作答和计时。未获准内容、教师私密备注和私人复习记录须留在各自范围内。真实试点前核对身份、材料和数据保留要求。[试点数据操作](operations/PILOT_DATA.md) · [课程审核](evaluations/WADE_V9_CONTENT.md)

## 本轮功能与后续视觉复核

| 顺序 | 任务 | 复核重点 |
|---|---|---|
| 8 | 建档、起点检查、个人页 | 可选步骤能跳过，返回保留草稿，双设备冲突可恢复 |
| 9 | 阅读辅助、写作和词包 | 阅读工具状态清楚，写作可续做，词包总到期数与本轮数量分别可见 |
| 10 | 游戏与中文科 | 手机首屏能操作，私人自练与正式提交有明确提示 |
| 11 | 教师备课 | 草稿显示来源，切换会话清除旧草稿，发布须确认 |
| 12 | 集成验收 | 四种构建和全套功能回归已通过，仍需补齐三栏图册和真机复核 |

每个模块先写能复现差异的断言，再改界面。使用同一合成样本拍原型、改前、改后三栏，保留桌面 1440 × 900、手机 375 × 812 的视口和整页图。按计划补测断点、繁中、键盘与大字号。逐项核对功能后再勾选计划。[逐项差异清单](product/wade-v9-ui-reaudit-index.md) · [V9 原型](https://www.perplexity.ai/computer/a/fb7d560b-cc04-42f2-98f4-fb26dc654119)

截图、图册和日志在交接机器的 `output/playwright/` 下，Git 会忽略该目录。P3.1 图册入口为 `ui-p31/review/index.html`。异机查看时需另行取得图册目录，或按上面的命令重新生成测试结果。仓库内的验收文档保留了关键尺寸和复现步骤。
