---
name: reel
description: "把可 seek(t) 的 HTML/CSS/JS/SVG 变成 MP4：当前模型自己写页面、自检、交付 60fps 预览页给用户审片确认后再导出 MP4。开工前先做环境/字体预检，并与用户确认画幅比例、分辨率（默认 1920×1080）、帧率（默认推荐 60fps）与四大片型（科普讲解 / 功能演示 / 商业快剪 / 概念创意）；有配音时严格先定稿文案 → TTS → 量时长排时间轴 → 再画，快剪/发布片优先配干净纯器乐 BGM（支持用户提供或从免版权纯器乐库挑选并按 beats.mjs 四段式小节裁切卡点），无配乐需求时默认静音直出（绝不滥用代码合成杂音）。页面过完三项自检后，默认先提供本地热重载预览面板（panel.mjs）或单文件离线预览页（pack-preview.mjs）请用户确认，确认后再全量导 MP4（仅当用户明确要求直出或批处理时跳过确认）。产物写当前工作区 reel-out/，不要写进技能目录。不要用于真人实拍或写实摄影视频，也不要只出一张静图（动态图形与概念电影感完全支持）。出片本身不要外包给外部代理；查资料可用子代理。"
---

# 啸月 · Howl（Reel — 视觉模型出片）

**你就是生成器**：自己写 HTML、自己截帧、自己看抽帧、自己改，不要把出片整个交给别的 agent。查资料、找数字可以用子代理。

把可 `seek(t)` 的网页变成 MP4。运动必须能按 `t` 精确 seek；禁止墙钟 `Date.now()` / 无时钟 rAF。

技能目录只读。产物一律写 **`$PWD/reel-out/`**，不要写进技能目录。

## 何时用

要视频/动画成片——包括**科普/流程/架构讲解、按期数据折线、产品发布/品牌宣传片、UI/动效快剪演示**时用。盒子和箭头可以，但要按时间出现、连线、高亮。

不用：只要一张与成片无关的静图；真人实拍 / 写实摄影视频（动态图形电影感与概念视觉完全支持）。成片自带的封面不算「只要静图」。

## 片型路由（开工先选，按需加载）

本技能采用「**公共硬底座 + 可选口播模块 + 四大片型导演手册**」三层结构。不再单独维护繁琐的写实度分级编号——直接按视频类型选 1 份手册即可（公共底线：**只要画面出现真实产品界面，均须忠实真机/源码，不凭空捏造假软件**）：

| 视频类型 | 加载片型手册 | 定位与典型特征 |
|---|---|---|
| **1. 科普 / 深度观点 / 励志叙事片** | [prompt/profiles/explainer.md](prompt/profiles/explainer.md) | 视觉美学四选一（杂志社论 / 连续数理画布 / 电影感意象排版 / 高定数据简报）、题材原生视觉隐喻与跨幕承接、反圆角卡片 PPT 化；`gbar.json` 仅长章节科普按需开启（随笔/励志/短片默认关） |
| **2. 功能演示 / 产品实操片** | [prompt/profiles/product-demo.md](prompt/profiles/product-demo.md) | 完整真机工作台 + 真实交互流（双击编辑、弹窗、提交、分析），目标让人**看清产品怎么用**；稳健驻留 + 轻配乐/口播/静音，默认关 `gbar.json` |
| **3. 商业快剪发布片** | [prompt/profiles/launch-reel.md](prompt/profiles/launch-reel.md) | 高燃强律动发布片：`120–130 BPM` 干净纯器乐小节卡点、满屏 `1.6×–2.4×` 真微距 UI 高光切片 + 巨字极性翻面；**按系统体量自适应时长**（轻工具单乐章 / 复杂多模块支持**静音反转换曲多乐章**或分层蒙太奇），**绝不演完整操作说明书，也不做等时后台报菜名** |
| **4. 概念创意片** | [prompt/profiles/concept-creative.md](prompt/profiles/concept-creative.md) | 纯视觉隐喻、抽象几何、光影与品牌愿景世界观表达，不受现有界面束缚，默认关 `gbar.json` |
| **公共可选模块：只要本片需要配音/口播** | [prompt/voiceover.md](prompt/voiceover.md) | 无论哪种片型，有口播就必须读（定稿 → TTS → 量时 → srt → `reel.cue` → 混音）；纯视觉/纯器乐 BGM 片跳过 |

> 未来新增其他片型（如教程演示、电商卖点卡等），只需在 `prompt/profiles/` 新增一份小文档并挂入上表即可，公共闭环与技术契约不变。

## 产物

