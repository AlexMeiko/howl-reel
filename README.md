# 啸月 · Howl（howl-reel）

> **by guwolf** — 把可 `seek(t)` 的 HTML/CSS/JS/SVG 逐帧截成 1080P 60fps MP4 的 Agent Skill 与纯函数动效引擎。
>
> **▶ [在线 60fps 实时播放器（免安装浏览全部样片与 27 套动效）](https://alexmeiko.github.io/howl-reel/)**

**啸月 · Howl**（底层技能标识保持 `reel` 兼容）给 Agent 提供一套端到端出片流程：内置**科普讲解、功能演示、商业快剪、概念创意**四大片型导演手册，配合 60fps 实时审片门禁与干净纯器乐 BGM 小节卡点，从规格确认到 1080P 60fps 带声成片，每一步都有硬规范，主模型照着走。

## 它做什么

- **输入**：一段能按 `t` 精确 seek 的网页（HTML/CSS/JS/SVG）。
- **输出**：1080P 60fps MP4，支持**外置纯器乐 BGM 鼓点/小节自动分析与落点卡拍**、口播配音对齐、字幕与按需底部进度条。
- **谁在干活**：调用本技能的主模型自己写页面、自己截帧、自己看抽帧、自己改。控制面板只预览磁盘上的场景和导出进度，不调用模型。

## 样片与预置展示（Examples & Presets）

点击下方任意封面即可在 **GitHub Pages 在线 60fps 实时播放器**直接观看（**首推示例支持带声同步播放鼓点卡拍**，并支持拖动时间轴、切倍速与全屏，无需本地安装）；也支持克隆后运行一条命令在本地预览：

```bash
node tools/panel.mjs --dir presets --port 8766
```

### ★ 首推示例：Hesper 商业快剪发布片（130 BPM 鼓点卡拍 · 带声在线播放）

<p>
  <a href="https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-launch-reel.html">
    <img src="docs/previews/hesper-launch-reel.jpg" alt="Hesper 130 BPM 商业快剪发布片（鼓点卡拍）" width="100%" />
  </a>
</p>

**▶ [带声在线播放：hesper-launch-reel.html（默认首屏即播）](https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-launch-reel.html)** · [源码](examples/hesper-launch-reel.html) · [节拍数据 `beats.json`](examples/hesper-launch-reel.beats.json) · 原生 `1920×1080 · 60fps · 27.7s`

> **🎵 现已内置 BGM 鼓点分析与精准卡拍能力**：
> - `tools/beats.mjs` 自动解析外置纯器乐 BGM 的 **BPM、小节重拍、底鼓/军鼓瞬态与副歌 Drop**，输出 `beats.json` 并由运行时自动注入 `reel.bar()` / `reel.beat()` / `reel.drop()` / `reel.hitDecay(t, "kick")` / `reel.energy(t)` 纯函数接口；
> - 商业快剪手册内置**四段式小节母带裁切**（Intro → Drop #1 → Drop #2 → 抽鼓尾奏）与 **Impact-on-Beat 落点卡拍**规范，所有切镜、极性翻面、微距缩放与重击均踩在真实鼓点上，且保持 100% 确定性 `f(t)`；
> - 在线播放器、本地热重载面板（`panel.mjs`）及单文件离线预览页（`preview.html`）均支持**带声 60fps 实时审卡点**，确认后再经 `mux.mjs --bgm` 无损混流导出 MP4。

### 更多实战样片（点击封面直接在线播放）

<table>
  <tr>
    <td width="50%">
      <a href="https://alexmeiko.github.io/howl-reel/?scene=examples/howl-all-mechanics.html"><img src="docs/previews/howl-all-mechanics.jpg" alt="啸月 Howl 27 套动效全览" /></a><br/>
      <strong><a href="https://alexmeiko.github.io/howl-reel/?scene=examples/howl-all-mechanics.html">▶ 在线播放：howl-all-mechanics.html</a></strong>（<a href="examples/howl-all-mechanics.html">源码</a>）<br/>
      全部 27 套精炼可 Seek 动效 60fps 混合快剪总览（4×2×2 + 4×1×2 + 1×3 三联）· <code>1280×720</code>（<code>--scale 1.5</code> 直出 1080P）· <code>22.3s</code>
    </td>
    <td width="50%">
      <a href="https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-product-demo.html"><img src="docs/previews/hesper-product-demo.jpg" alt="Hesper 功能演示样片" /></a><br/>
      <strong><a href="https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-product-demo.html">▶ 在线播放：hesper-product-demo.html</a></strong>（<a href="examples/hesper-product-demo.html">源码</a>）<br/>
      Hesper 功能演示样片 · 五引擎真实工作台、行内编辑、EXPLAIN、ER 图与 3D 架构 · 原生 <code>1920×1080 · 60fps · 38s</code>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-concept-l3.html"><img src="docs/previews/hesper-concept-l3.jpg" alt="Hesper L3 纯黑星海概念片" /></a><br/>
      <strong><a href="https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-concept-l3.html">▶ 在线播放：hesper-concept-l3.html</a></strong>（<a href="examples/hesper-concept-l3.html">源码</a>）<br/>
      Hesper L3 概念创意片 · 纯黑 <code>#000000</code> OLED 星海、3D 水晶晶格与三层金环 · 原生 <code>1920×1080 · 60fps · 20s</code>
    </td>
    <td width="50%">
      <a href="https://alexmeiko.github.io/howl-reel/?scene=examples/howl-concept-l3.html"><img src="docs/previews/howl-concept-l3.jpg" alt="啸月 Howl L3 纯白转纯黑月蚀概念片" /></a><br/>
      <strong><a href="https://alexmeiko.github.io/howl-reel/?scene=examples/howl-concept-l3.html">▶ 在线播放：howl-concept-l3.html</a></strong>（<a href="examples/howl-concept-l3.html">源码</a>）<br/>
      啸月 · Howl L3 概念片 · 纯白 <code>#FFFFFF</code> 测时工坊 → 实时圆形月蚀反转纯黑 <code>#000000</code> 声浪 · 原生 <code>1920×1080 · 60fps · 19.6s</code>
    </td>
  </tr>
</table>

| 分类 | 在线播放 / 源码 | 说明 | 规格 |
|---|---|---|---|
| 商业快剪 | [▶ 带声播放](https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-launch-reel.html) · [源码](examples/hesper-launch-reel.html) | Hesper 商业快剪发布片标杆（130 BPM 洁净纯器乐四段式小节卡点、2.4× 微距切片与极性快闪，配套 [beats.json](examples/hesper-launch-reel.beats.json)） | 原生 1920×1080 · 60fps · 27.7s |
| 实战样片 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=examples/howl-all-mechanics.html) · [源码](examples/howl-all-mechanics.html) | 全部 27 套可 Seek 动效 60fps 混合快剪全览（含「生活就像海洋」终场） | 1280×720（`--scale 1.5` 1080P）· 60fps · 22.3s |
| 功能演示 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-product-demo.html) · [源码](examples/hesper-product-demo.html) | Hesper 功能演示样片（五引擎工作台、行内编辑、EXPLAIN、ER 图与 3D 架构，配套 [sfx.json](examples/hesper-product-demo.sfx.json)） | 原生 1920×1080 · 60fps · 38s |
| 概念创意 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=examples/hesper-concept-l3.html) · [源码](examples/hesper-concept-l3.html) | Hesper 概念创意片（纯黑 `#000000` 星海 · 一镜到底形变与去色带） | 原生 1920×1080 · 60fps · 20s |
| 概念创意 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=examples/howl-concept-l3.html) · [源码](examples/howl-concept-l3.html) | 啸月 · Howl 概念创意片（纯白 `#FFFFFF` → 纯黑 `#000000` 实时月蚀反转） | 原生 1920×1080 · 60fps · 19.6s |
| 契约骨架 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=examples/contract.html) · [源码](examples/contract.html) | 最小 `window.REEL` 契约参考（只抄结构不抄皮肤） | 极简骨架 |
| 预置模板 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/template-adaptive.html) · [源码](presets/modern-launch/template-adaptive.html) | 通用发布 / 任意画幅自适应模板（原点延伸折线 + Bento + 三句终场） | 原生 1920×1080 · 任意偶数宽高 · 60fps · 12s |
| 预置模板 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/template-explainer.html) · [源码](presets/modern-launch/template-explainer.html) | 杂志社论 / 开放画布科普与励志模板（零圆角卡片 + 开放曲线 + 50/50 尺度对抗，内置 `reel.cue()` 示范） | 原生 1920×1080 · 60fps · 14s |
| 预置模板 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/template-concept.html) · [源码](presets/modern-launch/template-concept.html) | L3 概念创意工艺模板（参考形变、光束与去色带，题材与底色按需重造） | 原生 1920×1080 · 60fps · 20s |
| 预置模板 | [▶ 播放](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/template-showcase.html) · [源码](presets/modern-launch/template-showcase.html) | 27 套特效 60fps 混合快剪总览模板 | 1280×720（`--scale 1.5` 1080P）· 60fps · 22.3s |
| 静帧封面 | [16:9](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/cover-16x9.html) / [3:4](https://alexmeiko.github.io/howl-reel/?scene=presets/modern-launch/cover-3x4.html)（[源码 16:9](presets/modern-launch/cover-16x9.html) · [3:4](presets/modern-launch/cover-3x4.html)） | 16:9（B 站 / YouTube）与 3:4（抖音 / 小红书）配套静帧封面 | 1920×1080 / 1080×1440 · 静帧 |

> 在线播放器下拉框也同时收录了全部 **27 套原子动效机制**（含 `鼠标点击变焦`、`前后对比滑块`、`代码演进聚光`、`文本荧光标注`、`3D透视分层` 等 11 套现代首选机制），文字索引见 [mechanics/INDEX.md](mechanics/INDEX.md)，设计令牌与缓动原语见 [presets/README.md](presets/README.md)。

## 流程（核心）

```
调研/筹备 → 写 HTML → 探针/自检 → 60fps 预览审片确认 → 截帧导出 → concat / 混流 → 终检
```

| 步骤 | 做什么 | 为什么 |
|---|---|---|
| 1 调研 / 筹备 | 科普先摸清维度与数据；宣传/概念片确认卖点、写实度、画幅与帧率 | 不拍脑袋，先对齐规格与素材 |
| 2 分点 / 拍点 | 列大纲或集中式拍点表，收集资料落盘 | 避免边写边想，不把搜索堆进上下文 |
| 3 配音 / 鼓点对齐（按需） | 有口播时：定稿台词 → TTS → `ffprobe` 实测写 timeline / srt；有 BGM 时：`beats.mjs` 提取小节、鼓点与 Drop 写 `beats.json` | 靠实测时间轴与真实鼓点排幕，告别凭感觉估时与画面滞后 |
| 4 写 HTML | 自包含可 `seek(t)` 页面（有口播走 `reel.cue`，有 BGM 走 `reel.bar`/`reel.drop`/`reel.kick`，无音轨走拍点表） | 100% 纯函数确定性驱动 |
| 5 探针与自检 | `--probe`、`--check-determinism`、`layout-audit --strict` | 先拦截叠字、越界、残影与像素抖动 |
| 6 60fps 预览确认 | 启动 `panel.mjs` 本地热重载面板，或用 `pack-preview.mjs` 生成双击可播 `preview.html` | 几秒内让用户实播审片调节奏，确认满意再花时间全量渲染 MP4 |
| 7 截帧导出 | 浏览器 CDP + ffmpeg 全量并行导出 1080P 60fps MP4 | 审片定稿后再出成片，避免反复重导 |
| 8 concat / 混流 | 多段拼接 + 音频/BGM 混流 | 字幕已在画面内同步渲染 |
| 9 终检 | `--from-mp4 --probe-from` 成片抽帧，含各段衔接点 | 验接缝、进度条连续、去色带与末帧 |

**有配音时顺序不可颠倒**：先定稿文案 → TTS → 量时长 → 再画。先按字数估时画出、再拿 TTS 去套，会导致句间空白不均，被迫整片重排、重导几千帧。

## 安装

Agent Skills 标准格式（`SKILL.md` + frontmatter），放进任一技能目录即可：

| 工具 | 目录 |
|---|---|
| pi | `~/.pi/agent/skills/` 或 `.pi/skills/` |
| Claude Code | `~/.claude/skills/` |
| Codex | `~/.codex/skills/` |
| 通用 | `~/.agents/skills/` |

```bash
git clone git@github.com:AlexMeiko/howl-reel.git ~/.pi/agent/skills/howl-reel
```

## 依赖

- Node 18+（用内置 WebSocket，无 npm 依赖）
- ffmpeg
- 带 DevTools 协议的 Chromium 内核浏览器（Chrome / Chromium / Edge）

## 用法

本地热重载审片面板（60fps 实时预览、逐帧拖拽、同目录 BGM 带声同步审卡点、修改自动刷新、一键导出 MP4）：

```bash
node tools/panel.mjs --dir "$PWD/reel-out" --port 8766
```

干净纯器乐 BGM 鼓点与小节分析（推荐 · 提取 BPM 小节网格与大 Drop 供画面踩拍切镜；WAV 原生解码，MP3/M4A 自动调用 ffmpeg）：

```bash
node tools/beats.mjs "$PWD/reel-out/bgm.mp3" --out "$PWD/reel-out/beats.json"
```

外部 WAV 拟音采样叠加 / 极克制点缀（可选 · 默认不加合成鼓组，推荐仅叠加少量真实录音采样）：

```bash
node tools/sfx.mjs "$PWD/reel-out/scene.html" --out "$PWD/reel-out/sfx.wav" --no-groove
```

单文件离线 60fps 预览页（零依赖打包，双击 `file://` 直接审片，自动打包字幕、章节条、节拍与同目录 BGM 音频）：

```bash
node tools/pack-preview.mjs --dir "$PWD/reel-out" --out "$PWD/reel-out/preview.html"
```

出片：

```bash
# 关键节点探针，不出 MP4
node tools/capture.mjs "$PWD/reel-out/part-01.html" --probe --qa-dir "$PWD/reel-out/part-01-probe"

# 全量导出，单段也打满核（横屏默认推荐 1920×1080 · 60fps；旧 720p 逻辑网格模板可加 --scale 1.5 原生光栅化输出 1080p）
node tools/capture.mjs "$PWD/reel-out/part-01.html" \
  --out "$PWD/reel-out/part-01.mp4" \
  --qa-dir "$PWD/reel-out/part-01-qa" --jobs "$(nproc)"

# 只看某一秒
node tools/capture.mjs "$PWD/reel-out/part-01.html" --at 20.5 --qa-dir "$PWD/reel-out/part-01-shots"

# 字幕、合并、混音（支持口播、拟音 SFX、纯 BGM 立体声裁切淡出、以及三轨混音）
node tools/subs.mjs reel-out/part-01.timeline.json --out reel-out/part-01.srt
node tools/concat.mjs reel-out/part-01.mp4 reel-out/part-02.mp4 --out reel-out/scene.mp4
node tools/mux.mjs --video reel-out/scene.mp4 --sfx reel-out/sfx.wav --out reel-out/scene-sfx.mp4
node tools/mux.mjs --video reel-out/scene.mp4 --sfx reel-out/sfx.wav --bgm reel-out/bgm.mp3 --bgm-fade 1.5 --out reel-out/scene-bgm.mp4
node tools/mux.mjs --video reel-out/scene.mp4 --audio reel-out/voice.wav --sfx reel-out/sfx.wav --bgm reel-out/bgm.mp3 --out reel-out/scene-mix.mp4
# --sfx 保留真实动态不做 loudnorm 抬噪；--bgm 自动保持立体声 48 kHz 并按视频时长裁切淡出

# 成片终检：自动复用 HTML 中的 probeAt 或手动指定衔接点
node tools/capture.mjs --from-mp4 reel-out/scene.mp4 --probe-from reel-out/scene.html --qa-dir reel-out/scene-qa
```

容器 / root 下浏览器起不来时，`capture.mjs` 会自动加 `--no-sandbox --disable-dev-shm-usage`；也可手动 `--no-sandbox` 或 `REEL_CHROME_FLAGS`。

`--jobs` 就是并行窗口数，默认等于 CPU 核数，不要开过核数。浏览器默认按每个 2 个窗口来开（8 核就是 4 个浏览器 / 8 个窗口，16 核就是 8 / 16）；可用 `--browsers N` 改这个数，不超过窗口数。帧写在 `--out` 所在目录的 `.frames-*`，不在 `/tmp`。

## 产物

成片和中间文件都写在**当前工作区** `reel-out/`，不写进技能目录：

```
reel-out/knowledge.md          短索引：主题、调研、风格、分点、分段、承接
reel-out/knowledge/01-*.md     分点资料；script-part-NN.md 台词稿
reel-out/part-01.timeline.json 该段实测时间轴
reel-out/part-01.srt           该段字幕
reel-out/beats.json            BGM 鼓点/BPM/小节/Drop 节拍数据（beats.mjs 生成，kit 自动注入）
reel-out/sfx.json / sfx.wav    画面驱动拟音清单与 48kHz 立体声拟音轨（sfx.mjs 零依赖生成，面板自动同步播放）
reel-out/tts/                  逐句音频
reel-out/part-01.html / .mp4 / part-01-qa/
reel-out/preview.html          单文件离线 60fps 预览页（pack-preview.mjs 生成，双击可播）
reel-out/scene.mp4             画面 concat
reel-out/scene-vo.mp4          混流成片
reel-out/cover-16x9.png        16:9 封面（如 B 站，1920×1080）
reel-out/cover-3x4.png         3:4 封面（如抖音，1080×1440）
```

## 文档

- `SKILL.md` — 公共工作流、硬契约与片型路由入口（模型加载的入口）
- `prompt/generation.md` — 公共技术与画面规范（HTML / `window.REEL` / 运动与多画幅）
- `prompt/voiceover.md` — 公共可选口播模块（台词定稿 → TTS → 量时 → srt → `reel.cue` → 混音）
- `prompt/profiles/` — 四大片型导演手册（`explainer.md` 科普讲解 / `product-demo.md` 功能演示 / `launch-reel.md` 商业快剪 / `concept-creative.md` 概念创意，开工按需加载）
- `runtime/` — seek 与 kit（字幕、进度条注入）
- `tools/` — preflight（环境与字体预检） / sfx（零依赖 48kHz 立体声拟音与极简律动合成器） / beats（外置纯 BGM 鼓点分析器） / panel（本地 60fps 带声热重载审片面板） / pack-preview（单文件离线 60fps 带声预览打包器） / capture / layout-audit / concat / mux（支持 `--audio` / `--sfx` / `--bgm` 三轨混音） / subs
- `examples/` — 5 部实战样片（含 130 BPM 鼓点卡点商业快剪、功能演示、27 套动效全览与双概念片）及最小契约骨架（见上方「样片与预置展示」）
- `presets/` — 现代视频预置套系（`modern-launch` 纯黑/双极性令牌、缓动原语、自适应发布/科普/L3 概念/27 特效全览与 16:9 & 3:4 封面模板）
- `mechanics/` — 可 seek 的运动参考（11 个现代首选机制 + 16 个传统/特定题材机制，共 27 套）

## 不是什么

- 不是 AI 生成实拍像素视频（写实摄影 / 真人人物表演不做；动态图形电影感与 L3 概念视觉完全支持）。
- 不是静态流程图工具：只要一张与成片无关的静图，别用这个。成片封面是两张静帧（16:9 与 3:4），算在交付里。
- 运动全部来自 `seek(t)`，同一 `t` 截两次必须一样；禁止墙钟 `Date.now()` / 无时钟 rAF。
