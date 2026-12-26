# Reel 公共技术与画面规范

> 本文档是**所有片型共用**的 HTML / `window.REEL` / 动画 / 布局 / 自检规范。
> - 需要配音/口播/字幕对齐时，叠加阅读 [voiceover.md](voiceover.md)。
> - 按视频类型叠加对应的导演手册：科普讲解读 [profiles/explainer.md](profiles/explainer.md)，功能演示读 [profiles/product-demo.md](profiles/product-demo.md)，商业快剪读 [profiles/launch-reel.md](profiles/launch-reel.md)，概念创意读 [profiles/concept-creative.md](profiles/concept-creative.md)。

每段输出**一个完整 HTML 文档**，不要 markdown 围栏，不要解释。写入当前工作区 `reel-out/part-NN.html`（单段可用 `scene.html`），不要写进技能目录。有口播时必须先走完 [voiceover.md](voiceover.md) 的定稿 → TTS → 量时 → srt 流程后再写本文件。

---

## 10 行工具避坑速查卡（直接按表写，无需通读 `tools/` 与 `runtime/` 源码）

1. **自动注入**：`panel.mjs`、`pack-preview.mjs`、`capture.mjs` 会自动把 `seek.js`、`kit.js`、同目录 `.srt` / `gbar.json` / `beats.json` 注入页面——HTML 里**不要**手写 `<script src>` 外链它们。
2. **`REEL.probeAt`**：在 `window.REEL` 里写好各幕到位与转场关键秒数数组，`--probe`、`--check-determinism`、`--from-mp4 --probe-from` 全部自动复用，无需手工拼接长串 `--at`。
3. **`layout-audit.mjs` 安全区**：有口播/底部进度条默认 `y[140, 944]`；无口播/无 `gbar` 的宣传、演示、快剪、概念片一律传 **`--no-gbar --strict`**（安全区 `y[48, 1032]`，垂直居中极简留白自动放行）。
4. **`data-reel-overlay`**：仅加在纯装饰背景光晕、全屏转场遮罩、或独立光标层上（跳过重叠与 bbox 统计）；**切勿给正文标题或业务卡片加它来绕过重叠检测**。
5. **`--check-determinism` 抖动分诊**：若仅有个别帧出现 `maxChannelDelta <= 2`（2/255，Chromium 软件光栅化对大面积 CSS `radial-gradient` / `box-shadow` 的 1–2 LSB 抖动），工具会自动标 `jitterOnly: true` 并作为视觉确定性通过，**切勿原地反复死磕**；只有 `maxChannelDelta > 2` 才是真逻辑/状态 bug。
6. **`REEL.flushRepaint: true`**：仅在复杂圆角 DOM 页面遇到正倒序 `maxChannelDelta > 2` 脏矩形残留时开启（正常页面不必默认全开）。
7. **禁止通读工具源码**：`capture.mjs`、`layout-audit.mjs`、`panel.mjs`、`pack-preview.mjs`、`beats.mjs` 的 CLI 均已在 `SKILL.md` 速查区给出完整用法，直接调用即可；写页面前最多参考 1 份视觉基准模板（如 [template-adaptive.html](../presets/modern-launch/template-adaptive.html)）。

---

## 骨架

宽高、时长、帧率写在 `window.REEL`；画面只放进 `.stage`。底色是占位，按题材换掉。**开工前须与用户确认画幅比例、分辨率与帧率**：横屏默认 **`1920×1080`（1080P）**、默认推荐 **`fps: 60`**（且支持 `?fps=` / `capture.mjs --fps` 覆盖，画内仅在业务本身展示帧率指标时才动态读取 `window.REEL.fps`）。

```html
<!doctype html>
<html lang="zh-CN"><!-- lang 按片子语言；这里只是中文示例 -->
<head>
  <meta charset="utf-8" />
  <script>
    (function () {
      var q = typeof location !== "undefined" ? Number(new URLSearchParams(location.search).get("fps")) : 0;
      window.REEL = {
        duration: 8,
        fps: (q > 0 && q <= 60) ? Math.round(q) : 60,
        width: 1920,
        height: 1080
        // offset：启用 gbar.json 全片进度条时填写；口播写 sidecar srt；不要手画底栏
      };
    })();
  </script>
  <style>
    html, body { margin: 0; }
    .stage {
      position: relative;
      width: 1920px;
      height: 1080px;
      overflow: hidden;
      font-family: "SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Micro Hei", system-ui, sans-serif;
    }
  </style>
</head>
<body>
  <div class="stage"><!-- 所有可见元素 --></div>
  <script>
    window.reelDraw = function (t) {
      // t 秒，[0, REEL.duration]
    };
  </script>
</body>
</html>
```