```text
reel-out/knowledge.md 或 brief.md  短索引：主题/卖点、视觉基调、分段与承接（通用）
reel-out/part-01.html / .mp4       单段或分段页面与视频（单段可用 scene.html）
reel-out/preview.html              单文件离线 60fps 预览审片页（pack-preview.mjs 生成，双击可播）
reel-out/part-01-qa/               探针与成片抽帧（通用）
reel-out/scene.mp4                 多段画面 concat（多段时）
--- 以下按片型与是否配音按需生成 ---
reel-out/knowledge/01-*.md         分点调研资料；script-part-NN.md 台词稿（科普/有口播时）
reel-out/tts/                      逐句音频（有口播时）
reel-out/part-01.timeline.json     该段实测时间轴（有口播时，t 从 0 起）
reel-out/part-01.srt               该段字幕（有口播时，kit 注入，不要写进 HTML）
reel-out/beats.json                BGM 鼓点/BPM/小节/Drop 节拍数据（有外置 BGM 时由 beats.mjs 生成，kit 自动注入）
reel-out/sfx.json / sfx.wav        可选外部真实 WAV 拟音叠加轨（默认不建；仅用户明确要求少量点缀时用 sfx.mjs --no-groove）
reel-out/gbar.json                 全片底部章节进度条（可选，不建即关）
reel-out/scene-vo.mp4              混流成片（有音频/BGM 时）
reel-out/cover-16x9.html/.png      16:9 封面（按需，如 B 站）
reel-out/cover-3x4.html/.png       3:4 封面（按需，如抖音）
```

中间文件（抽帧、临时音频、日志）也放 `reel-out/`。不要依赖 `/tmp`：每次 bash 调用的 `/tmp` 可能是独立的，下一条命令就找不到。

## 公共闭环

1. **环境与字体预检（开工第一步，1 秒自检）**：
   ```bash
   node <技能目录>/tools/preflight.mjs
   ```
   - 自动检测 `Node`、浏览器（Windows/macOS/Linux 自动探测，不再要求手动猜路径）、`ffmpeg`/`ffprobe`（支持 `$PWD/.reel-tools/bin/` 与系统 `PATH`）、当前系统的中文字体/无衬线等宽字体，**以及顺带对技能版本做一次 2.5 秒超时只读更新检查**（git 克隆目录比对上游 `main` 提交 SHA；zip/复制安装目录读取根目录 `VERSION` 比对上游 `VERSION`；离线自动静默跳过，可用 `--no-update-check` 关闭）。**跨机渲染提醒**：若在 A 机写页面、B 机（如 Linux 渲染机）导 MP4，应在**实际导出机**也跑一次 `preflight.mjs`，确认中文字体与字重支持一致。
   - **技能更新征询铁律**：若 `preflight.mjs` 提示 `Skill : [NEW]`（上游仓库有新版本），须在开工确认时一并告知用户当前/最新版本与提交说明，**征得用户同意后再执行更新**（git 目录用 `git -C <技能目录> pull --ff-only`，zip 安装提示重新下载）；严禁未经确认私自覆盖技能目录，用户暂不更新时直接用当前版本开工。
   - **安装征询铁律**：若检测到**缺少必要环境工具**（如导出 MP4 所需的 `ffmpeg`/`ffprobe`、浏览器），或检测到**缺少优质字体 / 有效果更佳的 SIL OFL 1.1 开源字体**（如 Linux 缺 `Noto Sans CJK SC` / 无衬线等宽字体，或可引入 `Inter` / `JetBrains Mono` / 思源黑体提升观感），**必须先询问用户二选一**：
     - **选项 A（系统安装）**：安装到操作系统（并在必要时配置系统环境变量 `PATH` 或系统字体库），全机通用；
     - **选项 B（仅留工作目录）**：仅下载/解压留在当前工作目录（例如 `$PWD/.reel-tools/bin/` 或 `$PWD/.reel-tools/fonts/`），不污染系统环境与环境变量（`capture.mjs` 会自动发现 `$PWD/.reel-tools/bin/ffmpeg`）。
   - 严禁未经用户同意擅自安装系统软件、修改环境变量，也严禁将商业系统字体（如微软雅黑、苹方、Consolas）拷贝进技能或项目 git 仓库。

