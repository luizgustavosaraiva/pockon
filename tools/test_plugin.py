"""tools/plugin.py: what it refuses to build, the package it writes, and where it puts one in the plugin area."""
import contextlib, io, json, shutil, struct, subprocess, sys, tempfile, unittest, zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import plugin  # noqa: E402

DICE = plugin.ROOT / "plugins/dice"


def package(name, size=3000, version="1.0.0", chip="host"):
    return plugin.pack({"id": name, "version": version, "name": name, "author": "Test"}, chip, [(plugin.CODE, "", b"x" * size)])


class Folder:
    """A copy of the dice plugin to change."""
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


class Build(Folder, unittest.TestCase):
    def test_a_script_goes_as_it_is_for_every_chip(self):
        (self.folder / "main.lua").write_text("function draw() end\n")
        out = plugin.build(self.folder, "esp32s3")
        self.assertEqual(out.name, "dice-any.pockon")
        data = plugin.split(out.read_bytes())[0]
        self.assertEqual(struct.unpack(plugin.HEAD, data[:128])[7], plugin.CHIPS["any"])
        self.assertIn(b"function draw() end\n", data)

    def test_a_package_reads_back(self):
        (self.folder / "assets").mkdir()
        (self.folder / "assets/a.bin").write_bytes(b"12345")
        data = plugin.split(plugin.build(self.folder, "host").read_bytes())[0]
        self.assertEqual(plugin.read_head(data), ("dice", json.loads((DICE / "manifest.json").read_text())["version"], len(data)))
        head = list(struct.unpack(plugin.HEAD, data[:128]))
        crc, head[4] = head[4], 0
        table = data[128:128 + 44 * head[2]]
        self.assertEqual(crc, zlib.crc32(struct.pack(plugin.HEAD, *head) + table))
        parts = [struct.unpack_from(plugin.PART, table, i * 44) for i in range(head[2])]
        self.assertEqual([p[0] for p in parts], [plugin.CODE, plugin.TEXT, plugin.TEXT, plugin.ICON, plugin.ASSET])
        for _, _, at, size, part_crc in parts:
            self.assertEqual((at % 16, zlib.crc32(data[at:at + size])), (0, part_crc))
        self.assertEqual(data[parts[4][2]:][:5], b"12345")

    def test_the_icon_is_a_picture(self):
        shutil.copy(self.folder / "icon.txt", self.tmp)
        (self.folder / "icon.txt").unlink()
        red, blue = [(255, 0, 0, 255)], [(0, 0, 255, 255)]
        png = self.folder / "icon.png"
        png.write_bytes(plugin.write_png(256, (red * 128 + blue * 128) * 256))
        data = plugin.build(self.folder, "host").read_bytes()
        count = struct.unpack_from(plugin.HEAD, data)[2]
        rows = [struct.unpack_from(plugin.PART, data, 128 + i * 44) for i in range(count)]
        parts = {p[1].rstrip(b"\0"): data[p[2]:p[2] + p[3]] for p in rows if p[0] == plugin.PICTURE}
        gadget = parts[b"gadget"]
        self.assertEqual(struct.unpack_from("<4H", gadget), (128, 128, 0xF800, 0xF800))
        self.assertEqual((len(gadget), struct.unpack_from("<H", gadget, 4 + 2 * 127)), (4 + 2 * 128 * 128, (0x001F,)))
        self.assertEqual(plugin.read_png(parts[b"png"])[0], 128)
        for bad in (b"not a picture", plugin.write_png(64, red * 64 * 64)):
            png.write_bytes(bad)
            self.refused("icon")

    def test_sounds(self):
        (self.folder / "assets").mkdir()

        def wav(rate, samples, channels=1):
            body = bytes(2 * channels * samples)
            (self.folder / "assets/a.wav").write_bytes(
                b"RIFF" + struct.pack("<I", 36 + len(body)) + b"WAVEfmt "
                + struct.pack("<IHHIIHH", 16, 1, channels, rate, rate * 2 * channels, 2 * channels, 16)
                + b"data" + struct.pack("<I", len(body)) + body)
        wav(24000, 2400)
        plugin.build(self.folder, "host")
        for rate, samples, channels, says in ((44100, 2400, 1, "24000"), (24000, 2400, 2, "mono"), (24000, 6 * 24000, 1, "5 seconds")):
            wav(rate, samples, channels)
            self.refused(says)

    def test_permissions(self):
        self.change("manifest.json", permissions=["motion:read", "home:replace"])
        data = plugin.build(self.folder, "host").read_bytes()
        head = struct.unpack_from(plugin.HEAD, data)
        parts = [struct.unpack_from(plugin.PART, data, 128 + i * 44) for i in range(head[2])]
        self.assertEqual([p[1].rstrip(b"\0") for p in parts if p[0] == plugin.PERMISSION], [b"motion:read", b"home:replace"])
        self.change("manifest.json", permissions=["teleport:use"])
        self.refused("teleport")
        self.change("manifest.json", permissions=["motion:read", "motion:read"])
        self.refused("once")
        self.change("manifest.json", permissions=[], author=None)
        self.refused("author")

    def test_no_head_inside(self):
        (self.folder / "assets").mkdir()
        (self.folder / "assets/a.bin").write_bytes(struct.pack("<I", plugin.MAGIC) * 4096)
        self.refused("looks like a package")

    def test_schema_and_core_list_the_same_permissions(self):
        schema = json.loads((plugin.ROOT / "schemas/manifest.schema.json").read_text())
        self.assertEqual(schema["properties"]["permissions"]["items"]["enum"], plugin.permissions())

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
        french = self.folder / "translations/fr.json"
        french.write_text(json.dumps({"rolls": "Lancer"}))
        self.refused("rolls")
        french.rename(self.folder / "translations/french.json")
        self.refused("french")
        (self.folder / "translations/french.json").unlink()
        (self.folder / "icon.txt").write_text("....")
        self.refused("icon")

    def test_another_language_may_miss_texts(self):
        (self.folder / "translations/fr.json").write_text(json.dumps({"roll": "Lancer"}))
        words = plugin.texts(self.folder)
        self.assertEqual(list(words), ["en", "pt-BR", "fr"])
        self.assertEqual(words["fr"], {"roll": "Lancer"})  # the gadget says the rest in English (plugins.c, say)

    def test_connect(self):
        good = {"server": "https://example.com", "path": "/api/pockon", "scopes": ["pockon"], "own_server": True, "hosted": "https://{name}.pro.example.com"}
        self.change("manifest.json", permissions=["messages:send"], connect=good)
        self.assertEqual(plugin.read_manifest(self.folder)["connect"], good)
        for bad in ({"server": "example.com"}, {"server": "https://example.com/a"}, {"path": "api"}, {"scopes": "pockon"},
                    {"scopes": ["a b"]}, {"own_server": 1}, {"own_server": False}, {"hosted": "https://pro.example.com"}, {"hosted": "http://{name}.example.com"},
                    {"hosted": "https://{name}.example.com/a"}, {"secret": "x"}):
            self.change("manifest.json", connect={**good, **bad})
            self.refused("connect")
        self.change("manifest.json", permissions=["notices:show"], connect=good)
        self.refused("messages:send")

    def test_pair(self):
        good = {"server": "https://example.com", "pair": {"hosts": ["https://*.relay.example.com", "https://b.example.com"]}}
        self.change("manifest.json", permissions=["messages:send"], connect=good)
        self.assertEqual(plugin.read_manifest(self.folder)["connect"], good)
        for bad in ([], {"hosts": "x"}, {"hosts": ["https://*"]}, {"hosts": ["https://*.com"]}, {"hosts": ["http://a.example.com"]}, {"hosts": ["https://a.example.com/x"]}, {"hosts": [good["server"]] * 5}, {"more": 1}):
            self.change("manifest.json", connect={**good, "pair": bad})
            self.refused("pair")

    def test_shows_where_each_kind_of_login_goes(self):
        for login, address in (({"path": "/api"}, "https://a.com/api"), ({"code": {"path": "/pair"}}, "https://a.com/pair"), ({}, "https://a.com")):
            data = plugin.pack({"id": "x", "version": "1.0.0", "name": "x", "author": "Test"}, "host",
                               [(plugin.CODE, "", b"x"), (plugin.CONNECT, "", json.dumps({"server": "https://a.com", **login}).encode())])
            with contextlib.redirect_stdout(io.StringIO()) as out:
                plugin.show(data)
            self.assertIn(f"connects to: {address}\n", out.getvalue())


