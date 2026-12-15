#!/usr/bin/env node
/**
 * layout-audit.mjs — 用真实 DOM 盒模型审计每个 .scene 的垂直分布、越界与元素重叠。
 * 只读：不截图、不改 HTML、不写产物。
 *
 *   node tools/layout-audit.mjs reel-out/part-01.html [part-02.html ...]
 *   node tools/layout-audit.mjs --step=0.5 --strict reel-out/part-01.html
 *   node tools/layout-audit.mjs --no-gbar --strict scene.html
 *   node tools/layout-audit.mjs --safe=140,944 --dump=scB part-01.html
 *
 * 场景识别不靠解析 at(i)（里面混着子拍时间），而是扫全片，取每个 .scene
 * 有效不透明度 ≥ 0.9 的最后一刻（淡出前，内容最完整）。
 * 有效不透明度 = 自身 × 所有祖先，避免"父层已淡出、子元素仍报 opacity:1"的假重叠。
 *
 * 安全区默认按画面高度同比缩放：1080p 用 140 / 944（13% / 87.4%，留给顶部余量与底部字幕/进度条）；
 * 无口播/无进度条宣传片或 L1 真机演示加 --no-gbar（或 --profile promo），安全区放宽到 y[48, 1032]。
 * 用 --safe=top,bottom 覆盖。--strict 时有越界、严重上重下轻或重叠就 exit 1。
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SEEK = readFileSync(join(ROOT, "runtime", "seek.js"), "utf8");
const KIT = readFileSync(join(ROOT, "runtime", "kit.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

/* ---------- 浏览器 ---------- */
function which(cmd) {
  if (!cmd) return null;
  const isWin = process.platform === "win32";
  const exts = isWin && !/\.(exe|cmd|bat)$/i.test(cmd) ? ["", ".exe", ".cmd"] : [""];
  if (isAbsolute(cmd) || cmd.includes("/") || cmd.includes("\\")) {
    for (const ext of exts) {
      if (existsSync(cmd + ext)) return cmd + ext;
    }
    return null;
  }
  for (const dir of (process.env.PATH || "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = join(dir, cmd + ext);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function findBrowser(explicit) {
  const isWin = process.platform === "win32";
  const isMac = process.platform === "darwin";
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localApp = process.env.LOCALAPPDATA || "";
  const cands = [
    explicit,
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
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/microsoft-edge",
    "/usr/bin/microsoft-edge-stable",
    "chromium",
    "chromium-browser",
    "google-chrome",
    "microsoft-edge",
  ].filter(Boolean);
  for (const c of cands) {
    const p = which(c);
    if (p) return p;
  }
  die("找不到 Chromium / Chrome / Edge。用 --browser PATH 指定，或设 REEL_BROWSER。");
}

function canSymlink(dir) {
  // Windows Chromium 不需要 SingletonLock 符号链接；只需确认目录可写即可。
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

// Chromium 的 profile 需要符号链接；FAT/NTFS 上用不了。优先 cwd，其次 ~/.cache/reel。
function layoutWorkParent(workDir) {
  const explicit = workDir || process.env.REEL_WORK_DIR;
  if (explicit) {
    const dir = resolve(explicit);
    mkdirSync(dir, { recursive: true });
    if (!canSymlink(dir)) die("work dir 不支持符号链接: " + dir);
    return dir;
  }
  if (process.platform === "win32") return tmpdir();
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  for (const dir of [process.cwd(), join(cache, "reel")]) {
    try {
      mkdirSync(dir, { recursive: true });
      if (canSymlink(dir)) return dir;
    } catch {}
  }
  return tmpdir();
}

function launch(browser, workDir) {
  const parent = layoutWorkParent(workDir);
  const work = mkdtempSync(join(parent, ".reel-layout-"));
  const profile = join(work, "profile");
  mkdirSync(profile, { recursive: true });
  const proc = spawn(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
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
      "--force-device-scale-factor=1",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { stdio: "ignore", env: { ...process.env, HOME: work } }
  );
  return { proc, work, profile };
}

async function waitPort(profile, timeoutMs = 20000) {
  const file = join(profile, "DevToolsActivePort");
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (existsSync(file)) {
      const [port, path] = readFileSync(file, "utf8").trim().split("\n");
      if (port && path) return { port: Number(port), wsPath: path };
    }
    await sleep(100);
  }
  throw new Error("浏览器没起来（等不到 DevToolsActivePort）");
}

async function newTarget(port) {
  const r = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
  if (!r.ok) throw new Error("新建标签页失败: HTTP " + r.status);
  return r.json();
}

function connect(wsUrl) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    ws.addEventListener("error", rej);
    ws.addEventListener("open", () =>
      res({
        send(method, params = {}) {
          const i = ++id;
          ws.send(JSON.stringify({ id: i, method, params }));
          return new Promise((r2, j2) => pending.set(i, { res: r2, rej: j2 }));
        },
        close() {
          ws.close();
        },
      })
    );
  });
}

