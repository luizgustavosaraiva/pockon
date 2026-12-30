#!/usr/bin/env python3
"""Builds gadget/web/setup.html: the page the gadget serves while it has its own Wi-Fi network open.

The page is made from the design system's sources (tokens, pixel icons, the Pockon Pixel font), so it looks like the
gadget's screens. It is one self-contained file, with no fonts or scripts from the internet: the phone that opens it
is on the gadget's network and has no internet.

What it shows comes from the gadget (see docs/setup-page.md):
  GET  /api/setup  -> {"language": "en", "device": {...}, "networks": [...], "sections": [...]}
  POST /api/setup  <- {"wifi": {"ssid", "password"}, "values": {"<section>.<field>": "..."}}
Plugins add sections (an agentes.chat plugin adds its server URL); the Wi-Fi part is the core's.
It is in every language (the "page." keys of gadget/translations/): the gadget writes its own in <html lang>.
Open the built file with ?demo to see it with sample data, without a gadget; ?demo&lang=en in English.

Run: python3 design/web.py"""
import json, pathlib, shutil, subprocess

import icons
from draw import Svg
from tokens import COLOR as C

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEMPLATE = pathlib.Path(__file__).resolve().parent / "setup.template.html"
OUT = ROOT / "gadget" / "web" / "setup.html"


def pixel_svg(rows, dot, color=None, cls=""):
    n = len(rows[0])
    s = Svg(n * dot, len(rows) * dot, None)
    s.pixels(rows, 0, 0, dot, color)
    body = "".join(s.parts)
    return (f'<svg class="{cls}" xmlns="http://www.w3.org/2000/svg" width="{n * dot}" height="{len(rows) * dot}" '
            f'viewBox="0 0 {n * dot} {len(rows) * dot}" shape-rendering="crispEdges" aria-hidden="true">{body}</svg>')


def pixel_text_svg(text, dot, color=None):
    import pixfont
    w = pixfont.width(text, dot)
    s = Svg(w, 7 * dot, None)
    s.ptext(text, 0, 0, dot, color)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{7 * dot}" viewBox="0 0 {w} {7 * dot}" '
            f'shape-rendering="crispEdges" role="img" aria-label="{text}">{"".join(s.parts)}</svg>')


def page():
    """The built page (tools/translations.py checks the file is this)."""
    css_vars = "".join(f"--{k}:{v};" for k, v in C.items())
    icon_set = {name: pixel_svg(icons.SYSTEM[name], 3)
                for name in ("wifi", "lock", "check", "error", "warning", "next", "plus")}
    files = {f.stem: json.loads(f.read_text()) for f in sorted((ROOT / "gadget/translations").glob("*.json"))}
    # What a language does not have yet is in English (tools/translations.py says which may).
    texts = {lang: {k[5:]: t.get(k, v) for k, v in files["en"].items() if k.startswith("page.")} for lang, t in files.items()}
    return (TEMPLATE.read_text().replace("/*TOKENS*/", css_vars)
                .replace("<!--LOGO-->", pixel_svg(icons.LOGO, 6, cls="logo"))
                .replace("<!--WORDMARK-->", pixel_text_svg("POCKON", 3))
                .replace("/*TEXTS*/", json.dumps(texts, ensure_ascii=False))
                .replace("/*ICONS*/", json.dumps(icon_set)))


def main():
    built = page()
    OUT.write_text(built)
    print(f"{OUT.relative_to(ROOT)}: {len(built.encode()) / 1024:.1f} KiB")
    chromium = shutil.which("chromium") or shutil.which("google-chrome")
    if not chromium:
        print("no Chromium found: design/preview/setup-page.png was not refreshed")
        return
    shot = ROOT / "design" / "preview" / "setup-page.png"
    shot.parent.mkdir(exist_ok=True)
    subprocess.run([chromium, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=390,900",
                    "--force-device-scale-factor=2", f"--screenshot={shot}", f"{OUT.as_uri()}?demo"],
                   check=True, timeout=60, stdin=subprocess.DEVNULL, capture_output=True)
    print(f"{shot.relative_to(ROOT)} refreshed")


if __name__ == "__main__":
    main()
