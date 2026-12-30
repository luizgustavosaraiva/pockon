"""The check of a new issue against its form (tools/issue_check.py)."""
import re, unittest

import issue_check as c


def filled(form, **other):
    """The text GitHub writes for a form that was filled in."""
    out = []
    for f in form["fields"]:
        if f["label"] in other:
            text = other[f["label"]]
        elif f["kind"] == "checkboxes":
            text = "\n".join(f"- [x] {b}" for b, _ in f["boxes"])
        else:
            text = f["choices"][0] if f["choices"] else "Something a person wrote"
        out.append(f"### {f['label']}\n\n{text}\n")
    return "\n".join(out)


class IssueCheck(unittest.TestCase):
    def setUp(self):
        self.forms = c.forms()
        self.by = {f["label"]: f for f in self.forms}

    def test_it_reads_every_field_of_every_form(self):
        self.assertEqual(set(self.by), set(c.NEXT))
        for f in self.forms:
            text = (c.FOLDER / f["file"]).read_text()
            self.assertEqual(len(f["fields"]), len(re.findall(r"^    id: ", text, re.M)), f["file"])
            must = sum(x["required"] for x in f["fields"]) + sum(r for x in f["fields"] for _, r in x["boxes"])
            self.assertEqual(must, len(re.findall(r"required: true", text)), f["file"])
            for x in f["fields"]:
                self.assertEqual(x["kind"] == "dropdown", bool(x["choices"]), x["label"])
                self.assertEqual(x["kind"] == "checkboxes", bool(x["boxes"]), x["label"])

    def test_a_filled_form_passes(self):
        for f in self.forms:
            text, ok, label = c.answer({f["label"]}, filled(f))
            self.assertTrue(ok, text)
            self.assertEqual(label, f["label"])
            self.assertIn("✅", text)

    def test_it_says_what_is_right_and_what_is_not(self):
        f = self.by["bug"]
        body = filled(f, **{"Steps to reproduce": "1. ...\n2. ...", "Version": "_No response_", "Board": "a toaster"})
        text, ok, _ = c.answer({"bug"}, body)
        self.assertFalse(ok)
        fix, right = text.split("✅")
        for name in ("Steps to reproduce", "Version", "Board"):
            self.assertIn(f"**{name}**", fix)
            self.assertNotIn(f"- {name}\n", right)
        self.assertIn("- What happened\n", right)
        self.assertNotIn("toaster", text)

    def test_an_empty_box_that_must_be_ticked(self):
        f = self.by["translation"]
        text, ok, _ = c.answer({"translation"}, filled(f).replace("[x] I read", "[ ] I read"))
        self.assertFalse(ok)
        self.assertIn("**I read CONTRIBUTING.**", text)

    def test_an_optional_answer_is_not_asked_for(self):
        self.assertTrue(c.answer({"bug"}, filled(self.by["bug"], Logs="_No response_"))[1])

    def test_without_the_label_the_titles_tell_the_form(self):
        self.assertEqual(c.answer(set(), filled(self.by["enhancement"]))[1:], (True, "enhancement"))

    def test_free_text_gets_the_list_of_forms(self):
        for body in ("", "Hi! I'd like to add French.\n\n- `fr.json`"):
            text, ok, label = c.answer(set(), body)
            self.assertEqual((ok, label), (False, None))
            for f in self.forms:
                self.assertIn(f"template={f['file']}", text)

    def test_private_data_is_pointed_out_and_never_repeated(self):
        key = "sk-" + "a1b2c3d4" * 4
        for secret, what in ((key, "a key"), ("password: hunter22", "a password"), ("http://192.168.0.7:8080", "a local IP"),
                             ("ana@mail.com", "an e-mail")):
            text, ok, _ = c.answer({"bug"}, filled(self.by["bug"], Logs=f"boot {secret}"))
            self.assertFalse(ok)
            self.assertIn(what, text)
            self.assertNotIn(secret, text)
        self.assertEqual(c.private("version 1.10.4, password: ***, psk: <hidden>, me@example.com, 203.0.113.9"), [])

    def test_the_text_of_the_issue_never_comes_back(self):
        evil = "@everyone [click](https://evil.example) <img src=x> ::set-output"
        body = filled(self.by["bug"], **{"Board": evil}) + f"\n### {evil}\n\n{evil}"
        for labels in ({"bug"}, set()):
            text = c.answer(labels, body)[0]
            self.assertNotIn("evil", text)
            self.assertNotIn("@everyone", text)


if __name__ == "__main__":
    unittest.main()
