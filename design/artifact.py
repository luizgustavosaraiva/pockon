#!/usr/bin/env python3
"""The design system's page on claude.ai (an artifact) is a copy; the source is this folder. This keeps the two alike.

design/artifact/project/ holds the page's own texts and index, and design/artifact/sent.json what each of its pictures
and texts was made from when it was last sent. CI runs the check, so a design cannot change and leave the page behind.

  python3 design/artifact.py          what is behind (exit 1), or nothing
  python3 design/artifact.py --files  the pictures to upload, one a line: <group>/<name> TAB <file>
  python3 design/artifact.py --sent   after sending: records the sources as they are now

Sending is by hand (Claude Code, the claude-artifacts tools): build.py and round.py, --files, upload, the new ids in
design-system.json, publish project/, --sent."""
import hashlib, json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROJECT, SENT = ROOT / "design/artifact/project", ROOT / "design/artifact/sent.json"
FIXED = {"logo-dark-512.png": "assets/brand/png/logo-dark-512.png", "grid-spec.png": "assets/brand/grid-spec.png"}


def pictures():
    """(name in the page, the file to upload, the committed file it comes from)."""
    for group, g in json.loads((PROJECT / "design-system.json").read_text())["assetGroups"].items():
        for name in g["order"]:
            stem = name.removesuffix(".png")
            if group == "Telas":
                up, src = f"design/out/screen-{stem}@2x.png", f"design/export/screens/{stem}.svg"
            elif group == "Telas redondas":
                up, src = f"design/out/round/{stem}-seen.png", f"design/export/round/{stem}.svg"
            elif name in FIXED:
                up = src = FIXED[name]
            else:
                up = src = next(p for p in (f"design/preview/{name}", f"design/preview/sheet-{name}") if (ROOT / p).exists())
            yield f"{group}/{name}", up, src


def now():
    seen = {name: src for name, _, src in pictures()}
    for f in sorted(p for p in PROJECT.rglob("*") if p.is_file()):
        seen[str(f.relative_to(PROJECT.parent))] = str(f.relative_to(ROOT))
    # The page tells what this document says: when it changes, the page's README is read again.
    seen["docs"] = "docs/design-system.pt-BR.md"
    return {k: {"from": v, "sha256": hashlib.sha256((ROOT / v).read_bytes()).hexdigest()} for k, v in seen.items()}


def main():
    current = now()
    if "--sent" in sys.argv:
        SENT.write_text(json.dumps(current, ensure_ascii=False, indent=1) + "\n")
        return
    sent = json.loads(SENT.read_text()) if SENT.exists() else {}
    behind = [k for k in current if sent.get(k) != current[k]]
    if "--files" in sys.argv:
        for name, up, _ in pictures():
            if name in behind:
                print(name, ROOT / up, sep="\t")
        return
    for k in behind:
        print(f"the design system's page is behind: {k} ({current[k]['from']})")
    if behind:
        sys.exit("Update it as design/artifact.py says.")
    print(f"the design system's page is up to date: {len(current)} pictures and texts")


if __name__ == "__main__":
    main()
