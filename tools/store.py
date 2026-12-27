#!/usr/bin/env python3
"""Fills the plugin store (docs/publishing-a-plugin.md). Run by .github/workflows/store.yml, not by who makes a plugin.

  tools/store.py build out                               builds every plugin of plugins/, unsigned
  tools/store.py sign out --have before --key k.pem      signs the versions that are new, and writes out/store.json

`before` holds the files the store has now. A version that is there stays as it is, byte for byte: people already have it."""
import argparse, hashlib, json, shutil, sys
from pathlib import Path

import plugin

ROOT = Path(__file__).resolve().parent.parent


def build(out, plugins=ROOT / "plugins"):
    for f in sorted(plugins.glob("*/manifest.json")):
        m = json.loads(f.read_text())
        if m.get("id") != f.parent.name:
            raise plugin.Refused(f"{f.parent.name}: the folder has the name of the plugin's id")
        if m["version"].startswith("0."):
            print(f"{m['id']} {m['version']}: still being made (0.x), not for the store")
            continue
        plugin.build(f.parent, "esp32s3", out / f"{m['id']}-{m['version']}.pockon")


def body(data):
    """What was built, without the head and the signature, which change when it is signed."""
    gadget, more = plugin.split(data)
    inside = lambda layout, part: part[plugin.struct.calcsize(layout):plugin.struct.unpack_from(layout, part)[3]]
    return inside(plugin.HEAD, gadget), inside(plugin.SHOP, more) if more else b""


def sign(out, have, key):
    """Leaves in `out` the whole store. Returns the names of the new files."""
    new, listed = [], []
    for f in sorted(out.glob("*.pockon")):
        before = have / f.name
        if before.exists():
            if body(before.read_bytes()) != body(f.read_bytes()):
                print(f"::warning::{f.name} changed and kept its version: raise \"version\" in its manifest.json to publish it")
            shutil.copyfile(before, f)
        else:
            f.write_bytes(plugin.sign(f.read_bytes(), key))
            new.append(f.name)
        data = f.read_bytes()
        if not plugin.signed(data):
            raise plugin.Refused(f"{f.name} is not signed by the project's key")
        listed.append({"file": f.name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    (out / "store.json").write_text(json.dumps({"plugins": listed}, indent=2) + "\n")
    return new


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="what", required=True)
    sub.add_parser("build").add_argument("out", type=Path)
    s = sub.add_parser("sign")
    s.add_argument("out", type=Path)
    s.add_argument("--have", type=Path, required=True)
    s.add_argument("--key", required=True)
    a = p.parse_args()
    try:
        if a.what == "build":
            build(a.out)
        else:
            print("new:", ", ".join(sign(a.out, a.have, a.key)) or "nothing")
    except plugin.Refused as e:
        sys.exit(f"store.py: {e}")


if __name__ == "__main__":
    main()