2. **开工规格确认（写 HTML 前必确认，若用户未在首句给全则一次问齐）**：
   - **画幅比例与分辨率**：默认推荐 **`16:9 · 1920×1080`（1080P）**（竖屏默认 `9:16 · 1080×1920`、信息流 `3:4 · 1080×1440`、方屏 `1:1 · 1080×1080`、超宽 `21:9 · 2560×1080`，支持任意偶数宽高；除非用户明确要求轻量草稿，否则不要默认落到 720P）。
   - **帧率（FPS）**：**默认推荐 `60 fps`**（丝滑物理缓动与快节奏切屏表现最佳；仅在用户受限于算力、导出耗时或平台约束时选用 `30 fps`）。
   - **片型、声音、时长与封面**：直接确认 4 选 1 片型（**科普讲解 / 功能演示 / 商业快剪 / 概念创意**）、声音模式（**干净纯器乐 BGM**［用户提供，或可联网时由 Agent 从免版权纯器乐库挑选并按 `beats.mjs` 做小节裁切；长片支持多乐章静音反转换曲］ / 配音口播 / 纯视觉静音交付）与是否需要平台静帧封面。**视频时长必须先看项目/内容真实体量再自适应给分档建议，严禁不看体量一律报死 `20–30s`**——轻量/单核产品常适合 `20–35s` 单乐章快剪或 `30–60s` 功能演示；**包含 4–8+ 核心模块的中大型复杂系统**，开工前应主动提供清晰时长分档（如「精华聚焦快剪 `35–45s`」/「多乐章分段发布片 `60–120s+`（静音反转换曲接力）」/「全景功能演播 `90–180s+`」），让用户按传播场景拍板。**长片分段铁律（> 45s 默认分段）**：超过 `45s` 的长片**默认按乐章/章节拆成 `part-01.html ~ part-0N.html`**（每段 `20–40s` 精雕，防单文件长程疲劳与拍点漂移）；**BGM 绝对连贯法**：先在无损 PCM 域一次性合成 **1 条整片连续母带 `reel-out/bgm.mp3`**（单曲跨段直接不切音轨；多乐章换曲用 1 条 `ffmpeg` 命令把「曲 1 + 静音气口 + 曲 2」合为 1 条 `bgm.mp3`），再按每段精确起止跑 `beats.mjs reel-out/bgm.mp3 --start <offset> --duration <dur> --out reel-out/part-NN.beats.json` 只切拍点分析窗口不切音轨，配合 `parts.json` 让 `pack-preview.mjs` 与 `panel.mjs` 自动开启**单音轨主时钟「整片无缝连播」**，最终 `concat.mjs` 拼视频后一次 `mux.mjs --bgm bgm.mp3 --bgm-fade 0` 无缝混流。**声音铁律：宁可零拟音（纯 BGM 或静音交付），绝不擅自用代码合成鼓组或堆砌几十个合成叮咚/气泡音效**。
   - **真实界面诚信底线**：无论在「功能演示」展示完整工作台，还是在「商业快剪」展示 `2×–3×` 局部微距 UI 切片，**凡露出产品真实界面均须基于用户提供的截图/录屏/源码还原，严禁凭空捏造假软件**。

3. **加载规范与参考**：
   - 必读公共技术规范 [prompt/generation.md](prompt/generation.md) + 上表对应的 **1 份片型手册**。
   - 若本片有配音/口播，同时读 [prompt/voiceover.md](prompt/voiceover.md)（**有口播就还不能画**）。
   - 需要现代极简产品/发布/科普视觉基线时，优先参考 [presets/README.md](presets/README.md)（`presets/modern-launch/` 令牌、缓动与全片/封面模板）与 [mechanics/INDEX.md](mechanics/INDEX.md) 顶部 11 个现代首选机制；配色由你定，合用就沿用。
4. **前期筹备与时间轴锁定**：
   - 科普/观点/励志片：按 [prompt/profiles/explainer.md](prompt/profiles/explainer.md) 完成调研、视觉美学四选一、题材原生隐喻与分幕版式去重规划及口径核查。
   - 功能演示片：按 [prompt/profiles/product-demo.md](prompt/profiles/product-demo.md) 对齐真实界面源码/截图、核心操作流与驻留拍点写进 `brief.md`。
   - 商业快剪片：按 [prompt/profiles/launch-reel.md](prompt/profiles/launch-reel.md) 锁定 `120–128 BPM` 强律动拍表、高光卖点与微距切片切镜表写进 `brief.md`。
   - 概念创意片：按 [prompt/profiles/concept-creative.md](prompt/profiles/concept-creative.md) 对齐核心意象、情绪弧线、关键金句与拍点表写进 `brief.md`。
   - 有配音时：严格按 [prompt/voiceover.md](prompt/voiceover.md) 定稿台词 → TTS → 量时 `timeline.json` → 生成 `part-NN.srt` 后再画；有 BGM 配乐时：先跑 `node <技能目录>/tools/beats.mjs <bgm> --out reel-out/beats.json` 提取 BPM、小节重拍、Drop 与鼓点包络后再按鼓点排幕（纯视觉无音频片直接定拍点表）。
