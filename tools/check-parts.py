#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
校验分段项目（支持口播分段 与 纯 BGM / 静音分段），对齐各段时长、偏移与节拍切片，按需生成 gbar.json / captions.srt。

用法：
  python3 tools/check-parts.py --root reel-out
  python3 tools/check-parts.py            # 默认就是 ./reel-out

检查（不一致就非零退出）：
  1. 每段存在 part-NN.html，不含 infinite / Date.now / performance.now / setInterval / Math.random
  2. 口播模式（存在 part-NN.timeline.json）：校验 HTML duration == timeline.duration、offset 累计一致、srt 条数一致，并生成 captions.srt
  3. BGM/静音模式（无 timeline.json）：校验 HTML REEL.duration；若存在 part-NN.beats.json 则校验 duration 与 startOffset 精准衔接整片连续母带（±0.08s 内）
  4. 若 parts.json 配置了 "audio"，校验该母带音频文件存在；"gbar": false 时不生成 gbar.json

配置 --root/parts.json，形如：
  {"title": "多乐章发布片", "audio": "bgm.mp3", "gbar": false, "parts": [{"id": "part-01", "chapter": "序章"}, ...]}
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

BANNED = [
    (r"animation[^;{}]*\binfinite\b", "CSS infinite 动画"),
    (r"\bDate\.now\s*\(", "Date.now()"),
    (r"\bperformance\.now\s*\(", "performance.now()"),
    (r"\bsetInterval\s*\(", "setInterval()"),
    (r"\bMath\.random\s*\(", "Math.random()"),
]


def die(msg: str):
    print("FAIL: " + msg, file=sys.stderr)
    sys.exit(1)


def read(p: str) -> str:
    with open(p, encoding="utf-8") as f:
        return f.read()


def parse_args(argv=None):
    ap = argparse.ArgumentParser(
        description="检查各段 HTML 与 timeline 的一致性，并生成 gbar.json / captions.srt")
    ap.add_argument("--root", default="reel-out",
                    help="产出目录（含 part-NN.html / .timeline.json / .srt），默认 ./reel-out")
    ap.add_argument("--parts-json", default=None,
                    help="分段配置，默认 <root>/parts.json")
    return ap.parse_args(argv)


