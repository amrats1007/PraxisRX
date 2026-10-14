import importlib.util
import io
from pathlib import Path
import unittest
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

if __name__ == "__main__":
    unittest.main()