5. **写自包含 HTML**：写 `reel-out/part-01.html`（单段可叫 `scene.html`）。有配音时画面时刻优先用 `reel.cue(n, d)`；有 BGM 时优先用 `reel.bar(n, beatInBar, d)` / `reel.drop(n, d)` / `reel.hitDecay(t, "kick")` / `reel.energy(t)`（全部由 `beats.json` 自动注入，100% Pure `f(t)` 确定性，视觉硬切建议提前 `0.02–0.03s`）；无音轨片用集中式拍点常量，并在 `window.REEL.probeAt` 列出各幕与转场关键秒数供 `--probe` / `--check-determinism` 自动覆盖。数字用字面量数组；后段抄索引里的皮和上一段结束态。认输入用完整文件名，不要把 draft、备份扫进正片，并回显读到了哪些文件。
6. **导出前自检（先修干净再给用户看）**：
   - 多段时写 `reel-out/parts.json`（口播示例 `{"parts":[{"id":"part-01","chapter":"开场"}]}`；纯 BGM 多乐章示例 `{"title":"多乐章发布片","audio":"bgm.mp3","gbar":false,"parts":[{"id":"part-01","chapter":"乐章一"},{"id":"part-02","chapter":"乐章二"}]}`），跑 `python3 tools/check-parts.py --root reel-out` 一次对齐各段 `REEL.duration` / `offset` 与 `timeline.json` / `srt` 或 `part-NN.beats.json` 切片偏移。
   - 依次跑 `--probe`（或 `--at`）看图、`--check-determinism` 验正/倒序 SHA-256、以及 `layout-audit.mjs --strict` 审盒模型，确保页面零越界、零重叠、100% 确定性后再交付预览（多段时 `panel.mjs` 与 `pack-preview.mjs --dir reel-out` 会自动识别 `parts.json` 开启「🎬 整片连播」单音轨无黑闪通播审片）。
7. **交互预览与用户审片确认（默认必经门禁，先看 60fps 实播再导 MP4）**：
   - **为什么先预览**：HTML 调节奏/改文案只需几秒，而 1080P 60fps 全量截帧导 MP4 往往耗时数十秒到数分钟，且动画快慢、缓动阻尼与停顿呼吸感只有 60fps 实时播放才能直观判断。
   - **按环境提供预览页（二选一或同时提供）**：
     - **方式 A（推荐 · 本地有浏览器可访问端口）**：启动内置 60fps 热重载审片面板 `tools/panel.mjs`，把直达链接（如 `http://127.0.0.1:8766/?scene=scene.html`）发给用户（支持浏览器预览时直接打开）；修改 HTML 后页面自动热刷新，用户也可以直接在面板里点「导出 MP4」：
       - **macOS / Linux (bash)**：
         ```bash
         OUT="$PWD/reel-out"; mkdir -p "$OUT"
         if ! curl -sf -o /dev/null http://127.0.0.1:8766/api/progress; then
           setsid node <技能目录>/tools/panel.mjs --dir "$OUT" --port 8766 --open >"$OUT/panel.log" 2>&1 < /dev/null &
           sleep 0.6
         fi
         ```
       - **Windows (PowerShell)**：
         ```powershell
         New-Item -ItemType Directory -Force "$PWD\reel-out" | Out-Null
         Start-Process -NoNewWindow node -ArgumentList "<技能目录>\tools\panel.mjs","--dir","$PWD\reel-out","--port","8766","--no-open"
         ```
     - **方式 B（离线 / 远程无端口 / 需发给他人审片）**：用 `tools/pack-preview.mjs` 把 `reel-out/` 场景连同 `seek.js`、`kit.js`、同目录 `.srt` 字幕与 `gbar.json` 打包成**零依赖单文件 `reel-out/preview.html`**，用户双击即可 60fps 播放、拖拽时间轴与逐帧微调：
       ```bash
       node <技能目录>/tools/pack-preview.mjs --dir "$PWD/reel-out" --out "$PWD/reel-out/preview.html"
       ```
   - **等用户确认后再导出**：请用户预览并确认节奏、文案、配色与落版满意后，再执行下一步全量 MP4 导出；若用户提出修改意见，直接改 HTML 并刷新预览（或重打 `preview.html`），直至确认。
   - **豁免条件**：仅当用户明确指示「**直接导出 MP4 / 不用先预览**」，或当前处于**无人值守批处理 / 自动回归测试子代理**中时，才跳过等待门禁直出 MP4。

### 常用工具 CLI 速查（直接抄，无需通读源码）

`capture.mjs` 与 `layout-audit.mjs` 均已跨平台自动探测 Chrome/Chromium/Edge，且统一兼容 `--flag value` 与 `--flag=value`：

