#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Builds a plugin and puts it on a gadget (docs/creating-a-plugin.md).

  tools/plugin.py build plugins/dice                  -> plugins/dice/build/dice.pockon, for the ESP32-S3
  tools/plugin.py build plugins/dice --chip host      -> the same for the simulator (dice-host.pockon)
  tools/plugin.py sign x.pockon --key k.pem           signs it, for who has the key (docs/plugin-package.md)
  tools/plugin.py show x.pockon                       what it is, what it asks for, and whether it is signed
  tools/plugin.py list    -p /dev/ttyACM0             what is installed
  tools/plugin.py install -p /dev/ttyACM0 x.pockon    installs it, or updates it; the gadget restarts
  tools/plugin.py install -s <state folder> x.pockon  the same on the simulator's gadget (start it again after)

A plugin's folder: manifest.json, the code (main.c and any other .c), translations/en.json and pt-BR.json, icon.txt
(16 rows of 16 letters, as in design/icons.py) or icon.png (a square picture), and assets/, when it has any;
store/ has what the store shows of it, which never goes to the gadget. Building for the gadget needs ESP-IDF's
compiler and installing its esptool: run `. $IDF_PATH/export.sh` first. The package's layout is in
gadget/include/pockon/package.h."""
import argparse, hashlib, json, re, struct, subprocess, sys, tempfile, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INCLUDE = ROOT / "gadget/include"
MAGIC, FORMAT, STEP = 0x4E4F4B50, 2, 4096
HEAD, PART = "<IHHIIHHHH24s16s32s28sI", "<I28sIII"  # pk_package_t, pk_part_t
SIGN, SIGN_MAGIC = "<II8s64s", 0x47534B50  # pk_signature_t
CODE, TEXT, ICON, ASSET, PERMISSION, CONNECT, PICTURE, TRANSLATOR = 1, 2, 3, 4, 5, 6, 7, 8
SHOP, SHOP_MAGIC, SHOP_FORMAT = "<IHHII32sI12s", 0x48534B50, 1  # what the store shows, after the gadget's part
SHOP_ABOUT, SHOP_TEXT, SHOP_PICTURE = 1, 2, 3
SHOP_MAX = 1024 * 1024
CATEGORIES = ["agents", "games", "tools", "home", "media", "health", "other"]
PICTURE_SIDE = 128  # as the gadget keeps it: more than any screen shows
CHIPS = {"esp32s3": 9, "host": 0xFFFF, "any": 0}
AREA, AREA_SIZE = 0x820000, 0x6E0000  # "storage" in bench/ui/partitions.csv
LANGUAGES = ["en", "pt-BR"]  # every plugin has them; it may bring others, and what one does not have is shown in English
LANGUAGE = re.compile(r"[a-z]{2}(-[A-Z]{2})?")


class Refused(Exception):
    pass


def constant(name):
    return int(re.search(rf"#define {name} (\d+)", (INCLUDE / "pockon/plugin.h").read_text()).group(1))


def permissions():
    """The names a manifest may list, as the core knows them (pockon/permissions.h)."""
    return re.findall(r'^PK_PERMISSION\(\w+, "([^"]+)"', (INCLUDE / "pockon/permissions.h").read_text(), re.M)


# ---------------------------------------------------------------- building

# The loader on the gadget (espressif/elf_loader) puts each section in a place of its own, and turns an address past the
# last thing of one, which is where a loop over it ends, into 0 or into another section. Room at the end of each one keeps
# such an address inside it: the compiler may go one whole item past the end.
ROOM_AFTER = "".join(f'__attribute__((section("{s}.zz_last"), aligned(4))) {c}int pk_last_{i}[{n}] = {{{v}}};\n' for i, (s, c, n, v) in enumerate(
    ((".rodata", "const ", 64, 1), (".data.rel.ro", "", 64, 1), (".data", "", 64, 1), (".bss", "", 256, 0))))


def stray_addresses(elf):
    """The addresses that the loader would have to fix and that are in no section (see ROOM_AFTER)."""
    at, entry, n = struct.unpack_from("<I", elf, 32)[0], *struct.unpack_from("<HH", elf, 46)
    sections = [struct.unpack_from("<10I", elf, at + i * entry) for i in range(n)]
    placed = [s for s in sections if s[2] & 2 and s[5]]  # SHF_ALLOC
    inside = lambda a: next((s for s in placed if s[3] <= a < s[3] + s[5]), None)
    bad = []
    for _, kind, _, _, offset, size, *_ in sections:
        if kind != 4:  # SHT_RELA
            continue
        for where, info, _ in struct.iter_unpack("<IIi", elf[offset:offset + size]):
            if info & 255 != 5:  # R_XTENSA_RELATIVE
                continue
            s = inside(where)
            value = struct.unpack_from("<I", elf, s[4] + where - s[3])[0] if s and s[1] != 8 else -1
            if not inside(value):
                bad.append(value)
    return bad


def compile_code(folder, chip, out):
    sources = sorted(folder.glob("*.c"))
    if not sources:
        raise Refused("there is no .c file")
    flags = ["-std=gnu11", "-O2", "-Wall", "-Wextra", "-Werror", "-fPIC", "-shared", "-ffunction-sections", "-fdata-sections",
             "-fvisibility=hidden", "-Wl,--gc-sections", "-Wl,-e,pockon_plugin", "-Wl,--strip-all", f"-I{INCLUDE}"]
    if chip == "host":
        subprocess.run(["cc", *flags, *sources, "-lm", "-o", out], check=True)
        return
    tool = "xtensa-esp32s3-elf-"
    try:
        with tempfile.TemporaryDirectory() as tmp:
            last = Path(tmp) / "last.c"
            last.write_text(ROOM_AFTER)
            keep = [f"-Wl,-u,pk_last_{i}" for i in range(ROOM_AFTER.count("\n"))]
            subprocess.run([tool + "gcc", *flags, "-mlongcalls", "-nostartfiles", "-nostdlib", *sources, last, *keep, "-o", out], check=True)
    except FileNotFoundError:
        raise Refused("the compiler is not here: run `. $IDF_PATH/export.sh` first")
    # The gadget resolves only what the core lends: anything else is found out here and not on it.
    lent = set(re.findall(r"^PK_LENT\((\w+)\)", (INCLUDE / "pockon/plugin_lent.h").read_text(), re.M))
    names = subprocess.run([tool + "nm", "-D", "--undefined-only", out], check=True, capture_output=True, text=True).stdout
    missing = sorted({line.split()[-1] for line in names.splitlines() if line.strip()} - lent)
    if missing:
        raise Refused(f"it calls {', '.join(missing)}, which the core does not lend (pockon/plugin_lent.h)")
    cut = [f"--remove-section={s}" for s in (".comment", ".dynamic", ".xt.lit", ".xt.prop", ".xtensa.info")]
    subprocess.run([tool + "strip", "--strip-unneeded", *cut, out], check=True)
    if stray_addresses(Path(out).read_bytes()):
        raise Refused("its code has an address that the gadget's loader cannot place")


def languages(folder):
    """The languages every plugin has, and the others in this folder."""
    more = {f.stem for f in folder.glob("*.json")} - set(LANGUAGES)
    if odd := sorted(lang for lang in more if not LANGUAGE.fullmatch(lang)):
        raise Refused(f'{folder.name}/{odd[0]}.json: a language is a code like "fr" or "pt-BR"')
    return LANGUAGES + sorted(more)


def texts(folder):
    out = {}
    for lang in languages(folder / "translations"):
        f = folder / "translations" / f"{lang}.json"
        if not f.exists():
            raise Refused(f"translations/{lang}.json is missing")
        out[lang] = json.loads(f.read_text())
        bad = [k for k, v in out[lang].items() if not isinstance(v, str) or not v.strip() or "\0" in k + v]
        if bad:
            raise Refused(f"translations/{lang}.json: \"{bad[0]}\" is empty")
    for lang in LANGUAGES[1:]:
        for k in out["en"].keys() ^ out[lang].keys():
            raise Refused(f"\"{k}\" is not in every translation")
    for lang in out.keys() - set(LANGUAGES):
        for k in out[lang].keys() - out["en"].keys():
            raise Refused(f"translations/{lang}.json: \"{k}\" is not in en.json")
    if "name" not in out["en"]:
        raise Refused("translations need \"name\", what the person sees")
    return out


def read_manifest(folder):
    m = json.loads((folder / "manifest.json").read_text())
    extra = m.keys() - {"$schema", "id", "version", "ram_kb", "author", "source", "license", "permissions", "connect", "store"}
    if extra:
        raise Refused(f"manifest.json: \"{sorted(extra)[0]}\" is unknown")
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,22}", str(m.get("id"))):
        raise Refused("manifest.json: \"id\" takes 2 to 23 small letters, numbers and dashes")
    if not re.fullmatch(r"\d+\.\d+\.\d+", str(m.get("version"))) or len(m["version"]) > 15:
        raise Refused("manifest.json: \"version\" is like 1.0.0")
    if type(m.get("ram_kb", 0)) is not int or not 0 <= m.get("ram_kb", 0) <= 2048:
        raise Refused("manifest.json: \"ram_kb\" goes from 0 to 2048")
    if not isinstance(m.get("author"), str) or not 0 < len(m["author"].encode()) <= 27:
        raise Refused("manifest.json: \"author\" is who made it, up to 27 letters")
    asked = m.get("permissions", [])
    if not isinstance(asked, list) or len(set(map(str, asked))) != len(asked):
        raise Refused("manifest.json: \"permissions\" is a list, each one once")
    for one in asked:
        if one not in permissions():
            raise Refused(f"manifest.json: there is no permission \"{one}\". There are {', '.join(permissions())}")
    if "connect" in m:
        check_connect(m["connect"], asked)
    if "store" in m and (not isinstance(m["store"], dict) or m["store"].keys() != {"category"} or m["store"]["category"] not in CATEGORIES):
        raise Refused(f'manifest.json: "store" has "category", one of {", ".join(CATEGORIES)}')
    return m


def check_connect(c, asked):
    """Where the plugin's platform is (docs/connecting-a-platform.md); the service checks the same (plugins/package.ts)."""
    if not isinstance(c, dict) or c.keys() - {"server", "path", "scopes", "own_server", "hosted", "code", "pair"}:
        raise Refused('manifest.json: "connect" has "server", and may have "path", "scopes", "own_server", "hosted", and "code" or "pair"')
    if not re.fullmatch(r"https?://[^\s/?#@]+", str(c.get("server"))) or len(c["server"]) > 200:
        raise Refused('manifest.json: "connect.server" is like https://example.com, with nothing after it')
    if not re.fullmatch(r"/[\w\-./]*", str(c.get("path", "/")), re.A) or len(c.get("path", "/")) > 200:
        raise Refused('manifest.json: "connect.path" is like /api/pockon')
    scopes = c.get("scopes", [])
    if not isinstance(scopes, list) or len(scopes) > 16 or not all(isinstance(s, str) and re.fullmatch(r"[\x21\x23-\x5b\x5d-\x7e]{1,64}", s) for s in scopes):
        raise Refused('manifest.json: "connect.scopes" is a list of what the login asks for')
    if not isinstance(c.get("own_server", False), bool):
        raise Refused('manifest.json: "connect.own_server" is true or false')
    if "hosted" in c and not (c.get("own_server") and len(str(c["hosted"])) <= 100 and re.fullmatch(r"https://\{name\}\.[a-z0-9.-]+", str(c["hosted"]))):
        raise Refused('manifest.json: "connect.hosted" is like https://{name}.example.com, and goes with "own_server"')
    if "code" in c:
        check_code(c["code"])
    if "pair" in c:
        check_pair(c["pair"])
        if "code" in c:
            raise Refused('manifest.json: "connect" has "code" or "pair", not both')
    if not {"messages:send", "messages:receive"} & set(asked):
        raise Refused('manifest.json: "connect" needs the permission messages:send or messages:receive')


