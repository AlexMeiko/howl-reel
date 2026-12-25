#!/usr/bin/env node
/**
 * Reel capture: seekable HTML → PNG sequence → MP4 via Chromium CDP + ffmpeg.
 * Zero npm deps. Needs a Chromium-based browser and ffmpeg.
 *
 * Full export (one scene, parallel headless windows sharing browsers):
 *   node capture.mjs scene.html --out out.mp4 --qa-dir qa [--jobs N]
 * Key-node stills before a long export:
 *   node capture.mjs scene.html --probe --qa-dir probe
 * Look at specific seconds of the live HTML (no MP4):
 *   node capture.mjs scene.html --at 20.5,41 --qa-dir shots
 * Final check of a finished MP4 (ffmpeg, includes concat result):
 *   node capture.mjs --from-mp4 scene.mp4 --qa-dir scene-qa [--qa-at 0,19.5,40]
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
  existsSync,
  statfsSync,
  symlinkSync,
} from "node:fs";
import { cpus, homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { injectSidecarJs, loadBeatsForHtml, loadCuesForHtml, loadGbarForHtml } from "./captions.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SEEK_HELPER = readFileSync(join(ROOT, "runtime", "seek.js"), "utf8");
const KIT_HELPER = readFileSync(join(ROOT, "runtime", "kit.js"), "utf8");
const PANEL_CANDIDATES = [
  process.env.REEL_PANEL,
  "http://127.0.0.1:8766",
  "http://127.0.0.1:8765",
].filter(Boolean);

let progressDir = null;
let lastPanelPost = 0;
let framesDrop = null;
const liveProcs = new Set();
const liveBrowsers = new Set();
const liveCdps = new Set();
function progressPaths() {
  const dir = progressDir || join(process.cwd(), "reel-out");
  return {
    dir,
    json: join(dir, ".reel-progress.json"),
    preview: join(dir, ".reel-preview.png"),
  };
}
function fileUrl(abs, baseDir) {
  const rel = relative(baseDir, abs).replace(/\\/g, "/");
  if (rel.startsWith("..")) return "/file/" + abs.split(/[\\/]/).pop();
  return "/file/" + rel;
}
function report(payload) {
  try {
    const paths = progressPaths();
    mkdirSync(paths.dir, { recursive: true });
    const body = { ...payload, at: Date.now() };
    writeFileSync(paths.json, JSON.stringify(body));
    const now = Date.now();
    if (payload.phase === "capture" && now - lastPanelPost < 100) return;
    lastPanelPost = now;
    for (const url of PANEL_CANDIDATES) {
      fetch(url + "/api/progress", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => {});
    }
  } catch {}
}

function die(msg, code = 1) {
  report({ phase: "error", message: String(msg).slice(0, 300) });
  const err = new Error(msg);
  err.reelExit = code;
  err.reelReported = true;
  throw err;
}

// 同一浏览器内部的截帧是串行的（窗口之间排队），4 窗口/浏览器会浪费并行度。
// 实测 1080p / 2331 帧 / 8 核：4 窗/浏览器 → 305s，2 窗 → 218.7s，
// 1 窗（8 浏览器）→ 219.9s 但内存占用翻倍；故取 2。
const WINDOWS_PER_BROWSER = 2;

function defaultJobs() {
  const env = Number(process.env.REEL_JOBS);
  if (env > 0) return Math.max(1, Math.floor(env));
  const n = cpus() && cpus().length ? cpus().length : 2;
  return Math.max(1, n);
}

function defaultBrowsers(jobs) {
  const env = Number(process.env.REEL_BROWSERS);
  if (env > 0) return Math.max(1, Math.min(jobs, Math.floor(env)));
  return Math.max(1, Math.ceil(jobs / WINDOWS_PER_BROWSER));
}

function parseTimes(s) {
  const parts = String(s).split(/[,\s]+/).filter(Boolean);
  if (!parts.length) die("empty time list");
  return parts.map((raw) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) die("bad time \"" + raw + "\" (seconds >= 0)");
    return n;
  });
}

function parseArgs(argv) {
  const args = {
    input: null,
    out: null,
    qaDir: null,
    framesDir: null,
    keepFrames: false,
    fps: null,
    duration: null,
    width: null,
    height: null,
    scale: 1,
    edge: null,
    timeout: 20000,
    crf: 14,
    preset: "medium",
    screencast: false,
    probe: false,
    checkDeterminism: false,
    strictBitExact: false,
    detTolerance: 2,
    jobs: defaultJobs(),
    browsers: null,
    at: null,
    qaAt: null,
    fromMp4: null,
    noSandbox: false,
    gpu: false,
    gpuBackend: null,
    ozone: null,
    workDir: null,
    softwareComposite: false,
    allowPageErrors: false,
  };
  const rest = [];
  // 统一兼容 --flag value 与 --flag=value（与 layout-audit.mjs 一致）
  const flat = [];
  for (const raw of argv) {
    if (raw.startsWith("--") && raw.includes("=")) {
      const idx = raw.indexOf("=");
      flat.push(raw.slice(0, idx), raw.slice(idx + 1));
    } else {
      flat.push(raw);
    }
  }
  for (let i = 0; i < flat.length; i++) {
    const a = flat[i];
    const next = () => {
      const v = flat[++i];
      if (v == null) die("missing value for " + a);
      return v;
    };
    if (a === "--out") args.out = next();
    else if (a === "--qa-dir") args.qaDir = next();
    else if (a === "--frames-dir") args.framesDir = next();
    else if (a === "--keep-frames") args.keepFrames = true;
    else if (a === "--fps") args.fps = Number(next());
    else if (a === "--duration") args.duration = Number(next());
    else if (a === "--width") args.width = Number(next());
    else if (a === "--height") args.height = Number(next());
    else if (a === "--scale" || a === "--dpr") args.scale = Number(next());
    else if (a === "--edge" || a === "--browser") args.edge = next();
    else if (a === "--timeout") args.timeout = Number(next());
    else if (a === "--crf") args.crf = Number(next());
    else if (a === "--preset") args.preset = next();
    else if (a === "--screencast") args.screencast = true;
    else if (a === "--probe") args.probe = true;
    else if (a === "--check-determinism") args.checkDeterminism = true;
    else if (a === "--strict-bit-exact") args.strictBitExact = true;
    else if (a === "--det-tolerance") args.detTolerance = Math.max(0, Number(next()) || 0);
    else if (a === "--debug-diff") args.debugDiff = true;
    else if (a === "--at") args.at = (args.at || []).concat(parseTimes(next()));
    else if (a === "--qa-at") args.qaAt = (args.qaAt || []).concat(parseTimes(next()));
    else if (a === "--from-mp4") args.fromMp4 = next();
    else if (a === "--probe-from") args.probeFrom = next();
    else if (a === "--no-sandbox") args.noSandbox = true;
    else if (a === "--gpu") args.gpu = true;
    else if (a === "--gpu-backend") args.gpuBackend = next();
    else if (a === "--ozone") args.ozone = next();
    else if (a === "--work-dir") args.workDir = next();
    else if (a === "--software-composite") args.softwareComposite = true;
    else if (a === "--allow-page-errors") args.allowPageErrors = true;
    else if (a === "--jobs") args.jobs = Math.max(1, Number(next()) || 1);
    else if (a === "--browsers") args.browsers = Math.max(1, Number(next()) || 1);
    else if (a === "-h" || a === "--help") args.help = true;
    else if (a.startsWith("-")) die("unknown flag " + a);
    else rest.push(a);
  }
  args.input = rest[0];
  if (args.gpuBackend && !["gl", "vulkan", "swiftshader", "default"].includes(args.gpuBackend)) {
    die("--gpu-backend must be gl|vulkan|swiftshader|default, got " + args.gpuBackend);
  }
  if (args.ozone && !["wayland", "x11"].includes(args.ozone)) {
    die("--ozone must be wayland|x11, got " + args.ozone);
  }
  // 指定后端/平台意味着要 GPU 模式；否则会和默认的 --disable-gpu 自相矛盾。
  if (args.gpuBackend || args.ozone) args.gpu = true;
  const presets = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"];
  if (!presets.includes(args.preset)) {
    die("--preset must be " + presets.join("|") + ", got " + args.preset);
  }
  if (args.browsers == null) args.browsers = defaultBrowsers(args.jobs);
  else args.browsers = Math.max(1, Math.min(args.browsers, args.jobs));
  return args;
}

function findBin(name, envOverride) {
  const isWin = process.platform === "win32";
  const cands = [envOverride, name].filter(Boolean);
  const localDirs = [join(process.cwd(), ".reel-tools", "bin"), join(process.cwd(), "reel-out", ".bin")];
  const pathDirs = (process.env.PATH || "").split(delimiter).filter(Boolean);
  for (const raw of cands) {
    const exts = isWin && !/\.(exe|cmd|bat)$/i.test(raw) ? ["", ".exe", ".cmd"] : [""];
    if (isAbsolute(raw) || raw.includes("/") || raw.includes("\\")) {
      for (const ext of exts) {
        if (existsSync(raw + ext)) return raw + ext;
      }
      continue;
    }
    for (const d of [...localDirs, ...pathDirs]) {
      for (const ext of exts) {
        const p = join(d, raw + ext);
        if (existsSync(p)) return p;
      }
    }
  }
  return null;
}

let FFMPEG_BIN = "ffmpeg";
let FFPROBE_BIN = "ffprobe";

function assertFfmpeg(needProbe = true) {
  const ff = findBin("ffmpeg", process.env.REEL_FFMPEG);
  const fp = needProbe ? findBin("ffprobe", process.env.REEL_FFPROBE) : null;
  if (!ff || (needProbe && !fp)) {
    const missing = !ff && needProbe && !fp ? "ffmpeg 与 ffprobe" : !ff ? "ffmpeg" : "ffprobe";
    const hint =
      process.platform === "win32"
        ? "Windows 可选系统安装 `winget install Gyan.FFmpeg`，或将便携版放入 `$PWD/.reel-tools/bin/`；仅截 PNG 探针可用 --probe / --at（无需 ffmpeg）。"
        : "Linux/macOS 可安装 ffmpeg，或将其放入 `$PWD/.reel-tools/bin/`；仅截 PNG 探针可用 --probe / --at（无需 ffmpeg）。";
    die("未找到 " + missing + "，无法编码/校验 MP4。" + hint);
  }
  FFMPEG_BIN = ff;
  if (fp) FFPROBE_BIN = fp;
  return { ffmpeg: FFMPEG_BIN, ffprobe: FFPROBE_BIN };
}

function whichEdge(explicit) {
  if (explicit) {
    const hit = findBin(explicit);
    if (hit) return hit;
    die("browser not found: " + explicit);
  }
  const isWin = process.platform === "win32";
  const isMac = process.platform === "darwin";
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localApp = process.env.LOCALAPPDATA || "";
  const candidates = [
    process.env.REEL_BROWSER,
    process.env.REEL_EDGE,
    ...(isWin
      ? [
          join(pf, "Google", "Chrome", "Application", "chrome.exe"),
          join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
          localApp ? join(localApp, "Google", "Chrome", "Application", "chrome.exe") : null,
          join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
          join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
          localApp ? join(localApp, "Microsoft", "Edge", "Application", "msedge.exe") : null,
          "chrome",
          "msedge",
        ]
      : []),
    ...(isMac
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : []),
    ...(!isWin && !isMac
      ? [
          "/usr/bin/google-chrome-stable",
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/usr/bin/microsoft-edge-stable",
          "/opt/microsoft/msedge/msedge",
          "/usr/bin/microsoft-edge",
          "chromium",
          "chromium-browser",
          "google-chrome",
          "microsoft-edge",
        ]
      : []),
  ].filter(Boolean);
  for (const c of candidates) {
    const hit = findBin(c);
    if (hit) return hit;
  }
  die("cannot find Chrome/Chromium/Edge. Pass --browser /path/to/chrome or set REEL_BROWSER");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.sessionId = null;
    this.handlers = new Map();
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString());
      if (msg.method) {
        const fns = this.handlers.get(msg.method);
        if (fns) for (const fn of fns) fn(msg.params || {}, msg.sessionId);
      }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result || {});
      }
    });
  }
  on(method, fn) {
    const list = this.handlers.get(method) || [];
    list.push(fn);
    this.handlers.set(method, list);
  }
  send(method, params = {}, opts = {}) {
    const id = ++this.id;
    const payload = { id, method, params };
    const session =
      opts.session === false ? undefined : opts.session || this.sessionId;
    if (session) payload.sessionId = session;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("cdp timeout: " + method));
      }, opts.timeout || 20000);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
    });
  }
  wait(method, timeout = 15000, sessionId) {
    return new Promise((resolve, reject) => {
      const remove = () => {
        const list = this.handlers.get(method) || [];
        this.handlers.set(method, list.filter((x) => x !== fn));
      };
      const timer = setTimeout(() => {
        remove();
        reject(new Error("wait timeout: " + method));
      }, timeout);
      const fn = (params, eventSessionId) => {
        if (sessionId && eventSessionId !== sessionId) return;
        clearTimeout(timer);
        remove();
        resolve(params);
      };
      this.on(method, fn);
    });
  }
  failAll(err) {
    for (const item of this.pending.values()) item.reject(err);
    this.pending.clear();
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitDevtoolsUrl(proc, timeoutMs) {
  let buf = "";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      const tail = buf.trim().split(/\r?\n/).slice(-20).join("\n");
      reject(
        new Error(
          "未取到 DevTools URL（浏览器没起来）。\n" +
            "容器 / root 环境可加 --no-sandbox（或 REEL_NO_SANDBOX=1）。\n" +
            "浏览器输出末 20 行：\n" +
            tail
        )
      );
    }, timeoutMs);
    const onData = (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        cleanup();
        resolve(m[1]);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      proc.stderr.off("data", onData);
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
  });
}

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws));
    ws.addEventListener("error", () => reject(new Error("websocket error: " + url)));
  });
}

async function evaluate(cdp, expression, extra = {}) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
    ...extra,
  });
  if (result.exceptionDetails) {
    const text =
      (result.exceptionDetails.exception && result.exceptionDetails.exception.description) ||
      result.exceptionDetails.text ||
      "evaluate failed";
    throw new Error(text);
  }
  return result.result ? result.result.value : undefined;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    liveProcs.add(p);
    let err = "";
    p.stderr.on("data", (c) => {
      err += c.toString();
    });
    const done = () => liveProcs.delete(p);
    p.on("error", (e) => {
      done();
      reject(e);
    });
    p.on("close", (code) => {
      done();
      if (code === 0) resolve();
      else reject(new Error(cmd + " exited " + code + "\n" + err));
    });
  });
}

function ffprobeJson(argv) {
  return new Promise((resolveP, reject) => {
    const p = spawn(FFPROBE_BIN, argv, { stdio: ["ignore", "pipe", "pipe"] });
    liveProcs.add(p);
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => {
      out += c.toString();
    });
    p.stderr.on("data", (c) => {
      err += c.toString();
    });
    const done = () => liveProcs.delete(p);
    p.on("error", (e) => {
      done();
      reject(e);
    });
    p.on("close", (code) => {
      done();
      if (code !== 0) {
        reject(new Error("ffprobe exited " + code + "\n" + err.slice(-500)));
        return;
      }
      try {
        resolveP(JSON.parse(out));
      } catch (e) {
        reject(e);
      }
    });
  });
}

async function encodedVideo(file) {
  const parsed = await ffprobeJson([
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=nb_frames,duration",
    "-of",
    "json",
    file,
  ]);
  const stream = parsed.streams && parsed.streams[0];
  if (!stream) throw new Error("ffprobe found no video stream in " + file);
  let frames = Number(stream.nb_frames);
  let duration = Number(stream.duration);
  if (!Number.isFinite(frames)) {
    const counted = await ffprobeJson([
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=nb_read_frames,duration",
      "-of",
      "json",
      file,
    ]);
    const again = counted.streams && counted.streams[0];
    frames = Number(again && again.nb_read_frames);
    if (!Number.isFinite(duration)) duration = Number(again && again.duration);
  }
  return { frames, duration };
}

async function assertEncoded(file, total, fps) {
  let got;
  try {
    got = await encodedVideo(file);
  } catch (err) {
    die(err && err.message ? err.message : String(err));
  }
  const expected = total / fps;
  if (got.frames !== total || !Number.isFinite(got.duration) || Math.abs(got.duration - expected) > 0.02) {
    die(
      "mp4 is " +
        got.frames +
        " frames / " +
        got.duration +
        "s, expected " +
        total +
        " frames / " +
        expected.toFixed(3) +
        "s"
    );
  }
}

let stopping = false;
function installStop() {
  const onSig = () => {
    if (stopping) {
      process.exit(1);
      return;
    }
    stopping = true;
    console.error("[reel] interrupted");
    if (framesDrop) framesDrop();
    const err = new Error("interrupted");
    for (const sk of liveSinks) sk.abort(err);
    for (const c of liveCdps) c.failAll(err);
    for (const p of liveProcs) {
      try {
        p.kill("SIGTERM");
      } catch {}
    }
    for (const p of liveBrowsers) killProc(p);
  };
  process.on("SIGINT", onSig);
  process.on("SIGTERM", onSig);
}

function killProc(proc) {
  if (!proc || proc.exitCode != null) return;
  if (process.platform === "win32") {
    try {
      proc.kill();
    } catch {}
    return;
  }
  try {
    process.kill(-proc.pid, "SIGTERM");
  } catch {
    try {
      proc.kill("SIGTERM");
    } catch {}
  }
}

function inContainer() {
  return existsSync("/.dockerenv") || existsSync("/run/.containerenv");
}

function smallDevShm() {
  try {
    const s = statfsSync("/dev/shm");
    return s.bsize * s.blocks < 128 * 1024 * 1024;
  } catch {
    return false;
  }
}

function chromeFlags(args) {
  // 默认只给策略：无头 + 软件渲染（确定性最好）。平台与后端不写死——
  // --gpu 只去掉这两个默认，用哪个平台/后端由 Chromium 决定；
  // 要钉死时再显式 --ozone / --gpu-backend。
  const gpu = !!(args.gpu || process.env.REEL_GPU === "1");
  const flags = [
    ...(gpu ? [] : ["--headless=new", "--disable-gpu"]),
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-extensions",
    "--disable-component-update",
    "--mute-audio",
    "--hide-scrollbars",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--force-device-scale-factor=" + (Number.isFinite(args.scale) && args.scale > 0 ? args.scale : 1),
    "--remote-debugging-port=0",
  ];
  const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const container = inContainer();
  if (args.gpuBackend && args.gpuBackend !== "default") {
    flags.push("--use-gl=angle", "--use-angle=" + args.gpuBackend);
  }
  if (args.ozone) flags.push("--ozone-platform=" + args.ozone);
  if (args.softwareComposite) flags.push("--disable-gpu-compositing");
  if (args.noSandbox || process.env.REEL_NO_SANDBOX === "1" || isRoot || container) {
    flags.push("--no-sandbox", "--disable-setuid-sandbox");
  }
  if (container || args.forceDevShm || smallDevShm() || process.env.REEL_DISABLE_DEV_SHM === "1") {
    flags.push("--disable-dev-shm-usage");
  }
  if (process.env.REEL_CHROME_FLAGS) {
    flags.push(...process.env.REEL_CHROME_FLAGS.split(/\s+/).filter(Boolean));
  }
  return flags;
}

async function openPage(root, htmlPath, args) {
  const created = await root.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await root.send("Target.attachToTarget", {
    targetId: created.targetId,
    flatten: true,
  });
  const page = {
    send: (method, params) => root.send(method, params, { session: sessionId }),
    wait: (method, timeout) => root.wait(method, timeout, sessionId),
    on: (method, fn) =>
      root.on(method, (p, sid) => {
        if (sid === sessionId) fn(p);
      }),
  };
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  page.errors = [];
  const collect = (desc) => {
    if (page.errors.length < 20) page.errors.push(String(desc).split("\n")[0].slice(0, 300));
  };
  root.on("Runtime.exceptionThrown", (p, sid) => {
    if (sid !== sessionId) return;
    const d = p.exceptionDetails || {};
    const raw = (d.exception && (d.exception.description || d.exception.value)) || d.text || "unknown";
    collect(raw);
  });
  root.on("Log.entryAdded", (p, sid) => {
    if (sid !== sessionId) return;
    const e = p.entry || {};
    if (e.level === "error") collect("console.error: " + String(e.text || ""));
  });
  await page.send("Log.enable");
  const loaded = page.wait("Page.loadEventFired", args.timeout);
  await page.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
  await loaded;
  await evaluate(page, "document.fonts && document.fonts.ready ? document.fonts.ready.then(()=>true) : true");
  page.stopScreencast = async () => {
    if (!page.screencast) return;
    page.screencast = false;
    try {
      await page.send("Page.stopScreencast");
    } catch {}
    if (page.screencastFallbacks) {
      console.error("[reel] screencast 退回 captureScreenshot " + page.screencastFallbacks + " 帧（静态帧/超时）");
    }
  };
  if (args.screencast) await initScreencast(page, args);
  return page;
}

function canSymlink(dir) {
  // Windows Chromium 不需要 SingletonLock 符号链接；只需确认目录可写即可，避免 NTFS 非管理员 EPERM 误判。
  if (process.platform === "win32") {
    const probe = join(dir, ".reel-w-" + process.pid + "-" + Math.random().toString(36).slice(2));
    try {
      writeFileSync(probe, "");
      rmSync(probe, { force: true });
      return true;
    } catch {
      try {
        rmSync(probe, { force: true });
      } catch {}
      return false;
    }
  }
  const probe = join(dir, ".reel-link-" + process.pid + "-" + Math.random().toString(36).slice(2));
  try {
    symlinkSync("x", probe);
    rmSync(probe, { force: true });
    return true;
  } catch {
    try {
      rmSync(probe, { force: true });
    } catch {}
    return false;
  }
}

// Chromium 的 profile 会建 SingletonLock 符号链接：FAT/NTFS 上直接起不来。
// 优先跟产物走（POSIX 文件系统），否则放 ~/.cache/reel；都不行才退回 tmpdir。
function profileParent(args) {
  const explicit = args.workDir || process.env.REEL_WORK_DIR;
  if (explicit) {
    const dir = resolve(explicit);
    try {
      mkdirSync(dir, { recursive: true });
    } catch (e) {
      die("work dir 不可写: " + dir + "（" + (e && e.message ? e.message : e) + "）");
    }
    if (!canSymlink(dir)) {
      die("work dir 不支持符号链接，Chromium profile 无法启动: " + dir + "；换一个 POSIX 目录（如 /data/tmp）");
    }
    return dir;
  }
    if (process.platform === "win32" && !args.out) return tmpdir();
  const candidates = [];
  if (args.out) candidates.push(dirname(resolve(args.out)));
  else if (args.qaDir) candidates.push(resolve(args.qaDir));
  else candidates.push(process.cwd());
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  candidates.push(join(cache, "reel"));
  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true });
      if (canSymlink(dir)) return dir;
    } catch {}
  }
  console.error("[reel] 没有可用的 POSIX 磁盘目录，profile 退回 " + tmpdir());
  return tmpdir();
}

async function startBrowser(args) {
  const edge = whichEdge(args.edge);
  const parent = profileParent(args);
  let work;
  try {
    work = mkdtempSync(join(parent, ".reel-browser-"));
  } catch (e) {
    die(
      "浏览器 profile 目录不可写: " + parent +
        "（" + (e && e.message ? e.message : e) + "）；用 --work-dir DIR 指定"
    );
  }
  const profile = join(work, "profile");
  mkdirSync(profile, { recursive: true });
  const flags = chromeFlags(args);
  const gpuMode = args.gpu || process.env.REEL_GPU === "1";
  if (gpuMode || args.gpuBackend || args.ozone || process.env.REEL_DEBUG_FLAGS === "1") {
    console.error("[reel] browser flags: " + flags.join(" "));
    console.error("[reel] work: " + work);
    if (gpuMode && !args.ozone && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      console.error(
        "[reel] 没有 DISPLAY/WAYLAND_DISPLAY：--gpu 是有头启动，需要可用显示（或用 --ozone 指定平台）"
      );
    }
  }
  const proc = spawn(
    edge,
    [...flags, "--user-data-dir=" + profile, "about:blank"],
    { stdio: ["ignore", "pipe", "pipe"], detached: true }
  );
  liveBrowsers.add(proc);
  let ws, cdp;
  const close = async () => {
    liveBrowsers.delete(proc);
    liveCdps.delete(cdp);
    try {
      if (cdp && ws.readyState === WebSocket.OPEN) {
        await cdp.send("Browser.close", {}, { timeout: 1000 });
      }
    } catch {}
    try {
      if (ws && ws.readyState === WebSocket.OPEN) ws.close();
    } catch {}
    killProc(proc);
    await sleep(200);
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 });
    } catch {}
  };
  try {
    const devtools = await waitDevtoolsUrl(proc, args.timeout);
    ws = await openWs(devtools);
    cdp = new Cdp(ws);
    liveCdps.add(cdp);
    if (gpuMode || args.gpuBackend || args.ozone || process.env.REEL_RENDER_LOG === "1") {
      try {
        const info = await cdp.send("SystemInfo.getInfo");
        const gpu = (info && info.gpu) || {};
        const dev = (gpu.devices || [])[0] || {};
        const aux = gpu.auxAttributes || {};
        const renderer = dev.deviceString || aux.displayType || "unknown";
        console.error("[reel] gpu: " + renderer);
      } catch (e) {
        console.error("[reel] gpu: info unavailable (" + (e && e.message ? e.message : e) + ")");
      }
    }
    return { cdp, close };
  } catch (err) {
    await close();
    if (/DevTools URL/.test(err.message) && !args.noSandbox) {
      console.error("[reel] 浏览器启动失败，改用 --no-sandbox --disable-dev-shm-usage 重试一次");
      return startBrowser({ ...args, noSandbox: true, forceDevShm: true });
    }
    throw err;
  }
}

async function withBrowser(htmlPath, args, fn) {
  const browser = await startBrowser(args);
  let page;
  try {
    page = await openPage(browser.cdp, htmlPath, args);
    return await fn(page);
  } finally {
    if (page && page.stopScreencast) await page.stopScreencast().catch(() => {});
    await browser.close();
  }
}

async function readReel(cdp, args) {
  const meta = await evaluate(
    cdp,
    `(() => {
      var r = window.REEL || {};
      return {
        duration: Number(r.duration) || 0,
        fps: Number(r.fps) || 0,
        width: Number(r.width) || 0,
        height: Number(r.height) || 0,
        offset: Number(r.offset) || 0,
        captions: Array.isArray(r.captions) ? r.captions : [],
        chapters: Array.isArray(r.chapters) ? r.chapters : [],
        probeAt: Array.isArray(r.probeAt) ? r.probeAt.map(Number).filter(Number.isFinite) : [],
        hud: Array.isArray(r.hud) ? r.hud : [],
        hasDraw: typeof window.reelDraw === "function",
        hasSeek: typeof window.reelSeek === "function"
      };
    })()`
  );
  if (!meta || !meta.duration) {
    die("window.REEL.duration missing. Declare window.REEL = { duration, fps, width, height }");
  }
  console.error("[reel] reelDraw=" + (meta.hasDraw ? "function" : "missing"));
  if (!meta.hasDraw && !meta.hasSeek) {
    console.error(
      "[reel] window.reelDraw / window.reelSeek 都不存在：本段会导出成同一张静态图。" +
        "纯 CSS/WAAPI 可以没有 reelDraw。如果写了却没有，" +
        "多半是页面脚本在 kit 注入前就用了 reel，整个脚本被 ReferenceError 打断。"
    );
  }
  assertNoPageErrors(cdp, args);
  if (args.duration != null) {
    if (!Number.isFinite(args.duration) || !(args.duration > 0)) die("bad --duration " + args.duration);
    if (Math.abs(args.duration - meta.duration) > 0.02) {
      die(
        "--duration " +
          args.duration +
          " != page REEL.duration " +
          meta.duration +
          " (refusing to repeat or cut frames)"
      );
    }
  }
  const duration = meta.duration;
  const fps = args.fps || meta.fps || 30;
  const cssWidth = args.width || meta.width || 1920;
  const cssHeight = args.height || meta.height || 1080;
  const scale = args.scale == null ? 1 : Number(args.scale);
  if (!Number.isFinite(scale) || scale <= 0 || scale > 4) die("bad --scale " + args.scale + " (expected 0 < scale <= 4)");
  const width = Math.round(cssWidth * scale);
  const height = Math.round(cssHeight * scale);
  if (width % 2 || height % 2) die("width/height must be even for yuv420p, got " + width + "x" + height);
  if (!(fps > 0 && fps <= 60)) die("bad fps " + fps);
  if (!(duration > 0)) die("duration must be > 0, got " + duration);
  return { ...meta, duration, fps, width, height, cssWidth, cssHeight, scale };
}

async function settleSeek(cdp) {
  await evaluate(
    cdp,
    "new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); })"
  );
  await sleep(40);
}

async function preparePage(cdp, reel, htmlPath, args) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: reel.cssWidth || reel.width,
    height: reel.cssHeight || reel.height,
    deviceScaleFactor: reel.scale || 1,
    mobile: false,
  });
  const injected = await evaluate(cdp, SEEK_HELPER + "\n" + KIT_HELPER);
  if (injected !== "ok") die("failed to inject __reelSeek / kit");
  if (htmlPath) {
    const loaded = loadCuesForHtml(htmlPath, reel.offset);
    if (loaded.error) die(loaded.error);
    const cues = loaded.cues;
    const gbar = loadGbarForHtml(htmlPath);
    const beats = loadBeatsForHtml(htmlPath);
    if (loaded.file) console.error("[reel] captions " + loaded.file);
    if (gbar && gbar.file) console.error("[reel] gbar " + gbar.file);
    if (beats && beats.file) console.error("[reel] beats " + beats.file);
    if (gbar && gbar.total > 0) {
      const end = (Number(reel.offset) || 0) + (Number(reel.duration) || 0);
      if (end > gbar.total + 0.05) {
        die(
          "gbar 不自洽：" + htmlPath + " 的 REEL.offset + REEL.duration = " + end.toFixed(3) +
            "s，超过 gbar.json 的 total = " + gbar.total + "s；进度条会被 clamp 在 100% 而看不出错。"
        );
      }
    }
    if (cues.length || (gbar && gbar.chapters && gbar.chapters.length) || (beats && beats.data)) {
      await evaluate(cdp, injectSidecarJs(cues, gbar, beats));
      if (cues.length) reel.captions = cues;
      if (gbar && gbar.chapters && gbar.chapters.length) reel.gbarChapters = gbar.chapters;
      if (beats && beats.data) reel.beats = beats.data;
    }
  }
  await settleSeek(cdp);
  const state = await evaluate(
    cdp,
    "({ err: window.__reelError ? String(window.__reelError.message || window.__reelError) : '' })"
  );
  if (state && state.err) console.error("[reel] reelError=" + state.err);
  else console.error("[reel] reelSeek=function");
  assertNoPageErrors(cdp, args);
}

function assertNoPageErrors(cdp, args) {
  const pageErrors = (cdp && cdp.errors) || [];
  if (!pageErrors.length || (args && args.allowPageErrors)) return;
  die(
    "页面执行期抛了 " +
      pageErrors.length +
      " 个错误，继续导出只会停在冻帧或半成品上：\n  - " +
      pageErrors.slice(0, 5).join("\n  - ") +
      "\n先修掉页面错误再重跑；确实要带病导出就加 --allow-page-errors。"
  );
}

function seekExpr(t) {
  // seek 和"等双 rAF"合成一次 CDP 往返；evaluate() 默认 awaitPromise，
  // 单页 / --probe / --at 这类串行路径实测快约 9%，--jobs 8 下测不出差别。
  return (
    "(function () { window.__reelSeek(" +
    JSON.stringify(t) +
    "); return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); })()"
  );
}

async function captureScreenshotBuffer(page, t) {
  const shot = await page.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
    fromSurface: true,
    optimizeForSpeed: true,
  });
  if (!shot.data) throw new Error("empty screenshot at t=" + t);
  return Buffer.from(shot.data, "base64");
}

async function defaultShot(page, t) {
  await evaluate(page, seekExpr(t));
  return await captureScreenshotBuffer(page, t);
}

/* --screencast：Page.startScreencast + ack，帧仍是无损 PNG。
   默认路径不变；只在显式 --screencast 时启用。静态帧（seek 后没有新 damage）
   会在 screencastTimeout 后自动退回 captureScreenshot，保证每一帧都有正确输出。 */
