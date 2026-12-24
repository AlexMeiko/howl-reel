#!/usr/bin/env node
/**
 * 啸月 · Howl（howl-reel）零依赖 48kHz 立体声 UI/动效拟音与律动合成器
 *
 * 画面驱动声音（无需 ffmpeg 即可纯 JS 输出广播级 48kHz 16-bit 立体声 WAV）：
 *   1. 读取同目录 `sfx.json`（或 `<stem>.sfx.json`），或直接解析 `scene.html` 中的 `window.REEL.sfx`；
 *   2. 按精确毫秒时间轴合成 18 种商业级拟音/转场/交互音效（含物理滤波、立体声摆位、柔和房混响与防削波限幅）；
 *   3. 可选叠加外部自定义 `.wav` 音效片段（`{ t, file, gain }`）及克制的极简科技氛围脉冲底衬（`groove`）；
 *   4. 输出 `reel-out/sfx.wav`（`panel.mjs` 与 `pack-preview.mjs` 会自动发现并同步 60fps 播放；`mux.mjs --sfx` 直接混入 MP4）。
 *
 * 用法：
 *   node tools/sfx.mjs reel-out/scene.html [--out reel-out/sfx.wav]
 *   node tools/sfx.mjs reel-out/sfx.json [--duration 38] [--out reel-out/sfx.wav]
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import vm from "node:vm";

const SR = 48000;
const TWO_PI = Math.PI * 2;

function die(msg, code = 1) {
  console.error("[reel-sfx] " + msg);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { input: null, out: null, duration: 0, gain: 1.0, noGroove: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v == null) die("missing value for " + a, 64);
      return v;
    };
    if (a === "--out" || a === "-o") args.out = next();
    else if (a.startsWith("--out=")) args.out = a.slice("--out=".length);
    else if (a === "--duration") args.duration = Number(next()) || 0;
    else if (a.startsWith("--duration=")) args.duration = Number(a.slice("--duration=".length)) || 0;
    else if (a === "--gain") args.gain = Number(next()) || 1.0;
    else if (a.startsWith("--gain=")) args.gain = Number(a.slice("--gain=".length)) || 1.0;
    else if (a === "--no-groove") args.noGroove = true;
    else if (a === "-h" || a === "--help") args.help = true;
    else if (!a.startsWith("-") && !args.input) args.input = a;
    else die("unknown argument: " + a, 64);
  }
  return args;
}

/** 确定性伪随机数（保证每次合成逐字节一致） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 音名转 Hz（如 "C5" -> 523.25, "Eb4" -> 311.13） */
function noteToHz(note, fallback = 523.25) {
  if (typeof note === "number" && note > 20) return note;
  if (typeof note !== "string") return fallback;
  const m = note.trim().match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) return fallback;
  const baseMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let semi = baseMap[m[1].toUpperCase()];
  if (m[2] === "#") semi += 1;
  else if (m[2] === "b") semi -= 1;
  const oct = Number(m[3]);
  const midi = (oct + 1) * 12 + semi;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** 状态变量滤波器（SVF，平滑支持动态扫频，绝不发散） */
function createSvf() {
  let ic1 = 0, ic2 = 0;
  return {
    reset() { ic1 = 0; ic2 = 0; },
    step(v0, cutoffHz, q) {
      const fc = Math.max(25, Math.min(SR * 0.42, cutoffHz));
      const g = Math.tan((Math.PI * fc) / SR);
      const k = 1 / Math.max(0.5, q || 0.707);
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      const v3 = v0 - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      return { lp: v2, bp: v1, hp: v0 - k * v1 - v2 };
    },
  };
}

/** 生成一段平滑粉红噪声（Paul Kellet 近似，听感远比白噪声高级温暖） */
function createPinkNoise(rand) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return function () {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    return out;
  };
}

/** 将声源安全叠加进立体声母线（支持声像 pan ∈ [-1, 1] 与干/湿混响发送 send ∈ [0, 1]） */
function createBus(durationSec) {
  const total = Math.max(SR, Math.ceil((durationSec + 0.25) * SR));
  const dryL = new Float32Array(total);
  const dryR = new Float32Array(total);
  const wetL = new Float32Array(total);
  const wetR = new Float32Array(total);

  function addSample(idx, l, r, revSend = 0) {
    if (idx < 0 || idx >= total) return;
    dryL[idx] += l;
    dryR[idx] += r;
    if (revSend > 0) {
      wetL[idx] += l * revSend;
      wetR[idx] += r * revSend;
    }
  }

  function addMono(startIdx, samples, gain = 1, pan = 0, revSend = 0) {
    const p = Math.max(-1, Math.min(1, pan));
    const ang = ((p + 1) * Math.PI) / 4; // 恒功率声像法则
    const gL = Math.cos(ang) * gain;
    const gR = Math.sin(ang) * gain;
    const n = samples.length;
    for (let i = 0; i < n; i++) {
      const idx = startIdx + i;
      if (idx < 0) continue;
      if (idx >= total) break;
      const v = samples[i];
      dryL[idx] += v * gL;
      dryR[idx] += v * gR;
      if (revSend > 0) {
        wetL[idx] += v * gL * revSend;
        wetR[idx] += v * gR * revSend;
      }
    }
  }

  return { total, dryL, dryR, wetL, wetR, addSample, addMono };
}

