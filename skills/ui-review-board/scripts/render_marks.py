#!/usr/bin/env python3
"""Draw the reviewer's circles and pins onto copies of the screenshots.

Usage: python3 render_marks.py <review-dir> [--width 540]

Writes <review-dir>/marked/<shot>.png for every screen with marks, so an agent
can look at exactly what was circled. A full-page capture much taller than it
is wide is also cut into <shot>-part<N>.png slices around each mark, at the
original resolution, because a long page shrunk to 540 wide is unreadable. Uses headless Chrome or Chromium to turn
an SVG overlay into a PNG. Without a browser it leaves the .svg files, which
open in any browser. Standard library only.
"""
import base64
import html
import json
import pathlib
import shutil
import struct
import subprocess
import sys
import tempfile

args = sys.argv[1:]
width = 540
if "--width" in args:
    i = args.index("--width")
    width = int(args[i + 1])
    del args[i:i + 2]
DIR = pathlib.Path(args[0] if args else ".").expanduser().resolve()
OUT = DIR / "marked"
OUT.mkdir(exist_ok=True)
data = json.loads((DIR / "review.json").read_text()).get("shots", {})

CHROMES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    shutil.which("google-chrome") or "",
    shutil.which("chromium") or "",
    shutil.which("chromium-browser") or "",
]
chrome = next((c for c in CHROMES if c and pathlib.Path(c).exists()), None)


def size(png):
    raw = png.read_bytes()
    return struct.unpack(">II", raw[16:24])


def render(svg, W, H, name):
    if chrome:
        with tempfile.TemporaryDirectory() as tmp:
            page = pathlib.Path(tmp) / "page.html"
            page.write_text(f'<html><body style="margin:0;overflow:hidden">{svg}</body></html>')
            subprocess.run([chrome, "--headless", "--disable-gpu", "--hide-scrollbars",
                            f"--window-size={W},{H}", f"--screenshot={OUT / (name + '.png')}",
                            page.as_uri()], capture_output=True, timeout=60)
    else:
        (OUT / f"{name}.svg").write_text(svg)


for shot, entry in sorted(data.items()):
    strokes, notes = entry.get("strokes", []), entry.get("notes", [])
    if not strokes and not notes:
        continue
    src = DIR / "shots" / shot
    if not src.exists():
        continue
    w, h = size(src)
    scale = width / w
    W, H = width, round(h * scale)
    b64 = base64.b64encode(src.read_bytes()).decode()
    parts = [f'<image href="data:image/png;base64,{b64}" width="{W}" height="{H}"/>']
    colors = entry.get("strokeColors", [])
    for i, s in enumerate(strokes):
        pts = " ".join(f"{x * W:.1f},{y * H:.1f}" for x, y in s)
        color = colors[i] if i < len(colors) and colors[i] else "#ff2d55"
        parts.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="3" '
                     'stroke-linecap="round" stroke-linejoin="round"/>')
    for n, note in enumerate(notes, 1):
        cx, cy = note["x"] * W, note["y"] * H
        parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="11" fill="#ff2d55" stroke="#fff" stroke-width="2"/>'
                     f'<text x="{cx:.1f}" y="{cy + 4:.1f}" font-size="12" font-family="sans-serif" '
                     f'font-weight="700" fill="#fff" text-anchor="middle">{n}</text>')
    general = entry.get("general", "").strip()
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
           + "".join(parts) + "</svg>")
    name = shot.removesuffix(".png")
    render(svg, W, H, name)
    print(OUT / (name + (".png" if chrome else ".svg")), "|", html.unescape(general)[:60])

    # Tall page: slices around the marks, each about one screen high, at a readable width.
    if h > 2 * w:
        SW = min(w, 900)
        k = SW / w
        SH = round(SW * 1.4)
        ys = sorted([n["y"] for n in notes] + [sum(p[1] for p in s) / len(s) for s in strokes if s])
        tops, last = [], None
        for y in ys:
            top = max(0, min(round(y * h * k - SH / 2), round(h * k) - SH))
            if last is None or top > last + SH * 0.8:
                tops.append(top); last = top
        sx = SW / W
        for i, top in enumerate(tops, 1):
            part = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{SW}" height="{SH}" '
                    f'viewBox="0 {top} {SW} {SH}"><g transform="scale(1)">'
                    f'<image href="data:image/png;base64,{b64}" width="{SW}" height="{round(h * k)}"/>'
                    f'<g transform="scale({sx})">{"".join(parts[1:])}</g></g></svg>')
            render(part, SW, SH, f"{name}-part{i}")
            print(OUT / f"{name}-part{i}.png", f"| slice {i}, from {top / (h * k):.0%} of the page")
