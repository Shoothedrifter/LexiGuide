# LexiGuide 香港演示环境

**比赛和团队试用请选择 Wade。** 一台香港轻量应用服务器运行 FastAPI 和前端，Caddy 负责 HTTPS，应用负责团队网页登录。比赛版只用虚构学生和样例课堂，关闭外部模型、云端语音及材料上传。个人档案留在浏览器，服务端阅读事件保存在独立的卷。学校试点的账号、数据库和邀请不能带入团队环境。

## 购买与准备

1. 选择 **中国香港 · Ubuntu 24.04 LTS · x86_64 · 2 核 2 GB · 公网 IPv4**。少量队友试用可从这一档开始。多人同时上传扫描 PDF 或出现内存不足时再升级 4 GB。
2. 在实例防火墙开放 TCP `80` 和 `443`，把 SSH 的 TCP `22` 限制在管理员 IP。若有现成域名，把演示子域名的 `A` 记录指向服务器公网 IPv4。也可以直接用固定公网 IPv4，Caddy 会向 Let's Encrypt 申请并续期短期证书。
3. 在服务器安装 [Docker Engine 和 Compose 插件](https://docs.docker.com/engine/install/ubuntu/)。把含有本部署配置的代码版本同步到服务器。私有仓库可用有权限的 SSH deploy key，或从本机传输代码。

## 比赛版 Wade

首次购买前确认域名拼写、注册和续费金额、实例到期日及自动续费开关。服务器需有 Python 3、Docker Engine 和 Compose v2 或更新版本。域名使用直连服务器的 A 记录，如未配置 IPv6，请勿保留指向其他机器的 AAAA 记录。只开放代理端口，不对公网开放 3001 或数据库。

在开发机的仓库根目录运行以下打包命令。输出文件必须是新文件。包内只含构建输入和部署说明，服务器构建时仍需联网下载依赖及基础镜像。通过 SSH 传输压缩包，不上传开发机的整个工作目录。

```sh
python3 scripts/package-wade.py ../LexiGuide-Wade-deploy.tar.gz
scp ../LexiGuide-Wade-deploy.tar.gz USER@SERVER:~/
```

登录服务器，在空目录中解包。首次配置时创建权限为 600 的文件。运行最后一条命令后，在终端交互输入新生成的团队口令。

```sh
tar -xzf ~/LexiGuide-Wade-deploy.tar.gz
cd LexiGuide-Wade
test -e .env.wade || install -m 600 deploy/wade.env.example .env.wade
docker run --rm -it caddy:2.11-alpine caddy hash-password
```

编辑 `.env.wade`。将 `DEMO_HOST` 设为实际域名或公网 IPv4，不含协议、端口和路径。把完整 bcrypt 哈希放入 `DEMO_PASSWORD_HASH` 的单引号内，保留原样的美元符号。不要填写明文口令、模型密钥或试点参数。通过私密渠道交付用户名 `team` 和原始口令。

```sh
sh deploy/wade.sh check
sh deploy/wade.sh up
sh deploy/wade.sh status
sh deploy/wade.sh verify
```

- `check` 核对合并后的配置，不打印哈希。`up` 使用固定项目名 `lexiguide-wade`，等待应用健康后启动 Caddy。已有服务占用 80 或 443 时先解决端口冲突，不要停掉来源不明的服务。
- `verify` 验证 HTTPS 证书、未登录首页的登录表单和健康接口的 401 响应，随后交互读取口令，验证登录、模板模式和登出后的会话失效。若证书仍在签发，查看 `sh deploy/wade.sh logs` 并核对 DNS 和防火墙。另用外部网络打开站点，登录后读《A New City》、取提示、刷新恢复，再从 Demo classroom 分别进入教师、学生和家长视角。不要公开分享带角色凭据的链接。
- 团队登录默认记住 7 天。取消勾选时，浏览器使用会话 Cookie，服务端最多保留 12 小时。共用设备请主动点顶部的「登出 / Sign out」。登出只撤销当前会话，浏览器中的演示档案和草稿会保留。更换团队口令哈希并重新部署会让旧会话全部失效。持久卷内的 `wade-demo/team-sessions.sqlite3` 只保存会话摘要、版本和有效期。不要将其放入静态目录或分享给团队。
- 需要关闭主动提示时把 `WADE_MANUAL_ONLY` 改为 `1`，再运行 `up` 和 `verify`，手动提示仍可用。恢复时改回 `0`。更新用新目录解包，仅迁移受保护的 `.env.wade`，沿用项目名和数据卷。保留旧包以便切回。`sh deploy/wade.sh stop` 只停止服务，云主机计费和域名续费需在供应商处另行管理。

## 普通版（独立开发环境）

下文使用完整仓库和独立服务器，允许测试材料上传。请勿将普通版配置应用到比赛主机。

从服务器的项目根目录执行以下命令，然后编辑 `.env.deploy`。`hash-password` 会交互式读取团队口令，复制输出的 bcrypt 哈希到 `DEMO_PASSWORD_HASH` 的单引号内。队友登录用用户名 `team` 和原始口令。

```bash
install -m 600 deploy/production.env.example .env.deploy
docker run --rm -it caddy:2.11-alpine caddy hash-password
```

`DEMO_HOST` 填子域名或公网 IPv4。空的 `SILICONFLOW_API_KEY` 会使用模板对话与浏览器语音降级。需要真实模型对话和云语音时，创建比赛专用的 SiliconFlow key 并控制上游额度。硅基流动中国站 2026 年 12 月 9 日 20:00 前创建的旧版 key 将于 2027 年 1 月 1 日停用。[硅基流动快速入门](https://docs.siliconflow.cn/docs/userguide/quickstart)

演示期间使用测试档案和合成作业材料。

```bash
docker compose --env-file .env.deploy up -d --build --wait
docker compose --env-file .env.deploy ps
```

打开 `https://<DEMO_HOST>`，确认团队登录后可以进入首页、开始练习、刷新恢复会话、上传样例、允许麦克风。访问 `/api/health` 可确认 `ok` 和 `materials` 都为 `true`，以及当前是 `template` 或 `model`。配置真实模型后，再实际发起一轮对话和一次语音请求验证上游连通性。

如果 HTTPS 暂未就绪，用 `docker compose --env-file .env.deploy logs --tail=100 caddy` 查看证书日志，并检查公网端口及 DNS 解析。更新时同步代码，再运行上述 `up` 命令。保留 `app-data` 卷以保留演示数据。

## 独立学校试点候选环境

**当前只验收虚构名单和合成材料。** 本节独立于上面的团队演示部署。请先看[阶段 B 验收结论](../evaluations/WADE_V9_SAFETY.md)和[数据操作与恢复手册](PILOT_DATA.md)。校方核验、真实同意、机房与备份审批完成前，不导入真实名单，不开放公网试用。

### 从空目录复验

在仓库根目录安装项目依赖。本机需有 Python 3.11、Node、OpenSSL、Chrome、Playwright CLI 和 Tesseract 英文语言包。首次安装 Playwright CLI 可执行 `npm exec --yes --package=@playwright/cli -- playwright-cli --version`。后续可使用已缓存的 CLI。脚本自行创建临时证书、回环地址和两个全新数据库，邀请只经匿名管道传给浏览器测试进程。

```sh
npm ci
uv sync --locked --python 3.11
npm run build:pilot
npx --offline --package=@playwright/cli -c 'PYTHONPATH=backend .venv/bin/python scripts/check-pilot.py'
docker build --build-arg APP_PROFILE=pilot -t lexiguide:pilot-candidate .
```

- 试点产物在 `dist-pilot`，容器内为 `/app/dist`。普通构建、Wade 演示和试点构建的标记不能混用。不能用 Vite 或演示 Compose 启动试点。
- 使用独立 HTTPS 主机名、独立容器和全新受控卷。不得共用演示域名、团队口令、上游密钥、Cookie 或卷。域名必须独立，换端口不能隔离 Cookie。Python 单进程仅向可信 TLS 反代开放，传递原始 Host 与 Origin，关闭代理缓存、请求体落盘及含路径、查询串、Cookie 或请求体的访问日志。限制网络出口。后端关闭 Uvicorn 访问日志，不用客户端提交的转发头决定身份。
- 容器以 UID 10001 运行。将独立卷挂到 `/app/data` 并授予该用户读写权限，使用子目录 `/app/data/pilot`。本机运行时将 `STATIC_DIR` 指向试点构建的绝对路径，并设置 `PYTHONPATH=backend`。使用 `PYTHON_DOTENV_DISABLED=1` 防止意外读取普通环境配置。
- 下表是候选配置。修改期限前须重做边界与恢复测试，真实值以批准记录为准。启动时缺身份源、缺明确统计期、来源非 HTTPS、构建不匹配或试图直接加载封存快照都会失败。启动健康检查必须使用与来源相同的 Host。

| 参数 | 合成验收配置 |
|---|---|
| `APP_PROFILE`、`NODE_ENV` | `pilot`、`production` |
| `PILOT_ORIGIN`、`PILOT_IDENTITY_SOURCE` | 独立 HTTPS 来源，例如 `https://pilot.test`，以及 `school-roster` |
| `DATA_DIR`、`STATIC_DIR` | 容器内分别为 `/app/data/pilot`、`/app/dist` |
| `PILOT_INVITE_MINUTES`、`PILOT_SESSION_MINUTES` | 15、60。手工核验身份后通过受控渠道交付新的一次性邀请 |
| `SESSION_RETENTION_DAYS`、`PILOT_SUMMARY_DAYS`、`PILOT_REVIEW_DAYS`、`PILOT_BACKUP_DAYS` | 30、49、7、7。试点原始期限须为正，统计期不得小于 42 天加复核期 |
| `PILOT_MATERIAL_MODE` | 默认 `off`。合成样张演练使用 `synthetic` 和合成的 `PILOT_APPROVAL_REF`。预审模式 `approved-photo` 另需 `PILOT_PHOTO_DIGESTS`，每张图片须逐一批准遮挡后的像素。未设置批准引用或缺少白名单时能力保持关闭 |

### 身份、同意与撤回

学校名册管理员离线核对学校、班级、岗位与监护关系。仅使用不重复使用的代号。操作员通过 `python -m lexiguide.pilot_admin migrate` 初始化，用 `import-roster <私有文件路径>` 原子导入已复核的 JSON。结构见 [provision_synthetic](../../backend/lexiguide/pilot_admin.py)。`schools` 包含 `id`、`users`、`classes` 和 `guardians`，监护关系顺序为监护人、学生。禁止把姓名、原始学号、同意书正文和签名放进库或 Git。

`consents` 每条包含 `learner`、`issuer`、`authority`、`purpose`、`version`、`expiresMs`。只记录已核验的决定。有效时间从导入时起算，截止使用 UTC 毫秒。每个用途都需要有效任教人员代表学校以及绑定监护人给出相同版本的同意。学校须先确认哪些教师有资格代表学校。阅读、评估、相片分开批准。新版本可经 `schools: []` 加新的决定单独导入，旧决定保留撤回时间。

- 仅在回环或 `pilot.test` 的空库可运行 `synthetic`。以 `invite <代号> --output <全新私有文件>` 签发，输出路径须在应用、静态和数据目录外。交付后销毁文件。下载和删除需要同一人的新邀请。勿把邀请放入命令参数、URL、日志或工单。
- 教师与监护人在工作区可撤回本人签发的某项同意。管理员使用 `revoke <代号> --class-id <班级代号>` 或 `revoke <监护人代号> --learner <学生代号>` 撤销单项关系。省略关系参数将停用整个账号并清理会话和邀请。撤回与删除分开执行。
- 登录后按主体限流，退出与撤回单列额度。匿名访问、登录和总量仍有上限。真实校园网络并发与反代配置须另做负载验收。
- 发生权限、数据或恢复异常时，反代切维护页，停写并停止外发。按[恢复手册](PILOT_DATA.md)重放撤销和删除、核对保留期限和外键，再对完整候选版本重跑验收。权威库不可用时保持停服。禁止回退到演示服务读取试点数据。