/** 轻量级工作室立体声房间混响（4 路互斥质数梳状滤波 + 2 阶全通扩散 + 暖低通阻尼） */
function applyStudioReverb(bus, wetMix = 0.28) {
  const { total, dryL, dryR, wetL, wetR } = bus;
  const combDelaysL = [1499, 1789, 2111, 2473];
  const combDelaysR = [1553, 1847, 2179, 2539];
  const feedbacks = [0.74, 0.72, 0.70, 0.68];
  const apDelays = [347, 113];

  function processChannel(input, delays) {
    const out = new Float32Array(total);
    for (let c = 0; c < delays.length; c++) {
      const d = delays[c];
      const fb = feedbacks[c];
      const buf = new Float32Array(d);
      let idx = 0;
      let lp = 0;
      for (let i = 0; i < total; i++) {
        const y = buf[idx];
        lp = lp * 0.42 + y * 0.58; // 高频阻尼，杜绝金属刺耳感
        buf[idx] = input[i] + lp * fb;
        idx++;
        if (idx >= d) idx = 0;
        out[i] += y * 0.25;
      }
    }
    // 2 阶全通扩散
    for (const d of apDelays) {
      const buf = new Float32Array(d);
      let idx = 0;
      for (let i = 0; i < total; i++) {
        const x = out[i];
        const y = buf[idx];
        const next = x + y * 0.5;
        buf[idx] = next;
        out[i] = y - x * 0.5;
        idx++;
        if (idx >= d) idx = 0;
      }
    }
    return out;
  }

  const revL = processChannel(wetL, combDelaysL);
  const revR = processChannel(wetR, combDelaysR);
  const outL = new Float32Array(total);
  const outR = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    // 轻微交叉融合增强真实空间宽阔感
    outL[i] = dryL[i] + (revL[i] * 0.78 + revR[i] * 0.22) * wetMix;
    outR[i] = dryR[i] + (revR[i] * 0.78 + revL[i] * 0.22) * wetMix;
  }
  return { outL, outR };
}

/* =========================================================================
 * 18 种商业级拟音与动效声音原语（物理滤波 + 立体声 + 自然动态，拒绝廉价方波滴声）
 * ========================================================================= */

function synthClick(rand, pitchMul = 1.0) {
  const dur = 0.042;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svf = createSvf();
  const pink = createPinkNoise(rand);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 1) 极短微动开关瞬态（~1.6ms）
    const snapEnv = Math.exp(-t / 0.0014);
    const snap = svf.step(pink(), 3200 * pitchMul, 1.4).bp * snapEnv * 2.8;
    // 2) 温润木质/键帽腔体共振（~8ms，避免刺耳电子音）
    const freq = (1350 + 900 * Math.exp(-t / 0.002)) * pitchMul;
    phase += (TWO_PI * freq) / SR;
    const body = Math.sin(phase) * Math.exp(-t / 0.0045) * 0.34;
    // 3) 轻微低频触底手感
    const thud = Math.sin(TWO_PI * 240 * pitchMul * t) * Math.exp(-t / 0.009) * 0.26;
    out[i] = (snap + body + thud) * 0.85;
  }
  return { samples: out, rev: 0.08 };
}

function synthHover(rand) {
  const dur = 0.028;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svf = createSvf();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.0015) * Math.exp(-t / 0.0045);
    const air = svf.step(rand() * 2 - 1, 4600, 1.8).bp * env * 0.45;
    const ping = Math.sin(TWO_PI * 2600 * t) * env * 0.14;
    out[i] = (air + ping) * 0.65;
  }
  return { samples: out, rev: 0.06 };
}

function synthKeystroke(rand, pitchMul = 1.0) {
  const dur = 0.036;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svfHi = createSvf();
  const svfMid = createSvf();
  const pink = createPinkNoise(rand);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 清脆轴体开关瞬态（~1.2ms）+ 键帽触底木质短促共鸣（~5ms）
    const tick = svfHi.step(rand() * 2 - 1, 3900 * pitchMul, 1.8).bp * Math.exp(-t / 0.0012) * 1.45;
    const cap = svfMid.step(pink(), 1400 * pitchMul, 2.2).bp * Math.exp(-t / 0.0045) * 1.9;
    const thud = Math.sin(TWO_PI * 290 * pitchMul * t) * Math.exp(-t / 0.007) * 0.24;
    out[i] = (tick + cap + thud) * 0.85;
  }
  return { samples: out, rev: 0.05 };
}

function synthPop(rand, pitchMul = 1.0) {
  const dur = 0.075;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svf = createSvf();
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 克制利落的 macOS 质感气泡轻弹（收窄音程避免卡通水滴感）
    const f = (240 + 270 * (1 - Math.exp(-t / 0.008))) * pitchMul;
    phase += (TWO_PI * f) / SR;
    const att = Math.min(1, t / 0.0018);
    const dec = Math.exp(-t / 0.011);
    const main = (Math.sin(phase) * 0.82 + Math.sin(phase * 2.0) * 0.14) * att * dec * 0.62;
    const air = svf.step(rand() * 2 - 1, 2900 * pitchMul, 1.8).bp * Math.exp(-t / 0.0028) * 0.34;
    out[i] = main + air;
  }
  return { samples: out, rev: 0.16 };
}

