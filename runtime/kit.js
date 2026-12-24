(function (root) {
  if (root.__reelKitInstalled) return "ok";
  root.__reelKitInstalled = true;

  function clamp(x, a, b) {
    return Math.max(a, Math.min(b, x));
  }
  function lerp(a, b, u) {
    return a + (b - a) * u;
  }
  function span(t, t0, t1) {
    if (!(t1 > t0)) return t >= t1 ? 1 : 0;
    return clamp((t - t0) / (t1 - t0), 0, 1);
  }
  function easeOut(u) {
    u = clamp(u, 0, 1);
    return 1 - Math.pow(1 - u, 3);
  }
  function easeInOut(u) {
    u = clamp(u, 0, 1);
    return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }

  function list(key) {
    var r = root.REEL || {};
    return Array.isArray(r[key]) ? r[key] : [];
  }

  function cueAt(t, cues) {
    var text = "";
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      if (!c) continue;
      var a = c.t;
      if (!a) continue;
      var t0 = Number(a[0]) || 0;
      var t1 = a.length < 2 || a[1] == null ? Infinity : Number(a[1]);
      if (t >= t0 && t <= t1) text = c.text || "";
    }
    return text;
  }

  function stage() {
    return document.querySelector(".stage") || document.body;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function ensure(id, className) {
    var el = $(id);
    if (el) return el;
    el = document.createElement("div");
    el.id = id;
    el.className = className;
    el.setAttribute("aria-live", "polite");
    stage().appendChild(el);
    return el;
  }

  function injectCss() {
    if (document.getElementById("reel-kit-css")) return;
    var s = document.createElement("style");
    s.id = "reel-kit-css";
    s.textContent = [
      ".reel-kit-caption {",
      "  position:absolute; left:72px; right:72px; bottom:var(--reel-caption-bottom, 40px);",
      "  z-index:30; text-align:center; pointer-events:none;",
      "  font-weight:500;",
      "  font-size:var(--reel-caption-size, 20px);",
      "  line-height:1.4;",
      "  font-family:inherit;",
      "  white-space:normal;",
      "  max-height:calc(var(--reel-caption-maxlines, 2.07) * 1.4em);",
      "  overflow:hidden;",
      "  color:var(--reel-caption-fg, currentColor);",
      "  background:var(--reel-caption-bg, transparent);",
      "  text-shadow:var(--reel-caption-shadow, none);",
      "  padding:var(--reel-caption-pad, 0);",
      "  border-radius:var(--reel-caption-radius, 0);",
      "}",
      ".reel-kit-caption[data-empty='1'] { visibility:hidden; }",
      ".reel-gbar {",
      "  position:absolute; left:0; right:0; bottom:0; z-index:25;",
      "  height:var(--reel-gbar-h, 5%);",
      "  pointer-events:none; display:flex; align-items:stretch;",
      "  overflow:hidden;",
      "  background:var(--reel-gbar-track, color-mix(in srgb, currentColor 12%, transparent));",
      "}",
      ".reel-gbar-fill {",
      "  position:absolute; left:0; top:0; bottom:0; z-index:0;",
      "  background:var(--reel-gbar-fill, currentColor);",
      "}",
      ".reel-gbar-ch {",
      "  position:relative; z-index:1; display:flex; align-items:center; justify-content:center;",
      "  min-width:0; padding:0 0.33em; box-sizing:border-box;",
      "  font-weight:600; font-size:var(--reel-gbar-fs, 1em); line-height:1; font-family:inherit;",
      "  letter-spacing:.02em;",
      "  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;",
      "  color:var(--reel-gbar-fg, currentColor);",
      "}",
      ".reel-gbar-under { display:block; opacity:.4; }",
      ".reel-gbar-over {",
      "  position:absolute; left:0; right:0; top:0; bottom:0;",
      "  display:flex; align-items:center; justify-content:center;",
      "  padding:0 0.33em; box-sizing:border-box;",
      "  color:var(--reel-gbar-fg-on, #fff); pointer-events:none;",
      "}",
      ".reel-kit-hud {",
      "  position:absolute; top:28px; left:50%; transform:translateX(-50%);",
      "  z-index:30; pointer-events:none;",
      "  font-weight:600; font-size:13px; line-height:1; font-family:inherit;",
      "  letter-spacing:.1em;",
      "  color:var(--reel-hud-fg, currentColor);",
      "  background:var(--reel-hud-bg, transparent);",
      "  padding:6px 14px; border-radius:999px;",
      "}",
      ".reel-kit-hud[data-empty='1'] { visibility:hidden; }",
    ].join("\n");
    (document.head || document.documentElement).appendChild(s);
  }

  function chapterRange(c) {
    var raw = c && c.t;
    if (Array.isArray(raw)) return [Number(raw[0]) || 0, Number(raw[1])];
    return [Number(raw) || 0, null];
  }

  function ensureGbar(chapters, total) {
    var bar = $("gbar") || $("reel-gbar");
    if (bar && bar.getAttribute("data-reel-gbar") === "1") return bar;
    if (bar && !bar.getAttribute("data-reel-gbar")) {
      bar.innerHTML = "";
    } else {
      bar = ensure("gbar", "reel-gbar");
    }
    bar.className = "reel-gbar";
    bar.setAttribute("data-reel-gbar", "1");
    var fill = document.createElement("i");
    fill.id = "gbar-fill";
    fill.className = "reel-gbar-fill";
    bar.appendChild(fill);
    for (var i = 0; i < chapters.length; i++) {
      var ch = chapters[i];
      var rng = chapterRange(ch);
      var t0 = rng[0];
      var t1 = rng[1] != null && !isNaN(rng[1]) ? rng[1] : i + 1 < chapters.length ? chapterRange(chapters[i + 1])[0] : total;
      var lab = document.createElement("div");
      lab.className = "reel-gbar-ch";
      lab.style.flex = "0 0 " + (100 * Math.max(0, t1 - t0) / total) + "%";
      var title = ch.title || ch.text || "";
      var under = document.createElement("span");
      under.className = "reel-gbar-under";
      under.textContent = title;
      var over = document.createElement("span");
      over.className = "reel-gbar-over";
      over.textContent = title;
      lab.appendChild(under);
      lab.appendChild(over);
      bar.appendChild(lab);
    }
    return bar;
  }

  function applyGbar(t) {
    var r = root.REEL || {};
    var chapters = Array.isArray(r.gbar) ? r.gbar : [];
    if (!chapters.length) return;
    clearCaptionAboveBar();
    var total = Number(r.total) || Number(r.duration) || 1;
    if (!(total > 0)) total = 1;
    var offset = Number(r.offset) || 0;
    var g = offset + t;
    var bar = ensureGbar(chapters, total);
    var pct = clamp(g / total, 0, 1);
    var fill = bar.querySelector(".reel-gbar-fill");
    if (fill) fill.style.width = 100 * pct + "%";
    var kids = bar.querySelectorAll(".reel-gbar-ch");
    var acc = 0;
    for (var i = 0; i < kids.length; i++) {
      var rng = chapterRange(chapters[i]);
      var t0 = rng[0];
      var t1 = rng[1] != null && !isNaN(rng[1]) ? rng[1] : i + 1 < chapters.length ? chapterRange(chapters[i + 1])[0] : total;
      var w = Math.max(0, t1 - t0) / total;
      var over = kids[i].querySelector(".reel-gbar-over");
      if (over && w > 0) {
        var cov = Math.max(0, Math.min(w, pct - acc));
        over.style.clipPath = "inset(0 " + (100 * (1 - cov / w)).toFixed(3) + "% 0 0)";
      }
      acc += w;
    }
  }

  function apply(t) {
    var captions = list("captions");
    var hud = list("hud");
    if (captions.length) {
      var el = ensure("reel-caption", "reel-kit-caption");
      var text = cueAt(t, captions);
      if (el.textContent !== text) el.textContent = text;
      el.setAttribute("data-empty", text ? "0" : "1");
      el.hidden = !text;
    }
    applyGbar(t);
    if (hud.length) {
      var h = ensure("reel-hud", "reel-kit-hud");
      var ht = cueAt(t, hud);
      if (h.textContent !== ht) h.textContent = ht;
      h.setAttribute("data-empty", ht ? "0" : "1");
      h.hidden = !ht;
    }
  }

  function beatsObj() {
    var r = root.REEL || {};
    return r.beats && typeof r.beats === "object" ? r.beats : null;
  }

  function sampleBeatEnv(t, key) {
    var b = beatsObj();
    if (!b) return 0;
    var arr = b[key];
    if (!Array.isArray(arr) || !arr.length) return 0;
    var fps = Number(b.envFps) || 30;
    var g = (Number((root.REEL || {}).offset) || 0) + (Number(t) || 0);
    if (g < 0) return 0;
    var f = g * fps;
    var i0 = Math.floor(f);
    if (i0 >= arr.length) return 0;
    var i1 = Math.min(arr.length - 1, i0 + 1);
    var frac = f - i0;
    var v = (Number(arr[i0]) || 0) * (1 - frac) + (Number(arr[i1]) || 0) * frac;
    return clamp(v / 100, 0, 1);
  }

  function hitDecayAt(t, kind, halfLife, lead) {
    var b = beatsObj();
    if (!b) return 0;
    var k = kind || "kick";
    var listKey =
      k === "snare" ? "snares" :
      k === "hihat" ? "hihats" :
      k === "beat" ? "beats" :
      k === "downbeat" ? "downbeats" :
      k === "drop" ? "drops" : "kicks";
    var arr = b[listKey];
    if (!Array.isArray(arr) || !arr.length) return 0;
    var hl = Number(halfLife) > 0 ? Number(halfLife) : 0.14;
    var ld = lead == null ? (Number(b.visualLead) || 0.02) : Number(lead);
    var g = (Number((root.REEL || {}).offset) || 0) + (Number(t) || 0) + ld;
    var bestVal = 0;
    for (var i = 0; i < arr.length; i++) {
      var item = arr[i];
      var ht = typeof item === "number" ? item : Number(item && item.t);
      if (isNaN(ht)) continue;
      if (ht > g) break;
      var dt = g - ht;
      if (dt > hl * 8) continue;
      var strength = typeof item === "number" ? 1 : (Number(item && item.s) || 1);
      var val = strength * Math.pow(0.5, dt / hl);
      if (val > bestVal) bestVal = val;
    }
    return clamp(bestVal, 0, 1);
  }

  root.reel = {
    clamp: clamp,
    lerp: lerp,
    span: span,
    easeOut: easeOut,
    easeInOut: easeInOut,
    captionAt: function (t) {
      return cueAt(t, list("captions"));
    },
    // 第 n 句（1-based）的朗读区间；没有 sidecar 时返回 null。
    line: function (n) {
      var cs = (root.REEL || {}).cues;
      var c = cs && cs[n - 1];
      return c ? [Number(c[0]) || 0, c[1] == null ? null : Number(c[1])] : null;
    },
    // 第 n 句的起点 + d 秒。画面里的"时刻"应该全部写成 reel.cue(k, 偏移)，
    // 这样时间轴一变，画面自己跟着走。
    cue: function (n, d) {
      var l = this.line(n);
      return (l ? l[0] : 0) + (Number(d) || 0);
    },
    // BGM 节拍与鼓点 Pure f(t) API（由 beats.json 注入；无 beats.json 时按 120 BPM 安全降级）
    bpm: function () {
      var b = beatsObj();
      return (b && Number(b.bpm) > 0) ? Number(b.bpm) : 120;
    },
    beat: function (n, d) {
      var b = beatsObj();
      var idx = Math.max(0, Math.round(Number(n) || 1) - 1);
      var off = Number(d) || 0;
      if (b && Array.isArray(b.beats) && b.beats[idx]) {
        return (Number(b.beats[idx].t) || 0) + off;
      }
      var period = (b && Number(b.beatPeriod) > 0) ? Number(b.beatPeriod) : 0.5;
      var base = (b && Number(b.firstDownbeat) >= 0) ? Number(b.firstDownbeat) : 0;
      return base + idx * period + off;
    },
    bar: function (n, beatInBar, d) {
      var b = beatsObj();
      var barIdx = Math.max(0, Math.round(Number(n) || 1) - 1);
      var sub = Math.max(0, Math.round(Number(beatInBar) || 1) - 1);
      var off = Number(d) || 0;
      var period = (b && Number(b.beatPeriod) > 0) ? Number(b.beatPeriod) : 0.5;
      var bpb = (b && Number(b.beatsPerBar) > 0) ? Number(b.beatsPerBar) : 4;
      if (b && Array.isArray(b.downbeats) && b.downbeats[barIdx] != null) {
        return Number(b.downbeats[barIdx]) + sub * period + off;
      }
      var base = (b && Number(b.firstDownbeat) >= 0) ? Number(b.firstDownbeat) : 0;
      return base + (barIdx * bpb + sub) * period + off;
    },
    drop: function (n, d) {
      var b = beatsObj();
      var idx = Math.max(0, Math.round(Number(n) || 1) - 1);
      var off = Number(d) || 0;
      if (b && Array.isArray(b.drops) && b.drops[idx] != null) {
        return Number(b.drops[idx]) + off;
      }
      return this.bar(5 + idx * 4, 1, off);
    },
    kick: function (t) {
      return sampleBeatEnv(t, "kickEnv");
    },
    snare: function (t) {
      return sampleBeatEnv(t, "snareEnv");
    },
    energy: function (t) {
      return sampleBeatEnv(t, "energyEnv");
    },
    hitDecay: function (t, kind, halfLife, lead) {
      return hitDecayAt(t, kind, halfLife, lead);
    },
    beatProgress: function (t) {
      var b = beatsObj();
      var period = (b && Number(b.beatPeriod) > 0) ? Number(b.beatPeriod) : 0.5;
      var bpb = (b && Number(b.beatsPerBar) > 0) ? Number(b.beatsPerBar) : 4;
      var base = (b && Number(b.firstDownbeat) >= 0) ? Number(b.firstDownbeat) : 0;
      var g = (Number((root.REEL || {}).offset) || 0) + (Number(t) || 0) - base;
      var raw = g / period;
      var beatIdx = Math.floor(raw);
      var phase = raw - beatIdx;
      var bar = Math.floor(beatIdx / bpb) + 1;
      var inBar = (((beatIdx % bpb) + bpb) % bpb) + 1;
      return { bar: bar, inBar: inBar, beat: beatIdx + 1, phase: clamp(phase, 0, 1) };
    },
    apply: apply,
  };

  function cssVar(el, name) {
    if (!el || !root.getComputedStyle) return "";
    return (root.getComputedStyle(el).getPropertyValue(name) || "").trim();
  }

  function gbarMetrics() {
    var r = root.REEL || {};
    var stage = root.document.querySelector(".stage");
    var host = root.document.documentElement;
    if (!host) return;
    if (cssVar(stage, "--reel-gbar-fs") || cssVar(host, "--reel-gbar-fs")) return;
    var spec = cssVar(stage, "--reel-gbar-h") || cssVar(host, "--reel-gbar-h");
    var barH = 0;
    if (spec && /px$/i.test(spec)) barH = parseFloat(spec);
    else {
      var pct = spec ? parseFloat(spec) : 5;
      if (!(pct > 0)) pct = 5;
      barH = (Number(r.height) || 0) * pct / 100;
    }
    if (!(barH > 0)) return;
    host.style.setProperty("--reel-gbar-fs", (barH * 0.5).toFixed(2) + "px");
  }

  function scaleCaptionSize() {
    var stage = root.document.querySelector(".stage");
    var host = root.document.documentElement;
    if (!host) return;
    if (cssVar(stage, "--reel-caption-size") || cssVar(host, "--reel-caption-size")) return;
    var h = Number((root.REEL || {}).height) || 0;
    if (!(h > 0)) return;
    host.style.setProperty("--reel-caption-size", (h * 20 / 720).toFixed(2) + "px");
  }

  function barHeightPx() {
    var r = root.REEL || {};
    var stage = root.document.querySelector(".stage");
    var host = root.document.documentElement;
    var spec = cssVar(stage, "--reel-gbar-h") || cssVar(host, "--reel-gbar-h");
    if (spec && /px$/i.test(spec)) return parseFloat(spec);
    var pct = spec ? parseFloat(spec) : 5;
    if (!(pct > 0)) pct = 5;
    return (Number(r.height) || 0) * pct / 100;
  }

  function clearCaptionAboveBar() {
    var stage = root.document.querySelector(".stage");
    var host = root.document.documentElement;
    if (!host) return;
    if (cssVar(stage, "--reel-caption-bottom") || cssVar(host, "--reel-caption-bottom")) return;
    var barH = barHeightPx();
    if (!(barH > 0)) return;
    var cfs = parseFloat(cssVar(stage, "--reel-caption-size") || cssVar(host, "--reel-caption-size")) || 20;
    host.style.setProperty("--reel-caption-bottom", (barH + cfs * 0.6).toFixed(2) + "px");
  }

  function wrap() {
    injectCss();
    try { gbarMetrics(); scaleCaptionSize(); } catch (e) {}
    var prev = root.__reelSeek;
    if (typeof prev !== "function" || prev.__reelKitWrapped) return;
    var wrapped = function (t) {
      var v = prev(t);
      try {
        apply(root.__reelTime);
      } catch (e) {
        root.__reelError = root.__reelError || {
          t: root.__reelTime,
          message: String((e && e.message) || e),
        };
        throw e;
      }
      return v;
    };
    wrapped.__reelKitWrapped = true;
    root.__reelSeek = wrapped;
  }

  wrap();
  if (document.readyState === "complete") wrap();
  else root.addEventListener("load", wrap);

  return "ok";
})(window);
