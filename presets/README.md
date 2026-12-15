# 现代视频预置套系（Presets）

> 为什么新增这一套预置？
> 早期 `mechanics/` 中有较多偏向「赛博朋克 / 科幻 HUD / 复古故障」风格的演示（如 VHS 失真、霓虹灯管、全息投影、故障文字、雷达扫描、星空穿梭等），以及偏重的深蓝灰技术仪表盘外壳。这些效果在真实的产品发布片、功能演示、数据叙事与现代科普视频中容易显得过时或喧宾夺主。
>
> 本套 **`modern-launch`（极简高定双极性）** 预置提炼自 Apple Keynote / Linear / Raycast 风格的现代动态图形语言：用**克制的黑白双极性画布、精准缓动、形态匹配转场、聚焦式 UI/数据微件**替代花哨滤镜，全部 **100% 纯函数 `f(t)` 可精确 seek**、零外链依赖。

---

## 目录内容

| 文件 | 用途 | 画幅 / 时长 |
|---|---|---|
| [modern-launch/tokens.css](modern-launch/tokens.css) | 现代双极性设计令牌（Dark `#0A0A0C` ↔ Light `#F5F5F3`、发丝边框、柔和阴影、克制语义色、字幕/进度条联动变量） | 样式规范（抄入单文件 `<style>`） |
| [modern-launch/motion.js](modern-launch/motion.js) | 现代动效曲线与纯函数原语（`expoOut`/`quintOut`/`springOut`、错峰、三阶贝塞尔光标、基线裁切、路径长度采样） | 脚本原语（抄入单文件 `<script>`） |
| [modern-launch/template-launch.html](modern-launch/template-launch.html) | **Lucky Reel Library 现代全片模板**（冷开场 → 原点延伸 X/Y 坐标轴与折线面积图 → 极性翻白+灵动胶囊展开 → 胶囊铺屏 Lucky Reel Library 标版 → 暗场区间柱与拟合曲线 Tab 切换 → 垂幕翻白 2×2 Bento 看板 → Lucky 常驻 + 三句诗意收尾） | 1280×720 · 60fps · 19s |
| [modern-launch/template-explainer.html](modern-launch/template-explainer.html) | **现代科普 / 观点 / 数据讲解模板**（大字裁切定调 → 多阶段数据趋势对比 → 2×2 核心结论 Bento 卡，预置 `reel.cue()` 接入示范） | 1280×720 · 60fps · 12s |
| [modern-launch/template-adaptive.html](modern-launch/template-adaptive.html) | **任意画幅自适应模板**（只改 `REEL.width/height` 即可自动重排 16:9 / 21:9 / 4:3 / 1:1 / 3:4 / 4:5 / 9:16 等任意偶数画幅，终场 Lucky 常驻 + 三句切换） | 任意偶数宽高 · 60fps · 12s |
| [modern-launch/template-showcase.html](modern-launch/template-showcase.html) | **26 套特效 60fps 混合快剪总览**（一镜全览全部 26 套可 Seek 动效：按画幅比混合排布 4 屏横屏四宫格 `2×2` + 5 屏双屏大卡 `1×2` + 啸月银狼片头与 Lucky 三句收束） | 1280×720 · 60fps · 22s |
| [modern-launch/cover-16x9.html](modern-launch/cover-16x9.html) | 配套 16:9 横版**静帧**封面模板（`duration: 1`，用于导出 PNG 封面图，不播放动画） | 1920×1080 · 静帧 |
| [modern-launch/cover-3x4.html](modern-launch/cover-3x4.html) | 配套 3:4 竖版**静帧**封面模板（`duration: 1`，用于导出 PNG 封面图，不播放动画） | 1080×1440 · 静帧 |

---

## 配套 7 个现代核心机制（位于 `mechanics/`）

每个机制均可独立用 `capture.mjs` 预览，也可直接拆段嵌入任何视频页面：

