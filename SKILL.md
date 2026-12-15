---
name: reel
description: "把可 seek(t) 的 HTML/CSS/JS/SVG 变成 MP4：当前模型自己写页面、截帧、看抽帧、改。有配音时先定稿文案 → TTS → 量时长排时间轴 → 再画，禁止按字数估时先画再套 TTS。适用于讲解片、流程/架构动起来、按期数据折线、动态字幕、UI 演示。风格由内容自选。产物写当前工作区 reel-out/，不要写进技能目录。不要用于写实影视，也不要只出一张静图。出片本身不要外包给外部代理；查资料可用子代理。"
---

# Reel — 视觉模型出片

**你就是生成器**：自己写 HTML、自己截帧、自己看抽帧、自己改，不要把出片整个交给别的 agent。查资料、找数字可以用子代理。

把可 `seek(t)` 的网页变成 MP4。运动必须能按 `t` 精确 seek；禁止墙钟 `Date.now()` / 无时钟 rAF。

技能目录只读。产物一律写 **`$PWD/reel-out/`**，不要写进技能目录。

## 何时用

要视频/动画成片、把概念/流程/架构动起来、数据按期长出来时用。盒子和箭头可以，但要按时间出现、连线、高亮。

不用：只要一张与成片无关的静图；写实 / 人物 / 电影感。成片自带的封面不算「只要静图」。

## 产物

```
reel-out/knowledge.md          短索引：主题、调研、风格、分点目录、分段、承接、全片进度
reel-out/knowledge/01-*.md     分点资料（事实、来源）；script-part-NN.md 台词稿
reel-out/part-01.timeline.json 该段实测时间轴（t 从 0 起）
reel-out/part-01.srt           该段字幕（kit 注入，不要写进 HTML）
reel-out/tts/                  逐句音频
reel-out/gbar.json             全片进度条章节（可选）
reel-out/part-01.html / .mp4 / part-01-qa/
reel-out/scene.mp4             画面 concat
reel-out/scene-vo.mp4          混流成片
reel-out/cover-16x9.html/.png  16:9 封面（如 B 站）
reel-out/cover-3x4.html/.png   3:4 封面（如抖音）
```

中间文件（抽帧、临时音频、日志）也放 `reel-out/`。不要依赖 `/tmp`：每次 bash 调用的 `/tmp` 可能是独立的，下一条命令就找不到。

## 闭环

1. 开面板（默认 8766，用 `/api/progress` 探测）：
   ```bash
   OUT="$PWD/reel-out"; mkdir -p "$OUT"
   if ! curl -sf -o /dev/null http://127.0.0.1:8766/api/progress; then
     setsid node <技能目录>/tools/panel.mjs --dir "$OUT" --port 8766 --open \
       >"$OUT/panel.log" 2>&1 < /dev/null &
     sleep 0.6
   fi
   ls <技能目录>/tools/
   ```
   出片用 `capture.mjs` / `concat.mjs` / `subs.mjs` / `mux.mjs`。不要假设一定有搜索或 TTS 脚本。
