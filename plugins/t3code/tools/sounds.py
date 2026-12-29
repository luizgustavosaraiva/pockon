#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The plugin's sounds, made here: short plucked notes, dry, as keys of a good keyboard. None is T3 Code's own. Run: python3
plugins/t3code/tools/sounds.py. Output in assets/, 24 kHz, mono, 16 bits."""
import math
import pathlib
import struct
import wave

OUT = pathlib.Path(__file__).resolve().parent.parent / "assets"
RATE = 24000


def pluck(out, at, f, long=.4, loud=.6):
    """A note that starts bright and ends round: each partial dies sooner than the one under it."""
    for i in range(int(long * RATE)):
        k, t = int(at * RATE) + i, i / RATE
        if k >= len(out):
            return
        v = sum(a * math.exp(-t * d / long) * math.sin(2 * math.pi * f * n * t) for n, a, d in ((1, 1, 5), (2, .45, 9), (3, .2, 14), (5.02, .1, 26)))
        out[k] += loud * min(1, i / (.002 * RATE)) * v


def make(name, long, notes):
    dry = [0.0] * int(long * RATE)
    for n in notes:
        pluck(dry, *n)
    top, fade = max(map(abs, dry)), int(.02 * RATE)
    data = b"".join(struct.pack("<h", int(v / top * .6 * 32767 * min(1, (len(dry) - i) / fade))) for i, v in enumerate(dry))
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE), w.writeframes(data)


G4, C5, D5, E5, G5, A5, C6 = 392.0, 523.25, 587.33, 659.26, 783.99, 880.0, 1046.5
make("call", .8, [(0, G5, .35), (.13, G5, .35), (.26, C6, .5, .7)])
make("done", .75, [(0, C5, .4), (.09, E5, .4), (.18, G5, .55, .7)])
make("error", .55, [(0, E5, .3), (.15, 415.3, .4, .7)])
make("record", .13, [(0, A5, .12)])
make("send", .2, [(0, D5, .12), (.055, A5, .15)])
make("stop", .2, [(0, A5, .12), (.055, D5, .15)])
