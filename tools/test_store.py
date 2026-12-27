"""The store's files (tools/store.py): what is new is signed, what is published never changes."""
import hashlib, json, subprocess, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

import plugin, store


class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.out, self.have, self.key = root / "out", root / "have", str(root / "key.pem")
        self.out.mkdir(), self.have.mkdir()
        subprocess.run(["openssl", "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", self.key], check=True)
        der = subprocess.run(["openssl", "ec", "-in", self.key, "-pubout", "-outform", "DER"], check=True, capture_output=True).stdout
        p = patch.object(plugin, "project_key", lambda: der[-64:])
        p.start(), self.addCleanup(p.stop)

    def make(self, version, code):
        m = {"id": "try", "version": version, "name": "Try", "author": "Someone"}
        (self.out / f"try-{version}.pockon").write_bytes(plugin.pack(m, "esp32s3", [(plugin.CODE, "", code)]))

    def test_any_version_goes_in(self):
        built = []
        for id_, version in (("done", "1.0.0"), ("draft", "0.9.0")):
            folder = self.out.parent / "plugins" / id_
            folder.mkdir(parents=True)
            (folder / "manifest.json").write_text(json.dumps({"id": id_, "version": version}))
        with patch.object(plugin, "build", lambda folder, chip, out: built.append(out.name)):
            store.build(self.out, self.out.parent / "plugins")
        self.assertEqual(built, ["done-1.0.0.pockon", "draft-0.9.0.pockon"])

    def test_new_is_signed_and_listed(self):
        self.make("1.0.0", b"one")
        self.assertEqual(store.sign(self.out, self.have, self.key), ["try-1.0.0.pockon"])
        data = (self.out / "try-1.0.0.pockon").read_bytes()
        self.assertTrue(plugin.signed(data))
        self.assertEqual(json.loads((self.out / "store.json").read_text()),
                         {"plugins": [{"file": "try-1.0.0.pockon", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}]})

    def test_published_stays(self):
        self.make("1.0.0", b"one")
        store.sign(self.out, self.have, self.key)
        before = (self.out / "try-1.0.0.pockon").read_bytes()
        (self.have / "try-1.0.0.pockon").write_bytes(before)
        self.make("1.0.0", b"two")
        self.assertEqual(store.sign(self.out, self.have, self.key), [])
        self.assertEqual((self.out / "try-1.0.0.pockon").read_bytes(), before)

    def test_another_key_is_refused(self):
        self.make("1.0.0", b"one")
        with patch.object(plugin, "project_key", lambda: bytes(64)), self.assertRaises(plugin.Refused):
            store.sign(self.out, self.have, self.key)


if __name__ == "__main__":
    unittest.main()
