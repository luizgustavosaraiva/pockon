#!/usr/bin/env python3
"""Checks a new issue against its form and writes the answer (.github/workflows/issue-check.yml).

  ISSUE_BODY=... ISSUE_LABELS=bug python3 tools/issue_check.py <folder>

It writes `answer.md` and `result.json` ({"ok": ..., "label": ...}) in the folder. The forms in .github/ISSUE_TEMPLATE are
the rule: which answers they ask for, which choices exist, which boxes must be ticked. So a form that changes changes the
check too.

Anyone can write an issue, so its text is only compared, never run, and never repeated in the answer. No AI.

Stdlib only."""
import json, os, re, sys
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent / ".github/ISSUE_TEMPLATE"
REPO = "https://github.com/luizgustavosaraiva/pockon"
MARK = "<!-- pockon-issue-check -->"  # how the workflow finds its own answer again
NEXT = {
    "bug": "A maintainer will try to reproduce it.",
    "translation": "Please wait for a maintainer's answer before you start, so that no work is lost. How the texts work: "
                   f"[Languages]({REPO}/blob/main/docs/languages.md).",
    "enhancement": "A maintainer will say whether it fits the core or a plugin. Please wait for that before you write code.",
    "board": f"What a board needs: [Adding a board]({REPO}/blob/main/docs/adding-a-board.md).",
    "plugin": f"How to build one: [Creating a plugin]({REPO}/blob/main/docs/creating-a-plugin.md).",
}
# What must not be public. Only the kind is said, never the text itself.
PRIVATE = {
    "a key or a token": r"\b(sk-[\w-]{16,}|gsk_\w{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|agp_[\w-]{16,}|tk_[\w-]{16,}|xox[abpr]-[\w-]{10,})"
                        r"|-----BEGIN [A-Z ]*PRIVATE KEY",
    "a password": r"(?i)\b(password|passwd|psk|senha)\b\s*[=:]\s*(?!\*|x{3}|<|\[|redacted|none\b|null\b)[^\s,;]{4,}",
    "a local IP address": r"\b(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}(\.\d{1,3})?\b",
    "an e-mail address": r"\b[\w.+-]+@(?!example\.|users\.noreply\.)[\w-]+\.[a-z]{2,}\b",
}
EMPTY = {"", "_no response_", "no response", "n/a", "-", "...", "none"}


def read_form(file):
    """{"name", "label", "fields"}: the little YAML the forms use (test_issue_check.py compares it with the files)."""
    text = file.read_text()
    form = {"name": re.search(r"^name: (.+)$", text, re.M)[1], "label": re.search(r'^labels: \["(.+)"\]$', text, re.M)[1],
            "file": file.name, "fields": []}
    for block in re.split(r"^  - type: ", text, flags=re.M)[1:]:
        kind = block.split("\n", 1)[0].strip()
        if kind == "markdown":
            continue
        choices, boxes = [], re.findall(r"^        - label: (.+)(?:\n          required: (true|false))?", block, re.M)
        if kind == "dropdown":
            choices = [c.strip('"') for c in re.findall(r"^        - (.+)$", block, re.M)]
        hint = re.search(r"^      placeholder: \|\n((?:        .*\n?)+)", block, re.M)
        form["fields"].append({
            "kind": kind, "label": re.search(r"^      label: (.+)$", block, re.M)[1].strip('"'), "choices": choices,
            "required": bool(re.search(r"^      required: true$", block, re.M)),
            "hint": " ".join(hint[1].split()) if hint else "",
            "boxes": [(b, r == "true") for b, r in boxes] if kind == "checkboxes" else []})
    return form


def forms():
    return [read_form(f) for f in sorted(FOLDER.glob("*.yml")) if f.name != "config.yml"]


def answers(body, form):
    """{field's label: what was written}. Only a heading that is one of the form's starts another answer."""
    out, now = {}, None
    labels = {f["label"] for f in form["fields"]}
    for line in body.replace("\r\n", "\n").split("\n"):
        head = re.fullmatch(r"### (.+?)\s*", line)
        if head and head[1] in labels and head[1] not in out:
            now = head[1]
            out[now] = []
        elif now:
            out[now].append(line)
    return {k: "\n".join(v).strip() for k, v in out.items()}


def which(labels, body, known):
    """The form of its label, or the one whose fields the text has (an issue sent without the website)."""
    for form in known:
        if form["label"] in labels:
            return form
    best = max(known, key=lambda f: len(answers(body, f)))
    return best if len(answers(body, best)) * 2 >= len(best["fields"]) else None


def check(body, form):
    """[(ok, field's label, what to do)] for everything that the form requires."""
    said, out = answers(body, form), []
    for f in form["fields"]:
        text = said.get(f["label"], "")
        if f["kind"] == "checkboxes":
            for box, must in f["boxes"]:
                if must:
                    ticked = re.search(r"^\s*[-*] \[[xX]\] " + re.escape(box) + r"\s*$", text, re.M)
                    out.append((bool(ticked), re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", box), "tick this box, once it is true"))
        elif f["required"]:
            plain = " ".join(re.sub(r"<!--.*?-->|```\w*", "", text, flags=re.S).split())
            if plain.lower() in EMPTY or plain == f["hint"]:
                out.append((False, f["label"], "this answer is missing"))
            elif f["choices"] and plain not in f["choices"]:
                out.append((False, f["label"], "use one of: " + "; ".join(f["choices"])))
            else:
                out.append((True, f["label"], ""))
    return out


def private(body):
    return [what for what, pattern in PRIVATE.items() if re.search(pattern, body)]


def answer(labels, body, known=None):
    """(the text, whether the issue follows its form, the form's label)"""
    known = known or forms()
    form, leaks = which(labels, body, known), private(body)
    out = [MARK]
    if not form:
        out += ["Thank you for writing! This issue does not follow one of our forms, so what we need to help you may be missing.",
                "Open the one that fits, and send it from there or edit this issue with the same titles:",
                "\n".join(f"- [{f['name']}]({REPO}/issues/new?template={f['file']})" for f in known)]
        ok = False
    else:
        rows = check(body, form)
        ok = all(good for good, _, _ in rows) and not leaks
        inside, outside = [r[1] for r in rows if r[0]], [r for r in rows if not r[0]]
        if ok:
            out += [f"Thank you for writing! ✅ This issue follows the **{form['name']}** form.", NEXT[form["label"]]]
        else:
            out += [f"Thank you for writing! This is how the issue compares with the **{form['name']}** form."]
            if outside:
                out += ["❌ **To fix**\n\n" + "\n".join(f"- **{name}**: {how}" for _, name, how in outside)]
            if inside:
                out += ["✅ **Already right**\n\n" + "\n".join(f"- {name}" for name in inside)]
    if leaks:
        out += ["⚠️ **Private data:** the text seems to have " + ", ".join(leaks) + ". Please remove it. An edited issue still "
                "keeps its history, so change the password or key too."]
    if not ok:
        out += ["Edit the issue and this answer updates by itself."]
    return "\n\n".join([*out, "<sub>Automatic check. A person reads every issue.</sub>"]), ok, form and form["label"]


if __name__ == "__main__":
    to = Path(sys.argv[1])
    text, ok, label = answer({x.strip() for x in os.environ.get("ISSUE_LABELS", "").split(",")}, os.environ.get("ISSUE_BODY", ""))
    (to / "answer.md").write_text(text + "\n")
    (to / "result.json").write_text(json.dumps({"ok": ok, "label": label}))
    print(text)
