"""Render the site's home screens with the design system and the gadget's own translations."""
import json
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "design"))
import build
import round as circular

words = json.loads((root / "gadget/translations/en.json").read_text())
date = words["date"].format(weekday=words["weekday.6"], month=words["month.11"], day=20)
for shape, screen in [("square", build), ("round", circular)]:
    svg = screen.scr_face(date, words["card.focus"]).svg()
    out = root / "site/img" / f"{shape}-01-face-en.png"
    subprocess.run(["rsvg-convert", "-o", out], input=svg.encode(), check=True)