function takeScreencastFrame(page, timeout) {
  if (page.frameQueue.length) return Promise.resolve(page.frameQueue.shift());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      page.frameWaiter = null;
      reject(new Error("screencast frame timeout"));
    }, timeout);
    page.frameWaiter = (item) => {
      clearTimeout(timer);
      resolve(item);
    };
  });
}

async function initScreencast(page, args) {
  page.screencast = true;
  page.screencastChecked = false;
  page.screencastFrames = 0;
  page.screencastFallbacks = 0;
  page.screencastMismatch = 0;
  page.screencastTimeout = Math.max(500, Number(args.screencastTimeout) || 1500);
  page.frameQueue = [];
  page.frameWaiter = null;
  page.on("Page.screencastFrame", (p) => {
    page.screencastFrames++;
    // 先 ack，避免浏览器因为未 ack 停流。
    page.send("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
    const item = { data: p.data, metadata: p.metadata || {} };
    if (page.frameWaiter) {
      const w = page.frameWaiter;
      page.frameWaiter = null;
      w(item);
    } else {
      page.frameQueue.push(item);
      if (page.frameQueue.length > 8) page.frameQueue.shift();
    }
  });
  try {
    await page.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
    await takeScreencastFrame(page, page.screencastTimeout).catch(() => {});
    page.frameQueue.length = 0; // 丢掉启动时的初始帧
  } catch (e) {
    page.screencast = false;
    console.error(
      "[reel] --screencast 启动失败，回退 Page.captureScreenshot：" + (e && e.message ? e.message : e)
    );
  }
}

async function screencastShot(page, t) {
  page.frameQueue.length = 0; // 丢掉上一次 seek 之后可能排队的旧帧
  await evaluate(page, seekExpr(t));
  let frame;
  try {
    frame = await takeScreencastFrame(page, page.screencastTimeout);
  } catch {
    page.screencastFallbacks++;
    return await defaultShot(page, t);
  }
  const buf = Buffer.from(frame.data, "base64");
  // 首帧和 captureScreenshot 逐字节对一次；不一致说明帧可能是旧的，退回默认路径。
  if (!page.screencastChecked) {
    const ref = await captureScreenshotBuffer(page, t);
    if (ref.equals(buf)) {
      page.screencastChecked = true;
    } else {
      page.screencastMismatch++;
      if (page.screencastMismatch >= 2) {
        page.screencast = false;
        console.error("[reel] --screencast 连续两帧与 captureScreenshot 不一致，回退默认路径");
      }
      return ref;
    }
  }
  return buf;
}

async function screenshotAt(cdp, t) {
  if (cdp && cdp.screencast) return await screencastShot(cdp, t);
  return await defaultShot(cdp, t);
}

function keyNodes(reel) {
  const duration = reel.duration;
  const hits = [];
  const add = (t, label) => {
    const x = Math.max(0, Math.min(duration, Number(t)));
    if (Number.isNaN(x)) return;
    hits.push({ t: x, label: String(label || "") });
  };
  add(0, "start");
  add(duration, "end");
  for (const p of [0.25, 0.5, 0.75]) add(duration * p, Math.round(p * 100) + "%");
  (reel.captions || []).forEach((c, i) => {
    const a = c && c.t;
    if (!a) return;
    add(a[0], "caption " + (c.text || "#" + i));
  });
  (reel.chapters || []).forEach((c, i) => {
    const raw = c && c.t;
    const t0 = Array.isArray(raw) ? raw[0] : raw;
    add(t0, "chapter " + (c.title || c.text || "#" + i));
  });
  (reel.probeAt || []).forEach((pt, i) => {
    add(pt, "probeAt #" + i);
  });
  const offset = Number(reel.offset) || 0;
  (reel.gbarChapters || []).forEach((c, i) => {
    const raw = c && c.t;
    const t0 = Array.isArray(raw) ? raw[0] : raw;
    const local = Number(t0) - offset;
    if (!Number.isFinite(local) || local < -1e-3 || local > duration + 1e-3) return;
    add(local, "gbar " + (c.title || c.text || "#" + i));
  });
  hits.sort((a, b) => a.t - b.t || a.label.localeCompare(b.label));
  const out = [];
  for (const h of hits) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.t - h.t) < 0.08) {
      if (h.label && !prev.label.includes(h.label)) prev.label = prev.label + " · " + h.label;
      continue;
    }
    out.push({ t: h.t, label: h.label });
  }
  return out;
}

