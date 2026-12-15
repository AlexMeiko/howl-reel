# Reel 生成规范

每段输出**一个完整 HTML 文档**，不要 markdown 围栏，不要解释。写入当前工作区 `reel-out/part-NN.html`（单段可用 `scene.html`），不要写进技能目录。有口播时先定稿台词 → TTS → 量时长 → 再写本文件。

## 骨架

宽高、时长写在 `window.REEL`；画面只放进 `.stage`。底色是占位，按题材换掉。

```html
<!doctype html>
<html lang="zh-CN"><!-- lang 按片子语言；这里只是中文示例 -->
<head>
  <meta charset="utf-8" />
  <script>
    window.REEL = {
      duration: 8,
      fps: 30,
      width: 1280,
      height: 720
      // offset：全片进度条用；口播写 sidecar srt；不要手画底栏
    };
  </script>
  <style>
    html, body { margin: 0; }
    .stage {
      position: relative;
      width: 1280px;
      height: 720px;
      overflow: hidden;
      font-family: system-ui, sans-serif; /* 需要中文时再加本机有的中文字体，不要外链 */
    }
  </style>
</head>
<body>
  <div class="stage"><!-- 所有可见元素 --></div>
  <script>
    function reelDraw(t) {
      // t 秒，[0, REEL.duration]
    }
  </script>
</body>
</html>
```

样例只抄契约：[contract.html](../examples/contract.html)。不要抄它的样子。

**现代成片预置（推荐首选）**：[../presets/README.md](../presets/README.md)（`presets/modern-launch/`）提供一套可直接套用的现代双极性视觉令牌（`tokens.css`）、纯函数缓动原语（`motion.js`）、产品发布/科普讲解全片模板以及 16:9 / 3:4 封面模板。

需要某种运动的参考实现：[../mechanics/INDEX.md](../mechanics/INDEX.md)（26 个可精确 seek 的特效：优先选用顶部 7 个现代视频首选机制；VHS / 霓虹 / 全息 / 故障等传统强风格特效仅在对应复古或科幻题材时使用）。
机制可以直接用，配色按题材由你定 —— 沿用或整套换掉都行。

## 风格（你选，技能不指定）

视觉由内容决定。硬约束只有可读性：

- 底字要有对比；不要纯黑配纯灰、浅灰配浅灰。
- 同一时刻 ≤ 3 个信息点；主标题 ≤ 一行。
- 安全边距 ≥ 64px。口播默认贴 `#gbar` 上方一行、无底。有进度条时 kit 会把字幕抬到条的上面，不用手写底边距；没有进度条时底边距仍是 40px。要自己定位置再用 `--reel-caption-bottom`。没写 `--reel-caption-size` 时，字号按画面高度同比：720 高是 20px，1080 高是 30px。颜色用 `--reel-caption-fg`。底、圆角、内边距默认不用；题材确实要托底时才用 `--reel-caption-bg` / `--reel-caption-radius` / `--reel-caption-pad`。不要自造第二套字幕。**竖屏（9:16）例外**：抖音/TikTok 的底部信息区（用户名、文案、音乐、右侧按钮）大约占画面下方 20%，贴 `#gbar` 的字幕会被平台 UI 压住。竖屏片把 `--reel-caption-bottom` 放到 380–520px（约画面高度的 20–27%），并把这个数写进 `knowledge.md` 的版式段，别每段重猜。中文长句：字号 42px 时 1080 宽约 22 字一行，默认 30px 时约 31 字一行；字幕盒默认只给 2.07 行，超出就被 `max-height` 裁掉且不报错。口播句尽量压到 ≤ 40 字，切不动再把 `--reel-caption-maxlines` 调到 3。
- 不要 emoji 当主视觉；不要外链字体 / `<video>`。
- 配色、字号、装饰按题材由你定。`examples/` 与 `mechanics/` 里的都是各自的一套搭配 —— 合用就沿用，不合用就整套换掉，机制不受影响。

贴合皮肤只改变量：

```css
.stage {
  --reel-caption-size: 20px;
  --reel-caption-fg: currentColor;
  /* 默认不加底。要托底再设 --reel-caption-bg / radius / pad */
  --reel-bar-fill: currentColor;
}
```

## 台词稿与字幕

口播先写台词稿；TTS 量时写入该段 `part-01.timeline.json`（本地 t，从 0 起），再生成 srt：

