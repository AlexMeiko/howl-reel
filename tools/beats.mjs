#!/usr/bin/env node
/**
 * 啸月 · Howl（howl-reel）零依赖 STFT 鼓点与音乐节奏分析器
 *
 * 将 BGM（WAV 原生纯 JS 解码；MP3/M4A/AAC/OGG/FLAC/MP4 自动调用 ffmpeg 解码）
 * 经由 Hann 窗 Radix-2 STFT + 三频段对数频谱通量（Spectral Flux）+ 自适应峰值拾取
 * + 自相关 BPM / 4/4 小节重拍对齐 + RMS 段落/Drop 检测，输出确定性 `beats.json`。
 *
 * 用法：
 *   node tools/beats.mjs reel-out/bgm.mp3 --out reel-out/beats.json
 *   node tools/beats.mjs bgm.wav --out reel-out/beats.json [--bpm 124] [--beats-per-bar 4] [--start 0] [--duration 45]
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";

const TARGET_SR = 22050;
const FFT_SIZE = 1024;
const HOP_SIZE = 256; // ~11.61ms per frame (finer than 60fps 16.67ms)
const ENV_FPS = 30;   // compact 30Hz pure-f(t) quantized envelope (linearly interpolated to 60fps in kit.js)

function die(msg, code = 1) {
  console.error("[reel-beats] " + msg);
  process.exit(code);
}

function parseArgs(argv) {
  const args = {
    input: null,
    out: null,
    bpm: 0,
    minBpm: 72,
    maxBpm: 176,
    beatsPerBar: 4,
    start: 0,
    duration: 0,
    lead: 0.025,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v == null) die("missing value for " + a, 64);
      return v;
    };
    if (a === "--out" || a === "-o") args.out = next();
    else if (a.startsWith("--out=")) args.out = a.slice("--out=".length);
    else if (a === "--bpm") args.bpm = Number(next());
    else if (a.startsWith("--bpm=")) args.bpm = Number(a.slice("--bpm=".length));
    else if (a === "--min-bpm") args.minBpm = Number(next());
    else if (a.startsWith("--min-bpm=")) args.minBpm = Number(a.slice("--min-bpm=".length));
    else if (a === "--max-bpm") args.maxBpm = Number(next());
    else if (a.startsWith("--max-bpm=")) args.maxBpm = Number(a.slice("--max-bpm=".length));
    else if (a === "--beats-per-bar") args.beatsPerBar = Math.max(2, Math.round(Number(next()) || 4));
    else if (a.startsWith("--beats-per-bar=")) args.beatsPerBar = Math.max(2, Math.round(Number(a.slice("--beats-per-bar=".length)) || 4));
    else if (a === "--start") args.start = Math.max(0, Number(next()) || 0);
    else if (a.startsWith("--start=")) args.start = Math.max(0, Number(a.slice("--start=".length)) || 0);
    else if (a === "--duration") args.duration = Math.max(0, Number(next()) || 0);
    else if (a.startsWith("--duration=")) args.duration = Math.max(0, Number(a.slice("--duration=".length)) || 0);
    else if (a === "--lead") args.lead = Number(next());
    else if (a.startsWith("--lead=")) args.lead = Number(a.slice("--lead=".length));
    else if (a === "-h" || a === "--help") args.help = true;
    else if (!a.startsWith("-") && !args.input) args.input = a;
    else die("unknown argument: " + a, 64);
  }
  return args;
}

function findFfmpeg() {
  const isWin = process.platform === "win32";
  const exe = isWin ? "ffmpeg.exe" : "ffmpeg";
  const candidates = [
    process.env.REEL_FFMPEG,
    join(process.cwd(), ".reel-tools", "bin", exe),
    join(process.cwd(), "reel-out", ".bin", exe),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  const probe = spawnSync(isWin ? "where" : "which", ["ffmpeg"], { encoding: "utf8", stdio: "pipe" });
  if (probe.status === 0 && probe.stdout) {
    const first = probe.stdout.trim().split(/\r?\n/)[0];
    if (first && existsSync(first)) return first;
  }
  return null;
}

/**
 * 原生纯 JS WAV 解码器（支持 PCM 8/16/24/32-bit 及 IEEE Float 32-bit），
 * 无需外部 ffmpeg 即可离线解码标准 WAV 并下混重采样至 TARGET_SR。
 */
