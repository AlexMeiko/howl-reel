#!/usr/bin/env node
/**
 * Reel 跨平台环境、字体与技能版本预检工具（只读，不改动系统、技能目录与工作区）
 * 用法：
 *   node tools/preflight.mjs [--json] [--cwd DIR] [--no-update-check]
 *
 * 检测项：
 *   1. Node.js 版本
 *   2. Chromium / Chrome / Edge 可执行文件（兼容 Windows / macOS / Linux + PATH）
 *   3. ffmpeg / ffprobe（优先检查 $PWD/.reel-tools/bin 与 $PWD/reel-out/.bin，再查 PATH）
 *   4. 中文字体与无衬线等宽字体（检测是否缺失优质简体中文黑体或存在衬线回退风险）
 *   5. 技能仓库上游更新（仅 git 克隆目录执行 2.5s 超时只读对比，离线静默跳过，绝不自动覆盖）
 *
 * 约定：当存在缺失工具或可显著提升画质的开源字体（SIL OFL 1.1）时，
 * Agent 应先询问用户：
 *   (A) 安装到系统并在必要时配置环境变量（PATH / 系统字体库）
 *   (B) 仅下载留在当前工作目录（例如 $PWD/.reel-tools/，不改动系统环境）
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const isWin = process.platform === "win32";
const isMac = process.platform === "darwin";
const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_REPO_SLUG = "AlexMeiko/howl-reel";

function parseArgs(argv) {
  const opts = { json: false, cwd: process.cwd(), noUpdateCheck: process.env.REEL_NO_UPDATE_CHECK === "1" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--no-update-check") opts.noUpdateCheck = true;
    else if (a === "--cwd" && argv[i + 1]) opts.cwd = resolve(argv[++i]);
    else if (a.startsWith("--cwd=")) opts.cwd = resolve(a.slice(6));
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/preflight.mjs [--json] [--cwd DIR] [--no-update-check]");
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

function parseGithubSlug(remoteUrl) {
  if (!remoteUrl) return DEFAULT_REPO_SLUG;
  const m = remoteUrl.trim().match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i);
  return m ? m[1] : DEFAULT_REPO_SLUG;
}

function readLocalVersion(skillRoot) {
  try {
    const p = join(skillRoot, "VERSION");
    if (existsSync(p)) {
      const v = readFileSync(p, "utf8").trim().split(/\r?\n/)[0].trim();
      if (v) return v.replace(/^v/i, "");
    }
  } catch {}
  return "";
}

function compareSemver(a, b) {
  const pa = String(a || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

async function fetchWithTimeout(url, headers, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkSkillUpdate(skillRoot, skip) {
  const defaultUrl = "https://github.com/" + DEFAULT_REPO_SLUG;
  const localVersion = readLocalVersion(skillRoot);
  const inside = cmdOut("git", ["-C", skillRoot, "rev-parse", "--is-inside-work-tree"]);
  const isGit = inside === "true";
  const localSha = isGit ? cmdOut("git", ["-C", skillRoot, "rev-parse", "HEAD"]) : "";
  const hasSha = /^[0-9a-f]{40}$/i.test(localSha);
  const localShort = hasSha ? localSha.slice(0, 7) : "";
  const rawBranch = hasSha ? cmdOut("git", ["-C", skillRoot, "rev-parse", "--abbrev-ref", "HEAD"]) : "";
  const branch = rawBranch && rawBranch !== "HEAD" ? rawBranch : "main";
  const remoteUrl = hasSha ? cmdOut("git", ["-C", skillRoot, "remote", "get-url", "origin"]) : "";
  const slug = parseGithubSlug(remoteUrl);
  const repoUrl = "https://github.com/" + slug;
  const dirty = hasSha ? Boolean(cmdOut("git", ["-C", skillRoot, "status", "--porcelain"])) : false;

  if (skip) {
    return { checked: false, status: "disabled", hasUpdate: false, localVersion, localSha: localShort, repo: repoUrl };
  }
  if (typeof fetch !== "function") {
    return { checked: false, status: "unsupported", hasUpdate: false, localVersion, localSha: localShort, repo: repoUrl };
  }

  // 模式 1：git 克隆目录 — 精确对比上游分支 commit SHA
  if (hasSha) {
    try {
      const resp = await fetchWithTimeout(
        `https://api.github.com/repos/${slug}/commits/${encodeURIComponent(branch)}`,
        { "User-Agent": "howl-reel-preflight", Accept: "application/vnd.github+json" },
        2500
      );
      if (!resp.ok) {
        return {
          checked: false,
          status: "unreachable",
          httpStatus: resp.status,
          hasUpdate: false,
          localVersion,
          localSha: localShort,
          repo: repoUrl,
        };
      }
      const data = await resp.json();
      const remoteSha = String((data && data.sha) || "");
      if (!/^[0-9a-f]{40}$/i.test(remoteSha)) {
        return { checked: false, status: "unreachable", hasUpdate: false, localVersion, localSha: localShort, repo: repoUrl };
      }
      const remoteShort = remoteSha.slice(0, 7);
      const remoteSubject = String((data && data.commit && data.commit.message) || "").split(/\r?\n/)[0].trim();
      const remoteDate = String((data && data.commit && data.commit.committer && data.commit.committer.date) || "");
      if (remoteSha === localSha) {
        return {
          checked: true,
          mode: "git",
          status: "up_to_date",
          hasUpdate: false,
          localVersion,
          localSha: localShort,
          remoteSha: remoteShort,
          branch,
          dirty,
          repo: repoUrl,
        };
      }
      const anc = spawnSync("git", ["-C", skillRoot, "merge-base", "--is-ancestor", remoteSha, "HEAD"], { timeout: 2000 });
      if (anc.status === 0) {
        return {
          checked: true,
          mode: "git",
          status: "local_ahead",
          hasUpdate: false,
          localVersion,
          localSha: localShort,
          remoteSha: remoteShort,
          branch,
          dirty,
          repo: repoUrl,
        };
      }
      return {
        checked: true,
        mode: "git",
        status: "update_available",
        hasUpdate: true,
        localVersion,
        localSha: localShort,
        remoteSha: remoteShort,
        remoteSubject,
        remoteDate,
        branch,
        dirty,
        repo: repoUrl,
        updateCommand: `git -C "${skillRoot}" pull --ff-only`,
      };
    } catch {
      return { checked: false, mode: "git", status: "offline", hasUpdate: false, localVersion, localSha: localShort, repo: repoUrl };
    }
  }

  // 模式 2：非 git 安装（zip 压缩包 / 复制目录）— 通过 raw VERSION 文件做语义化版本对比（零 API 限额）
  if (!localVersion) {
    return { checked: false, mode: "version_file", status: "no_version_file", hasUpdate: false, repo: defaultUrl };
  }
  try {
    const resp = await fetchWithTimeout(
      `https://raw.githubusercontent.com/${DEFAULT_REPO_SLUG}/main/VERSION`,
      { "User-Agent": "howl-reel-preflight" },
      2500
    );
    if (!resp.ok) {
      return { checked: false, mode: "version_file", status: "unreachable", httpStatus: resp.status, hasUpdate: false, localVersion, repo: defaultUrl };
    }
    const remoteVersion = (await resp.text()).trim().split(/\r?\n/)[0].trim().replace(/^v/i, "");
    if (!remoteVersion) {
      return { checked: false, mode: "version_file", status: "unreachable", hasUpdate: false, localVersion, repo: defaultUrl };
    }
    const cmp = compareSemver(localVersion, remoteVersion);
    if (cmp < 0) {
      return {
        checked: true,
        mode: "version_file",
        status: "update_available",
        hasUpdate: true,
        localVersion,
        remoteVersion,
        repo: defaultUrl,
        updateCommand: `从 ${defaultUrl} 下载最新压缩包或改用 git clone 更新`,
      };
    }
    return {
      checked: true,
      mode: "version_file",
      status: cmp > 0 ? "local_ahead" : "up_to_date",
      hasUpdate: false,
      localVersion,
      remoteVersion,
      repo: defaultUrl,
    };
  } catch {
    return { checked: false, mode: "version_file", status: "offline", hasUpdate: false, localVersion, repo: defaultUrl };
  }
}

const opts = parseArgs(process.argv.slice(2));
const localBins = [join(opts.cwd, ".reel-tools", "bin"), join(opts.cwd, "reel-out", ".bin")];
const browser = findBrowser(opts.cwd);
const ffmpeg = whichBin(process.env.REEL_FFMPEG || "ffmpeg", localBins);
const ffprobe = whichBin(process.env.REEL_FFPROBE || "ffprobe", localBins);
const fonts = checkFonts();
const skillUpdate = await checkSkillUpdate(SKILL_ROOT, opts.noUpdateCheck);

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
  skillUpdate,
  missing,
  recommendedUpgrades: fonts.recommendedUpgrades,
  installPolicy:
    "如缺少工具/字体或有更佳效果的开源字体（SIL OFL 1.1），须先询问用户：安装到系统（含必要环境变量）还是仅留在当前工作目录（$PWD/.reel-tools/）。若检测到技能仓库有更新，亦须先提醒用户确认后再执行 git pull --ff-only，严禁未经确认擅自覆盖技能目录或修改系统环境。",
};

if (opts.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("=== Reel Preflight (" + report.platform + " · Node " + report.node + ") ===");
  console.log("  Browser : " + (browser || "[MISSING] 未找到 Chrome/Chromium/Edge"));
  console.log("  ffmpeg  : " + (ffmpeg || "[MISSING] 仅影响 MP4 导出/混音；PNG 探针与预览可用"));
  console.log("  ffprobe : " + (ffprobe || "[MISSING] 仅影响 MP4 校验与配音量时"));
  console.log("  Fonts   : CJK=" + (fonts.cjkSansOk ? "OK" : "WARN") + "  Mono=" + (fonts.monoSansOk ? "OK" : "WARN"));
  const curVerTag =
    (skillUpdate.localVersion ? "v" + skillUpdate.localVersion : "") +
    (skillUpdate.localSha ? (skillUpdate.localVersion ? " (" + skillUpdate.localSha + ")" : skillUpdate.localSha) : "");
  if (skillUpdate.status === "update_available") {
    const tgtTag = skillUpdate.remoteSha
      ? skillUpdate.remoteSha + (skillUpdate.remoteSubject ? ": " + skillUpdate.remoteSubject : "")
      : "v" + skillUpdate.remoteVersion;
    console.log("  Skill   : [NEW] 技能仓库有新版本 (" + (curVerTag || "unknown") + " → " + tgtTag + ")");
    console.log("            征得用户同意后可更新：" + skillUpdate.updateCommand);
  } else if (skillUpdate.status === "up_to_date") {
    console.log("  Skill   : 已是最新 " + curVerTag + " · " + skillUpdate.repo);
  } else if (skillUpdate.status === "local_ahead") {
    console.log("  Skill   : 本地领先上游 " + curVerTag);
  } else {
    console.log("  Skill   : " + (curVerTag ? curVerTag + " · " : "") + "更新检测已跳过 (" + skillUpdate.status + ")");
  }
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