```bash
# 1) 环境与字体预检（支持 --json）
node <技能目录>/tools/preflight.mjs

# 1b) 外置干净纯器乐 BGM 鼓点、小节与结构分析（输出 structure.recommendedStart 防超长无鼓前奏、drumWallWarning 防重鼓墙；多段时按每段起止跑 --start / --duration 生成 part-NN.beats.json，不切碎音轨）
node <技能目录>/tools/beats.mjs reel-out/bgm.mp3 --out reel-out/beats.json [--start 0] [--duration 32] [--bpm 124]

# 1c) 极克制拟音叠加（可选 · 仅用户明确要求或叠加外部真实 WAV 采样时使用；严禁默认堆砌或拿代码合成鼓组当主配乐）
node <技能目录>/tools/sfx.mjs reel-out/scene.html [--out reel-out/sfx.wav] --no-groove

# 2) 探针抽帧（无需 ffmpeg；无口播宣传片在 window.REEL.probeAt 声明关键拍点数组即可精准抽全幕）
node <技能目录>/tools/capture.mjs reel-out/scene.html --probe --qa-dir reel-out/scene-probe

# 3) 定点抽帧（无需 ffmpeg）
node <技能目录>/tools/capture.mjs reel-out/scene.html --at 0,3.4,7.7,15.4 --qa-dir reel-out/scene-qa

# 4) 正/倒序 Seek 逐像素 SHA-256 确定性校验（无需 ffmpeg；未传 --at 自动用 probeAt；失配自动打印 diffPixels/maxDelta/diffBbox，加 --debug-diff 额外导出对比图）
node <技能目录>/tools/capture.mjs reel-out/scene.html --check-determinism [--at 0,3.4,7.7,15.4] [--debug-diff]

# 5) 真实 DOM 盒模型版面审计（科普默认 y[140,944]；无口播/无进度条宣传片或 L1 真机演示加 --no-gbar 放宽至 y[48,1032]；data-reel-overlay 同时豁免重叠与 bbox 检测；垂直居中极简留白不再误报）
node <技能目录>/tools/layout-audit.mjs --step 0.5 [--no-gbar] --strict reel-out/scene.html

# 6) 交付 60fps 审片预览（二选一：本地热重载面板 OR 单文件双击可播的离线 preview.html）
node <技能目录>/tools/panel.mjs --dir reel-out --port 8766 [--no-open] [reel-out/scene.html]
node <技能目录>/tools/pack-preview.mjs --dir reel-out --out reel-out/preview.html

# 7) 用户确认后全量导出 MP4（需要 ffmpeg/ffprobe；缺 ffmpeg 会立即失败报错，不白截帧）
#    注：若页面采用 1280×720 逻辑画布 + 2× Retina Canvas，可加 --scale 1.5 原生矢量光栅化导出 1920×1080
node <技能目录>/tools/capture.mjs reel-out/scene.html --out reel-out/scene.mp4 --qa-dir reel-out/qa --jobs 4 [--scale 1.5]

# 8) 混音（干净纯 BGM 自动立体声裁切淡出；或口播 / 外部采样多轨混音）与成片终检抽帧
node <技能目录>/tools/mux.mjs --video reel-out/scene.mp4 --bgm reel-out/bgm.mp3 --bgm-fade 1.5 --out reel-out/scene-bgm.mp4
node <技能目录>/tools/capture.mjs --from-mp4 reel-out/scene.mp4 --probe-from reel-out/scene.html --qa-dir reel-out/scene-mp4-qa
```