function decodeWavNative(absPath, startSec, durationSec) {
  const buf = readFileSync(absPath);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }
  let fmt = null;
  let dataOffset = -1;
  let dataSize = 0;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const sz = buf.readUInt32LE(off + 4);
    off += 8;
    if (id === "fmt " && sz >= 16) {
      fmt = {
        audioFormat: buf.readUInt16LE(off),
        channels: buf.readUInt16LE(off + 2),
        sampleRate: buf.readUInt32LE(off + 4),
        blockAlign: buf.readUInt16LE(off + 12),
        bitsPerSample: buf.readUInt16LE(off + 14),
      };
    } else if (id === "data") {
      dataOffset = off;
      dataSize = Math.min(sz, buf.length - off);
      break;
    }
    off += sz + (sz & 1);
  }
  if (!fmt || dataOffset < 0 || fmt.channels < 1 || fmt.sampleRate < 1000) return null;
  const isPcm = fmt.audioFormat === 1;
  const isFloat = fmt.audioFormat === 3 && fmt.bitsPerSample === 32;
  if (!isPcm && !isFloat) return null;

  const bytesPerSample = fmt.bitsPerSample / 8;
  const frameBytes = fmt.channels * bytesPerSample;
  if (!(frameBytes > 0)) return null;

  const totalFrames = Math.floor(dataSize / frameBytes);
  const startFrame = Math.min(totalFrames, Math.max(0, Math.floor(startSec * fmt.sampleRate)));
  const maxFrames =
    durationSec > 0 ? Math.min(totalFrames - startFrame, Math.floor(durationSec * fmt.sampleRate)) : totalFrames - startFrame;
  if (maxFrames <= 0) die("WAV audio slice is empty");

  const monoSrc = new Float32Array(maxFrames);
  const invCh = 1 / fmt.channels;
  let pos = dataOffset + startFrame * frameBytes;
  for (let i = 0; i < maxFrames; i++) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c++) {
      let v = 0;
      if (isFloat) {
        v = buf.readFloatLE(pos);
      } else if (fmt.bitsPerSample === 16) {
        v = buf.readInt16LE(pos) / 32768;
      } else if (fmt.bitsPerSample === 8) {
        v = (buf.readUInt8(pos) - 128) / 128;
      } else if (fmt.bitsPerSample === 24) {
        let x = buf[pos] | (buf[pos + 1] << 8) | (buf[pos + 2] << 16);
        if (x & 0x800000) x |= 0xff000000;
        v = x / 8388608;
      } else if (fmt.bitsPerSample === 32) {
        v = buf.readInt32LE(pos) / 2147483648;
      }
      sum += v;
      pos += bytesPerSample;
    }
    monoSrc[i] = sum * invCh;
  }

  const realDuration = maxFrames / fmt.sampleRate;
  if (fmt.sampleRate === TARGET_SR) {
    return { pcm: monoSrc, sampleRate: TARGET_SR, duration: realDuration, decoder: "native-wav" };
  }

  // 带箱形抗混叠平均的重采样至 TARGET_SR
  const ratio = fmt.sampleRate / TARGET_SR;
  const outLen = Math.max(1, Math.floor(maxFrames / ratio));
  const out = new Float32Array(outLen);
  if (ratio > 1.05) {
    for (let i = 0; i < outLen; i++) {
      const s0 = Math.floor(i * ratio);
      const s1 = Math.min(maxFrames, Math.max(s0 + 1, Math.floor((i + 1) * ratio)));
      let acc = 0;
      for (let j = s0; j < s1; j++) acc += monoSrc[j];
      out[i] = acc / (s1 - s0);
    }
  } else {
    for (let i = 0; i < outLen; i++) {
      const f = i * ratio;
      const idx = Math.floor(f);
      const frac = f - idx;
      const a = monoSrc[Math.min(maxFrames - 1, idx)];
      const b = monoSrc[Math.min(maxFrames - 1, idx + 1)];
      out[i] = a + (b - a) * frac;
    }
  }
  return { pcm: out, sampleRate: TARGET_SR, duration: realDuration, decoder: "native-wav" };
}

