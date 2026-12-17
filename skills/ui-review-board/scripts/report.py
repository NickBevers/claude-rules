#!/usr/bin/env python3
"""Print the review as one numbered Markdown issue list.

Usage: python3 report.py <review-dir>

Each comment becomes one issue, with its screen and its pin number, so a pin
on the screenshot can be matched to the line. Screens without comments are
left out. Strokes without a comment are counted, because a circle with no text
still marks something the reviewer noticed.
"""
import json
import pathlib
import sys

DIR = pathlib.Path(sys.argv[1]).expanduser().resolve() if len(sys.argv) > 1 else pathlib.Path.cwd()
data = json.loads((DIR / "review.json").read_text()).get("shots", {})
n = 0
print(f"# UI review: {DIR.name}\n")
for shot in sorted(data):
    entry = data[shot]
    notes = entry.get("notes", [])
    general = entry.get("general", "").strip()
    strokes = len(entry.get("strokes", []))
    if not notes and not general and not strokes:
        continue
    print(f"## {shot.removesuffix('.png')}\n")
    if general:
        n += 1
        print(f"{n}. (whole screen) {general}")
    for i, note in enumerate(notes, 1):
        n += 1
        where = f"x {note['x']:.0%}, y {note['y']:.0%}"
        print(f"{n}. (pin {i}, {where}) {note.get('text', '').strip() or '(no text)'}")
    if strokes and not notes and not general:
        print(f"- {strokes} circle(s) without a comment. Look at the screenshot.")
    used = sorted(set(c for c in entry.get("strokeColors", []) if c))
    if len(used) > 1:
        print(f"- Circles in {len(used)} colours ({', '.join(used)}). Ask what each colour means if it isn't clear.")
    print()
print(f"{n} issues in total.")