function warnOutOfRange(times, duration, flag) {
  const over = times.filter((t) => t > duration + 1e-6);
  if (over.length) {
    console.error(
      "warning: " + flag + " 超出本段时长 " + duration.toFixed(2) + "s，已压到段尾: " + over.join(", ")
    );
  }
}

function qaPoints(reel, override) {
  if (override && override.length) {
    warnOutOfRange(override, reel.duration, "--qa-at");
    return override.map((t) => ({ t, label: "qa-at" }));
  }
  let nodes = keyNodes(reel);
  const max = 20;
  if (nodes.length > max) {
    const picked = [];
    for (let i = 0; i < max; i++) {
      picked.push(nodes[Math.round((i * (nodes.length - 1)) / (max - 1))]);
    }
    nodes = picked;
  }
  return nodes;
}

function probeDuration(file) {
  return new Promise((resolveP, reject) => {
    const p = spawn(FFPROBE_BIN, [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=nw=1:nk=1",
      file,
    ]);
    let out = "";
    p.stdout.on("data", (c) => (out += c.toString()));
    p.on("close", (code) => {
      if (code === 0) resolveP(Number(out.trim()) || 0);
      else reject(new Error("ffprobe failed on " + file));
    });
  });
}

async function browserStills(htmlPath, args) {
  const qaDir = args.qaDir ? resolve(args.qaDir) : join(dirname(htmlPath), "shots");
  mkdirSync(qaDir, { recursive: true });
  // 换一组 --at 重跑时，旧帧不会被同名覆盖，会留在目录里冒充"这一轮的结果"，
  // 让人误判"改了没生效"。写新帧前先把上一轮的定点帧清掉。
  for (const f of readdirSync(qaDir)) {
    if (/^at-.*\.png$/.test(f)) rmSync(join(qaDir, f));
  }
  return withBrowser(htmlPath, args, async (cdp) => {
    const reel = await readReel(cdp, args);
    await preparePage(cdp, reel, htmlPath, args);
    const times = args.at && args.at.length ? args.at : [0, reel.duration];
    warnOutOfRange(times, reel.duration, "--at");
    const files = [];
    for (let i = 0; i < times.length; i++) {
      const t = Math.max(0, Math.min(reel.duration, times[i]));
      const buf = await screenshotAt(cdp, t);
      const name = "at-" + String(i).padStart(2, "0") + "-" + t.toFixed(2).replace(".", "_") + "s.png";
      writeFileSync(join(qaDir, name), buf);
      const previewPath = progressPaths().preview;
      writeFileSync(previewPath, buf);
      files.push({ file: name, t });
      report({
        phase: "probe",
        current: i + 1,
        total: times.length,
        t,
        duration: reel.duration,
        preview: fileUrl(previewPath, progressDir),
        message: "定点 " + (i + 1) + "/" + times.length + " t=" + t.toFixed(2),
      });
    }
    const manifest = {
      ok: true,
      at: true,
      duration: reel.duration,
      fps: reel.fps,
      width: reel.width,
      height: reel.height,
      files,
      dir: qaDir,
    };
    writeFileSync(join(qaDir, "at.json"), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify(manifest, null, 2));
    return manifest;
  });
}