function synthModal(rand, open = true) {
  const dur = 0.36;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const pink = createPinkNoise(rand);
  const svf = createSvf();
  const f1 = open ? 196 : 261.6;
  const f2 = open ? 293.7 : 196;
  let p1 = 0, p2 = 0, p3 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const att = Math.min(1, t / 0.008);
    const fCur = f1 + (f2 - f1) * (1 - Math.exp(-t / 0.045));
    p1 += (TWO_PI * fCur) / SR;
    p2 += (TWO_PI * fCur * 1.5) / SR;
    p3 += (TWO_PI * fCur * 2.0) / SR;
    const glass =
      (Math.sin(p1) * 0.55 + Math.sin(p2) * 0.28 * Math.exp(-t / 0.12) + Math.sin(p3) * 0.12 * Math.exp(-t / 0.06)) *
      att * Math.exp(-t / 0.095);
    const air = svf.step(pink(), open ? 900 + t * 2400 : 1800 - t * 2600, 1.2).bp * Math.sin(Math.min(1, t / 0.14) * Math.PI) * 0.55;
    out[i] = (glass * 0.55 + air * 0.45);
  }
  return { samples: out, rev: 0.35 };
}

function synthImpact(rand, heavy = false) {
  const dur = heavy ? 1.45 : 0.95;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const pink = createPinkNoise(rand);
  const svfSub = createSvf();
  const svfCrack = createSvf();
  let phase = 0;
  const fStart = heavy ? 105 : 135;
  const fEnd = heavy ? 31 : 40;
  const subDec = heavy ? 0.34 : 0.20;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const att = Math.min(1, t / 0.002);
    const freq = fEnd + (fStart - fEnd) * Math.exp(-t / (heavy ? 0.055 : 0.036));
    phase += (TWO_PI * freq) / SR;
    const sub = Math.tanh(Math.sin(phase) * 1.45) * att * Math.exp(-t / subDec) * 0.85;
    const punch = svfCrack.step(pink(), 1900 * Math.exp(-t / 0.045) + 220, 1.0).bp * Math.exp(-t / 0.032) * 1.85;
    const rumble = svfSub.step(pink(), 180, 0.8).lp * Math.exp(-t / (heavy ? 0.55 : 0.32)) * 1.1;
    out[i] = (sub + punch * 0.55 + rumble * 0.42) * 0.78;
  }
  return { samples: out, rev: heavy ? 0.52 : 0.38 };
}

function renderWhooshToBus(bus, startIdx, opts, rand) {
  const dur = Math.max(0.14, Number(opts.dur) || (opts.type === "swoosh" ? 0.28 : 0.48));
  const bright = opts.type === "swoosh";
  const gain = Number(opts.gain != null ? opts.gain : (bright ? 0.65 : 0.80));
  const dir = opts.dir === "left" ? -1 : opts.dir === "right" ? 1 : opts.dir === "center" ? 0 : 1;
  const n = Math.floor(dur * SR);
  const pinkL = createPinkNoise(rand);
  const pinkR = createPinkNoise(rand);
  const svfL = createSvf();
  const svfR = createSvf();
  const loHz = bright ? 520 : 210;
  const hiHz = bright ? 4400 : 2500;
  let subPhase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    // 钟形丝滑呼啸包络（中段 45% 处达到峰值，收尾柔和）
    const env = Math.pow(Math.sin(u * Math.PI), 1.35) * (1 - 0.18 * u);
    const sweep = Math.sin(u * Math.PI);
    const fc = loHz + (hiHz - loHz) * Math.pow(sweep, 1.45);
    const q = bright ? 1.55 : 1.25;
    const nL = svfL.step(pinkL(), fc, q).bp * 2.5;
    const nR = svfR.step(pinkR(), fc * 1.03, q).bp * 2.5;
    // 轻微底层气流推力
    const subF = (bright ? 140 : 85) + 70 * sweep;
    subPhase += (TWO_PI * subF) / SR;
    const sub = Math.sin(subPhase) * env * (bright ? 0.08 : 0.18);
    // 立体声横扫声像
    const pan = dir * (u * 1.4 - 0.7);
    const ang = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
    const l = (nL * env + sub) * Math.cos(ang) * gain;
    const r = (nR * env + sub) * Math.sin(ang) * gain;
    bus.addSample(startIdx + i, l, r, 0.36);
  }
}

function renderRiserToBus(bus, startIdx, opts, rand) {
  const dur = Math.max(0.4, Number(opts.dur) || 1.15);
  const gain = Number(opts.gain != null ? opts.gain : 0.65);
  const n = Math.floor(dur * SR);
  const pinkL = createPinkNoise(rand);
  const pinkR = createPinkNoise(rand);
  const svfL = createSvf();
  const svfR = createSvf();
  let p1 = 0, p2 = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = Math.pow(u, 1.9) * (u > 0.96 ? (1 - u) / 0.04 : 1);
    const fc = 260 * Math.pow(22, u);
    const nL = svfL.step(pinkL(), fc, 2.0).bp * 2.0;
    const nR = svfR.step(pinkR(), fc * 1.02, 2.0).bp * 2.0;
    const fTone = 130.8 * Math.pow(4, u * u);
    p1 += (TWO_PI * fTone) / SR;
    p2 += (TWO_PI * fTone * 1.5) / SR;
    const tone = (Math.sin(p1) * 0.28 + Math.sin(p2) * 0.14) * env;
    bus.addSample(startIdx + i, (nL * env * 0.55 + tone) * gain, (nR * env * 0.55 + tone) * gain, 0.45);
  }
}

