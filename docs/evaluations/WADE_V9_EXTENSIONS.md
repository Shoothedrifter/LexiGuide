# Wade V9 · P0 阶段 E 教学扩展与容量验收

2027-01-01 · 分支 `noodle` · 起点 `af1fe0c` · 应用 `087805d` · 容量演练 `984ccdc` · [E01–E08 计划](../superpowers/plans/2027-01-01-wade-v9-extensions.md) · [总验收表](../superpowers/plans/2027-01-01-wade-v9.md)

**E01–E07 本机合成验收通过。E08 完成容量测量，维持单 worker。真实学校暂不放行。** 根据实施要求将原 P2 的 E 提到 P0。参与的真实学生、教师和学校均为 0。未发送外部消息、接入外部模型、上传真实材料、改动部署或扩大名单。

## 分项结果

各项共享 `087805d` 的访问控制、下载、过期与恢复修正。E01–E08 专项共 76 项，另有 11 项开关、隐私及保留期测试和 5 项恢复测试，合计 **92 项**，均计入全量回归。

| 项目与本地提交 | 发现及修复 | 最终验证 |
|---|---|---|
| E01 词包 `73892c0`、`69aea7d` | 起初无按校开关与入口。同词重发或收藏原文后，下载仅保留聚合词卡对应的回执。改为逐来源验证 | 8 项。批量校对、复制、星标、删除、课堂释义／拼写／考前任务、原句回跳与六种练习。按香港日间隔 1、3、7、21 天，错词次日重练，每轮最多 5 词，允许不拼写。私练不提交，独立题禁查词 |
| E02 写作 `6e4c787`、`ed3866e` | 旧确认可能随教师新批改多分享评语。改为冻结分享范围，陈旧确认返回 409，转班后重新核对下载 | 11 项。11 份候选均有量规、两稿和批回样例。学生先读量规、列四点、起稿、修订及自查。独立模式禁语音与拼写检查。只改邮件主题也形成 v2，错版、超分、跨教师改动和未分享读取均拒绝。原短邮件流程另验通过 |
| E03 校测 `236b868`、`21e3b04` | 旧保存回执可能覆盖第二设备新稿，发布已成功但刷新失败可能重发。旧稿须显式载入新版，发布后只重试刷新 | 14 项。自建和班级日程按香港日立即或提前 7／14 天展示，同日冲突、改期、撤回及预算均核对。五类短练、七个入口、原创阅读与写作分卷及迷你模拟。计时默认关闭，可选 20／25 分钟。刷新不续时，模拟不计六周成绩 |
| E04 家校消息 `f2b939c` | 初测无入口。换号后旧标签可借另一方会话误发或记笔记。现校验标签页所见身份，重绑建立新线程 | 4 项及跨模块测试。联系人由当前关系决定。预览草稿消息数为 0，双击确认后为 1。双方回复、未读、待回复、撤权与私人会面笔记均验证。班级事实有来源，分层短文、工作纸、短课和通知使用本地模板，仅校内确认发送 |
| E05 练习与展示 `69aea7d` | 已答对或移出前五的错词曾使旧练习消失。已保存的题按原词卡重新授权。首轮键盘脚本抢在按钮可操作前执行，改为等待可操作再按回车 | 16 项。3＋5＋3 共 11 类、22 道自编题逐项开始、暂停、重载、完成、回看。重复完成不重复奖励。装扮与最多 4 项精选默认私有。展示仅含固定图案及短语，教师可暂停，学生可撤回。跨班请求、失效授权与重放被拒绝 |
| E06 PDF `d235134` | 照片授权撤回或材料提前到期曾影响下载过滤。现按材料、会话及预览期限取最短值 | 12 项。只接受内置两页合成件。第二页含隐藏层、注释和表单。未全审时上传请求为 0。重绘遮挡后核对整页像素，实际本机 OCR、低置信复核、下载 PNG、修订定位、许可及试题审核、跨班、撤回、取消、失败与删除通过。任意真实 PDF 仍禁用 |
| E07 中文科 `ad00050` | 选中状态悬停时对比度不足，已修复并加 4.5∶1 自动检查。保留天数由服务端提供 | 9 项。主頁、閱讀、文言、字詞、寫作、我六入口共四组自编样例。切换界面语言、跨设备续答和返回英文第二题通过。中文进度不进入英文推荐、独立测量或考试统计。用模拟声音列表核对本机粤语筛选和无声音降级，未验实体设备发音 |
| E08 容量 `984ccdc` | 初测缺少本地压测入口，复核修正 OCR 忙时重试账号 | 2 项及两轮独立压力演练。双实例交替写、失去通知、提交后停止、重开报告与撤权通过。24 学生＋1 教师报告接口最慢 194.55 ms，重启至最后一份报告 385.74 ms。每轮三份并发 OCR 有一份返回 429，原账号重试成功。[原始数据](WADE_V9_SCALE.json)与[判断依据](../operations/PILOT_SCALE.md) |

