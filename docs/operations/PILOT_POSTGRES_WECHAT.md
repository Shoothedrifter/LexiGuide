# Pilot 学校版 · PostgreSQL 与教师微信登录

学校版服务使用独立的 PostgreSQL 库。学校用户选择名册中的角色，输入预留用户名和配对的一次性邀请码，再设置密码。个人学习者选择 **Student**，自选用户名并留空 **Invitation code**，不会获得学校、班级或监护关系。学校版当前没有面向个人授权的阅读篇目。教师还可以点击 **Teacher → Sign in with WeChat**，在微信官方网页扫码确认。第一次登录还需输入学校私下发放的教师邀请。之后用同一微信扫码即可打开已有的 **Class reading** 教师工作区。教师权限来自校方名册和当前任教关系。

## 开通条件

- 准备微信开放平台已获批、具备微信登录能力的**网站应用**。在开放平台登记 Pilot 的授权回调域名，例如 `pilot.example.org`。应用发起登录时使用的完整地址为 `https://pilot.example.org/api/auth/wechat/callback`。域名示例仅供替换。见[微信网站应用登录指南](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html)。
- Pilot 使用独立 HTTPS 站点。反向代理保留原始 Host、回调查询参数和 Set-Cookie，在日志和监控中屏蔽回调查询串、登录请求体及 Cookie。不要将团队体验站的共享登录页挂在微信回调之前。服务端须能通过 HTTPS 访问 `api.weixin.qq.com`。
- 使用独立的 PostgreSQL 数据库和非超级用户，限制到私网或本机套接字。迁移账号需要在专用 schema 中创建表、索引、函数与触发器。跨主机连接使用已验证的 TLS 证书。不要向公网发布 5432。
- 通过服务端的密钥配置注入 `PILOT_DATABASE_URL`、`WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`。连接串形如 `postgresql://pilot_app@db/lexiguide_pilot`，按环境配置口令和 TLS。管理命令与应用需使用同一套导出的环境变量。不要将真实值放入 Git、前端的 `VITE_*` 变量、截图或聊天。

## 初始化与启动

以下示例仅使用虚构域名和合成演练保留期。正式启用前按授权设置数据保留期。命令从仓库根目录执行。部署在容器时使用现有 Dockerfile 的 `--build-arg APP_PROFILE=pilot`，容器内静态目录为 `/app/dist`。旧的演示站 Compose 入口保持独立。

```sh
npm ci
uv sync --frozen
VITE_WADE_DEMO=0 npm run build:pilot
export APP_PROFILE=pilot PILOT_ACCESS_MODE=school PILOT_IDENTITY_SOURCE=school-roster
export PILOT_ORIGIN=https://pilot.example.org PILOT_SUMMARY_DAYS=49
export PILOT_REGISTRATION_DAYS=365 PILOT_INVITE_MINUTES=15
export STATIC_DIR="$PWD/dist-pilot" DATA_DIR=/srv/lexiguide-pilot/private
export HOST=127.0.0.1 PORT=3001 PYTHONPATH=backend VITE_WADE_DEMO=0
# 已通过服务端环境提供 PILOT_DATABASE_URL。微信配置可整对暂缺。
uv run --frozen python -m lexiguide.pilot_admin migrate
```

缺少数据库连接串、建表失败或连接失败会阻止服务启动。两项微信配置均为空时，教师入口会提示尚未开通。只填其中一项、使用公网 IP 作为回调或把真实凭据带进演练模式，服务会拒绝启动。

### 从旧库迁移

全新安装可跳过本节。已有 PostgreSQL 使用上方 `pilot_admin migrate` 原地升级，先停写、备份并核对结果。025 新增个人学习者工作区，026 新增名册用户名。已注册用户保留原用户名和密码。尚未激活的旧学校身份优先按合法、唯一且未占用的内部代号预留用户名。缺失或冲突的预留名需由校方核实后才能发码。

以下步骤只适用于从旧 SQLite 导入空的 PostgreSQL 目标库。

1. 停止旧库写入并核对备份、删除清单及未结删除请求。使用已正常关闭、完成 WAL 检查点的 022 至 026 版原库，保留原件。不要手工删除 WAL、SHM 或 journal 文件。SQLite 的封存快照须先按旧恢复规程验证。
2. 指向已初始化且没有业务数据的 PostgreSQL 目标。使用与源库相符的访问模式，合成名册不得导入学校模式。先预检，再执行写入。

```sh
uv run --frozen python -m lexiguide.pilot_migrate /private/path/pilot.sqlite3
uv run --frozen python -m lexiguide.pilot_migrate /private/path/pilot.sqlite3 --apply
```