def read_png(data):
    """(side, rows of RGBA bytes) of a square PNG, 8 bits a channel, as drawing programs save them."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise Refused("icon.png is not a PNG")
    at, head, body, colors, clear = 8, None, b"", b"", b""
    while at + 12 <= len(data):
        n, kind = struct.unpack_from(">I4s", data, at)
        part, at = data[at + 8:at + 8 + n], at + 12 + n
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", part)
        elif kind == b"IDAT":
            body += part
        elif kind == b"PLTE":
            colors = part
        elif kind == b"tRNS":
            clear = part
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    if not head or head[2] != 8 or head[3] not in channels or head[6]:
        raise Refused("icon.png takes 8 bits a channel and no interlacing")
    side, high, kind, k = head[0], head[1], head[3], channels[head[3]]
    if side != high or not PICTURE_SIDE <= side <= 1024:
        raise Refused(f"icon.png is a square of {PICTURE_SIDE} to 1024 pixels a side")
    step = side * k
    inflate = zlib.decompressobj()
    raw = inflate.decompress(body, (step + 1) * side)
    if len(raw) != (step + 1) * side:
        raise Refused("icon.png is not whole")
    before, rows = bytes(step), []
    for y in range(side):
        how, line = raw[y * (step + 1)], bytearray(raw[y * (step + 1) + 1:(y + 1) * (step + 1)])
        for i in range(step):
            a, b, c = line[i - k] if i >= k else 0, before[i], before[i - k] if i >= k else 0
            if how == 1:
                line[i] = line[i] + a & 255
            elif how == 2:
                line[i] = line[i] + b & 255
            elif how == 3:
                line[i] = line[i] + (a + b) // 2 & 255
            elif how == 4:
                p, q, r = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = line[i] + (a if p <= q and p <= r else b if q <= r else c) & 255
        before = bytes(line)
        if kind == 6:
            rows.append(before)
        elif kind == 2:
            rows.append(b"".join(before[i:i + 3] + b"\xff" for i in range(0, step, 3)))
        elif kind == 3:
            table = [colors[3 * i:3 * i + 3].ljust(3, b"\0") + (clear[i:i + 1] or b"\xff") for i in range(256)]
            rows.append(b"".join(table[v] for v in before))
        else:
            rows.append(b"".join(before[i:i + 1] * 3 + (before[i + 1:i + 2] if k == 2 else b"\xff") for i in range(0, step, k)))
    return side, rows


def shrink(side, rows, to):
    """[(r, g, b, a)] of `to` x `to`, each the mean of what it covers, the clear parts counting for nothing."""
    spans = []
    for i in range(to):
        a, b, one = i * side, (i + 1) * side, []
        for u in range(a // to, -(-b // to)):
            one.append((u, min(b, (u + 1) * to) - max(a, u * to)))
        spans.append(one)
    out = []
    for ys in spans:
        for xs in spans:
            sums = [0, 0, 0, 0]
            for v, vw in ys:
                for u, uw in xs:
                    r, g, b, a = rows[v][4 * u:4 * u + 4]
                    w = vw * uw * a
                    sums = [sums[0] + r * w, sums[1] + g * w, sums[2] + b * w, sums[3] + w]
            whole = sums[3] or 1
            out.append((*(round(s / whole) for s in sums[:3]), round(sums[3] / side / side)))
    return out


def write_png(side, pixels):
    rows = b"".join(b"\0" + b"".join(bytes(p) for p in pixels[y * side:(y + 1) * side]) for y in range(side))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", side, side, 8, 6, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def picture(folder):
    """icon.png as the gadget draws it, over black, and as the dashboard shows it."""
    pixels = shrink(*read_png((folder / "icon.png").read_bytes()), PICTURE_SIDE)
    short = [(r * a // 255 >> 3) << 11 | (g * a // 255 >> 2) << 5 | b * a // 255 >> 3 for r, g, b, a in pixels]
    return [(PICTURE, "gadget", struct.pack(f"<HH{len(short)}H", PICTURE_SIDE, PICTURE_SIDE, *short)),
            (PICTURE, "png", write_png(PICTURE_SIDE, pixels))]


def check_sound(name, data):
    """The core plays it as it is (gadget/include/pockon/clip.h)."""
    plain = len(data) >= 44 and data[:4] == b"RIFF" and data[8:16] == b"WAVEfmt " and data[36:40] == b"data"
    kind = struct.unpack_from("<HHIIHH", data, 20) if plain else ()
    if not plain or kind[:3] != (1, 1, 24000) or kind[5] != 16 or struct.unpack_from("<I", data, 40)[0] != len(data) - 44:
        raise Refused(f"assets/{name}: a sound is 16-bit mono at 24000 Hz with nothing more in the file. "
                      f"ffmpeg -i in.wav -ac 1 -ar 24000 -c:a pcm_s16le -map_metadata -1 -fflags +bitexact -flags:a +bitexact {name}")
    if len(data) > 44 + 5 * 48000:
        raise Refused(f"assets/{name}: a sound lasts up to 5 seconds")


def icon(folder):
    if not (folder / "icon.txt").exists():
        raise Refused("it has no icon: icon.png, a square picture, or icon.txt, 16 rows of 16 letters")
    rows = (folder / "icon.txt").read_text().split()
    if len(rows) != 16 or any(len(r) != 16 or set(r) - set(".#dsyorkg") for r in rows):
        raise Refused("icon.txt is 16 rows of 16 letters: . # d s y o r k g")
    return "".join(rows).encode()


def pack(m, chip, parts):
    """The package's bytes from its parts: (kind, name, data)."""
    at = (struct.calcsize(HEAD) + len(parts) * struct.calcsize(PART) + 15) // 16 * 16
    table, body, first = b"", b"", at
    for kind, name, data in parts:
        if len(name.encode()) > 27:
            raise Refused(f"assets/{name}: the name is longer than 27 bytes")
        table += struct.pack(PART, kind, name.encode(), at, len(data), zlib.crc32(data))
        data += b"\0" * (-len(data) % 16)
        body, at = body + data, at + len(data)
    head = [MAGIC, FORMAT, len(parts), at, 0, constant("PK_API_MAJOR"), constant("PK_API_MINOR"), CHIPS[chip],
            m.get("ram_kb", 0), m["id"].encode(), m["version"].encode(), m["name"].encode()[:31].decode(errors="ignore").encode(),
            m["author"].encode(), 0]
    head[4] = zlib.crc32(struct.pack(HEAD, *head) + table)
    whole = struct.pack(HEAD, *head) + table
    whole += b"\0" * (first - len(whole)) + body
    if any(whole.startswith(struct.pack("<I", MAGIC), p) for p in range(STEP, len(whole), STEP)):
        raise Refused("a file in assets/ looks like a package just where the gadget looks for one: change it a little")
    return whole


