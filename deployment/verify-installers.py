"""Inspect canonical installer files without launching them or changing a host."""

import hashlib
import io
import json
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET
import zipfile

if not __debug__:
    raise RuntimeError("Installer verification requires Python without optimization")


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "bin" / "installers"


def unique_object(items):
    result = {}
    for key, value in items:
        assert key not in result, f"Duplicate JSON field: {key}"
        result[key] = value
    return result


def metadata(raw):
    return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def pe_info(raw):
    assert raw[:2] == b"MZ", "Missing DOS header"
    offset = struct.unpack_from("<I", raw, 60)[0]
    assert raw[offset:offset + 4] == b"PE\0\0", "Missing PE header"
    machine, sections = struct.unpack_from("<HH", raw, offset + 4)
    assert machine in (0x14C, 0x8664)
    characteristics = struct.unpack_from("<H", raw, offset + 22)[0]
    assert characteristics & 2 and not characteristics & 0x2000
    optional_size = struct.unpack_from("<H", raw, offset + 20)[0]
    optional = offset + 24
    magic = struct.unpack_from("<H", raw, optional)[0]
    assert magic == (0x10B if machine == 0x14C else 0x20B)
    directories = optional + (96 if magic == 0x10B else 112)
    assert optional + optional_size <= len(raw) and directories + 24 <= optional + optional_size
    directory_count = struct.unpack_from("<I", raw, directories - 4)[0]
    assert directory_count >= 3 and directories + directory_count * 8 <= optional + optional_size
    resource_rva = struct.unpack_from("<I", raw, directories + 16)[0]
    resource_size = struct.unpack_from("<I", raw, directories + 20)[0]
    headers = []
    for index in range(sections):
        position = optional + optional_size + index * 40
        size, rva, raw_size, start = struct.unpack_from("<IIII", raw, position + 8)
        assert start + raw_size <= len(raw)
        headers.append((rva, raw_size, start))

    def position(rva, length=1):
        for start, size, disk in headers:
            if start <= rva and rva + length <= start + size:
                return disk + rva - start
        raise AssertionError("Resource RVA outside sections")

    resource = None
    if resource_rva:
        assert resource_size >= 16
        base = position(resource_rva, resource_size)

        def child(offset, identifier):
            assert 0 <= offset and offset + 16 <= resource_size
            names, ids = struct.unpack_from("<HH", raw, base + offset + 12)
            assert offset + 16 + (names + ids) * 8 <= resource_size
            for index in range(names + ids):
                name, destination = struct.unpack_from("<II", raw, base + offset + 16 + index * 8)
                if name == identifier:
                    return destination
            raise AssertionError("Required manifest resource missing")

        level = child(0, 24)
        assert level & 0x80000000
        level = child(level & 0x7FFFFFFF, 1)
        assert level & 0x80000000
        data = child(level & 0x7FFFFFFF, 0)
        assert not data & 0x80000000
        assert data + 16 <= resource_size
        rva, length = struct.unpack_from("<II", raw, base + data)
        begin = position(rva, length)
        assert begin + length <= len(raw)
        resource = raw[begin:begin + length]
    return machine, struct.unpack_from("<H", raw, optional + 68)[0], resource


def manifest(raw, name, elevation):
    document = ET.fromstring(raw)

    def one(tag):
        matches = [item for item in document.iter() if item.tag.split("}")[-1] == tag]
        assert len(matches) == 1, tag
        return matches[0]

    assert one("assemblyIdentity").attrib == {
        "version": "1.0.0.0", "processorArchitecture": "*", "name": name, "type": "win32"
    }
    assert one("requestedExecutionLevel").attrib == {"level": elevation, "uiAccess": "false"}
    assert one("supportedOS").attrib["Id"] == "{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"
    assert one("dpiAware").text == "true"