2. 读 [prompt/generation.md](prompt/generation.md)。风格按题材选、写进 knowledge.md；需要现代极简产品/科普视觉基线时，优先参考 [presets/README.md](presets/README.md)（`presets/modern-launch/` 令牌、缓动与全片/封面模板）与 `mechanics/` 顶部 7 个现代首选机制；配色由你定，合用就沿用。**有口播就还不能画。**
3. 调研：先摸清主题有哪些维度、有没有可用数据/口径、大概能讲什么。结论写进 `knowledge.md` 顶部（短）。
4. 分点：按调研结果列大纲，定分段与承接，写进 `knowledge.md`。
5. 按分点搜资料。`knowledge.md` 只当短索引；每个分点的资料写 `knowledge/01-*.md`。搜索可用子代理（若可用）：一个分点一个任务，资料由子代理直接落文件，只回传结论和路径，不要囤 SERP。下一段先读索引 + 本段用到的分点文件。
6. 数字/术语先搜再写，不要用训练记忆编造。搜不到就写「未披露」。
7. 写台词稿：先跟用户确认口吻（娱乐 / 科普 / 记录），再写能念的句子（按镜头/意群，不要一条一个标语）。冻结后才 TTS。冻结后再改一句，从那句起按后续全片重建估，不要按「改一句」估。
8. 有配音：TTS → `ffprobe` 量时长 → 排该段 `timeline.json` → 生成 `part-NN.srt` → 再画。禁止按字数÷语速估时先画再套配音。
   - 环境里没有 TTS：问用户要音频/命令，或改无配音，不要默默估时。
   - 没有百炼 Key 时用 `python3 tools/tts-edge.py`（Edge TTS，`pip install edge-tts`）：读 `reel-out/script-part-NN.txt`（一行一句，`#` 开头是注释），产物契约相同（`part-NN.voice.wav` + `part-NN.timeline.json`），`subs.mjs` / `captions.mjs` / `capture.mjs` 不用改。留白用 `--lead/--gap/--tail` 调；改稿加 `--reuse`，按内容哈希只重合成改过的句子。
   - 降级必须显眼：某句换音色/合成失败，不能只在 stderr 打一行就算成功——文件名要标出、结束汇总「本次 N 句降级」、必要时非零退出。
   - 句间用全片同一固定间隙。`REEL.duration` 与画面 delay 抄 timeline，不要另算。
   - 字幕用 `subs.mjs` 生成该段 `part-NN.srt`，且必须早于该段 MP4。不要写进 HTML，不要 libass 另烧一套字。没有该段 srt 时不要拿全片 `captions.srt` 充数（时基不同，后段会显示前段台词）。
   - 时长不限。拆不拆段、在哪拆由你定（写进 knowledge.md）。
