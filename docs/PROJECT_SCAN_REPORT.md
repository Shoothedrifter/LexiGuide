# 项目扫描报告：HK_Techathon

- **生成时间**：2026-12-10 14:00 (GMT+8)
- **扫描根目录**：`/Users/wanfeihuang/Desktop/MyGit/HK_Techathon`
- **项目总数**：**1**（尚无代码，处于开发前文档准备阶段）
- **文档总数**：**15 份** Markdown 研究文档（根目录 8 份 + `Noodle_techniques/` 7 份）

---

## 一、目录结构概览（深度 2）

```
HK_Techathon/
├── LexiGuide/                                # ⭐ 项目根目录（代码将在此开发）
│   ├── README.md                             # 项目主文档与知识库导航
│   └── docs/
│       ├── DEV_START_HERE.md                 # 开发启动指南
│       └── PROJECT_SCAN_REPORT.md            # 本报告
├── HK_AI_Literacy_Market_Research.md          # 已放弃赛道的市场调研（Idea 1 背景）
├── Literature_Review_AI_SRL_SEN_Capstone.md  # HKU 硕士论文文献综述（SRL×AI×SEN）
├── SEN_Dyslexia_HK_Market_Research(2).md     # SEN/读写障碍市场调研（英文版）
├── SEN读写障碍香港市场调研_中文版.md            # 同上中文版
├── capstone_comparison.md                    # Capstone 两个选题对比与构建指南
├── competitor-research-report.md             # Techathon+ 竞品队伍分析
├── literature_review_ESL_AI_scaffolding.md   # ESL 口语焦虑文献综述（Option A 背景）
├── techathon_deep_dive.md                    # ⭐ 决策文档：3 个点子深度分析+最终推荐
└── Noodle_techniques/                        # ⭐ 开发核心文档（给技术成员 Noodle）
    ├── Literature_Review_Dyslexia_AI_SRL.md  # 7 部分文献综述（理论框架）
    ├── dyslexia_learning_guide.md            # 读写障碍教学理论完整指南
    ├── functions_uxui_specs.md               # ⭐⭐ 6 大功能规格+UX/UI+系统提示词+数据模型
    ├── functions_uxui_specs_中文.md           # 同上中文版
    ├── pain_points_to_functions.md           # ⭐⭐ 9 大痛点→功能映射（设计决策圣经）
    ├── pain_points_to_functions_中文版.md     # 同上中文版
    └── techathon_evaluation.md               # 5 个点子评分（最终决策 8.4/10）
```

## 二、项目定位

**一句话**：面向香港读写障碍（Dyslexia）中学生的 **AI 自我调节学习（SRL）英语学习伙伴** —— 苏格拉底式提问（永不直接给答案）+ 读写障碍友好界面（语音优先）+ SRL 进度追踪。

**赛事背景**：Hong Kong Techathon+ 第 11 届（HKSTP + 15 所高校合办，主题 "Prompt the Future: Build with AI"），决赛 2027-01-28~31。同时兼作 HKU MSc TDLL Capstone B 项目。

**团队**：Cintia（教育内容/非技术）+ Noodle（技术开发）。

**技术栈规划**（来自 `functions_uxui_specs.md` §7，尚未落地为代码）：
- 前端：React + react-chat-elements（聊天组件）+ Recharts（图表）
- TTS/STT：Web Speech API（浏览器内置，`SpeechSynthesis` / `SpeechRecognition`）
- 后端/数据库/鉴权：Firebase 或 Supabase
- LLM：GPT-4 API（系统提示词动态拼接，含难度自适应逻辑）
- 部署：原型阶段可静态托管

## 三、文档清单与角色