# ---------------------------------------------------------------- what the store shows

SHOP_WORDS = {"tagline": 48, "about": 1000, "headline": 60, "pitch": 140}  # the most letters of each
SHOP_LISTS = {"does": 8, "needs": 6}  # the most lines of each, of up to 100 letters


def shop_text(folder, lang):
    f = folder / "store" / f"{lang}.json"
    if not f.exists():
        raise Refused(f"store/{lang}.json is missing")
    t = json.loads(f.read_text())
    t.pop("$schema", None)
    if t.keys() - SHOP_WORDS.keys() - SHOP_LISTS.keys() - {"steps"} or not {"tagline", "about"} <= t.keys():
        raise Refused(f'store/{lang}.json has "tagline" and "about", and may have "does", "needs", "headline", "pitch" and "steps"')
    line = lambda v, most: isinstance(v, str) and v.strip() and len(v) <= most
    for k, v in t.items():
        if k in SHOP_WORDS and not line(v, SHOP_WORDS[k]):
            raise Refused(f'store/{lang}.json: "{k}" is a text of up to {SHOP_WORDS[k]} letters')
        if k in SHOP_LISTS and not (isinstance(v, list) and 0 < len(v) <= SHOP_LISTS[k] and all(line(x, 100) for x in v)):
            raise Refused(f'store/{lang}.json: "{k}" is a list of up to {SHOP_LISTS[k]} lines of up to 100 letters')
    if "steps" in t:
        good = lambda s: isinstance(s, dict) and {"do"} <= s.keys() <= {"do", "more"} and line(s["do"], 80) and line(s.get("more", "-"), 140)
        if not (isinstance(t["steps"], list) and 0 < len(t["steps"]) <= 5 and all(map(good, t["steps"]))):
            raise Refused(f'store/{lang}.json: "steps" is up to 5 steps, each with "do" (up to 80 letters) and maybe "more" (up to 140)')
    if ("headline" in t) != ("pitch" in t):
        raise Refused(f'store/{lang}.json: "headline" and "pitch" go together')
    return t


