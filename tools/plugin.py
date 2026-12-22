#!/usr/bin/env python3
"""Builds a plugin and puts it on a gadget (docs/creating-a-plugin.md).

  tools/plugin.py build plugins/dice                  -> plugins/dice/build/dice.pockon, for the ESP32-S3
  tools/plugin.py build plugins/dice --chip host      -> the same for the simulator (dice-host.pockon)
  tools/plugin.py list    -p /dev/ttyACM0             what is installed
  tools/plugin.py install -p /dev/ttyACM0 x.pockon    installs it, or updates it; the gadget restarts
  tools/plugin.py install -s <state folder> x.pockon  the same on the simulator's gadget (start it again after)

A plugin's folder: manifest.json, the code (main.c and any other .c), translations/en.json and pt-BR.json, icon.txt
(16 rows of 16 letters, as in design/icons.py) and assets/, when it has any. Building for the gadget needs ESP-IDF's
compiler and installing its esptool: run `. $IDF_PATH/export.sh` first. The package's layout is in
gadget/include/pockon/package.h."""
import argparse, json, re, struct, subprocess, sys, tempfile, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INCLUDE = ROOT / "gadget/include"
MAGIC, FORMAT, STEP = 0x4E4F4B50, 1, 0x10000
HEAD, PART = "<IHHIIHHHH24s16s32s", "<I28sIII"  # pk_package_t, pk_part_t
CODE, TEXT, ICON, ASSET = 1, 2, 3, 4
CHIPS = {"esp32s3": 9, "host": 0xFFFF}
AREA, AREA_SIZE = 0x820000, 0x6E0000  # "storage" in bench/ui/partitions.csv
LANGUAGES = ["en", "pt-BR"]


class Refused(Exception):
    pass


def constant(name):
    return int(re.search(rf"#define {name} (\d+)", (INCLUDE / "pockon/plugin.h").read_text()).group(1))


# ---------------------------------------------------------------- building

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
        subprocess.run([tool + "gcc", *flags, "-mlongcalls", "-nostartfiles", "-nostdlib", *sources, "-o", out], check=True)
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


def texts(folder):
    out = {}
    for lang in LANGUAGES:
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
    if "name" not in out["en"]:
        raise Refused("translations need \"name\", what the person sees")
    return out


def read_manifest(folder):
    m = json.loads((folder / "manifest.json").read_text())
    extra = m.keys() - {"$schema", "id", "version", "ram_kb"}
    if extra:
        raise Refused(f"manifest.json: \"{sorted(extra)[0]}\" is unknown")
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,22}", str(m.get("id"))):
        raise Refused("manifest.json: \"id\" takes 2 to 23 small letters, numbers and dashes")
    if not re.fullmatch(r"\d+\.\d+\.\d+", str(m.get("version"))) or len(m["version"]) > 15:
        raise Refused("manifest.json: \"version\" is like 1.0.0")
    if type(m.get("ram_kb", 0)) is not int or not 0 <= m.get("ram_kb", 0) <= 2048:
        raise Refused("manifest.json: \"ram_kb\" goes from 0 to 2048")
    return m


def icon(folder):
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
            m.get("ram_kb", 0), m["id"].encode(), m["version"].encode(), m["name"].encode()[:31].decode(errors="ignore").encode()]
    head[4] = zlib.crc32(struct.pack(HEAD, *head) + table)
    whole = struct.pack(HEAD, *head) + table
    return whole + b"\0" * (first - len(whole)) + body


def build(folder, chip, out=None):
    folder = Path(folder)
    m, words = read_manifest(folder), texts(folder)
    m["name"] = words["en"]["name"]
    with tempfile.TemporaryDirectory() as tmp:
        code = Path(tmp) / "code.elf"
        compile_code(folder, chip, code)
        parts = [(CODE, "", code.read_bytes())]
    parts += [(TEXT, lang, b"".join(f"{k}\0{v}\0".encode() for k, v in t.items())) for lang, t in words.items()]
    parts.append((ICON, "", icon(folder)))
    assets = folder / "assets"
    parts += [(ASSET, f.relative_to(assets).as_posix(), f.read_bytes()) for f in sorted(assets.rglob("*")) if f.is_file()]
    if len(parts) > 64:
        raise Refused("it has more than 60 assets")
    data = pack(m, chip, parts)
    out = Path(out) if out else folder / "build" / (m["id"] + ("" if chip == "esp32s3" else f"-{chip}") + ".pockon")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    print(f"{out}: {m['id']} {m['version']}, {len(data)} bytes, {len(parts[0][2])} of them code")
    return out


# ---------------------------------------------------------------- the plugin area

def read_head(data):
    """(id, version, size) of a package's head, or None."""
    if len(data) < struct.calcsize(HEAD):
        return None
    h = struct.unpack(HEAD, data[:struct.calcsize(HEAD)])
    if h[0] != MAGIC or h[1] != FORMAT or h[3] > AREA_SIZE:
        return None
    return h[9].split(b"\0")[0].decode(errors="replace"), h[10].split(b"\0")[0].decode(errors="replace"), h[3]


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
    at = 0
    for start, _, _, length in have:
        if start - at >= size:
            return at
        at = start + -(-length // STEP) * STEP
    if AREA_SIZE - at < size:
        raise Refused("there is no room: remove another plugin first")
    return at


def install(area, data):
    head = read_head(data)
    if not head:
        raise Refused("it is not a .pockon package")
    if struct.unpack(HEAD, data[:struct.calcsize(HEAD)])[7] != area.chip:
        raise Refused("it was built for another chip (--chip)")
    have = installed(area)
    before = [h for h in have if h[1] == head[0]]
    if not before and len(have) >= 8:
        raise Refused("there are 8 plugins already: remove one first")
    at = place(have, len(data))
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
            build(a.folder, a.chip, a.out)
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