function decodeViaFfmpeg(absPath, startSec, durationSec) {
  const ff = findFfmpeg();
  if (!ff) {
    const ext = extname(absPath).toLowerCase();
    die(
      `需要 ffmpeg 解码 ${ext || "压缩音频"} 文件，但未在 $PWD/.reel-tools/bin/ 或 PATH 中找到 ffmpeg。` +
        "（标准 PCM WAV 可零依赖直接分析；压缩格式如 MP3/M4A/MP4 请先安装 ffmpeg 或转成 WAV。）"
    );
  }
  const ffArgs = ["-v", "error", "-i", absPath];
  if (startSec > 0) ffArgs.push("-ss", String(startSec));
  if (durationSec > 0) ffArgs.push("-t", String(durationSec));
  ffArgs.push("-vn", "-ac", "1", "-ar", String(TARGET_SR), "-f", "f32le", "pipe:1");

  const res = spawnSync(ff, ffArgs, { maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  if (res.status !== 0) {
    die("ffmpeg 解码失败: " + String(res.stderr || "").trim().slice(-600));
  }
  const raw = res.stdout;
  const count = Math.floor(raw.byteLength / 4);
  if (count < FFT_SIZE) die("音频过短，无法进行 STFT 分析");
  const pcm = new Float32Array(count);
  for (let i = 0; i < count; i++) pcm[i] = raw.readFloatLE(i * 4);
  return { pcm, sampleRate: TARGET_SR, duration: count / TARGET_SR, decoder: "ffmpeg" };
}

function loadMonoPcm(absPath, startSec, durationSec) {
  if (extname(absPath).toLowerCase() === ".wav") {
    const native = decodeWavNative(absPath, startSec, durationSec);
    if (native) return native;
  }
  return decodeViaFfmpeg(absPath, startSec, durationSec);
}

/** 预计算 Radix-2 Cooley-Tukey FFT 表 */
function createFft(n) {
  const bits = Math.round(Math.log2(n));
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = r;
  }
  const cos = new Float32Array(n / 2);
  const sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    const ang = (-2 * Math.PI * i) / n;
    cos[i] = Math.cos(ang);
    sin[i] = Math.sin(ang);
  }
  const hann = new Float32Array(n);
  for (let i = 0; i < n; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));

  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const mag = new Float32Array(n / 2 + 1);

  return {
    mag,
    computeMag(pcm, offset) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        re[j] = (pcm[offset + i] || 0) * hann[i];
        im[j] = 0;
      }
      for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        const step = n / len;
        for (let i = 0; i < n; i += len) {
          for (let j = 0; j < half; j++) {
            const idx = j * step;
            const wr = cos[idx];
            const wi = sin[idx];
            const a = i + j;
            const b = a + half;
            const tr = wr * re[b] - wi * im[b];
            const ti = wr * im[b] + wi * re[b];
            re[b] = re[a] - tr;
            im[b] = im[a] - ti;
            re[a] += tr;
            im[a] += ti;
          }
        }
      }
      const inv = 1 / n;
      for (let k = 0; k <= n / 2; k++) {
        mag[k] = Math.hypot(re[k], im[k]) * inv;
      }
      return mag;
    },
  };
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const copy = Array.from(arr).sort((a, b) => a - b);
  const idx = Math.min(copy.length - 1, Math.max(0, Math.floor((copy.length - 1) * p)));
  return copy[idx];
}

function normalizeRobust(arr) {
  const n = arr.length;
  const out = new Float32Array(n);
  const pos = [];
  for (let i = 0; i < n; i++) if (arr[i] > 1e-9) pos.push(arr[i]);
  if (!pos.length) return out;
  const scale = Math.max(1e-9, percentile(pos, 0.985));
  for (let i = 0; i < n; i++) out[i] = Math.min(1.25, arr[i] / scale);
  return out;
}

function pickPeaks(curve, frameSec, opts) {
  const { winFrames = 10, delta = 0.12, floor = 0.08, minGapSec = 0.16, attackShiftSec = 0 } = opts;
  const n = curve.length;
  const peaks = [];
  const minGapFrames = Math.max(1, Math.round(minGapSec / frameSec));
  let lastIdx = -minGapFrames * 2;

  for (let i = 1; i < n - 1; i++) {
    const v = curve[i];
    if (v < floor || v < curve[i - 1] || v < curve[i + 1]) continue;
    // 局部窗口均值（动态自适应阈值，静音前奏与爆裂副歌均可检出）
    const a = Math.max(0, i - winFrames);
    const b = Math.min(n - 1, i + winFrames);
    let sum = 0;
    for (let j = a; j <= b; j++) sum += curve[j];
    const mean = sum / (b - a + 1);
    if (v < mean + delta) continue;

    if (i - lastIdx < minGapFrames) {
      if (peaks.length && v > peaks[peaks.length - 1].raw) {
        peaks.pop();
      } else {
        continue;
      }
    }
    // 抛物线亚帧插值，突破 HOP 步长限制（精度 < 5ms）
    const y0 = curve[i - 1];
    const y1 = v;
    const y2 = curve[i + 1];
    const denom = y0 - 2 * y1 + y2;
    const shift = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / denom)) : 0;
    const t = Math.max(0, (i + shift) * frameSec + attackShiftSec);
    peaks.push({ idx: i, t, raw: v });
    lastIdx = i;
  }

  let maxRaw = 1e-9;
  for (const p of peaks) if (p.raw > maxRaw) maxRaw = p.raw;
  return peaks.map((p) => ({
    t: Number(p.t.toFixed(3)),
    s: Number(Math.min(1, p.raw / maxRaw).toFixed(3)),
  }));
}

