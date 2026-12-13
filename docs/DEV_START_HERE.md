# LexiGuide 开发启动指南

> 本文档为知识库导航索引的一部分，回答「代码从哪里开始写」。
> 依据：`../../Noodle_techniques/functions_uxui_specs.md`（§3、§6、§7）+ `../../Noodle_techniques/pain_points_to_functions.md`（10 条不可妥协规则）

## 0. 命名与定位

- **产品名**：LexiGuide（Lexi = 语言/词汇，Guide = 引导而非代劳）
- **定位**：learning companion（学习伙伴），不是 teacher / tutor / answer tool
- **对用户永不使用**："dyslexia" 标签、红色、"wrong/incorrect" 字眼

## 1. 技术选型（规格文档已定，可直接执行）

| 层 | 选择 | 来源依据 |
|---|---|---|
| 框架 | React + Vite | specs §3 |
| 聊天 UI | react-chat-elements | specs §3 F2 |
| 图表 | Recharts | specs §3 F4 |
| TTS | `window.speechSynthesis`（浏览器内置，零成本） | specs §3 F2 |
| STT | `window.SpeechRecognition` / `webkitSpeechRecognition`（Chrome/Safari） | specs §3 F2 |
| LLM | GPT-4 API，系统提示词 + 动态难度拼接 | specs §6 |
| 数据库 | Supabase（或 Firebase）：5 张表 | specs §7 |

## 2. 建议目录结构

```
src/
├── components/
│   ├── Chat/            # 苏格拉底对话（核心）
│   │   ├── MessageBubble.tsx   # 含 🔊 Replay 按钮 + 自动 TTS
│   │   ├── InputBar.tsx        # 含 🎤 Speak 语音按钮
│   │   └── IDontUnderstand.tsx # 常驻按钮（触发简化）
│   ├── GoalSetter/      # 4 个大按钮 + AI 细化
│   ├── Reflection/      # 3 个固定问题
│   ├── Dashboard/       # Recharts 信心趋势 + 目标/反思日志
│   └── Settings/        # 字号/背景色/语速/语音开关
├── hooks/
│   ├── useTTS.ts        # 自动播报（延迟 0.5s 防惊吓）+ 语速 0.8-1.2x
│   ├── useSTT.ts        # 语音输入
│   └── useDifficulty.ts # ±3 计数器 → 动态系统提示词
├── styles/
│   └── dyslexia.css     # 全局无障碍样式（见下）
├── prompts/
│   ├── main.ts          # specs §6 主系统提示词（原样复制）
│   ├── harder.ts        # +3 追加段
│   └── simpler.ts       # -3 追加段
└── lib/
    └── supabase.ts      # 5 张表 CRUD
```

## 3. 全局 CSS 第一天就要写对（不可妥协规则 #7）

```css
:root {
  --bg: #FAFAFA;        /* 米白，非纯白 */
  --text: #333333;      /* 深炭灰 */
  --primary: #4A90D9;   /* 柔和蓝（主按钮） */
  font-family: Arial, "Atkinson Hyperlegible", sans-serif;
}
body {
  font-size: 18px;              /* 16-24 可调 */
  letter-spacing: 0.05em;
  word-spacing: 0.1em;
  line-height: 1.6;
  text-align: left;             /* 永不两端对齐 */
  background: var(--bg);
  color: var(--text);
}
button { min-height: 44px; }    /* WCAG 触控目标 */
/* 界面默认静态，禁用过渡和自动滚动。角色动效只作用于主动开启的头像。 */
```

## 4. MVP 构建顺序（依赖关系排序）

1. **dyslexia.css + 布局骨架**（欢迎屏：3 按钮，位置全站一致）
2. **Chat 组件 + 主系统提示词**（先不做难度自适应，先跑通"永不给答案"）
3. **useTTS 自动播报**（消息出现 → 0.5s 后播报；Replay 按钮每条消息必有）
4. **GoalSetter → Chat → Reflection 完整会话流**（20 分钟封顶）
5. **useDifficulty ±3 自适应**
6. **Supabase 5 表接入**（会话/消息/反思持久化）
7. **Dashboard**（Recharts 折线图 + 日志列表）
8. **Settings 面板**（字号/背景/语速偏好持久化）

## 5. 验收红线（发布前自测）

- [ ] 任何路径下 AI 都没有给出直接答案（故意求答案 10 次，全部被反问）
- [ ] AI 消息 100% 自动播报，可无限次 Replay
- [ ] 一次只问一个问题，每问 ≤10 词
- [ ] 连错 3 次必降难度（提示词追加简化段）
- [ ] 界面默认静态，无计时器和红色。开启角色动效后，头像只在实际开始播放时轻动一次，系统减少动态效果优先
- [ ] "I don't understand" 按钮全程可见且触发简化

## 6. 已知边界（不要踩）

- 不用 OpenDyslexic 字体（Wery & Diliberto, 2015 证明无效）
- 不做游戏化（徽章/连击动画）——只允许静态数字 streak
- 反思的 3 个问题写死在前端，不让 AI 生成
- 原型阶段不收集真实未成年学生数据（用测试账号，伦理审批另行处理）