9. 时间轴定了再写 `part-01.html`（单段可叫 `scene.html`）。画面里的时刻优先写 `reel.cue(n, d)`（第 n 句起点 + d 秒，sidecar 注入），不要写死秒数；旧页面改配音后用 `python3 tools/retime-html.py` 重映射。数字用字面量数组。后段抄 knowledge 的皮和上一段结束态。认输入用完整文件名，不要把 draft、备份扫进正片，并回显读到了哪些文件。
10. 导出前先自检：写 `reel-out/parts.json`（`{"parts":[{"id":"part-01","chapter":"开场"}]}`），再 `python3 tools/check-parts.py --root reel-out` 一次对齐各段 `REEL.duration` / `offset` 与 timeline、srt 条数。再探针后全量：`capture.mjs "$PWD/reel-out/part-01.html" --probe --qa-dir "$PWD/reel-out/part-01-probe"`，读图 + `probe.json`。只看某一秒用 `--at 20.5`，抽帧也写进 `reel-out/`。版面审计：`node tools/layout-audit.mjs reel-out/part-01.html` 看每个 `.scene` 的上下空档、建议 dy 和重叠；`--strict` 时越界/重叠会非零退出。
11. 全量导出。`--jobs` 就是并行窗口数，不要超过核数；`--browsers` 默认 `ceil(jobs / WINDOWS_PER_BROWSER)`，
    而 `WINDOWS_PER_BROWSER = 2`（见 `tools/capture.mjs`，那里有实测：4 窗/浏览器 305s、2 窗 218.7s、1 窗 219.9s 但内存翻倍，故取 2）。
    所以 **8 核 = 8 窗口 = 4 个浏览器进程 / 约 48 个 chromium 子进程**。多浏览器是刻意的：每个浏览器一个 CDP endpoint、
    一个 GPU 进程、一套 renderer 配额，`slices` 按 `started[i % started.length]` 分派，一个浏览器挂了只丢它那几片。
    **调并行度请只动 `--jobs`，让 `--browsers` 保持默认比例；不要为了省内存把 8 个窗口塞进 1 个浏览器。**
    但 `--jobs` 要按内存定，不能无脑满核（实测 1080×1920 / 30fps）：
    chromium 8 窗口 ≈ 1.6 GB，ffmpeg（`libx264 -crf 14`，默认 medium + 8 线程）≈ 0.53 GB，`capture.mjs` ≈ 44 MB。
    内存 ≥ 8 GB 用 `--jobs $(nproc)`；~4 GB 用 `--jobs 4`（2 浏览器 / 4 窗口）；≤ 2 GB 用 `--jobs 2`。
    `SwapFree` 在掉就说明已经过头了——换页打到磁盘比少开几个窗口慢得多。
    `--preset` 是 x264 preset（默认 `medium`）；更快 preset 不一定更快或更凉。同 CRF 下画面差异通常很小
    （v30 上 ultrafast vs medium SSIM 0.999996 / PSNR 74 dB），但文件约 3×，成片仍用 medium。
    帧目录是 `--out` 旁的 `.frames-*`，不在 `/tmp`。流式导出（`REEL_STREAM=1`，默认，边截边编码进 ffmpeg stdin）时
    磁盘只留 QA 抽帧那几张；`--keep-frames` / `--frames-dir` 才全量落盘（1080×1920 单段约 1.0 GB）。
    进度和完整性校验用内存计数器，不再数目录文件。非流式（`REEL_STREAM=0`）仍全量写帧再编码。浏览器 profile 默认优先放 `--out` / `--qa-dir` 旁（仅当该盘支持符号链接；NTFS/FAT 会自动退到 `~/.cache/reel`），用完即删；可用 `--work-dir DIR` / `REEL_WORK_DIR` 指定（如 `/data/tmp`），`layout-audit` 用 `--work-dir=DIR`。不要放 `/tmp`（小内存机器上常是 tmpfs，直接吃 RAM）。导出后读 `qa-*.png` + `qa.json`。这一段画面不对，只改这一段再导，最多 3 轮。总时长、章节、字幕或 `gbar.json` 变了，烧进画面的段都要重导。画面互不依赖、且这些全局量已定的段可以同时导出。
    **浏览器与渲染参数**：默认 `--headless=new --disable-gpu`（无头 + 软件渲染，确定性最好）。
    `--gpu` 只做两件事：去掉这两个默认、改为有头启动；**是否真的用 GPU、用哪个后端/平台，由 Chromium 决定**，技能不猜。
    要钉死时再显式给：

    | 参数 | 含义 | 默认 | 副作用 |
    |---|---|---|---|
    | `--gpu` | 有头启动，不再强制软件渲染 | 关 | 需要可用显示，否则浏览器起不来 |
    | `--gpu-backend` | 设 ANGLE 后端：`gl` / `vulkan` / `swiftshader` / `default`；隐含 `--gpu` | 不设 | 后端不可用则起不来 |
    | `--ozone` | 设窗口平台：`wayland` / `x11`；隐含 `--gpu` | 不设 | 平台不可用则起不来 |
    | `--software-composite` | 最终合成走 CPU（`--disable-gpu-compositing`），WebGL/Canvas 仍在 GPU；配合 `--gpu` | 关 | 截图从 CPU bitmap 取；并行导出不一定更快 |
    | `--screencast` | 用 `Page.startScreencast` + ack 取无损 PNG；静态帧超时回退；仅 CPU，`--gpu` 下自动禁用 | 关 | v30 CPU 4/2 300 帧 27→25s；GPU 下 22→25s 且 SSIM 0.999892 |
    | `--no-sandbox` | 关沙箱 | 按 root/容器自动 | 降低隔离性 |

    `--gpu` 是有头启动；本工具不提供 headless GPU 路径（默认 headless 固定走软件渲染）。
    用了 `--gpu` / `--gpu-backend` / `--ozone` 时，stderr 会打 `[reel] browser flags: ...` 和
    `[reel] gpu: <deviceString>`；用实际值判断，不要照搬经验。`--gpu` 等价于 `REEL_GPU=1`。

    GPU 截图的瓶颈是每帧固定的同步等待（GPU 合成下 1×1 也要 ~190 ms），
    `Page.captureScreenshot` 已默认 `optimizeForSpeed: true`（像素不变，编码更快）。
    `--software-composite` 让最终合成走 CPU：v30 实测普通 DOM 页 4/2 导出 20s→22s（更慢）、
    单浏览器 37s→36s；重渲染页 53s→47s（与 CPU 持平）。它只改合成路径；成片用前先抽一帧和默认路径做像素对比
    （v30 上 DOM/Canvas 抽帧逐字节一致，但不保证所有页面）。普通页别开；重渲染/WebGL 页可以试，按页面实测。
    页面不依赖 WebGL 时，默认软件模式通常更快（v30 4/2：CPU 19s vs GPU 20s）。
    `--screencast` 默认关：v30 CPU 4/2 300 帧 27→25s（−7%），PNG 与默认路径 SSIM 1.0；
    GPU 下反而 22→25s 且 SSIM 0.999892，所以 `--gpu` 时自动回退默认路径；静态帧会超时回退 captureScreenshot。
    JPEG/缩放只适合 QA 静帧，不适合成片帧。
    实测数据（某设备，供判断、不是规则）：GPU 渲染快 46%、截图慢 28%、单帧总计慢 14%；
    4 窗口并发时 GPU 3.76×、软件 1.85×。换机器/驱动/浏览器版本都要重测。
