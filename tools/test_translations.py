"""The core's texts in a language that is not whole yet (tools/translations.py)."""
import unittest

import translations as t


class Community(unittest.TestCase):
    def setUp(self):
        self.before = t.LANGUAGES
        t.LANGUAGES = [*t.LANGUAGES, "fr"]
        self.texts = {n: {"hi": "Hello {name}", "bye": "Bye"} for n in t.WHOLE} | {"fr": {"hi": "Bonjour {name}"}}

    def tearDown(self):
        t.LANGUAGES = self.before

    def test_what_it_does_not_have_is_in_english(self):
        ids, table = t.generate(self.texts)
        self.assertIn("PK_LANG_FR", ids)
        french = table.split("[PK_LANG_FR]")[1]
        self.assertIn('[TX_HI] = "Bonjour \\001"', french)
        self.assertIn('[TX_BYE] = "Bye"', french)

    def test_only_the_whole_ones_must_have_every_text(self):
        missing = lambda: [w for w in t.compare(self.texts) if "missing" in w]
        self.assertEqual(missing(), [])
        del self.texts["pt-BR"]["bye"]
        self.assertEqual(missing(), ['pt-BR.json: "bye" is missing'])

    def test_every_language_has_its_own_name(self):
        self.texts["en"]["language.name"] = "English"
        self.texts["pt-BR"]["language.name"] = "Português"
        self.assertIn('fr.json: "language.name" is missing', t.compare(self.texts))

    def test_what_it_has_is_checked_like_the_others(self):
        self.texts["fr"] = {"hi": "Bonjour", "bye": " ", "more": "x"}
        wrong = "\n".join(t.compare(self.texts))
        for said in ("placeholders", '"bye" is empty', '"more" is not in en.json'):
            self.assertIn(said, wrong)


if __name__ == "__main__":
    unittest.main()
