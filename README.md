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

完整清单见 [`docs/PROJECT_SCAN_REPORT.md`](docs/PROJECT_SCAN_REPORT.md)；开发首日指引见 [`docs/DEV_START_HERE.md`](docs/DEV_START_HERE.md)。

## 🏗️ 技术架构（规划）

```
React (chat UI: react-chat-elements, charts: Recharts)
  ├── TTS: Web Speech API · SpeechSynthesis（AI 消息自动播报，非可选）
  ├── STT: Web Speech API · SpeechRecognition（语音输入）
  ├── LLM: GPT-4 API + 动态系统提示词（难度自适应 ±3 规则）
  └── 数据库/鉴权: Firebase 或 Supabase（Students/Sessions/Messages/Reflections/Settings 五表）
```

## ▶️ 运行

```bash
npm install
npm run dev        # 开发（/api/* 由 vite.config.ts 代理）
npm test           # 测试：生产服务器与启动命令
npm run build      # 构建产物到 dist/
npm start          # 生产：托管 dist/ 并转发 /api/*（server.mjs）
```

- 构建产物本身不含代理：`/api/*` 在开发时由 Vite 转发，部署后由 `server.mjs` 转发（改写路径、注入服务端密钥）。
- `npm start` 需要环境变量 `SILICONFLOW_API_KEY`（本地可放在 `.env`）；可选 `PORT`（默认 3000）、`UPSTREAM`（默认 `https://api.siliconflow.cn`）。Node ≥ 22.18。
- 是否走真实 LLM 在**构建时**由 `VITE_USE_REAL_LLM=1` 决定；未设置时前端使用内置 Mock，不会请求 `/api/llm`。

## 🧭 开发路线（MVP → Techathon 决赛）

1. **MVP 核心**（最高优先级）：
   - [ ] 苏格拉底对话界面（含 TTS 自动播报 + Replay 按钮）
   - [ ] 目标设定流（4 个大按钮 + AI 细化）
   - [ ] 反思流程（3 个固定问题）
   - [ ] 难度自适应（±3 计数器 → 动态提示词）
   - [ ] 读写障碍友好 UI 全局样式（米白 #FAFAFA、Arial 18px、行高 1.6、无动画）
2. **次优先**：进度仪表盘（信心趋势折线图、目标/反思日志）、语音输入、设置面板
3. **Phase 2**：自定义文章上传（真实作业支持）、家长视图、入学阅读水平评估
4. **测试重点**：尝试"骗" AI 直接给答案（验证苏格拉底约束是否绝对）

## ⚖️ 不可妥协的 10 条规则

1. 所有 AI 消息自动 TTS 播报 2. AI 永不给答案只提问 3. 一次一问 ≤10 词 4. 会话 ≤20 分钟 5. 连对/错 3 次调难度 6. 每次会话含目标+反思 7. 米白背景+无衬线+大间距 8. 无动画/计时器/游戏化 9. 未成年人数据家长同意 10. "I don't understand" 按钮常驻

## 📝 开发日志

- **2026-11-20**：团队决策选定 Idea 3（8.4/10），范围收窄为「读写障碍中学生英语学习 AI SRL 伙伴」
- **2026-12-10**：完成全部文档分析与知识库整理，项目命名 **LexiGuide**，进入开发阶段