样例只抄契约：[contract.html](../examples/contract.html)。不要抄它的样子。

**现代成片预置（推荐首选）**：[../presets/README.md](../presets/README.md)（`presets/modern-launch/`）提供一套可直接套用的现代双极性视觉令牌（`tokens.css`）、纯函数缓动原语（`motion.js`）、通用自适应发布/科普/L3 概念/27 特效快剪全览模板以及 16:9 / 3:4 封面模板。

需要某种运动的参考实现：[../mechanics/INDEX.md](../mechanics/INDEX.md)（27 个可精确 seek 的特效：优先选用顶部 11 个现代视频首选机制；VHS / 故障等传统强风格特效仅在对应复古或科幻题材时使用）。机制可以直接用，配色按题材由你定——合用就沿用，不合用整套换掉都行。

---

## 通用风格与可读性硬约束

视觉由内容和所选片型决定，公共硬约束只有可读性与确定性：

- **底色与极性完全自由（警惕灰蓝光晕色带）**：不要被旧样片的 `#0A0A0C / #0F141B / #F5F5F3` 锁死——**纯黑 `#000000`**（OLED 极致对比）、**纯白 `#FFFFFF`**（画廊/苹果极简高光）、暖纸白或高定纯色底（克莱因蓝、正红、森绿等）均可自由选择；唯一底线是底字保持高对比可读。
- **跨题材通用视觉底线（适用于科普、产品、硬件、数据、品牌概念等一切片型）**：
  - **反容器内空壳占位 & 零容忍灰色骨架条（仅针对内容容器，不限制极简留白与全屏快闪大字）**：画布大面积留白、全屏居中大字快闪、极简开场/终场定格完全鼓励；但**一旦你在画面里画出了具体的内容容器**（如软件/设备窗口、图表框、数据卡片、仪表盘或信息面板），容器内部必须填满符合该题材的实质内容与清晰层次，严禁画出一个大框却把 60%+ 内部留白，也**严禁在任何常态镜或 0.5s 快闪里用灰色圆角矩形骨架占位条充当正文段落**（必须渲染真实精炼业务词句）。
  - **30% 完形法则（根治线性慢交错半空屏）**：卡片墙、柱状/折线图、多节点飞轮/拓扑、基础对话与终端日志**必须在镜头前 `25%–30%` 时长内完成 `85%–100%` 现身**（严禁写 `floor((t/dur) * N)` 式匀速慢交错导致中段探针帧 70–85% 画面空置），后 `70%` 时长用于焦点高亮、数值冲顶、状态翻转与节奏脉冲。
  - **画面饱满度与双栏平衡（反孤岛小组件）**：除刻意设计的极简开场/终场定格与全屏大字快闪外，主镜头主体应具备饱满构图与视觉语境（微距/特写保留周边结构裁切或光影层次），避免把孤零零的小组件悬在 70%+ 单调死黑/纯白虚空正中；左右双栏布局底边高度差应控在 **`≤ 25%`**，杜绝一侧偏短留下大片暗空黑洞。
  - **中文防劈词断行 & 严格图字分离**：短指标词、状态徽章与数值标签（如「已完成」「逾期 1」）强制加 **`white-space: nowrap`** 防止中文词中断行或行尾孤字；大字标语与主体视觉同屏时，必须通过分栏排布或将底层明确退暗/隔离保证清晰可读，严禁文字直接砸压在清晰主体上还靠 `data-reel-overlay` 绕过重叠审计。
  - **多幕/多段前置「单源实体与数值清单」**：长片或多段制作动工前，须先在 `brief.md` 锁定一份全片共享只读常量表——**严格隔离不同角色池**（如人类人员名单与数字助手名单严禁重名混用）、**锁定业务实体的关联绑定**（客户—项目—编号一致不串台）、**显式给出自然离散数值**（禁止等差数列公式或所有卡片清一色相同假数字）、**锁定全片唯一 Brand Mark 徽标**（开场、界面角标与终场落版视觉统一）。
  - **构图与底色节奏**：避免全片绝大多数镜头反复使用同一种居中对称构图和同一种易出环形色带的暗色径向渐变，按情绪起伏穿插至少 2–3 种版式与明暗反差。