async function evalJs(cdp, expression, awaitPromise = false) {
  const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error((d.exception && (d.exception.description || d.exception.value)) || d.text || "evaluate failed");
  }
  return r.result.value;
}

/* ---------- 页面内工具 ---------- */
const EFF_OP = `
function effOp(el){
  var o = 1, n = el;
  while (n && n.nodeType === 1) {
    var s = getComputedStyle(n);
    if (s.display === 'none' || s.visibility === 'hidden') return 0;
    o *= parseFloat(s.opacity);
    if (n.classList && n.classList.contains('scene')) break;
    n = n.parentElement;
  }
  return o;
}
function sceneKey(sc, i){ return sc.id || ('scene' + (i + 1)); }
function in3d(el){
  for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
    var s = getComputedStyle(n);
    if (s.perspective && s.perspective !== 'none') return true;
    if (s.transformStyle === 'preserve-3d') return true;
    if (n.classList && n.classList.contains('scene')) break;
  }
  return false;
}`;

const SCENE_OP_JS = `(function(){${EFF_OP}
  var out = {};
  document.querySelectorAll('.scene').forEach(function(sc, i){
    out[sceneKey(sc, i)] = +effOp(sc).toFixed(3);
  });
  return out;
})()`;

const AUDIT_JS = `(function () {${EFF_OP}
  var stage = document.querySelector('.stage');
  if (!stage) return { error: 'no .stage' };
  var sr = stage.getBoundingClientRect();
  function rel(r) {
    return { l: Math.round(r.left - sr.left), t: Math.round(r.top - sr.top),
             r: Math.round(r.right - sr.left), b: Math.round(r.bottom - sr.top) };
  }
  function ownText(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var n = el.childNodes[i];
      if (n.nodeType === 3 && n.textContent.trim().length) return true;
    }
    return false;
  }
  function decorated(el) {
    var s = getComputedStyle(el);
    var bw = parseFloat(s.borderTopWidth) + parseFloat(s.borderRightWidth) +
             parseFloat(s.borderBottomWidth) + parseFloat(s.borderLeftWidth);
    var bg = s.backgroundColor;
    var hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    return (bw > 0) || hasBg;
  }
  var scenes = [];
  document.querySelectorAll('.scene').forEach(function (sc, si) {
    var so = effOp(sc);
    if (!(so > 0.5)) return;                    // 只审"基本完全显示"的场景
    var all = [], items = [];
    sc.querySelectorAll('*').forEach(function (el) {
      if (!(effOp(el) > 0.5)) return;
      var r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      var rec = rel(r);
      rec.tag = el.tagName.toLowerCase();
      rec.cls = (el.className && el.className.toString ? el.className.toString() : '').slice(0, 30);
      rec.id = el.id || '';
      rec.text = ownText(el);
      rec.deco = decorated(el);
      rec.d3 = in3d(el);
      rec.ovl = Boolean(el.closest && el.closest('[data-reel-overlay]'));
      all.push({ el: el, rec: rec });
      if (!rec.ovl && (rec.text || rec.deco)) items.push(rec);
    });
    if (!items.length) return;
    var top = Math.min.apply(null, items.map(function (i) { return i.t; }));
    var bot = Math.max.apply(null, items.map(function (i) { return i.b; }));
    var lf  = Math.min.apply(null, items.map(function (i) { return i.l; }));
    var rt  = Math.max.apply(null, items.map(function (i) { return i.r; }));
    var ov = [];
    for (var i = 0; i < all.length; i++) {
      for (var j = i + 1; j < all.length; j++) {
        var A = all[i], B = all[j];
        if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
        if (!(A.rec.text || A.rec.deco) || !(B.rec.text || B.rec.deco)) continue;
        if (A.rec.d3 || B.rec.d3) continue;   // 3D 上下文里 2D 盒模型重叠不代表真的压住
        if (A.rec.ovl || B.rec.ovl) continue; // 显式标注 data-reel-overlay 的悬浮气泡/磨砂光斑豁免重叠告警
        var w = Math.min(A.rec.r, B.rec.r) - Math.max(A.rec.l, B.rec.l);
        var h = Math.min(A.rec.b, B.rec.b) - Math.max(A.rec.t, B.rec.t);
        if (w > 2 && h > 2) {
          ov.push({ a: (A.rec.id ? '#' + A.rec.id : A.rec.tag + '.' + A.rec.cls),
                    b: (B.rec.id ? '#' + B.rec.id : B.rec.tag + '.' + B.rec.cls),
                    w: Math.round(w), h: Math.round(h),
                    ar: [A.rec.l, A.rec.t, A.rec.r, A.rec.b],
                    br: [B.rec.l, B.rec.t, B.rec.r, B.rec.b] });
        }
      }
    }
    scenes.push({ id: sceneKey(sc, si), op: +so.toFixed(2),
                  bbox: { t: top, b: bot, l: lf, r: rt },
                  items: items.length, ovn: ov.length, ov: ov.slice(0, 8),
                  dump: items.map(function (i) {
                    return (i.id ? '#' + i.id : i.tag + '.' + i.cls) +
                           ' y[' + i.t + ',' + i.b + '] x[' + i.l + ',' + i.r + ']' +
                           (i.text ? ' T' : '') + (i.deco ? ' D' : '');
                  }) });
  });
  return { scenes: scenes };
})()`;

