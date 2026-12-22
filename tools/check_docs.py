#!/usr/bin/env python3
"""Checks the documentation and the JSON files. Run from anywhere: python3 tools/check_docs.py

1. Every relative link in every Markdown file points to a file or folder that exists.
2. Every doc at the repo root, under docs/ and under boards/ has its twin in the other language
   (X.md and X.pt-BR.md), and each twin starts with the language switch line:
   "**English** · [Português](X.pt-BR.md)" and "[English](X.md) · **Português**".
3. Every JSON file under schemas/ parses and is a valid JSON Schema, every boards/**/board.json matches
   schemas/board.schema.json, and any JSON file whose "$schema" names a file in schemas/ matches that schema.
   Schema validation needs the jsonschema package (pip install jsonschema); without it, only parsing is checked,
   unless --require-jsonschema is given (CI uses it).

Stdlib only, apart from the optional jsonschema. Exit code 1 when anything fails."""
import json, os, re, subprocess, sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "node_modules", "managed_components", "target", "out", ".samples", "__pycache__"}
TWIN_DIRS = ("docs", "boards")  # plus the repo root itself
TWIN_EXEMPT = re.compile(r"^(CHANGELOG|AGENTS|CLAUDE)(\.pt-BR)?\.md$", re.I)
SWITCH_LINES = 6  # the switch line must be within the first lines of the file
PT = ".pt-BR.md"

LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
REF_DEF = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+.*)?$")
FENCE = re.compile(r"^\s{0,3}(```|~~~)")
CODE_SPAN = re.compile(r"`+[^`]*`+")


def repo_files() -> list[Path]:
    """Tracked files plus new ones not ignored, so build output and ignored files are left out."""
    try:
        out = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT,
                             capture_output=True, check=True).stdout.decode()
        files = [ROOT / f for f in out.split("\0") if f]
        # The page on claude.ai (design/artifact.py) is not a repository document: its links only work there.
        page = ROOT / "design/artifact/project"
        return [f for f in files if f.is_file() and not f.is_relative_to(page)]
    except (OSError, subprocess.CalledProcessError):
        files = []
        for d, dirs, names in os.walk(ROOT):
            dirs[:] = [x for x in dirs if x not in SKIP_DIRS and not x.startswith("build")]
            files += [Path(d) / n for n in names]
        return files


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def links(text: str):
    """Yields (line number, target) for inline links, images and reference definitions outside code."""
    fenced = False
    for n, line in enumerate(text.splitlines(), 1):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if fenced:
            continue
        line = CODE_SPAN.sub("", line)
        for m in LINK.finditer(line):
            yield n, m.group(1)
        m = REF_DEF.match(line)
        if m:
            yield n, m.group(1)


def check_links(md_files: list[Path]) -> list[str]:
    errors = []
    for f in md_files:
        for n, target in links(f.read_text(encoding="utf-8")):
            if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("#"):
                continue  # a URL (http:, mailto: ...) or an anchor in the same file
            path = unquote(target.split("#", 1)[0].split("?", 1)[0])
            if not path:
                continue
            dest = (ROOT / path.lstrip("/")) if path.startswith("/") else (f.parent / path)
            if not dest.exists():
                errors.append(f"{rel(f)}:{n}: broken link to {target}")
    return errors


def twin_scope(f: Path) -> bool:
    parts = f.relative_to(ROOT).parts
    if TWIN_EXEMPT.match(f.name):
        return False
    return len(parts) == 1 or parts[0] in TWIN_DIRS


def check_twins(md_files: list[Path]) -> list[str]:
    errors = []
    docs = {f for f in md_files if twin_scope(f)}
    for f in sorted(docs):
        if f.name.endswith(PT):
            en, pt = f.with_name(f.name[: -len(PT)] + ".md"), f
        else:
            en, pt = f, f.with_name(f.name[:-3] + PT)
        if f == en and pt not in docs:
            errors.append(f"{rel(en)}: missing the Portuguese twin {rel(pt)}")
            continue
        if f == pt and en not in docs:
            errors.append(f"{rel(pt)}: missing the English twin {rel(en)}")
            continue
        head = f.read_text(encoding="utf-8").splitlines()[:SWITCH_LINES]
        if f == en:
            ok = any("**English**" in line and f"]({pt.name})" in line for line in head)
            want = f"**English** · [Português]({pt.name})"
        else:
            ok = any("**Português**" in line and f"]({en.name})" in line for line in head)
            want = f"[English]({en.name}) · **Português**"
        if not ok:
            errors.append(f"{rel(f)}: the language switch line is missing near the top: {want}")
    return errors


def check_json(files: list[Path], require_jsonschema: bool) -> list[str]:
    errors = []
    try:
        import jsonschema
    except ImportError:
        jsonschema = None
        if require_jsonschema:
            return ["jsonschema is not installed (pip install jsonschema)"]
        print("note: jsonschema is not installed, so JSON files are only checked for syntax", file=sys.stderr)

    def load(p: Path):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (ValueError, UnicodeDecodeError) as e:
            errors.append(f"{rel(p)}: invalid JSON: {e}")
            return None

    schemas = {}
    for p in sorted(f for f in files if f.suffix == ".json" and f.relative_to(ROOT).parts[0] == "schemas"):
        s = load(p)
        if s is None:
            continue
        if jsonschema:
            try:
                jsonschema.validators.validator_for(s).check_schema(s)
            except jsonschema.SchemaError as e:
                errors.append(f"{rel(p)}: not a valid JSON Schema: {e.message}")
                continue
        schemas[p.name] = s

    def validate(p: Path, schema_name: str):
        doc = load(p)
        if doc is None or not jsonschema or schema_name not in schemas:
            return
        s = schemas[schema_name]
        validator = jsonschema.validators.validator_for(s)(s, format_checker=jsonschema.FormatChecker())
        for e in sorted(validator.iter_errors(doc), key=lambda e: list(e.absolute_path)):
            where = "/".join(str(x) for x in e.absolute_path) or "(root)"
            errors.append(f"{rel(p)}: {where}: {e.message} (against schemas/{schema_name})")

    for p in sorted(f for f in files if f.suffix == ".json" and f.relative_to(ROOT).parts[0] != "schemas"):
        parts = p.relative_to(ROOT).parts
        if parts[0] == "boards" and p.name == "board.json":
            validate(p, "board.schema.json")  # only parsed when there is no board schema yet
            continue
        try:
            declared = json.loads(p.read_text(encoding="utf-8")).get("$schema")
        except (ValueError, UnicodeDecodeError, AttributeError):
            continue  # not ours to check: only JSON that declares one of our schemas
        if isinstance(declared, str) and declared.rsplit("/", 1)[-1] in schemas:
            validate(p, declared.rsplit("/", 1)[-1])
    return errors


def main() -> int:
    files = repo_files()
    md = [f for f in files if f.suffix == ".md"]
    errors = check_links(md) + check_twins(md) + check_json(files, "--require-jsonschema" in sys.argv[1:])
    for e in errors:
        print(e)
    print(f"{len(md)} Markdown files checked, {len(errors)} problem(s)", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
