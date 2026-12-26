#!/usr/bin/env node
/**
 * 啸月 · Howl（howl-reel）单文件离线 60fps 预览页打包器
 *
 * 将一个或多个可 seek(t) 的场景 HTML 连同 runtime/seek.js、runtime/kit.js、
 * 同目录字幕 (.srt / .timeline.json) 与章节进度条 (gbar.json) 一并内联打包成
 * 单个零依赖 preview.html——双击 file:// 或发给任何人用浏览器即可直接 60fps 播放审片。
 *
 * 用法：
 *   node tools/pack-preview.mjs reel-out/scene.html [--out reel-out/preview.html] [--title "审片标题"]
 *   node tools/pack-preview.mjs reel-out/part-01.html reel-out/part-02.html --out reel-out/preview.html
 *   node tools/pack-preview.mjs --dir reel-out [--out reel-out/preview.html]
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { injectSidecarJs, loadAudioForHtml, loadBeatsForHtml, loadCuesForHtml, loadGbarForHtml } from "./captions.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_AUTO_AUDIO_BYTES = 12 * 1024 * 1024;

function parseArgs(argv) {
  const args = {
    inputs: [],
    dir: null,
    out: null,
    audio: null,
    noAudio: false,
    sequence: false,
    title: "啸月 · Howl — 60fps 离线预览审片",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dir" && argv[i + 1]) args.dir = argv[++i];
    else if (a.startsWith("--dir=")) args.dir = a.slice("--dir=".length);
    else if ((a === "--out" || a === "-o") && argv[i + 1]) args.out = argv[++i];
    else if (a.startsWith("--out=")) args.out = a.slice("--out=".length);
    else if (a === "--audio" && argv[i + 1]) args.audio = argv[++i];
    else if (a.startsWith("--audio=")) args.audio = a.slice("--audio=".length);
    else if (a === "--no-audio") args.noAudio = true;
    else if (a === "--sequence") args.sequence = true;
    else if (a === "--title" && argv[i + 1]) args.title = argv[++i];
    else if (a.startsWith("--title=")) args.title = a.slice("--title=".length);
    else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node tools/pack-preview.mjs [scene1.html ...] [--dir reel-out] [--out reel-out/preview.html] [--audio bgm.mp3 | --no-audio] [--sequence] [--title TITLE]"
      );
      process.exit(0);
    } else if (!a.startsWith("-")) {
      args.inputs.push(a);
    }
  }
  return args;
}

function audioMime(p) {
  return (
    {
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".flac": "audio/flac",
    }[extname(p).toLowerCase()] || "application/octet-stream"
  );
}

function isPreviewBundle(abs) {
  if (basename(abs).toLowerCase() === "preview.html") return true;
  try {
    return readFileSync(abs, "utf8").slice(0, 160).includes("howl-reel-preview-bundle");
  } catch {
    return false;
  }
}

function discoverInDir(dirAbs) {
  const found = [];
  if (!existsSync(dirAbs)) return found;
  for (const name of readdirSync(dirAbs).sort()) {
    if (name.startsWith(".")) continue;
    const full = join(dirAbs, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isFile() && name.endsWith(".html") && !isPreviewBundle(full)) {
      found.push(full);
    } else if (st.isDirectory()) {
      for (const sub of readdirSync(full).sort()) {
        if (sub.startsWith(".") || !sub.endsWith(".html")) continue;
        const subFull = join(full, sub);
        if (!isPreviewBundle(subFull)) found.push(subFull);
      }
    }
  }
  return found;
}

function htmlOffset(html) {
  const m = String(html).match(/\boffset\s*:\s*(-?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

function htmlTitle(html, fallback) {
  const m = String(html).match(/<title[^>]*>([^<]+)<\/title>/i);
  const t = m ? m[1].trim() : "";
  return t ? `${fallback} · ${t}` : fallback;
}

function escapeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildRuntimeInjectedHtml(absPath, seekJs, kitJs) {
  const raw = readFileSync(absPath, "utf8");
  const loaded = loadCuesForHtml(absPath, htmlOffset(raw));
  if (loaded.error) console.error("[reel] " + loaded.error);
  const gbar = loadGbarForHtml(absPath);
  const beats = loadBeatsForHtml(absPath);
  const cap = injectSidecarJs(loaded.cues, gbar, beats);
  const tag = "<script>\n" + cap + seekJs + "\n" + kitJs + "\n</script>\n";
  const html = /<\/body>/i.test(raw) ? raw.replace(/<\/body>/i, () => tag + "</body>") : raw + tag;
  return { html, beats };
}

function buildPlayerHtml(title, bundlePayload) {
  const safeJson = escapeJsonForScript(bundlePayload);
  const safeTitle = escapeHtml(title);
  return `<!-- howl-reel-preview-bundle -->
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
  :root {
    --bg: #000000;
    --surface: #0b0d12;
    --surface-2: #12161f;
    --border: rgba(255, 255, 255, 0.10);
    --border-strong: rgba(255, 255, 255, 0.18);
    --fg: #f5f5f7;
    --muted: rgba(245, 245, 247, 0.56);
    --accent: #2fd496;
    --cyan: #67e8f9;
    --font-sans: "SF Pro Display", "PingFang SC", "Segoe UI", "Microsoft YaHei UI", "Noto Sans CJK SC", system-ui, sans-serif;
    --font-mono: "SF Mono", "Cascadia Mono", "Consolas", "Noto Sans Mono", "Liberation Mono", monospace;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: var(--bg); color: var(--fg);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .app { display: flex; flex-direction: column; width: 100vw; height: 100vh; background: #000000; }
  .topbar {
    height: 54px; flex: 0 0 54px; padding: 0 18px;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    background: rgba(11, 13, 18, 0.94); border-bottom: 1px solid var(--border); z-index: 20;
  }
  .brand { display: flex; align-items: center; gap: 9px; flex-shrink: 0; }
  .brand-title { font-size: 14.5px; font-weight: 700; letter-spacing: -0.01em; }
  .brand-tag {
    font-family: var(--font-mono); font-size: 10.5px; font-weight: 600;
    color: var(--accent); background: rgba(47, 212, 150, 0.12);
    border: 1px solid rgba(47, 212, 150, 0.28);
    padding: 2px 7px; border-radius: 999px;
  }
  .selector-wrap {
    display: flex; align-items: center; gap: 8px;
    flex: 1 1 auto; max-width: 580px; min-width: 160px;
  }
  .scene-select {
    flex: 1 1 auto; min-width: 0; height: 34px; padding: 0 12px; border-radius: 8px;
    background: var(--surface-2); color: var(--fg); border: 1px solid var(--border-strong);
    font-family: var(--font-sans); font-size: 13px; font-weight: 500; outline: none; cursor: pointer;
  }
  .scene-select:focus { border-color: var(--cyan); }
  .scene-select option { background: #12161f; color: #f5f5f7; }
  .scene-pill {
    flex: 1 1 auto; min-width: 0; height: 34px; padding: 0 12px; border-radius: 8px;
    display: flex; align-items: center; background: rgba(255, 255, 255, 0.04);
    border: 1px solid var(--border); font-size: 13px; color: var(--fg);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .top-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .btn {
    height: 32px; padding: 0 11px; border-radius: 8px;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    background: var(--surface-2); color: var(--fg); border: 1px solid var(--border);
    font-family: var(--font-sans); font-size: 12.5px; font-weight: 600;
    cursor: pointer; white-space: nowrap; transition: border-color 120ms ease, background 120ms ease;
  }
  .btn:hover { background: #1b2130; border-color: var(--border-strong); }
  .btn-icon { width: 32px; padding: 0; }
  .btn-primary { background: var(--accent); color: #04130c; border-color: transparent; }
  .btn-primary:hover { background: #4be3aa; border-color: transparent; }
  .btn-active { border-color: rgba(103, 232, 249, 0.55); color: var(--cyan); }

  .viewport {
    flex: 1 1 auto; position: relative; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    padding: 18px 22px; background: #000000;
  }
  .frame-shell {
    position: relative; overflow: hidden; border-radius: 10px;
    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 255, 255, 0.10);
    background: #000000; flex-shrink: 0;
  }
  .stage-iframe {
    position: absolute; left: 0; top: 0; border: 0;
    transform-origin: 0 0; display: block; background: #000000;
  }
  .overlay-status {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    background: rgba(0, 0, 0, 0.82); color: var(--muted); font-size: 13px; letter-spacing: 0.03em;
    z-index: 5; pointer-events: none; opacity: 0; transition: opacity 150ms ease;
  }
  .overlay-status.show { opacity: 1; }

  .controls {
    height: 62px; flex: 0 0 62px; padding: 0 18px;
    display: flex; align-items: center; gap: 10px;
    background: rgba(11, 13, 18, 0.96); border-top: 1px solid var(--border); z-index: 20;
  }
  .time-readout {
    font-family: var(--font-mono); font-size: 12.5px; font-weight: 600;
    font-variant-numeric: tabular-nums; color: var(--fg); min-width: 132px; text-align: center;
  }
  .time-readout span { color: var(--muted); }
  .scrubber {
    flex: 1 1 auto; appearance: none; -webkit-appearance: none;
    height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.14);
    outline: none; cursor: pointer;
  }
  .scrubber::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none; width: 14px; height: 14px; border-radius: 50%;
    background: var(--accent); border: 2px solid #04130c;
    box-shadow: 0 0 0 2px rgba(47, 212, 150, 0.35); cursor: pointer;
  }
  .scrubber::-moz-range-thumb {
    width: 14px; height: 14px; border-radius: 50%;
    background: var(--accent); border: 2px solid #04130c; cursor: pointer;
  }
  .meta-pill {
    font-family: var(--font-mono); font-size: 11.5px; color: var(--muted);
    background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border);
    padding: 4px 10px; border-radius: 999px; font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  @media (max-width: 820px) {
    .brand-tag, .meta-pill, .hide-sm { display: none; }
    .topbar, .controls { padding: 0 10px; gap: 8px; }
    .viewport { padding: 10px; }
  }
</style>
</head>
<body>
<div class="app" id="appRoot">
  <header class="topbar">
    <div class="brand">
      <svg width="22" height="22" viewBox="36 54 428 396" fill="none" aria-hidden="true">
        <path fill="#dff8ff" d="M233.8 76.2 Q247.5 75.0 253.2 74.8 Q259.0 74.5 271.5 76.0 Q284.0 77.5 300.0 82.5 Q316.0 87.5 334.5 98.0 Q353.0 108.5 364.8 119.2 Q376.5 130.0 387.5 145.0 Q398.5 160.0 403.0 169.0 Q407.5 178.0 411.0 188.0 Q414.5 198.0 417.5 213.5 Q420.5 229.0 420.5 247.0 Q420.5 265.0 417.0 282.5 Q413.5 300.0 406.0 317.0 Q398.5 334.0 391.5 344.5 Q384.5 355.0 373.2 366.8 Q362.0 378.5 347.8 364.8 Q333.5 351.0 333.8 350.2 Q334.0 349.5 338.2 349.2 Q342.5 349.0 335.0 342.0 Q327.5 335.0 324.0 329.0 Q320.5 323.0 333.8 318.2 Q347.0 313.5 349.8 310.8 Q352.5 308.0 351.8 306.2 Q351.0 304.5 327.0 292.0 Q303.0 279.5 303.2 278.2 Q303.5 277.0 296.8 270.2 Q290.0 263.5 284.0 258.5 Q278.0 253.5 272.5 250.5 Q267.0 247.5 253.5 247.5 Q240.0 247.5 225.5 236.0 Q211.0 224.5 209.5 226.5 Q208.0 228.5 204.5 229.5 Q201.0 230.5 199.0 230.0 Q197.0 229.5 195.2 236.8 Q193.5 244.0 201.0 254.5 Q208.5 265.0 211.5 273.0 Q214.5 281.0 213.2 281.2 Q212.0 281.5 199.0 276.0 Q186.0 270.5 184.8 270.8 Q183.5 271.0 183.0 274.0 Q182.5 277.0 184.0 280.0 Q185.5 283.0 197.5 295.0 Q209.5 307.0 213.0 313.5 Q216.5 320.0 217.5 324.0 Q218.5 328.0 218.5 336.5 Q218.5 345.0 217.0 351.0 Q215.5 357.0 219.0 355.5 Q222.5 354.0 220.5 364.0 Q218.5 374.0 218.5 382.5 Q218.5 391.0 221.5 387.5 Q224.5 384.0 225.0 394.5 Q225.5 405.0 227.5 411.5 Q229.5 418.0 232.0 422.5 Q234.5 427.0 233.2 427.2 Q232.0 427.5 228.2 423.8 Q224.5 420.0 220.0 411.5 Q215.5 403.0 214.0 397.5 Q212.5 392.0 213.0 378.5 Q213.5 365.0 209.0 365.0 Q204.5 365.0 208.0 356.5 Q211.5 348.0 212.0 342.0 Q212.5 336.0 211.0 328.5 Q209.5 321.0 205.5 314.0 Q201.5 307.0 192.0 298.0 Q182.5 289.0 179.5 283.0 Q176.5 277.0 177.5 272.5 Q178.5 268.0 181.2 265.8 Q184.0 263.5 185.0 263.5 Q186.0 263.5 187.0 265.5 Q188.0 267.5 189.5 266.0 Q191.0 264.5 192.5 267.0 Q194.0 269.5 195.2 269.2 Q196.5 269.0 192.0 257.5 Q187.5 246.0 188.0 241.0 Q188.5 236.0 191.5 227.0 Q194.5 218.0 197.2 215.2 Q200.0 212.5 201.5 212.5 Q203.0 212.5 222.5 227.0 Q242.0 241.5 253.0 241.0 Q264.0 240.5 272.5 244.0 Q281.0 247.5 293.5 259.0 Q306.0 270.5 309.5 271.5 Q313.0 272.5 312.8 274.8 Q312.5 277.0 313.2 277.8 Q314.0 278.5 321.5 282.0 Q329.0 285.5 332.8 280.2 Q336.5 275.0 341.5 264.5 Q346.5 254.0 350.0 238.5 Q353.5 223.0 353.0 206.5 Q352.5 190.0 349.0 179.0 Q345.5 168.0 337.5 153.5 Q329.5 139.0 320.2 128.8 Q311.0 118.5 298.0 109.0 Q285.0 99.5 273.5 94.5 Q262.0 89.5 248.5 86.5 Q235.0 83.5 217.8 83.2 Q200.5 83.0 210.2 80.2 Q220.0 77.5 233.8 76.2 Z"/>
        <path fill="#dff8ff" d="M84.5 277.0 Q83.5 263.0 87.5 276.5 Q91.5 290.0 95.5 298.5 Q99.5 307.0 105.5 316.0 Q111.5 325.0 119.2 333.2 Q127.0 341.5 135.5 348.0 Q144.0 354.5 152.0 359.0 Q160.0 363.5 172.5 368.0 Q185.0 372.5 194.2 373.8 Q203.5 375.0 203.5 383.0 Q203.5 391.0 204.5 396.0 Q205.5 401.0 210.8 412.8 Q216.0 424.5 205.0 421.5 Q194.0 418.5 180.0 412.0 Q166.0 405.5 152.5 395.5 Q139.0 385.5 129.2 375.2 Q119.5 365.0 112.0 354.0 Q104.5 343.0 98.5 330.0 Q92.5 317.0 89.0 304.0 Q85.5 291.0 84.5 277.0 Z"/>
      </svg>
      <span class="brand-title">啸月 · Howl</span>
      <span class="brand-tag">OFFLINE 60FPS</span>
    </div>

    <div class="selector-wrap" id="selectorWrap">
      <button class="btn btn-icon" id="btnPrevScene" title="上一个场景 ([)">◀</button>
      <select class="scene-select" id="sceneSelect" aria-label="选择预览场景"></select>
      <div class="scene-pill" id="scenePill" hidden></div>
      <button class="btn btn-icon" id="btnNextScene" title="下一个场景 (])">▶</button>
    </div>

    <div class="top-right">
      <span class="meta-pill" id="metaPill">1920×1080 · 60fps</span>
      <button class="btn btn-icon hide-sm" id="btnFs" title="全屏 (F)">⛶</button>
    </div>
  </header>

  <main class="viewport" id="viewport">
    <div class="frame-shell" id="frameShell">
      <iframe class="stage-iframe" id="stageFrame" title="Howl Reel Offline Stage" scrolling="no"></iframe>
      <div class="overlay-status show" id="overlayStatus">正在初始化离线 60fps 场景…</div>
    </div>
  </main>

  <footer class="controls">
    <button class="btn btn-primary" id="btnPlay" style="min-width:68px;">暂停</button>
    <button class="btn btn-icon" id="btnRestart" title="回到开头 (R)">↺</button>
    <button class="btn hide-sm" id="btnPrevFrame" title="退 1 帧 (←)">−1帧</button>
    <button class="btn hide-sm" id="btnNextFrame" title="进 1 帧 (→)">+1帧</button>
    <div class="time-readout" id="timeReadout">00:00.00 <span>/ 00:00.00</span></div>
    <input class="scrubber" id="scrubber" type="range" min="0" max="1" step="0.001" value="0" aria-label="时间轴进度" />
    <button class="btn" id="btnSpeed" title="切换倍速">1.0×</button>
    <button class="btn btn-active" id="btnAudio" hidden title="切换配乐声音 (M)">🔊 BGM</button>
    <button class="btn btn-active hide-sm" id="btnLoop" title="循环播放">循环</button>
  </footer>
  <audio id="bgmAudio" preload="auto"></audio>
</div>

<script type="application/json" id="reelBundle">${safeJson}</script>
<script>
(function () {
  "use strict";
  var BUNDLE = JSON.parse(document.getElementById("reelBundle").textContent || "{}");
  var SCENES = Array.isArray(BUNDLE) ? BUNDLE : (BUNDLE.scenes || []);
  var AUDIOS = Array.isArray(BUNDLE) ? {} : (BUNDLE.audios || {});
  var SEQUENCE = Array.isArray(BUNDLE) ? null : (BUNDLE.sequence || null);

  var viewport = document.getElementById("viewport");
  var frameShell = document.getElementById("frameShell");
  var stageFrame = document.getElementById("stageFrame");
  var overlayStatus = document.getElementById("overlayStatus");
  var sel = document.getElementById("sceneSelect");
  var scenePill = document.getElementById("scenePill");
  var btnPrevScene = document.getElementById("btnPrevScene");
  var btnNextScene = document.getElementById("btnNextScene");
  var btnPlay = document.getElementById("btnPlay");
  var btnRestart = document.getElementById("btnRestart");
  var btnPrevFrame = document.getElementById("btnPrevFrame");
  var btnNextFrame = document.getElementById("btnNextFrame");
  var btnSpeed = document.getElementById("btnSpeed");
  var btnAudio = document.getElementById("btnAudio");
  var btnLoop = document.getElementById("btnLoop");
  var btnFs = document.getElementById("btnFs");
  var bgmAudio = document.getElementById("bgmAudio");
  var timeReadout = document.getElementById("timeReadout");
  var scrubber = document.getElementById("scrubber");
  var metaPill = document.getElementById("metaPill");

  var SPEEDS = [1.0, 1.5, 0.5, 2.0];
  var hasSeq = Boolean(SEQUENCE && Array.isArray(SEQUENCE.parts) && SEQUENCE.parts.length >= 2);
  var state = {
    seqMode: false,
    seqParts: [],
    seqFrames: [],
    seqActive: 0,
    seqLoaded: 0,
    seqSharedAudio: false,
    seqCurrentAudioId: "",
    idx: 0,
    reel: { duration: 12, fps: 60, width: 1920, height: 1080 },
    t: 0,
    playing: true,
    loop: true,
    speedIdx: 0,
    ready: false,
    dragging: false,
    lastRaf: 0,
    hasAudio: false,
    muted: false,
    audioBlocked: false,
    audioOffset: 0
  };

  function getAudioUrl(audioId) {
    if (!audioId) return "";
    return AUDIOS[audioId] || "";
  }

  function updateAudioBtn() {
    btnAudio.hidden = !state.hasAudio;
    if (!state.hasAudio) return;
    if (state.muted) { btnAudio.textContent = "🔇 静音"; btnAudio.classList.remove("btn-active"); }
    else if (state.audioBlocked) { btnAudio.textContent = "🔇 点此开声"; btnAudio.classList.remove("btn-active"); }
    else { btnAudio.textContent = "🔊 BGM"; btnAudio.classList.add("btn-active"); }
  }

  function activeAudioTargetTime() {
    if (state.seqMode && !state.seqSharedAudio && state.seqParts[state.seqActive]) {
      var sp = state.seqParts[state.seqActive];
      var localT = Math.max(0, state.t - sp.offset);
      return Math.max(0, (sp.audioOffset || 0) + localT);
    }
    return Math.max(0, state.audioOffset + state.t);
  }

  function syncAudio(forceSeek) {
    if (!state.hasAudio || !bgmAudio) return;
    var target = activeAudioTargetTime();
    bgmAudio.muted = state.muted;
    bgmAudio.playbackRate = SPEEDS[state.speedIdx];
    if (state.playing && !state.dragging && !state.muted) {
      if (forceSeek || Math.abs((bgmAudio.currentTime || 0) - target) > 0.085) {
        try {
          var maxD = isFinite(bgmAudio.duration) ? bgmAudio.duration : target;
          if (target < maxD) bgmAudio.currentTime = target;
        } catch (_) {}
      }
      if (bgmAudio.paused) {
        var p = bgmAudio.play();
        if (p && typeof p.then === "function") {
          p.then(function () { if (state.audioBlocked) { state.audioBlocked = false; updateAudioBtn(); } })
           .catch(function () { if (!state.audioBlocked) { state.audioBlocked = true; updateAudioBtn(); } });
        }
      }
    } else {
      if (!bgmAudio.paused) bgmAudio.pause();
      if (forceSeek) {
        try {
          var maxD2 = isFinite(bgmAudio.duration) ? bgmAudio.duration : target;
          if (target <= maxD2) bgmAudio.currentTime = target;
        } catch (_) {}
      }
    }
  }

  var navOrder = [];
  if (hasSeq) navOrder.push("__sequence__");
  for (var ni = 0; ni < SCENES.length; ni++) navOrder.push(String(ni));

  if (navOrder.length <= 1) {
    sel.hidden = true;
    btnPrevScene.hidden = true;
    btnNextScene.hidden = true;
    scenePill.hidden = false;
    scenePill.textContent = SCENES[0] ? SCENES[0].label : "空场景包";
  } else {
    if (hasSeq) {
      var optSeq = document.createElement("option");
      optSeq.value = "__sequence__";
      optSeq.textContent = "🎬 整片连播（全 " + SEQUENCE.parts.length + " 段）";
      sel.appendChild(optSeq);
    }
    for (var i = 0; i < SCENES.length; i++) {
      var opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = SCENES[i].label;
      sel.appendChild(opt);
    }
  }

  function fmtTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s.toFixed(2);
  }

  function layoutStage() {
    var padX = window.innerWidth <= 820 ? 20 : 44;
    var padY = window.innerWidth <= 820 ? 20 : 36;
    var availW = Math.max(200, viewport.clientWidth - padX);
    var availH = Math.max(140, viewport.clientHeight - padY);
    var w = state.reel.width || 1920;
    var h = state.reel.height || 1080;
    var scale = Math.min(availW / w, availH / h);
    frameShell.style.width = Math.round(w * scale) + "px";
    frameShell.style.height = Math.round(h * scale) + "px";
    var frames = state.seqMode ? state.seqFrames : [stageFrame];
    for (var fi = 0; fi < frames.length; fi++) {
      var fr = frames[fi];
      if (!fr) continue;
      fr.style.width = w + "px";
      fr.style.height = h + "px";
      fr.style.transform = "scale(" + scale.toFixed(6) + ")";
    }
  }

  function updateHud() {
    var dur = state.reel.duration || 1;
    timeReadout.innerHTML = fmtTime(state.t) + " <span>/ " + fmtTime(dur) + "</span>";
    if (!state.dragging) {
      scrubber.value = (dur > 0 ? Math.min(1, Math.max(0, state.t / dur)) : 0).toFixed(4);
    }
    btnPlay.textContent = state.playing ? "暂停" : "播放";
    if (state.seqMode && state.seqParts.length) {
      var sp = state.seqParts[state.seqActive] || state.seqParts[0];
      var chap = sp.chapter ? " · " + sp.chapter : "";
      metaPill.textContent =
        state.reel.width + "×" + state.reel.height + " · " + state.reel.fps + "fps · 第 " + (state.seqActive + 1) + "/" + state.seqParts.length + " 段" + chap;
    } else {
      metaPill.textContent = state.reel.width + "×" + state.reel.height + " · " + state.reel.fps + "fps";
    }
  }

  function seekIframe(iframeEl, localT) {
    if (!iframeEl || !iframeEl.contentWindow) return;
    try {
      if (typeof iframeEl.contentWindow.__reelSeek === "function") {
        iframeEl.contentWindow.__reelSeek(localT);
      } else {
        iframeEl.contentWindow.postMessage({ type: "reel:seek", t: localT }, "*");
      }
    } catch (e) {
      try { iframeEl.contentWindow.postMessage({ type: "reel:seek", t: localT }, "*"); } catch (_) {}
    }
  }

  function switchSeqPartAudio(partIdx, localT) {
    var sp = state.seqParts[partIdx];
    if (!sp) return;
    var url = getAudioUrl(sp.audioId);
    if (state.seqCurrentAudioId !== (sp.audioId || "")) {
      state.seqCurrentAudioId = sp.audioId || "";
      try { bgmAudio.pause(); } catch (_) {}
      if (url) {
        state.hasAudio = true;
        state.audioOffset = sp.audioOffset || 0;
        bgmAudio.src = url;
      } else {
        state.hasAudio = false;
        bgmAudio.removeAttribute("src");
        try { bgmAudio.load(); } catch (_) {}
      }
      updateAudioBtn();
    }
    if (state.hasAudio) syncAudio(true);
  }

  function seekTo(t) {
    var dur = state.reel.duration || 1;
    state.t = Math.max(0, Math.min(dur, t));
    if (state.ready) {
      if (state.seqMode) {
        var k = state.seqParts.length - 1;
        for (var i = 0; i < state.seqParts.length; i++) {
          var p = state.seqParts[i];
          if (state.t < p.offset + p.duration || i === state.seqParts.length - 1) { k = i; break; }
        }
        var activePart = state.seqParts[k];
        var localT = Math.max(0, Math.min(activePart.duration, state.t - activePart.offset));
        // 先 seek 目标帧再瞬切 visibility，实现 0ms 无黑闪段间衔接
        seekIframe(state.seqFrames[k], localT);
        if (k !== state.seqActive) {
          for (var j = 0; j < state.seqFrames.length; j++) {
            state.seqFrames[j].style.visibility = j === k ? "visible" : "hidden";
            state.seqFrames[j].style.zIndex = j === k ? "2" : "1";
          }
          state.seqActive = k;
          if (!state.seqSharedAudio) switchSeqPartAudio(k, localT);
        }
      } else {
        seekIframe(stageFrame, state.t);
      }
    }
    updateHud();
  }

  function setStatus(msg) {
    overlayStatus.textContent = msg || "";
    overlayStatus.classList.toggle("show", Boolean(msg));
  }

  function clearSeqFrames() {
    for (var i = 0; i < state.seqFrames.length; i++) {
      try { state.seqFrames[i].remove(); } catch (_) {}
    }
    state.seqFrames = [];
    state.seqParts = [];
    state.seqLoaded = 0;
    state.seqActive = 0;
    state.seqCurrentAudioId = "";
  }

  function loadSequence() {
    if (!hasSeq) { loadIndex(0); return; }
    clearSeqFrames();
    state.seqMode = true;
    state.ready = false;
    state.t = 0;
    state.seqSharedAudio = Boolean(SEQUENCE.sharedAudio && SEQUENCE.masterAudioId);
    if (!sel.hidden) sel.value = "__sequence__";
    stageFrame.style.visibility = "hidden";
    stageFrame.style.zIndex = "0";
    stageFrame.srcdoc = "";

    try { bgmAudio.pause(); } catch (_) {}
    state.audioBlocked = false;
    state.audioOffset = 0;
    if (state.seqSharedAudio) {
      var mUrl = getAudioUrl(SEQUENCE.masterAudioId);
      state.hasAudio = Boolean(mUrl);
      if (mUrl) bgmAudio.src = mUrl;
      else { bgmAudio.removeAttribute("src"); try { bgmAudio.load(); } catch (_) {} }
    } else {
      state.hasAudio = false;
      bgmAudio.removeAttribute("src");
      try { bgmAudio.load(); } catch (_) {}
    }
    updateAudioBtn();
    setStatus("正在预加载全片 " + SEQUENCE.parts.length + " 段（无缝连播模式）…");

    for (var i = 0; i < SEQUENCE.parts.length; i++) {
      var sp = SEQUENCE.parts[i];
      var sc = SCENES[sp.idx];
      var fr = document.createElement("iframe");
      fr.className = "stage-iframe";
      fr.title = "Howl Reel Part " + (i + 1);
      fr.setAttribute("scrolling", "no");
      fr.style.visibility = i === 0 ? "visible" : "hidden";
      fr.style.zIndex = i === 0 ? "2" : "1";
      frameShell.insertBefore(fr, overlayStatus);
      state.seqFrames.push(fr);
      state.seqParts.push({
        idx: sp.idx,
        id: sp.id,
        chapter: sp.chapter || sc.name,
        duration: 1,
        offset: 0,
        fps: 60,
        width: 1920,
        height: 1080,
        ready: false,
        audioId: sc.audioId || "",
        audioOffset: Number(sc.audioOffset) || 0
      });
      fr.srcdoc = sc.html;
    }
  }

  function loadIndex(i) {
    if (!SCENES.length) { setStatus("未打包任何场景"); return; }
    clearSeqFrames();
    state.seqMode = false;
    state.idx = (i + SCENES.length) % SCENES.length;
    state.ready = false;
    state.t = 0;
    if (!sel.hidden) sel.value = String(state.idx);
    stageFrame.style.visibility = "visible";
    stageFrame.style.zIndex = "2";
    var cur = SCENES[state.idx];
    var aUrl = cur.audioDataUrl || getAudioUrl(cur.audioId);
    state.hasAudio = Boolean(aUrl);
    state.audioBlocked = false;
    state.audioOffset = Number(cur.audioOffset) || 0;
    try { bgmAudio.pause(); } catch (_) {}
    if (aUrl) { bgmAudio.src = aUrl; }
    else { bgmAudio.removeAttribute("src"); try { bgmAudio.load(); } catch (_) {} }
    updateAudioBtn();
    setStatus("正在加载 " + cur.name + " …");
    stageFrame.srcdoc = cur.html;
  }

  function loadNav(val) {
    if (val === "__sequence__") loadSequence();
    else loadIndex(Number(val) || 0);
  }

  function stepNav(delta) {
    if (navOrder.length <= 1) return;
    var curVal = state.seqMode ? "__sequence__" : String(state.idx);
    var pos = Math.max(0, navOrder.indexOf(curVal));
    var nextVal = navOrder[(pos + delta + navOrder.length) % navOrder.length];
    loadNav(nextVal);
  }

  window.addEventListener("message", function (ev) {
    var d = ev.data;
    if (!d || d.type !== "reel:ready") return;
    var r = d.reel || {};
    if (state.seqMode) {
      var matched = -1;
      for (var i = 0; i < state.seqFrames.length; i++) {
        if (state.seqFrames[i] && ev.source === state.seqFrames[i].contentWindow) { matched = i; break; }
      }
      if (matched < 0) return;
      var sp = state.seqParts[matched];
      sp.duration = Number(r.duration) > 0 ? Number(r.duration) : 1;
      sp.fps = Number(r.fps) > 0 ? Number(r.fps) : 60;
      sp.width = Number(r.width) > 0 ? Number(r.width) : 1920;
      sp.height = Number(r.height) > 0 ? Number(r.height) : 1080;
      if (!sp.ready) { sp.ready = true; state.seqLoaded++; }
      setStatus("正在预加载全片 " + state.seqLoaded + "/" + state.seqParts.length + " 段…");
      if (state.seqLoaded < state.seqParts.length) return;
      var total = 0;
      for (var j = 0; j < state.seqParts.length; j++) {
        state.seqParts[j].offset = total;
        total += state.seqParts[j].duration;
        seekIframe(state.seqFrames[j], 0);
      }
      state.reel = {
        duration: total > 0 ? total : 1,
        fps: state.seqParts[0].fps || 60,
        width: state.seqParts[0].width || 1920,
        height: state.seqParts[0].height || 1080
      };
      state.seqActive = 0;
      state.ready = true;
      state.t = 0;
      state.playing = state.reel.duration > 1.05;
      state.lastRaf = performance.now();
      layoutStage();
      setStatus("");
      if (!state.seqSharedAudio) switchSeqPartAudio(0, 0);
      seekTo(0);
      syncAudio(true);
      return;
    }

    if (ev.source !== stageFrame.contentWindow) return;
    state.reel = {
      duration: Number(r.duration) > 0 ? Number(r.duration) : 1,
      fps: Number(r.fps) > 0 ? Number(r.fps) : 60,
      width: Number(r.width) > 0 ? Number(r.width) : 1280,
      height: Number(r.height) > 0 ? Number(r.height) : 720
    };
    state.ready = true;
    state.t = 0;
    state.playing = state.reel.duration > 1.05;
    state.lastRaf = performance.now();
    layoutStage();
    setStatus("");
    seekTo(0);
    syncAudio(true);
  });

  function tick(now) {
    if (state.ready && state.playing && !state.dragging) {
      var dur = state.reel.duration || 1;
      var audioDriving = state.hasAudio && !state.muted && !state.audioBlocked && !bgmAudio.paused && !bgmAudio.ended && bgmAudio.readyState >= 2;
      if (audioDriving) {
        var nextT;
        if (state.seqMode && !state.seqSharedAudio && state.seqParts[state.seqActive]) {
          var sp = state.seqParts[state.seqActive];
          nextT = sp.offset + Math.max(0, bgmAudio.currentTime - (sp.audioOffset || 0));
        } else {
          nextT = Math.max(0, bgmAudio.currentTime - state.audioOffset);
        }
        if (nextT >= dur - 0.015) {
          if (state.loop) {
            nextT = 0;
            if (state.seqMode && !state.seqSharedAudio) {
              seekTo(0);
              switchSeqPartAudio(0, 0);
            } else {
              try { bgmAudio.currentTime = Math.max(0, state.audioOffset); bgmAudio.play(); } catch (_) {}
              seekTo(0);
            }
          } else {
            nextT = dur;
            state.playing = false;
            try { bgmAudio.pause(); } catch (_) {}
            seekTo(nextT);
          }
        } else {
          seekTo(nextT);
        }
      } else {
        var dt = Math.min(0.1, Math.max(0, (now - state.lastRaf) / 1000)) * SPEEDS[state.speedIdx];
        var nextF = state.t + dt;
        var looped = false;
        if (nextF >= dur) {
          if (state.loop) { nextF = nextF % dur; looped = true; }
          else { nextF = dur; state.playing = false; }
        }
        seekTo(nextF);
        if (looped || !state.playing) syncAudio(true);
      }
    }
    state.lastRaf = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(function (now) { state.lastRaf = now; requestAnimationFrame(tick); });

  sel.addEventListener("change", function () { loadNav(sel.value); });
  btnPrevScene.addEventListener("click", function () { stepNav(-1); });
  btnNextScene.addEventListener("click", function () { stepNav(1); });
  btnPlay.addEventListener("click", function () {
    if (!state.ready) return;
    if (!state.playing && state.t >= (state.reel.duration || 1) - 0.02) seekTo(0);
    state.playing = !state.playing;
    state.lastRaf = performance.now();
    updateHud();
    syncAudio(true);
  });
  btnRestart.addEventListener("click", function () {
    if (!state.ready) return;
    state.playing = state.reel.duration > 1.05;
    state.lastRaf = performance.now();
    seekTo(0);
    syncAudio(true);
  });
  btnPrevFrame.addEventListener("click", function () {
    state.playing = false;
    seekTo(state.t - 1 / (state.reel.fps || 60));
    syncAudio(true);
  });
  btnNextFrame.addEventListener("click", function () {
    state.playing = false;
    seekTo(state.t + 1 / (state.reel.fps || 60));
    syncAudio(true);
  });
  btnSpeed.addEventListener("click", function () {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    btnSpeed.textContent = SPEEDS[state.speedIdx].toFixed(1) + "×";
    syncAudio(false);
  });
  btnAudio.addEventListener("click", function () {
    if (state.audioBlocked) { state.muted = false; state.audioBlocked = false; }
    else { state.muted = !state.muted; }
    updateAudioBtn();
    syncAudio(true);
  });
  btnLoop.addEventListener("click", function () {
    state.loop = !state.loop;
    btnLoop.classList.toggle("btn-active", state.loop);
  });
  btnFs.addEventListener("click", function () {
    var el = document.getElementById("appRoot");
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen();
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  });
  scrubber.addEventListener("pointerdown", function () { state.dragging = true; syncAudio(false); });
  scrubber.addEventListener("input", function () {
    seekTo(Number(scrubber.value) * (state.reel.duration || 1));
  });
  window.addEventListener("pointerup", function () {
    if (state.dragging) { state.dragging = false; state.lastRaf = performance.now(); syncAudio(true); }
  });
  window.addEventListener("resize", layoutStage);
  if (window.ResizeObserver) new ResizeObserver(layoutStage).observe(viewport);
  window.addEventListener("keydown", function (e) {
    if (e.target && (e.target.tagName === "SELECT" || e.target.tagName === "INPUT")) return;
    if (e.code === "Space") { e.preventDefault(); btnPlay.click(); }
    else if (e.key === "r" || e.key === "R") { btnRestart.click(); }
    else if (e.key === "m" || e.key === "M") { if (state.hasAudio) btnAudio.click(); }
    else if (e.code === "ArrowLeft") {
      e.preventDefault(); state.playing = false;
      seekTo(state.t - (e.shiftKey ? 0.5 : 1 / (state.reel.fps || 60)));
      syncAudio(true);
    } else if (e.code === "ArrowRight") {
      e.preventDefault(); state.playing = false;
      seekTo(state.t + (e.shiftKey ? 0.5 : 1 / (state.reel.fps || 60)));
      syncAudio(true);
    } else if (e.key === "[") { stepNav(-1); }
    else if (e.key === "]") { stepNav(1); }
    else if (e.key === "f" || e.key === "F") { btnFs.click(); }
  });

  var qScene = "";
  try { qScene = new URLSearchParams(location.search).get("scene") || ""; } catch (_) {}
  if (qScene) {
    if (qScene === "__sequence__" && hasSeq) { loadSequence(); }
    else {
      var startIdx = 0;
      for (var k = 0; k < SCENES.length; k++) {
        if (SCENES[k].name === qScene) { startIdx = k; break; }
      }
      loadIndex(startIdx);
    }
  } else if (hasSeq) {
    loadSequence();
  } else {
    loadIndex(0);
  }
})();
</script>
</body>
</html>
`;
}

const args = parseArgs(process.argv.slice(2));
const resolvedInputs = [];
for (const p of args.inputs) {
  const abs = resolve(p);
  if (!existsSync(abs)) {
    console.error("[reel] input not found: " + abs);
    process.exit(1);
  }
  if (statSync(abs).isDirectory()) {
    resolvedInputs.push(...discoverInDir(abs));
  } else if (!isPreviewBundle(abs)) {
    resolvedInputs.push(abs);
  }
}
if (args.dir) {
  resolvedInputs.push(...discoverInDir(resolve(args.dir)));
}

// Deduplicate while preserving order
const seen = new Set();
const uniqueInputs = resolvedInputs.filter((p) => {
  const key = p.toLowerCase();
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

if (!uniqueInputs.length) {
  console.error("[reel] no scene HTML files found. Pass scene.html or --dir reel-out");
  process.exit(1);
}

const baseDir = args.dir ? resolve(args.dir) : dirname(uniqueInputs[0]);
const outPath = resolve(args.out || join(baseDir, "preview.html"));
mkdirSync(dirname(outPath), { recursive: true });

const seekJs = readFileSync(join(ROOT, "runtime", "seek.js"), "utf8");
const kitJs = readFileSync(join(ROOT, "runtime", "kit.js"), "utf8");

const explicitAudio = args.audio ? resolve(args.audio) : null;
if (explicitAudio && !existsSync(explicitAudio)) {
  console.error("[reel] audio not found: " + explicitAudio);
  process.exit(1);
}
const audioIdByPath = new Map();
const audiosPool = {};
let audioSeq = 0;
function registerAudioFile(absAudio) {
  if (!absAudio || !existsSync(absAudio)) return "";
  const norm = resolve(absAudio);
  if (audioIdByPath.has(norm)) return audioIdByPath.get(norm);
  const sz = statSync(norm).size;
  if (!explicitAudio && sz > MAX_AUTO_AUDIO_BYTES) {
    console.error(
      `[reel] skip auto-embedding large audio (${(sz / 1024 / 1024).toFixed(1)} MB > 12 MB): ${basename(norm)} (pass --audio explicitly or use panel.mjs)`
    );
    audioIdByPath.set(norm, "");
    return "";
  }
  const id = "a" + (++audioSeq);
  audiosPool[id] = `data:${audioMime(norm)};base64,${readFileSync(norm).toString("base64")}`;
  audioIdByPath.set(norm, id);
  return id;
}

const bundleItems = uniqueInputs.map((abs) => {
  const rel = relative(baseDir, abs).replace(/\\/g, "/");
  const name = rel && !rel.startsWith("..") ? rel : basename(abs);
  const raw = readFileSync(abs, "utf8");
  const built = buildRuntimeInjectedHtml(abs, seekJs, kitJs);
  const audioFile = args.noAudio ? null : (explicitAudio || loadAudioForHtml(abs, built.beats));
  const audioId = registerAudioFile(audioFile);
  return {
    name,
    label: htmlTitle(raw, name),
    html: built.html,
    audioId,
    audioOffset: (built.beats && built.beats.data && Number(built.beats.data.startOffset)) || 0,
  };
});

// 自动识别 parts.json（或 --sequence）以开启「整片无缝连播」
let sequence = null;
const partsJsonPath = join(baseDir, "parts.json");
if (existsSync(partsJsonPath)) {
  try {
    const cfg = JSON.parse(readFileSync(partsJsonPath, "utf8"));
    const cfgParts = Array.isArray(cfg.parts) ? cfg.parts : [];
    const matched = [];
    for (const p of cfgParts) {
      if (!p || !p.id) continue;
      const pid = String(p.id).replace(/\.html$/i, "");
      const idx = bundleItems.findIndex(
        (it) =>
          it.name === pid + ".html" ||
          it.name === pid + "/" + pid + ".html" ||
          basename(it.name) === pid + ".html"
      );
      if (idx >= 0) matched.push({ idx, id: pid, chapter: p.chapter || pid });
    }
    if (matched.length >= 2) {
      let masterAudioId = "";
      let sharedAudio = false;
      if (!args.noAudio) {
        if (explicitAudio) {
          masterAudioId = registerAudioFile(explicitAudio);
          sharedAudio = Boolean(masterAudioId);
        } else if (cfg.audio && existsSync(resolve(baseDir, cfg.audio))) {
          masterAudioId = registerAudioFile(resolve(baseDir, cfg.audio));
          sharedAudio = Boolean(masterAudioId);
        } else {
          const ids = new Set(matched.map((m) => bundleItems[m.idx].audioId).filter(Boolean));
          if (ids.size === 1) {
            masterAudioId = Array.from(ids)[0];
            sharedAudio = true;
          }
        }
      }
      sequence = {
        title: cfg.title || args.title,
        parts: matched,
        masterAudioId,
        sharedAudio,
      };
    }
  } catch (e) {
    console.error("[reel] ignore invalid parts.json: " + (e.message || e));
  }
}
if (!sequence && args.sequence && bundleItems.length >= 2) {
  const matched = bundleItems.map((it, idx) => ({
    idx,
    id: basename(it.name).replace(/\.html$/i, ""),
    chapter: it.label,
  }));
  const ids = new Set(bundleItems.map((it) => it.audioId).filter(Boolean));
  const masterAudioId = !args.noAudio && ids.size === 1 ? Array.from(ids)[0] : "";
  sequence = {
    title: args.title,
    parts: matched,
    masterAudioId,
    sharedAudio: Boolean(masterAudioId),
  };
}

const outHtml = buildPlayerHtml(args.title, {
  scenes: bundleItems,
  audios: audiosPool,
  sequence,
});
writeFileSync(outPath, outHtml, "utf8");

console.log(
  JSON.stringify({
    ok: true,
    out: outPath,
    count: bundleItems.length,
    sequence: sequence ? sequence.parts.map((p) => p.id) : null,
    sharedMasterAudio: Boolean(sequence && sequence.sharedAudio),
    scenes: bundleItems.map((x) => x.name),
    withAudio: bundleItems.filter((x) => Boolean(x.audioId)).length,
    bytes: Buffer.byteLength(outHtml, "utf8"),
  })
);