## 权限、数据与回退

1. 普通、Wade 演示与学校试点分构建。扩展使用试点工作区的独立页面，未改动演示资料结构。八个开关经离线命令逐一开关，第二所学校不受影响。未开通的深链接和接口、非本机来源复制的开关均无法启用预览。训练与正式测量分别存储。
2. 将保留期设为 1 天，先在清理任务执行前尝试读、下载和重新收藏，复现过期记录可读。修正后按学校期限和 30 天上限过滤，重新收藏获得新 ID。另验日程先过期、本人练习仍在期限内时，只解除作答关联。默认 PDF 最多 7 天。
3. 恢复初测发现新班级外键失败、孤立记录与已撤权课堂内容回流。改为限定快照名册与当前授权，保留合规的较新私人记录。重新验证备份后加人、加班、撤权、撤销分享、学校关停及删除。对其他学生和外键无影响。较新名册不自动迁入候选恢复库。
4. 按模块停用 `words`、`writing`、`exams`、`messages`、`games`、`wall`、`pdf`、`chinese`。班级墙先停 `wall`。隐私事件同时撤销相关授权。保留 021 数据结构，按有效授权提供本人核身下载与删除，复查旧标签、直达 API 和备份恢复。详见[操作手册](../operations/PILOT_DATA.md)。

## 总验收复核

| 编号 | 证据与边界 |
|---|---|
| G01、G05 | [本次浏览器计时](WADE_V9_EXTENSIONS_TIMINGS.json)中，三轮全新建档至首题为 335、289、318 ms，已有档案为 100、102、103 ms。12 次点击至教师端呈现最大 48 ms，超过 1 秒为 0。另轮断线后同请求重发，恢复 3 个事件，无重复。仅限本机 |
| G02、G03 | 三份产物中私有题包暴露 0，跨池重复 0。演示扫描 4 份资源、7 题、28 级提示。理由两次未匹配仍可继续并转复核，改对不回填首次正确。提示语义、争议理由和难度仍待教师盲审 |
| G04、G06 | 独立限制、转助和重试计数通过。个人中位数 30 秒时，60,000 ms 不弹、60,001 ms 可弹，思考后静默 90 秒。后台、朗读和弹窗抑制通过，未实录学生语音 |
| G07、G10、G11 | B02–B07 重跑通过。照片与合成 PDF 分别验证，三角色及跨校、跨班、未绑定、换号、权限撤销和删除后恢复均有拒绝检查。普通演示不继承学校资料。真实材料和目标恢复介质尚未验收 |
| G08、G09 | 375×812、24px 正文的 City 全键盘阅读及教师日志通过，切换繁中、刷新保留选择和草稿。另跑 150% 排版及无语音降级。三角色按键进入各自预览再返回，无页面横向溢出 |
| G12、G13 | 跨设备、跨篇、版本冻结、个人及课堂记录分开。已重跑[阶段 D](WADE_V9_PILOT.md)汇总、计划、干预、家报及六周合成对账。3 个虚构主体，真实参与者为 0，`readyForStudents=false`，未据此推断教学成效 |

## 环境与复跑

macOS 26.6.2 arm64，Python 3.11.15，Node 25.9.0，Chrome 159.0.8154.113，Tesseract 5.5.4。使用临时目录和独立 HTTPS 合成名单。未接入共享学校出口。普通站、Wade 演示及学校试点构建均成功。试点 PDF.js 按需加载，压缩前约 501 kB，另有约 1.23 MB 的 worker，Vite 给出超过 500 kB 的分块提示，保留原告警阈值。普通及演示构建均未包含试点词包或 PDF 页面分块。

