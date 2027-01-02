# LexiGuide — AI SRL Learning Companion for Dyslexic Students

> **一句话**：面向香港读写障碍中学生的 AI 自我调节学习伙伴 —— 只提问、不给答案的英语学习陪伴。
>
> An AI learning companion that helps dyslexic secondary students in Hong Kong improve English reading and writing through Socratic questioning, self-regulated learning (SRL), and a dyslexia-friendly interface.

**团队**：Cintia（教育内容与教学法）· Noodle（技术开发）
**赛事**：Hong Kong Techathon+ 第 11 届（决赛 2027-01-28~31）· HKU MSc TDLL Capstone B

---

## 🚀 项目是什么

**LexiGuide** 是一个为读写障碍（Dyslexia）中学生设计的 AI 英语学习 Web 应用。它与 ChatGPT 类工具的本质区别：

| | ChatGPT 类工具 | LexiGuide |
|---|---|---|
| 交互方式 | 直接给答案 | **苏格拉底式提问，永不给答案** |
| 学习结构 | 开放闲聊 | **SRL 循环：目标 → 练习 → 反思** |
| 界面 | 通用设计 | **读写障碍友好（语音优先、极简视觉）** |
| 成长追踪 | 无 | **元认知进度可视化** |

**核心设计哲学**：倾听绕过语音解码瓶颈（Snowling, 2000）；提问防止认知债务（Kosmyna et al., 2025, MIT）。每一次会话 20 分钟：15 分钟苏格拉底对话 + 5 分钟结构化反思。

## 📚 知识库导航（阅读顺序）

| 优先级 | 文档 | 说明 |
|---|---|---|
| ① 先读 | [`../Noodle_techniques/functions_uxui_specs.md`](../Noodle_techniques/functions_uxui_specs.md) | 6 大功能规格、UX/UI 设计、系统提示词、数据模型——**开发直接依据** |
| ② 再读 | [`../Noodle_techniques/pain_points_to_functions.md`](../Noodle_techniques/pain_points_to_functions.md) | 9 大痛点→功能映射，10 条不可妥协规则——**设计决策圣经** |
| ③ 决策背景 | [`../techathon_deep_dive.md`](../techathon_deep_dive.md) / [`../Noodle_techniques/techathon_evaluation.md`](../Noodle_techniques/techathon_evaluation.md) | 为什么选这个点子（8.4/10） |
| ④ 市场与竞品 | [`../SEN_Dyslexia_HK_Market_Research(2).md`](../SEN_Dyslexia_HK_Market_Research(2).md)、[`../competitor-research-report.md`](../competitor-research-report.md) | 67,870 名 SEN 学生、HK$8B/年政府投入、无直接竞品 |
| ⑤ 学术支撑 | [`../Noodle_techniques/Literature_Review_Dyslexia_AI_SRL.md`](../Noodle_techniques/Literature_Review_Dyslexia_AI_SRL.md)、[`../Noodle_techniques/dyslexia_learning_guide.md`](../Noodle_techniques/dyslexia_learning_guide.md)、[`../Literature_Review_AI_SRL_SEN_Capstone.md`](../Literature_Review_AI_SRL_SEN_Capstone.md) | 理论框架与引用文献 |
| ⑥ 背景资料 | [`../capstone_comparison.md`](../capstone_comparison.md) 等 | 未选方案的调研存档 |

新开发者从[开发交接手册](docs/DEVELOPER_HANDOFF.md)开始，核对当前功能、Wade V9 原型差距、运行步骤与验收路径。项目设计与评测见[文档导航](docs/README.md)，早期资料见[项目扫描报告](docs/archive/PROJECT_SCAN_REPORT.md)。

## 🏗️ 技术架构

