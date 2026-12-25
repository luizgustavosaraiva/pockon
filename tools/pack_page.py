#!/usr/bin/env python3
"""Packs gadget/web/setup.html for one language, as the gadget serves it: `lang` set, only that language's texts, gzip.

The firmware's build runs it (bench/ui/main/CMakeLists.txt), once for each language. The page goes out at a fifth of its
size, and the gadget sends the bytes as they are.

Run: python3 tools/pack_page.py <setup.html> <language> <out.gz>"""
import gzip, json, pathlib, re, sys


def pack(html, language):
    line = re.search(r"^const TEXTS = (\{.*\});$", html, re.M)
    texts = json.loads(line[1])
    if language not in texts:
        raise SystemExit(f"pack_page.py: the page has no texts in {language}")
    html = html[:line.start(1)] + json.dumps({language: texts[language]}, ensure_ascii=False) + html[line.end(1):]
    html, n = re.subn(r'(<html[^>]*\blang=")[^"]*', lambda m: m[1] + language, html, count=1)
    if n != 1:
        raise SystemExit("pack_page.py: no lang in <html>")
    return gzip.compress(html.encode(), 9, mtime=0)


if __name__ == "__main__":
    page, language, out = sys.argv[1:]
    pathlib.Path(out).write_bytes(pack(pathlib.Path(page).read_text(), language))