```bash
node tools/subs.mjs reel-out/part-01.timeline.json --out reel-out/part-01.srt
```

句子**不要**写进 HTML。面板和截帧读 `part-01.srt`（或 `.timeline.json` / `captions.srt` / `timeline.json`）注入 kit，预览即成片。改词改 sidecar → 看面板 → 再截该段。字幕颜色、字号用 kit 变量；不要自己另放一套 `#reel-caption`。TTS、字幕、台词稿必须同一句。画面按镜头/意群切，不按句切。

**口吻是必填项**：写第一句之前先问用户要哪种 —— 娱乐 / 科普 / 记录。不指定时默认会滑向科普：句子在"陈述事实"，机制罗列多，没有态度。娱乐向至少做到三点：机制换比喻、每个事实配一句态度、短句下判断。同一句的三种口吻：

- 科普：`它几乎不被代谢，也几乎不抓住任何蛋白。`
- 娱乐：`别的药是钥匙插锁，它更像在身体里一路蹭过去——谁都碰一下，谁都不久留。`
- 记录：`这条链在当时并没有被验证，后来的实验才把它补上。`

**数字规范（口播与字幕）**：一到两位写汉字，三位以上用阿拉伯数字。`两位化学家` / `六十多年` / `两亿人` / `百分之十到二十`；但四位年份用阿拉伯数字：`1922年` / `2001年`。画面上的数据卡是图形元素，保留阿拉伯数字（`> 2 亿` / `60+ 年` / `10–20%`）——同一片两套写法是故意的，不要"统一"。

## 全片进度条

要么不要条，要么用 kit 这条（满宽底栏、章名在格子里、填充从左往右）。不写 `reel-out/gbar.json` 就是关闭，不必再加开关。**不要手画**细线、竖标、飘字。

全片一份 `reel-out/gbar.json`，各段只写本段 `offset`（前面各段时长之和）。填充 `(offset + t) / total`，concat 后连续。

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
window.REEL = { duration: 22, fps: 30, width: 1280, height: 720, offset: 52.1 };
```

颜色可换，布局不要改：`--reel-gbar-fill` / `--reel-gbar-track` / `--reel-gbar-fg` / `--reel-gbar-fg-on`。条高默认是画面高度的 5%（`--reel-gbar-h`），字号默认是条高的一半（`--reel-gbar-fs`），换分辨率同比缩放。填充改成浅色时必须同时设 `--reel-gbar-fg-on`，盖住的字才会看得见。不要自动配色。

## 写页面时的两个静默坑

- **SVG 元素不能用 `.className = "x"`**：`SVGElement.className` 是只读的 `SVGAnimatedString`，赋值会抛
  `TypeError: Cannot set property className of #<SVGElement> which has only a getter`。
  给 `<line>` / `<circle>` / `<g>` 换样式一律用 `setAttribute("class", "…")`。
- **`reel` 不保证在页面脚本执行时已存在**：截帧是页面 `load` 之后才注入 kit，面板是把脚本插在 `</body>` 前面，仍晚于页面里更早的脚本。不要在脚本顶层写 `var R = reel`，那样整个脚本会抛
  `ReferenceError`，`reelDraw` 定义不了，导出却可能只剩一张静图。取 `reel` 一律放到 `reelDraw(t)` 里，并用
  `typeof reel !== "undefined"` 兜底（首帧可能早于 kit），例如
  `var R = (typeof reel !== "undefined" && reel) ? reel : FALLBACK;`。
  DOM 在脚本顶层建好，不要在 `reelDraw` 里反复创建节点。页面抛了未捕获异常时，截帧会直接退出；
  确实要带着错误出图才加 `--allow-page-errors`。

## 时间怎么写

**画面里的"时刻"不要写字面量。** 写成第几句 + 偏移：

```js
window.reelDraw = function (t) {
  var R = (typeof reel !== "undefined" && reel) ? reel : FALLBACK;
  var T = { pill: R.cue(2), name: R.cue(2, 2.2), doc: R.cue(3), end: R.cue(4) };
  ...
};
```

`reel.cue(n, d)` = 第 n 句口播的起点 + d 秒（1-based，由 sidecar 注入，和字幕同一份）。
写 `14.776` 的话，只要改一句台词、改一次句间间隙、或者换一次 TTS 语速，
这个数就错了，而且**不报错**——只是话说到第三句、画面还在第二句。
用 `reel.cue` 就没有这个问题，重跑 TTS 之后画面自动对齐。