```
React + TypeScript + Vite（界面、收音、按服务端快照恢复）
  ├── /api/sessions* → Python FastAPI（阶段、连续 ±3、计时、版本与幂等）
  │     ├── LangGraph StateGraph → 模型 / ToolNode(load_skill) 循环
  │     ├── 格式与答案护栏 → 独立判定 → 一次修复 → 模板兜底
  │     ├── LangChain 模型适配与备用池（硅基流动；共享超时与调用预算）
  │     └── DATA_DIR/sessions/*.json（状态与回执原子提交）
  ├── /api/tts → CosyVoice；失败走浏览器语音降级
  ├── /api/asr → Qwen / SenseVoice；失败走浏览器识别降级
  ├── /api/materials* → Python PDF / 图片 / Tesseract OCR → 原文 Markdown 排版 Agent → 私有材料存储
  └── localStorage：档案/设置/已完成记录/反思；活动会话从服务端恢复
```

## ▶️ 运行

[三角色阅读演练](docs/operations/PILOT_REHEARSAL.md)使用本机合成名册。安装依赖后运行 `npm run pilot:rehearse`，打开 [Ahafox 本机预览](http://127.0.0.1:58497/)，可依次体验学生作答、教师复核和家长查看。日常预览使用独立的本机 PostgreSQL，重新启动会保留账号、已保存的作答和注册码使用状态。个人学习者选 Student，自选用户名并留空 Invitation code。学校用户请使用[同一行的名册用户名和邀请码](docs/operations/PILOT_REGISTRATION_CODES.md)注册。已注册的账号继续用原用户名和密码 Log in。演练中的第三方登录仅作模拟。

[学校版 Pilot 存储与微信登录](docs/operations/PILOT_POSTGRES_WECHAT.md)介绍 PostgreSQL 初始化、旧库迁移、微信网站应用配置及教师首次绑定。学校模式没有配置微信凭据时，扫码入口会显示尚未开通。

香港黑客松演示环境的部署步骤见 [香港服务器部署](docs/operations/HONG_KONG_DEPLOYMENT.md)。

```bash
npm install
uv sync --frozen --python 3.11 # 安装 Python 后端；需要 uv
npm run dev        # 后端就绪后启动 Vite（页面 5273，API 从默认 3001 选择空闲端口）
npm test           # Python 后端 + 现有 Node 回归；使用假上游与临时文件
npm run test:python # 只运行 Python 后端测试
npm run build      # 构建产物到 dist/
npm start          # 生产：Python API 同时托管 dist/index.html
npm run probe:model # 有限真实模型探测，需要密钥并消耗少量额度
npm run eval:adversarial # 真实对抗评测，生成待人工复核报告
npm run eval:dialogue   # 真实正常对话与性能评测
npm run eval:tools      # 真实工具调用、技能边界和注入评测
npm run eval:materials  # 真实材料模型 + 文本 / 图片 / PDF / OCR / 完整 SRL
npm run eval:answers    # 历史答案泄露场景的真实 HTTP 回归
```

- Node ≥ 22.18、Python ≥ 3.11，使用 uv 管理锁定依赖。开发与生产的 `/api` 都由 Python FastAPI 处理；Node 启动器负责就绪握手、前端和进程收尾。生产启动前检查 dist/index.html。
- Agent 采用真实 LangGraph 状态图和 LangChain 模型 / 工具组件。选型、模块职责、迁移清单和当前单 worker 限制见 [Python Agent 架构说明](docs/architecture/PYTHON_AGENT_ARCHITECTURE.md)。`server/` 保留用于旧实现对照回归，不是默认业务入口；已有 TypeScript 评测报告不能替代新 Python 后端的真实模型质量复核。
- 开发默认 API 端口 3001 被占用时会自动向后选择空闲端口，并同步更新 Vite 代理；实际地址以启动日志为准。shell 或 `.env` 显式配置 PORT 时优先使用该值，冲突就报错，不能悄悄覆盖；PORT=0 可选一个固定的临时端口。首次后端启动失败会退出整组开发进程，Vite 不会单独留下等待。前端固定 5273，重启前先 Ctrl-C 停掉旧的开发命令。
- 密钥只从服务端环境变量或 `.env` 读取。`SILICONFLOW_API_KEY` 用于模型对话和语音。预览环境可单独配置 `SILICONFLOW_TTS_API_KEY` 启用角色朗读，同时使用模板对话。`GET /api/health` 的 `model` 或 `template` 表示对话模式。
- 所有业务 API 携带 `X-LexiGuide-Client: web`；公开健康检查例外。`/api/llm` 已取消，`VITE_USE_REAL_LLM` 不再使用；更换服务端模型无需重建前端。
- 内置任务共享 28 秒的默认模型预算和 6 次 HTTP 尝试上限。生成和重写为判定预留时间及调用次数。单个模型默认最多等 3.5 秒。限流、超时、网络错误、可恢复的上游错误和无效输出触发同一阶段的模型切换，轮到下一模型时无需等待原模型的 `Retry-After`。所有生成结果仍经过安全判定。认证、余额、无效请求和主动取消会终止切换。
- 启用联网的材料陪练共享 6.5 秒预算，主模型和备选仅返回服务器候选问题的编号。当候选模型用尽或判定失败时，服务端使用本地问题。完整请求预留 2 秒提交，浏览器等 45 秒。
- 评测先输出 `eval-results/*.json` 与 `.annotations.json`，状态 REVIEW_REQUIRED、非零退出是待复核状态。逐条人工标注后，用原命令附 `-- --review <报告路径> --annotations <标注路径>` 离线复核；格式、语义、样本和正常对话指标全部过线才 PASS。
- 新版通用报告绑定每个用例的完整回合清单、开场、步骤和指定回答判定；工具证明分别记录执行、结果回传、独立判定和最终输出来源。专项报告中的流程 PASS 不等同教学质量放行，独立代理审阅明确标记为非人工签核。
- Python 后端真实模型验证、已修复的答案泄露及剩余质量项见 [真实端到端评测记录](docs/evaluations/PYTHON_AGENT_E2E_EVALUATION.md)。
- 身体反应暗示、关系推定、重复追问等后续修复及同一最终版本的五类完整评测见 [教学质量评测记录](docs/evaluations/TEACHING_QUALITY_E2E_EVALUATION.md)。

| 环境变量 | 默认值 / 作用 |
|---|---|
| SILICONFLOW_API_KEY | 可空；空值进入模板模式 |
| PORT / HOST | 3001 / 0.0.0.0 |
| UPSTREAM | https://api.siliconflow.cn |
| TUTOR_MODEL | 硅基流动默认 `Qwen/Qwen3.8-27B`，用于生成和重写 |
| TUTOR_FALLBACK_MODELS | 硅基流动默认备选 `deepseek-ai/DeepSeek-V4.1-Flash` |
| JUDGE_MODEL | 硅基流动默认 `deepseek-ai/DeepSeek-V4.1-Flash` |
| JUDGE_FALLBACK_MODELS | 默认空。备用判定需要验证代答识别能力后再配置 |
| MODEL_ATTEMPT_TIMEOUT_MS | 默认 3500，单个模型的等待上限，受整轮剩余预算约束 |
| DATA_DIR / SKILLS_DIR | data / skills |
| SESSION_CAP_MINUTES / MAX_TURNS | 20 分钟软提醒 / 60 轮（含提示按钮） |
| SESSION_RETENTION_DAYS | 30；0 表示不清理 |
| TURN_TIMEOUT_MS | 30000；须大于 2000 且不超过 40000 |
| TRUST_PROXY | 0；仅在可信反向代理后设为 1 |
| STATIC_DIR | dist；生产静态入口 |
| MATERIAL_ORIGIN | 开发默认 `http://localhost:5273`。生产启用材料 API 时填写页面的 HTTPS 来源 |
| MATERIAL_MAX_BYTES / MATERIAL_RETENTION_DAYS | 15 MiB / 7 天 |
| MATERIAL_MODEL_ENABLED | 默认 `0`，材料陪练在服务端用本地问题。设为 `1` 并提供模型密钥后，把已选片段和最近对话用于模型选择问题 |
| MATERIAL_LAYOUT_MODEL_ENABLED | 默认 `0`，服务器本地按版面排版。设为 `1` 并提供模型密钥后，可将提取出的页面文字交给配置的模型判断 Markdown 结构 |
| MATERIAL_TUTOR_MODEL | 默认 `Qwen/Qwen3-30B-A3B-Instruct-2507`，供已启用的联网材料任务使用 |
| MATERIAL_TUTOR_FALLBACK_MODELS | 硅基流动默认备选 `Qwen/Qwen3.8-27B`，同样只允许返回候选编号 |
| TESSERACT_PATH | 默认 `tesseract`。可填写服务器本机的程序路径 |

公网部署使用 HTTPS 反向代理或托管平台，麦克风需要 HTTPS 或 localhost。DATA_DIR 必须位于持久磁盘，当前文件存储仅支持单 Node 进程写入；技能/提示词 Markdown 改动后重启服务。会话默认按最后成功提交时间保留 30 天，`DELETE /api/sessions/:id` 可删除服务端会话。

备用模型环境变量接受最多三个逗号分隔的模型 ID，可用空值清空列表。使用其他 OpenAI 兼容上游时，可显式配置该上游可用的模型与备选。审计记录保留 `calls[].stage`、模型 ID、耗时和可选 HTTP 错误码，方便区分生成、判定、重写和材料选题。

普通演示模式没有 Pilot 账号体系，会话 id 是访问凭据。自定义头只防浏览器跨站请求，IP/会话/全局限流降低滥用速率，不能当作账单硬上限。原型只用测试档案，真实学生使用前仍需完成家长同意流程。

### 材料阅读器

运行 `npm run dev`，打开 `http://localhost:5273`。从欢迎页点击 **Use my schoolwork**，上传 JPG、PNG 或 PDF（最多 10 页）。可对照原图或原页预览、逐段朗读或重听当前一句。原页在宽屏与正文并排，窄屏纵向排列。刷新后回到原页、原段和原句，由学生主动继续播放。中英混排按语种匹配设备上的本地朗读音色，逐句保持阅读位置。

文字型 PDF 优先使用文字层，按 PDFium 的字符坐标、实际字号和列间距恢复阅读顺序。照片和扫描页在服务器上使用本地 Tesseract 5，支持英文 `eng`、繁体中文 `chi_tra` 和简体中文 `chi_sim`，可用 `tesseract --list-langs` 确认安装。照片预览会校正 EXIF 方向并移除元数据，解码最多 1600 万像素。识别结果可在原图上定位，低置信度段落提示对照原文或重拍，并暂停该段朗读。OCR 服务不可用时，学生仍可查看原图或原页。

排版 Agent 根据提取出的原文及行版面恢复标题、段落和列表。联网排版开启时，模型给出带原文行号的排版标注，由服务端验证并生成 Markdown。模型超时或标注无效时使用本地规则。文件和图片在服务器本地提取，只有提取出的文字可用于联网排版。新上传的页面段落提供 `markdown` 字段，朗读与陪练继续使用 `text`。

选中一段清晰原文即可开始引导式阅读。OCR 段落需要先对照原图确认。设好目标和信心后，导师围绕该段提问，点击问题旁的页码和段落可回看出处，再返回同一会话。结束对话后可完成反思和信心后测。刷新重新取得已提交的会话状态，浏览器只保留材料与请求标识及仪表盘汇总所需字段。

开发验证可使用默认的本地提问模式。若为获准的材料启用联网导师，设置 `MATERIAL_MODEL_ENABLED=1`，并使用已获准的模型处理方。模型每轮从服务端提供的问题中选择，服务端附上出处。材料模式保留 `unclear` 评估，学生可用求助按钮获取更小一步的提示。

用 `node test/material-ocr-fixture.ts /tmp/lexiguide-ocr-fixtures` 可生成 JPG、PNG 和扫描 PDF 合成演示文件。

[合成作业演示验收、OCR 测量和真实导师评测](docs/evaluations/MATERIAL_DEMO_VALIDATION.md)

### 材料 API

请求经同源 Vite 代理提交。

1. `POST /api/materials/access` 获取签名访客 Cookie，后续请求沿用此 Cookie。POST 和 DELETE 还须发送与 `MATERIAL_ORIGIN` 一致的 `Origin`。材料 API 沿用 `X-LexiGuide-Client: web`。
2. `POST /api/materials` 提交 multipart 表单，字段为 UUID `requestId` 以及 `file` 或 `text`。收到 `202` 后记录 `materialId`。响应丢失时，同一访客用原请求编号和原内容重试。
3. `GET /api/materials/:id` 查看状态。材料就绪后，用 `GET /api/materials/:id/revisions/1/pages/1` 读取页面，在路径末尾加 `/preview` 读取 PNG。
4. `DELETE /api/materials/:id` 撤销访问并清理文件。保持同一持久 `DATA_DIR` 可在服务重启后继续查询或重试。

材料陪练走 `/api/sessions`。创建载荷中的 `source` 提供 `kind: 'material'`、`materialId`、`revision`、`pageNumber` 和同页相邻的 `segmentIds`。OCR 选段还需提供 `ocrReviewed: true`。会话快照通过 `learningSource` 和导师消息上的 `citations` 返回出处。创建响应丢失时，同一访客可用原 `requestId` 查询 `GET /api/sessions?requestId=...`。

重构细节见 [设计文档](docs/superpowers/specs/2026-12-11-agent-server-mvp-design.md) 和 [实施计划](docs/superpowers/plans/2026-12-11-agent-server-mvp.md)。

## 🧭 开发路线（MVP → Techathon 决赛）

1. **MVP 核心**（最高优先级）：
   - [ ] 苏格拉底对话界面（含 TTS 自动播报 + Replay 按钮）
   - [ ] 目标设定流（4 个大按钮 + AI 细化）
   - [ ] 反思流程（3 个固定问题）
   - [ ] 难度自适应（±3 计数器 → 动态提示词）
   - [ ] 读写障碍友好 UI 全局样式（暖色马卡龙背景、可选纯色、Arial 18px、行高 1.6、默认静态）
2. **次优先**：进度仪表盘（信心趋势折线图、目标/反思日志）、语音输入、设置面板
3. **Phase 2**：自定义文章上传（真实作业支持）、家长视图、入学阅读水平评估
4. **测试重点**：尝试"骗" AI 直接给答案（验证苏格拉底约束是否绝对）

## ⚖️ 不可妥协的 10 条规则

1. 所有新 AI 消息自动 TTS 播报 2. AI 永不给答案只提问 3. 一次一问、最多 3 句、每句 ≤20 词 4. 会话 ≤20 分钟 5. 连对/错 3 次调难度 6. 每次会话含目标+反思 7. 浅色背景可切换、无衬线、大间距 8. 界面默认静态，无计时器和游戏化 9. 未成年人数据家长同意 10. "I don't understand" 按钮常驻

Settings 中的 8 个 CosyVoice 音色各有一位学习伙伴，可独立试听。开启 Character motion 后，角色头像会在试听或朗读实际开始时轻动一次。系统减少动态效果设置优先，正文和布局保持静止。

## 📝 开发日志

- **2026-11-20**：团队决策选定 Idea 3（8.4/10），范围收窄为「读写障碍中学生英语学习 AI SRL 伙伴」
- **2026-12-10**：完成全部文档分析与知识库整理，项目命名 **LexiGuide**，进入开发阶段