- **暗场 8-bit `yuv420p` 去色带 & 严禁硬切辉光盒（全片型通用，不仅限 L3）**：在深暗底色（如 `#0f141b` / `#0a0a0c` / `#000000`）上叠大半径、低透明度的平滑 `radial-gradient` 辉光，经 H.264 `yuv420p` 压缩极易出现肉眼可见的同心圆色带环。若要暗场绝对干净，优先直接使用**无大晕的纯黑 `#000000`** 或收窄辉光半径；若确需大面积渐变光晕，必须叠加确定性静态微噪点（Canvas `globalCompositeOperation = "overlay"`、`alpha: 0.04–0.055` 的离屏伪随机颗粒纹理，可保持 `#000000` 像素严守精确 `0` 同时彻底打散 8-bit 断层）。**辉光/光束/光晕绝不可被容器裁成硬边灰框**：径向辉光必须画在整屏 Canvas 或 `overflow: visible` 容器内，且渐变透明度须在到达盒边界前衰减归 `0`，严禁在紧贴元素的 `overflow: hidden` 盒或裸 `fillRect` 里硬截辉光。
- 同一时刻信息密度克制（一般 ≤ 3 个焦点）；主标题简洁不溢出；**不要为凑高度而在开场/终场硬塞 4 张特性总结卡**。
- 安全边距：`layout-audit.mjs` 默认（有字幕/进度条的科普片）安全区为 1080P `y[140, 944]`（720P `y[94, 629]`）；**无口播/无 `gbar` 的功能演示、商业快剪与概念片请加 `--no-gbar`（或 `--profile promo`）放宽至 `y[48, 1032]`**。`--strict` 仅拦截越界、重叠以及真正的「上重下轻」失衡（`下空档 > 15% 且 下空档 - 上空档 > 15%`），**垂直居中的极简大字或纯 Logo 留白终场均直接通过**，无需堆砌底部装饰卡片。
- **跨平台字体回退避坑（Windows + Linux）**：
  - 正文/UI：`"SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans CJK SC", "Source Han Sans SC", "WenQuanYi Micro Hei", system-ui, sans-serif` + `font-variant-numeric: tabular-nums`。
  - 等宽/代码：`"SF Mono", "Cascadia Mono", "Consolas", "JetBrains Mono", "Noto Sans Mono", "DejaVu Sans Mono", "Liberation Mono", "Microsoft YaHei UI", "Noto Sans CJK SC", monospace`。**不要**把裸 `ui-monospace` 放在 Linux 字体名之前（缺 `Consolas` 的 Linux Chromium 会回退成衬线体；Windows 裸 `monospace` 会回退锯齿宋体 `NSimSun`）。
  - 严禁把商业系统字体拷贝进仓库；若**实际执行 MP4 导出的渲染机**（跨机渲染时务必在该渲染机也跑 `preflight.mjs`）缺少优质简体中文黑体或中等字重（如 Linux 仅剩 `Droid Sans Fallback`），按 `SKILL.md` 先询问用户装入系统还是仅留在工作目录（`$PWD/.reel-tools/fonts/`）。
- 不要 emoji 当主视觉；不要外链字体 / `<video>`。
- 贴合皮肤只改 kit 变量：
  ```css
  .stage {
    --reel-caption-size: 30px; /* 1080 高默认 30px，720 高默认 20px */
    --reel-caption-fg: currentColor;
    /* 默认不加底。要托底再设 --reel-caption-bg / radius / pad */
    --reel-bar-fill: currentColor;
  }
  ```

---

## 全片底部章节进度条（按需启用）

要么不要条，要么用 kit 这条（满宽底栏、章名在格子里、填充从左往右）。**不写 `reel-out/gbar.json` 就是关闭**，不必再加开关。科普长片常用；宣传片/发布片默认关闭。**不要手画**第二套底部章节栏。

