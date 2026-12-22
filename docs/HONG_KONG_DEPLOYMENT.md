# LexiGuide 香港演示环境

一台香港轻量应用服务器运行 FastAPI、前端静态文件和 Tesseract 英文 OCR。Caddy 提供 HTTPS 和团队访问口令。会话与材料保存在服务器的 `app-data` 卷里，升级镜像或重启后仍可使用。

## 购买与准备

1. 选择 **中国香港 · Ubuntu 24.04 LTS · x86_64 · 2 核 2 GB · 公网 IPv4**。少量队友试用可从这一档开始。多人同时上传扫描 PDF 或出现内存不足时再升级 4 GB。
2. 在实例防火墙开放 TCP `80` 和 `443`，把 SSH 的 TCP `22` 限制在管理员 IP。若有现成域名，把演示子域名的 `A` 记录指向服务器公网 IPv4。也可以直接用固定公网 IPv4，Caddy 会向 Let's Encrypt 申请并续期短期证书。
3. 在服务器安装 [Docker Engine 和 Compose 插件](https://docs.docker.com/engine/install/ubuntu/)。把含有本部署配置的代码版本同步到服务器。私有仓库可用有权限的 SSH deploy key，或从本机传输代码。

## 启动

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
