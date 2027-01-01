# Wade V9 · P0 阶段 C 学习功能验收

2027-01-01　·　分支 `noodle`　·　起点 `e85fada`　·　工程验证版本 `d22b06c`

**工程验收通过，真实教学试点尚未放行。** C01–C07 的实现和自动化验证使用本机临时库、虚构名册及合成材料。按照本轮要求，阶段 C 从原计划 P1 调整为 P0。未部署到学校环境，未使用真实学生资料。教学复核、校方授权及六周学习效果不在本次通过的范围内。

[逐项计划](../superpowers/plans/2027-01-01-wade-v9-learning.md) · [题库及校审清单](WADE_V9_CONTENT.md) · [数据操作与恢复](../operations/PILOT_DATA.md) · [阶段 B 验收](WADE_V9_SAFETY.md)

## 按任务核对

| 任务与提交 | 改动前或复核时发现 | 验收结果 |
|---|---|---|
| C01 版本目录 `20cfe46` | 文章在两端分别登记，试点没有目录接口。旧文最初会被当成正式题包 | 19 项目录测试通过。固定版本、双语字段、证据句、题号、撤回、角色和范围均有校验。预览不创建作答。普通站书架与教师选文共用目录，试点按实际接收名单取可用版本的交集 |
| C02 候选题库 `f8d4517` | 旧材料仅两篇，Ferry 已曝光 | 17 项覆盖测试通过。2、6、12 篇分批报告均已生成。常规候选为 12 篇 36 题，三份独立测量共 9 题，跨池重复 0。**签核为 0/12 篇、0/3 组**，正式发布检查拒绝放行 |
| C03 跨篇支援 `a31e8e5`、`ef0beb7` | 甲文接受减辅后乙文重置。锁档曾漏过滤旧报告，首次自动预览曾被误算成独立答对 | 10 项技能测试及浏览器流程通过。City 两次达标后由本人确认 3→2，Seed 同技能保留 2，推断从 3 开始。拒绝、撤销、锁定、解锁、作业上限和旧请求分别核对。自动预览按题去重，主动提示分开计数。旧版 Seed 保留原题号，撤回评估期间的展示不补录，缺授权证据时独立性为未知 |
| C04 班级作业 `611d758` | 旧演示作业无法验证学校名单，跨班统计和退班后的导出曾未按原班过滤 | 9 项后端测试通过。按整班、小组、个人发布，冻结文章、材料、量规、香港到期日、上限和名单。首次领取才建作答。浏览器用教师界面发布，学生领取，API 写入阅读证据后用界面提交两版，教师批回并只分享第一版。家长只看到指定版本。另由 C03 的浏览器流程验证实际选句和解释操作 |
| C05 建档与续做 `19a2911` | 旧本机状态不能安全用于共用设备。过期版本会与另一设备的修改发生冲突 | 32 项后端测试及跨设备浏览器流程通过。档案及已确认回应可恢复，409 保留两份供选择。断线时未确认修改只留在当前页面内存，关闭页面前须重连保存。起点覆盖 4 道阅读、6 个词、3 句写作、图片口语自评和另 3 篇短读。跳过不推断能力，未录音 |
| C06 独立测量与复核 `a2cd142` | 旧检查不具备未见题分配。复核中发现提前取分、撤稿重发和恢复后曝光丢失的风险 | 17 项后端测试及浏览器流程通过。分配后锁定题组、技能与组别。首选、转助、缺测、技术丢失和撤回分别统计。交卷前学生看不到结果，转助遵守最新限制。两次解释不匹配仍可继续，教师复核追加原判、结论和原因，原答与首选不变 |
| C07 双语与阅读辅助 `dc94dcd`、`d22b06c` | 字号最高 24px，试点没有排版入口。部分繁中空态仍是英文，新版题包首查保存失败 | 普通站、Wade 与试点均验证 375px、27px 字号、键盘和可见焦点。六项排版调整及恢复默认可用，独立题保持排版并隐藏学习标注。模拟设备验证没有粤语时保留文字，重试后仅读出已显示题干。旧词、原句 ID 和读屏文本保持一致，重复查词不重复建卡 |

另有 1 项跨模块生命周期测试，合计 **105 项**，包含在全量测试内。该测试从第二台设备续做同一题，再加入作业、技能锁档、档案、测量和复核，生成快照后删除学生。检查原库与恢复库的 15 张关联表，已删除主体没有恢复，另一账号仍有效。

## 计量与内容边界