全片一份 `reel-out/gbar.json`，各段只写本段 `offset`（前面各段时长之和）。填充 `(offset + t) / total`，concat 后连续：

```json
{
  "total": 180,
  "chapters": [
    { "title": "开场", "t": [0, 14] },
    { "title": "过程", "t": [14, 90] },
    { "title": "收束", "t": [90, 180] }
  ]
}
```

```js
window.REEL = { duration: 22, fps: 60, width: 1920, height: 1080, offset: 52.1 };
```

颜色可换，布局不要改：`--reel-gbar-fill` / `--reel-gbar-track` / `--reel-gbar-fg` / `--reel-gbar-fg-on`。条高默认是画面高度的 5%（`--reel-gbar-h`），字号默认是条高的一半（`--reel-gbar-fs`），换分辨率同比缩放。填充改成浅色时必须同时设 `--reel-gbar-fg-on`，盖住的字才会看得见。不要自动配色。

---

## 写页面时的几个静默坑

- **SVG 元素不能用 `.className = "x"`**：`SVGElement.className` 是只读的 `SVGAnimatedString`，赋值会抛 `TypeError: Cannot set property className of #<SVGElement> which has only a getter`。给 `<line>` / `<circle>` / `<g>` 换样式一律用 `setAttribute("class", "…")`。
- **`reel` 不保证在页面脚本执行时已存在**：截帧是页面 `load` 之后才注入 kit，面板是把脚本插在 `</body>` 前面，仍晚于页面里更早的脚本。不要在脚本顶层写 `var R = reel`，那样整个脚本会抛 `ReferenceError`，`reelDraw` 定义不了，导出却可能只剩一张静图。取 `reel` 一律放到 `reelDraw(t)` 里，并用 `typeof reel !== "undefined"` 兜底（首帧可能早于 kit），例如 `var R = (typeof reel !== "undefined" && reel) ? reel : FALLBACK;`。DOM 在脚本顶层建好，不要在 `reelDraw` 里反复创建节点。页面抛了未捕获异常时，截帧会直接退出；确实要带着错误出图才加 `--allow-page-errors`。
- **Chromium 软件 Skia 增量脏矩形重绘与梯度抖动**：
  - 动态伸缩宽度的极细 CSS `linear-gradient` 进度条在正/倒序 Seek 时会产生 `1/255` 色差，改用纯色或 Canvas/SVG 即可。
  - **复杂圆角桌面 DOM 界面（典型于 L1 真机复刻）**：即使 100% 纯函数且零渐变，只要连续两帧未改变父级 `transform`，Chromium 软件 Skia 对子区走增量脏矩形重绘仍可能在 `border-radius` 边缘产生 `±1..4` RGB 差异导致 `--check-determinism` 失配。若页面仅用 `reelDraw(t)` 驱动（无 CSS `@keyframes`），在 `window.REEL` 中设置 **`flushRepaint: true`** 即可由 `runtime/seek.js` 在每次 seek 后自动强制整舞台干净重绘；排查时 `--check-determinism` 会直接输出 `diffPixels`、`maxChannelDelta` 与 `diffBbox`（加 `--debug-diff` 额外落盘正倒序对比图）。
- **居中 Flex 里的打字机字标会拖着左侧 Logo 左右跳动**：品牌 Logo 与字标水平居中并排时，切勿靠逐字拼接 `textContent` 或动态改字标盒 `width` 改变占位，否则左侧 Logo 会跟着抖动左移；应预先占位完整宽度并用 `clip-path` / 字符独立 `opacity` 揭示。
- **悬浮元素与 `layout-audit.mjs --strict` 协同**：桌面上的悬浮编辑气泡、全屏模态遮罩、模拟光标、磨砂卡片后的装饰光斑，可放在 2× Canvas 内绘制，或给对应 DOM 容器加 `data-reel-overlay` 属性（`layout-audit.mjs` 会**同时豁免其重叠告警与 `bbox` 安全区越界统计**）；跨幕 Match-Cut 转场铺屏层应放在 `.scene` 外层。

---

## 时间、时长规划与动画节奏把控