function synthToneBell(hz, dur, amp = 0.5) {
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  // 玻璃琴 / 马林巴质感泛音（基频 + 2x + 3.01x 轻泛音，无生硬方波）
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const att = Math.min(1, t / 0.004);
    const h1 = Math.sin(TWO_PI * hz * t) * Math.exp(-t / (dur * 0.34));
    const h2 = Math.sin(TWO_PI * hz * 2.0 * t) * Math.exp(-t / (dur * 0.14)) * 0.24;
    const h3 = Math.sin(TWO_PI * hz * 3.005 * t) * Math.exp(-t / (dur * 0.06)) * 0.10;
    const mallet = Math.sin(TWO_PI * hz * 5.2 * t) * Math.exp(-t / 0.006) * 0.08;
    out[i] = (h1 + h2 + h3 + mallet) * att * amp;
  }
  return out;
}

function renderSuccessToBus(bus, startIdx, opts) {
  const gain = Number(opts.gain != null ? opts.gain : 0.72);
  const root = noteToHz(opts.note || "E5", 659.25);
  const n1 = synthToneBell(root, 0.55, 0.48 * gain);
  const n2 = synthToneBell(root * 1.498, 0.85, 0.54 * gain); // 纯五度上扬
  const n3 = synthToneBell(root * 2.0, 0.95, 0.22 * gain);
  bus.addMono(startIdx, n1, 1, -0.18, 0.42);
  bus.addMono(startIdx + Math.floor(0.085 * SR), n2, 1, 0.18, 0.48);
  bus.addMono(startIdx + Math.floor(0.155 * SR), n3, 1, 0.05, 0.52);
}

function renderAlertToBus(bus, startIdx, opts) {
  const gain = Number(opts.gain != null ? opts.gain : 0.62);
  const n1 = synthToneBell(noteToHz("A4", 440), 0.26, 0.44 * gain);
  const n2 = synthToneBell(noteToHz("F4", 349.23), 0.38, 0.42 * gain);
  bus.addMono(startIdx, n1, 1, -0.12, 0.25);
  bus.addMono(startIdx + Math.floor(0.11 * SR), n2, 1, 0.12, 0.30);
}

function renderChimeToBus(bus, startIdx, opts) {
  const gain = Number(opts.gain != null ? opts.gain : 0.75);
  const root = noteToHz(opts.note || "C5", 523.25);
  // 现代科技品牌宽阔 add9 玻璃和弦（C5 + G5 + D6 + E6）
  const notes = [
    { f: root * 0.5, d: 1.9, a: 0.24, t: 0.00, pan: 0.0 },
    { f: root,       d: 1.8, a: 0.38, t: 0.00, pan: -0.25 },
    { f: root * 1.5, d: 1.9, a: 0.32, t: 0.035, pan: 0.25 },
    { f: root * 2.25,d: 2.0, a: 0.22, t: 0.075, pan: -0.15 },
    { f: root * 2.52,d: 1.8, a: 0.16, t: 0.115, pan: 0.35 },
  ];
  for (const nt of notes) {
    const s = synthToneBell(nt.f, nt.d, nt.a * gain);
    bus.addMono(startIdx + Math.floor(nt.t * SR), s, 1, nt.pan, 0.58);
  }
}

function renderShimmerToBus(bus, startIdx, opts) {
  const gain = Number(opts.gain != null ? opts.gain : 0.50);
  const root = noteToHz(opts.note || "G5", 783.99);
  const ratios = [1, 1.122, 1.498, 1.682, 2.0];
  for (let i = 0; i < ratios.length; i++) {
    const s = synthToneBell(root * ratios[i], 0.65, (0.22 - i * 0.02) * gain);
    bus.addMono(startIdx + Math.floor(i * 0.055 * SR), s, 1, -0.45 + i * 0.22, 0.52);
  }
}

function synthKick(amp = 0.75) {
  const dur = 0.22;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const freq = 46 + 115 * Math.exp(-t / 0.022);
    phase += (TWO_PI * freq) / SR;
    const att = Math.min(1, t / 0.0018);
    const click = Math.sin(TWO_PI * 1600 * t) * Math.exp(-t / 0.0025) * 0.18;
    out[i] = (Math.tanh(Math.sin(phase) * 1.35) * att * Math.exp(-t / 0.062) + click) * amp;
  }
  return { samples: out, rev: 0.08 };
}

function synthClap(rand, amp = 0.55) {
  const dur = 0.18;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svf = createSvf();
  const pink = createPinkNoise(rand);
  const bursts = [0, 0.011, 0.021, 0.032];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let env = 0;
    for (let b = 0; b < bursts.length; b++) {
      const dt = t - bursts[b];
      if (dt >= 0) env += Math.exp(-dt / (b === bursts.length - 1 ? 0.036 : 0.0055)) * (b === bursts.length - 1 ? 0.9 : 0.55);
    }
    out[i] = svf.step(pink(), 1450, 1.1).bp * env * amp * 1.45;
  }
  return { samples: out, rev: 0.28 };
}