8. **全量导出（用户确认预览后再执行）**：`--jobs` 就是并行窗口数，不要超过核数；`--browsers` 默认 `ceil(jobs / WINDOWS_PER_BROWSER)`，而 `WINDOWS_PER_BROWSER = 2`（见 `tools/capture.mjs`，那里有实测：4 窗/浏览器 305s、2 窗 218.7s、1 窗 219.9s 但内存翻倍，故取 2）。所以 **8 核 = 8 窗口 = 4 个浏览器进程 / 约 48 个 chromium 子进程**。多浏览器是刻意的：每个浏览器一个 CDP endpoint、一个 GPU 进程、一套 renderer 配额，`slices` 按 `started[i % started.length]` 分派，一个浏览器挂了只丢它那几片。
   **调并行度请只动 `--jobs`，让 `--browsers` 保持默认比例；不要为了省内存把 8 个窗口塞进 1 个浏览器。**
   但 `--jobs` 要按内存定，不能无脑满核（实测 1080×1920 / 30fps）：chromium 8 窗口 ≈ 1.6 GB，ffmpeg（`libx264 -crf 14`，默认 medium + 8 线程）≈ 0.53 GB，`capture.mjs` ≈ 44 MB。内存 ≥ 8 GB 用 `--jobs $(nproc)`（Linux 上建议用 `LC_ALL=C free -m` 探测内存，避免中文 locale 下 `awk '/Mem:/'` 漏匹配）；~4 GB 用 `--jobs 4`（2 浏览器 / 4 窗口）；≤ 2 GB 用 `--jobs 2`。`SwapFree` 在掉就说明已经过头了——换页打到磁盘比少开几个窗口慢得多。
   `--preset` 是 x264 preset（默认 `medium`）；更快 preset 不一定更快或更凉。同 CRF 下画面差异通常很小（v30 上 ultrafast vs medium SSIM 0.999996 / PSNR 74 dB），但文件约 3×，成片仍用 medium。
   帧目录是 `--out` 旁的 `.frames-*`，不在 `/tmp`。流式导出（`REEL_STREAM=1`，默认，边截边编码进 ffmpeg stdin）时磁盘只留 QA 抽帧那几张；`--keep-frames` / `--frames-dir` 才全量落盘（1080×1920 单段约 1.0 GB）。进度和完整性校验用内存计数器，不再数目录文件。非流式（`REEL_STREAM=0`）仍全量写帧再编码。浏览器 profile 默认优先放 `--out` / `--qa-dir` 旁（仅当该盘支持符号链接；NTFS/FAT 会自动退到 `~/.cache/reel`），用完即删；可用 `--work-dir DIR` / `REEL_WORK_DIR` 指定（如 `/data/tmp`），`layout-audit` 用 `--work-dir=DIR`。不要放 `/tmp`（小内存机器上常是 tmpfs，直接吃 RAM）。导出后读 `qa-*.png` + `qa.json`。这一段画面不对，只改这一段再导，最多 3 轮。总时长、章节、字幕或 `gbar.json` 变了，烧进画面的段都要重导。画面互不依赖、且这些全局量已定的段可以同时导出。

   **浏览器与渲染参数**：默认 `--headless=new --disable-gpu`（无头 + 软件渲染，确定性最好）。`--gpu` 只做两件事：去掉这两个默认、改为有头启动；**是否真的用 GPU、用哪个后端/平台，由 Chromium 决定**，技能不猜。要钉死时再显式给：

   | 参数 | 含义 | 默认 | 副作用 |
   |---|---|---|---|
   | `--gpu` | 有头启动，不再强制软件渲染 | 关 | 需要可用显示，否则浏览器起不来 |
   | `--gpu-backend` | 设 ANGLE 后端：`gl` / `vulkan` / `swiftshader` / `default`；隐含 `--gpu` | 不设 | 后端不可用则起不来 |
   | `--ozone` | 设窗口平台：`wayland` / `x11`；隐含 `--gpu` | 不设 | 平台不可用则起不来 |
   | `--software-composite` | 最终合成走 CPU（`--disable-gpu-compositing`），WebGL/Canvas 仍在 GPU；配合 `--gpu` | 关 | 截图从 CPU bitmap 取；并行导出不一定更快 |
   | `--screencast` | 用 `Page.startScreencast` + ack 取无损 PNG；静态帧超时回退；仅 CPU，`--gpu` 下自动禁用 | 关 | v30 CPU 4/2 300 帧 27→25s；GPU 下 22→25s 且 SSIM 0.999892 |
   | `--no-sandbox` | 关沙箱 | 按 root/容器自动 | 降低隔离性 |

   `--gpu` 是有头启动；本工具不提供 headless GPU 路径（默认 headless 固定走软件渲染）。用了 `--gpu` / `--gpu-backend` / `--ozone` 时，stderr 会打 `[reel] browser flags: ...` 和 `[reel] gpu: <deviceString>`；用实际值判断，不要照搬经验。`--gpu` 等价于 `REEL_GPU=1`。
   GPU 截图的瓶颈是每帧固定的同步等待（GPU 合成下 1×1 也要 ~190 ms），`Page.captureScreenshot` 已默认 `optimizeForSpeed: true`（像素不变，编码更快）。`--software-composite` 让最终合成走 CPU：v30 实测普通 DOM 页 4/2 导出 20s→22s（更慢）、单浏览器 37s→36s；重渲染页 53s→47s（与 CPU 持平）。它只改合成路径；成片用前先抽一帧和默认路径做像素对比（v30 上 DOM/Canvas 抽帧逐字节一致，但不保证所有页面）。普通页别开；重渲染/WebGL 页可以试，按页面实测。页面不依赖 WebGL 时，默认软件模式通常更快（v30 4/2：CPU 19s vs GPU 20s）。`--screencast` 默认关：v30 CPU 4/2 300 帧 27→25s（−7%），PNG 与默认路径 SSIM 1.0；GPU 下反而 22→25s 且 SSIM 0.999892，所以 `--gpu` 时自动回退默认路径；静态帧会超时回退 captureScreenshot。JPEG/缩放只适合 QA 静帧，不适合成片帧。实测数据（某设备，供判断、不是规则）：GPU 渲染快 46%、截图慢 28%、单帧总计慢 14%；4 窗口并发时 GPU 3.76×、软件 1.85×。换机器/驱动/浏览器版本都要重测。