### 1. 时长视内容而定（严禁默认锚定在 20 秒）
- **不要被样例的 `20s` 锁死**：视频总时长必须由「要讲清的内容量 + 观众读完每幕画面所需的自然驻留时间」反推决定，而不是先把画布定死在 `20s` 再硬塞所有镜头：
  - 单焦点短预告 / 片头 Bumper：可短至 **`8–15s`**；
  - 多步骤 L1 真机实操 / 完整产品发布片：按真实操作流与阅读呼吸，自然需要 **`25–60s` 甚至更长**；
  - 科普讲解 / 深度剖析：随口播实测 `timeline.json` 自由延伸至 **`1–5 分钟+`**。
- **长内容主动分段，不要硬压加速**：单段 HTML 一般在 `15–45s` 内维护和并行截帧最舒适；若全片内容自然需要 `45s` 以上，直接按逻辑章节/幕次拆成 `part-01.html`、`part-02.html`... 并行导出再用 `concat.mjs` 无缝拼接，**绝不为了凑单文件而把 45 秒的信息压缩成 20 秒赶火车**。

### 2. 动画节奏三法则（动得利落、停得住眼、快慢有对比）
- **动作利落（Snappy Motion）**：单次入场、退场、点击、弹窗展开、镜头推拉或转场控制在 **`0.35–0.75s`**（配 `quintOut` / `expoOut` / 轻阻尼 `springOut` 快起慢收），干脆笃定，避免 1.5s+ 慢吞吞漂移。
- **驻留充足（Reading Hold）**：任何新信息到位后，必须给观众留出**静止可读的呼吸窗**，再推进下一步动作：
  - 简短标语（6–12 字）：到位后至少停留 **`1.0–1.5s`**；
  - 数据图表、代码 Diff、L1 真机界面状态变化（如弹窗参数化 SQL、JSON 抽屉、查询结果）：到位后至少停留 **`1.5–2.8s`**；
  - L1 交互链遵守「**移动 → 悬停确认（`0.12–0.20s`）→ 点击反馈 → 驻留看清结果（`0.8–1.6s`）→ 下一动作**」的单焦点节奏，禁止结果刚弹出光标就已飞走或画面立刻切幕。
- **张弛有度（Contrast in Tempo）**：整片不能从头到尾匀速平推——开场略稳立住空间感，中段演示利落推进但在核心亮点处明显放慢停顿，高潮推进后在终场骤然收静留足 **`1.0–1.5s` 绝对静止余韵**。

### 3. 时间轴写法契约
把片子想成一条 `0 → duration` 的连续时间轴，每一镜头只做一件视觉事：
- **有配音时**：画面时刻必须写 `reel.cue(n, d)` / `reel.line(n)`（见 [voiceover.md](voiceover.md)），禁止写死秒数。
- **有 BGM 配乐时**：先用 `node <技能目录>/tools/beats.mjs <bgm> --out reel-out/beats.json` 生成节拍/鼓点/Drop 数据（`panel.mjs`、`pack-preview.mjs`、`capture.mjs` 均会自动注入 `window.REEL.beats`），画面优先调用 `reel.bar(n, beatInBar, d)`、`reel.beat(n, d)`、`reel.drop(n, d)` 对齐大幕与切换点（硬切/高潮点建议提前 `d = -0.025` 即提前 1–2 帧符合视听感知），并用 `reel.kick(t)`、`reel.snare(t)`、`reel.energy(t)`、`reel.hitDecay(t, "kick", 0.14)`、`reel.beatProgress(t)` 驱动脉冲缩放与能量呼吸——全部为 100% Pure `f(t)` 确定性纯函数；面板与离线 `preview.html` 会自动同步播放同目录音频支持**带声 60fps 审卡点**。若后期换歌/改 BPM，可在 `reelDraw(tReal)` 入口加一层纯函数分段线性时间映射 `mapAudioTimeToScene(tReal)`，把每镜起止直接吸附到新歌的 `firstDownbeat + n * (60/bpm) - 0.02`，无需逐行重写镜内动画。
- **纯视觉无音轨片时**：在脚本顶部集中定义拍点对象（如 `var BEAT = { ... }`），所有动画区间从拍点派生，方便整体加减速。
- 段首第 0 拍不要写成 `Math.max(0, t - LEAD)`；要 `t = 0` 时这一拍已经到位，起点用负数。