def shop_picture(name, data):
    """The service checks the same (plugins/shop.ts)."""
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise Refused(f"store/{name}.png is not a PNG")
    size = struct.unpack_from(">II", data, 16)
    if name in ("banner", "hero"):
        right = {"banner": (1200, 500), "hero": (960, 640)}[name]
        if size != right:
            raise Refused(f"store/{name}.png is {right[0]} x {right[1]}, not {size[0]} x {size[1]}")
    elif size[0] != size[1] or not 240 <= size[0] <= 800:
        raise Refused(f"store/{name}.png is a square of 240 to 800 pixels a side: a picture of the gadget's screen")


def shop(folder, m):
    """[(kind, name, data)] of what the store shows. The gadget gets none of it."""
    here = folder / "store"
    if "store" not in m:
        if here.exists():
            raise Refused('store/: the manifest has no "store"')
        return []
    words = {lang: shop_text(folder, lang) for lang in languages(here)}
    if len({frozenset(t) for t in words.values()}) > 1:
        raise Refused("store/: each language has the same texts")
    parts = [(SHOP_ABOUT, "", json.dumps(m["store"]).encode())]
    parts += [(SHOP_TEXT, lang, json.dumps(t, ensure_ascii=False).encode()) for lang, t in words.items()]
    pictures = sorted(here.glob("*.png"), key=lambda f: (f.stem not in ("banner", "hero"), f.stem))
    for f in here.iterdir():
        if f.name not in [f"{lang}.json" for lang in words] and not re.fullmatch(r"banner\.png|hero\.png|(round|square)-[1-9]\.png", f.name):
            raise Refused(f"store/{f.name}: it takes en.json, pt-BR.json, other languages, banner.png, hero.png, and round-1.png or square-1.png and so on")
    if len(pictures) > 10:
        raise Refused("store/ takes up to 8 pictures of the screen")
    for f in pictures:
        data = f.read_bytes()
        shop_picture(f.stem, data)
        parts.append((SHOP_PICTURE, f.stem, data))
    if (here / "hero.png").exists() != ("headline" in words["en"]):
        raise Refused('store/: hero.png goes with the texts "headline" and "pitch"')
    return parts