function estimateBpm(novelty, frameSec, minBpm, maxBpm, forcedBpm) {
  if (forcedBpm > 0) return Number(forcedBpm.toFixed(2));
  const n = novelty.length;
  const minLag = Math.max(2, Math.floor(60 / maxBpm / frameSec));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(60 / minBpm / frameSec));
  if (maxLag <= minLag) return 120;

  // 预计算自相关表（覆盖 1x / 2x / 4x / 8x 小节与双小节乐句谐波，彻底避免 3-3-2 切分底鼓误判为 2/3 速）
  const acMax = Math.min(n - 2, maxLag * 8 + 4);
  const acAt = (lagFloat) => {
    const L = Math.round(lagFloat);
    if (L <= 0 || L >= n - 1) return 0;
    let sum = 0;
    const len = n - L;
    for (let i = 0; i < len; i++) sum += novelty[i] * novelty[i + L];
    return sum / Math.max(1, len);
  };
  const acCache = new Map();
  const getAc = (L) => {
    if (L <= 0 || L >= n - 1 || L > acMax) return 0;
    let v = acCache.get(L);
    if (v === undefined) {
      v = acAt(L);
      acCache.set(L, v);
    }
    return v;
  };
  const getAcSmooth = (lagFloat) => {
    const L = Math.round(lagFloat);
    return Math.max(getAc(L - 1), getAc(L), getAc(L + 1));
  };

  let bestBpm = 120;
  let bestScore = -1;
  for (let bpmCand = minBpm; bpmCand <= maxBpm; bpmCand += 0.5) {
    const lag = 60 / bpmCand / frameSec;
    const h1 = getAcSmooth(lag);
    const h2 = getAcSmooth(lag * 2);
    const h4 = getAcSmooth(lag * 4);
    const h8 = getAcSmooth(lag * 8);
    // 温和的 120 BPM 心理声学先验 + 4拍小节与8拍乐句周期重权
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpmCand / 120) / 0.55, 2));
    const score = (0.90 * h1 + 0.80 * h2 + 1.35 * h4 + 0.85 * h8) * (0.70 + 0.30 * prior);
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpmCand;
    }
  }

  // 在最佳 BPM ±2.5% 窗口内做亚毫秒级网格精调
  const approxPeriod = 60 / bestBpm;
  const lo = Math.max(60 / maxBpm, approxPeriod * 0.975);
  const hi = Math.min(60 / minBpm, approxPeriod * 1.025);
  let finePeriod = approxPeriod;
  let fineBest = -1;

  for (let p = lo; p <= hi; p += 0.0005) {
    const steps = 16;
    for (let phIdx = 0; phIdx < steps; phIdx++) {
      const ph = (phIdx / steps) * p;
      let acc = 0;
      let cnt = 0;
      for (let t = ph; t < n * frameSec; t += p) {
        const idx = Math.round(t / frameSec);
        if (idx >= 0 && idx < n) {
          acc += novelty[idx];
          cnt++;
        }
      }
      const avg = acc / Math.max(1, cnt);
      if (avg > fineBest) {
        fineBest = avg;
        finePeriod = p;
      }
    }
  }

  const rawBpm = 60 / finePeriod;
  const snapped = Math.abs(rawBpm - Math.round(rawBpm)) <= 0.35 ? Math.round(rawBpm) : Math.round(rawBpm * 2) / 2;
  return Number(snapped.toFixed(2));
}

