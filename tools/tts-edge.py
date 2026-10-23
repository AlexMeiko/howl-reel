#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
reel 的 TTS + 时间轴构建器 —— **无 API Key 时的替代实现**（edge-tts，pip 可装、免费）。

tools/bailian-tts.py 需要 DASHSCOPE_API_KEY；没有 key 时整条流水线会卡在第二步。
本脚本提供同一份产物契约（part-NN.voice.wav + part-NN.timeline.json），
后面量时长、排时间轴、烧字幕的工具全部不用改。

读 reel-out/script-part-NN.txt（一行一句口播，`#` 开头是注释，空行忽略），
逐句合成到 reel-out/tts/part-NN-XX.wav，再按固定间隙拼出该段整轨配音
reel-out/part-NN.voice.wav，并写 reel-out/part-NN.timeline.json。

时间轴是"顺序拼接"的：LEAD 静音 → 句1 → GAP → 句2 → ... → 句N → TAIL 静音。
所以 timeline 里的 t 和整轨配音的采样点是同一件事，不存在两套算法。
三个留白都是导演参数，用 --lead / --gap / --tail 调（默认 0.32 / 0.26 / 0.72）。

`--reuse` 按内容哈希复用：缓存键是 `sha1(voice\0rate\0pitch\0text)`，
存在 `tts/.cache/<hash>.wav`。改一个字才重合成，没改的句子直接命中；
换音色/语速/音调也会自然失效，不会拿旧音频冒充。

用法：
  python3 tools/tts-edge.py --root reel-out                 # 全部 part-NN
  python3 tools/tts-edge.py --root reel-out part-01         # 只做指定段
  python3 tools/tts-edge.py --root reel-out --voice zh-CN-YunxiNeural --rate +8%
  python3 tools/tts-edge.py --root reel-out --gap 0.08 --reuse