def pack_shop(parts, gadget):
    """After the gadget's part, and tied to it: with its SHA-256, no other package can take it."""
    at = first = (struct.calcsize(SHOP) + len(parts) * struct.calcsize(PART) + 15) // 16 * 16
    table, body = b"", b""
    for kind, name, data in parts:
        table += struct.pack(PART, kind, name.encode(), at, len(data), zlib.crc32(data))
        data += b"\0" * (-len(data) % 16)
        body, at = body + data, at + len(data)
    if at > SHOP_MAX:
        raise Refused(f"store/ takes up to {SHOP_MAX // 1024} KB and has {-(-at // 1024)}")
    head = [SHOP_MAGIC, SHOP_FORMAT, len(parts), at, 0, content(gadget), 0, b""]
    return seal(SHOP, head, table, b"\0" * (first - struct.calcsize(SHOP) - len(table)) + body)


def seal(layout, head, table, rest):
    head[4] = 0
    head[4] = zlib.crc32(struct.pack(layout, *head) + table)
    return struct.pack(layout, *head) + table + rest


def content(gadget):
    """The SHA-256 of what a gadget's part has, without its signature."""
    return hashlib.sha256(gadget[:struct.unpack_from(HEAD, gadget)[3]]).digest()


def split(data):
    """(what goes to the gadget, what only the store shows)"""
    head = struct.unpack_from(HEAD, data)
    return data[:head[3] + head[13]], data[head[3] + head[13]:]