def archive(raw, names):
    result = zipfile.ZipFile(io.BytesIO(raw))
    assert len(result.infolist()) == len(names) and set(result.namelist()) == names
    for entry in result.infolist():
        assert not entry.is_dir() and not entry.flag_bits & 1 and entry.compress_type in (0, 8)
        limit = 16 << 10 if entry.filename.endswith(".json") else 64 << 20
        if entry.filename == "clinic-server.exe":
            limit = 256 << 20  # Match the installer payload reader in internal/setup/install.go.
        assert entry.file_size <= limit, f"Embedded archive member exceeds its size limit: {entry.filename}"
    assert result.testzip() is None
    return result


def embedded_archives(raw):
    found, cursor = [], 0
    while True:
        end = raw.find(b"PK\x05\x06", cursor)
        if end < 0:
            return found
        cursor = end + 1
        if end + 22 > len(raw):
            continue
        size, offset, comment = struct.unpack_from("<IIH", raw, end + 12)
        begin = end - size - offset
        if begin < 0 or end + 22 + comment > len(raw) or raw[begin:begin + 4] != b"PK\x03\x04":
            continue
        blob = raw[begin:end + 22 + comment]
        try:
            zipped = zipfile.ZipFile(io.BytesIO(blob))
            zipped.infolist()
        except (zipfile.BadZipFile, ValueError):
            continue
        found.append((blob, set(zipped.namelist())))



# Exact Go 1.27.1 lib/time/zoneinfo.zip bytes from the pinned local toolchain.
# time/tzdata embeds this standard library archive for offline Cairo/DST use.
PINNED_GO_ZONEINFO_SHA256 = "b2d18a7c8fa8142097a48c99609fb3c92db5ee98bc740294e57eab8ae9f94779"

def verified_payload_archives(raw):
    payload_names = (
        {"clinic-server.exe", "release.json", "third-party-notices.txt"},
        {"client-executables.json", "PraxisRX-Client-Setup-windows-x86.exe", "PraxisRX-Client-Setup-windows-x64.exe"},
    )
    payloads, timezone_count = [], 0
    for blob, names in embedded_archives(raw):
        if digest(blob) == PINNED_GO_ZONEINFO_SHA256:
            timezone_count += 1
        else:
            assert names in payload_names, "Unexpected embedded ZIP archive"
            payloads.append((blob, names))
    assert timezone_count == 1, "Missing or duplicate pinned Go timezone archive"
    assert len(payloads) == 2, "Exactly two release payload archives required"
    assert all(sum(names == expected for _, names in payloads) == 1 for expected in payload_names)
    return payloads


def sidecar(path, sha):
    fields = path.with_suffix(".exe.sha256").read_text(encoding="ascii").split()
    assert len(fields) == 2 and fields[0].lower() == sha and fields[1] == path.name