1. [标题裁切揭示](../mechanics/标题裁切揭示/) — 基线 `overflow: hidden` 裁切上浮与无残影换句（替代故障文字 / 乱码解码）
2. [分段时序折线](../mechanics/分段时序折线/) — 原点快速延伸 X/Y 坐标轴与刻度 → 折线从 Y 轴起画 + 折线到 X 轴翡翠绿/珊瑚红渐变面积填充 + 同步时钟
3. [胶囊变形浮层](../mechanics/胶囊变形浮层/) — 灵动胶囊平滑变形成浮层卡片 + 三阶贝塞尔模拟光标交互 + 悬停高亮
4. [极性匹配转场](../mechanics/极性匹配转场/) — 胶囊扩张铺屏（浅→深）、垂幕拉起（深→浅）、多卡收束叠放（替代百叶窗/棋盘格）
5. [指标图表切换](../mechanics/指标图表切换/) — 固定应用容器内滑动 Tab 胶囊无缝切换「区间柱+平滑拟合曲线」与「四阶段分段趋势线」
6. [Bento数据看板](../mechanics/Bento数据看板/) — 浅色高定 2×2 指标看板（分段仪表盘 + 五维雷达 + 阈值参考线 + 水平占比条同步展开）
7. [几何品牌演绎](../mechanics/几何品牌演绎/) — 极简几何标徽描边成形 → 左移横向揭示品牌字标 → 副标题与链接基线上浮

---

## 任意画幅自适应约定（不限于 16:9 与 9:16）

- `window.REEL = { width, height }` 支持**任意偶数宽高**，不必局限在 16:9 或 9:16：常见比例含 **16:9**（1280×720 / 1920×1080）、**21:9 超宽**（1680×720 / 2560×1080）、**4:3**（1440×1080）、**1:1 方形**（1080×1080）、**3:4 / 4:5**（1080×1440 / 1080×1350）、**9:16 竖屏**（1080×1920）及任意自定义尺寸。
- 推荐用 [motion.js](modern-launch/motion.js) 中的 `adaptLayout(REEL.width, REEL.height)` 按真实宽高比划分五档版式：
  - `ultrawide`（`W/H ≥ 2.05`）：顶部横排标题 + 4×1 单行 Bento 展开
  - `wide`（`1.28 ≤ W/H < 2.05`）：左文右图 / 左右双栏
  - `square`（`0.88 ≤ W/H < 1.28`）：上文下 2×2 紧凑看板
  - `portrait`（`0.65 ≤ W/H < 0.88`）：信息流竖卡（上标题 + 下 2×2 网格）
  - `tall`（`W/H < 0.65`）：全屏竖屏，自动在底部预留约 19–25% 平台 UI 安全区
- 全部坐标严格从 `REEL.width` / `REEL.height` 计算（不用 `vw/vh`），确保改一行宽高即可无裁切、无重叠、100% 确定性出片。

---

## 现代视频视觉六条原则（从参考片提炼）

1. **双极性呼吸节奏**：用深黑（`#0A0A0C`）讲宏大/专注/专业细节，用暖白（`#F5F5F3`）讲轻量交互/清晰结论，场景切换自带情绪起伏，不需要五彩渐变背景。
2. **一幕只讲一件事**：主标题 ≤ 12 字（单行或短双行），靠**基线裁切上浮**入场，告别霓虹描边、扫描线、赛博网格和多余 HUD 角标。
3. **语义色高度克制**：画布保持 90% 中性黑白灰，仅在数据分段、涨跌/正负指标、主强调点使用柔和饱和的 4 组语义色（靛蓝 `#7C8CFF`、暖琥珀 `#E8A849`、翡翠绿 `#34D399` / `#10B981`、珊瑚红 `#F06A5E` / `#EF4444`）。
4. **物理感减速曲线**：抛弃生硬线性匀速与夸张弹跳，统一使用快起慢收的 `quintOut` / `expoOut` 及轻微阻尼回弹 `springOut`，让 UI 变形与图表生长具备「顺滑且笃定」的手感。
5. **形态匹配转场（Match-Cut）**：上一个场景的核心元素（例如黑色胶囊、折线、Bento 卡片）直接变形/扩张/收束为下一个场景的入口，保持视觉连续性。
6. **单文件自包含契约**：出片 HTML 必须自包含，不要通过 `<link>` / `<script src>` 引用技能目录；把需要的变量与原语直接抄进页面 `<style>` / `<script>`，所有数字读数统一 `font-variant-numeric: tabular-nums`（高频变动数字画在 `<canvas>` 中避免字形抖动）。