function parseArgs(argv) {
  const opts = { step: 1, safe: null, noGbar: false, dump: null, strict: false, browser: null, json: false, workDir: null, files: [] };
  // 统一兼容 --flag=value 与 --flag value（与 capture.mjs 一致）
  const flat = [];
  for (const raw of argv) {
    if (raw.startsWith("--") && raw.includes("=")) {
      const idx = raw.indexOf("=");
      flat.push(raw.slice(0, idx), raw.slice(idx + 1));
    } else {
      flat.push(raw);
    }
  }
  const usage =
    "用法: node tools/layout-audit.mjs [--step 1] [--no-gbar | --profile promo] [--safe top,bottom] [--dump scB] [--strict] [--json] [--browser PATH] [--work-dir DIR] <html...>";
  for (let i = 0; i < flat.length; i++) {
    const a = flat[i];
    const next = () => {
      const v = flat[++i];
      if (v == null) die("missing value for " + a);
      return v;
    };
    if (a === "-h" || a === "--help") {
      console.log(usage);
      process.exit(0);
    } else if (a === "--step") opts.step = Math.max(0.1, Number(next()) || 1);
    else if (a === "--safe") opts.safe = next().split(",").map(Number);
    else if (a === "--no-gbar" || a === "--promo") opts.noGbar = true;
    else if (a === "--profile") {
      const p = String(next()).toLowerCase();
      if (p === "promo" || p === "concept" || p === "l1" || p === "l2" || p === "l3") opts.noGbar = true;
      else if (p !== "explainer" && p !== "default") die("unknown --profile " + p + " (use promo|concept|explainer)");
    } else if (a === "--dump") opts.dump = next();
    else if (a === "--strict") opts.strict = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--browser" || a === "--edge") opts.browser = next();
    else if (a === "--work-dir") opts.workDir = next();
    else if (a.startsWith("-")) die("unknown flag " + a);
    else opts.files.push(a);
  }
  if (!opts.files.length) {
    die(usage);
  }
  return opts;
}