def main():
    args = parse_args()
    root = os.path.abspath(args.root)
    parts_json = args.parts_json or os.path.join(root, "parts.json")

    if not os.path.isdir(root):
        die(f"产出目录不存在：{root}\n  用 --root 指定，例如 --root reel-out")
    if not os.path.exists(parts_json):
        die(f"缺少分段配置：{parts_json}\n"
            f'  需要形如 {{"parts": [{{"id": "part-01", "chapter": "开场"}}, ...]}} 的 JSON')

    cfg = json.loads(read(parts_json))
    parts = cfg["parts"]
    errors: list[str] = []

    master_audio = cfg.get("audio")
    if master_audio:
        audio_path = os.path.join(root, master_audio)
        if not os.path.exists(audio_path):
            errors.append(f"parts.json 指定的整片母带音频不存在：{master_audio}")

    offset = 0.0
    chapters = []
    all_cues = []
    rows = []
    has_voiceover = False

    for p in parts:
        pid, title = p["id"], p.get("chapter") or p["id"]
        html_path = os.path.join(root, f"{pid}.html")
        if not os.path.exists(html_path):
            nested = os.path.join(root, pid, f"{pid}.html")
            if os.path.exists(nested):
                html_path = nested
        tl_path = os.path.join(root, f"{pid}.timeline.json")
        srt_path = os.path.join(root, f"{pid}.srt")
        beats_path = os.path.join(root, f"{pid}.beats.json")

        if not os.path.exists(html_path):
            errors.append(f"缺少文件 {pid}.html")
            continue

        html = read(html_path)
        m = re.search(r"duration\s*:\s*([0-9.]+)", html)
        if not m:
            errors.append(f"{pid}.html 里找不到 REEL.duration")
            continue
        html_dur = float(m.group(1))

        for pat, label in BANNED:
            if re.search(pat, html):
                errors.append(f"{pid}.html 命中禁用写法：{label}")

        part_lines = 0
        part_bpm = 0
        if os.path.exists(tl_path):
            has_voiceover = True
            tl = json.loads(read(tl_path))
            dur = float(tl["duration"])
            if abs(html_dur - dur) > 0.002:
                errors.append(f"{pid}: HTML duration={html_dur} != timeline {dur}")
            if not os.path.exists(srt_path):
                errors.append(f"缺少文件 {pid}.srt")
            else:
                srt = read(srt_path)
                n_srt = len([b for b in srt.strip().split("\n\n") if "-->" in b])
                if n_srt != len(tl["lines"]):
                    errors.append(f"{pid}.srt 条数 {n_srt} != timeline 行数 {len(tl['lines'])}")
            for ln in tl["lines"]:
                all_cues.append({"start": ln["t"][0] + offset, "end": ln["t"][1] + offset,
                                 "text": ln["text"]})
            part_lines = len(tl["lines"])
        else:
            dur = html_dur
            if "duration" in p and abs(html_dur - float(p["duration"])) > 0.05:
                errors.append(f"{pid}: HTML duration={html_dur} != parts.json duration={p['duration']}")
            if os.path.exists(beats_path):
                bt = json.loads(read(beats_path))
                part_bpm = bt.get("bpm") or 0
                bt_dur = float(bt.get("duration") or 0)
                bt_off = float(bt.get("startOffset") or 0)
                if bt_dur > 0 and abs(html_dur - bt_dur) > 0.08:
                    errors.append(
                        f"{pid}: HTML duration={html_dur} 与 {pid}.beats.json duration={bt_dur} 偏差超过 0.08s"
                    )
                if abs(bt_off - offset) > 0.08:
                    errors.append(
                        f"{pid}: {pid}.beats.json startOffset={bt_off} != 累计偏移 {offset:.3f}（请用 --start {offset:.3f} 重切拍点窗口）"
                    )

        want_gbar = cfg.get("gbar")
        require_offset = bool(want_gbar) if want_gbar is not None else has_voiceover
        mo = re.search(r"\boffset\s*:\s*([0-9.]+)", html)
        if require_offset:
            if offset > 0:
                if not mo:
                    errors.append(f"{pid}.html 缺 REEL.offset（应为 {offset:.3f}）")
                elif abs(float(mo.group(1)) - offset) > 0.05:
                    errors.append(f"{pid}: HTML offset={mo.group(1)} != 期望 {offset:.3f}")
            else:
                if mo and float(mo.group(1)) > 0.002:
                    errors.append(f"{pid}.html 不该有非零 offset")
        elif mo and abs(float(mo.group(1)) - offset) > 0.05:
            errors.append(f"{pid}: HTML offset={mo.group(1)} != 期望 {offset:.3f}")

        chapters.append({"title": title, "t": [round(offset, 3), round(offset + dur, 3)]})
        rows.append({"part": pid, "chapter": title, "dur": round(dur, 3),
                     "lines": part_lines, "bpm": part_bpm, "offset": round(offset, 3)})
        offset += dur

    total = round(offset, 3)

    if errors:
        for e in errors:
            print("FAIL: " + e, file=sys.stderr)
        sys.exit(1)

    emit_gbar = bool(cfg.get("gbar")) if cfg.get("gbar") is not None else has_voiceover
    if emit_gbar:
        with open(os.path.join(root, "gbar.json"), "w", encoding="utf-8") as f:
            json.dump({"total": total, "chapters": chapters}, f, ensure_ascii=False, indent=1)

    def st(s):
        ms = int(round(s * 1000))
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        sec, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{sec:02d},{ms:03d}"

    if all_cues:
        with open(os.path.join(root, "captions.srt"), "w", encoding="utf-8") as f:
            for i, c in enumerate(all_cues, 1):
                f.write(f"{i}\n{st(c['start'])} --> {st(c['end'])}\n{c['text']}\n\n")

    print(json.dumps({"ok": True, "mode": "voiceover" if has_voiceover else "bgm-or-silent",
                      "gbar": emit_gbar, "total": total, "chapters": chapters,
                      "cues": len(all_cues), "parts": rows}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()