def sign(data, key):
    """The package with its signatures by the P-256 key of the PEM file: of the gadget's part, and of the store's."""
    gadget, more = split(data)
    gadget = sign_part(HEAD, 13, gadget, key)
    if not more:
        return gadget
    head = list(struct.unpack_from(SHOP, more))
    size, table = struct.calcsize(SHOP), head[2] * struct.calcsize(PART)
    head[5] = content(gadget)  # signing changed its head
    return gadget + sign_part(SHOP, 6, seal(SHOP, head, more[size:size + table], more[size + table:head[3]]), key)


def sign_part(layout, tail, data, key):
    """`data` and its signature (pk_signature_t), made with openssl. `tail`: which field of its head says that it has one."""
    head = list(struct.unpack_from(layout, data))
    data = data[:head[3]]
    head[tail] = struct.calcsize(SIGN)
    size = struct.calcsize(layout)
    table = size + head[2] * struct.calcsize(PART)
    data = seal(layout, head, data[size:table], data[table:])
    run = lambda *a, **k: subprocess.run(["openssl", *a], check=True, capture_output=True, **k).stdout
    public = run("ec", "-in", key, "-pubout", "-outform", "DER")[-64:]
    der = run("dgst", "-sha256", "-sign", key, input=data)
    at, rs = 2 if der[1] < 0x80 else 3, b""  # SEQUENCE { INTEGER r, INTEGER s }
    for _ in range(2):
        n = der[at + 1]
        rs += int.from_bytes(der[at + 2:at + 2 + n], "big").to_bytes(32, "big")
        at += 2 + n
    return data + struct.pack(SIGN, SIGN_MAGIC, 0, public[:8], rs)


def project_key():
    words = (INCLUDE / "pockon/signing_key.h").read_text()
    return bytes(int(b, 16) for b in re.findall(r"0x([0-9a-f]{2})", words))


def signed(data, xy=None):
    """Whether the project's key (or `xy`) signed these bytes, what the store shows too."""
    gadget, more = split(data)
    if more and (struct.unpack_from(SHOP, more)[5] != content(gadget) or not part_signed(SHOP, 6, more, xy)):
        return False
    return part_signed(HEAD, 13, gadget, xy)


def part_signed(layout, tail, data, xy):
    head, xy = struct.unpack_from(layout, data), xy or project_key()
    if head[tail] != struct.calcsize(SIGN) or len(data) != head[3] + head[tail]:
        return False
    magic, _, key, rs = struct.unpack_from(SIGN, data, head[3])
    if magic != SIGN_MAGIC or key != xy[:8]:
        return False
    der = b""
    for n in rs[:32], rs[32:]:
        n = n.lstrip(b"\0")
        n = b"\0" + n if not n or n[0] & 0x80 else n
        der += b"\x02" + bytes([len(n)]) + n
    public = bytes.fromhex("3059301306072a8648ce3d020106082a8648ce3d03010703420004") + xy
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "key").write_bytes(public), (Path(tmp) / "sig").write_bytes(b"\x30" + bytes([len(der)]) + der)
        r = subprocess.run(["openssl", "dgst", "-sha256", "-verify", f"{tmp}/key", "-keyform", "DER", "-signature", f"{tmp}/sig"],
                           input=data[:head[3]], capture_output=True)
    return r.returncode == 0


def show(data):
    head = struct.unpack_from(HEAD, data)
    parts = [struct.unpack_from(PART, data, struct.calcsize(HEAD) + i * struct.calcsize(PART)) for i in range(head[2])]
    words = lambda b: b.split(b"\0")[0].decode(errors="replace")
    print(f"{words(head[9])} {words(head[10])}, by {words(head[12])}, {len(split(data)[0])} bytes on the gadget and {len(split(data)[1])} for the store, " + ("signed" if signed(data) else "not signed by the project"))
    print("asks for: " + (", ".join(words(p[1]) for p in parts if p[0] == PERMISSION) or "nothing"))
    for p in parts:
        if p[0] == CONNECT:
            c = json.loads(data[p[2]:p[2] + p[3]])
            print(f"connects to: {c['server']}{c.get('path') or c.get('code', {}).get('path', '')}" + (", or a server of one's own" if c.get("own_server") else ""))


def check_pair(p):
    """A pairing by a code that carries keys, made by the translator (docs/translators.md)."""
    if not isinstance(p, dict) or p.keys() - {"hosts"}:
        raise Refused('manifest.json: "connect.pair" may have "hosts"')
    hosts = p.get("hosts", [])
    if not isinstance(hosts, list) or len(hosts) > 4 or not all(isinstance(h, str) and len(h) <= 100 and re.fullmatch(r"https://(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+", h) for h in hosts):
        raise Refused('manifest.json: "connect.pair.hosts" are addresses like https://a.example.com or https://*.example.com, 4 at most')


