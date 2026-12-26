#!/usr/bin/env node
/**
 * Reel panel: live preview of whatever the calling agent writes.
 * Does not call a model. Generation is the agent that loaded the skill.
 *
 *   node tools/panel.mjs [--dir $PWD/reel-out] [--port 8766] [--no-open] [scene.html]
 */

import { spawn } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  watch,
} from "node:fs";
import http from "node:http";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { injectSidecarJs, loadAudioForHtml, loadBeatsForHtml, loadCuesForHtml, loadGbarForHtml } from "./captions.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { port: 8766, open: true, scene: null, dir: process.env.REEL_OUT || null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port") args.port = Number(argv[++i]);
    else if (a === "--dir") args.dir = argv[++i];
    else if (a === "--no-open") args.open = false;
    else if (a === "--open") args.open = true;
    else if (!a.startsWith("-")) args.scene = a;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.dir && args.scene) args.dir = dirname(resolve(args.scene));
const OUT_DIR = resolve(args.dir || join(process.cwd(), "reel-out"));
mkdirSync(OUT_DIR, { recursive: true });

function under(root, p) {
  const full = resolve(root, p);
  const rel = relative(root, full);
  if (rel.startsWith("..") || rel.split(sep).includes("..")) return null;
  return full;
}

function resolveScene(rel) {
  if (!rel) return null;
  if (rel.startsWith("examples/")) return under(ROOT, rel);
  return under(OUT_DIR, rel) || under(ROOT, rel);
}

function resolvePublic(rel) {
  if (!rel) return null;
  return under(OUT_DIR, rel) || under(ROOT, rel);
}

function publicUrl(abs) {
  const fromOut = relative(OUT_DIR, abs);
  if (!fromOut.startsWith("..")) return "/file/" + fromOut.replace(/\\/g, "/");
  const fromRoot = relative(ROOT, abs);
  if (!fromRoot.startsWith("..")) return "/file/" + fromRoot.replace(/\\/g, "/");
  return null;
}

function isPreviewBundle(abs, name) {
  if (name === "preview.html") return true;
  try {
    return readFileSync(abs, "utf8").slice(0, 160).includes("howl-reel-preview-bundle");
  } catch {
    return false;
  }
}

function listScenes() {
  const out = [];
  if (existsSync(OUT_DIR)) {
    for (const name of readdirSync(OUT_DIR).sort()) {
      if (name.startsWith(".")) continue;
      const full = join(OUT_DIR, name);
      if (name.endsWith(".html")) {
        if (!isPreviewBundle(full, name)) out.push(name);
        continue;
      }
      let isDir = false;
      try {
        isDir = statSync(full).isDirectory();
      } catch {
        isDir = false;
      }
      if (!isDir) continue;
      // 按段聚合：reel-out/part-01/part-01.html。只扫一层，避免把 build/ 里的中间件也列出来。
      for (const sub of readdirSync(full).sort()) {
        if (sub.endsWith(".html") && !sub.startsWith(".") && !isPreviewBundle(join(full, sub), sub)) {
          out.push(name + "/" + sub);
        }
      }
    }
  }
  const examples = join(ROOT, "examples");
  if (existsSync(examples)) {
    for (const name of readdirSync(examples).sort()) {
      if (name.endsWith(".html")) out.push("examples/" + name);
    }
  }
  return out;
}