function parseProbeAtFromHtml(htmlPath) {
  const src = readFileSync(htmlPath, "utf8");
  const m = src.match(/\bprobeAt\s*:\s*\[([^\]]*)\]/);
  if (!m) return [];
  return m[1]
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

function decodePngRgba(buf) {
  if (!buf || buf.length < 33) return null;
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) return null;
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idats = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > buf.length) break;
    if (type === "IHDR" && len >= 13) {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === "IDAT") {
      idats.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    off = dataEnd + 4;
  }
  if (!width || !height || bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return null;
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idats));
  if (raw.length < height * (stride + 1)) return null;
  const out = Buffer.allocUnsafe(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[rowIn + x];
      const a = x >= bpp ? out[rowOut + x - bpp] : 0;
      const b = y > 0 ? out[prevOut + x] : 0;
      const c = y > 0 && x >= bpp ? out[prevOut + x - bpp] : 0;
      if (filter === 0) out[rowOut + x] = v;
      else if (filter === 1) out[rowOut + x] = (v + a) & 255;
      else if (filter === 2) out[rowOut + x] = (v + b) & 255;
      else if (filter === 3) out[rowOut + x] = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) out[rowOut + x] = (v + paeth(a, b, c)) & 255;
      else return null;
    }
  }
  return { width, height, bpp, data: out };
}