12. 多段 concat，再 `mux.mjs` 混音（不要 `--burn`）。配音在这一步收成单声道、48 kHz，并归一到 -18.7 LUFS、真峰值 -1.5 dBTP。不要把单声道复制成左右声道后再交付。真立体声才加 `--keep-stereo`。响度/峰值/时长只认文件：用 `ffmpeg -af ebur128`（或 ffprobe）量成片，不要拿浏览器预览的听感做 A/B；要给用户对比就导出两个文件让他下载听。
13. 成片抽帧终检（不可省，含各段衔接点）：接缝、gbar 是否连续、字幕、末帧。
14. 封面两张，和成片同一套皮，各自重排，不要把 16:9 裁成 3:4。
    - `cover-16x9.html`：1920×1080。`cover-3x4.html`：1080×1440。
    - 静帧：`REEL.duration` 取 1，`reelDraw(0)` 就是完整封面。不放进度条、字幕、时长。
    - 两张分开截，避免互相覆盖：`--at 0 --qa-dir reel-out/cover-16x9` 与 `--qa-dir reel-out/cover-3x4`。把 `at-00-0_00s.png` 交付成 `cover-16x9.png` / `cover-3x4.png`，不要导成片。
15. 交付成片路径、封面路径、分段、口径、成片抽帧结论。

## 契约

输出**一个**自包含 HTML：

1. `window.REEL = { duration, fps, width, height, offset? }`。有配音时 `duration` 等于该段 `timeline.json` 的 `duration`，末句留白已经在里面，不要再加 0.4 秒；宽高偶数。`offset` 是写进页面的字面量，等于前面各段时长之和；前面变了，后面的 HTML 和 MP4 一起过期。
2. 画面在 `.stage`，尺寸 = width×height，不用 `vw/vh`。`width/height` 就是成片像素（任意偶数宽高均可，不限于 16:9 或 9:16，支持 1:1 / 3:4 / 4:5 / 4:3 / 21:9 等自定义比例，自适应写法见 `presets/modern-launch/template-adaptive.html`），没有倍率；`.stage` 必须等于它。模板里的 1280×720 只是默认画布。文件名不影响分辨率。`--width` / `--height` 只改视口，不会把舞台放大。
3. 运动只能来自 CSS/WAAPI（`fill: both`，禁 `infinite`）、`reelDraw(t)`、`reelSeek(t)`。口播走 srt；进度条走 `gbar.json` + `REEL.offset`（要么不用），不要手画，不要 `REEL.chapters`。
4. 禁 `Date.now()` / `performance.now()` / 无时钟 rAF。rAF 只读 `window.__reelTime`。
5. 系统字体；不要外链字体 / `<video>` / 随机数当主运动。
6. 不要把技能目录（含 `examples/`、`mechanics/`）、`scratch/` 当输出路径。产物写 `$PWD/reel-out/`。

样例只抄契约：[examples/contract.html](examples/contract.html)。不要抄它的样子。
现代成片视觉与模板预置：[presets/README.md](presets/README.md)（含 `modern-launch` 设计令牌、缓动库、产品发布/科普全片模板与 16:9 / 3:4 封面模板）。

**某种运动不知道怎么写才 seekable**：[mechanics/INDEX.md](mechanics/INDEX.md) 有 26 个可精确 seek 的特效参考实现（优先看前 7 个现代视频首选机制；后 19 个传统/特定题材机制按需选用）。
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

同一 `t` 截两次应一样。改 HTML，不要手调 PNG。

## 路由

- 默认本技能；流程/架构讲解做成会动的片。
- 某种运动不知道怎么写才 seekable → [mechanics/INDEX.md](mechanics/INDEX.md)；不确定写法会不会坏先看 `mechanics/_shared/anti-patterns/`。
- 只要一张静态流程图/架构图：不要用本技能出 MP4。
- 数学证明逐步变换：Manim。
- 写实 / 人物 / 电影感：拒绝。
