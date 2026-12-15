# 公共口播与配音流程（Voiceover Module）

> **何时加载**：**仅当本片需要配音 / 口播 / 旁白时阅读**（无论是科普讲解片、带旁白的宣传片还是产品演示）。纯视觉 / 仅配 BGM 无口播的片子直接跳过本文件。

---

## 铁律：先音频后画面

有配音时必须严格按以下顺序执行，**禁止按「字数 ÷ 语速」估算时长先画 HTML 再套 TTS**：

```text
确认口吻与台词稿 → 冻结台词 → TTS 合成 → ffprobe 量时长 → 排 part-NN.timeline.json → subs.mjs 出 part-NN.srt → 再画 HTML
```

- 冻结后再改任意一句，从那句起按后续全片重建估工作量，不要按「只改一句」估。
- 环境里没有可用 TTS 工具时：直接问用户要音频或合成命令，或确认改为无配音，**不要默默估时**。

---

## 1. 台词稿与口吻确认

- 写第一句前**必须跟用户确认口吻**（例如科普片的「科普 / 娱乐 / 记录」，或宣传片的「克制宣言 / 轻快介绍」；具体写作规范见对应片型 Profile）。
- 产物约定：台词稿写进 `reel-out/knowledge/script-part-NN.md`（或 Edge TTS 纯文本 `reel-out/script-part-NN.txt`，一行一句，`#` 开头为注释）。
- **单源一致**：TTS 合成文本、字幕 `.srt`、台词稿必须是同一句。

---

## 2. TTS 合成与时间轴实测

- 没有百炼 Key 时可用 `python3 tools/tts-edge.py`（Edge TTS，`pip install edge-tts`）：
  - 读取 `reel-out/script-part-NN.txt`，产物契约完全相同（`part-NN.voice.wav` + `part-NN.timeline.json`），后续 `subs.mjs` / `captions.mjs` / `capture.mjs` 一行不用改。
  - 留白用 `--lead` / `--gap` / `--tail` 调；改稿加 `--reuse`，按内容哈希只重合成改过的句子。
- **降级必须显眼**：某句换音色或合成失败，不能只在 stderr 打一行就算成功——文件名要标出、结束汇总「本次 N 句降级」、必要时非零退出。
- **句间固定间隙**：全片使用同一固定句间间隙。
- **时长契约**：`part-NN.timeline.json` 为该段本地时间轴（`t` 从 `0` 起）；页面 `window.REEL.duration` 严格抄该段 `timeline.json` 的 `duration`（末句留白已含在里面，不要再另加 `0.4` 秒）。
- 时长不限；拆不拆段、在哪拆由导演判断并记录在索引文件（`knowledge.md` / `brief.md`）中。

---

## 3. 字幕 Sidecar（不要写进 HTML）

在生成该段 MP4 **之前**，用 `subs.mjs` 从实测时间轴生成该段字幕：

```bash
node tools/subs.mjs reel-out/part-01.timeline.json --out reel-out/part-01.srt
```

- 字幕由面板和截帧读取 `part-NN.srt`（或 `.timeline.json` / `captions.srt` / `timeline.json`）注入 `kit`，预览即成片；不要把字幕写进 HTML，也不要另用 `libass` 烧第二套字。
- 没有该段 `part-NN.srt` 时，**禁止拿全片 `captions.srt` 充数**（时基不同，后段会显示前段台词）。
- 改词只改 sidecar → 面板复核 → 重导该段即可。

### 字幕位置与可读性变量

- 默认贴 `#gbar` 上方一行、无底；无进度条时底边距默认 `40px`；需自定义位置用 `--reel-caption-bottom`。
- 未设 `--reel-caption-size` 时字号按画面高度同比：720 高为 `20px`，1080 高为 `30px`；颜色用 `--reel-caption-fg`。
- 底色/圆角/内边距默认关闭，确实需要托底时才设 `--reel-caption-bg` / `--reel-caption-radius` / `--reel-caption-pad`。
- **竖屏（9:16）平台避让**：抖音/TikTok 下方信息区约占画面 20%，将 `--reel-caption-bottom` 放到 `380–520px`（约画面高度 20–27%），并写进索引文档，不要每段重猜。
- **长句防裁切**：42px 字号在 1080 宽约 22 字/行，30px 约 31 字/行；字幕盒默认只给 `2.07` 行，超出会被 `max-height` 静默裁掉。口播单句尽量压到 `≤ 40` 字，实在切不动再把 `--reel-caption-maxlines` 调到 `3`。

---

## 4. 画面时刻绑定 `reel.cue(n, d)`

有配音时，**画面里的时刻不要写死秒数**，统一写成第 `n` 句起点 + 偏移（1-based，由 sidecar 注入，与字幕同源）：

```js
window.reelDraw = function (t) {
  var R = (typeof reel !== "undefined" && reel) ? reel : FALLBACK;
  var T = { pill: R.cue(2), name: R.cue(2, 2.2), doc: R.cue(3), end: R.cue(4) };
  // 需要句内比例可用 R.line(3) 拿 [a, b]
};
```

- 改词、改间隙或换语速重跑 TTS 后，用 `reel.cue` 的页面自动对齐；历史写死秒数的旧页面可用 `python3 tools/retime-html.py` 重映射。
- **句间隙是空洞，不是虚无**：TTS 在相邻两句之间留静音，timeline 的 `[t0, t1)` 并不首尾相接。切镜头时，空洞里不要「查找失败 → 回落到第 0 拍」（否则会闪回本段首卡约 0.3s）；要么保持上一拍，要么让区间铺满整条轴。字幕同理，每条持续到下一条开始，末条持续到段尾。验收时取每对相邻句中点 `--at` 抽帧，画面与字幕都应属于前一句。
- 画面按**镜头 / 意群**切换，不必每换一句就换图；换图时口播应已讲到这一层。

---

## 5. 混音与响度交付

- 多段画面 `concat.mjs` 拼接后，用 `mux.mjs` 混音（**不要加 `--burn`**）。
- 配音在此步收成**单声道、48 kHz**，响度归一到 **`-18.7 LUFS`**、真峰值 **`-1.5 dBTP`**。不要把单声道复制成左右双声道后再交付；真立体声素材（如立体声 BGM）才加 `--keep-stereo`。
- 响度、峰值与时长**只认文件实测**：用 `ffmpeg -af ebur128`（或 `ffprobe`）量成片，不要凭浏览器预览听感做 A/B；需给用户对比时导出两个文件让用户下载听。
