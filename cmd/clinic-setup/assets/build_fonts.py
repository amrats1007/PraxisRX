"""Build static installer fonts from pinned, checksum-verified Google Fonts.

Requires fontTools==4.66.1 on the build machine only. No fonts are installed.
Run from any directory; --source-dir may contain the downloaded sources.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

from fontTools import __version__ as fonttools_version
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


GOOGLE_FONTS_COMMIT = "2c605eeda2de57af2b34822b79986f5140299862"
SOURCES = {
    "NotoSansArabic-variable.ttf": (
        "ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf",
        "63111b5b2e074dd48cc67692e0a2726d86ee94c1c37fe8598257b7b4e87e869e",
    ),
    "NotoSansArabic-OFL.txt": (
        "ofl/notosansarabic/OFL.txt",
        "07fc70bfeb985cc1a87a8587d0a0c80bab11c86c9dc3fd95b6f0cb332f983e96",
    ),
    "Inter-variable.ttf": (
        "ofl/inter/Inter[opsz,wght].ttf",
        "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
    ),
    "Inter-OFL.txt": (
        "ofl/inter/OFL.txt",
        "5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57",
    ),
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verified_source(source_dir: Path, name: str) -> tuple[bytes, str]:
    path, expected_hash = SOURCES[name]
    url = (
        "https://raw.githubusercontent.com/google/fonts/"
        + GOOGLE_FONTS_COMMIT
        + "/"
        + quote(path, safe="/")
    )
    local = source_dir / name
    if not local.exists():
        source_dir.mkdir(parents=True, exist_ok=True)
        local.write_bytes(urlopen(url, timeout=30).read())
    data = local.read_bytes()
    if sha256(data) != expected_hash:
        raise ValueError(f"Source checksum mismatch: {name}")
    return data, url


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path)
    args = parser.parse_args()
    asset_dir = Path(__file__).resolve().parent
    repo_dir = asset_dir.parents[2]
    source_dir = args.source_dir or repo_dir / ".local/installer-assets-sources"
    font_dir = asset_dir / "fonts"
    font_dir.mkdir(parents=True, exist_ok=True)
    manifest = {
        "google_fonts_commit": GOOGLE_FONTS_COMMIT,
        "fonttools_version": fonttools_version,
        "sources": {},
        "fonts": {},
    }

    for family in ("NotoSansArabic", "Inter"):
        font_source, font_url = verified_source(source_dir, family + "-variable.ttf")
        license_source, license_url = verified_source(source_dir, family + "-OFL.txt")
        license_text = license_source.decode("utf-8")
        (font_dir / (family + "-OFL.txt")).write_bytes(license_source)
        for name, data, url in (
            (family + "-variable.ttf", font_source, font_url),
            (family + "-OFL.txt", license_source, license_url),
        ):
            manifest["sources"][name] = {"url": url, "sha256": sha256(data)}

        source = TTFont(source_dir / (family + "-variable.ttf"), recalcTimestamp=False)
        for weight, style in ((400, "Regular"), (600, "SemiBold")):
            axes = {
                axis.axisTag: weight if axis.axisTag == "wght" else axis.defaultValue
                for axis in source["fvar"].axes
            }
            static = instantiateVariableFont(
                source, axes, inplace=False, updateFontNames=True
            )
            static.recalcTimestamp = False
            # Include the complete OFL in distributed binary metadata as well
            # as the accompanying license text file (OFL condition 2).
            for record in static["name"].names:
                if record.nameID == 13:
                    static["name"].setName(
                        license_text, 13, record.platformID, record.platEncID, record.langID
                    )
            if not any(record.nameID == 13 for record in static["name"].names):
                static["name"].setName(license_text, 13, 3, 1, 0x409)
            output = font_dir / (family + "-" + style + ".ttf")
            static.save(output)
            # Verify the saved sfnt, without depending on instancer state.
            saved = TTFont(output, checkChecksums=2)
            assert saved.sfntVersion == "\x00\x01\x00\x00"
            assert not {"fvar", "gvar", "HVAR", "MVAR", "avar"} & set(saved.keys())
            assert {"glyf", "GSUB", "GPOS", "GDEF"} <= set(saved.keys())
            assert saved["OS/2"].usWeightClass == weight
            assert saved["maxp"].numGlyphs == source["maxp"].numGlyphs
            assert saved.getBestCmap() == source.getBestCmap()
            if family == "NotoSansArabic":
                for table in ("GSUB", "GPOS"):
                    assert "arab" in {
                        item.ScriptTag
                        for item in saved[table].table.ScriptList.ScriptRecord
                    }
                for character in "تثبيت النظام إعداد عيادة الأطفال ٠١٢٣٤٥٦٧٨٩":
                    assert ord(character) in saved.getBestCmap()
            assert license_text in saved["name"].getDebugName(13)
            data = output.read_bytes()
            record = {
                "sha256": sha256(data),
                "bytes": len(data),
                "gdi_family": saved["name"].getDebugName(1),
                "subfamily": saved["name"].getDebugName(2),
                "typographic_family": saved["name"].getDebugName(16)
                or saved["name"].getDebugName(1),
                "typographic_style": saved["name"].getDebugName(17)
                or saved["name"].getDebugName(2),
                "weight": saved["OS/2"].usWeightClass,
                "axes": axes,
                "glyphs": saved["maxp"].numGlyphs,
                "unicode_characters": len(saved.getBestCmap()),
            }
            manifest["fonts"][output.name] = record
            print(output.name, json.dumps(record, ensure_ascii=False))

    (asset_dir / "font-provenance.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
