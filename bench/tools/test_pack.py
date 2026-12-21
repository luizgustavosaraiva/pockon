"""Unit tests for pack.py. Run: python -m unittest discover -s bench/tools"""
import os, struct, subprocess, sys, tempfile, unittest, zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pack  # noqa: E402

ELF = b"\x7fELF" + bytes(range(256)) * 4


class PackTest(unittest.TestCase):
    def test_header_layout(self):
        out = pack.pack(ELF, "agentes-chat")
        size = struct.calcsize("<IHHII32s")
        self.assertEqual(size, 48)
        magic, version, abi, length, crc, name = struct.unpack("<IHHII32s", out[:size])
        self.assertEqual(magic, 0x4C504B50)
        self.assertEqual(version, 1)
        self.assertEqual(abi, 1)
        self.assertEqual(length, len(ELF))
        self.assertEqual(crc, zlib.crc32(ELF))
        self.assertEqual(name, b"agentes-chat".ljust(32, b"\0"))
        self.assertEqual(out[size:], ELF)

    def test_magic_bytes(self):
        self.assertEqual(pack.pack(ELF, "x")[:4], b"PKPL")

    def test_rejects_non_elf(self):
        with self.assertRaises(pack.PackError):
            pack.pack(b"MZ\x90\x00" + ELF, "x")
        with self.assertRaises(pack.PackError):
            pack.pack(b"", "x")

    def test_name_limit(self):
        pack.pack(ELF, "a" * 31)  # 31 bytes is the maximum: one byte stays for the NUL
        with self.assertRaises(pack.PackError):
            pack.pack(ELF, "a" * 32)
        with self.assertRaises(pack.PackError):
            pack.pack(ELF, "é" * 16)  # 16 characters, 32 bytes in UTF-8

    def test_rejects_oversize(self):
        fits = b"\x7fELF" + bytes(pack.PARTITION - 48 - 4)
        self.assertEqual(len(pack.pack(fits, "x")), pack.PARTITION)
        with self.assertRaises(pack.PackError):
            pack.pack(fits + b"\0", "x")

    def test_cli(self):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pack.py")
        with tempfile.TemporaryDirectory() as d:
            elf, out = os.path.join(d, "p.app.elf"), os.path.join(d, "p.bin")
            with open(elf, "wb") as f:
                f.write(ELF)
            r = subprocess.run([sys.executable, script, elf, "client", out], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(out, "rb") as f:
                self.assertEqual(f.read(), pack.pack(ELF, "client"))
            with open(elf, "wb") as f:
                f.write(b"not an elf")
            r = subprocess.run([sys.executable, script, elf, "client", out], capture_output=True, text=True)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("is not an ELF", r.stderr)


if __name__ == "__main__":
    unittest.main()