class Shop(Folder, unittest.TestCase):
    """What only the store shows (store/), after the gadget's part."""
    def setUp(self):
        super().setUp()
        shutil.rmtree(self.folder / "store", ignore_errors=True)
        (self.folder / "store").mkdir()
        self.change("manifest.json", store={"category": "games"})
        for lang in plugin.LANGUAGES:
            self.words(lang)
        self.picture("banner", 1200, 500)
        self.picture("round-1", 466, 466)

    def words(self, lang, **more):
        (self.folder / f"store/{lang}.json").write_text(json.dumps({"tagline": "Roll", "about": "Dice to roll.", "does": ["Rolls"], **more}))

    def picture(self, name, w, h):
        """Only its first bytes are looked at."""
        (self.folder / f"store/{name}.png").write_bytes(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + struct.pack(">II", w, h) + b"\x08\2\0\0\0")

    def test_the_gadget_s_part_is_the_same_without_it(self):
        gadget, more = plugin.split(plugin.build(self.folder, "host").read_bytes())
        self.assertEqual(plugin.read_head(gadget)[2], len(gadget))
        head = struct.unpack_from(plugin.SHOP, more)
        self.assertEqual((head[0], head[3], head[5]), (plugin.SHOP_MAGIC, len(more), plugin.content(gadget)))
        rows = [struct.unpack_from(plugin.PART, more, 64 + i * 44) for i in range(head[2])]
        self.assertEqual([(r[0], r[1].rstrip(b"\0")) for r in rows], [(1, b""), (2, b"en"), (2, b"pt-BR"), (3, b"banner"), (3, b"round-1")])
        self.assertTrue(all(zlib.crc32(more[r[2]:r[2] + r[3]]) == r[4] for r in rows))
        shutil.rmtree(self.folder / "store")
        self.change("manifest.json", store=None)
        self.assertEqual(plugin.build(self.folder, "host").read_bytes(), gadget)

    def test_only_the_gadget_s_part_is_installed(self):
        data = plugin.build(self.folder, "host").read_bytes()
        state = self.tmp / "state"
        state.mkdir()
        area = plugin.Folder(state)
        self.addCleanup(area.close)
        plugin.install(area, data)
        gadget = plugin.split(data)[0]
        self.assertEqual(area.read(0, len(gadget)), gadget)
        self.assertNotIn(b"PKSH", area.read(0, len(data) + 4096))

    def test_both_parts_are_signed(self):
        key, public = new_key(self.tmp)
        data = plugin.build(self.folder, "host", key=key).read_bytes()
        gadget, more = plugin.split(data)
        self.assertTrue(plugin.signed(data, public))
        self.assertTrue(plugin.signed(gadget, public))
        self.assertTrue(plugin.signed(plugin.sign(data, key), public))
        self.assertFalse(plugin.signed(gadget + more[:200] + bytes([more[200] ^ 1]) + more[201:], public))
        self.words("en", tagline="Other")
        other = plugin.build(self.folder, "host", key=key).read_bytes()
        self.assertTrue(plugin.signed(gadget + plugin.split(other)[1], public))  # the same gadget's part
        self.change("manifest.json", version="9.9.9")
        self.assertFalse(plugin.signed(gadget + plugin.split(plugin.build(self.folder, "host", key=key).read_bytes())[1], public))

    def test_what_the_store_refuses(self):
        self.words("en", tagline="x" * 49)
        self.refused("up to 48 letters")
        self.words("en", does=["x"] * 9)
        self.refused("up to 8 lines")
        self.words("en", needs=["one"])
        self.refused("same texts")
        for steps in ([], [{"more": "x"}], [{"do": "x" * 81}], [{"do": "x", "link": "y"}], [{"do": "x"}] * 6, "x"):
            self.words("en", steps=steps)
            self.refused("up to 5 steps")
        self.words("en", headline="Big")
        self.refused("go together")
        self.words("en")
        self.picture("banner", 100, 100)
        self.refused("1200 x 500")
        self.picture("banner", 1200, 500)
        self.picture("round-2", 466, 240)
        self.refused("square of 240 to 800")
        (self.folder / "store/round-2.png").rename(self.folder / "store/other.png")
        self.refused("it takes")
        (self.folder / "store/other.png").unlink()
        self.change("manifest.json", store={"category": "cars"})
        self.refused("category")
        self.change("manifest.json", store=None)
        self.refused('no "store"')

    def test_schema_and_tool_agree(self):
        schema = json.loads((plugin.ROOT / "schemas/manifest.schema.json").read_text())
        self.assertEqual(schema["properties"]["store"]["properties"]["category"]["enum"], plugin.CATEGORIES)
        words = json.loads((plugin.ROOT / "schemas/store.schema.json").read_text())["properties"]
        self.assertEqual({k: v["maxLength"] for k, v in words.items() if "maxLength" in v}, plugin.SHOP_WORDS)
        self.assertEqual({k: v["maxItems"] for k, v in words.items() if "maxItems" in v and k != "steps"}, plugin.SHOP_LISTS)
        self.assertEqual(words["steps"]["maxItems"], 5)


