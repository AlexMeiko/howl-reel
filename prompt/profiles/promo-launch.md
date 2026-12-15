# 片型手册：宣传片 / 产品发布 / 品牌片（Promo & Launch Profile）

> **适用题材**：产品发布片（Apple Keynote / Linear / Raycast 风格）、品牌形象片、功能亮点快剪、动效库 / 作品集 Showreel、活动预告与官网头图视频。
> 本手册叠加在公共规范 [../generation.md](../generation.md) 之上；**仅当本片确实需要旁白/口播时**才加载 [../voiceover.md](../voiceover.md)，纯视觉 / BGM 卡点片直接跳过。

---

## 1. 轻量化前期筹备（跳过科普调研流）

- **不需要外部检索与 `knowledge/01-*.md`**：宣传片的核心素材来自用户提供的产品卖点、品牌资产与创意方向，不要强行跑多路资料调研或写「未披露」。
- **开工只需对齐 5 项输入**，记录在精简的 `reel-out/brief.md`（或短 `knowledge.md`）即可：
  1. **品牌 / 产品名与视觉标识**（Logo 矢量路径或极简几何标徽、主色偏好；规避虚构第三方竞品或无关行业示例）。
  2. **核心卖点（3–5 条）与终场 Slogan / CTA**。
  3. **声音模式**：纯视觉 / 后期配 BGM 卡点（推荐给出目标总时长或 BPM 拍点），还是极简旁白（挂载 `voiceover.md`）。
  4. **目标画幅与帧率**：支持任意偶数画幅（16:9 / 21:9 / 1:1 / 3:4 / 9:16 等），宣传片默认推荐 **`60 fps`**（注意：**真实业务产品宣传片不要把 `1280×720 · 60fps` 这类渲染元数据印进产品 UI 标签里**，产品界面只放真实产品文案与版本号）。
  5. **环境与字体预检**：先跑 `node <技能目录>/tools/preflight.mjs`；若缺 `ffmpeg` 或缺少更佳画质的 SIL OFL 开源字体（如 Linux 缺 `Noto Sans CJK SC`），先询问用户选择系统安装（含必要环境变量）还是仅留在工作目录（`$PWD/.reel-tools/`）。
  6. **是否需要封面**：仅当投放内容平台时才出 `cover-16x9` / `cover-3x4`，官网嵌入或内宣片可跳过。
- 若片中展示具体数字（如性能提升、用户规模），仍须由用户确认或有实据，不可凭空编造。

---

## 2. 叙事结构与标语节奏

与科普片不同，**宣传片鼓励极简有力的标语大字与密集视觉切换**：

- **一幕只打一个钩子**：主标题控制在 **6–12 字**（单行或短双行），用 `overflow: hidden` **基线裁切上浮 + 无残影顶替换句**制造利落节奏，绝不在画面堆砌大段说明文。
- **经典 4–5 幕起承转合**（单段 12–30s 即可完整成片，不必强拆多段）：
  1. **冷开场 / 视觉锚点（`0.0–2.0s` · 暗场）**：单点呼吸或几何标徽揭示，迅速抓眼。
  2. **趋势 / 能力演示（暗↔亮交替）**：坐标折线面积图、胶囊形态变形浮层、模拟光标交互、多视图图表切换。
  3. **亮点快剪 / 能力总览**：2×2 浅色高定 Bento 看板，或按画幅比混排「横屏四宫格 `2×2` + 双屏大卡 `1×2`」（宽屏类动效进四宫格、圆形/3D/焦点类进双屏大卡）。
  4. **品牌收束终场（暗场）**：品牌标徽 + 名称常驻，下方单行基线裁切依次轮换 1–3 句精炼 Slogan，末帧留足 0.8–1.2s 稳定停顿。
- **形态匹配转场（Match-Cut）**：优先用「胶囊扩张铺屏（浅→深）」「垂幕自下而上翻白（深→浅）」「多卡收束回胶囊」串联各幕，避免生硬黑场硬切或花哨旧滤镜。

---

## 3. 声音、进度条与视觉克制原则

- **无口播 / BGM 节奏点与 `probeAt`**：跳过 `voiceover.md`，在脚本顶部声明集中式拍点常量表 `var BEAT = { intro: ..., act1: ..., ... }`（有 BGM 时可按 BPM 拍子换算，例如 120 BPM = 0.5s/拍），并把每幕定格点与转场中点写进 **`window.REEL.probeAt = [...]`**，这样 `capture.mjs --probe` 与 `--check-determinism` 会自动覆盖全部幕次与转场，不再漏拍。
- **默认关闭 `gbar.json` 底部章节进度条**：全屏宣传片加占高 5% 的章节条会破坏电影感与沉浸呼吸；若确实想给一点时间感知，只在底边放一条 `2–3px` **纯色**极细呼吸进度线即可（勿用动态裁切的 CSS `linear-gradient`，避免 Skia 1-LSB 确定性抖动）。
- **过 `layout-audit.mjs --strict` 的构图约定**：每个 `.scene` 的主内容收束在安全区内；桌面壳上的悬浮气泡/光标/磨砂背景光斑放进 2× Canvas 或标注 `data-reel-overlay`；跨幕 Match-Cut 铺屏与收束过渡容器放在 `.scene` 之外。
- **Logo + 字标入场防抖**：终场 Logo 与品牌字标居中并排时，禁用变宽逐字打字（会导致左侧 Logo 跟着逐字左跳），统一用固定宽度 `clip-path` / 基线裁切或字符独立透明度揭示。
- **双极性配色与缓动**：
  - 默认以暗场 `#0A0A0C` 与暖白浅场 `#F5F5F3` 交替呼吸，90% 中性黑白灰 + 极克制语义强调色（翡翠绿 `#2FD496`、珊瑚红 `#EE6A5E`、靛蓝 `#7C8CFF` 等）。
  - 统一使用快起慢收物理曲线（`quintOut` / `expoOut` / 轻阻尼 `springOut`），搭配 `60 fps` 呈现丝滑阻尼手感。
  - 强风格滤镜（VHS / 霓虹 / 故障 / 全息）仅在复古、潮牌或特定视觉章节点缀使用，不作为通用商业宣传片底色。

---

## 4. 推荐起始模板与动效

- **视觉体系**：[../../presets/modern-launch/tokens.css](../../presets/modern-launch/tokens.css) + [../../presets/modern-launch/motion.js](../../presets/modern-launch/motion.js)（查看说明见 [../../presets/README.md](../../presets/README.md)）。
- **全片模板**：
  - [../../presets/modern-launch/template-launch.html](../../presets/modern-launch/template-launch.html)（四幕双极性产品发布片，19s @ 60fps）
  - [../../presets/modern-launch/template-adaptive.html](../../presets/modern-launch/template-adaptive.html)（任意偶数画幅自适应发布片，12s @ 60fps）
  - [../../presets/modern-launch/template-showcase.html](../../presets/modern-launch/template-showcase.html)（多特性/全库快剪展示，2×2 宽屏 + 1×2 双屏大卡混合版式，22s @ 60fps）
- **首选 7 套现代动效**：`标题裁切揭示`、`分段时序折线`、`胶囊变形浮层`、`极性匹配转场`、`指标图表切换`、`Bento数据看板`、`几何品牌演绎`。