9. **拼接与混音**：多段时 `concat.mjs` 拼接；有配音或 BGM 时再 `mux.mjs` 混音（响度与单/双声道规范见 [prompt/voiceover.md](prompt/voiceover.md)）。
10. **成片抽帧终检（不可省，含各段衔接点）**：查接缝、字幕、`gbar` 连续性（若启用）、首末帧。
11. **封面（按需）**：投放内容平台时出两张，和成片同一套皮，各自重排，不要把 16:9 裁成 3:4：
    - `cover-16x9.html`（1920×1080）与 `cover-3x4.html`（1080×1440）；静帧 `REEL.duration = 1`，`reelDraw(0)` 即完整封面，不放进度条、字幕、时长。
    - 两张分开截：`--at 0 --qa-dir reel-out/cover-16x9` 与 `--qa-dir reel-out/cover-3x4`，把 `at-00-0_00s.png` 交付成 `cover-16x9.png` / `cover-3x4.png`，不要导成片。
12. **交付**：成片路径、封面路径（若有）、规格参数（分辨率/帧率/时长）、分段/拍点摘要、口径说明（若有）与成片抽帧结论。

## 契约

输出**一个**自包含 HTML：

1. `window.REEL = { duration, fps, width, height, offset?, probeAt?, flushRepaint? }`。有配音时 `duration` 等于该段 `timeline.json` 的 `duration`，末句留白已含在内，不要再加 0.4 秒；宽高偶数且**横屏默认 1080P（`1920×1080`）**；`fps` **默认推荐 `60`**（可被 `capture.mjs --fps` 覆盖；仅当画面本身需要展示帧率指标时才动态读 `window.REEL.fps`，真实业务宣传片不要把 `1920×1080 · 60fps` 这类渲染元数据硬印进产品 UI）。`probeAt` 为可选非视觉秒数数组，供 `--probe` / `--check-determinism` / `--from-mp4 --probe-from` 自动覆盖关键拍点。复杂圆角 DOM 页面（如 L1 桌面软件复刻，无 CSS `@keyframes` 时）若遇 Chromium 软件 Skia 增量脏矩形重绘导致正倒序 1–4 LSB 抖动，可设 `flushRepaint: true` 由 `seek.js` 自动刷新全量重绘。`offset` 是写进页面的字面量，等于前面各段时长之和；前面变了，后面的 HTML 和 MP4 一起过期。
2. 画面在 `.stage`，尺寸 = width×height，不用 `vw/vh`。`width/height` 是逻辑舞台像素（默认 `1920×1080`，任意偶数宽高均可，不限于 16:9 或 9:16，支持 1:1 / 3:4 / 4:5 / 4:3 / 21:9 等自定义比例，自适应写法见 `presets/modern-launch/template-adaptive.html`）；`.stage` 必须等于它。文件名不影响分辨率。`--width` / `--height` 只改视口，不会把舞台放大；若需把旧的 720p 逻辑画布原生 HiDPI 光栅化输出 1080p，请用 `capture.mjs --scale 1.5`。
3. 运动只能来自 CSS/WAAPI（`fill: both`，禁 `infinite`）、`reelDraw(t)`、`reelSeek(t)`。口播走 srt；底部章节进度条走 `gbar.json` + `REEL.offset`（要么不用，不要手画，不要 `REEL.chapters`）。
4. 禁 `Date.now()` / `performance.now()` / 无时钟 rAF。rAF 只读 `window.__reelTime`。
5. 系统字体；不要外链字体 / `<video>` / 随机数当主运动。
6. 不要把技能目录（含 `examples/`、`mechanics/`）、`scratch/` 当输出路径。产物写 `$PWD/reel-out/`。

样例只抄契约：[examples/contract.html](examples/contract.html)。不要抄它的样子。
成品样片参考（打开 `panel.mjs` 预览面板即可在下拉框直接播放）：`examples/hesper-launch-reel.html`（130 BPM 商业快剪发布片，配洁净纯器乐 BGM 与 `beats.json`）、`examples/howl-all-mechanics.html`（全部 27 套动效总览）、`examples/hesper-product-demo.html`（功能演示实操样片）、`examples/hesper-concept-l3.html` 与 `examples/howl-concept-l3.html`（概念创意片）。
现代成片视觉与模板预置：[presets/README.md](presets/README.md)（含 `modern-launch` 设计令牌、缓动库、产品发布/科普/自适应/L3 概念/全览模板与 16:9 / 3:4 封面模板）。