async function auditOne(cdp, file, opts) {
  const url = pathToFileURL(resolve(file)).href;
  await cdp.send("Page.navigate", { url });
  const start = Date.now();
  while (Date.now() - start < 20000) {
    if ((await evalJs(cdp, "document.readyState")) === "complete") break;
    await sleep(80);
  }
  await sleep(200);
  const R = JSON.parse((await evalJs(cdp, "JSON.stringify(window.REEL||{})")) || "{}");
  if (!R.duration || !R.width || !R.height) {
    console.error(`[skip] ${file}: 没有 window.REEL {duration,width,height}`);
    return [];
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: R.width,
    height: R.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evalJs(cdp, SEEK + "\n" + KIT);
  await sleep(120);

  const safeTop = opts.safe ? opts.safe[0] : Math.round((R.height * (opts.noGbar ? 48 : 140)) / 1080);
  const safeBot = opts.safe ? opts.safe[1] : Math.round((R.height * (opts.noGbar ? 1032 : 944)) / 1080);
  const imbalance = Math.round(R.height * 0.15);
  const name = basename(file);
  if (!opts.json) {
    const modeTag = opts.safe ? " [custom]" : opts.noGbar ? " [promo/no-gbar]" : " [explainer]";
    console.log(`\n===== ${name}  ${R.width}x${R.height}  dur=${R.duration}s  安全区 y[${safeTop},${safeBot}]${modeTag}`);
  }

  // 取每个 scene 完全显示区间里的最后一刻（淡出前），那时内容最完整。
  const lastGood = {};
  for (let t = 0; t <= R.duration; t += opts.step) {
    await evalJs(cdp, `window.__reelSeek(${t})`);
    const ops = await evalJs(cdp, SCENE_OP_JS);
    for (const k in ops) if (ops[k] >= 0.9) lastGood[k] = t;
  }

  const rows = [];
  for (const id of Object.keys(lastGood).sort()) {
    const t = Math.max(0, lastGood[id] - 0.15);
    await evalJs(cdp, `window.__reelSeek(${t})`);
    await evalJs(
      cdp,
      "new Promise(function(r){requestAnimationFrame(function(){requestAnimationFrame(r);});})",
      true
    );
    const data = await evalJs(cdp, AUDIT_JS);
    if (!data || data.error) {
      if (!opts.json) console.error(`  [warn] ${id}: ${data && data.error}`);
      continue;
    }
    for (const sc of data.scenes) {
      if (sc.id !== id) continue;
      const gapTop = sc.bbox.t - safeTop;
      const gapBot = safeBot - sc.bbox.b;
      const dy = Math.round((safeTop + safeBot) / 2 - (sc.bbox.t + sc.bbox.b) / 2);
      const overflow = gapTop < 0 || gapBot < 0;
      // 仅拦截真正的"上重下轻"（顶部偏满且下方大面积空档）；允许垂直居中的极简开场/终场留白（不再逼迫塞卡片撑高度）
      const tooEmpty = gapBot > imbalance && (gapBot - gapTop) > imbalance;
      const bad = overflow || tooEmpty || sc.ovn > 0;
      rows.push({ file: name, id, t, gapTop, gapBot, dy, sc, bad, overflow, tooEmpty });
      if (!opts.json) {
        const why = overflow ? "   <== 内容出安全区" : tooEmpty ? "   <== 下方空太多" : sc.ovn ? "   <== 有重叠" : "";
        console.log(
          `  #${String(id).padEnd(6)} t=${String(t.toFixed(2)).padStart(7)}  ` +
            `bbox y[${String(sc.bbox.t).padStart(4)},${String(sc.bbox.b).padStart(4)}]  ` +
            `上空档=${String(gapTop).padStart(4)}  下空档=${String(gapBot).padStart(4)}  ` +
            `建议 dy=${String(dy).padStart(5)}${why}`
        );
        if (sc.ovn) {
          console.log(`         !! 重叠 ${sc.ovn} 对:`);
          for (const o of sc.ov) {
            console.log(
              `            ${o.a} x[${o.ar[0]},${o.ar[2]}] y[${o.ar[1]},${o.ar[3]}]` +
                `  ×  ${o.b} x[${o.br[0]},${o.br[2]}] y[${o.br[1]},${o.br[3]}]` +
                `   (${o.w}x${o.h}px)`
            );
          }
        }
        if (opts.dump && opts.dump === sc.id) {
          console.log(`         ---- ${sc.id} 全部块（按 y 排序）----`);
          const lines = sc.dump.slice().sort((a, b) => {
            const ya = Number((a.match(/y\[(-?\d+)/) || [0, 0])[1]);
            const yb = Number((b.match(/y\[(-?\d+)/) || [0, 0])[1]);
            return ya - yb;
          });
          for (const L of lines) console.log(`            ${L}`);
        }
      }
    }
  }
  return rows;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const browser = findBrowser(opts.browser);
  const { proc, work, profile } = launch(browser, opts.workDir);
  try {
    const { port } = await waitPort(profile);
    const target = await newTarget(port);
    const cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    const all = [];
    for (const f of opts.files) all.push(...(await auditOne(cdp, f, opts)));
    cdp.close();

    const bad = all.filter((r) => r.bad);
    const ovs = all.filter((r) => r.sc.ovn);
    const plan = {};
    for (const r of all) {
      plan[r.file] = plan[r.file] || {};
      plan[r.file][r.id] = { dy: r.dy, top: r.sc.bbox.t, bot: r.sc.bbox.b, h: r.sc.bbox.b - r.sc.bbox.t, ov: r.sc.ovn };
    }
    if (!opts.json) {
      console.log(`\n----- 汇总：${all.length} 个场景，${bad.length} 个需调整；有重叠的场景 ${ovs.length} 个`);
      for (const r of bad) {
        const why = r.overflow ? "出安全区" : r.tooEmpty ? "下方空太多" : "重叠";
        console.log(`  ${r.file} #${r.id}  dy=${r.dy}  上空档=${r.gapTop} 下空档=${r.gapBot}  (${why})`);
      }
    }
    console.log("LAYOUT_JSON:" + JSON.stringify(plan));
    if (opts.strict && bad.length) process.exitCode = 1;
  } finally {
    try {
      proc.kill(process.platform === "win32" ? undefined : "SIGKILL");
    } catch {}
    await sleep(150);
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 });
    } catch {}
  }
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
