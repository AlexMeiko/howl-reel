#!/usr/bin/env node
/**
 * Reel 跨平台环境与字体预检工具（只读，不改动系统与工作区）
 * 用法：
 *   node tools/preflight.mjs [--json] [--cwd DIR]
 *
 * 检测项：
 *   1. Node.js 版本
 *   2. Chromium / Chrome / Edge 可执行文件（兼容 Windows / macOS / Linux + PATH）
 *   3. ffmpeg / ffprobe（优先检查 $PWD/.reel-tools/bin 与 $PWD/reel-out/.bin，再查 PATH）
 *   4. 中文字体与无衬线等宽字体（检测是否缺失优质简体中文黑体或存在衬线回退风险）
 *
 * 约定：当存在缺失工具或可显著提升画质的开源字体（SIL OFL 1.1）时，
 * Agent 应先询问用户：
 *   (A) 安装到系统并在必要时配置环境变量（PATH / 系统字体库）
 *   (B) 仅下载留在当前工作目录（例如 $PWD/.reel-tools/，不改动系统环境）
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";

const isWin = process.platform === "win32";
const isMac = process.platform === "darwin";

function parseArgs(argv) {
  const opts = { json: false, cwd: process.cwd() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--cwd" && argv[i + 1]) opts.cwd = resolve(argv[++i]);
    else if (a.startsWith("--cwd=")) opts.cwd = resolve(a.slice(6));
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/preflight.mjs [--json] [--cwd DIR]");
      process.exit(0);
    }
  }
  return opts;
}

function whichBin(name, extraDirs = []) {
  if (!name) return null;
  const exts = isWin && !/\.(exe|cmd|bat)$/i.test(name) ? ["", ".exe", ".cmd"] : [""];
  if (isAbsolute(name) || name.includes("/") || name.includes("\\")) {
    for (const ext of exts) {
      if (existsSync(name + ext)) return name + ext;
    }
    return null;
  }
  const dirs = [...extraDirs, ...(process.env.PATH || "").split(delimiter)].filter(Boolean);
  for (const d of dirs) {
    for (const ext of exts) {
      const p = join(d, name + ext);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function findBrowser(cwd) {
  const localBins = [join(cwd, ".reel-tools", "bin"), join(cwd, "reel-out", ".bin")];
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localApp = process.env.LOCALAPPDATA || "";
  const winCands = isWin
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
    : [];
  const macCands = isMac
    ? [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
      ]
    : [];
  const linuxCands = !isWin && !isMac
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
    : [];
  const all = [process.env.REEL_BROWSER, process.env.REEL_EDGE, ...winCands, ...macCands, ...linuxCands].filter(Boolean);
  for (const c of all) {
    const found = whichBin(c, localBins);
    if (found) return found;
  }
  return null;
}

function cmdOut(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 4000 });
    if (r.status === 0) return (r.stdout || "").trim();
  } catch {}
  return "";
}

function checkFonts() {
  const res = {
    platform: process.platform,
    cjkSansOk: false,
    monoSansOk: false,
    detected: {},
    warnings: [],
    recommendedUpgrades: [],
  };
  if (isWin) {
    const dirs = [
      join(process.env.WINDIR || "C:\\Windows", "Fonts"),
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts") : null,
    ].filter((d) => d && existsSync(d));
    const names = new Set();
    for (const d of dirs) {
      try {
        for (const f of readdirSync(d)) names.add(f.toLowerCase());
      } catch {}
    }
    const hasYahei = names.has("msyh.ttc") || names.has("msyhbd.ttc");
    const hasConsolas = names.has("consola.ttf");
    const hasCascadia = [...names].some((n) => n.startsWith("cascadia"));
    const hasInter = [...names].some((n) => n.startsWith("inter"));
    const hasJetBrains = [...names].some((n) => n.includes("jetbrainsmono"));
    const hasNotoCjk = [...names].some((n) => n.includes("notosanscjk") || n.includes("sourcehansans"));
    res.cjkSansOk = hasYahei || hasNotoCjk;
    res.monoSansOk = hasConsolas || hasCascadia || hasJetBrains;
    res.detected = { hasYahei, hasConsolas, hasCascadia, hasInter, hasJetBrains, hasNotoCjk };
    if (!res.cjkSansOk) res.warnings.push("未检测到 Microsoft YaHei / Noto Sans CJK SC，中文字体可能回退锯齿宋体。");
    if (!hasInter && !hasNotoCjk) {
      res.recommendedUpgrades.push({
        id: "ofl-fonts-win",
        name: "Inter + JetBrains Mono / Noto Sans CJK SC（SIL OFL 1.1 免费商用开源字体）",
        benefit: "在宣传片与跨平台导出时获得更克制的现代黑体/数字字形，消除 Windows/Linux 字重差异",
        systemOption: "安装到系统字体库（或 winget / 手动安装至用户字体目录）",
        workspaceOption: "下载 WOFF2/TTF 到当前工作目录（$PWD/.reel-tools/fonts/）并通过 @font-face 本地引用（不进 git 仓库）",
      });
    }
  } else if (isMac) {
    res.cjkSansOk = existsSync("/System/Library/Fonts/PingFang.ttc") || existsSync("/System/Library/Fonts/Hiragino Sans GB.ttc");
    res.monoSansOk = existsSync("/System/Library/Fonts/SFNSMono.ttf") || existsSync("/System/Library/Fonts/Menlo.ttc");
    res.detected = { pingFang: res.cjkSansOk, sfMono: res.monoSansOk };
  } else {
    const zhMatch = cmdOut("fc-match", ["-f", "%{family}", ":lang=zh-cn"]);
    const monoMatch = cmdOut("fc-match", ["-f", "%{family}", "monospace"]);
    const listAll = cmdOut("fc-list", [":", "family"]);
    const hasNotoCjkSc = /Noto Sans CJK SC|Source Han Sans SC|Noto Sans SC|WenQuanYi Micro Hei/i.test(listAll);
    const hasSansMono = /JetBrains Mono|Noto Sans Mono|DejaVu Sans Mono|Liberation Mono|Fira Code|Cascadia/i.test(listAll);
    const monoIsSerif = /serif|nimbus roman|times|song|simsun/i.test(monoMatch) && !/sans/i.test(monoMatch);
    res.cjkSansOk = hasNotoCjkSc;
    res.monoSansOk = hasSansMono && !monoIsSerif;
    res.detected = { zhDefault: zhMatch || "(unknown)", monoDefault: monoMatch || "(unknown)", hasNotoCjkSc, hasSansMono };
    if (!hasNotoCjkSc) {
      res.warnings.push(
        "Linux 缺少优质简体中文黑体（当前默认: " +
          (zhMatch || "未知") +
          "），可能导致中文缺字重或全角标点居中留白失真。"
      );
      res.recommendedUpgrades.push({
        id: "linux-cjk-fonts",
        name: "fonts-noto-cjk + fonts-noto-mono（SIL OFL 1.1 开源字体）",
        benefit: "解决 Linux 下中文缺字重、全角逗号居中、等宽字体回退衬线体的问题",
        systemOption: "sudo apt-get install -y fonts-noto-cjk fonts-noto-mono（或对应发行版包管理器）",
        workspaceOption: "下载 OFL 字体到 ~/.local/share/fonts 或 $PWD/.reel-tools/fonts/（不改动系统全局包）",
      });
    } else if (!res.monoSansOk) {
      res.warnings.push("Linux 默认 monospace (" + (monoMatch || "未知") + ") 可能回退为衬线体，建议安装 Noto Sans Mono / DejaVu Sans Mono。");
      res.recommendedUpgrades.push({
        id: "linux-mono-fonts",
        name: "fonts-noto-mono / fonts-dejavu-core（SIL OFL 1.1）",
        benefit: "确保代码、SQL、URL 与时间码在 Linux Chromium 下保持无衬线等宽",
        systemOption: "sudo apt-get install -y fonts-noto-mono fonts-dejavu-core",
        workspaceOption: "下载 Noto Sans Mono / JetBrains Mono 到 $PWD/.reel-tools/fonts/",
      });
    }
  }
  return res;
}

const opts = parseArgs(process.argv.slice(2));
const localBins = [join(opts.cwd, ".reel-tools", "bin"), join(opts.cwd, "reel-out", ".bin")];
const browser = findBrowser(opts.cwd);
const ffmpeg = whichBin(process.env.REEL_FFMPEG || "ffmpeg", localBins);
const ffprobe = whichBin(process.env.REEL_FFPROBE || "ffprobe", localBins);
const fonts = checkFonts();

const missing = [];
if (!browser) {
  missing.push({
    tool: "chromium/chrome/edge",
    impact: "阻断截帧、探针、版面审计与导出",
    systemOption: isWin ? "安装 Chrome/Edge 或设置 REEL_BROWSER" : "sudo apt-get install -y chromium",
    workspaceOption: "将便携版 Chromium 放入 $PWD/.reel-tools/ 并在命令传 --browser",
  });
}
if (!ffmpeg || !ffprobe) {
  missing.push({
    tool: !ffmpeg && !ffprobe ? "ffmpeg + ffprobe" : !ffmpeg ? "ffmpeg" : "ffprobe",
    impact: "可正常预览与截 PNG 探针，但无法本机编码 MP4、concat 拼接、mux 混音或 --from-mp4 抽帧",
    systemOption: isWin
      ? "winget install Gyan.FFmpeg（并确认加入系统 PATH）"
      : isMac
        ? "brew install ffmpeg"
        : "sudo apt-get install -y ffmpeg",
    workspaceOption: "仅下载便携版 ffmpeg/ffprobe 放入 $PWD/.reel-tools/bin/（capture.mjs 会自动发现，不改动系统 PATH）",
  });
}

const report = {
  ok: Boolean(browser && ffmpeg && ffprobe && fonts.cjkSansOk && fonts.monoSansOk),
  canPreviewAndProbe: Boolean(browser),
  canExportMp4: Boolean(browser && ffmpeg && ffprobe),
  platform: process.platform,
  node: process.version,
  cwd: opts.cwd,
  tools: { browser, ffmpeg, ffprobe },
  fonts,
  missing,
  recommendedUpgrades: fonts.recommendedUpgrades,
  installPolicy:
    "如缺少工具/字体或有更佳效果的开源字体（SIL OFL 1.1），须先询问用户：安装到系统（含必要环境变量）还是仅留在当前工作目录（$PWD/.reel-tools/）。禁止未经确认擅自修改系统环境或把商业字体拷贝进仓库。",
};

if (opts.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("=== Reel Preflight (" + report.platform + " · Node " + report.node + ") ===");
  console.log("  Browser : " + (browser || "[MISSING] 未找到 Chrome/Chromium/Edge"));
  console.log("  ffmpeg  : " + (ffmpeg || "[MISSING] 仅影响 MP4 导出/混音；PNG 探针与预览可用"));
  console.log("  ffprobe : " + (ffprobe || "[MISSING] 仅影响 MP4 校验与配音量时"));
  console.log("  Fonts   : CJK=" + (fonts.cjkSansOk ? "OK" : "WARN") + "  Mono=" + (fonts.monoSansOk ? "OK" : "WARN"));
  for (const w of fonts.warnings) console.log("  [字体提醒] " + w);
  if (missing.length) {
    console.log("\n缺失项（安装前请先询问用户：装到系统并配环境变量 vs 仅留在当前工作目录 .reel-tools/）：");
    for (const m of missing) {
      console.log("  - " + m.tool + "：" + m.impact);
      console.log("    系统方案：" + m.systemOption);
      console.log("    工作目录：" + m.workspaceOption);
    }
  }
  if (fonts.recommendedUpgrades.length) {
    console.log("\n画质增强建议（可选，安装前先征询用户装系统还是留工作目录）：");
    for (const u of fonts.recommendedUpgrades) {
      console.log("  - " + u.name + "：" + u.benefit);
      console.log("    系统方案：" + u.systemOption);
      console.log("    工作目录：" + u.workspaceOption);
    }
  }
  if (!missing.length && !fonts.recommendedUpgrades.length) {
    console.log("\n[OK] 环境与字体均已就绪。");
  }
}
process.exit(browser ? 0 : 2);