| 手段 | 用来 | 写法 |
|---|---|---|
| CSS `@keyframes` | 淡入、位移、缩放、画线 | `animation: name 800ms 200ms both` |
| WAAPI `el.animate(...)` | 同上，按 id 控制 | `{ duration, delay, fill: 'both', easing }` |
| `reelDraw(t)` | 计数、进度、canvas、折线、对齐 | 用 `t` 算值，不要累加器 |

- **画线**：`stroke-dasharray: <len>` + `stroke-dashoffset` 从 len 到 0，或 Canvas 按进度逐点插值。
- **计数/进度条/游标**：必须在 `reelDraw(t)` 里用**同一次**插值更新，禁止 CSS `scaleX` 一条、JS 数字另一条。
- **场景内读数**：进度 %、状态文案、计数从同一个变量派生。不要用 `t / REEL.duration` 当分母——最后一帧是 `(帧数-1)/fps`，会永远停在 99%。写字面量结束时刻：`var prog = clamp(t / T_END, 0, 1)`（`t >= T_END` 就满格）。
- **运镜**：`.stage` 内一层 `.world` 做 `transform`，不要改 width/height。
- **幕布转场无缝处理 & 非活跃幕零副作用剪枝（流畅 60fps 预览）**：`clip-path: inset(...)` 到达终点（`>= 0.999`）时设为 `"none"` 并把被盖住的旧场景 `opacity` 置 `0`，消除 Chromium 顶部 1px 次像素缝与残影。多幕长片在 `reelDraw(t)` 中，凡当前时刻完全不可见的场景，将容器置 **`visibility: hidden`** 并直接跳过该幕内部 DOM/Canvas 计算（切勿用 `display: none` 以免破坏 `getBoundingClientRect()` 或重置 CSS 动画），可确保画面逐像素一致的同时让浏览器每帧只光栅化当前活跃的 1–2 幕，消除重型页面实时预览掉帧。
- **结构**：看起来在卡片/窗口里的内容，必须是该容器的 DOM 子节点，不要在 `.stage` 上绝对定位叠上去。
- `reelDraw` 里可用（kit 注入后存在）：`reel.span(t,t0,t1)`、`reel.lerp`、`reel.clamp`、`reel.easeOut` / `reel.easeInOut`、`reel.captionAt(t)`。
- 复杂运动（拖尾、余辉、扫描、排名插值、粒子轨迹、转场遮罩）的 seekable 写法见 [../mechanics/INDEX.md](../mechanics/INDEX.md)。

**禁止**：
- `infinite`（含 `animation: foo 1s infinite`）
- `transition` 当主时间轴
- `setInterval` / `Date.now()` / `performance.now()` 驱动运动
- rAF 用墙钟；必须 rAF 时只读 `window.__reelTime`
- 随机数参与主运动
- 数值到终点文案还是进行态（100% 配 LOADING）

---

## 通用短片型、封面与多画幅

> 科普讲解细则见 [profiles/explainer.md](profiles/explainer.md)；功能演示细则见 [profiles/product-demo.md](profiles/product-demo.md)；商业快剪细则见 [profiles/launch-reel.md](profiles/launch-reel.md)；概念创意细则见 [profiles/concept-creative.md](profiles/concept-creative.md)。

### 短指标 / UI 演示（4–8 秒，无配音参考）

0.0–0.4s 空镜或完整静态壳，避免首帧就是高潮；主体一段；最后 0.4s 静止结束帧。这是无配音时的节奏，不是 duration 的算法。

### 封面（按需）

面向内容平台投放时再出两张静帧，皮与正片相同，版式按比例重排（不要裁正片画面）：

| 用途 | 文件 | 像素 |
|---|---|---|
| 16:9（如 B 站 / YouTube） | `cover-16x9.html` | 1920×1080 |
| 3:4（如抖音 / 小红书） | `cover-3x4.html` | 1080×1440 |

`REEL.duration` 取 1，`reelDraw(0)` 画出完整封面。不放进度条、字幕、时长。用 `capture.mjs --at 0` 出 PNG。

### 多画幅与任意比例（默认 1080P，不限于 16:9 与 9:16）

