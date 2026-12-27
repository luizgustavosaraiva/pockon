#!/usr/bin/env python3
"""Draws every screen with the firmware's own code (gadget/src/ui.c) and keeps the two boards of them for the docs:
design/preview/firmware-square.png and firmware-round.png. The other previews are the design; these are what a gadget
shows. Run: python3 design/firmware.py (needs a C compiler and ImageMagick)."""
import pathlib, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ["gadget/src/ui.c", "gadget/src/gfx.c", "gadget/src/ui_assets.c", "gadget/src/text.c",
       "gadget/src/text_table.c", "gadget/src/wifi.c", "gadget/src/drain.c", "gadget/src/notices.c", "gadget/src/plugins.c", "gadget/src/sha256.c",
       "gadget/tests/render_ui.c"]

with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    subprocess.run(["cc", "-std=gnu11", "-O1", "-Igadget/include", *SRC, "-lm", "-o", tmp / "render"], cwd=ROOT, check=True)
    for shape, size in ("square", 240), ("round", 466):
        out = tmp / shape
        out.mkdir()
        subprocess.run([tmp / "render", out, *(["round"] if shape == "round" else [])], check=True)
        screens = sorted(out.glob("*.ppm"))
        if shape == "round":  # what the glass shows
            subprocess.run(["magick", "mogrify", "-format", "png", "-alpha", "set", "-background", "none", "-vignette",
                            "0x0+0+0", *screens], check=True)
            screens = sorted(out.glob("*.png"))
        subprocess.run(["magick", "montage", *screens, "-tile", "8x", "-geometry", f"{size}x{size}+8+8", "-background",
                        "#3A3D44", "-colors", "128", ROOT / "design" / "preview" / f"firmware-{shape}.png"], check=True)
        print(shape, len(screens), "screens")