- `npm test` 通过 Python 1,093 项和 19 个子测试，Node 309 项，失败与跳过均为 0。变更 Python 文件的 Ruff E9、F，浏览器脚本语法和 Git 空白检查通过。
- 试点基础流程、C／D 九组和 E 八组 Playwright 检查通过。演示另跑 `short-email`、`wade-entry`、`reading-help`、`reading-pip`、`city-reading`、`demo-classroom`、`two-stories`、`site-accessibility`。批量功能回归使用提高请求限额的隔离演示进程。计时按[阶段 D 的分轮方法](WADE_V9_PILOT.md)使用四个独立的默认限额进程，URL 中使用 `commit=087805d`，一轮断线和三轮正常。
- wheel 在临时目录解包后隔离导入，包含 21 份 SQL 和中文样例。全新建库、013 升级、重复启动和外键检查通过。本轮没有启动生产环境或部署容器。

在仓库根目录用 Bash 或 Zsh 执行，浏览器使用已缓存的 Playwright CLI。下列命令不包含真实身份信息。

```sh
npm test
npm run test:python -- backend/tests/test_{pilot_extensions,extension_restore,word_reviews,rubric_versions,exam_plans,school_messages,games,pdf_materials,chinese,multiworker_recovery}.py
npm run build
npm run build:pilot
VITE_WADE_DEMO=1 npm run build -- --outDir output/playwright/extensions/wade --emptyOutDir
.venv/bin/python scripts/validate-packs.py --dist dist --dist dist-pilot --dist output/playwright/extensions/wade
PYTHONPATH=backend .venv/bin/python scripts/check-reading-content.py output/playwright/extensions/wade
.venv/bin/python scripts/eval-pilot.py --fixture paired-six-weeks
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot'
for check in daily-progress plan-reasons teacher-intervention family-release learner-sync measurement cross-pack-support school-classroom site-accessibility-pilot word-assignment rubric-writing mock-practice school-inbox games-privacy pdf-redaction subject-isolation extension-navigation
do
  PILOT_CHECK="$check" npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py dist-pilot' || exit 1
done
uv build --wheel --out-dir output/playwright/extensions/wheel
.venv/bin/python scripts/measure-pilot-load.py --learners 6
.venv/bin/python scripts/measure-pilot-load.py --learners 24
```

<a id="writing"></a>

## 待签核的内容及真实放行条件

**正式内容检查未通过。** 单独执行 `.venv/bin/python scripts/validate-packs.py --release` 返回 1，`releaseReady=false`。已有 12 篇阅读和 7 套测量题组签核均为 0。此检查只覆盖阅读和测量目录。下列新增样例另需人工审核，不能由构建通过推断已签核。

| 写作候选 | 核对重点 | 审核人、日期、结论 |
|---|---|---|
| 邮件、记叙文、短评 | 逐份核对读者、主题、叙事或评价要点，检查仅改主题的版本和反馈 | 0/3，待审 |
| 书信、日记、演讲、报告 | 核对对象、语气、格式、事实顺序和结尾 | 0/4，待审 |
| 议论、说明、博客、建议书 | 核对观点依据、步骤、读者适切性与可实施性 | 0/4，待审 |

后八类为本轮选择的原创候选。对[每份任务](../../backend/lexiguide/rubrics.py)分别记录版本、来源与权利、目标年级、字数、必写点、两稿差异、各维度上限和分数依据、优点、下一步、审核人及日期。样例分数只供教师核对，学生作文由教师给分。中文科见[逐篇校审清单](../../backend/lexiguide/content/zh-Hant/REVIEW.md)，文言篇为自编仿作。其他英语词包、短练和游戏也需校审。

真实使用前另需逐人确认校方及监护人同意、消息与展示范围、设备语音、材料许可与脱敏、备份介质、获准并发和共享网络。真实 PDF 需另行验证版式和脱敏，不能靠当前开关放开。校方审批前保持所有扩展关闭，继续沿用[六周试点放行条件](WADE_V9_PILOT.md)。没有触发跨库迁移，双库回退与持久队列重启留待触发后验证。