| # | 文档 | 角色 | 状态 |
|---|------|------|------|
| 1 | `techathon_evaluation.md` | 5 个点子评分与最终决策（Idea 3, 8.4/10） | ✅ 决策已定 |
| 2 | `techathon_deep_dive.md` | 3 强点子市场深挖 + 竞品分析 + 最终推荐 | ✅ 决策已定 |
| 3 | `pain_points_to_functions.md` | **9 大痛点→功能映射**，10 条不可妥协设计规则 | ✅ 开发核心依据 |
| 4 | `functions_uxui_specs.md` | **6 大功能规格**、UX/UI、系统提示词、数据模型、伦理分析 | ✅ 开发核心依据 |
| 5 | `Literature_Review_Dyslexia_AI_SRL.md` | 理论框架（7 部分学术综述） | ✅ 支撑文档 |
| 6 | `dyslexia_learning_guide.md` | 读写障碍教学理论指南（面向非专家） | ✅ 支撑文档 |
| 7 | `SEN_Dyslexia_HK_Market_Research(2).md` / 中文版 | 市场/资助/竞品格局 | ✅ 支撑文档 |
| 8 | `capstone_comparison.md` | Capstone 选题对比（Option B = 本项目）+ 零基础构建指南 | ✅ 支撑文档 |
| 9 | `competitor-research-report.md` | Techathon+ 竞品队伍分析 | ✅ 支撑文档 |
| 10 | `Literature_Review_AI_SRL_SEN_Capstone.md` | 论文文献综述 | ✅ 支撑文档 |
| 11 | `literature_review_ESL_AI_scaffolding.md` | ESL 口语方向文献（未选） | 📦 背景资料 |
| 12 | `HK_AI_Literacy_Market_Research.md` | 职场 AI 素养市场（Idea 1，已放弃） | 📦 背景资料 |

## 四、按功能作用分类索引

- **决策类（2 份）**：`techathon_evaluation.md`、`techathon_deep_dive.md`
- **开发规格类（2 份，含中文版共 4 份）**：`pain_points_to_functions.md`、`functions_uxui_specs.md`
- **学术理论类（3 份）**：`Literature_Review_Dyslexia_AI_SRL.md`、`dyslexia_learning_guide.md`、`Literature_Review_AI_SRL_SEN_Capstone.md`
- **市场调研类（3 份）**：`SEN_Dyslexia_HK_Market_Research(2).md` + 中文版、`competitor-research-report.md`
- **背景资料类（3 份）**：`capstone_comparison.md`、`literature_review_ESL_AI_scaffolding.md`、`HK_AI_Literacy_Market_Research.md`

## 五、核心产品规格摘要

**6 大核心功能**（详见 `Noodle_techniques/functions_uxui_specs.md`）：
1. **SRL Goal Setter** — 每次学习前设定目标（脚手架式 3-4 个选项）
2. **Socratic Learning Companion** — 核心：苏格拉底式 AI 对话，永不给答案
3. **Dyslexia-Friendly Interface** — 语音优先 + 视觉极简（WCAG 2.1）
4. **SRL Progress Dashboard** — 目标/反思/信心趋势可视化
5. **Scaffolded Difficulty** — 连对 3 次升难度，连错 3 次降难度
6. **Reflection Prompts** — 每次结束 3 个固定反思问题

**10 条不可妥协规则**（详见 `Noodle_techniques/pain_points_to_functions.md`）：
1. 所有 AI 消息自动 TTS 语音播报（绕过语音解码瓶颈）
2. AI 永不直接给答案，只提问（防"认知债务"）
3. 一次一问，每问 ≤10 词
4. 单次会话 ≤20 分钟（15 学习 + 5 反思）
5. 连对/连错 3 次调整难度
6. 每次会话含目标设定与反思（SRL 循环）
7. 米白背景、无衬线字体、大间距（不用 OpenDyslexic）
8. 无动画、无计时器、无游戏化
9. 未成年人数据需家长同意
10. "I don't understand" 按钮常驻

**数据模型**：Students / Sessions / Messages / Reflections / Settings 五表（Firebase/Supabase）。

---

*本报告基于全量文档扫描生成。项目处于「文档完备、开发未启动」阶段——下一步即进入编码。*
