#!/usr/bin/env python3
"""Says who still has to accept the Contributor License Agreement (CLA.md) in a pull request (.github/workflows/cla.yml).

  python3 tools/cla_check.py <folder>

It reads, from the folder, what GitHub's API answers: `pr.json`, `commits.json` (every commit of the pull request),
`comments.json` (every comment of the pull request) and `accepted.json` (the comments of the record, an issue where only what
the workflow wrote counts). It writes `result.json`:

  state, description   the `CLA` status of the pull request's last commit
  records              the comments to add to the record, one for each new acceptance
  answer               the comment for the pull request, "" when nobody has to be asked

People are told apart by the number of their GitHub account, which never changes, and not by the name. Nothing of the pull
request is run, and its text is only compared. No AI.

Stdlib only."""
import json, re, sys
from pathlib import Path

VERSION = 1  # of CLA.md: another number asks everyone again
SENTENCE = "I have read the CLA and I accept it"
REPO = "https://github.com/luizgustavosaraiva/pockon"
MARK = "<!-- pockon-cla -->"  # how the workflow finds its own answer again
BOT = "github-actions[bot]"
RECORD = re.compile(r"^<!-- pockon-cla-accepted v(\d+) id=(\d+) -->")


def says_yes(text):
    """The sentence and nothing else: a quote of it, or a "no" around it, is not an acceptance."""
    return " ".join(text.split()).strip(" .!\"'*_`").lower() == SENTENCE.lower()


def accepted(comments):
    """The accounts in the record. Only what the workflow itself wrote counts."""
    out = set()
    for c in comments:
        m = RECORD.match(c["body"]) if (c.get("user") or {}).get("login") == BOT else None
        if m and int(m[1]) == VERSION:
            out.add(int(m[2]))
    return out


def people(pr, commits):
    """({account number: name}, [commits with no account]): who opened it and who wrote each commit, except the owner of
    the repository. A bot is left out only on a branch of the repository, which only the maintainers can write."""
    owner, ours = pr["base"]["repo"]["owner"]["id"], (pr["head"]["repo"] or {}).get("id") == pr["base"]["repo"]["id"]
    who, unknown = {}, []
    for user, sha in [(pr["user"], None)] + [(c["author"], c["sha"]) for c in commits]:
        if not user or not user.get("id"):
            unknown.append(sha[:7] if sha else "?")
        elif user["id"] != owner and not (ours and user.get("type") == "Bot"):
            who[user["id"]] = user["login"]
    return who, unknown


def check(pr, commits, record, comments=()):
    if not commits or commits[-1]["sha"] != pr["head"]["sha"] or len(commits) != pr["commits"]:
        # Another push came meanwhile, whose own run answers, or there are more commits than the API lists (250).
        return {"state": "error", "description": "Could not read every commit. Push again, or split it.", "records": [], "answer": ""}
    who, unknown = people(pr, commits)
    done, records = accepted(record), []
    for comment in comments:  # all of them, every time: GitHub drops a run that waits when a newer one comes
        user = comment.get("user") or {}
        if user.get("id") not in who or user["id"] in done or not says_yes(comment["body"] or ""):
            continue
        done.add(user["id"])
        records.append(f"<!-- pockon-cla-accepted v{VERSION} id={user['id']} -->\n@{user['login']} accepted version {VERSION} of the "
                       f"[CLA]({REPO}/blob/main/CLA.md) on {comment['created_at'][:10]}: {comment['html_url']}")
    missing = sorted(name for number, name in who.items() if number not in done)
    if not missing and not unknown:
        words = "Everyone here accepted the CLA" if who else "Nobody here has to accept the CLA"
        answer = f"{MARK}\nThank you: everyone who wrote this pull request accepted the [CLA]({REPO}/blob/main/CLA.md)." if who else ""
        return {"state": "success", "description": words, "records": records, "answer": answer}
    lines = [MARK]
    if missing:
        names = ", ".join(f"@{m}" for m in missing)
        lines += [f"Thank you for the pull request! Before it can be merged, {names} {'has' if len(missing) == 1 else 'each have'} to accept the "
                  f"[Contributor License Agreement]({REPO}/blob/main/CLA.md), once for all contributions. You keep the copyright of your "
                  "work. You let the project publish it as open source, and the maintainer license it on other terms too, commercial ones included.",
                  "", "To accept, answer with this sentence:", "", f"> {SENTENCE}"]
    if unknown:
        lines += ["", f"These commits have an e-mail that belongs to no GitHub account, so their author cannot accept: {', '.join(unknown)}. "
                  "Add the e-mail to your account, or change the author of the commits."]
    left = ([f"{len(missing)} to accept"] if missing else []) + ([f"{len(unknown)} commits with no account"] if unknown else [])
    return {"state": "pending", "description": f"Waiting: {', '.join(left)}", "records": records, "answer": "\n".join(lines)}


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    read = lambda name: json.loads((folder / name).read_text())
    result = check(read("pr.json"), read("commits.json"), read("accepted.json"), read("comments.json"))
    (folder / "result.json").write_text(json.dumps(result))
    print(result["state"], "-", result["description"])
