"""The first answer to a new issue: every form has one, and each form's label is the one the answer looks for."""
import re, unittest
from pathlib import Path

import issue_reply

FOLDER = Path(__file__).resolve().parent.parent / ".github/ISSUE_TEMPLATE"


class IssueReply(unittest.TestCase):
    def test_every_form_has_an_answer(self):
        forms = {f.name for f in FOLDER.glob("*.yml")} - {"config.yml"}
        self.assertEqual(forms, {file for file, _, _ in issue_reply.FORMS.values()})

    def test_the_label_and_the_name_are_the_ones_in_the_form(self):
        for label, (file, name, _) in issue_reply.FORMS.items():
            text = (FOLDER / file).read_text()
            self.assertEqual(re.search(r"^name: (.+)$", text, re.M)[1], name)
            self.assertEqual(re.search(r'^labels: \["(.+)"\]$', text, re.M)[1], label)

    def test_a_form_gets_its_own_answer(self):
        self.assertIn("languages.md", issue_reply.reply({"translation"}))
        self.assertNotIn("without one of our forms", issue_reply.reply({"bug"}))

    def test_without_a_form_it_lists_them_all(self):
        for labels in (set(), {""}, {"question"}):
            said = issue_reply.reply(labels)
            for file, _, _ in issue_reply.FORMS.values():
                self.assertIn(f"template={file}", said)


if __name__ == "__main__":
    unittest.main()
