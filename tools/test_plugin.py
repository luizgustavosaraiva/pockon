"""tools/plugin.py: what it refuses to build, the package it writes, and where it puts one in the plugin area."""
import json, shutil, struct, sys, tempfile, unittest, zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import plugin  # noqa: E402

DICE = plugin.ROOT / "plugins/dice"


def package(name, size=4000, version="1.0.0", chip="host"):
    return plugin.pack({"id": name, "version": version, "name": name}, chip, [(plugin.CODE, "", b"x" * size)])


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.folder = self.tmp / "dice"
        shutil.copytree(DICE, self.folder, ignore=shutil.ignore_patterns("build"))

    def refused(self, words):
        with self.assertRaisesRegex(plugin.Refused, words):
            plugin.build(self.folder, "host")

    def change(self, name, **values):
        f = self.folder / name
        data = {**json.loads(f.read_text()), **values}
        f.write_text(json.dumps({k: v for k, v in data.items() if v is not None}))

    def test_a_package_reads_back(self):
        (self.folder / "assets").mkdir()
        (self.folder / "assets/a.bin").write_bytes(b"12345")
        data = plugin.build(self.folder, "host").read_bytes()
        self.assertEqual(plugin.read_head(data), ("dice", "1.0.0", len(data)))
        head = list(struct.unpack(plugin.HEAD, data[:96]))
        crc, head[4] = head[4], 0
        table = data[96:96 + 44 * head[2]]
        self.assertEqual(crc, zlib.crc32(struct.pack(plugin.HEAD, *head) + table))
        parts = [struct.unpack_from(plugin.PART, table, i * 44) for i in range(head[2])]
        self.assertEqual([p[0] for p in parts], [plugin.CODE, plugin.TEXT, plugin.TEXT, plugin.ICON, plugin.ASSET])
        for _, _, at, size, part_crc in parts:
            self.assertEqual((at % 16, zlib.crc32(data[at:at + size])), (0, part_crc))
        self.assertEqual(data[parts[4][2]:][:5], b"12345")

    def test_refuses(self):
        self.change("manifest.json", id="Dice!")
        self.refused("id")
        self.change("manifest.json", id="dice", version="1")
        self.refused("version")
        self.change("manifest.json", version="1.0.0", ram_kb=99999)
        self.refused("ram_kb")
        self.change("manifest.json", ram_kb=0, colour=1)
        self.refused("colour")
        self.change("manifest.json", colour=None)
        self.change("translations/pt-BR.json", roll=None)
        self.refused("roll")
        self.change("translations/pt-BR.json", roll=" ")
        self.refused("empty")
        self.change("translations/pt-BR.json", roll="Jogar")
        (self.folder / "icon.txt").write_text("....")
        self.refused("icon")


class Install(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.area = plugin.Folder(tmp.name)
        self.addCleanup(self.area.close)

    def have(self):
        return [(at // plugin.STEP, name, version) for at, name, version, _ in plugin.installed(self.area)]

    def test_places(self):
        plugin.install(self.area, package("a"))
        plugin.install(self.area, package("b", 70000))  # two steps
        plugin.install(self.area, package("c"))
        self.assertEqual(self.have(), [(0, "a", "1.0.0"), (1, "b", "1.0.0"), (3, "c", "1.0.0")])
        plugin.install(self.area, package("a", version="1.1.0"))  # next to the old one, which leaves after
        self.assertEqual(self.have(), [(1, "b", "1.0.0"), (3, "c", "1.0.0"), (4, "a", "1.1.0")])
        plugin.install(self.area, package("d"))  # in the room it left
        self.assertEqual(self.have()[0], (0, "d", "1.0.0"))

    def test_refuses(self):
        for data, words in (b"nothing", "package"), (package("a", chip="esp32s3"), "chip"), (package("a", 0x6E0000), "room|package"):
            with self.assertRaisesRegex(plugin.Refused, words):
                plugin.install(self.area, data)
        for i in range(8):
            plugin.install(self.area, package(f"p{i}"))
        with self.assertRaisesRegex(plugin.Refused, "8 plugins"):
            plugin.install(self.area, package("p8"))
        plugin.install(self.area, package("p0", version="2.0.0"))  # an update is always taken
        self.assertEqual(len(self.have()), 8)


if __name__ == "__main__":
    unittest.main()
