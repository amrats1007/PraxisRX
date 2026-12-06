"""Package exact-age growth score inputs; original publisher bytes stay separate.

Run after acquiring the files in internal/growth/data/score-sources. No network
or spreadsheet extraction is used by this command or by the clinic application.
"""
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "internal/growth/data/score-sources"
OUTPUT = ROOT / "web/src/growth/growth-score-data.json"


def build():
    manifest = json.loads((SOURCES / "manifest.json").read_text())
    for source in manifest["sources"]:
        raw = (SOURCES / source["file"]).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == source["sha256"], source["file"]
    tables = []
    who = manifest["sources"][0]
    rows = list(csv.DictReader((SOURCES / who["file"]).open(encoding="utf-8-sig")))
    for sex, code in [("male", "1"), ("female", "2")]:
        for metric, prefix in [("weight", "wei"), ("height", "len"), ("headCircumference", "headc"), ("bmi", "bmi")]:
            data = [[int(r["_agedays"])] + [float(r[f"_{prefix}_{v}"]) for v in ["l", "m", "s"]]
                    for r in rows if r["sex"] == code and r["_denom"] == "forage" and int(r["_agedays"]) < 731]
            assert [r[0] for r in data] == list(range(731))
            tables.append(dict(reference="who", edition="WHO 2006", metric=metric, sex=sex,
                               axis="days", posture="recumbent" if metric == "height" else "",
                               url=who["url"], sha256=who["sha256"], data=data))
    for source in manifest["sources"][2:]:
        rows = list(csv.DictReader((SOURCES / source["file"]).open(encoding="utf-8-sig")))
        for sex, code in [("male", "1"), ("female", "2")]:
            data = []
            for original in rows:
                r = {k.strip().lower(): v.strip() for k, v in original.items()}
                if r["sex"] == code:
                    data.append([float(r[k]) for k in ["agemos", "l", "m", "s"]])
            assert len(data) >= 25 and all(a[0] < b[0] for a, b in zip(data, data[1:]))
            tables.append(dict(reference="cdc", edition="CDC 2000", metric=source["metric"], sex=sex,
                               axis="months", family=source["family"], posture=source.get("posture", ""),
                               url=source["url"], sha256=source["sha256"], data=data))
    return dict(format=1, columns=["axis", "L", "M", "S"], sources=manifest["sources"], tables=tables)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    result = build()
    encoded = json.dumps(result, separators=(",", ":")) + "\n"
    if args.verify:
        assert OUTPUT.read_text(encoding="utf-8") == encoded, "Growth score package differs from pinned source bytes"
    else:
        OUTPUT.write_text(encoded, encoding="utf-8")
    print(f"{'Verified' if args.verify else 'Packaged'} {len(result['tables'])} exact-age score tables")