def check_code(c):
    """A login by a code that the platform shows (docs/translators.md)."""
    if not isinstance(c, dict) or c.keys() != {"path", "send", "key", "header", "value"}:
        raise Refused('manifest.json: "connect.code" has "path", "send", "key", "header" and "value"')
    send = c["send"]
    if not isinstance(send, dict) or len(send) > 8 or not all(isinstance(v, str) and len(v) <= 100 and len(k) <= 40 for k, v in send.items()) or "{code}" not in send.values():
        raise Refused('manifest.json: "connect.code.send" is what goes to the platform, with "{code}" where the code goes')
    if not re.fullmatch(r"/[\w\-./]*", str(c["path"]), re.A) or not re.fullmatch(r"\w{1,40}", str(c["key"]), re.A):
        raise Refused('manifest.json: "connect.code" has a wrong "path" or "key"')
    if c["header"] not in ("authorization", "cookie", "x-api-key") or not re.fullmatch(r"[\x20-\x7e]*\{key\}[\x20-\x7e]*", str(c["value"])) or len(c["value"]) > 100:
        raise Refused('manifest.json: "connect.code" sends the key in "header" (authorization, cookie or x-api-key), as "value" with "{key}" in it')


def translator(folder, m):
    """The code that runs in Pockon's service, between the platform and the plugin."""
    f = folder / "translator.js"
    if not f.exists():
        if m.get("connect", {}).keys() & {"code", "pair"}:
            raise Refused('manifest.json: "connect.code" and "connect.pair" need a translator.js')
        return []
    if "connect" not in m:
        raise Refused('translator.js: the manifest has no "connect"')
    code = f.read_bytes()
    if not 0 < len(code) <= 128 * 1024:
        raise Refused("translator.js goes up to 128 KB")
    return [(TRANSLATOR, "js", code)]


def build(folder, chip, out=None, key=None):
    folder = Path(folder)
    m, words = read_manifest(folder), texts(folder)
    m["name"] = words["en"]["name"]
    with tempfile.TemporaryDirectory() as tmp:
        if (folder / "main.lua").exists():  # the script goes as it is, and runs on every chip
            parts, chip = [(CODE, "lua", (folder / "main.lua").read_bytes())], "any"
        else:
            code = Path(tmp) / "code.elf"
            compile_code(folder, chip, code)
            parts = [(CODE, "", code.read_bytes())]
    parts += [(TEXT, lang, b"".join(f"{k}\0{v}\0".encode() for k, v in t.items())) for lang, t in words.items()]
    parts += picture(folder) if (folder / "icon.png").exists() else [(ICON, "", icon(folder))]
    parts += [(PERMISSION, one, b"") for one in m.get("permissions", [])]
    if "connect" in m:
        parts.append((CONNECT, "", json.dumps(m["connect"], ensure_ascii=False).encode()))
    parts += translator(folder, m)
    assets = folder / "assets"
    parts += [(ASSET, f.relative_to(assets).as_posix(), f.read_bytes()) for f in sorted(assets.rglob("*")) if f.is_file()]
    for kind, name, data in parts:
        if kind == ASSET and name.lower().endswith(".wav"):
            check_sound(name, data)
    if len(parts) > 64:
        raise Refused("it has more than 60 assets")
    data = pack(m, chip, parts)
    more = shop(folder, m)
    data += pack_shop(more, data) if more else b""
    if key:
        data = sign(data, key)
    out = Path(out) if out else folder / "build" / (m["id"] + ("" if chip == "esp32s3" else f"-{chip}") + ".pockon")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    print(f"{out}: {m['id']} {m['version']}, {len(split(data)[0])} bytes, {len(parts[0][2])} of them code" +
          (f"; {len(split(data)[1])} more for the store" if more else ""))
    return out


# ---------------------------------------------------------------- the plugin area

def read_head(data):
    """(id, version, size) of a package's head, or None."""
    if len(data) < struct.calcsize(HEAD):
        return None
    h = struct.unpack(HEAD, data[:struct.calcsize(HEAD)])
    if h[0] != MAGIC or h[1] != FORMAT or h[3] + h[13] > AREA_SIZE:
        return None
    return h[9].split(b"\0")[0].decode(errors="replace"), h[10].split(b"\0")[0].decode(errors="replace"), h[3] + h[13]