function synthHihat(rand, amp = 0.18) {
  const dur = 0.048;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const svf = createSvf();
  const pink = createPinkNoise(rand);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 柔化沙锤高频，避免电子金属刺耳感
    out[i] = svf.step(pink(), 6600, 1.4).bp * Math.exp(-t / 0.012) * amp * 2.4;
  }
  return { samples: out, rev: 0.10 };
}

/** 可选的律动底衬：
 *  - style: "minimal"（默认 · 适合功能演示/概念片，4 小节柔和低音和声 + 轻脉冲呼吸）
 *  - style: "stomp"（商业快剪专属 · 120-128 BPM 强律动 Apple/WorkBuddy 风格：扎实底鼓 + 叠层群拍手 + 脆沙锤 + 4 小节切分过门）
 */
function renderMinimalGroove(bus, groove, durationSec, rand) {
  const style = String(groove.style || "minimal").toLowerCase();
  const isStomp = style === "stomp" || style === "kinetic" || style === "clap";
  const bpm = Number(groove.bpm) > 40 ? Number(groove.bpm) : (isStomp ? 124 : 118);
  const beatP = 60 / bpm;
  const barP = beatP * 4;
  const from = Math.max(0, Number(groove.from) || 0);
  const to = groove.to > from ? Math.min(durationSec, Number(groove.to)) : Math.max(from, durationSec - (isStomp ? 1.4 : 2.2));
  const gain = Number(groove.gain != null ? groove.gain : (isStomp ? 0.56 : 0.24));
  const fadeIn = Number(groove.fadeIn != null ? groove.fadeIn : (isStomp ? 0.08 : 1.2));
  const fadeOut = Number(groove.fadeOut != null ? groove.fadeOut : (isStomp ? 0.6 : 2.0));
  const baseHz = noteToHz(groove.root || "C2", 65.41);
  const chordSemis = [0, -3, -7, -5];
  const quietWindows = Array.isArray(groove.mute) ? groove.mute : [];
  const isMuted = (t) => quietWindows.some((w) => Array.isArray(w) && t >= w[0] && t <= w[1]);

  if (!isStomp) {
    // 1) minimal 模式：温暖平滑低音和声铺底
    const s0 = Math.floor(from * SR);
    const s1 = Math.min(bus.total, Math.floor(to * SR));
    let p1 = 0, p2 = 0, p3 = 0;
    let curHz = baseHz;
    for (let i = s0; i < s1; i++) {
      const t = i / SR;
      const localT = t - from;
      const remT = to - t;
      const barIdx = Math.floor(localT / (barP * 2)) % chordSemis.length;
      const targetHz = baseHz * Math.pow(2, chordSemis[barIdx] / 12);
      curHz += (targetHz - curHz) * 0.0006;
      const envIn = fadeIn > 0 ? Math.min(1, localT / fadeIn) : 1;
      const envOut = fadeOut > 0 ? Math.min(1, remT / fadeOut) : 1;
      const breath = 0.84 + 0.16 * Math.sin(TWO_PI * (localT / (barP * 2)));
      const env = envIn * envOut * breath * gain * 0.30;
      p1 += (TWO_PI * curHz) / SR;
      p2 += (TWO_PI * curHz * 2.0) / SR;
      p3 += (TWO_PI * curHz * 3.0) / SR;
      const vL = (Math.sin(p1) * 0.65 + Math.sin(p2) * 0.24 + Math.sin(p3) * 0.08) * env;
      const vR = (Math.sin(p1 + 0.16) * 0.65 + Math.sin(p2 - 0.12) * 0.24 + Math.sin(p3 + 0.22) * 0.08) * env;
      bus.addSample(i, vL, vR, 0.32);
    }
  }

  // 2) 鼓点与拍手律动（minimal 轻柔呼吸 vs stomp 高燃强拍手切分）
  for (let b = 0; ; b++) {
    const bt = from + b * beatP;
    if (bt >= to - 0.15) break;
    if (isMuted(bt)) continue;
    const inBar = b % 4;
    const barNum = Math.floor(b / 4);
    const localT = bt - from;
    const remT = to - bt;
    const env = (fadeIn > 0 ? Math.min(1, localT / fadeIn) : 1) * (fadeOut > 0 ? Math.min(1, remT / fadeOut) : 1);

    if (isStomp) {
      // Stomp 商业快剪：重踏底鼓（1、2.5、3 拍 3-3-2 切分推力）+ 宽立体声双层群拍手（2、4 拍）+ 4 小节末尾双击过门
      if (inBar === 0 || inBar === 2) {
        const k = synthKick((inBar === 0 ? 0.88 : 0.72) * gain * env);
        bus.addMono(Math.floor(bt * SR), k.samples, 1, 0, 0.14);
      }
      if (inBar === 1) {
        // 第 2 拍强群拍手（左右叠层出大空间拍手感）
        const clL = synthClap(rand, 0.62 * gain * env);
        const clR = synthClap(rand, 0.58 * gain * env);
        bus.addMono(Math.floor(bt * SR), clL.samples, 1, -0.32, 0.28);
        bus.addMono(Math.floor((bt + 0.008) * SR), clR.samples, 1, 0.32, 0.28);
        // 第 2.5 拍切分小底鼓（推着节奏往前冲）
        const syncT = bt + beatP * 0.5;
        if (syncT < to - 0.15 && !isMuted(syncT)) {
          const ks = synthKick(0.46 * gain * env);
          bus.addMono(Math.floor(syncT * SR), ks.samples, 1, 0, 0.10);
        }
      }
      if (inBar === 3) {
        // 第 4 拍强群拍手 + 每 4 小节末尾加一记切分反拍拍手过门
        const clL = synthClap(rand, 0.66 * gain * env);
        const clR = synthClap(rand, 0.62 * gain * env);
        bus.addMono(Math.floor(bt * SR), clL.samples, 1, -0.28, 0.30);
        bus.addMono(Math.floor((bt + 0.007) * SR), clR.samples, 1, 0.28, 0.30);
        if (barNum % 2 === 1) {
          const fillT = bt + beatP * 0.5;
          if (fillT < to - 0.1 && !isMuted(fillT)) {
            const clf = synthClap(rand, 0.44 * gain * env);
            bus.addMono(Math.floor(fillT * SR), clf.samples, 1, 0.12, 0.24);
          }
        }
      }
      // 利落 8 分音符微沙锤
      for (let sub = 0; sub < 2; sub++) {
        const ht = bt + sub * beatP * 0.5;
        if (ht >= to - 0.1 || isMuted(ht)) continue;
        const hh = synthHihat(rand, (sub === 0 ? 0.14 : 0.24) * gain * env);
        bus.addMono(Math.floor(ht * SR), hh.samples, 1, sub === 0 ? -0.30 : 0.30, 0.12);
      }
    } else {
      // Minimal 模式：轻柔脉冲
      if (inBar === 0 || inBar === 2) {
        const k = synthKick((inBar === 0 ? 0.52 : 0.34) * gain * env);
        bus.addMono(Math.floor(bt * SR), k.samples, 1, 0, 0.10);
      }
      if (inBar === 1 || inBar === 3) {
        const cl = synthClap(rand, 0.22 * gain * env);
        bus.addMono(Math.floor(bt * SR), cl.samples, 1, inBar === 1 ? -0.18 : 0.18, 0.22);
      }
      for (let sub = 0; sub < 2; sub++) {
        const ht = bt + sub * beatP * 0.5;
        if (ht >= to - 0.2 || isMuted(ht)) continue;
        const hh = synthHihat(rand, (sub === 0 ? 0.11 : 0.16) * gain * env);
        bus.addMono(Math.floor(ht * SR), hh.samples, 1, sub === 0 ? -0.25 : 0.25, 0.10);
      }
    }
  }
}