需要"某句念到一半"的时刻就写 `R.cue(3, 1.8)`；需要句内比例就用 `R.line(3)` 拿 `[a, b]`。

**句间隙是空洞，不是虚无**：TTS 在相邻两句之间留静音，所以 timeline 的 `[t0,t1)` 并不相接。按句切镜头时，空洞里不要让"查找失败 → 回落到第 0 拍"（那会闪出本段第一张卡，约 0.3 秒）。要么保持上一拍，要么让区间铺满整条轴。字幕同理：每条持续到下一条开始，末条持续到段尾，否则每次换句都闪灭一次。验收取每对相邻句的中点 `--at` 抽帧：画面和字幕都该是前一句。

把片子想成一条 0→duration 的轴；有配音时轴来自 timeline，每一镜头只做一件视觉事。有配音时 `REEL.duration` 等于该段 `timeline.json` 的 `duration`，不要按末句再加 0.4 秒。段首第 0 拍不要写成 `Math.max(0, t - LEAD)`；要 `t = 0` 时这一拍已经到位，起点用负数。内容不要顶死上沿，也不要压进字幕和进度条，安全区自己留。

| 手段 | 用来 | 写法 |
|---|---|---|
| CSS `@keyframes` | 淡入、位移、缩放、画线 | `animation: name 800ms 200ms both` |
| WAAPI `el.animate(...)` | 同上，按 id 控制 | `{ duration, delay, fill: 'both', easing }` |
| `reelDraw(t)` | 计数、进度、canvas、折线、对齐 | 用 `t` 算值，不要累加器 |

**画线**：`stroke-dasharray: <len>` + `stroke-dashoffset` 从 len 到 0。  
**计数/进度条/游标**：必须在 `reelDraw(t)` 里用**同一次**插值更新，禁止 CSS `scaleX` 一条、JS 数字另一条。  
**场景内读数**：进度 %、状态文案、计数从同一个变量派生。不要用 `t / REEL.duration` 当分母——最后一帧是 `(帧数-1)/fps`，会永远停在 99%。写字面量结束时刻：`var prog = reel.clamp(t / T_END, 0, 1)`（`t >= T_END` 就满格）。  
**运镜**：`.stage` 内一层 `.world` 做 `transform`，不要改 width/height。  
**结构**：看起来在卡片/窗口里的内容，必须是该容器的 DOM 子节点，不要在 `.stage` 上绝对定位叠上去。

`reelDraw` 里可用（kit 注入后存在）：`reel.span(t,t0,t1)`、`reel.lerp`、`reel.clamp`、`reel.easeOut` / `reel.easeInOut`、`reel.captionAt(t)`。

复杂运动（拖尾、余辉、扫描、排名插值、粒子轨迹、转场遮罩）的 seekable 写法见 [../mechanics/INDEX.md](../mechanics/INDEX.md)。

禁止：

- `infinite`（含 `animation: foo 1s infinite`）
- `transition` 当主时间轴
- `setInterval` / `Date.now()` / `performance.now()` 驱动运动
- rAF 用墙钟；必须 rAF 时只读 `window.__reelTime`
- 随机数参与主运动
- 数值到终点文案还是进行态（100% 配 LOADING）

## 片型

### 短指标 / UI 演示（4–8 秒）

0.0–0.4s 空镜或完整静态壳，避免首帧就是高潮；主体一段；最后 0.4s 静止结束帧。这是无配音时的节奏，不是 duration 的算法。

### 数据折线（按季 / 按月）

- 点序列放 `reelDraw` 旁的字面量数组 `{ label, value }`。
- SVG `polyline`/`path`，在 `reelDraw(t)` 里按进度截断，并同步当前点高亮、大数字、期别。不要 Chart.js 自带动画。
- 前 0.6s 画轴与标题；每点约 1.0–1.2s；最后 1.2s 静止 + 来源。`duration = n×1.1 + 3`（节奏参考，不是封顶）。
- 折线端点、大数字、期别同一时刻必须是同一 index。
- 角落一行口径；Y 轴从 0 或略低于最小值，不要截轴造假陡坡。
- 12 个点不要 12 行图例，只高亮当前点。
- 只披露季度就按季度，禁止拆成假月度。

### 概念 / 流程 / 架构讲解

