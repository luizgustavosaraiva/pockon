"""Who has to accept the CLA in a pull request (tools/cla_check.py)."""
import re, unittest
from pathlib import Path

import cla_check as c

OWNER, ANA, BIA = ({"id": 1, "login": "owner", "type": "User"}, {"id": 2, "login": "ana", "type": "User"}, {"id": 3, "login": "bia", "type": "User"})
ROBOT = {"id": 9, "login": "dependabot[bot]", "type": "Bot"}


def pull(user, authors, fork=True):
    commits = [{"sha": f"{i:040d}", "author": a} for i, a in enumerate(authors, 1)]
    return {"user": user, "commits": len(commits), "head": {"sha": commits[-1]["sha"], "repo": {"id": 77 if fork else 5}},
            "base": {"repo": {"id": 5, "owner": OWNER}}}, commits


def said(user, body):
    return {"user": user, "body": body, "created_at": "2027-01-02T10:00:00Z", "html_url": "https://example.com/1"}


def record(number, version=c.VERSION, by=c.BOT):
    return {"user": {"login": by}, "body": f"<!-- pockon-cla-accepted v{version} id={number} -->\n@x accepted"}


class Cla(unittest.TestCase):
    def test_asks_who_opened_it_and_who_wrote_it(self):
        r = c.check(*pull(ANA, [ANA, BIA]), [])
        self.assertEqual((r["state"], r["records"]), ("pending", []))
        self.assertIn("@ana, @bia each have to accept", r["answer"])
        self.assertIn(c.SENTENCE, r["answer"])

    def test_the_owner_and_the_bots_of_the_repository_are_not_asked(self):
        for user, fork in ((OWNER, False), (ROBOT, False)):
            r = c.check(*pull(user, [user], fork), [])
            self.assertEqual((r["state"], r["answer"]), ("success", ""))
        self.assertEqual(c.check(*pull(ROBOT, [ROBOT]), [])["state"], "pending")  # from a fork, anyone may be behind it

    def test_the_owner_s_name_on_a_commit_does_not_free_who_opened_it(self):
        self.assertIn("@ana has to accept", c.check(*pull(ANA, [OWNER]), [])["answer"])

    def test_a_fork_that_was_erased(self):
        pr, commits = pull(ROBOT, [ROBOT])
        pr["head"]["repo"] = None
        self.assertEqual(c.check(pr, commits, [])["state"], "pending")

    def test_accepting(self):
        r = c.check(*pull(ANA, [ANA]), [], [said(ANA, " i have read the CLA\nand I accept it. ")])
        self.assertEqual(r["state"], "success")
        self.assertEqual(c.accepted([{"user": {"login": c.BOT}, "body": r["records"][0]}]), {2})
        self.assertIn("https://example.com/1", r["records"][0])

    def test_only_who_has_to_accept_accepts_for_themselves(self):
        r = c.check(*pull(ANA, [ANA]), [], [said(BIA, c.SENTENCE)])
        self.assertEqual((r["state"], r["records"]), ("pending", []))
        r = c.check(*pull(ANA, [ANA, BIA]), [], [said(BIA, c.SENTENCE)])
        self.assertEqual(r["state"], "pending")
        self.assertIn("id=3", r["records"][0])
        self.assertIn("@ana has to accept", r["answer"])

    def test_every_comment_is_read_each_time(self):
        talk = [said(ANA, "hello"), said(ANA, c.SENTENCE), {"user": None, "body": c.SENTENCE}, said(ANA, c.SENTENCE), said(BIA, c.SENTENCE), said(BIA, "thanks")]
        r = c.check(*pull(ANA, [ANA, BIA]), [], talk)
        self.assertEqual((r["state"], len(r["records"])), ("success", 2))  # each one once

    def test_other_words_are_not_an_acceptance(self):
        for text in ("yes", f"I will not say '{c.SENTENCE}'", f"> {c.SENTENCE}", f"{c.SENTENCE}, except section 3", "I have read the CLA", ""):
            self.assertEqual(c.check(*pull(ANA, [ANA]), [], [said(ANA, text)])["state"], "pending", text)

    def test_the_record(self):
        self.assertEqual(c.check(*pull(ANA, [ANA]), [record(2)])["state"], "success")
        self.assertEqual(c.check(*pull(ANA, [ANA]), [record(2)], [said(ANA, c.SENTENCE)])["records"], [])  # once is enough
        for other in (record(3), record(2, c.VERSION + 1), record(2, by="ana"), {"user": None, "body": record(2)["body"]},
                      {"user": {"login": c.BOT}, "body": "> " + record(2)["body"]}):
            self.assertEqual(c.check(*pull(ANA, [ANA]), [other])["state"], "pending", other)

    def test_a_commit_with_no_account(self):
        for nobody in (None, {}):
            r = c.check(*pull(ANA, [nobody, ANA]), [record(2)])
            self.assertEqual(r["state"], "pending")
            self.assertIn("0000000", r["answer"])
            self.assertNotIn("To accept", r["answer"])

    def test_what_could_not_be_read_whole_never_passes(self):
        pr, commits = pull(ANA, [ANA, ANA])
        self.assertEqual(c.check(pr, commits[:1], [record(2)])["state"], "error")
        self.assertEqual(c.check(pr, [], [record(2)])["state"], "error")
        self.assertEqual(c.check({**pr, "commits": 300}, commits, [record(2)])["state"], "error")

    def test_the_agreement_the_check_and_the_workflow_say_the_same(self):
        root = Path(__file__).resolve().parent.parent
        for name, words in (("CLA.md", "Version"), ("CLA.pt-BR.md", "Versão")):
            text = (root / name).read_text()
            self.assertIn(f"\n> {c.SENTENCE}\n", text)
            self.assertRegex(text, rf"(?m)^{words} {c.VERSION}\b")
        self.assertIn(c.SENTENCE, (root / ".github/workflows/cla.yml").read_text())
        for r in (c.check(*pull(ANA, [ANA] * 200), []), c.check(*pull(ANA, [None] * 200), [])):
            self.assertLessEqual(len(r["description"]), 140)  # GitHub's limit


if __name__ == "__main__":
    unittest.main()
