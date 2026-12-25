"""The setup page as the gadget serves it (pack_page.py)."""
import gzip, json, pathlib, re, unittest

import pack_page

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = (ROOT / "gadget/web/setup.html").read_text()


class PackPage(unittest.TestCase):
    def test_every_language_the_firmware_has(self):
        codes = re.findall(r'"([^"]+)"', re.search(r"pk_language_codes\[PK_LANGS\] = \{(.*)\}", (ROOT / "gadget/src/text_table.c").read_text())[1])
        cmake = (ROOT / "bench/ui/main/CMakeLists.txt").read_text()
        self.assertEqual(re.search(r"foreach\(language (.*)\)", cmake)[1].split(), codes)
        for code in codes:
            page = gzip.decompress(pack_page.pack(PAGE, code)).decode()
            self.assertIn(f'lang="{code}"', page.split("<head>")[0])
            texts = json.loads(re.search(r"^const TEXTS = (\{.*\});$", page, re.M)[1])
            self.assertEqual(list(texts), [code])
            used = set(re.findall(r'data-t="(\w+)"|\bt\("(\w+)"', page))
            self.assertFalse({a or b for a, b in used} - set(texts[code]))

    def test_small_enough_to_come_at_once(self):
        self.assertLess(len(pack_page.pack(PAGE, "pt-BR")), 10_000)

    def test_a_language_it_does_not_have(self):
        with self.assertRaises(SystemExit):
            pack_page.pack(PAGE, "xx")


if __name__ == "__main__":
    unittest.main()
