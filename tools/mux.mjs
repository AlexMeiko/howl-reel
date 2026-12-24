#!/usr/bin/env node
/**
 * Mix picture + optional voice, SFX, and/or BGM. Captions are already in the picture
 * (panel/capture kit). Do not burn libass unless --burn.
 *
 *   # 口播混流（默认单声道 48 kHz，-18.7 LUFS，严禁截断口播）
 *   node mux.mjs --video scene.mp4 --audio voice.wav --out scene-vo.mp4
 *
 *   # 拟音 SFX 单独混流（立体声 48 kHz，保留真实动态，不做 loudnorm 抬噪）
 *   node mux.mjs --video scene.mp4 --sfx sfx.wav --out scene-sfx.mp4
 *
 *   # 宣传片纯 BGM 混流（自动立体声 48 kHz，按画面时长自动裁切 + 尾声淡出）
 *   node mux.mjs --video scene.mp4 --bgm bgm.mp3 --out scene-bgm.mp4 [--bgm-start 0] [--bgm-fade 1.5] [--lufs -16]
 *
 *   # SFX + BGM 或 口播 + SFX + BGM 多轨混流
 *   node mux.mjs --video scene.mp4 --sfx sfx.wav --bgm bgm.mp3 --out scene-mix.mp4
 *   node mux.mjs --video scene.mp4 --audio voice.wav --sfx sfx.wav --bgm bgm.mp3 --out scene-mix.mp4
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

function findBin(name, envOverride) {
  const isWin = process.platform === "win32";
  const exe = isWin && !name.endsWith(".exe") ? name + ".exe" : name;
  const candidates = [
    envOverride,
    join(process.cwd(), ".reel-tools", "bin", exe),
    join(process.cwd(), "reel-out", ".bin", exe),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  const probe = spawnSync(isWin ? "where" : "which", [name], { encoding: "utf8", stdio: "pipe" });
  if (probe.status === 0 && probe.stdout) {
    const first = probe.stdout.trim().split(/\r?\n/)[0];
    if (first && existsSync(first)) return first;
  }
  return name;
}

const FFMPEG = findBin("ffmpeg", process.env.REEL_FFMPEG);
const FFPROBE = findBin("ffprobe", process.env.REEL_FFPROBE);

function parseArgs(argv) {
  const args = {
    video: null,
    audio: null,
    sfx: null,
    sfxGain: null,
    bgm: null,
    bgmStart: 0,
    bgmFade: 1.5,
    bgmGain: null,
    subs: null,
    out: null,
    burn: false,
    soft: false,
    lufs: null,
    keepStereo: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v == null) die("missing value for " + a);
      return v;
    };
    if (a === "--video") args.video = next();
    else if (a.startsWith("--video=")) args.video = a.slice("--video=".length);
    else if (a === "--audio") args.audio = next();
    else if (a.startsWith("--audio=")) args.audio = a.slice("--audio=".length);
    else if (a === "--sfx") args.sfx = next();
    else if (a.startsWith("--sfx=")) args.sfx = a.slice("--sfx=".length);
    else if (a === "--sfx-gain") args.sfxGain = Number(next());
    else if (a.startsWith("--sfx-gain=")) args.sfxGain = Number(a.slice("--sfx-gain=".length));
    else if (a === "--bgm") args.bgm = next();
    else if (a.startsWith("--bgm=")) args.bgm = a.slice("--bgm=".length);
    else if (a === "--bgm-start") args.bgmStart = Math.max(0, Number(next()) || 0);
    else if (a.startsWith("--bgm-start=")) args.bgmStart = Math.max(0, Number(a.slice("--bgm-start=".length)) || 0);
    else if (a === "--bgm-fade") args.bgmFade = Math.max(0, Number(next()) || 0);
    else if (a.startsWith("--bgm-fade=")) args.bgmFade = Math.max(0, Number(a.slice("--bgm-fade=".length)) || 0);
    else if (a === "--bgm-gain") args.bgmGain = Number(next());
    else if (a.startsWith("--bgm-gain=")) args.bgmGain = Number(a.slice("--bgm-gain=".length));
    else if (a === "--subs") args.subs = next();
    else if (a.startsWith("--subs=")) args.subs = a.slice("--subs=".length);
    else if (a === "--out" || a === "-o") args.out = next();
    else if (a.startsWith("--out=")) args.out = a.slice("--out=".length);
    else if (a === "--burn") args.burn = true;
    else if (a === "--soft") args.soft = true;
    else if (a === "--lufs") args.lufs = Number(next());
    else if (a.startsWith("--lufs=")) args.lufs = Number(a.slice("--lufs=".length));
    else if (a === "--keep-stereo") args.keepStereo = true;
    else if (a === "-h" || a === "--help") args.help = true;
    else die("unknown flag " + a, 64);
  }
  return args;
}

function run(cmd, argv) {
  return new Promise((resolveP, reject) => {
    const p = spawn(cmd, argv, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (c) => {
      err += c.toString();
    });
    p.on("error", (e) => reject(e));
    p.on("close", (code) => {
      if (code === 0) resolveP();
      else reject(new Error(cmd + " exited " + code + "\n" + err.slice(-2000)));
    });
  });
}

function probeDuration(file) {
  return new Promise((resolveP, reject) => {
    const p = spawn(
      FFPROBE,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => (out += c.toString()));
    p.stderr.on("data", (c) => (err += c.toString()));
    p.on("error", (e) => reject(e));
    p.on("close", (code) => {
      if (code !== 0) reject(new Error("ffprobe failed on " + file + "\n" + err.slice(-500)));
      else resolveP(Number(out.trim()) || 0);
    });
  });
}

function probeAudio(file) {
  return new Promise((resolveP, reject) => {
    const p = spawn(
      FFPROBE,
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=sample_rate,channels",
        "-of",
        "json",
        file,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => (out += c.toString()));
    p.stderr.on("data", (c) => (err += c.toString()));
    p.on("error", (e) => reject(e));
    p.on("close", (code) => {
      if (code !== 0) {
        reject(new Error("ffprobe failed on " + file + "\n" + err.slice(-500)));
        return;
      }
      let stream;
      try {
        const parsed = JSON.parse(out);
        stream = parsed.streams && parsed.streams[0];
      } catch (e) {
        reject(e);
        return;
      }
      if (!stream) {
        reject(new Error("ffprobe found no audio stream in " + file));
        return;
      }
      resolveP({
        sampleRate: Number(stream.sample_rate),
        channels: Number(stream.channels),
      });
    });
  });
}

function subtitlesFilter(abs) {
  const escaped = resolve(abs).replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
  return "subtitles=" + escaped;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.video || !args.out) {
  console.log(`Usage: node mux.mjs --video scene.mp4 [--audio voice.wav] [--sfx sfx.wav] [--bgm bgm.mp3] --out out.mp4
  --audio F         voice track (mono 48kHz, -18.7 LUFS by default; refuses to cut voice)
  --sfx F           UI/motion SFX track (stereo 48kHz, preserves natural dynamics without loudnorm pumping)
  --sfx-gain DB     SFX trim gain in dB (default 0 dB, or -3 dB when mixed under --audio voice)
  --bgm F           background music (auto stereo 48kHz, trimmed to video duration with smooth fade-out)
  --bgm-start SEC   start offset inside BGM file (default 0)
  --bgm-fade SEC    tail fade-out duration in seconds (default 1.5; 0 to disable)
  --bgm-gain DB     BGM level in dB when mixed with voice/SFX (default -18 under voice, -8 under SFX)
  --lufs N          loudnorm target for voice/BGM (default -18.7 for voice, -16 for BGM)
  --keep-stereo     keep stereo when using --audio alone
  --burn --subs F   optional ffmpeg/libass hard subtitle overlay
  --soft --subs F   optional mov_text subtitle track`);
  process.exit(args.help ? 0 : 64);
}

const video = resolve(args.video);
const outPath = resolve(args.out);
if (!existsSync(video)) die("video not found: " + video);
const audio = args.audio ? resolve(args.audio) : null;
const sfx = args.sfx ? resolve(args.sfx) : null;
const bgm = args.bgm ? resolve(args.bgm) : null;
const subs = args.subs ? resolve(args.subs) : null;
if (audio && !existsSync(audio)) die("audio not found: " + audio);
if (sfx && !existsSync(sfx)) die("sfx not found: " + sfx);
if (bgm && !existsSync(bgm)) die("bgm not found: " + bgm);
if (subs && !existsSync(subs)) die("subs not found: " + subs);
if ((args.burn || args.soft) && !subs) die("--burn/--soft needs --subs");

const hasAnyAudio = Boolean(audio || sfx || bgm);
const targetLufs = args.lufs != null ? args.lufs : bgm && !audio ? -16 : -18.7;
if (!(targetLufs < 0)) die("--lufs must be negative LUFS, got " + targetLufs);

mkdirSync(dirname(outPath), { recursive: true });

const videoDur = hasAnyAudio ? await probeDuration(video) : 0;
if (audio) {
  const audioDur = await probeDuration(audio);
  if (audioDur > videoDur + 0.05) {
    die(
      "audio " +
        audioDur.toFixed(3) +
        "s is longer than video " +
        videoDur.toFixed(3) +
        "s; refusing to cut the voice. Video may be longer (end hold)."
    );
  }
}

const ff = ["-y", "-i", video];
let nextIdx = 1;
const voiceIdx = audio ? nextIdx++ : -1;
if (audio) ff.push("-i", audio);
const sfxIdx = sfx ? nextIdx++ : -1;
if (sfx) ff.push("-i", sfx);
const bgmIdx = bgm ? nextIdx++ : -1;
if (bgm) {
  if (args.bgmStart > 0) ff.push("-ss", String(args.bgmStart));
  ff.push("-i", bgm);
}
const subsIdx = subs && args.soft ? nextIdx++ : -1;
if (subs && args.soft) ff.push("-i", subs);

ff.push("-map", "0:v:0");
if (args.burn && subs) {
  ff.push("-vf", subtitlesFilter(subs), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18");
} else {
  ff.push("-c:v", "copy");
}

let expectStereo = args.keepStereo;
const stems = [audio ? "voice" : null, sfx ? "sfx" : null, bgm ? "bgm" : null].filter(Boolean);

if (stems.length > 1) {
  // 多轨立体声混音（支持 Voice+SFX / SFX+BGM / Voice+BGM / Voice+SFX+BGM）
  expectStereo = true;
  const graphs = [];
  const mixInputs = [];
  if (audio) {
    graphs.push(`[${voiceIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[vo]`);
    mixInputs.push("[vo]");
  }
  if (sfx) {
    const sg = args.sfxGain != null ? args.sfxGain : audio ? -3 : 0;
    graphs.push(
      `[${sfxIdx}:a]atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume=${sg}dB[sx]`
    );
    mixInputs.push("[sx]");
  }
  if (bgm) {
    const bg = args.bgmGain != null ? args.bgmGain : audio ? -18 : -8;
    const fadeDur = Math.min(args.bgmFade, Math.max(0, videoDur * 0.4));
    const fadeStart = Math.max(0, videoDur - fadeDur);
    const bgmFilters = [
      `atrim=0:${videoDur.toFixed(3)}`,
      "asetpts=PTS-STARTPTS",
      "aformat=sample_rates=48000:channel_layouts=stereo",
      `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`,
      `volume=${bg}dB`,
    ];
    if (fadeDur > 0.02) bgmFilters.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeDur.toFixed(3)}`);
    graphs.push(`[${bgmIdx}:a]${bgmFilters.join(",")}[bg]`);
    mixInputs.push("[bg]");
  }
  graphs.push(`${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=longest:dropout_transition=2:normalize=0,atrim=0:${videoDur.toFixed(3)},alimiter=limit=0.95[aout]`);
  ff.push("-filter_complex", graphs.join(";"), "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2");
} else if (sfx) {
  // 纯拟音 SFX：立体声 48kHz，保持真实动态不经 loudnorm 抬噪
  expectStereo = true;
  const sg = args.sfxGain != null ? args.sfxGain : 0;
  const chain = `atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume=${sg}dB,alimiter=limit=0.95`;
  ff.push("-map", `${sfxIdx}:a:0`, "-af", chain, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2");
} else if (bgm) {
  // 纯 BGM 立体声裁切 + 尾声淡出
  expectStereo = true;
  const fadeDur = Math.min(args.bgmFade, Math.max(0, videoDur * 0.4));
  const fadeStart = Math.max(0, videoDur - fadeDur);
  const bgmFilters = [
    `atrim=0:${videoDur.toFixed(3)}`,
    "asetpts=PTS-STARTPTS",
    "aformat=sample_rates=48000:channel_layouts=stereo",
    `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`,
  ];
  if (fadeDur > 0.02) {
    bgmFilters.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeDur.toFixed(3)}`);
  }
  ff.push("-map", `${bgmIdx}:a:0`, "-af", bgmFilters.join(","), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2");
} else if (audio) {
  const chain = args.keepStereo
    ? "loudnorm=I=" + targetLufs + ":TP=-1.5:LRA=11"
    : "aformat=channel_layouts=mono,loudnorm=I=" + targetLufs + ":TP=-1.5:LRA=11";
  ff.push("-map", `${voiceIdx}:a:0`, "-af", chain, "-c:a", "aac", "-b:a", "192k", "-ar", "48000");
  if (!args.keepStereo) ff.push("-ac", "1");
}

if (subs && args.soft) ff.push("-map", `${subsIdx}:s:0`, "-c:s", "mov_text", "-metadata:s:s:0", "language=chi");

const partial = join(dirname(outPath), "." + basename(outPath, ".mp4") + ".partial.mp4");
ff.push("-movflags", "+faststart", partial);

function dropPartial() {
  try {
    rmSync(partial, { force: true });
  } catch {}
}

try {
  await run(FFMPEG, ff);
} catch (err) {
  dropPartial();
  die(err && err.message ? err.message : String(err));
}
if (hasAnyAudio) {
  let info;
  try {
    info = await probeAudio(partial);
  } catch (err) {
    dropPartial();
    die(err && err.message ? err.message : String(err));
  }
  if (info.sampleRate !== 48000 || (!expectStereo && info.channels !== 1)) {
    dropPartial();
    die(
      "audio is " +
        info.sampleRate +
        " Hz, " +
        info.channels +
        " ch; want 48000 Hz" +
        (expectStereo ? "" : " mono")
    );
  }
}
try {
  renameSync(partial, outPath);
} catch (err) {
  dropPartial();
  die(err && err.message ? err.message : String(err));
}
console.log(
  JSON.stringify(
    {
      ok: true,
      mp4: outPath,
      audio: audio || null,
      sfx: sfx || null,
      bgm: bgm || null,
      stereo: expectStereo,
      subs: subs || null,
      burn: Boolean(args.burn),
    },
    null,
    2
  )
);