- `duration` 等于该段 `timeline.json` 的 `duration`（末句留白已经含在里面），不要再加 0.4 秒。时长不限，拆不拆段自己定。
- 台词稿定稿后 TTS 量时再出 srt，不要抄进 HTML。用语像对人讲话：有主语、有停顿、有「所以 / 也就是说」。
- 用 SVG / DOM 示意图，不要把解说全文堆在画面中央。
- 底栏用 kit + `gbar.json`，不要手画。
- 承接：下一段开头沿用上一段结束态（同一元素、构图或配色），不要每段换一套无关联的皮。

### 封面

成片再出两张静帧，皮与正片相同，版式按比例重排（不要裁正片画面）。

| 用途 | 文件 | 像素 |
|---|---|---|
| 16:9（如 B 站） | `cover-16x9.html` | 1920×1080 |
| 3:4（如抖音） | `cover-3x4.html` | 1080×1440 |

`REEL.duration` 取 1，`reelDraw(0)` 画出完整封面。不放进度条、字幕、时长。用 `capture.mjs --at 0` 出 PNG。

### 多画幅与任意比例（不限于 16:9 与 9:16）

`window.REEL` 支持**任意偶数 `width × height`**，不限制在 16:9 或 9:16 —— 按投放场景自由选择：
- **横屏 / 超宽**：16:9（1280×720 / 1920×1080）、21:9（1680×720 / 2560×1080）、4:3（1440×1080）
- **方屏 / 信息流竖卡**：1:1（1080×1080）、4:5（1080×1350）、3:4（1080×1440）
- **全屏竖屏 / 自定义**：9:16（1080×1920）或任意 UI/文档嵌入偶数尺寸（如 1200×900）

默认只出用户指定的一种画幅；需要一次出多套画幅时**先跟用户确认**要哪几种、各多大，不要擅自多出。

**自适应写法（推荐）**：直接参考 [../presets/modern-launch/template-adaptive.html](../presets/modern-launch/template-adaptive.html) 与 `adaptLayout(REEL.width, REEL.height)`，所有字号、边距、网格列数与 Canvas 尺寸全部从 `REEL.width/height` 计算（仍禁止 `vw/vh`），只改 `REEL.width/height` 就能在超宽（4×1 横排）、常规横屏（左文右图）、方屏/3:4（上文下 2×2）与 9:16（底部自动避让平台 UI）之间无缝切换。**时刻一个都不要动**：画面里的时刻写成 `reel.cue(n, d)` 时，所有画幅天然共享同一条时间轴与 `srt` / `gbar.json`。

## 自检（写完过一遍）

- 有 `window.REEL`，宽高与 `.stage` 一致且为偶数
- CSS 动画带 `both`、有限次、delay+duration 落在 `duration` 内
- 数字/条/游标走同一次 `reelDraw(t)`；壳内元素是壳的子节点
- t=0 要么全空，要么完整静态壳（折线必须还没长出来）
- 字幕在 sidecar，面板/截帧注入 kit，不要写进 HTML
- 换句不必换图；换图时口播已讲到这一层
- 无外链字体、无 `<video>`、无 `infinite`
- 配色按题材定。examples / mechanics 合用就沿用，不合用再换；定下来的写进 knowledge.md
- 多段时每段 HTML 的底/字/强调色与 knowledge.md 一致
- 封面是 1920×1080 与 1080×1440 两张 PNG，无进度条、字幕、时长
- 有配音时 duration 等于 timeline.json 的 duration；第 0 拍在 t=0 已经到位
- 相邻句之间不闪回第 0 拍；字幕持续到下一条开始
- 口吻已跟用户确认；口播/字幕数字按规范，画面数据卡保留阿拉伯数字
- 多画幅只在用户确认后出；两版时刻一致（都走 reel.cue）
- 内容不顶死上沿，不压进字幕和进度条

## 派子代理时的硬约束

查资料、复核可以派子代理，但要在 prompt 里写死目录边界：

> 只读 <本任务工作区> 下的文件；**禁止读取同一父目录下的其他项目目录**。

子代理为了"帮上忙"，会顺手推荐 `../另一个项目/` 里的配置、脚本、素材。这类建议看着无害，
但会破坏"每个片子自成一套"的约定（也可能把别人的素材带进这一片）。父代理收到这类建议时直接丢弃，
不要执行。生成结束后把这条写进 `suggestions/readme.md`。