function alignBeatGrid(novelty, kickNorm, rmsSmooth, duration, frameSec, bpm, beatsPerBar, kicks, attackShiftSec = 0) {
  const period = 60 / bpm;
  const n = novelty.length;

  // 在 1 个拍周期内以 2ms 步长寻找最优起始相位（补偿 STFT 窗中心偏移）
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let ph = 0; ph < period; ph += 0.002) {
    let score = 0;
    let cnt = 0;
    for (let t = ph; t < duration; t += period) {
      const f = (t - attackShiftSec) / frameSec;
      const idx = Math.round(f);
      if (idx >= 0 && idx < n) {
        const local = Math.max(
          novelty[Math.max(0, idx - 1)],
          novelty[idx],
          novelty[Math.min(n - 1, idx + 1)]
        );
        score += local;
        cnt++;
      }
    }
    const avg = score / Math.max(1, cnt);
    if (avg > bestPhaseScore) {
      bestPhaseScore = avg;
      bestPhase = ph;
    }
  }

  // 若第一个真实 kick 极贴近该相位（<= 35ms），微调相位对齐首个强 kick
  if (kicks.length) {
    const firstKick = kicks[0].t;
    const mod = ((firstKick - bestPhase) % period + period) % period;
    const delta = mod > period / 2 ? mod - period : mod;
    if (Math.abs(delta) <= 0.035) {
      bestPhase = ((bestPhase + delta) % period + period) % period;
    }
  }

  // 确定小节第 1 拍（Downbeat 相位 0..beatsPerBar-1）
  const rawBeats = [];
  for (let t = bestPhase; t < duration - 0.01; t += period) {
    const idx = Math.min(n - 1, Math.max(0, Math.round((t - attackShiftSec) / frameSec)));
    const s = Math.max(
      novelty[Math.max(0, idx - 1)],
      novelty[idx],
      novelty[Math.min(n - 1, idx + 1)]
    );
    const k = Math.max(
      kickNorm[Math.max(0, idx - 1)],
      kickNorm[idx],
      kickNorm[Math.min(n - 1, idx + 1)]
    );
    rawBeats.push({ t, s, k, idx });
  }

  let bestBarOffset = 0;
  let bestBarScore = -1;
  for (let off = 0; off < beatsPerBar; off++) {
    let sc = 0;
    let cnt = 0;
    for (let i = off; i < rawBeats.length; i += beatsPerBar) {
      const b = rawBeats[i];
      const prevRms = rmsSmooth[Math.max(0, b.idx - Math.round(0.4 / frameSec))];
      const nextRms = rmsSmooth[Math.min(n - 1, b.idx + Math.round(0.4 / frameSec))];
      const energyJump = Math.max(0, nextRms - prevRms);
      sc += b.k * 1.2 + b.s * 0.6 + energyJump * 1.5;
      cnt++;
    }
    const avg = sc / Math.max(1, cnt);
    if (avg > bestBarScore) {
      bestBarScore = avg;
      bestBarOffset = off;
    }
  }

  let maxS = 1e-9;
  for (const b of rawBeats) if (b.s > maxS) maxS = b.s;

  const beats = [];
  const downbeats = [];
  for (let i = 0; i < rawBeats.length; i++) {
    const rel = i - bestBarOffset;
    const inBar = (((rel % beatsPerBar) + beatsPerBar) % beatsPerBar) + 1;
    const bar = Math.floor(rel / beatsPerBar) + 1;
    const t = Number(rawBeats[i].t.toFixed(3));
    const s = Number(Math.min(1, rawBeats[i].s / maxS).toFixed(3));
    beats.push({ i, t, bar: bar < 1 ? 0 : bar, inBar, s });
    if (inBar === 1 && bar >= 1) downbeats.push(t);
  }
  return { beats, downbeats, period, firstDownbeat: downbeats[0] ?? 0 };
}

function detectDropsAndSections(rmsSmooth, duration, frameSec, downbeats, beats, attackShiftSec = 0) {
  const n = rmsSmooth.length;
  // 自适应结构窗口（短曲 1.6s，长宣传片自动放宽至 3.2s，过滤口播停顿与单小节过花）
  const winSec = Math.min(3.2, Math.max(1.6, duration * 0.04));
  const win = Math.max(4, Math.round(winSec / frameSec));
  const minDropGap = duration > 45 ? 10.0 : 4.5;
  const peakE = Math.max(0.3, percentile(rmsSmooth, 0.96));
  const drops = [];
  const candidates = [];

  for (let i = win; i < n - win; i++) {
    let before = 0;
    let after = 0;
    for (let j = i - win; j < i; j++) before += rmsSmooth[j];
    for (let j = i; j < i + win; j++) after += rmsSmooth[j];
    before /= win;
    after /= win;
    const jump = after - before;
    if (jump >= 0.16 && after >= peakE * 0.62) {
      candidates.push({ t: i * frameSec + attackShiftSec, jump, after });
    }
  }

  // 非极大抑制（按曲长最小间隔去重），并吸附到最近的 downbeat / beat
  candidates.sort((a, b) => b.jump - a.jump);
  const chosen = [];
  for (const c of candidates) {
    if (c.t < 2.0 || c.t > duration - 3.0) continue;
    if (chosen.some((x) => Math.abs(x.t - c.t) < minDropGap)) continue;
    let snapped = c.t;
    let bestDist = 0.45;
    for (const db of downbeats) {
      const d = Math.abs(db - c.t);
      if (d < bestDist) {
        bestDist = d;
        snapped = db;
      }
    }
    if (bestDist === 0.45) {
      for (const b of beats) {
        const d = Math.abs(b.t - c.t);
        if (d < 0.25) {
          bestDist = d;
          snapped = b.t;
        }
      }
    }
    chosen.push({ t: Number(snapped.toFixed(3)), jump: c.jump });
  }
  chosen.sort((a, b) => a.t - b.t);
  for (const c of chosen) drops.push(c.t);

  // 划分易读音乐段落（基于 Drop + 明显安静尾声，避免每段乱标 drop）
  const cuts = [0, ...drops, Number(duration.toFixed(3))];
  // 检查末尾是否存在持续低能量淡出尾声
  if (duration > 18) {
    let tailStart = duration;
    for (let i = n - 1; i >= Math.floor(n * 0.75); i--) {
      if (rmsSmooth[i] >= peakE * 0.38) {
        tailStart = Math.min(duration, (i + 1) * frameSec + attackShiftSec);
        break;
      }
    }
    if (duration - tailStart >= 3.0 && cuts[cuts.length - 2] < tailStart - 4.0) {
      let snapTail = tailStart;
      let bd = 0.6;
      for (const db of downbeats) {
        if (Math.abs(db - tailStart) < bd) { bd = Math.abs(db - tailStart); snapTail = db; }
      }
      cuts.splice(cuts.length - 1, 0, Number(snapTail.toFixed(3)));
    }
  }

  const sections = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const t0 = cuts[i];
    const t1 = cuts[i + 1];
    if (t1 - t0 < 0.5) continue;
    const f0 = Math.max(0, Math.floor(t0 / frameSec));
    const f1 = Math.min(n, Math.ceil(t1 / frameSec));
    let sum = 0;
    for (let k = f0; k < f1; k++) sum += rmsSmooth[k];
    const avgE = sum / Math.max(1, f1 - f0);
    let label = "groove";
    if (i === 0 && avgE < peakE * 0.62 && drops.length) label = "intro";
    else if (i === cuts.length - 2 && avgE < peakE * 0.45) label = "outro";
    else if (drops.includes(t0) && avgE >= peakE * 0.52) label = "drop";
    else if (avgE < peakE * 0.42) label = "breakdown";
    sections.push({
      label,
      t: [Number(t0.toFixed(3)), Number(t1.toFixed(3))],
      energy: Number(avgE.toFixed(3)),
    });
  }
  return { drops, sections };
}