function diffPngBuffers(bufA, bufB) {
  try {
    const A = decodePngRgba(bufA);
    const B = decodePngRgba(bufB);
    if (!A || !B || A.width !== B.width || A.height !== B.height || A.bpp !== B.bpp) return null;
    const { width, height, bpp } = A;
    let diffPixels = 0;
    let maxChannelDelta = 0;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width * bpp;
      for (let x = 0; x < width; x++) {
        const idx = row + x * bpp;
        let pxMax = 0;
        for (let ch = 0; ch < bpp; ch++) {
          const d = Math.abs(A.data[idx + ch] - B.data[idx + ch]);
          if (d > pxMax) pxMax = d;
        }
        if (pxMax > 0) {
          diffPixels++;
          if (pxMax > maxChannelDelta) maxChannelDelta = pxMax;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return {
      diffPixels,
      maxChannelDelta,
      diffBbox: diffPixels ? [minX, minY, maxX, maxY] : null,
    };
  } catch {
    return null;
  }
}

async function extractFromMp4(args) {
  assertFfmpeg(true);
  const mp4 = resolve(args.fromMp4);
  if (!existsSync(mp4)) die("mp4 not found: " + mp4);
  const qaDir = args.qaDir ? resolve(args.qaDir) : join(dirname(mp4), "scene-qa");
  mkdirSync(qaDir, { recursive: true });
  const dur = await probeDuration(mp4);
  const lastFrameT = Math.max(0, dur - 0.02);
  let probeFromTimes = [];
  if (args.probeFrom) {
    const srcHtml = resolve(args.probeFrom);
    if (!existsSync(srcHtml)) die("--probe-from html not found: " + srcHtml);
    probeFromTimes = parseProbeAtFromHtml(srcHtml);
    if (!probeFromTimes.length) {
      // 回退用浏览器实读动态计算的 window.REEL.probeAt
      probeFromTimes = await withBrowser(srcHtml, args, async (cdp) => {
        const r = await readReel(cdp, args);
        return r.probeAt || [];
      });
    }
    if (!probeFromTimes.length) {
      console.error("[reel] --probe-from 未找到 window.REEL.probeAt，将回退默认五分位抽帧");
    }
  }
  const times =
    args.qaAt && args.qaAt.length
      ? args.qaAt
      : args.at && args.at.length
        ? args.at
        : probeFromTimes.length
          ? probeFromTimes
          : [0, 0.1, 0.25, 0.5, 0.75, 0.9].map((p) => p * dur).concat([lastFrameT]);
  if (args.qaAt && args.qaAt.length) warnOutOfRange(times, dur, "--qa-at");
  else if (args.at && args.at.length) warnOutOfRange(times, dur, "--at");
  else if (probeFromTimes.length) warnOutOfRange(times, dur, "--probe-from");
  const files = [];
  for (let i = 0; i < times.length; i++) {
    const t = Math.max(0, Math.min(lastFrameT, times[i]));
    const dest = join(qaDir, "qa-" + String(i).padStart(2, "0") + ".png");
    await run(FFMPEG_BIN, [
      "-y",
      "-ss",
      String(t),
      "-i",
      mp4,
      "-frames:v",
      "1",
      "-q:v",
      "2",
      dest,
    ]);
    files.push({ file: basename(dest), t });
    report({
      phase: "probe",
      current: i + 1,
      total: times.length,
      t,
      duration: dur,
      message: "成片抽帧 " + (i + 1) + "/" + times.length + " t=" + t.toFixed(2),
    });
  }
  const manifest = { ok: true, fromMp4: mp4, duration: dur, files, dir: qaDir };
  writeFileSync(join(qaDir, "qa.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
  return manifest;
}

const liveSinks = new Set();
// 截帧与编码重叠（跨步分配 + image2pipe）：编码原本严格串在截帧之后，
// 实测省 10–19%。默认开；REEL_STREAM=0 可退回旧的"先落盘再编码"路径。
function useStream() {
  return process.env.REEL_STREAM !== "0";
}
function partialPath(outPath) {
  return join(dirname(outPath), "." + basename(outPath, ".mp4") + ".partial.mp4");
}
/* 边截边编码：单消费者按 idx 顺序写进 ffmpeg stdin。
   跨步分配下各 worker 与写指针相距不超过 jobs 帧，所以重排缓冲只有几帧。 */
function startFramePipe(outFile, fps, crf, total, preset) {
  const ff = spawn(
    FFMPEG_BIN,
    ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
     "-c:v", "libx264", "-preset", preset, "-pix_fmt", "yuv420p", "-crf", String(crf),
     "-movflags", "+faststart", outFile],
    { stdio: ["pipe", "ignore", "pipe"] }
  );
  liveProcs.add(ff);
  let err = "";
  ff.stderr.on("data", (c) => (err += c.toString()));
  ff.stdin.on("error", () => {}); // ffmpeg 先死时别让 EPIPE 掀掉整个进程
  const sink = {
    buf: new Map(),
    next: 0,
    wake: null,
    done: false,
    failed: null,
    maxBuf: 0,
    put(idx, buf) {
      if (this.failed) return;
      this.buf.set(idx, buf);
      if (this.buf.size > this.maxBuf) this.maxBuf = this.buf.size;
      if (this.wake) { const w = this.wake; this.wake = null; w(); }
    },
    abort(e) {
      if (this.done || this.failed) return;
      this.failed = e || new Error("aborted");
      if (this.wake) { const w = this.wake; this.wake = null; w(); }
      try { ff.stdin.destroy(); } catch {}
      killProc(ff);
    },
    async run() {
      const closed = new Promise((resolveP, reject) => {
        ff.on("close", (code) => {
          if (code === 0) resolveP();
          else {
            sink.failed = new Error("ffmpeg 退出 " + code + "\n" + err.slice(-500));
            if (sink.wake) { const w = sink.wake; sink.wake = null; w(); }
            reject(sink.failed);
          }
        });
        ff.on("error", reject);
      });
      const wakeOrDie = () =>
        Promise.race([
          new Promise((r) => (this.wake = r)),
          closed.then(() => {
            throw this.failed || new Error("ffmpeg 提前结束");
          }),
        ]);
      try {
        while (this.next < total) {
          if (this.failed) throw this.failed;
          if (!this.buf.has(this.next)) {
            await wakeOrDie();
            continue;
          }
          const b = this.buf.get(this.next);
          this.buf.delete(this.next);
          this.next += 1;
          if (!ff.stdin.write(b)) {
            await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), closed]);
          }
        }
        ff.stdin.end();
        await closed;
        this.done = true;
        if (process.env.REEL_STREAM_DEBUG === "1") {
          console.error("[reel] 管道完成 重排缓冲峰值 " + this.maxBuf + " 帧");
        }
      } finally {
        liveSinks.delete(sink);
      }
    },
  };
  liveSinks.add(sink);
  sink.promise = sink.run();
  return sink;
}

