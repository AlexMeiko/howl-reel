#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把各段实测 timeline 拼成全片口径，并检查各段 HTML 与 timeline 是否一致。

用法：
  python3 tools/check-parts.py --root reel-out
  python3 tools/check-parts.py            # 默认就是 ./reel-out

产物（写进 --root）：
  gbar.json     全片章节（kit 读它画底栏）
  captions.srt  全片字幕（可选，供平台侧使用；画面里的字幕来自各段 srt）

检查（不一致就非零退出）：
  1. 每段 HTML 的 REEL.duration  ==  该段 timeline.json 的 duration
  2. 每段 HTML 的 REEL.offset    ==  前面各段 duration 之和
  3. 每段 HTML 不含 infinite / Date.now / performance.now / setInterval
  4. 每段存在 part-NN.srt，且条数与 timeline 的 lines 数一致

配置 --root/parts.json，形如：
  {"parts": [{"id": "part-01", "chapter": "开场"}, ...]}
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

    offset = 0.0
    chapters = []
    all_cues = []
    rows = []

    for p in parts:
        pid, title = p["id"], p["chapter"]
        tl_path = os.path.join(root, f"{pid}.timeline.json")
        html_path = os.path.join(root, f"{pid}.html")
        srt_path = os.path.join(root, f"{pid}.srt")
        for f in (tl_path, html_path, srt_path):
            if not os.path.exists(f):
                errors.append(f"缺少文件 {os.path.relpath(f, root)}")
        if errors:
            continue

        tl = json.loads(read(tl_path))
        dur = float(tl["duration"])
        html = read(html_path)

        m = re.search(r"duration\s*:\s*([0-9.]+)", html)
        if not m:
            errors.append(f"{pid}.html 里找不到 REEL.duration")
        elif abs(float(m.group(1)) - dur) > 0.002:
            errors.append(f"{pid}: HTML duration={m.group(1)} != timeline {dur}")

        if offset > 0:
            mo = re.search(r"offset\s*:\s*([0-9.]+)", html)
            if not mo:
                errors.append(f"{pid}.html 缺 REEL.offset（应为 {offset:.3f}）")
            elif abs(float(mo.group(1)) - offset) > 0.002:
                errors.append(f"{pid}: HTML offset={mo.group(1)} != 期望 {offset:.3f}")
        else:
            if re.search(r"offset\s*:\s*[0-9.]+", html):
                errors.append(f"{pid}.html 不该有非零 offset")

        for pat, label in BANNED:
            if re.search(pat, html):
                errors.append(f"{pid}.html 命中禁用写法：{label}")

        srt = read(srt_path)
        n_srt = len([b for b in srt.strip().split("\n\n") if "-->" in b])
        if n_srt != len(tl["lines"]):
            errors.append(f"{pid}.srt 条数 {n_srt} != timeline 行数 {len(tl['lines'])}")

        for ln in tl["lines"]:
            all_cues.append({"start": ln["t"][0] + offset, "end": ln["t"][1] + offset,
                             "text": ln["text"]})
        chapters.append({"title": title, "t": [round(offset, 3), round(offset + dur, 3)]})
        rows.append({"part": pid, "chapter": title, "dur": round(dur, 3),
                     "lines": len(tl["lines"]), "offset": round(offset, 3)})
        offset += dur

    total = round(offset, 3)

    if errors:
        for e in errors:
            print("FAIL: " + e, file=sys.stderr)
        sys.exit(1)

    with open(os.path.join(root, "gbar.json"), "w", encoding="utf-8") as f:
        json.dump({"total": total, "chapters": chapters}, f, ensure_ascii=False, indent=1)

    def st(s):
        ms = int(round(s * 1000))
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        sec, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{sec:02d},{ms:03d}"

    with open(os.path.join(root, "captions.srt"), "w", encoding="utf-8") as f:
        for i, c in enumerate(all_cues, 1):
            f.write(f"{i}\n{st(c['start'])} --> {st(c['end'])}\n{c['text']}\n\n")

    print(json.dumps({"ok": True, "total": total, "chapters": chapters,
                      "cues": len(all_cues), "parts": rows}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()