function resampleEnvelope(src, srcFrameSec, duration, outFps, attackShiftSec = 0) {
  const count = Math.max(1, Math.ceil(duration * outFps) + 1);
  const out = new Array(count);
  const n = src.length;
  for (let i = 0; i < count; i++) {
    const t = i / outFps;
    const f = (t - attackShiftSec) / srcFrameSec;
    const idx = Math.floor(f);
    const frac = f - idx;
    const a = src[Math.min(n - 1, Math.max(0, idx))];
    const b = src[Math.min(n - 1, Math.max(0, idx + 1))];
    const v = a + (b - a) * frac;
    out[i] = Math.max(0, Math.min(100, Math.round(v * 100)));
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.input) {
  console.log(`Usage: node tools/beats.mjs <bgm.mp3|bgm.wav|video.mp4> [--out reel-out/beats.json]
  --bpm N            override estimated BPM
  --min-bpm N        minimum BPM search bound (default 72)
  --max-bpm N        maximum BPM search bound (default 176)
  --beats-per-bar N  time signature numerator (default 4)
  --start SEC        slice audio starting at SEC (default 0)
  --duration SEC     analyze only SEC seconds (default full track)
  --lead SEC         default visual anticipation lead written into beats.json (default 0.025)`);
  process.exit(args.help ? 0 : 64);
}

const absInput = resolve(args.input);
if (!existsSync(absInput)) die("audio file not found: " + absInput);

const outPath = resolve(args.out || join(dirname(absInput), "beats.json"));
mkdirSync(dirname(outPath), { recursive: true });

const { pcm, sampleRate, duration, decoder } = loadMonoPcm(absInput, args.start, args.duration);
const frameSec = HOP_SIZE / sampleRate;
const numFrames = Math.max(1, Math.floor((pcm.length - FFT_SIZE) / HOP_SIZE) + 1);

const fft = createFft(FFT_SIZE);
const binOf = (hz) => Math.min(FFT_SIZE / 2, Math.max(1, Math.round((hz * FFT_SIZE) / sampleRate)));
const KICK_LO = binOf(30),  KICK_HI = binOf(130);
const SNARE_LO = binOf(300), SNARE_HI = binOf(3200);
const HIHAT_LO = binOf(5500), HIHAT_HI = binOf(10500);

const prevLog = new Float32Array(FFT_SIZE / 2 + 1);
const kickFlux = new Float32Array(numFrames);
const snareFlux = new Float32Array(numFrames);
const hihatFlux = new Float32Array(numFrames);
const rmsRaw = new Float32Array(numFrames);

for (let m = 0; m < numFrames; m++) {
  const off = m * HOP_SIZE;
  // RMS 帧能量
  let sq = 0;
  for (let i = 0; i < FFT_SIZE; i++) {
    const s = pcm[off + i] || 0;
    sq += s * s;
  }
  rmsRaw[m] = Math.sqrt(sq / FFT_SIZE);

  // STFT 幅度谱 -> 对数压缩 -> 三频段半波整流频谱通量
  const mag = fft.computeMag(pcm, off);
  let kf = 0, sf = 0, hf = 0;
  for (let k = 1; k <= FFT_SIZE / 2; k++) {
    const lm = Math.log1p(100 * mag[k]);
    const diff = m === 0 ? 0 : Math.max(0, lm - prevLog[k]);
    prevLog[k] = lm;
    if (k >= KICK_LO && k <= KICK_HI) kf += diff;
    else if (k >= SNARE_LO && k <= SNARE_HI) sf += diff;
    else if (k >= HIHAT_LO && k <= HIHAT_HI) hf += diff;
  }
  kickFlux[m] = kf / (KICK_HI - KICK_LO + 1);
  snareFlux[m] = sf / (SNARE_HI - SNARE_LO + 1);
  hihatFlux[m] = hf / (HIHAT_HI - HIHAT_LO + 1);
}

const kickNorm = normalizeRobust(kickFlux);
const snareNorm = normalizeRobust(snareFlux);
const hihatNorm = normalizeRobust(hihatFlux);

// 先平滑 RMS 帧能量（约 0.60s 滑动均值），再按平滑后 95 分位归一化（避免单帧鼓尖峰把整曲段落能量压扁）
const rmsRawSmooth = new Float32Array(numFrames);
const rWin = Math.max(2, Math.round(0.30 / frameSec));
for (let m = 0; m < numFrames; m++) {
  const a = Math.max(0, m - rWin);
  const b = Math.min(numFrames - 1, m + rWin);
  let sum = 0;
  for (let j = a; j <= b; j++) sum += rmsRaw[j];
  rmsRawSmooth[m] = sum / (b - a + 1);
}
const rmsSmooth = normalizeRobust(rmsRawSmooth);
for (let m = 0; m < numFrames; m++) rmsSmooth[m] = Math.min(1, rmsSmooth[m]);

// 综合起振新奇度曲线（同时剔除低频对中频的轻微串扰）
const kickClean = new Float32Array(numFrames);
const snareClean = new Float32Array(numFrames);
const novelty = new Float32Array(numFrames);
for (let m = 0; m < numFrames; m++) {
  kickClean[m] = kickNorm[m] >= snareNorm[m] * 0.42 ? kickNorm[m] : kickNorm[m] * 0.25;
  snareClean[m] =
    snareNorm[m] >= kickNorm[m] * 0.55 && snareNorm[m] >= hihatNorm[m] * 0.65
      ? snareNorm[m]
      : snareNorm[m] * 0.25;
  novelty[m] = 0.58 * kickClean[m] + 0.32 * snareClean[m] + 0.10 * hihatNorm[m];
}

// 帧时间戳基准：帧 m 覆盖 [m*HOP, m*HOP+FFT_SIZE)，Hann 窗中心位于 +0.5*FFT_SIZE，
// 半波差分通量峰值约落在窗中心后 +0.16*FFT_SIZE 处，补偿至真实起振前沿可压至 < 5ms 误差
const attackShiftSec = (FFT_SIZE / sampleRate) * 0.54;
const kicks = pickPeaks(kickClean, frameSec, { winFrames: 10, delta: 0.18, floor: 0.18, minGapSec: 0.16, attackShiftSec });
const snares = pickPeaks(snareClean, frameSec, { winFrames: 10, delta: 0.24, floor: 0.26, minGapSec: 0.16, attackShiftSec });
const hihats = pickPeaks(hihatNorm, frameSec, { winFrames: 8, delta: 0.22, floor: 0.20, minGapSec: 0.10, attackShiftSec });

const bpm = estimateBpm(novelty, frameSec, args.minBpm, args.maxBpm, args.bpm);
const grid = alignBeatGrid(novelty, kickClean, rmsSmooth, duration, frameSec, bpm, args.beatsPerBar, kicks, attackShiftSec);
const { drops, sections } = detectDropsAndSections(rmsSmooth, duration, frameSec, grid.downbeats, grid.beats, attackShiftSec);

/**
 * 自动识别曲目结构提示（供无听觉模型与分段制作避雷）：
 * 1. longDrumlessIntro / recommendedStart：定位持续强鼓进场点，前推 1 小节给出建议起切点，防止把 20–35s 无鼓环境前奏原样塞进片头；
 * 2. drumWallWarning：识别从 0s 起全程满能量轰炸、缺乏起落呼吸的重鼓墙夜店曲。
 */
function analyzeTrackStructure(kicksArr, downbeatsArr, beatPeriodSec, beatsPerBarNum, rmsArr, frameStepSec, totalDur) {
  const barSec = Math.max(0.5, beatPeriodSec * beatsPerBarNum);
  let firstStrongKick = null;
  for (let i = 0; i < kicksArr.length; i++) {
    const k = kicksArr[i];
    if (k.s < 0.65) continue;
    let count = 1;
    for (let j = i + 1; j < kicksArr.length && kicksArr[j].t <= k.t + 4.0; j++) {
      if (kicksArr[j].s >= 0.55) count++;
    }
    if (count >= 3) {
      firstStrongKick = k.t;
      break;
    }
  }
  let firstStrongDownbeat = firstStrongKick;
  if (firstStrongKick != null && downbeatsArr.length) {
    let best = downbeatsArr[0];
    let bestErr = Math.abs(best - firstStrongKick);
    for (const db of downbeatsArr) {
      const err = Math.abs(db - firstStrongKick);
      if (err < bestErr) {
        bestErr = err;
        best = db;
      }
    }
    if (bestErr <= barSec * 0.4) firstStrongDownbeat = best;
  }
  const longDrumlessIntro = firstStrongDownbeat != null && firstStrongDownbeat > barSec * 2.5;
  const recommendedStart = longDrumlessIntro
    ? Number(Math.max(0, firstStrongDownbeat - barSec).toFixed(3))
    : 0;

  // 能量动态与前 4s 重鼓墙检测
  const n4 = Math.min(rmsArr.length, Math.max(1, Math.round(4.0 / frameStepSec)));
  let sum4 = 0;
  for (let m = 0; m < n4; m++) sum4 += rmsArr[m];
  const openingEnergy = n4 > 0 ? sum4 / n4 : 0;
  const sortedRms = Array.from(rmsArr).sort((a, b) => a - b);
  const p10 = sortedRms.length ? sortedRms[Math.floor(sortedRms.length * 0.1)] : 0;
  const p90 = sortedRms.length ? sortedRms[Math.min(sortedRms.length - 1, Math.floor(sortedRms.length * 0.9))] : 0;
  const strongKicks4s = kicksArr.filter((k) => k.t <= 4.0 && k.s >= 0.65).length;
  const drumWallWarning = totalDur >= 8 && openingEnergy >= 0.78 && p90 - p10 < 0.24 && strongKicks4s >= 6;

  return {
    firstStrongKick: firstStrongKick != null ? Number(firstStrongKick.toFixed(3)) : null,
    firstStrongDownbeat: firstStrongDownbeat != null ? Number(firstStrongDownbeat.toFixed(3)) : null,
    recommendedStart,
    longDrumlessIntro,
    drumWallWarning,
    openingEnergy: Number(openingEnergy.toFixed(3)),
    dynamicRange: Number((p90 - p10).toFixed(3)),
  };
}

const structure = analyzeTrackStructure(kicks, grid.downbeats, grid.period, args.beatsPerBar, rmsSmooth, frameSec, duration);

// 构建适合视觉呼吸的 30Hz 确定性脉冲包络（对瞬态加 90ms 指数衰减尾迹，60fps 渲染丝滑不闪烁）
function smoothImpulseCurve(normArr, decaySec) {
  const out = new Float32Array(numFrames);
  const alpha = Math.exp(-frameSec / Math.max(0.02, decaySec));
  let cur = 0;
  for (let m = 0; m < numFrames; m++) {
    const v = Math.min(1, normArr[m]);
    cur = Math.max(v, cur * alpha);
    out[m] = cur;
  }
  return out;
}

const kickEnv = resampleEnvelope(smoothImpulseCurve(kickClean, 0.11), frameSec, duration, ENV_FPS, attackShiftSec);
const snareEnv = resampleEnvelope(smoothImpulseCurve(snareClean, 0.09), frameSec, duration, ENV_FPS, attackShiftSec);
const energyEnv = resampleEnvelope(rmsSmooth, frameSec, duration, ENV_FPS, attackShiftSec);

const relAudio = relative(dirname(outPath), absInput).replace(/\\/g, "/");
const payload = {
  version: 1,
  audio: relAudio && !relAudio.startsWith("..") ? relAudio : basename(absInput),
  decoder,
  duration: Number(duration.toFixed(3)),
  startOffset: args.start,
  bpm,
  beatsPerBar: args.beatsPerBar,
  beatPeriod: Number(grid.period.toFixed(4)),
  firstDownbeat: Number(grid.firstDownbeat.toFixed(3)),
  visualLead: args.lead,
  downbeats: grid.downbeats,
  drops,
  sections,
  structure,
  beats: grid.beats,
  kicks,
  snares,
  hihats,
  envFps: ENV_FPS,
  kickEnv,
  snareEnv,
  energyEnv,
};

writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");

console.log(
  JSON.stringify(
    {
      ok: true,
      out: outPath,
      audio: payload.audio,
      decoder,
      duration: payload.duration,
      bpm: payload.bpm,
      beats: payload.beats.length,
      downbeats: payload.downbeats.length,
      drops: payload.drops,
      kicks: payload.kicks.length,
      snares: payload.snares.length,
      structure: payload.structure,
      sections: payload.sections,
    },
    null,
    2
  )
);