def installed(area):
    """[(offset, id, version, size)], as the core finds them (gadget/src/plugins.c)."""
    out, at = [], 0
    while at < AREA_SIZE:
        h = read_head(area.read(at, struct.calcsize(HEAD)))
        if h:
            out.append((at, *h))
            at += -(-h[2] // STEP) * STEP
        else:
            at += STEP
    return out


def place(have, size):
    """The first free room for `size` bytes among the installed ones."""
    at, most = 0, 0
    for start, _, _, length in [*have, (AREA_SIZE, "", "", 0)]:
        if start - at >= size:
            return at
        most, at = max(most, start - at), start + -(-length // STEP) * STEP
    raise Refused(f"there is no room: it takes {-(-size // 1024)} KB and {most // 1024} KB are free in one piece. "
                  "Remove another plugin first")


def install(area, data):
    head = read_head(data)
    if not head:
        raise Refused("it is not a .pockon package")
    if struct.unpack(HEAD, data[:struct.calcsize(HEAD)])[7] not in (area.chip, CHIPS["any"]):
        raise Refused("it was built for another chip (--chip)")
    data = split(data)[0]
    have = installed(area)
    before = [h for h in have if h[1] == head[0]]
    try:
        at = place(have, len(data))
    except Refused:  # only without the version before: it leaves first
        at = place([h for h in have if h not in before], len(data))
        for h in before:
            area.erase(h[0])
        print(f"{head[0]}: the version before left first, there is no room for both")
        before = []
    # The head goes last: a package that did not arrive whole is not there. Then the version before leaves.
    if len(data) > 4096:
        area.write(at + 4096, data[4096:])
    area.write(at, data[:4096])
    for h in before:
        area.erase(h[0])
    print(f"{head[0]} {head[1]}: " + (f"in the place of {before[0][2]}" if before else "installed"))


class Folder:
    """The simulator's area, a file in its state folder."""
    chip = CHIPS["host"]

    def __init__(self, state):
        path = Path(state) / "plugins.bin"
        path.touch()
        self.file = path.open("r+b")
        self.file.truncate(AREA_SIZE)

    def read(self, at, n):
        self.file.seek(at)
        return self.file.read(n)

    def write(self, at, data):
        self.file.seek(at)
        self.file.write(data)

    def erase(self, at):
        self.write(at, b"\xff" * 4096)

    def close(self):
        self.file.close()


class Gadget:
    """The area of a gadget on a cable, with esptool (5 or newer)."""
    chip = CHIPS["esp32s3"]

    def __init__(self, port):
        try:
            from esptool.cmds import attach_flash, detect_chip, erase_region, reset_chip, write_flash
        except ImportError:
            raise Refused("esptool is not here: run `. $IDF_PATH/export.sh` first")
        self.do = dict(write=write_flash, erase=erase_region, reset=reset_chip)
        self.esp = detect_chip(port)
        if self.esp.CHIP_NAME != "ESP32-S3":
            raise Refused(f"the gadget has a {self.esp.CHIP_NAME}")
        self.esp = self.esp.run_stub()
        attach_flash(self.esp)

    def read(self, at, n):
        return self.esp.read_flash(AREA + at, n)

    def write(self, at, data):
        data += b"\xff" * (-len(data) % 4)
        self.do["write"](self.esp, [(AREA + at, data)])

    def erase(self, at):
        self.do["erase"](self.esp, AREA + at, 4096)

    def close(self):
        self.do["reset"](self.esp, "hard-reset")
        self.esp._port.close()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="what", required=True)
    b = sub.add_parser("build")
    b.add_argument("folder")
    b.add_argument("--chip", choices=CHIPS, default="esp32s3")
    b.add_argument("-o", "--out")
    b.add_argument("--key", help="signs it with this key (PEM)")
    for name in "sign", "show":
        s = sub.add_parser(name)
        s.add_argument("package")
        if name == "sign":
            s.add_argument("--key", required=True)
    for name in "list", "install":
        s = sub.add_parser(name)
        where = s.add_mutually_exclusive_group(required=True)
        where.add_argument("-p", "--port")
        where.add_argument("-s", "--state")
        if name == "install":
            s.add_argument("package")
    a = p.parse_args()
    try:
        if a.what == "build":
            build(a.folder, a.chip, a.out, a.key)
            return
        if a.what in ("sign", "show"):
            data = Path(a.package).read_bytes()
            if not read_head(data):
                raise Refused("it is not a .pockon package")
            if a.what == "sign":
                data = sign(data, a.key)
                Path(a.package).write_bytes(data)
            show(data)
            return
        data = Path(a.package).read_bytes() if a.what == "install" else None
        area = Gadget(a.port) if a.port else Folder(a.state)
        try:
            if data is None:
                for _, name, version, size in installed(area):
                    print(f"{name} {version}, {size} bytes")
            else:
                install(area, data)
        finally:
            area.close()
    except subprocess.CalledProcessError:
        sys.exit("plugin.py: it did not compile (see above)")
    except (Refused, OSError, json.JSONDecodeError) as e:
        sys.exit(f"plugin.py: {e}")


if __name__ == "__main__":
    main()
