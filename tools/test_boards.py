"""The motion sensor's axes of each board. python -m unittest discover -s tools"""

import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def turn(axes):
    """The determinant of the map: 1 for a chip that was turned, -1 for one seen in a mirror, which no chip can be."""
    m = [[(1 if a > 0 else -1) if abs(a) == i + 1 else 0 for i in range(3)] for a in axes]
    return sum(m[0][i] * (m[1][(i + 1) % 3] * m[2][(i + 2) % 3] - m[1][(i + 2) % 3] * m[2][(i + 1) % 3]) for i in range(3))


class Motion(unittest.TestCase):
    def test_axes(self):
        maps = []
        for f in sorted((ROOT / "boards").glob("*/*/board.json")):
            imu = json.loads(f.read_text()).get("imu") or {}
            if imu.get("axes"):
                maps.append(imu["axes"])
                with self.subTest(f.parent.name):
                    self.assertEqual(turn(imu["axes"]), 1, "right, up and out of the glass: a turned chip, never a mirrored one")
        built = []
        for f in (ROOT / "bench/ui/main").glob("board_*.c"):
            found = re.search(r"BOARD_MOTION\[3\] = \{(.*?)\}", f.read_text())
            axes = [int(x) for x in found[1].split(",")] if found else [0]
            if any(axes):
                built.append(axes)
        self.assertEqual(sorted(built), sorted(maps), "the firmware and board.json say the same")


if __name__ == "__main__":
    unittest.main()
