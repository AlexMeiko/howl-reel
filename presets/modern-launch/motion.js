/* ============================================================================
   modern-launch / motion.js
   现代动态图形纯函数原语库（100% seekable：画面 = f(t)，零跨帧状态）
   用法：单文件出片时直接复制需要的函数进页面 <script>，不要外部引用。
   ============================================================================ */
(function (root) {
  "use strict";

  function clamp(x, a, b) {
    return x < a ? a : (x > b ? b : x);
  }

  function lerp(a, b, u) {
    return a + (b - a) * u;
  }

  function span(t, t0, t1) {
    if (!(t1 > t0)) return t >= t1 ? 1 : 0;
    return clamp((t - t0) / (t1 - t0), 0, 1);
  }

  /* ---------- 现代缓动曲线（克制、顺滑、快起慢收） ---------- */
  function cubicOut(u) {
    u = clamp(u, 0, 1);
    return 1 - Math.pow(1 - u, 3);
  }

  function quartOut(u) {
    u = clamp(u, 0, 1);
    return 1 - Math.pow(1 - u, 4);
  }

  function quintOut(u) {
    u = clamp(u, 0, 1);
    return 1 - Math.pow(1 - u, 5);
  }

  function expoOut(u) {
    u = clamp(u, 0, 1);
    return u >= 1 ? 1 : 1 - Math.pow(2, -10 * u);
  }

  function cubicInOut(u) {
    u = clamp(u, 0, 1);
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }

  function quartInOut(u) {
    u = clamp(u, 0, 1);
    return u < 0.5 ? 8 * u * u * u * u : 1 - Math.pow(-2 * u + 2, 4) / 2;
  }

  /* 轻过冲阻尼弹簧：适合灵动胶囊展开、Bento 卡片落位、Logo 居中弹入
     zeta 越小越有弹性（默认 0.78，克制微过冲 ~2%），omega 控制回弹频率 */
  function springOut(u, omega, zeta) {
    u = clamp(u, 0, 1);
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    omega = omega == null ? 9.5 : omega;
    zeta = zeta == null ? 0.78 : zeta;
    var wd = omega * Math.sqrt(Math.max(0.01, 1 - zeta * zeta));
    var env = Math.exp(-zeta * omega * u);
    var raw = 1 - env * (Math.cos(wd * u) + (zeta * omega / wd) * Math.sin(wd * u));
    // 末端微小归一化，保证 u=1 严格等于 1
    var endEnv = Math.exp(-zeta * omega);
    var endRaw = 1 - endEnv * (Math.cos(wd) + (zeta * omega / wd) * Math.sin(wd));
    return endRaw > 1e-6 ? raw / endRaw : u;
  }

  /* ---------- 结构原语 ---------- */
  /* 错峰进度：i ∈ [0, count-1]，在 [t0, t1] 内依次启动，每个占 winRatio 窗口 */
  function stagger(t, t0, t1, i, count, winRatio) {
    var prog = span(t, t0, t1);
    if (count <= 1) return prog;
    var w = clamp(winRatio == null ? 0.45 : winRatio, 0.05, 1);
    var start = (i / (count - 1)) * (1 - w);
    return span(prog, start, start + w);
  }

  /* 基线裁切揭示：返回 { yPct, opacity }，直接套到 .ml-mask-line > span */
  function maskRise(t, t0, t1, liftPct) {
    var u = quintOut(span(t, t0, t1));
    var dist = liftPct == null ? 115 : liftPct;
    return {
      yPct: lerp(dist, 0, u),
      opacity: clamp(span(t, t0, t0 + (t1 - t0) * 0.45), 0, 1)
    };
  }

  /* 基线裁切退场（向上滑出裁切窗） */
  function maskExit(t, t0, t1, liftPct) {
    var u = cubicInOut(span(t, t0, t1));
    var dist = liftPct == null ? 115 : liftPct;
    return {
      yPct: lerp(0, -dist, u),
      opacity: 1 - clamp(span(t, t0 + (t1 - t0) * 0.35, t1), 0, 1)
    };
  }

  /* 三阶贝塞尔点求值：用于模拟光标平滑轨迹 */
  function cubicBezier2D(p0, p1, p2, p3, u) {
    u = clamp(u, 0, 1);
    var m = 1 - u;
    var b0 = m * m * m;
    var b1 = 3 * m * m * u;
    var b2 = 3 * m * u * u;
    var b3 = u * u * u;
    return {
      x: b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
      y: b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1]
    };
  }

  /* 折线按 x 比例精确采样（返回点列与当前端点），确保曲线、面积、光点完全同源 */
  function sampleSeries(values, u) {
    u = clamp(u, 0, 1);
    var n = values.length;
    if (n === 0) return { index: 0, value: 0, frac: 0 };
    if (n === 1) return { index: 0, value: values[0], frac: 0 };
    var pos = u * (n - 1);
    var idx = Math.floor(pos);
    var frac = pos - idx;
    if (idx >= n - 1) return { index: n - 1, value: values[n - 1], frac: 0 };
    return {
      index: idx,
      frac: frac,
      value: lerp(values[idx], values[idx + 1], frac)
    };
  }

  /* 确定性伪随机（禁止 Math.random） */
  function hash(i) {
    var x = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  /* 时间格式化 HH:MM（分钟数 → 24h 时钟） */
  function fmtClock(totalMinutes) {
    var m = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    var hh = Math.floor(m / 60);
    var mm = m % 60;
    return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
  }

  /* 十六进制色插值 */
  function lerpHex(hexA, hexB, u) {
    u = clamp(u, 0, 1);
    var a = parseInt(hexA.slice(1), 16);
    var b = parseInt(hexB.slice(1), 16);
    var r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, u));
    var g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, u));
    var bl = Math.round(lerp(a & 255, b & 255, u));
    return "rgb(" + r + "," + g + "," + bl + ")";
  }

  /* 任意画幅自适应参数（不限于 16:9 / 9:16；严格依赖 REEL.width/height，零 vw/vh）
     mode: ultrawide(>=2.05) | wide(>=1.28) | square(>=0.88) | portrait(>=0.65) | tall(<0.65) */
  function adaptLayout(w, h) {
    w = Number(w) || 1280;
    h = Number(h) || 720;
    var aspect = w / h;
    var mode = aspect >= 2.05 ? "ultrawide"
             : aspect >= 1.28 ? "wide"
             : aspect >= 0.88 ? "square"
             : aspect >= 0.65 ? "portrait"
             : "tall";
    var u = Math.min(w, h) / 720;
    var safeX = Math.round(clamp(w * 0.068, 48 * u, 128 * u));
    var safeTop = Math.round(mode === "tall" ? h * 0.085 : clamp(h * 0.085, 44 * u, 110 * u));
    var safeBottom = Math.round(mode === "tall" ? h * 0.19 : clamp(h * 0.085, 44 * u, 110 * u));
    return {
      width: w,
      height: h,
      aspect: aspect,
      mode: mode,
      u: u,
      safeX: safeX,
      safeTop: safeTop,
      safeBottom: safeBottom,
      innerW: w - safeX * 2,
      innerH: h - safeTop - safeBottom
    };
  }

  root.MLMotion = {
    clamp: clamp,
    lerp: lerp,
    span: span,
    cubicOut: cubicOut,
    quartOut: quartOut,
    quintOut: quintOut,
    expoOut: expoOut,
    cubicInOut: cubicInOut,
    quartInOut: quartInOut,
    springOut: springOut,
    stagger: stagger,
    maskRise: maskRise,
    maskExit: maskExit,
    cubicBezier2D: cubicBezier2D,
    sampleSeries: sampleSeries,
    hash: hash,
    fmtClock: fmtClock,
    lerpHex: lerpHex,
    adaptLayout: adaptLayout
  };
})(window);
