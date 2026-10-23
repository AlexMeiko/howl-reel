#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把画面里写死的"绝对时刻"重映射到新的时间轴。

**为什么需要它**：`REEL.duration`、每段 `offset`、画面节拍的时刻
（`var T = { b: 7.660, c: 10.728, … }`）都写死在 HTML 里，而真正的时间轴在
`<stem>.timeline.json` 里 —— 同一件事存了两份。只要重新合成配音（换音色、
改语速、改句间停顿、改一句台词），所有写死的时刻全部作废，
不改就会出现"话说到第三句、画面还在第二句"，而且**不报错**。

**这个实现固化了两个实测踩出来的坑**：

1. 只在**最后一个** `<script>` 段内替换。
   reel 生成的 HTML 头部第 6 行左右就有一段 `window.REEL = {…}` 的 `<script>`，
   所以 `s.partition("<script>")` 会把整个 CSS 划进"脚本段"。
   实测后果：`--reel-gbar-h: 3.4%` 里的 `3.4` 被当成时刻改成了 `2.9%`，
   进度条高度静默变矮，抽帧才看出来。用 `rpartition("<script>")`。

2. 句内节拍**按比例缩放**，不是平移。
   重新合成后句子本身也会变短，只平移会让原本落在句尾的动作漂到下一句去。

判定"绝对时刻"：字面量前面不是 `+ ` / `- `。
    R.span(t, 0.6 + (i % 12) * 0.035, …)   <- 0.6 是绝对时刻，要改
    R.span(t, T.c - 0.1, T.c + 0.6)        <- 0.6 是相对偏移，不动

用法：
  # times.json: {"part-01.html": ["3.976", "6.176", "8.400", "16.088"], …}
  retime-html.py --old .edge-part-01.timeline.json \\
                 --new part-01.timeline.json --times times.json part-01.html

跑完把新值写回 times.json，所以同一个项目可以反复跑。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys


def decimals(txt: str) -> int:
    return len(txt.split(".")[1]) if "." in txt else 0


def load_lines(path):
    raw = json.load(open(path, encoding="utf-8"))
    return [(b["t"][0], b["t"][1]) for b in raw["lines"]], raw["duration"]


def make_map(old, new):
    """旧时刻 -> 新时刻。段内按比例，间隙按比例，首尾平移。"""
    def m(x):
        if x <= old[0][0]:
            return x
        for k, (a, b) in enumerate(old):
            na, nb = new[k]
            if x <= b + 1e-9:                      # 落在第 k 句里
                return na + (x - a) * ((nb - na) / (b - a) if b > a else 1.0)
            if k + 1 < len(old) and x < old[k + 1][0]:   # 落在句间间隙里
                go, gn = old[k + 1][0] - b, new[k + 1][0] - nb
                return nb + (x - b) * (gn / go if go else 1.0)
        k = len(old) - 1
        return new[k][1] + (x - old[k][1])         # 落在最后一句之后
    return m


def retime_one(html_path, old_tl, new_tl, lits):
    old, dur_old = load_lines(old_tl)
    new, dur_new = load_lines(new_tl)
    if len(old) != len(new):
        sys.exit(f"{html_path}: 句数变了（{len(old)} -> {len(new)}），无法自动重映射")

    s = open(html_path, encoding="utf-8").read()
    # 坑 1：必须切最后一个 <script>，文件头还有一段 window.REEL
    head, sep, script = s.rpartition("<script>")
    if not sep:
        sys.exit(f"{html_path}: 没有 <script> 段")

    m = make_map(old, new)
    rep, new_lits, miss = [], [], []
    for txt in lits:
        dec = decimals(txt)
        val = f"{m(float(txt)):.{dec}f}"
        # 坑 2 的一半：前面是 `+ ` / `- ` 的是相对偏移
        pat = re.compile(r"(?<![\d.+\-])(?<!\+ )(?<!- )" + re.escape(txt) + r"(?![\d])")
        hits = pat.findall(script)
        if not hits:
            miss.append(txt)
            new_lits.append(txt)
            continue
        script = pat.sub(val, script)
        new_lits.append(val)
        rep.append(f"{txt}->{val}" + (f"×{len(hits)}" if len(hits) > 1 else ""))

    s = head + sep + script
    s = re.sub(r"duration: [0-9.]+", f"duration: {dur_new:.3f}", s, count=1)
    s = re.sub(r"end: [0-9.]+", f"end: {dur_new:.3f}", s)
    open(html_path, "w", encoding="utf-8").write(s)
    print(f"{html_path}  dur {dur_old} -> {dur_new}")
    print("    " + "  ".join(rep))
    if miss:
        print(f"    !! <script> 段内没找到: {miss}", file=sys.stderr)
    return new_lits


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--old", required=True, help="旧时间轴 timeline.json")
    ap.add_argument("--new", required=True, help="新时间轴 timeline.json")
    ap.add_argument("--times", required=True, help="时刻字面量清单 json（会被更新）")
    ap.add_argument("html", nargs="+")
    a = ap.parse_args()

    times = json.load(open(a.times, encoding="utf-8"))
    for h in a.html:
        key = os.path.basename(h)
        if key not in times:
            sys.exit(f"{key} 不在 {a.times} 里；先手工列出它的绝对时刻字面量")
        times[key] = retime_one(h, a.old, a.new, times[key])
    json.dump(times, open(a.times, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
