"""The firmware's memory rules that can be read in the code (docs/memory.md). python -m unittest discover -s tools"""

import pathlib
import re
import unittest

MAIN = pathlib.Path(__file__).resolve().parent.parent / "bench/ui/main"
# Tasks whose stack may take internal RAM: the one that writes to the flash, the debug builds' console,
# and the one that hands the picture to the panel, for every picture.
INTERNAL = {"flash", "console", "panel"}
# What writes to the flash, or maps it to read: only inside a function that flash_do() runs, whose name ends in _now, or
# that the screen's task runs at the start.
WRITES = r"\b(nvs_set_\w+|nvs_erase_\w+|nvs_commit|esp_partition_write|esp_partition_erase_range|esp_ota_(?!get_app)\w+)\("
SCREEN = {"save_setting", "load"}


class Memory(unittest.TestCase):
    def test_stacks(self):
        made = {}
        for f in sorted(MAIN.glob("*.c")):
            for caps, name in re.findall(r"xTaskCreate\w*?(WithCaps)?\(\s*\w+,\s*\"([^\"]+)\"", f.read_text()):
                made[name] = bool(caps)
        self.assertIn("flash", made)
        for name, caps in made.items():
            with self.subTest(name):
                self.assertEqual(caps, name not in INTERNAL, "a task's stack goes to the PSRAM (xTaskCreatePinnedToCoreWithCaps)")

    def test_flash_writes(self):
        for f in sorted(MAIN.glob("*.c")):
            inside = None
            for n, line in enumerate(f.read_text().splitlines(), 1):
                if found := re.match(r"(?:static )?[\w\s*]*?\b(\w+)\([^;]*\)\s*\{", line):
                    inside = found[1]
                if re.search(WRITES, line) and not line.lstrip().startswith("//"):
                    with self.subTest(f"{f.name}:{n}"):
                        self.assertTrue(inside in SCREEN or (inside or "").endswith("_now"), f"{inside}: write through flash_do()")


if __name__ == "__main__":
    unittest.main()