async function captureRange(cdp, framesDir, start, count, fps, duration, onFrame, stride, saveOnly) {
  mkdirSync(framesDir, { recursive: true });
  const step = stride || 1;
  for (let i = 0; i < count; i++) {
    const idx = start + i * step;
    const t = Math.min(duration, idx / fps);
    const buf = await screenshotAt(cdp, t);
    if (!saveOnly || saveOnly.has(idx)) {
      writeFileSync(join(framesDir, String(idx).padStart(6, "0") + ".png"), buf);
    }
    if (onFrame) onFrame(idx, t, buf);
  }
}

async function probeScene(htmlPath, args, reelFromParent) {
  const qaDir = args.qaDir ? resolve(args.qaDir) : join(dirname(htmlPath), "probe");
  mkdirSync(qaDir, { recursive: true });
  return withBrowser(htmlPath, args, async (cdp) => {
    const reel = reelFromParent || (await readReel(cdp, args));
    await preparePage(cdp, reel, htmlPath, args);
    const nodes = keyNodes(reel);
    const files = [];
    report({
      phase: "probe",
      current: 0,
      total: nodes.length,
      duration: reel.duration,
      message: "探针 0/" + nodes.length,
    });
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const buf = await screenshotAt(cdp, node.t);
      const name = "probe-" + String(i).padStart(2, "0") + ".png";
      const dest = join(qaDir, name);
      writeFileSync(dest, buf);
      files.push({ file: name, t: node.t, label: node.label });
      const previewPath = progressPaths().preview;
      writeFileSync(previewPath, buf);
      report({
        phase: "probe",
        current: i + 1,
        total: nodes.length,
        t: node.t,
        duration: reel.duration,
        preview: fileUrl(previewPath, progressDir),
        message: "探针 " + (i + 1) + "/" + nodes.length + " t=" + node.t.toFixed(2) + " " + node.label,
      });
    }
    const manifest = { ok: true, probe: true, duration: reel.duration, fps: reel.fps, width: reel.width, height: reel.height, nodes: files };
    writeFileSync(join(qaDir, "probe.json"), JSON.stringify(manifest, null, 2));
    report({
      phase: "done",
      current: nodes.length,
      total: nodes.length,
      duration: reel.duration,
      qa: files.map((f) => fileUrl(join(qaDir, f.file), progressDir)),
      message: "探针完成 " + nodes.length + " 张",
    });
    console.log(JSON.stringify({ ...manifest, dir: qaDir }, null, 2));
    return manifest;
  });
}

function assertMp4(outPath) {
  if (!String(outPath).toLowerCase().endsWith(".mp4")) {
    die("--out must be a .mp4 file, got " + outPath);
  }
}

function ensureDir(dir, label) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (err) {
    die(label + " not writable: " + dir + " (" + (err && err.message ? err.message : err) + ")");
  }
}

