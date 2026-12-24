"""The agents of agentes.chat in the design system's pictures, drawn by the plugin's own code (plugins/agentes-chat/bot.c, a
port of the platform's engine): what is in a picture is what the gadget draws. Needs a C compiler.

Only that plugin uses them (docs/plugin-model.md): the core has no agent."""
import base64
import ctypes as C
import functools
import os
import pathlib
import struct
import subprocess
import zlib

HERE = pathlib.Path(__file__).resolve().parent
SOURCE = HERE.parent / "plugins" / "agentes-chat" / "bot.c"


class Look(C.Structure):
    _fields_ = [("color", C.c_char_p), ("eyes", C.c_char_p), ("accessory", C.c_char_p), ("top", C.c_uint32), ("bottom", C.c_uint32)]


class Pose(C.Structure):
    _fields_ = [(n, C.c_float) for n in ("turn_x", "turn_y", "look_x", "look_y", "squash", "pulse", "lift", "formed")] + \
        [("expression", C.c_char_p)] + [(n, C.c_bool) for n in ("blink", "writing", "asleep", "shadow", "active")] + [("t", C.c_float)]


class Image(C.Structure):
    _fields_ = [("px", C.POINTER(C.c_uint16)), ("w", C.c_int), ("h", C.c_int)]


@functools.cache
def code():
    lib = HERE / "out" / "bot.so"
    lib.parent.mkdir(exist_ok=True)
    mine = lib.with_suffix(f".{os.getpid()}")  # the film's processes all come here: each swaps in a whole file
    subprocess.run(["cc", "-O2", "-shared", "-fPIC", str(SOURCE), "-o", str(mine), "-lm"], check=True)
    mine.replace(lib)
    so = C.CDLL(str(lib))
    im, look, f, i = C.POINTER(Image), C.POINTER(Look), C.c_float, C.c_int
    so.bot_draw.argtypes = [im, look, f, f, i, C.POINTER(Pose)]
    so.bot_sticker.argtypes = [im, look, C.c_char_p, f, i, i, i]
    so.bot_idle.argtypes, so.bot_idle.restype = [f, f, C.c_bool], Pose
    so.bot_sleeping.argtypes, so.bot_sleeping.restype = [f], Pose
    so.bot_speak.argtypes = [C.POINTER(Pose), f]
    so.bot_gesture.argtypes = [C.POINTER(Pose), C.c_char_p, f]
    so.bot_reach.argtypes = [look] + [C.POINTER(C.c_float)] * 4
    so.bot_tones.argtypes = [look] + [C.POINTER(C.c_uint32)] * 3
    return so


def look(color, eyes="round", accessory="none"):
    return Look(color.encode(), eyes.encode(), accessory.encode(), 0, 0)


def tones(who):
    """The two ends of its color and the one dark enough for white words, as (r, g, b)."""
    out = [C.c_uint32() for _ in range(3)]
    code().bot_tones(who, *out)
    return [(v.value >> 16, v.value >> 8 & 255, v.value & 255) for v in out]


def above(who):
    """How far what it wears goes over its head, in fractions of the body."""
    out = [C.c_float() for _ in range(4)]
    code().bot_reach(who, *out)
    return out[1].value


def png(rows, w, h):
    """RGBA rows as a PNG, for an <image>."""
    def part(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    raw = b"".join(b"\0" + rows[y * w * 4:(y + 1) * w * 4] for y in range(h))
    data = b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">2I5B", w, h, 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(raw, 1)) + part(b"IEND", b"")
    return base64.b64encode(data).decode()


def place(s, rgba, x, y, w, h):
    s.raw(f'<image x="{x}" y="{y}" width="{w}" height="{h}" href="data:image/png;base64,{png(rgba, w, h)}"/>')


def _paint(s, x, y, w, h, draw):
    """What `draw` paints in w x h pixels, over what the screen has: seen on black and on white, which tells how much of the
    ground shows through."""
    seen = []
    for ground in (0, 0xFFFF):
        buf = (C.c_uint16 * (w * h))(*([ground] * (w * h)))
        draw(Image(buf, w, h))
        seen.append(buf)
    out = bytearray(w * h * 4)
    for i in range(w * h):
        a, b = seen[0][i], seen[1][i]
        if a == 0 and b == 0xFFFF:
            continue
        cover = 255 if a == b else max(1, 255 - (((b >> 5 & 63) - (a >> 5 & 63)) * 255 // 63))
        r, g, bl = a >> 11 << 3, (a >> 5 & 63) << 2, (a & 31) << 3
        out[i * 4:i * 4 + 4] = bytes([min(255, c * 255 // cover) for c in (r | r >> 5, g | g >> 6, bl | bl >> 5)] + [cover])
    place(s, bytes(out), x, y, w, h)


def bot(s, who, x, y, side, pose=None):
    """The agent with its body's top left corner at x, y."""
    m = side * 5 // 8  # room for what it wears and for its turning
    _paint(s, x - m, y - m, side + 2 * m, side + 2 * m, lambda im: code().bot_draw(im, who, m, m, side, pose))


def sticker(s, who, mood, t, x, y, side):
    def draw(im):
        assert code().bot_sticker(im, who, mood.encode(), t, 0, 0, side), mood
    _paint(s, x, y, side, side, draw)


def idle(t, seed=0.0, active=False):
    return code().bot_idle(t, seed, active)


def sleeping(t):
    return code().bot_sleeping(t)


def pose(**kw):
    p = Pose()
    for k, v in kw.items():
        setattr(p, k, v.encode() if isinstance(v, str) else v)
    return p


def speak(p, level):
    code().bot_speak(p, level)
    return p


def gesture(p, kind, e):
    code().bot_gesture(p, kind.encode(), e)
    return p


BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]


def dithered(s, who, x, y, w, h, dot, dim=1.0):
    """A plate in the agent's color, light at the top, in the same dots as its body, with the gadget's stepped corners.
    White words read on all of it."""
    deep = tones(who)[2]
    steps = [tuple(round(c * k * dim) for c in deep) for k in (1, .87, .74)]
    step = s.L.dot(3)
    out = bytearray()
    for j in range(h):
        edge = min(j, h - 1 - j) // step
        cut = {0: 2 * step, 1: step}.get(edge, 0)
        for i in range(w):
            if i < cut or i >= w - cut:
                out += b"\0\0\0\0"
                continue
            v = (j // dot + .5) / (h / dot) * 2
            k = min(2, int(v) + (v % 1 * 16 > BAYER[(i // dot & 3) + (j // dot & 3) * 4] + .5))
            out += bytes(steps[k]) + b"\xff"
    place(s, bytes(out), x, y, w, h)