降级会显眼报出：合成失败的句子用静音占位、文件名带 .FALLBACK，
结束汇总 "本次 N 句降级"，并以非零码退出。
"""
from __future__ import annotations

import argparse
import asyncio
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = None      # 由 main() 按 --root 设定，默认 ./reel-out
LEAD = 0.32      # 段首留白（画面立壳用）
GAP = 0.26       # 句间固定间隙（全片统一）
TAIL = 0.72      # 段末留白（结束态）
SR = 48000


def die(msg: str, code: int = 1):
    print(msg, file=sys.stderr)
    sys.exit(code)


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed ({r.returncode}): {r.stderr[-1500:]}")
    return r.stdout


def probe_dur(path: str) -> float:
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
               "-of", "default=nw=1:nk=1", path])
    return float(out.strip())


def read_script(path: str) -> list[str]:
    lines = []
    with open(path, encoding="utf-8") as f:
        for raw in f:
            s = raw.strip()
            if not s or s.startswith("#"):
                continue
            lines.append(s)
    return lines


async def synth_one(edge_tts, text, voice, rate, pitch, out_mp3, retries=6):
    """合成一句。edge-tts 偶发 NoAudioReceived，重试 + 递增退避。"""
    last = None
    for k in range(retries):
        try:
            if os.path.exists(out_mp3):
                os.remove(out_mp3)   # 别让上一次的半截文件骗过 size 检查
            c = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await c.save(out_mp3)
            if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 1200:
                return None
            last = f"output too small ({os.path.getsize(out_mp3) if os.path.exists(out_mp3) else 0}B)"
        except Exception as e:  # noqa: BLE001
            last = f"{type(e).__name__}: {e}"
        await asyncio.sleep(1.2 * (k + 1))
    return last


def content_hash(voice: str, rate: str, pitch: str, text: str) -> str:
    """缓存键：音色/语速/音调/文本任一变了就失效。"""
    return hashlib.sha1(f"{voice}\0{rate}\0{pitch}\0{text}".encode("utf-8")).hexdigest()


async def synth_part(part: str, lines: list[str], voice: str, rate: str, pitch: str,
                     tts_dir: str, reuse: bool) -> tuple[list[dict], list[str], int]:
    import edge_tts

    os.makedirs(tts_dir, exist_ok=True)
    cache_dir = os.path.join(tts_dir, ".cache")
    os.makedirs(cache_dir, exist_ok=True)
    entries, degraded, reused = [], [], 0
    for i, text in enumerate(lines, 1):
        key = f"{part}-{i:02d}"
        mp3 = os.path.join(tts_dir, key + ".mp3")
        wav = os.path.join(tts_dir, key + ".wav")
        cached = os.path.join(cache_dir, content_hash(voice, rate, pitch, text) + ".wav")
        if reuse and os.path.exists(cached) and os.path.getsize(cached) > 1200:
            shutil.copyfile(cached, wav)
            reused += 1
            entries.append({"i": i, "text": text, "wav": wav, "dur": probe_dur(wav)})
            continue
        err = await synth_one(edge_tts, text, voice, rate, pitch, mp3)
        if err:
            degraded.append(f"{key} ({err})")
            src = os.path.join(tts_dir, key + ".FALLBACK.mp3")
            print(f"[degraded] {key}: {err} -> silence placeholder", file=sys.stderr)
            run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
                 f"anullsrc=r={SR}:cl=mono", "-t", "2.0", "-c:a", "pcm_s16le", src.replace(".mp3", ".wav")])
            shutil.move(src.replace(".mp3", ".wav"), wav)
            if os.path.exists(mp3):
                os.remove(mp3)
        else:
            run(["ffmpeg", "-y", "-v", "error", "-i", mp3, "-ac", "1", "-ar", str(SR),
                 "-c:a", "pcm_s16le", wav])
            # 只缓存成功合成；降级静音不写缓存，下次还会重试。
            shutil.copyfile(wav, cached)
        entries.append({"i": i, "text": text, "wav": wav, "dur": probe_dur(wav)})
    return entries, degraded, reused


def sanity_check(part: str, entries: list[dict], degraded: list[str]) -> list[str]:
    """语速异常检查：catch 静音占位 / 截断 / 异常语速这类静默失败。"""
    bad = []
    for e in entries:
        n = len(re.sub(r"[\s，。：；、？！,.:;?!\"'（）()]", "", e["text"]))
        if e["dur"] <= 0.05:
            bad.append(f"{part}-{e['i']:02d} 时长 {e['dur']:.3f}s（疑似空音频）")
            continue
        rate = e["dur"] / max(n, 1)
        if not (0.08 <= rate <= 0.42):
            bad.append(f"{part}-{e['i']:02d} 语速 {rate:.3f}s/字（{n} 字 / {e['dur']:.2f}s）异常")
        if e["dur"] >= 1.9 and e["wav"].endswith(".wav") and \
                f"{part}-{e['i']:02d}" in " ".join(degraded):
            bad.append(f"{part}-{e['i']:02d} 是降级静音占位")
    return bad


def build_track(part: str, entries: list[dict], lead: float, gap: float,
                tail: float) -> tuple[list[dict], float, str]:
    """按 lead/clip/gap/.../tail 顺序拼整轨，返回 (lines, duration, voice_wav)。"""
    tts_dir = os.path.join(ROOT, "tts")
    sil_lead = os.path.join(tts_dir, f"_{part}-lead.wav")
    sil_gap = os.path.join(tts_dir, f"_{part}-gap.wav")
    sil_tail = os.path.join(tts_dir, f"_{part}-tail.wav")
    for p, d in ((sil_lead, lead), (sil_gap, gap), (sil_tail, tail)):
        run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
             f"anullsrc=r={SR}:cl=mono", "-t", f"{d:.4f}", "-c:a", "pcm_s16le", p])

    seq, lines, t = [], [], 0.0
    seq.append(sil_lead)
    t += lead
    for k, e in enumerate(entries):
        a = t
        b = t + e["dur"]
        lines.append({"i": e["i"], "text": e["text"], "t": [round(a, 3), round(b, 3)],
                      "wav": os.path.relpath(e["wav"], ROOT)})
        seq.append(e["wav"])
        t = b
        if k != len(entries) - 1:
            seq.append(sil_gap)
            t += gap
    seq.append(sil_tail)
    t += tail

    listfile = os.path.join(tts_dir, f"_{part}-list.txt")
    with open(listfile, "w", encoding="utf-8") as f:
        for p in seq:
            f.write("file '" + p.replace("'", "'\\''") + "'\n")
    voice = os.path.join(ROOT, f"{part}.voice.wav")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listfile,
         "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", voice])
    real = probe_dur(voice)
    return lines, real, voice


def main():
    global ROOT
    ap = argparse.ArgumentParser(
        description="用 edge-tts 合成配音并生成 timeline（无需 API Key）")
    ap.add_argument("parts", nargs="*", help="part-01 ... 省略=全部")
    ap.add_argument("--root", default="reel-out",
                    help="产出目录（含 script-part-NN.txt），默认 ./reel-out")
    ap.add_argument("--voice", default="zh-CN-YunxiNeural")
    ap.add_argument("--rate", default="+8%")
    ap.add_argument("--pitch", default="+0Hz")
    ap.add_argument("--lead", type=float, default=LEAD, help="段首留白秒数，默认 0.32")
    ap.add_argument("--gap", type=float, default=GAP, help="句间固定间隙秒数，默认 0.26")
    ap.add_argument("--tail", type=float, default=TAIL, help="段末留白秒数，默认 0.72")
    ap.add_argument("--reuse", action="store_true",
                    help="按内容哈希复用 tts/.cache/：改一句只重合成一句")
    args = ap.parse_args()
    for name in ("lead", "gap", "tail"):
        v = getattr(args, name)
        if not (0 <= v <= 10):
            die(f"--{name} 必须在 0–10 秒之间，收到 {v}")
    ROOT = os.path.abspath(args.root)
    if not os.path.isdir(ROOT):
        die(f"产出目录不存在：{ROOT}\n  用 --root 指定，例如 --root reel-out")

    scripts = sorted(glob.glob(os.path.join(ROOT, "script-part-*.txt")))
    if args.parts:
        want = set(args.parts)
        scripts = [s for s in scripts
                   if os.path.basename(s).replace("script-", "").replace(".txt", "") in want]
    if not scripts:
        die(f"{args.root}/ 下没有 script-part-*.txt")

    all_degraded, all_suspect, summary = [], [], []
    for path in scripts:
        part = os.path.basename(path).replace("script-", "").replace(".txt", "")
        lines = read_script(path)
        if not lines:
            die(f"{path} has no spoken lines")
        entries, degraded, reused = asyncio.run(
            synth_part(part, lines, args.voice, args.rate, args.pitch,
                       os.path.join(ROOT, "tts"), args.reuse))
        suspect = sanity_check(part, entries, degraded)
        tl_lines, duration, voice = build_track(part, entries, args.lead, args.gap, args.tail)
        tl_path = os.path.join(ROOT, f"{part}.timeline.json")
        with open(tl_path, "w", encoding="utf-8") as f:
            json.dump({"duration": round(duration, 3), "voice": os.path.basename(voice),
                       "voice_name": args.voice, "rate": args.rate,
                       "lead": args.lead, "gap": args.gap, "tail": args.tail,
                       "lines": tl_lines}, f, ensure_ascii=False, indent=1)
        all_degraded += degraded
        all_suspect += suspect
        summary.append({"part": part, "lines": len(tl_lines), "reused": reused,
                        "spoken": round(sum(e["dur"] for e in entries), 2),
                        "duration": round(duration, 3),
                        "voice": os.path.basename(voice)})

    print(json.dumps({"ok": not (all_degraded or all_suspect), "voice": args.voice,
                      "rate": args.rate, "parts": summary,
                      "degraded": all_degraded, "suspect": all_suspect},
                     ensure_ascii=False, indent=1))
    if all_suspect:
        print("\n!! 语速/时长异常（很可能是静默失败，必须查）:", file=sys.stderr)
        for s in all_suspect:
            print("   - " + s, file=sys.stderr)
    if all_degraded:
        print(f"\n!! 本次 {len(all_degraded)} 句降级（静音占位）: {all_degraded}", file=sys.stderr)
    if all_degraded or all_suspect:
        sys.exit(3)


if __name__ == "__main__":
    main()