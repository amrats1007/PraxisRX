"""Losslessly package the existing document fonts for browser previews.

Install scripts/document-webfonts-requirements.txt in an isolated environment.
No subsetting, renaming, shaping changes or variable-axis instancing is used.
"""
import argparse
import hashlib
import json
from pathlib import Path

import fontTools
from fontTools.ttLib import TTFont, woff2

ROOT = Path(__file__).resolve().parent.parent
FONTS = [
    ("Amiri-Regular", "Prescription Amiri"),
    ("NotoSans", "Prescription Noto Sans"),
    ("NotoSansArabic", "Prescription Noto Sans Arabic"),
    ("Cairo", "Prescription Cairo"),
    ("Almarai-Regular", "Prescription Almarai"),
    ("Tajawal-Regular", "Prescription Tajawal"),
    ("NotoNaskhArabic", "Prescription Noto Naskh Arabic"),
]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(source, packaged):
    # Disable glyf/loca/hmtx transforms so the decompressed OpenType tables can
    # be compared byte for byte, including Arabic shaping and variation tables.
    with TTFont(source, recalcBBoxes=False, recalcTimestamp=False) as original, TTFont(
        packaged, recalcBBoxes=False, recalcTimestamp=False
    ) as browser:
        original_tags = set(original.reader.keys())
        if "DSIG" in original_tags:
            # WOFF2 omits signatures. Only an empty, unsigned DSIG is accepted.
            if original.reader["DSIG"] != bytes.fromhex("0000000100000000"):
                raise ValueError(f"Signed font needs separate review: {source}")
            original_tags.remove("DSIG")
        if original_tags != set(browser.reader.keys()):
            raise ValueError(f"Font tables changed: {source}")
        for tag in original_tags:
            before, after = original.reader[tag], browser.reader[tag]
            if tag == "head":
                # SFNT checksum adjustment depends on the container directory.
                before = before[:8] + b"\0" * 4 + before[12:]
                after = after[:8] + b"\0" * 4 + after[12:]
                # WOFF2 sets the lossless-transform flag (head.flags bit 11).
                before = before[:16] + bytes([before[16] | 8]) + before[17:]
            if before != after:
                raise ValueError(f"Font table {tag} changed: {source}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify existing output only")
    args = parser.parse_args()
    destination = ROOT / "web/src/assets/document-fonts"
    destination.mkdir(parents=True, exist_ok=True)
    entries = []
    for name, family in FONTS:
        source = ROOT / f"internal/documents/fonts/{name}.ttf"
        output = destination / f"{name}.woff2"
        if not args.check:
            woff2.compress(source, output, transform_tables=set())
        verify(source, output)
        entries.append({
            "family": family,
            "source": source.relative_to(ROOT).as_posix(),
            "sourceSha256": digest(source),
            "output": output.relative_to(ROOT).as_posix(),
            "outputSha256": digest(output),
            "sourceBytes": source.stat().st_size,
            "outputBytes": output.stat().st_size,
        })
    manifest = {"version": 1, "encoder": f"fonttools {fontTools.__version__}",
                "verification": "untransformed OpenType tables equal except head checksumAdjustment, WOFF2 flag bit 11 and omitted empty DSIG",
                "fonts": entries}
    target = destination / "manifest.json"
    if args.check:
        if json.loads(target.read_text(encoding="utf-8")) != manifest:
            raise ValueError("Font provenance is stale; regenerate and review")
    else:
        target.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"fonts": len(entries), "sourceBytes": sum(e["sourceBytes"] for e in entries),
                      "outputBytes": sum(e["outputBytes"] for e in entries), "tablesVerified": True}))


if __name__ == "__main__":
    main()
