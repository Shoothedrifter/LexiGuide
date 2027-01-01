# 试点数据操作与恢复演练

**仅供隔离环境的合成数据验证。** 校方和监护人的真实同意、操作人员分权、备份介质的加密和销毁、离线设备处置仍须独立验收。禁止将试点库挂载到演示服务，也禁止迁入访客资料或演示令牌。

## 数据范围与责任

所有时间采用 UTC 毫秒。作答和统计在期限最后一毫秒仍可用，超出后立即从读取与下载中过滤，启动和每分钟的清理任务负责物理清理。以下天数是合成演练配置。

| 数据与存放位置 | 保留与失效 | 责任人 |
| --- | --- | --- |
| 名册、班级、师生及监护关系、用途同意，位于 `pilot.sqlite3` | 名册使用不复用的代号。停用账号、撤销关系或撤回相应用途后停止相关访问。学生删除时移除关系与同意，账号永久停用 | 校方名册管理员 |
| 一次性邀请及登录会话 | 校验值只存于试点库。邀请默认 15 分钟，使用后即失效。会话默认 60 分钟，退出后即失效。删除和恢复均清除相应凭据 | 身份服务维护人 |
| 阅读作答、理由、操作、分享版本 | `SESSION_RETENTION_DAYS=30`，按作答最近更新时间起算。删除作答时同时删除事件与分享关联。没有凭链接直接下载的报告 | 阅读服务维护人 |
| 学习事实和测量分配 | 按各条 `expires_ms` 到期。演练中事实从发生时起最多 49 天，含 42 天观察与 7 天复核，分配可提前截止。撤回评估后禁止提供评估数据，主动删除时一并清除 | 评估负责人 |
| 个人档案、起点回应与已提交起点副本 | 按各自更新时间保留 30 天。断线时未确认的修改只保留在当前页面内存，登出后不保留。设备排版独立于学生账号 | 档案服务维护人 |
| 练习档位、锁档、自动提示与复核 | 已确认档位按 30 天窗口过期。教师锁档只在师生关系有效时生效，解除或删除时失效。提示展示和复核随原作答清除 | 教师与阅读服务维护人 |
| 班级作业、分组与提交 | 未领取的名单按发布日期、分组按更新时间保留 30 天。已领取的记录随作答期限清理。撤销班级关系即停止访问。家长只查看教师定向分享的提交版本 | 班级教师 |
| 未见题作答和曝光去重 | 原始作答按最近更新最多 30 天，分配及计量按本组截止时间最多 49 天。另保留学生代号与已打开题包版本，防止清理后换版重发。在主体删除时一并移除。真实启用前须确认该标记的保留依据 | 评估负责人 |
| 图片、OCR、音频、旧作业和导师会话 | 本演练关闭上传和外部处理。独立照片测试仅处理合成材料，试点不持久化照片、预览、识别正文或音频。旧演示作业、材料库和导师会话没有接入试点 | 材料服务维护人 |
| 导出与删除回执 | 导出内容在重新鉴权后即时生成，不建服务器下载文件。导出回执按申请时间保留 30 天。删除完成且旧备份窗口结束后移除删除回执，未完单保留至处置。永久拒绝清单仅存代号、受理及备份失效时间 | 数据权利经办人 |
| 旧备份与恢复副本 | 备份从登记起按 `PILOT_BACKUP_DAYS=7` 失效，登记在当前库。到期自动拒绝恢复。介质上的文件由运维按失效时间另行销毁，核对所有副本和存储服务的版本历史 | 备份管理员 |
| 浏览器及用户下载 | 试点不在本地保存作答，API 响应禁止缓存。在线设备重新检查会话，离线设备须重新连接并完成会话检查。已经下载的 JSON、截图或外部复制件不能远程收回 | 设备管理员和下载人 |

## C 阶段升级与恢复

旧库 004 在停写并验证备份后由应用顺序升级到 008。005 保存技能状态与展示记录，006 保存作业和提交，007 保存档案和回应，008 保存测量、曝光及教师复核。升级后重新登记同版本快照，旧格式快照不可直接用于 008 恢复。先在隔离目录演练，禁止将新库交给旧二进制写入。

恢复按当前权威库重新施加锁档，过滤过期的档案、进度、作业和分享。测量以当前权威库为准，保留已曝光标记、首次选择和已撤下分配，不能借恢复重新领取已见题。恢复后须重新登录，并检查已删除主体不可访问。教师复核意见不写回学生作答。个人导出中班级数据只走当前有权查看的作业分区，独立测量只包含本人的作答记录，不提供判据或逐题对错。

## 受理、核验和重试