`window.REEL` 支持**任意偶数 `width × height`**，不限制在 16:9 或 9:16 —— **开工前须先与用户确认画幅比例、分辨率与帧率（默认推荐 1080P · 60fps）**：
- **横屏 / 超宽**：16:9（**`1920×1080` 默认推荐**；`1280×720` 仅作轻量化草稿备选）、21:9（`2560×1080`）、4:3（`1440×1080`）
- **方屏 / 信息流竖卡**：1:1（`1080×1080`）、4:5（`1080×1350`）、3:4（`1080×1440`）
- **全屏竖屏 / 自定义**：9:16（`1080×1920`）或任意 UI/文档嵌入偶数尺寸（如 `1200×900`）

默认只出用户确认的一种画幅；需要一次出多套画幅时**先跟用户确认**要哪几种、各多大，不要擅自多出。若复用了 720P 逻辑坐标网格的旧模板（且 Canvas 已用 2× Retina 绘制），导出时可用 `capture.mjs --scale 1.5` 通过 Chromium HiDPI 原生光栅化直出 `1920×1080`。

**自适应写法（推荐）**：直接参考 [../presets/modern-launch/template-adaptive.html](../presets/modern-launch/template-adaptive.html) 与 `adaptLayout(REEL.width, REEL.height)`，所有字号、边距、网格列数与 Canvas 尺寸全部从 `REEL.width/height` 计算（仍禁止 `vw/vh`），只改 `REEL.width/height` 就能在超宽（4×1 横排）、常规横屏（左文右图）、方屏/3:4（上文下 2×2）与 9:16（底部自动避让平台 UI）之间无缝切换。**时刻一个都不要动**：有配音时画面时刻统一写 `reel.cue(n, d)`，所有画幅天然共享同一条时间轴与 `srt` / `gbar.json`。

---

## 公共自检（写完过一遍）

**通用必检**：
- 开工前已确认画幅比例、分辨率（默认 `1920×1080`）、帧率（推荐 `60 fps`）与四大片型（科普讲解 / 功能演示 / 商业快剪 / 概念创意），未私自虚构与真实产品不符的软件界面
- 有 `window.REEL`，宽高与 `.stage` 一致且为偶数；无口播宣传片/概念片已填 `probeAt`；仅当业务本身展示帧率指标时才动态读取 `window.REEL.fps`
- CSS 动画带 `both`、有限次、delay+duration 落在 `duration` 内；无 `infinite`、`transition` 主时间轴、`Date.now()`
- 数字/条/游标走同一次 `reelDraw(t)`；壳内元素是壳的子节点；悬浮气泡/光斑标好 `data-reel-overlay`
- t=0 要么全空，要么完整静态壳（折线/进度必须还没长出来）；末帧是稳定结束态
- 无外链字体、无 `<video>`、跨平台字体栈完备（Windows 无 `NSimSun`、Linux 无衬线等宽回退）
- 内容不顶死上沿，不压进字幕与进度条；多段时视觉皮肤与索引文件一致
- 跑过 `capture.mjs --check-determinism`（正/倒序 SHA-256 100% 一致）与 `layout-audit.mjs --strict`
- **先预览确认再导出**：三项自检通过后，默认先提供 60fps 实时预览（`tools/panel.mjs` 本地热重载地址，或 `tools/pack-preview.mjs` 打包的双击可播单文件 `reel-out/preview.html`）请用户审片确认，确认后再全量导 MP4（仅用户明确要求直出 MP4 或批处理时跳过）

**按需检查**：
- **有口播时**：`duration` 等于 `timeline.json`；字幕在 sidecar 不写进 HTML；时刻走 `reel.cue`；相邻句间隙不闪回第 0 拍；已确认口吻与数字规范
- **有封面时**：1920×1080 与 1080×1440 两张 PNG 独立重排，无进度条、字幕、时长
- **多画幅时**：仅在用户确认后出，各版本时刻保持一致

---

## 派子代理时的硬约束

查资料、复核可以派子代理，但要在 prompt 里写死目录边界：

> 只读 <本任务工作区> 下的文件；**禁止读取同一父目录下的其他项目目录**。

子代理为了「帮上忙」，会顺手推荐 `../另一个项目/` 里的配置、脚本、素材。这类建议看着无害，但会破坏「每个片子自成一套」的约定（也可能把别人的素材带进这一片）。父代理收到这类建议时直接丢弃，不要执行。生成结束后把这条写进 `suggestions/readme.md`。