/** 叠加外部自定义 PCM WAV 音效片段（纯 JS 解码 + 线性重采样至 48kHz） */
function mixExternalWav(bus, startIdx, wavPath, gain = 1, pan = 0, rev = 0.15) {
  const buf = readFileSync(wavPath);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF") {
    throw new Error("Unsupported external SFX format (use PCM WAV): " + wavPath);
  }
  let fmt = null, dataOff = -1, dataSz = 0, off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const sz = buf.readUInt32LE(off + 4);
    off += 8;
    if (id === "fmt " && sz >= 16) {
      fmt = {
        audioFormat: buf.readUInt16LE(off),
        channels: buf.readUInt16LE(off + 2),
        sampleRate: buf.readUInt32LE(off + 4),
        bits: buf.readUInt16LE(off + 14),
      };
    } else if (id === "data") {
      dataOff = off;
      dataSz = Math.min(sz, buf.length - off);
      break;
    }
    off += sz + (sz & 1);
  }
  if (!fmt || dataOff < 0) throw new Error("Invalid WAV: " + wavPath);
  const bps = fmt.bits / 8;
  const frames = Math.floor(dataSz / (fmt.channels * bps));
  const mono = new Float32Array(frames);
  let pos = dataOff;
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) {
      if (fmt.audioFormat === 3 && fmt.bits === 32) s += buf.readFloatLE(pos);
      else if (fmt.bits === 16) s += buf.readInt16LE(pos) / 32768;
      else if (fmt.bits === 8) s += (buf.readUInt8(pos) - 128) / 128;
      pos += bps;
    }
    mono[i] = s / fmt.channels;
  }
  const ratio = fmt.sampleRate / SR;
  const outLen = Math.floor(frames / ratio);
  const resampled = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const f = i * ratio;
    const idx = Math.floor(f);
    const frac = f - idx;
    const a = mono[Math.min(frames - 1, idx)];
    const b = mono[Math.min(frames - 1, idx + 1)];
    resampled[i] = a + (b - a) * frac;
  }
  bus.addMono(startIdx, resampled, gain, pan, rev);
}