3. 核对人数、班级、作答顺序、分享范围、撤权和删除清单。工具按事务复制并检查逐表行数，失败时回滚。已有数据的目标不会被覆盖。保留 024 起已有账号的用户名和加盐密码哈希，核对个人账号与名册用户名的对应关系。旧会话、注册码、邀请码和未完成的扫码不迁移。按需补发未完成注册的验证码并执行一次登录、读写、退出及重启恢复验收。
4. 保留停写的旧库直到验收结束。新库接收写入后，直接切回旧库会丢失新记录及撤权。PostgreSQL 需独立的加密备份及隔离恢复演练，恢复前核对最新删除和撤权，清除登录会话及临时凭证。旧 `pilot_backup snapshot/restore` 仅支持离线 SQLite，不适用于 PostgreSQL。

### 导入名册与发码

仅为新名册执行导入。已有教师无需重复导入。每个身份的 `id` 用于管理命令，`username` 是发给用户的登录名。未写 `username` 时使用符合格式的 `id`。名字须全局唯一，不区分大小写，长度为 3–32 个字符，以英文字母或数字开头，只允许英文字母、数字、点、连字符和下划线。建议明确指定不含学生真实姓名的用户名。以下最小示例仅说明字段格式。

```json
{"schools":[{"id":"school-one","users":[{"id":"teacher-a","role":"teacher","username":"reader.t01"}],"classes":[{"id":"class-a","members":["teacher-a"]}],"guardians":[]}]}
```

```sh
uv run --frozen python -m lexiguide.pilot_admin import-roster /private/path/roster.json
# 用名册内部代号发码。示例用户注册时输入 reader.t01 和文件里的邀请码。
uv run --frozen python -m lexiguide.pilot_admin registration-code teacher-a --output /private/delivery/teacher-register.txt
# 若教师还要使用微信，单独发放首次扫码绑定邀请。
uv run --frozen python -m lexiguide.pilot_admin invite teacher-a --output /private/delivery/teacher-wechat.txt
uv run --frozen python -m lexiguide
```

发码目录需提前创建，位于站点和数据目录外。每次指定一个新文件，权限为 0600。核实身份后，建议分开私发用户名和对应的码。用户名可能被同学知道。如果两者同时泄露，请立即撤销未使用的码，核实身份后补发。用户必须选择正确角色，并使用同一条名册记录的用户名和邀请码。错配不会占用码，错误提示不会显示该码的持有人。已注册用户使用原用户名和密码 **Log in**。

| 凭据 | 用途与时限 |
| --- | --- |
| `registration-code` | 首次建立密码账号。学校新发码默认 365 天，`PILOT_REGISTRATION_DAYS` 可设为 1–365。只可成功使用一次，可撤销，补发立即废止未用旧码。修改配置不会延长已签发码的期限。 |
| `invite` | 短期邀请，默认 15 分钟，由 `PILOT_INVITE_MINUTES` 控制。微信首次绑定、兼容登录和敏感操作应分别发码，不能拿首次注册邀请代替。 |
| 微信绑定 | 扫码确认后须在原标签页 5 分钟内输入仍有效的教师绑定码。首次绑定成功后可直接扫码回访，关联失败请重新扫码。 |
| 登录会话 | 学生含个人学习者空闲 60 分钟、教师或家长空闲 120 分钟到期。仅教师和家长有 8 小时的单次登录上限。所有角色提前 5 分钟收到提醒，可延长空闲期限。退出立即失效，已保存作答不受影响。 |

如需撤销尚未使用的注册邀请，按名册内部代号执行以下命令。此操作只撤销邀请码，不停用账号，也不撤销其他凭据。

```sh
uv run --frozen python -m lexiguide.pilot_admin revoke-registration-code teacher-a
```

学校版兼容入口 `POST /api/auth/redeem` 也要在请求体中同时提供 `username` 和 `code`，仅凭短码不能登录。正式密码注册使用 `POST /api/auth/register`，登录使用 `POST /api/auth/login`。不要把任何码放入网址。

教师必须有有效任教关系，家长必须有关联的在册孩子。撤销教师或其最后一个任教关系后，原会话无法继续读取教师数据。学生和家长的码不能绑定教师。[本机演练码](PILOT_REGISTRATION_CODES.md)在学校版无效。

## 验收与限制

- [本机三角色演练](PILOT_REHEARSAL.md)复用本机专用的 PostgreSQL 数据目录。账户和第三方身份为合成数据，不向微信发请求。自动化测试另建临时库或 schema，不消耗手动预览中的注册码。
- `npm run test:pilot-wechat` 使用真实浏览器、应用、PostgreSQL 和跨站跳转，仅替换微信授权页及服务端换票响应。覆盖取消、错误码、双标签隔离、首次关联、刷新、退出和回访。测试不会要求真实密钥。
- 向 `LEXIGUIDE_TEST_POSTGRES_URL` 提供独立测试库后运行 `uv run --frozen python -m pytest -q`，可同时验证 PostgreSQL 迁移和微信认证。切勿使用学校数据库运行测试。
- 官方真机验收仍需已获批的网站应用。用授权的测试教师扫码，复核原有工作区、跨班拒绝、退出和撤权。家长支持账号密码登录，其他第三方渠道尚未接入。微信登录没有模拟演练中的独立验证器步骤。
