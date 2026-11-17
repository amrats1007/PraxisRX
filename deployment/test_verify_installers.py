import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import sys
sys.dont_write_bytecode = True
import zipfile

spec = importlib.util.spec_from_file_location("installer_verification", Path(__file__).with_name("verify-installers.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)

def zipped(names):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", compression=zipfile.ZIP_STORED) as archive:
        for name in names:
            archive.writestr(name, b"synthetic artifact")
    return data.getvalue()

class EmbeddedArchiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.zone = Path(r"C:\Program Files\Go\lib\time\zoneinfo.zip").read_bytes()
        assert verify.digest(cls.zone) == verify.PINNED_GO_ZONEINFO_SHA256
        cls.server = zipped(["clinic-server.exe", "release.json", "third-party-notices.txt"])
        cls.client = zipped(["client-executables.json", "PraxisRX-Client-Setup-windows-x86.exe", "PraxisRX-Client-Setup-windows-x64.exe"])
    def test_exact_toolchain_timezone_with_two_payloads(self):
        self.assertEqual(len(verify.verified_payload_archives(self.zone + self.server + self.client)), 2)
    def test_unknown_extra_archive_is_rejected(self):
        with self.assertRaises(AssertionError):
            verify.verified_payload_archives(self.zone + self.server + self.client + zipped(["unreviewed.exe"]))
    def test_duplicate_or_missing_archive_is_rejected(self):
        for raw in [self.server + self.client, self.zone + self.zone + self.server + self.client, self.zone + self.server + self.server]:
            with self.subTest(length=len(raw)), self.assertRaises(AssertionError):
                verify.verified_payload_archives(raw)
    def test_unpinned_timezone_archive_is_rejected(self):
        with self.assertRaises(AssertionError):
            verify.verified_payload_archives(zipped(["Africa/Cairo"]) + self.server + self.client)


class FrontendBuildTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.frontend = self.root / "web/dist"
        self.public = self.root / "web/public"
        self.source = b"const BUILD = /* PRAXISRX_BUILD */ null;\nself.addEventListener('fetch', () => {});\n"
        files = {
            "index.html": b'<script src="/assets/main.js"></script>',
            "assets/main.js": b"window.newInterface = true;",
            "shell-assets.json": b'["/assets/main.js"]',
            "manifest.webmanifest": json.dumps({"name": "عيادة الاختبار", "icons": []}, ensure_ascii=False).encode(),
            "pwa-install.js": b"window.installPrompt = true;",
            "startup.js": b"window.startup = true;",
            "THIRD-PARTY-NOTICES.txt": b"Synthetic notices",
            "brand/praxisrx-app-icon-192.png": b"icon192",
            "brand/praxisrx-app-icon-512.png": b"icon512",
            "brand/praxisrx-symbol-light.png": b"light",
            "brand/praxisrx-symbol-dark.png": b"dark",
            "sw.js": self.source,
        }
        for name, content in files.items():
            for directory in (self.frontend, self.public):
                path = directory / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(content)
        module = (verify.ROOT / "web/scripts/service-worker-build.mjs").as_uri()
        subprocess.run([
            "node", "--input-type=module", "-e",
            'const {writeServiceWorkerBuild}=await import(process.argv[1]); await writeServiceWorkerBuild(process.argv[2]);',
            module, str(self.frontend),
        ], check=True)
        self.generated = (self.frontend / "sw.js").read_bytes()

    def server(self, without_worker=False):
        return b"\0".join(path.read_bytes() for path in sorted(self.frontend.rglob("*"))
                          if path.is_file() and not (without_worker and path.name == "sw.js"))

    def check(self, server=None):
        with patch.object(verify, "ROOT", self.root):
            verify.current_frontend(self.server() if server is None else server)

    def test_current_generated_worker_is_accepted(self):
        self.assertNotEqual(self.generated, self.source)
        self.check()

    def test_unbuilt_worker_is_rejected(self):
        (self.frontend / "sw.js").write_bytes(self.source)
        with self.assertRaises(AssertionError):
            self.check()

    def test_worker_for_old_frontend_is_rejected(self):
        (self.frontend / "assets/main.js").write_bytes(b"window.newerInterface = true;")
        with self.assertRaises(AssertionError):
            self.check()

    def test_worker_for_old_source_is_rejected(self):
        (self.public / "sw.js").write_bytes(self.source + b"// latest worker fix\n")
        with self.assertRaises(AssertionError):
            self.check()

    def test_worker_with_extra_code_is_rejected(self):
        (self.frontend / "sw.js").write_bytes(self.generated + b"\nself.unreviewedCode = true;\n")
        with self.assertRaises(AssertionError):
            self.check()

    def test_worker_missing_from_server_is_rejected(self):
        with self.assertRaises(AssertionError):
            self.check(self.server(without_worker=True))

if __name__ == "__main__":
    unittest.main()