/** 写入标准 48kHz 16-bit 立体声 WAV（软削波限幅保护） */
function writeStereoWav(outPath, outL, outR, masterGain = 1.0) {
  const n = outL.length;
  // 检测峰值，仅在超限时平滑压至 -1.2 dBFS，绝不强行抬高稀疏拟音底噪
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(outL[i] * masterGain);
    const b = Math.abs(outR[i] * masterGain);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const ceiling = 0.86; // -1.3 dBFS
  // 适度补益低峰值混音（最多 +4.5 dB），超限时软压至 -1.3 dBFS
  const scale = peak > ceiling ? ceiling / peak : peak > 0.05 ? Math.min(1.65, 0.78 / peak) : 1.0;

  const dataBytes = n * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < n; i++) {
    const l = Math.tanh(outL[i] * masterGain * scale * 1.05) / Math.tanh(1.05);
    const r = Math.tanh(outR[i] * masterGain * scale * 1.05) / Math.tanh(1.05);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), 44 + i * 4 + 2);
  }
  writeFileSync(outPath, buf);
  return { bytes: buf.length, peakBefore: Number(peak.toFixed(3)), scale: Number(scale.toFixed(3)) };
}

/** 从 scene.html 静态提取 window.REEL（duration / sfx / groove） */
function extractReelFromHtml(htmlPath) {
  const html = readFileSync(htmlPath, "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const sandbox = {
    window: {},
    location: { search: "" },
    URLSearchParams,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
  };
  sandbox.self = sandbox.window;
  for (const code of scripts) {
    if (!/REEL\b/.test(code)) continue;
    try {
      vm.runInNewContext(code, sandbox, { timeout: 300 });
      if (sandbox.window.REEL && (sandbox.window.REEL.duration || sandbox.window.REEL.sfx)) {
        break;
      }
    } catch {}
  }
  return sandbox.window.REEL || {};
}

