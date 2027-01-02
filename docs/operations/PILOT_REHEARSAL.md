# Ahafox 三角色阅读演练

第一轮用合成名册走完登录、作答、再次进入、教师复核、定向分享、撤回和退出。第二轮沿用相同的阅读任务和验收步骤，换成获准的名册、登录服务和材料。两轮中的学校用户都需要名册用户名和对应的邀请码才能首次注册。个人学习者选择 Student，邀请码留空。教师微信仍需使用获批的网站应用完成真机验收。

## 本机启动

需要 Node 22.18 或更高版本、uv 和 Python 3.11。请将 PostgreSQL 16 的 `initdb` 和 `pg_ctl` 加入 PATH，或使用此工作区 `.tools.local/pg/bin` 中的本机工具。首次安装在仓库根目录运行以下命令，之后只需最后一行。

```sh
npm ci
uv sync --frozen --python 3.11
npm run pilot:rehearse
```

打开 [Ahafox 本机预览](http://127.0.0.1:58497/)。只监听本机回环地址，不要转发至公网。学校环境和原版 Pilot 仍强制使用 HTTPS。演练无需模型密钥或真实账号。

### 停止与再次进入

按 Control+C 停止网页服务和专用 PostgreSQL。再次运行 `npm run pilot:rehearse` 后，选择原角色，用已有用户名和密码 **Log in**，即可查看上次提交的答案并接着答题。只有服务器已确认的作答会保留。账号与登录会话分开保存，会话退出或过期后需重新登录。

- macOS 默认数据目录为 `~/Library/Application Support/LexiGuide/Pilot-preview`，Linux 默认为 `$XDG_DATA_HOME/lexiguide/pilot-preview` 或 `~/.local/share/lexiguide/pilot-preview`。数据保存在当前系统用户下，不经 Git 同步。数据库只用私有 Unix 套接字。不要把数据库文件放入仓库，也不要在运行中移动数据目录。
- 仅首次启动写入合成名册和六个一次性码。已用码、撤回和删除结果在重启时保留。预览不会读取 `PILOT_DATABASE_URL` 或 `LEXIGUIDE_TEST_POSTGRES_URL`。本机合成预览中，作答自最后更新起保留 3650 天，学习摘要保留上限和初始模拟授权期同为 3650 天。学校版与其他环境的保留规则不变。
- 若需另一套空白合成数据，请用 `LEXIGUIDE_PREVIEW_HOME` 指向一个全新、私有的绝对目录。移除此环境变量即可回到默认数据。可以用 `LEXIGUIDE_PREVIEW_PORT` 改端口。不要删除原目录或指向学校库。

在同一台机器上同时扮演三种角色时，用三个独立的浏览器用户配置。普通标签页共享登录状态，在其中一页退出会同步退出其他标签页。

## 用 pgAdmin 4 查看本机数据

先启动本机预览，再打开 [pgAdmin 4 for macOS](https://www.pgadmin.org/download/pgadmin-4-macos/)。Apple 芯片选 arm64，Intel 芯片选 x64。预览数据库使用私有 Unix 套接字，不需要开启 TCP 端口。网页使用的 58497 不是数据库端口。

在终端执行下列命令，复制输出的整个目录名。每次重启预览后，套接字目录都会改变。

```sh
sed -n '5p' "${LEXIGUIDE_PREVIEW_HOME:-$HOME/Library/Application Support/LexiGuide/Pilot-preview}/postgres/postmaster.pid"
```

在 pgAdmin 左侧的 **Servers** 上右键，选择 **Register → Server**。在 **General** 中填写名称 Ahafox Pilot，在 **Connection** 中填写下面几项。若已保存连接，重启预览后只需更新 [Host name/address](https://www.pgadmin.org/docs/pgadmin4/latest/server_dialog.html)。

| 字段 | 本机预览值 |
| --- | --- |
| Host name/address | 上一步输出的完整目录名，以 `/tmp/lexi-socket-` 开头 |
| Port | `5432` |
| Maintenance database | `postgres` |
| Username | `pilot_preview` |
| Password | 留空，连接限同一台电脑上可进入私有目录的系统用户 |

这个数据库账号有管理权限。查看时可在 **postgres → Query Tool** 里一次执行下面的只读查询。第一组结果区分个人账号与学校名册账号，显示预留用户名、实际登录名、是否已注册、阅读次数和最近作答时间。第二组结果按阅读记录显示题号、选句和解释。这里不查询密码摘要、验证码或会话。

```sql
BEGIN READ ONLY;
SELECT u.id AS user_id, u.role,
       CASE WHEN i.user_id IS NULL THEN 'roster' ELSE 'personal' END AS account_type,
       r.username AS reserved_username, p.username AS login_name, p.username IS NOT NULL AS registered,
       count(a.id) AS reading_attempts, max(a.updated) AS last_update
FROM users u
LEFT JOIN personal_learners i ON i.user_id = u.id
LEFT JOIN roster_usernames r ON r.user_id = u.id
LEFT JOIN password_accounts p ON p.user_id = u.id
LEFT JOIN attempt_context c ON c.learner_id = u.id
LEFT JOIN attempts a ON a.id = c.attempt_id
WHERE u.active = 1 AND (i.user_id IS NOT NULL OR r.user_id IS NOT NULL OR p.user_id IS NOT NULL)
GROUP BY u.id, u.role, i.user_id, r.username, p.username
ORDER BY u.role, u.id;

SELECT c.learner_id, a.pack, a.id AS attempt_id, e.question, e.action, e.value, e.at
FROM attempt_context c
JOIN attempts a ON a.id = c.attempt_id
JOIN events e ON e.attempt = a.id
WHERE e.action IN ('pick', 'reason')
ORDER BY c.learner_id, a.updated DESC, e.seq;
COMMIT;
```

## 约十分钟走查

先打开[演练名册和邀请码](PILOT_REGISTRATION_CODES.md)。未注册时选择身份，点击 **Sign in**，填写名册用户名、两次密码和对应的 **Invitation code**，点击 **Create account**。已注册的账号直接用原用户名和密码 **Log in**。

单独测试个人学习时，选择 **Student**，使用名册之外的新用户名，留空邀请码。完成第一题后退出并重启，在同一账号下继续第二题。检查 **My account** 显示未关联学校，学校教师和家长的工作区均看不到此账号和作答。

| 步骤 | 操作 | 应看到的结果 |
| --- | --- | --- |
| 1 | 选择 Student，先用 `student-a` 和学生 B 的码，再用教师 A 的码，最后用学生 A 的码。 | 错配只提示核对角色、用户名和邀请码，未消耗任何码。正确注册后可开始《A New City》，已用码失效。 |
| 2 | 提交第一题的证据句及解释，进入第二题后登出。用 `student-b` 和学生 B 的码注册。 | B 看不到 A 的进度和报告。退出后浏览器后退也无法恢复 A 的页面。 |
| 3 | 切回学生 A，用用户名和密码登录，完成三题并返回工作区。 | 已提交的答案保留。未提交的草稿不会在退出后恢复。 |
| 4 | 选择 Parent，用 `parent-a` 和家长 A 的邀请码注册。 | 关联对象为 student-a。分享前列表为空。 |
| 5 | 选择 Teacher，用 `teacher-a` 和教师 A 的邀请码注册，核对 class-a。 | 只能查看本班已完成的作答。未选家长或未勾选核对声明时无法分享。 |
| 6 | 教师选择 guardian-a，核对展示的版本和收件人，确认后分享。家长 A 刷新并打开报告。 | 家长只见获分享的题目及最终作答。家长 B 看不到 A 的内容。 |
| 7 | 教师撤回分享。家长保持报告打开，再刷新。 | 报告自动关闭或提示已失效。重新进入和下载都不再包含该版本。已下载的副本无法远程收回。 |
| 8 | 分别退出师长账号，再用注册时的用户名和密码登录。 | 同一账号可以继续访问当前有效的关联，不需要再输入注册码。 |

“我的帳戶”中可以查看学校和阅读许可。学生和家长可用独立的一次性操作确认码测试下载或删除。教师与家长可撤回各自授予的阅读许可。撤回和删除会持续生效，建议用单独的数据目录测试。

## 运行模式和数据边界

- 保持默认 `PILOT_ACCESS_MODE=legacy` 会沿用原有 Pilot 邀请入口和课堂功能。普通演示构建使用独立入口。
- `rehearsal` 使用本机合成名册及独立的个人练习账号。教师和家长可展开 **Other test login methods** 模拟邮箱、Google、微信或手机验证，系统不会联系第三方或发送短信。四个模拟入口使用 A 组对应身份，B 组请用注册的用户名和密码登录。验证通过后，服务端从名册确定班级或孩子。每个模拟渠道独立关联，重启后需要重新关联。
- 本机固定注册码在首次成功使用前没有时间限制，每码只可使用一次。学校新发的正式注册邀请默认 365 天有效，可单独撤销，补发会废止未用旧码。微信首次绑定和其他短期身份核验邀请默认 15 分钟有效。师长模拟验证流程和本机敏感操作确认码各有 5 分钟时限。
- 学生和个人学习者空闲 60 分钟、教师和家长空闲 120 分钟后会话到期。仅教师和家长有 8 小时的单次登录上限，从登录成功起算。所有角色在到期前 5 分钟收到提醒，可选择继续使用来延长空闲期限。达到 8 小时上限需要重新登录。退出立即撤销当前会话。过期后只需重新登录，账号与已保存的作答仍在。
- HTTPS 站点使用带 Secure 标记的 `__Host-lexiguide`。仅在电脑本机、无代理的 `http://127.0.0.1` 合成演练中，使用按端口命名的 `lexiguide_rehearsal_<端口>`，仅发送到该主机的 `/api` 路径，兼容 Safari。两种方式都启用 HttpOnly 和 SameSite=Strict。浏览器更换会话 Cookie 后需重新登录，原账号和作答仍在。
- `school` 不提供合成账号和测试发码接口。学校用户用名册用户名和校方私发的一次性邀请码注册。个人账号可独立登录，无法读取校内专用材料，当前学校版尚无面向个人的授权篇目。[教师微信扫码](PILOT_POSTGRES_WECHAT.md)首次须绑定名册内的教师及任教关系，回访可直接扫码。真实扫码不含演练里的模拟验证器。学校授权和材料仍需确认。不要将演练库复制到学校环境。
- 新模式仅挂载阅读、账户、授权和数据管理相关接口。两轮共用同一套工作区和报告权限。学校模式没有已审核材料时显示空状态。既有的学校数据管理流程见 [Pilot 数据操作](PILOT_DATA.md)。

## 回归测试

```sh
npm test
VITE_WADE_DEMO=0 npm run test:pilot-persistence
VITE_WADE_DEMO=0 npm run test:pilot-access
VITE_WADE_DEMO=0 npm run test:pilot-wechat
```

`test:pilot-persistence` 在独立临时目录中分别验证个人注册和学校名册配对注册、作答、退出、停止应用和数据库、再次启动、登录及继续作答，并验证旧码不能复用、其他学生无法读取答案。自动化测试不访问日常预览的数据库。

浏览器验收使用本机 Chrome 和 Playwright。若项目环境未提供 Playwright，可用 `npx --yes --package playwright -c 'VITE_WADE_DEMO=0 npm run test:pilot-access'`。使用已安装的 Playwright Chromium 时可另设 `PLAYWRIGHT_CHANNEL=chromium`。三角色验收使用和手动预览相同的本机 HTTP 入口。微信浏览器测试使用本机 HTTPS、隔离测试域名和替代的微信端响应。两项测试都使用独立浏览器上下文，拦截站外请求。浏览器测试不依赖手动启动的演练服务。