def current_service_worker(frontend):
    """Reconstruct the authored worker plus its exact current build catalogue."""
    source = (ROOT / "web/public/sw.js").read_bytes().decode("utf-8")
    marker = "/* PRAXISRX_BUILD */ null"
    assert source.count(marker) == 1, "Missing unique worker build marker"
    catalogue = metadata((frontend / "shell-assets.json").read_bytes())
    assert isinstance(catalogue, list) and len(catalogue) <= 2048
    assert all(isinstance(path, str) and re.fullmatch(r"/assets/[^/?#]+\.(?:js|css|woff2|ttf)", path)
               for path in catalogue), "Invalid public offline catalogue"
    assert len(catalogue) == len(set(catalogue)), "Duplicate offline asset"
    paths = sorted(set(catalogue) | {
        "/index.html", "/manifest.webmanifest", "/pwa-install.js", "/startup.js",
        "/brand/praxisrx-app-icon-192.png", "/brand/praxisrx-app-icon-512.png",
        "/brand/praxisrx-symbol-light.png", "/brand/praxisrx-symbol-dark.png",
        "/THIRD-PARTY-NOTICES.txt", "/shell-assets.json",
    })
    descriptors = []
    for name in paths:
        path = (frontend / name.lstrip("/")).resolve()
        assert path.is_relative_to(frontend), "Offline asset escapes the build directory"
        content = path.read_bytes()
        assert len(content) <= 32 * 1024 * 1024, "Public shell file too large"
        descriptors.append({"path": name, "bytes": len(content), "sha256": digest(content)})
    assert sum(asset["bytes"] for asset in descriptors) <= 256 * 1024 * 1024
    index = (frontend / "index.html").read_text(encoding="utf-8")
    initial_assets = {"/index.html", "/pwa-install.js"}
    initial_assets.update(re.findall(r"""\b(?:src|href)=["'](/assets/[^"']+)["']""", index))
    # Preserve path order for equal-sized assets, as in the frontend build.
    descriptors.sort(key=lambda asset: (asset["path"] not in initial_assets, -asset["bytes"]))
    compact = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    identity = digest(compact({"schema": 1, "source": digest(source.encode("utf-8")), "assets": descriptors}))
    manifest = metadata((frontend / "manifest.webmanifest").read_bytes())
    assert isinstance(manifest, dict), "Invalid public manifest"
    build = {"id": identity, "assets": [asset for asset in descriptors if asset["path"] != "/manifest.webmanifest"],
             "manifest": manifest}
    expected = source.replace(marker, compact(build).decode("utf-8")).encode("utf-8")
    worker = (frontend / "sw.js").read_bytes()
    assert worker == expected, "Frontend service worker does not match its current source and asset hashes"
    return worker


def current_frontend(server):
    """Check the frontend inside the packaged server, without launching it."""
    frontend = (ROOT / "web/dist").resolve()
    index = (frontend / "index.html").read_bytes()
    assert index and index in server, "Packaged server has a stale frontend index; rebuild the installers"
    references = re.findall(rb'(?:src|href)="(/assets/[^"?#]+)"', index)
    assert references, "Current frontend index has no bundled assets"
    for reference in references:
        asset = (frontend / reference.decode("utf-8").lstrip("/")).resolve()
        assert asset.is_relative_to(frontend), "Frontend asset escapes the build directory"
        content = asset.read_bytes()
        assert content and content in server, f"Packaged server has a stale frontend asset: {reference.decode('utf-8')}"
    for name in (
        "pwa-install.js", "manifest.webmanifest",
        "brand/praxisrx-app-icon-192.png", "brand/praxisrx-app-icon-512.png",
    ):
        content = (frontend / name).read_bytes()
        assert content == (ROOT / "web/public" / name).read_bytes(), f"Frontend build has a stale public asset: {name}"
        assert content and content in server, f"Packaged server has a stale public asset: {name}"
    assert current_service_worker(frontend) in server, "Packaged server has a stale service worker"


def current_policy_defaults(server):
    """Verify all six authored policy texts inside the packaged server."""
    for kind in ("terms", "privacy", "refund"):
        for language in ("ar", "en"):
            name = f"{kind}-{language}.txt"
            content = (ROOT / "internal/auth/default-policies" / name).read_bytes()
            assert content.strip() and content in server, f"Packaged server has a stale default policy: {name}"