def new_key(folder):
    key = f"{folder}/k.pem"
    run = lambda *a: subprocess.run(["openssl", *a], check=True, capture_output=True).stdout
    run("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", key)
    return key, run("ec", "-in", key, "-pubout", "-outform", "DER")[-64:]


class Sign(unittest.TestCase):
    def test_the_project_s(self):
        data = (plugin.ROOT / "gadget/tests/signed.pockon").read_bytes()
        self.assertTrue(plugin.signed(data))
        self.assertFalse(plugin.signed(data[:300] + bytes([data[300] ^ 1]) + data[301:]))
        self.assertFalse(plugin.signed(package("a")))

    def test_another_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            key, public = new_key(tmp)
            for size in range(100, 140):  # r and s come in every length
                data = plugin.sign(package("a", size), key)
                self.assertTrue(plugin.signed(data, public))
                self.assertFalse(plugin.signed(data))
            self.assertTrue(plugin.signed(plugin.sign(data, key), public))  # again: the one before is replaced
            self.assertEqual(plugin.read_head(data), ("a", "1.0.0", len(data)))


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
        plugin.install(self.area, package("b", 5000))  # two steps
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
        for i in range(40):  # as many as fit
            plugin.install(self.area, package(f"p{i}"))
        self.assertEqual(len(self.have()), 40)
        with self.assertRaisesRegex(plugin.Refused, "KB are free"):
            plugin.install(self.area, package("big", 0x6E0000 - 39 * plugin.STEP))
        self.assertEqual(len(self.have()), 40)

    def test_one_that_takes_it_all(self):
        big = 0x6E0000 - 2 * plugin.STEP
        plugin.install(self.area, package("a", big))
        plugin.install(self.area, package("a", big, version="2.0.0"))  # the one before leaves first
        self.assertEqual(self.have(), [(0, "a", "2.0.0")])