async function checkDeterminism(htmlPath, args) {
  return withBrowser(htmlPath, args, async (cdp) => {
    const reel = await readReel(cdp, args);
    await preparePage(cdp, reel, htmlPath, args);
    const lastT = Math.max(0, reel.duration - 1 / reel.fps);
    let rawTimes =
      args.at && args.at.length
        ? args.at
        : reel.probeAt && reel.probeAt.length
          ? reel.probeAt
          : [0, reel.duration * 0.25, reel.duration * 0.5, reel.duration * 0.75, lastT];
    const times = [];
    for (const v of rawTimes) {
      const clamped = Math.max(0, Math.min(reel.duration, Number(v)));
      if (!Number.isFinite(clamped)) continue;
      if (!times.some((x) => Math.abs(x - clamped) < 1e-4)) times.push(clamped);
    }
    times.sort((a, b) => a - b);
    const sha = (buf) => createHash("sha256").update(buf).digest("hex");
    const fwdBufs = [];
    const fwd = [];
    for (const t of times) {
      const b = await screenshotAt(cdp, t);
      fwdBufs.push(b);
      fwd.push(sha(b));
    }
    const revBufs = new Array(times.length);
    const rev = new Array(times.length);
    for (let i = times.length - 1; i >= 0; i--) {
      const b = await screenshotAt(cdp, times[i]);
      revBufs[i] = b;
      rev[i] = sha(b);
    }
    const saveDiffDir = args.debugDiff || args.qaDir ? resolve(args.qaDir || join(dirname(htmlPath), "det-diff")) : null;
    const detTolerance = args.strictBitExact ? 0 : Math.max(0, Number(args.detTolerance) || 0);
    const checks = times.map((t, i) => {
      const match = fwd[i] === rev[i];
      const item = {
        t: Number(t.toFixed(3)),
        match,
        fwdSha256: fwd[i].slice(0, 16),
        revSha256: rev[i].slice(0, 16),
      };
      if (!match) {
        const stats = diffPngBuffers(fwdBufs[i], revBufs[i]);
        if (stats) {
          Object.assign(item, stats);
          if (detTolerance > 0 && typeof stats.maxChannelDelta === "number" && stats.maxChannelDelta <= detTolerance) {
            item.jitterOnly = true;
          }
        }
        if (saveDiffDir && args.debugDiff) {
          mkdirSync(saveDiffDir, { recursive: true });
          const tag = "diff-t" + t.toFixed(2).replace(".", "_");
          const fPath = join(saveDiffDir, tag + "-fwd.png");
          const rPath = join(saveDiffDir, tag + "-rev.png");
          writeFileSync(fPath, fwdBufs[i]);
          writeFileSync(rPath, revBufs[i]);
          item.savedFwd = fPath;
          item.savedRev = rPath;
        }
      }
      return item;
    });
    const bitExactCount = checks.filter((c) => c.match).length;
    const jitterChecks = checks.filter((c) => !c.match && c.jitterOnly);
    const hardFailChecks = checks.filter((c) => !c.match && !c.jitterOnly);
    const ok = hardFailChecks.length === 0;
    const result = {
      ok,
      determinism: ok,
      bitExact: bitExactCount === checks.length,
      visuallyDeterministic: ok,
      bitExactCount,
      jitterOnlyCount: jitterChecks.length,
      tolerance: detTolerance,
      total: checks.length,
      duration: reel.duration,
      fps: reel.fps,
      width: reel.width,
      height: reel.height,
      checks,
    };
    if (jitterChecks.length > 0) {
      result.warning =
        "Detected " +
        jitterChecks.length +
        " frame(s) with <= " +
        detTolerance +
        "/255 channel jitter (typical Chromium Skia software dithering on large CSS radial-gradient/box-shadow, visually identical). Passed as visually deterministic; pass --strict-bit-exact to enforce 0-LSB SHA-256, or use solid fills/Canvas to eliminate gradient dithering.";
    }
    console.log(JSON.stringify(result, null, 2));
    if (!ok) {
      const bad = hardFailChecks.map((c) => "t=" + c.t + "s").join(", ");
      die(
        "determinism check failed (" +
          bitExactCount +
          "/" +
          checks.length +
          " bit-exact, " +
          hardFailChecks.length +
          " hard diff > " +
          detTolerance +
          " LSB at " +
          bad +
          ")",
        1
      );
    }
    return result;
  });
}