function loadSpec(absInput) {
  const ext = extname(absInput).toLowerCase();
  const dir = dirname(absInput);
  if (ext === ".json") {
    const raw = JSON.parse(readFileSync(absInput, "utf8"));
    return {
      source: absInput,
      baseDir: dir,
      duration: Number(raw.duration) || 0,
      reverb: raw.reverb != null ? Number(raw.reverb) : 0.28,
      groove: raw.groove || null,
      events: Array.isArray(raw.events) ? raw.events : Array.isArray(raw.sfx) ? raw.sfx : Array.isArray(raw) ? raw : [],
    };
  }
  // 输入为 scene.html：优先读取同目录 <stem>.sfx.json 或 sfx.json，其次读取内联 window.REEL.sfx
  const stem = basename(absInput).replace(/\.html$/i, "");
  const reel = extractReelFromHtml(absInput);
  for (const cand of [join(dir, stem + ".sfx.json"), join(dir, "sfx.json")]) {
    if (existsSync(cand)) {
      const raw = JSON.parse(readFileSync(cand, "utf8"));
      return {
        source: cand,
        baseDir: dir,
        duration: Number(raw.duration) || Number(reel.duration) || 0,
        reverb: raw.reverb != null ? Number(raw.reverb) : 0.28,
        groove: raw.groove || reel.groove || null,
        events: Array.isArray(raw.events) ? raw.events : Array.isArray(raw.sfx) ? raw.sfx : Array.isArray(raw) ? raw : [],
      };
    }
  }
  if (Array.isArray(reel.sfx) && reel.sfx.length) {
    return {
      source: absInput + "#REEL.sfx",
      baseDir: dir,
      duration: Number(reel.duration) || 0,
      reverb: 0.28,
      groove: reel.groove || null,
      events: reel.sfx,
    };
  }
  die(`未找到音效清单：请在 ${dir} 下创建 sfx.json（或 ${stem}.sfx.json），或在 HTML 的 window.REEL.sfx 中声明事件数组。`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.input) {
  console.log(`Usage: node tools/sfx.mjs <scene.html|sfx.json> [--out reel-out/sfx.wav] [--duration SEC] [--gain 1.0] [--no-groove]
Built-in studio SFX presets:
  UI/Micro   : click, doubleclick, hover, type (count, step), pop, modal, modal-close
  Transitions: whoosh (dur, dir), swoosh (dur, dir), riser (dur), impact, boom
  Musical    : success (note), alert, chime (note), shimmer (note)
  Percussion : kick, clap, hihat
  External   : { t, file: "custom.wav", gain, pan }`);
  process.exit(args.help ? 0 : 64);
}

const absInput = resolve(args.input);
if (!existsSync(absInput)) die("input not found: " + absInput);

const spec = loadSpec(absInput);
let maxEventT = 0;
for (const ev of spec.events) {
  const t = Number(ev && ev.t) || 0;
  const extra = (Number(ev && ev.dur) || 0) + (Number(ev && ev.count) || 1) * (Number(ev && ev.step) || 0.06) + 1.5;
  if (t + extra > maxEventT) maxEventT = t + extra;
}
const duration = args.duration > 0 ? args.duration : (spec.duration > 0 ? spec.duration : Math.max(4, maxEventT));
const outPath = resolve(args.out || join(spec.baseDir, "sfx.wav"));
mkdirSync(dirname(outPath), { recursive: true });

const bus = createBus(duration);
const rand = mulberry32(20261224);

if (spec.groove && !args.noGroove) {
  renderMinimalGroove(bus, spec.groove, duration, rand);
}

let renderedCount = 0;
for (const ev of spec.events) {
  if (!ev || typeof ev !== "object") continue;
  const t = Math.max(0, Number(ev.t) || 0);
  const startIdx = Math.floor(t * SR);
  const gain = Number(ev.gain != null ? ev.gain : 0.8);
  const pan = Number(ev.pan || 0);
  const type = String(ev.type || "").toLowerCase();

  if (ev.file) {
    const wavAbs = resolve(spec.baseDir, ev.file);
    mixExternalWav(bus, startIdx, wavAbs, gain, pan, ev.rev != null ? Number(ev.rev) : 0.15);
    renderedCount++;
    continue;
  }

  switch (type) {
    case "click": {
      const s = synthClick(rand, Number(ev.pitch) || 1.0);
      bus.addMono(startIdx, s.samples, gain, pan, s.rev);
      renderedCount++;
      break;
    }
    case "doubleclick": {
      const s1 = synthClick(rand, 0.96);
      const s2 = synthClick(rand, 1.10);
      bus.addMono(startIdx, s1.samples, gain * 0.9, pan, s1.rev);
      bus.addMono(startIdx + Math.floor(0.105 * SR), s2.samples, gain, pan, s2.rev);
      renderedCount += 2;
      break;
    }
    case "hover": {
      const s = synthHover(rand);
      bus.addMono(startIdx, s.samples, gain * 0.75, pan, s.rev);
      renderedCount++;
      break;
    }
    case "type": {
      const count = Math.max(1, Math.round(Number(ev.count) || 6));
      const step = Math.max(0.035, Number(ev.step) || 0.068);
      for (let k = 0; k < count; k++) {
        const jitter = (rand() - 0.5) * 0.010;
        const kt = Math.max(0, t + k * step + jitter);
        const pitch = 0.88 + rand() * 0.26;
        const s = synthKeystroke(rand, pitch);
        const vel = 0.72 + rand() * 0.28;
        bus.addMono(Math.floor(kt * SR), s.samples, gain * 0.76 * vel, pan + (rand() - 0.5) * 0.22, s.rev);
        renderedCount++;
      }
      break;
    }
    case "pop": {
      const s = synthPop(rand, Number(ev.pitch) || 1.0);
      bus.addMono(startIdx, s.samples, gain, pan, s.rev);
      renderedCount++;
      break;
    }
    case "modal":
    case "modal-open": {
      const s = synthModal(rand, true);
      bus.addMono(startIdx, s.samples, gain, pan, s.rev);
      renderedCount++;
      break;
    }
    case "modal-close": {
      const s = synthModal(rand, false);
      bus.addMono(startIdx, s.samples, gain * 0.85, pan, s.rev);
      renderedCount++;
      break;
    }
    case "impact": {
      const s = synthImpact(rand, false);
      bus.addMono(startIdx, s.samples, gain, pan, s.rev);
      renderedCount++;
      break;
    }
    case "boom": {
      const s = synthImpact(rand, true);
      bus.addMono(startIdx, s.samples, gain, pan, s.rev);
      renderedCount++;
      break;
    }
    case "whoosh":
    case "swoosh": {
      renderWhooshToBus(bus, startIdx, ev, rand);
      renderedCount++;
      break;
    }
    case "riser": {
      renderRiserToBus(bus, startIdx, ev, rand);
      renderedCount++;
      break;
    }
    case "success": {
      renderSuccessToBus(bus, startIdx, ev);
      renderedCount++;
      break;
    }
    case "alert": {
      renderAlertToBus(bus, startIdx, ev);
      renderedCount++;
      break;
    }
    case "chime": {
      renderChimeToBus(bus, startIdx, ev);
      renderedCount++;
      break;
    }
    case "shimmer": {
      renderShimmerToBus(bus, startIdx, ev);
      renderedCount++;
      break;
    }
    case "kick": {
      const s = synthKick(gain);
      bus.addMono(startIdx, s.samples, 1, pan, s.rev);
      renderedCount++;
      break;
    }
    case "clap": {
      const s = synthClap(rand, gain);
      bus.addMono(startIdx, s.samples, 1, pan, s.rev);
      renderedCount++;
      break;
    }
    case "hihat": {
      const s = synthHihat(rand, gain);
      bus.addMono(startIdx, s.samples, 1, pan, s.rev);
      renderedCount++;
      break;
    }
    default:
      console.error("[reel-sfx] unknown preset skipped: " + type);
  }
}

const { outL, outR } = applyStudioReverb(bus, spec.reverb);
// 精确裁剪回目标时长并在末 30ms 做极柔防爆音淡出
const exactSamples = Math.min(outL.length, Math.max(SR, Math.round(duration * SR)));
const fadeTail = Math.min(Math.floor(0.03 * SR), exactSamples);
for (let i = 0; i < fadeTail; i++) {
  const f = (fadeTail - i) / fadeTail;
  outL[exactSamples - fadeTail + i] *= f;
  outR[exactSamples - fadeTail + i] *= f;
}

const stat = writeStereoWav(outPath, outL.subarray(0, exactSamples), outR.subarray(0, exactSamples), args.gain);

console.log(
  JSON.stringify(
    {
      ok: true,
      out: outPath,
      source: spec.source,
      duration: Number((exactSamples / SR).toFixed(3)),
      sampleRate: SR,
      channels: 2,
      events: spec.events.length,
      renderedHits: renderedCount,
      hasGroove: Boolean(spec.groove && !args.noGroove),
      bytes: stat.bytes,
      peakBeforeLimiter: stat.peakBefore,
      gainScale: stat.scale,
    },
    null,
    2
  )
);