function htmlOffset(html) {
  const m = String(html).match(/\boffset\s*:\s*(-?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

function injectRuntime(html, htmlPath) {
  const loaded = htmlPath ? loadCuesForHtml(htmlPath, htmlOffset(html)) : { cues: [], error: null };
  if (loaded.error) console.error("[reel] " + loaded.error);
  const cues = loaded.cues;
  const gbar = htmlPath ? loadGbarForHtml(htmlPath) : { chapters: [] };
  const beats = htmlPath ? loadBeatsForHtml(htmlPath) : { data: null };
  const cap = injectSidecarJs(cues, gbar, beats);
  // Read per request: the panel is long-lived, so a cached copy would hide edits to runtime/.
  const seek = readFileSync(join(ROOT, "runtime", "seek.js"), "utf8");
  const kit = readFileSync(join(ROOT, "runtime", "kit.js"), "utf8");
  const tag = "<script>\n" + cap + seek + "\n" + kit + "\n</script>\n";
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, () => tag + "</body>");
  return html + tag;
}

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

function mime(p) {
  return (
    {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".mp4": "video/mp4",
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".flac": "audio/flac",
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
    }[extname(p).toLowerCase()] || "application/octet-stream"
  );
}

function streamWithRange(req, res, abs) {
  const st = statSync(abs);
  const total = st.size;
  const type = mime(abs);
  const range = req.headers.range;
  if (range) {
    const m = String(range).match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (start <= end && start < total) {
        res.writeHead(206, {
          "content-type": type,
          "content-range": `bytes ${start}-${end}/${total}`,
          "accept-ranges": "bytes",
          "content-length": end - start + 1,
          "cache-control": "no-store",
        });
        createReadStream(abs, { start, end }).pipe(res);
        return;
      }
    }
  }
  res.writeHead(200, {
    "content-type": type,
    "content-length": total,
    "accept-ranges": "bytes",
    "cache-control": "no-store",
  });
  createReadStream(abs).pipe(res);
}

function whichEdge() {
  for (const c of [
    process.env.REEL_BROWSER,
    process.env.REEL_EDGE,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge-stable",
    "/opt/microsoft/msedge/msedge",
    "/usr/bin/microsoft-edge",
  ].filter(Boolean)) {
    if (existsSync(c)) return c;
  }
  return null;
}

function openEdge(url) {
  const edge = whichEdge();
  if (!edge) {
    console.error("browser not found; open " + url + " yourself");
    return;
  }
  spawn(edge, ["--new-window", url], { detached: true, stdio: "ignore" }).unref();
}

const clients = new Set();
let lastProgress = null;

function emit(event) {
  const line = "data: " + JSON.stringify(event) + "\n\n";
  for (const res of clients) {
    try {
      res.write(line);
    } catch {
      clients.delete(res);
    }
  }
}

function fileMtime(rel) {
  const abs = resolveScene(rel);
  if (!abs || !existsSync(abs)) return 0;
  try {
    return statSync(abs).mtimeMs;
  } catch {
    return 0;
  }
}

function loadPartsSequence() {
  const partsPath = join(OUT_DIR, "parts.json");
  if (!existsSync(partsPath)) {
    return { hasSequence: false, title: "", sharedAudio: false, masterAudioAbs: null, masterAudioUrl: null, parts: [] };
  }
  try {
    const cfg = JSON.parse(readFileSync(partsPath, "utf8"));
    const cfgParts = Array.isArray(cfg.parts) ? cfg.parts : [];
    const resolved = [];
    for (const p of cfgParts) {
      if (!p || !p.id) continue;
      const pid = String(p.id).replace(/\.html$/i, "");
      const cand1 = join(OUT_DIR, pid + ".html");
      const cand2 = join(OUT_DIR, pid, pid + ".html");
      let rel = null;
      let abs = null;
      if (existsSync(cand1)) { rel = pid + ".html"; abs = cand1; }
      else if (existsSync(cand2)) { rel = pid + "/" + pid + ".html"; abs = cand2; }
      if (!abs) continue;
      const beats = loadBeatsForHtml(abs);
      const audioAbs = loadAudioForHtml(abs, beats);
      resolved.push({
        id: pid,
        chapter: p.chapter || pid,
        scene: rel,
        audioAbs: audioAbs ? resolve(audioAbs) : null,
        audioUrl: audioAbs ? "/api/audio?scene=" + encodeURIComponent(rel) + "&t=" + statSync(audioAbs).mtimeMs : null,
        startOffset: (beats.data && Number(beats.data.startOffset)) || 0,
        bpm: (beats.data && Number(beats.data.bpm)) || 0,
      });
    }
    if (resolved.length < 2) {
      return { hasSequence: false, title: "", sharedAudio: false, masterAudioAbs: null, masterAudioUrl: null, parts: [] };
    }
    let masterAudioAbs = null;
    if (cfg.audio && existsSync(resolve(OUT_DIR, cfg.audio))) {
      masterAudioAbs = resolve(OUT_DIR, cfg.audio);
    } else {
      const uniq = new Set(resolved.map((x) => x.audioAbs).filter(Boolean));
      if (uniq.size === 1) masterAudioAbs = Array.from(uniq)[0];
    }
    const masterAudioUrl = masterAudioAbs ? publicUrl(masterAudioAbs) + "?t=" + statSync(masterAudioAbs).mtimeMs : null;
    return {
      hasSequence: true,
      title: cfg.title || "整片连播",
      sharedAudio: Boolean(masterAudioAbs),
      masterAudioAbs,
      masterAudioUrl,
      parts: resolved.map(({ audioAbs, ...pub }) => pub),
    };
  } catch {
    return { hasSequence: false, title: "", sharedAudio: false, masterAudioAbs: null, masterAudioUrl: null, parts: [] };
  }
}

function publicPartsSequence() {
  const { masterAudioAbs, ...pub } = loadPartsSequence();
  return pub;
}

function statusPayload() {
  return {
    type: "status",
    scenes: listScenes(),
    parts: publicPartsSequence(),
    mtimes: Object.fromEntries(listScenes().map((s) => [s, fileMtime(s)])),
  };
}

function spawnTool(scriptName, argv) {
  return new Promise((resolveP, reject) => {
    const p = spawn(process.execPath, [join(ROOT, "tools", scriptName), ...argv], {
      cwd: OUT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => (out += c.toString()));
    p.stderr.on("data", (c) => (err += c.toString()));
    p.on("close", (code) => {
      if (code !== 0) reject(new Error(err || out || scriptName + " exited " + code));
      else resolveP(out.trim());
    });
  });
}

async function captureSequence() {
  const seq = loadPartsSequence();
  if (!seq.hasSequence) throw new Error("未检测到多段 parts.json 配置");
  const mp4s = [];
  const allQa = [];
  for (let i = 0; i < seq.parts.length; i++) {
    const part = seq.parts[i];
    emit({ type: "log", text: `截帧第 ${i + 1}/${seq.parts.length} 段：${part.scene}` });
    const res = await capture(part.scene);
    mp4s.push(res.mp4);
    if (Array.isArray(res.qa)) allQa.push(...res.qa);
  }
  const concatOut = join(OUT_DIR, "scene.mp4");
  emit({ type: "log", text: "正在无损拼接多段视频…" });
  await spawnTool("concat.mjs", [...mp4s, "--out", concatOut]);
  let finalMp4 = concatOut;
  if (seq.masterAudioAbs && existsSync(seq.masterAudioAbs)) {
    const muxOut = join(OUT_DIR, "scene-vo.mp4");
    emit({ type: "log", text: "正在一次性混入整片连续音轨…" });
    await spawnTool("mux.mjs", ["--video", concatOut, "--bgm", seq.masterAudioAbs, "--bgm-fade", "0", "--out", muxOut]);
    finalMp4 = muxOut;
  }
  const outJson = { ok: true, mp4: finalMp4, mp4Url: publicUrl(finalMp4), qa: allQa };
  emit({ type: "capture", ok: true, scene: "__sequence__", qa: allQa, mp4: finalMp4 });
  return outJson;
}

function capture(sceneRel) {
  const html = resolveScene(sceneRel);
  if (!html || !existsSync(html)) throw new Error("scene not found: " + sceneRel);
  const base = sceneRel.replace(/[\\/]/g, "-").replace(/\.html$/i, "");
  const mp4 = join(OUT_DIR, base + ".mp4");
  const qaDir = join(OUT_DIR, base + "-qa");
  const script = join(ROOT, "tools", "capture.mjs");
  emit({ type: "log", text: "截帧 " + sceneRel });
  return new Promise((resolveP, reject) => {
    const p = spawn(process.execPath, [script, html, "--out", mp4, "--qa-dir", qaDir], {
      cwd: OUT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => {
      out += c.toString();
    });
    p.stderr.on("data", (c) => {
      err += c.toString();
    });
    p.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(err || out || "capture exited " + code));
        return;
      }
      const json = JSON.parse(out.trim().split("\n").filter(Boolean).pop());
      json.qa = (json.qa || []).map((abs) => publicUrl(abs)).filter(Boolean);
      json.mp4Url = publicUrl(json.mp4);
      emit({ type: "capture", ok: true, scene: sceneRel, qa: json.qa, mp4: json.mp4 });
      resolveP(json);
    });
  });
}