**某种运动不知道怎么写才 seekable**：[mechanics/INDEX.md](mechanics/INDEX.md) 有 27 个可精确 seek 的特效参考实现（优先看前 11 个现代视频首选机制；后 16 个传统/特定题材机制按需选用）。
机制直接拿去用；**配色按题材由你定** —— 合用就沿用，不合用再换，机制不受影响。
不确定某个写法会不会坏，先看 `mechanics/_shared/anti-patterns/`。出片仍走上面的闭环，不要按 mechanics 里的旧 README 导出。

## 抽帧怎么判

| 看什么 | 失败就改 |
|---|---|
| 首帧是空舞台或完整壳，不是散件 | 壳内元素必须是壳的子节点，跟壳一起出现。第 0 拍不要写成 `Math.max(0, t - LEAD)`，否则正文还在淡入；要 `t = 0` 时已经到位，起点用负数。接缝只在成片抽帧里看 |
| 内容顶死上沿，或压进字幕 / 进度条 | 安全区自己留。不要顶死上沿，也不要压进字幕和进度条 |
| 数字/条/游标同一时刻一致 | 只在 `reelDraw(t)` 算一次进度，别 CSS 动条、JS 动数字 |
| 同一元素同一帧只写一次 | 多段区间打同一个元素时先逐帧取极值再写一次；顺序赋值会盖掉前面的区间 |
| 口播和画面同一意群 | 换句不必换图；换图时口播已讲到这一层 |
| 字幕在画面里且和面板一致 | 默认贴 `#gbar` 上方一行、无底；颜色和字号用 `--reel-caption-fg` / `--reel-caption-size`。不要自造第二套字幕 |
| 多段 concat 后底栏连续 | 不建 `gbar.json` 就是关。要用就 `gbar.json` + `REEL.offset`，不要手画。颜色只用 `--reel-gbar-fill/track/fg/fg-on`；浅色填充必须另设 `fg-on`，字要看得见。条高默认是画面高度的 5%，字号是条高的一半，随分辨率同比 |
| 有配音时时间来自实测 | delay / 章节点等于 timeline，禁止字数÷语速 |
| 下一段开头看得出延续 | 同一元素、构图或配色；不要每段换一套无关联的皮。承接不是半透明残影叠字，旧层要淡到看不见 |
| 不是实测的数要标明 | 示意、预测、口径不明写出来，不要装成已核实的数 |
| 数值到终点文案已是结束态 | 不要 100% 还写 LOADING |
| 末帧是结束态，不是闪回第 0 帧 | 去 infinite，补 both/forwards |
| **审美自审①：内容容器无空壳** | 极简留白与全屏快闪大字完全允许；但一旦画了窗口/图表/卡片/面板等具体容器，内部必须填满实质内容与层次，严禁大框里 60%+ 空白或仅放占位符 |
| **审美自审②：主体饱满无孤岛** | 除刻意极简起落版与全屏快闪大字外，主镜头须有饱满构图与周边裁切语境，拒绝零碎小组件悬在 70%+ 单调虚空正中 |
| **审美自审③：图字分离无压字** | 巨字标语与清晰主体绝不直接重叠打架（必须分栏或底层强暗化隔离），严禁靠 `data-reel-overlay` 蒙混过重叠审计 |
| **审美自审④：构图与底色有节奏** | 全片避免 80%+ 镜头重复同一套居中构图 + 易出环形色带的暗径向渐变，按情绪穿插至少 2–3 种版式或明暗反差 |

同一 `t` 截两次应一样。改 HTML，不要手调 PNG。

## 路由

- 默认本技能：科普讲解、产品功能演示、高燃商业快剪、概念创意短片做成会动的片。
- 具体片型细则 → [prompt/profiles/explainer.md](prompt/profiles/explainer.md) / [prompt/profiles/product-demo.md](prompt/profiles/product-demo.md) / [prompt/profiles/launch-reel.md](prompt/profiles/launch-reel.md) / [prompt/profiles/concept-creative.md](prompt/profiles/concept-creative.md)；有配音/口播 → [prompt/voiceover.md](prompt/voiceover.md)。
- 某种运动不知道怎么写才 seekable → [mechanics/INDEX.md](mechanics/INDEX.md)；不确定写法会不会坏先看 `mechanics/_shared/anti-patterns/`。
- 只要一张静态流程图/架构图：不要用本技能出 MP4。
- 数学证明逐步变换：Manim。
- 真人实拍 / 写实摄影视频：拒绝（动态图形、光影几何与 L3 概念电影感完全支持）。