async function exportScene(htmlPath, args) {
  assertFfmpeg(true);
  const outPath = resolve(args.out || join(dirname(htmlPath), "out.mp4"));
  assertMp4(outPath);
  ensureDir(dirname(outPath), "output dir");
  ensureDir(args.qaDir ? resolve(args.qaDir) : join(dirname(outPath), "qa"), "qa dir");
  progressDir = dirname(outPath);
  const ownedFrames = args.framesDir ? null : mkdtempSync(join(dirname(outPath), ".frames-"));
  const framesDir = args.framesDir ? resolve(args.framesDir) : ownedFrames;
  mkdirSync(framesDir, { recursive: true });
  framesDrop = () => {
    if (args.keepFrames || args.framesDir || !ownedFrames) return;
    try {
      rmSync(ownedFrames, { recursive: true, force: true });
    } catch {}
  };
  const sceneRel = fileUrl(htmlPath, progressDir).replace(/^\/file\//, "");
  let reel;
  let total = 0;
  let streamSink = null;
  let jobs = Math.max(1, args.jobs || 1);
  const seen = new Set();
  let qaPts = null;
  // 流式导出时 ffmpeg 从 stdin 吃帧，磁盘只需要留 QA 抽帧那几张；
  // --keep-frames / --frames-dir 仍全量落盘。
  const saveAllFrames = !useStream() || args.keepFrames || !!args.framesDir;
  try {
    const tickFrame = (idx, t, buf, tot, r) => {
      const tick = {
        phase: "capture",
        scene: sceneRel,
        current: idx + 1,
        total: tot,
        t,
        fps: r.fps,
        duration: r.duration,
        width: r.width,
        height: r.height,
        message: "截帧 " + (idx + 1) + "/" + tot,
      };
      if (idx % 8 === 0 || idx === tot - 1) {
        const previewPath = progressPaths().preview;
        writeFileSync(previewPath, buf);
        tick.preview = fileUrl(previewPath, progressDir);
      }
      report(tick);
    };

    if (jobs <= 1) {
      await withBrowser(htmlPath, args, async (cdp) => {
        reel = await readReel(cdp, args);
        await preparePage(cdp, reel, htmlPath, args);
        total = Math.max(2, Math.round(reel.duration * reel.fps));
        qaPts = qaPoints(reel, args.qaAt);
        const saveOnly = saveAllFrames
          ? null
          : new Set(qaPts.map((n) => Math.min(total - 1, Math.max(0, Math.round(n.t * reel.fps)))));
        report({
          phase: "capture",
          scene: sceneRel,
          current: 0,
          total,
          t: 0,
          fps: reel.fps,
          duration: reel.duration,
          width: reel.width,
          height: reel.height,
          message: "开始截帧 0/" + total,
        });
        if (useStream()) streamSink = startFramePipe(partialPath(outPath), reel.fps, args.crf, total, args.preset);
        await captureRange(cdp, framesDir, 0, total, reel.fps, reel.duration, (idx, t, buf) => {
          seen.add(idx);
          if (streamSink) streamSink.put(idx, buf);
          tickFrame(idx, t, buf, total, reel);
        }, 1, saveOnly);
      });
    } else {
      const started = [];
      try {
        const firstBrowser = await startBrowser(args);
        started.push(firstBrowser);
        const first = await openPage(firstBrowser.cdp, htmlPath, args);
        const r = await readReel(first, args);
        await preparePage(first, r, htmlPath, args);
        total = Math.max(2, Math.round(r.duration * r.fps));
        jobs = Math.max(1, Math.min(jobs, total));
        qaPts = qaPoints(r, args.qaAt);
        const saveOnly = saveAllFrames
          ? null
          : new Set(qaPts.map((n) => Math.min(total - 1, Math.max(0, Math.round(n.t * r.fps)))));
        const browserCount = Math.max(1, Math.min(args.browsers, jobs));
        for (let b = 1; b < browserCount; b++) started.push(await startBrowser(args));
        const streaming = useStream();
        const slices = [];
        if (streaming) {
          for (let j = 0; j < jobs; j++) {
            if (j >= total) break;
            slices.push({ start: j, count: Math.ceil((total - j) / jobs), stride: jobs });
          }
        } else {
          const chunk = Math.ceil(total / jobs);
          for (let j = 0; j < jobs; j++) {
            const start = j * chunk;
            if (start >= total) break;
            slices.push({ start, count: Math.min(chunk, total - start), stride: 1 });
          }
        }
        if (streaming) streamSink = startFramePipe(partialPath(outPath), r.fps, args.crf, total, args.preset);
        const pages = [];
        for (let i = 0; i < slices.length; i++) {
          const root = started[i % started.length].cdp;
          if (i === 0) {
            pages.push(first);
            continue;
          }
          const page = await openPage(root, htmlPath, args);
          await preparePage(page, r, htmlPath, args);
          pages.push(page);
        }
        report({
          phase: "capture",
          scene: sceneRel,
          current: 0,
          total,
          t: 0,
          fps: r.fps,
          duration: r.duration,
          width: r.width,
          height: r.height,
          message: "开始截帧 0/" + total + " ×" + pages.length + " 页",
        });
        const timer = setInterval(() => {
          const n = seen.size;
          report({
            phase: "capture",
            scene: sceneRel,
            current: n,
            total,
            fps: r.fps,
            duration: r.duration,
            width: r.width,
            height: r.height,
            message: "截帧 " + n + "/" + total + " ×" + pages.length + " 页",
          });
        }, 400);
        try {
          await Promise.all(
            slices.map((s, i) =>
              captureRange(pages[i], framesDir, s.start, s.count, r.fps, r.duration, (idx, t, buf) => {
                seen.add(idx);
                if (streamSink) streamSink.put(idx, buf);
                tickFrame(idx, t, buf, total, r);
              }, s.stride, saveOnly)
            )
          );
        } finally {
          clearInterval(timer);
        }
        if (seen.size < total) die("parallel capture missing frames: " + seen.size + "/" + total);
        reel = r;
      } finally {
        for (const s of started) await s.close();
      }
    }

    report({
      phase: "encode",
      scene: sceneRel,
      current: total,
      total,
      fps: reel.fps,
      duration: reel.duration,
      message: "ffmpeg 合成中",
    });
    const tempMp4 = partialPath(outPath);
    try {
      if (streamSink) await streamSink.promise;
      else
        await run(FFMPEG_BIN, [
          "-y",
          "-framerate",
          String(reel.fps),
          "-i",
          join(framesDir, "%06d.png"),
          "-c:v",
          "libx264",
          "-preset",
          args.preset,
          "-pix_fmt",
          "yuv420p",
          "-crf",
          String(args.crf),
          "-movflags",
          "+faststart",
          tempMp4,
        ]);
      await assertEncoded(tempMp4, total, reel.fps);
      renameSync(tempMp4, outPath);
    } catch (err) {
      try {
        rmSync(tempMp4, { force: true });
      } catch {}
      if (err && err.reelExit) throw err;
      die(err && err.message ? err.message : String(err));
    }

    const qaDir = args.qaDir ? resolve(args.qaDir) : join(dirname(outPath), "qa");
    const qa = [];
    const qaList = [];
    mkdirSync(qaDir, { recursive: true });
    const pts = qaPts || qaPoints(reel, args.qaAt);
    for (const [i, node] of pts.entries()) {
      const idx = Math.min(total - 1, Math.max(0, Math.round(node.t * reel.fps)));
      const dest = join(qaDir, "qa-" + String(i).padStart(2, "0") + ".png");
      const src = join(framesDir, String(idx).padStart(6, "0") + ".png");
      if (!existsSync(src)) die("QA 帧缺失：" + src + "（流式导出只保留 QA 帧，不应发生）");
      copyFileSync(src, dest);
      qa.push(dest);
      qaList.push({ file: basename(dest), t: node.t, label: node.label || "" });
    }
    writeFileSync(
      join(qaDir, "qa.json"),
      JSON.stringify({ ok: true, mp4: outPath, duration: reel.duration, points: qaList }, null, 2)
    );
    const result = {
      ok: true,
      mp4: outPath,
      frames: total,
      fps: reel.fps,
      duration: reel.duration,
      width: reel.width,
      height: reel.height,
      jobs,
      qa,
    };
    report({
      phase: "done",
      scene: sceneRel,
      current: total,
      total,
      fps: reel.fps,
      duration: reel.duration,
      width: reel.width,
      height: reel.height,
      mp4: outPath,
      qa: qa.map((abs) => fileUrl(abs, progressDir)),
      message: "导出完成",
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    for (const sk of liveSinks) sk.abort(new Error("capture failed"));
    if (framesDrop) framesDrop();
    framesDrop = null;
  }
}

async function main() {
  installStop();
  const args = parseArgs(process.argv.slice(2));
  if (!args.help && args.screencast && (args.gpu || process.env.REEL_GPU === "1")) {
    console.error("[reel] --screencast 在 GPU 下实测更慢且帧不保证逐字节一致，已回退默认 captureScreenshot");
    args.screencast = false;
  }
  if (args.help || (!args.input && !args.fromMp4)) {
    console.log(`Usage:
  node capture.mjs <scene.html> --out out.mp4 [--qa-dir dir] [--jobs N]
  node capture.mjs <scene.html> --probe --qa-dir probe-dir
  node capture.mjs <scene.html> --at 20.5,41 --qa-dir shots
  node capture.mjs <scene.html> --check-determinism [--at 0,5,10] [--debug-diff]
  node capture.mjs --from-mp4 scene.mp4 --qa-dir scene-qa [--qa-at 0,19.5,40 | --probe-from scene.html]

  --probe      key-node stills (caption/chapter/probeAt/quartiles), no MP4
  --at S[,S…]  live HTML stills at these seconds (SEGMENT time, 0 → REEL.duration), no MP4
  --check-determinism  forward vs reverse seek SHA-256 bit-exact check (auto-reports diffPixels/maxDelta/bbox on mismatch)
  --debug-diff with --check-determinism: also dump mismatched fwd/rev PNG pairs to --qa-dir
  --from-mp4 F extract stills from a finished MP4 (ffmpeg; use for final QA)
  --probe-from HTML  with --from-mp4: automatically reuse window.REEL.probeAt timestamps from HTML
  --qa-at S[,S…]  override QA sample times (segment time for export; whole-film time for --from-mp4)
  --jobs N     parallel headless windows (default = CPU count)
  --browsers N browser processes (default = ceil(jobs/2), at least 1, not more than jobs)
  --crf N      x264 quality, lower is better (default 14)
  --preset P   x264 preset: ultrafast..veryslow (default medium; faster = less CPU heat, bigger file)
  --screencast  CPU only: Page.startScreencast (lossless PNG) instead of per-frame captureScreenshot; ignored with --gpu
  --fps overrides window.REEL.fps
  --width --height change the viewport only; they do not scale .stage
  --scale N    HiDPI deviceScaleFactor (e.g. 1.5 renders a 1280x720 scene natively at 1920x1080)
  --timeout N  page-load timeout in ms (default 20000)
  --duration must match window.REEL.duration; a mismatch is an error, not a trim
  --out must be a .mp4 path
  --browser PATH  --no-sandbox  --frames-dir DIR  --keep-frames
  --work-dir DIR  browser profile/work dir (default: POSIX out dir, else ~/.cache/reel; not /tmp)
  --software-composite  add --disable-gpu-compositing (software composite; WebGL stays on GPU)
  --gpu        headful: drop the default --headless=new --disable-gpu; backend left to Chromium
  --gpu-backend B  ANGLE backend: gl|vulkan|swiftshader|default (implies --gpu)
  --ozone P    ozone platform: wayland|x11 (implies --gpu)
  --allow-page-errors  export even if the page threw during load`);
    process.exit(args.help ? 0 : 64);
  }
  if (args.fromMp4) {
    progressDir = args.qaDir ? resolve(args.qaDir) : dirname(resolve(args.fromMp4));
    mkdirSync(progressDir, { recursive: true });
    await extractFromMp4(args);
    return;
  }
  const htmlPath = resolve(args.input);
  if (!existsSync(htmlPath)) die("html not found: " + htmlPath);
  if (args.checkDeterminism) {
    progressDir = args.qaDir ? resolve(args.qaDir) : dirname(htmlPath);
    await checkDeterminism(htmlPath, args);
    return;
  }
  if (args.at && args.at.length) {
    progressDir = args.qaDir ? resolve(args.qaDir) : dirname(htmlPath);
    mkdirSync(progressDir, { recursive: true });
    await browserStills(htmlPath, args);
    return;
  }
  if (args.probe) {
    progressDir = args.qaDir ? resolve(args.qaDir) : dirname(htmlPath);
    mkdirSync(progressDir, { recursive: true });
    await probeScene(htmlPath, args);
    return;
  }
  if (!args.out) {
    args.out = join(dirname(htmlPath), "out.mp4");
  }
  await exportScene(htmlPath, args);
}

main().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  if (!err.reelReported) report({ phase: "error", message: message.slice(0, 300) });
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(err.reelExit || 1);
});