function watchAbs(abs, toRel) {
  if (!existsSync(abs)) return;
  let timer = null;
  watch(abs, (event, filename) => {
    if (!filename) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const rel = toRel(filename);
      if (filename === ".reel-progress.json") {
        try {
          lastProgress = JSON.parse(readFileSync(join(abs, filename), "utf8"));
          emit({ type: "progress", ...lastProgress });
        } catch {}
        return;
      }
      if (filename.startsWith(".")) return;
      if (filename.endsWith(".html")) {
        if (isPreviewBundle(join(abs, filename), filename)) return;
        emit({ type: "scene", path: rel, mtime: fileMtime(rel) });
        emit(statusPayload());
        emit({ type: "log", text: "已更新 " + rel });
      } else if (filename.endsWith(".srt") || filename.endsWith(".json")) {
        if (filename.startsWith(".")) return;
        emit({ type: "captions", path: rel });
        emit({ type: "log", text: "字幕/时间轴/节拍已更新 " + rel });
      } else if (/\.(?:wav|mp3|m4a|aac|ogg|flac)$/i.test(filename)) {
        emit({ type: "captions", path: rel });
        emit({ type: "log", text: "音轨已更新 " + rel });
      }
    }, 120);
  });
}

if (args.scene) {
  const abs = resolve(args.scene);
  const relOut = relative(OUT_DIR, abs);
  const relRoot = relative(ROOT, abs);
  if (!relOut.startsWith("..")) args.sceneRel = relOut.replace(/\\/g, "/");
  else if (!relRoot.startsWith("..")) args.sceneRel = relRoot.replace(/\\/g, "/");
}