class Addresses(unittest.TestCase):
    """An address past the end of a section would be put in a wrong place by the gadget's loader."""

    def elf(self, value):
        # A section of 16 bytes at 0x100, whose first word is the address to fix, and its table of what to fix.
        body, table = struct.pack("<4I", value, 0, 0, 0), struct.pack("<IIi", 0x100, 5, 0)
        head = bytearray(52)
        struct.pack_into("<I", head, 32, 80), struct.pack_into("<HH", head, 46, 40, 3)
        section = lambda kind, flags, at, offset, size: struct.pack("<10I", 0, kind, flags, at, offset, size, 0, 0, 4, 0)
        return bytes(head) + body + table + section(0, 0, 0, 0, 0) + section(1, 3, 0x100, 52, 16) + section(4, 2, 0x20, 68, 12)

    def test_inside_and_past_the_end(self):
        self.assertEqual(plugin.stray_addresses(self.elf(0x10C)), [])
        self.assertEqual(plugin.stray_addresses(self.elf(0x110)), [0x110])

    def test_there_is_room_after_each_section(self):
        for name in (".rodata", ".data.rel.ro", ".data", ".bss"):
            self.assertIn(f'"{name}.zz_last"', plugin.ROOM_AFTER)


if __name__ == "__main__":
    unittest.main()