1. 学生本人或已绑定的监护人在「管理資料」操作。下载及确认删除分别需要由学校另发、属于操作人本人的新邀请。验证码只经同源 HTTPS 请求体传输。严禁放入 URL、工单、截图、访问日志或命令行参数。
2. `POST /api/me/data-requests` 接受 `kind`、`requestId` 和可选的 `learnerId`。本人可省略学生代号，监护人须指定已绑定学生。同一申请人重发同一 UUID 会取得原回执，不能借此改换学生或操作类型。回执中的 `id` 是查询编号。
3. `export` 申请可用后，`POST /api/me/data-requests/{id}/download` 在请求体提交新的 `code`。下载时重新检查会话、关系、用途、分享版本与期限。本人可在阅读同意有效时取得自己的现存作答，获准评估数据单列。撤回阅读同意后，本人及监护人均不能申请导出、查询原导出单或下载，删除申请仍可提交。监护人只取得阅读同意有效且已分享的版本，不含未分享编辑、评估数据、答案键、私记或其他学生资料。
4. 撤回某项同意立即限制该用途，保留学生申请删除的途径。提交 `erase` 时必须附新 `code`。服务先将受理回执和禁止恢复的代号一起提交，再在独立事务中清理统计、作答与分享、授权、会话、邀请等。任一步失败时，清理事务回滚，拒绝访问仍生效。
5. `GET /api/me/data-requests/{id}` 仅向仍已登录的申请人返回状态。只有 `done` 表示处理完成。`pending` 或 `running` 可能是进程中断，`failed` 表示清理未完成。仍有绑定的监护人可通过 `POST /api/me/data-requests/{id}/retry` 完成已获准的删除。若绑定已撤销，未完成的任务交由运维继续处理。学生本人的会话已被冻结，须将回执编号交给学校。若连接中断而没有回执，请经办人核对后台任务。
6. 停写后，运维使用相同试点环境变量执行以下命令。`status` 和 `retry` 可附 `--id` 加回执编号限定范围。返回非零表示尚有未完成任务或命令被阻断。不要打印数据库行、请求路径、原始诊断、Cookie 或正文。

```sh
.venv/bin/python -m lexiguide.pilot_backup status
.venv/bin/python -m lexiguide.pilot_backup retry
.venv/bin/python -m lexiguide.pilot_backup status
```

## 可复跑的合成演练

在项目根目录执行。下列命令创建新的私有临时目录，保留原库，用旧快照演练撤权，并检查恢复库。完整的双家庭交错分享、删除故障注入、重试和旧备份恢复由同一组 pytest 在各自隔离目录中执行。

```sh
set -eu
umask 077
export DRILL_DIR="$(mktemp -d)"
export APP_PROFILE=pilot NODE_ENV=development DATA_DIR="$DRILL_DIR/authority"
export PILOT_ORIGIN=https://pilot.test PILOT_IDENTITY_SOURCE=school-roster
export PILOT_MATERIAL_MODE=off VITE_WADE_DEMO=0
export SESSION_RETENTION_DAYS=30 PILOT_SUMMARY_DAYS=49 PILOT_REVIEW_DAYS=7 PILOT_BACKUP_DAYS=7
mkdir "$DRILL_DIR/checked"
.venv/bin/python -m lexiguide.pilot_admin synthetic
.venv/bin/python -m lexiguide.pilot_backup snapshot --output "$DRILL_DIR/before.sqlite3"
.venv/bin/python -m lexiguide.pilot_admin revoke teacher-b --class-id class-b
.venv/bin/python -m lexiguide.pilot_backup status
.venv/bin/python -m lexiguide.pilot_backup restore --snapshot "$DRILL_DIR/before.sqlite3" --output "$DRILL_DIR/checked/pilot.sqlite3"
.venv/bin/python - <<'PY'
import os
from pathlib import Path
import sqlite3

path = Path(os.environ["DRILL_DIR"]) / "checked" / "pilot.sqlite3"
with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert not db.execute("PRAGMA foreign_key_check").fetchone()
    assert db.execute("SELECT count(*) FROM users WHERE role='student' AND active=1").fetchone()[0] == 4
    assert not db.execute("SELECT 1 FROM memberships WHERE user_id='teacher-b' AND revoked_ms IS NULL").fetchone()
    assert db.execute("SELECT 1 FROM memberships WHERE user_id='teacher-a' AND revoked_ms IS NULL").fetchone()
    assert not db.execute("SELECT 1 FROM sessions UNION ALL SELECT 1 FROM invitations").fetchone()
print("Checked synthetic recovery")
PY
npm run test:python -- backend/tests/test_data_rights.py
```

## 恢复边界与停止条件

- 先停写、关闭外发并切换维护页。用当前权威试点库核对审批状态、撤权和删除清单，记录构建号、迁移版本、有效能力、复核人及匿名计数。升级前保留同版本快照，并在隔离副本上先做迁移演练。
- `snapshot` 不接受未处理完的删除。输出为权限 `0600` 的 SQLite 文件，不含邀请或登录会话。快照带有封存标记，直接改名启动会被拒绝。摘要和失效时间在当前权威库登记。文件权限不能替代加密，副本须存入受控加密介质。
- `restore` 要求同一环境完整且最新的权威库、登记匹配且未过期的快照、相同迁移版本和全新的非公开目标路径。它在隔离副本中收紧账号、关系、同意、分享和测量分配，重放所有已受理删除，清除旧凭据。作答、统计和分配仅恢复当前权威库仍持有的记录，统计及分配取两个库中较早的截止时间。即使后来放宽保留期，已清理的内容也不会重新出现。再按当前期限清理，执行完整性与外键检查后才输出。已有目标不会被覆盖。
- **权威库丢失、无法确认最新撤销和删除状态、校验失败或恢复范围不符时保持停服。** 本地演练不覆盖权威库与备份同时丢失的灾难恢复。真人准入前须另行验证独立、同步且受访问控制的撤权和删除记录保全方案。
- 复核副本中的匿名计数、交叉拒绝、旧凭据失效和未删除家庭的记录。确认期间持续停写。校方和运维共同核对后方可把服务指向已检查目录，重新发放邀请。回退代码同样保留身份校验、拒绝清单和恢复检查。任何越权、意外外发、删除复现或未经确认的权限均阻断放行。
- 结束后由运维核对 `DRILL_DIR` 内仅有本次生成的合成文件，销毁临时库及快照。归档测试结果时只记录版本、时间、结果和匿名计数。