def main():
    source = (ROOT / "internal/platform/release_descriptor.go").read_text(encoding="utf-8")
    versions = re.findall(r'^const ProductVersion = "([0-9]+\.[0-9]+\.[0-9]+)"$', source, re.MULTILINE)
    assert len(versions) == 1
    version = versions[0]
    assert version == "1.0.0", "Version stays frozen until an explicitly requested release"
    assert metadata((ROOT / "web/package.json").read_bytes())["version"] == version
    assert "const Version = platform.ProductVersion" in (ROOT / "internal/app/app.go").read_text(encoding="utf-8")
    releases = metadata((OUTPUT / "installers.json").read_bytes())
    assert releases["product"] == "PraxisRX" and releases["builtAt"]
    assert len(releases["releases"]) == len(releases["clients"]) == 2
    assert {item["architecture"] for item in releases["releases"]} == {"386", "amd64"}
    assert {item["architecture"] for item in releases["clients"]} == {"386", "amd64"}
    client_members = {"client-executables.json", "PraxisRX-Client-Setup-windows-x86.exe", "PraxisRX-Client-Setup-windows-x64.exe"}
    server_members = {"clinic-server.exe", "release.json", "third-party-notices.txt"}
    client_blob = (ROOT / "cmd/clinic-setup/.local/client-payload.zip").read_bytes()
    client_zip = archive(client_blob, client_members)
    client_metadata = metadata(client_zip.read("client-executables.json"))
    assert type(client_metadata["version"]) is int and client_metadata["version"] == 1
    report = []
    for item in releases["clients"]:
        label = "x86" if item["architecture"] == "386" else "x64"
        path = OUTPUT / "client-tools" / f"PraxisRX-Client-Setup-windows-{label}.exe"
        raw = path.read_bytes()
        sha = digest(raw)
        assert item["executable"] == path.name and item["version"] == version and item["sha256"].lower() == sha
        assert client_zip.read(path.name) == raw
        assert client_metadata[label] == {"architecture": item["architecture"], "sha256": sha}
        sidecar(path, sha)
        machine, subsystem, resource = pe_info(raw)
        assert machine == (0x14C if label == "x86" else 0x8664) and subsystem == 2
        manifest(resource, "MiskTech.PraxisRX.ClientSetup", "requireAdministrator")
        report.append({"file": str(path.relative_to(ROOT)), "bytes": len(raw), "sha256": sha})
    for item in releases["releases"]:
        label = "x86" if item["architecture"] == "386" else "x64"
        path = OUTPUT / f"PraxisRX-Setup-{label}.exe"
        raw = path.read_bytes()
        sha = digest(raw)
        assert item["installer"] == path.name and item["version"] == "PraxisRX " + version and item["sha256"].lower() == sha
        sidecar(path, sha)
        machine, subsystem, resource = pe_info(raw)
        assert machine == (0x14C if label == "x86" else 0x8664) and subsystem == 2
        assert resource == (ROOT / "deployment/setup.manifest").read_bytes()
        manifest(resource, "MiskTech.PraxisRX.Setup", "asInvoker")
        embedded = verified_payload_archives(raw)
        assert len(embedded) == 2
        assert [blob for blob, names in embedded if names == client_members] == [client_blob]
        server_blobs = [blob for blob, names in embedded if names == server_members]
        assert len(server_blobs) == 1
        server_zip = archive(server_blobs[0], server_members)
        server = server_zip.read("clinic-server.exe")
        info = metadata(server_zip.read("release.json"))
        assert info == metadata((OUTPUT / label / "release.json").read_bytes())
        assert info["version"] == item["version"] and info["architecture"] == item["architecture"]
        assert info["sha256"].lower() == item["serverSha256"].lower() == digest(server)
        assert all(type(info[field]) is int and info[field] == want for field, want in (("schemaVersion", 2), ("minSchemaVersion", 1), ("maxSchemaVersion", 2), ("updateProtocol", 1)))
        assert pe_info(server)[0] == machine
        assert server == (OUTPUT / label / "clinic-server.exe").read_bytes()
        current_frontend(server)
        current_policy_defaults(server)
        assert server_zip.read("third-party-notices.txt") == (ROOT / "web/public/THIRD-PARTY-NOTICES.txt").read_bytes()
        for architecture in ("x86", "x64"):
            key = "client" + architecture[0].upper() + architecture[1:] + "Sha256"
            assert item[key].lower() == client_metadata[architecture]["sha256"]
        report.append({"file": str(path.relative_to(ROOT)), "bytes": len(raw), "sha256": sha, "serverSha256": digest(server)})
    print(json.dumps({"version": version, "updateProtocol": 1, "schema": 1, "frontendMatchesCurrentBuild": True, "serviceWorkerMatchesCurrentBuild": True, "defaultPoliciesMatchSource": True, "executablesLaunched": False, "artifacts": report}, indent=2))


if __name__ == "__main__":
    main()
