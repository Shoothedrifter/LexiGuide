# Wade V9 界面 P3.0 验收

2027-01-02 · [三栏截图对照](../../output/playwright/ui-p3/review/index.html) · [P3 实施计划](../superpowers/plans/2027-01-02-wade-v9-ui-p3.md)

## 170　从家庭作品追问

在一位合成家长关联两个孩子、孩子 B 有两位教师的场景，旧版从 B 的阅读作品进入时会选中孩子 A 的会话。现在从作品进入仅展示当前孩子有权联系的教师，家长选人后可核对孩子、班级、教师和主题。阅读默认 Reading，写作默认 Homework。作品接口缺少足以唯一指定教师的班级或会话信息，因此即使筛选后只有一位候选人，当前流程也要求明确选择。

- Playwright 验证了切换孩子和教师、同一会话刷新保留草稿、切换教师清空草稿和预览、无可用联系人、重载、浏览器返回再前进、写作版本撤回。追问专项全程停在发送确认之前，消息 POST 数为零。普通信箱的确认发送由 school-inbox 回归覆盖。[改前失败](../../output/playwright/ui-p3/01/red.log) · [改后通过](../../output/playwright/ui-p3/01/green-final.log)
- 窄屏的完整身份信息支持换行。使用英文及繁中复核，并检查字号和宽度变化。36 张改后截图独立重复采集，其中 31 张逐像素相同，其余 5 张记录了差异区域。[选择联系人](../../output/playwright/ui-p3/01/C106/after/single-candidate-375.png) · [预览](../../output/playwright/ui-p3/01/170/after/preview-zh-375.png) · [撤回](../../output/playwright/ui-p3/01/C107/after/withdrawn-375.png) · [重复截图差异](../../output/playwright/ui-p3/01/repeat-pixels.json)
- 阅读授权按当前家庭周报的 ETag 核验。当周报其他内容变化时也可能要求重新进入作品。写作按具体作品和分享版本核验。

## 046　手机阅读提示和底栏

窄屏布局按实际导航高度给 Pip 预留空间。导航换行、字号调整和视口旋转时重新测量。短横屏可在提示框内滚动操作。375 × 812 下，继续思考按钮从 y=738–784 移至 y=672–718，与 y=746 的导航顶边相隔 28 px。桌面侧栏下方无需额外预留。

Playwright 在 12 种视口尺寸分别实际点击提示、继续思考与导航，检查提示计数、停留页面及请求次数。24 个按钮中心均命中自身，含 740 × 360、27 px 字号的横屏场景。原有键盘、暂停时钟、独立题、重试和手动求助流程另行回归。[改前失败](../../output/playwright/ui-p3/02/red.log) · [改后通过](../../output/playwright/ui-p3/02/green.log) · [命中矩形](../../output/playwright/ui-p3/02/pip-hit.json) · [375 宽截图](../../output/playwright/ui-p3/02/046/after/view-m.jpg)

图册覆盖 008、045、046、170 四个场景，可切换 1440 × 900、375 × 812 及整页图。取样使用本机 Chrome、合成账号及临时服务，移动端按浏览器视口模拟。

## 集成回归

普通版、Wade 演示版、手动求助回退版和试点版均通过 TypeScript 与 Vite 构建。最终浏览器回归通过 4 次阅读演练、13 项演示、2 项回退、录制流程检查及 20 组试点用例。Python 通过 1,134 项和 19 个子测试，Node 通过 314 项。[浏览器汇总](../../output/playwright/ui-p3/final/browsers.json) · [自动化测试日志](../../output/playwright/ui-p3/final/tests-final.log)