watchAbs(OUT_DIR, (name) => name);
watchAbs(join(ROOT, "examples"), (name) => "examples/" + name);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  try {
    if (req.method === "GET" && url.pathname === "/") {
      send(
        res,
        200,
        readFileSync(join(ROOT, "runtime", "panel.html"), "utf8"),
        "text/html; charset=utf-8"
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write(":\n\n");
      clients.add(res);
      res.write("data: " + JSON.stringify(statusPayload()) + "\n\n");
      req.on("close", () => clients.delete(res));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/scenes") {
      send(res, 200, JSON.stringify({ scenes: listScenes(), parts: publicPartsSequence() }), "application/json");
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/parts") {
      send(res, 200, JSON.stringify({ ok: true, ...publicPartsSequence() }), "application/json");
      return;
    }
    if (req.method === "GET" && url.pathname === "/scene") {
      const rel = url.searchParams.get("path") || args.sceneRel || "examples/contract.html";
      const abs = resolveScene(rel);
      if (!abs || !existsSync(abs)) {
        send(res, 404, "scene not found");
        return;
      }
      send(res, 200, injectRuntime(readFileSync(abs, "utf8"), abs), "text/html; charset=utf-8");
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/audio-info") {
      const rel = url.searchParams.get("scene") || args.sceneRel || "";
      const abs = resolveScene(rel);
      if (!abs || !existsSync(abs)) {
        send(res, 200, JSON.stringify({ ok: true, audioUrl: null }), "application/json");
        return;
      }
      const beats = loadBeatsForHtml(abs);
      const audioAbs = loadAudioForHtml(abs, beats);
      if (!audioAbs) {
        send(
          res,
          200,
          JSON.stringify({ ok: true, audioUrl: null, bpm: (beats.data && beats.data.bpm) || 0 }),
          "application/json"
        );
        return;
      }
      send(
        res,
        200,
        JSON.stringify({
          ok: true,
          audioUrl: "/api/audio?scene=" + encodeURIComponent(rel) + "&t=" + statSync(audioAbs).mtimeMs,
          name: basename(audioAbs),
          startOffset: (beats.data && Number(beats.data.startOffset)) || 0,
          bpm: (beats.data && Number(beats.data.bpm)) || 0,
        }),
        "application/json"
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/audio") {
      const rel = url.searchParams.get("scene") || args.sceneRel || "";
      const abs = resolveScene(rel);
      const beats = abs ? loadBeatsForHtml(abs) : { data: null };
      const audioAbs = abs ? loadAudioForHtml(abs, beats) : null;
      if (!audioAbs || !existsSync(audioAbs) || !statSync(audioAbs).isFile()) {
        send(res, 404, "audio not found");
        return;
      }
      streamWithRange(req, res, audioAbs);
      return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/file/")) {
      const abs = resolvePublic(url.pathname.slice("/file/".length));
      if (!abs || !existsSync(abs) || !statSync(abs).isFile()) {
        send(res, 404, "not found");
        return;
      }
      streamWithRange(req, res, abs);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/progress") {
      send(res, 200, JSON.stringify(lastProgress || { phase: "idle" }), "application/json");
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/progress") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      lastProgress = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      emit({ type: "progress", ...lastProgress });
      send(res, 200, JSON.stringify({ ok: true }), "application/json");
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/capture") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const json = body.path === "__sequence__" ? await captureSequence() : await capture(body.path);
      send(res, 200, JSON.stringify(json), "application/json");
      return;
    }
    send(res, 404, "not found");
  } catch (err) {
    send(
      res,
      500,
      JSON.stringify({ ok: false, error: String(err.message || err) }),
      "application/json"
    );
  }
});

server.listen(args.port, "0.0.0.0", () => {
  const q = args.sceneRel ? "?scene=" + encodeURIComponent(args.sceneRel) : "";
  const local = "http://127.0.0.1:" + args.port + "/" + q;
  console.log("Reel panel http://0.0.0.0:" + args.port + "/" + q);
  console.log("watching " + OUT_DIR);
  if (args.open) openEdge(local);
});