- G02 的目录校验和三份构建扫描通过，未检出目录中未见正文、未发布正文、题干、提示或理由样例的完整私有字符串。字串检查无法判断某一级提示是否在语义上泄题。第四级异文示范、双语、多解、阅读负担及 A/B 可比性仍需盲答与独立复核。
- G03、G04 的合成序列得到主组 1/3，缺测 1。获准听读组另列 1/1。首选后转助为 0/1 并标记选后转助。重试与重复请求不增加分母，学生不能通过历史摘要或导出查询未完成测量的逐题对错。没有获批的真人听读安排，单独听读组只在合成演练中可分配。
- [54 条仿学生理由](../../eval/reading-reasons.json)中，规则直接接纳 12 条，要求再说明 4 条，38 条待人工判断。对照合成标签，直接误接纳 0、直接误拒 0。待判断样例未当作正确分类。样例集中在 City，不能推算真实准确率。没有启用外部模型评理由。
- G08、G09、G12 已演练英繁切换、保留选择与草稿、换篇、换设备、个人与课堂分离、指定版本分享。试点沿用阶段 B 的麦克风和外部语音限制。粤语正向测试使用模拟本机音色，未核验实体设备发音。原两篇中 6 处词语标注尚无校方教学签核。
- 新起点题只对本机虚构且用途同意完整的名册开放。三篇延伸阅读以约 10 分钟为设计目标，尚未完成教学定级或学生实测。正式题库和起点检查均不得把合成授权或测试签名当作真实签核。

## 验证记录

环境为 macOS、Python 3.11.15、Node 25.9.0、Chrome 159.0.8154.113、Tesseract 5.5.4 和临时 SQLite。前端生产构建使用 Vite 6.4.6。试点浏览器使用回环 HTTPS 和一次性邀请，各组重新建库，拦截并检查跨来源请求。

| 检查 | 结果 |
|---|---|
| `npm test` | Python 942 项通过，另有 19 个子测试通过。Node 309 项通过，0 失败、0 跳过 |
| `npm run build`、`npm run build:pilot`、`VITE_WADE_DEMO=1 npm run build -- --outDir output/playwright/learning/wade --emptyOutDir` | TypeScript 和三份生产构建均通过 |
| 目录扫描、发布检查 | 三份构建扫描退出 0，`exposedFiles=[]`。严格发布检查退出 1，`releaseReady=false`，符合缺少真实签核时的预期 |
| 普通及演示浏览器 | Wade 入口、Pip、阅读支援、City 键盘阅读、示范课堂、双篇、全站无障碍均通过。新增测试验证无声后恢复本机粤语。未重新测量 A06 的网络时延 |
| 试点浏览器 | 5 组 C 专项均通过。B02–B07 的登录、共用设备、授权、导出、删除、本机 OCR 及恢复演练通过 |
| wheel 和 Docker | wheel 解压到临时目录后隔离导入，验证目录及 8 份迁移。禁网容器使用 UID 10001，验证全新建库与 004 升级、各自重复启动、外键、首页、登录、阅读、演示路由隔离和退出。现有 Hatch 包配置已包含全部 JSON，无需改依赖清单 |

### 复跑命令

先执行上表构建命令。以下命令在项目根目录运行，Playwright CLI 须已在本机缓存。省略 `PILOT_CHECK` 即重跑 B 的整套试点演练。

```sh
npm test
npm run test:python -- backend/tests/test_{pack_catalog,pack_coverage,skill_progress,pilot_assignments,learner_profile,measurement,learning_lifecycle}.py
.venv/bin/python scripts/validate-packs.py --dist dist --dist dist-pilot --dist output/playwright/learning/wade
for check in cross-pack-support school-classroom learner-sync measurement site-accessibility-pilot
do
  PILOT_CHECK="$check" npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot' || exit 1
done
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
PYTHONPATH=backend .venv/bin/python -c 'import json; from lexiguide.measurement import evaluate_examples; print(evaluate_examples(json.load(open("eval/reading-reasons.json"))))'
uv build --wheel --out-dir output/playwright/learning/wheel
docker build --build-arg APP_PROFILE=pilot -t lexiguide:pilot-c-check .
```

在启动的本机演示服务上打开 Playwright CLI 后，可用 `playwright-cli run-code --filename scripts/check-site-accessibility.playwright.js` 复跑排版与语音测试。仅在准备教学发布时单独执行 `.venv/bin/python scripts/validate-packs.py --release`。退出 1 时保持发布关闭，按报告核对未审版本。

## 回退与待签认

1. 题包或提示有误时停止受影响版本的发放和写入，保留原版回看与已提交证据。标记已曝光材料，未打开的已撤稿测量才可更换新卷。已见文章更换版本仍属已见。
2. 发现错班、错家庭、授权或数据恢复异常时停止相关试点服务，保留权威库及删除回执。按[恢复说明](../operations/PILOT_DATA.md)在新目录核验同版本备份。禁止直接将 008 库挂回阶段 B，也不得用旧备份覆盖最新撤权、删除、首选或曝光状态。
3. 排版异常可恢复设备默认值。学习辅助不可用时仍可用文字完成。临时回退演示使用隔离演示库，不能将试点数据带入演示环境。
4. 解除教学发布限制仍需材料权利确认、独立盲答与复核、起点阅读时长实测、实体设备语音核验，以及阶段 B 的真实身份与同意流程、D05 最终准入。未开展真实六周观察。
