"""Rebuild the offline growth curves from WHO/CDC official data (Python + openpyxl).

Network is needed only by this maintainer command, never by the clinic app.
Source URLs and SHA-256 hashes are retained in the generated JSON. Downloads are
cached under .local/growth-reference-sources; --verify checks the pinned bundle.
"""
import argparse
import concurrent.futures
import csv
import hashlib
import io
import json
import re
import urllib.request
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web/src/growth/growth-reference-data.json"
CACHE = ROOT / ".local/growth-reference-sources"
HEADERS = {"User-Agent": "Mozilla/5.0"}
WHO = "https://www.who.int/"


def download(url):
    CACHE.mkdir(parents=True, exist_ok=True)
    target = CACHE / hashlib.sha256(url.encode()).hexdigest()
    if not target.exists():
        try:
            headers = {} if url.startswith("https://www.cdc.gov/") else HEADERS
            raw = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60).read()
        except urllib.error.HTTPError:
            if not url.startswith("https://cdn.who.int/media/docs/"):
                raise
            alternate = url.replace("https://cdn.who.int/media/docs/", "https://www.who.int/docs/")
            raw = urllib.request.urlopen(urllib.request.Request(alternate, headers=HEADERS), timeout=60).read()
        target.write_bytes(raw)
    return target.read_bytes()


def who_links(page):
    html = download(WHO + page).decode()
    return [u.replace("&amp;", "&") for u in re.findall(r'href="([^"]+\.xlsx[^\"]*)"', html)]


def build():
    specs = []
    young = [
        ("weight", "weight-for-age", r"wfa_%s_0-to-5-years_zscores\.xlsx", 0, 60, ""),
        ("height", "length-height-for-age", r"lhfa_%s_0-to-2-years_zscores\.xlsx", 0, 24, "recumbent"),
        ("height", "length-height-for-age", r"lhfa_%s_2-to-5-years_zscores\.xlsx", 24, 60, "standing"),
        ("headCircumference", "head-circumference-for-age", r"hcfa-%s-0-5-zscores\.xlsx", 0, 60, ""),
        ("bmi", "body-mass-index-for-age-bmi-for-age", r"bmi_%s_0-to-2-years_zs?cores\.xlsx", 0, 24, ""),
        ("bmi", "body-mass-index-for-age-bmi-for-age", r"bmi_%s_2-to-5-years_zscores\.xlsx", 24, 60, ""),
    ]
    for metric, slug, pattern, start, end, posture in young:
        links = who_links("toolkits/child-growth-standards/standards/" + slug)
        for sex, word in [("male", "boys"), ("female", "girls")]:
            hits = [u for u in links if re.search(pattern % word, u)]
            if len(hits) != 1:
                raise ValueError((metric, word, pattern, links))
            specs.append(dict(reference="who", edition="WHO 2006", metric=metric, sex=sex, min=start, max=end, posture=posture, url=hits[0]))
    for metric, slug, pattern, end in [
        ("weight", "weight-for-age-5to10-years", r"hfa-%s-z-who-2007-exp", 120),
        ("height", "height-for-age", r"hfa-%s-z-who-2007-exp", 228),
        ("bmi", "bmi-for-age", r"bmi-%s-z-who-2007-exp", 228),
    ]:
        links = who_links("toolkits/growth-reference-data-for-5to19-years/indicators/" + slug)
        for sex, word in [("male", "boys"), ("female", "girls")]:
            hits = [u for u in links if re.search(pattern % word, u)]
            assert len(hits) == 1, (metric, word, links)
            specs.append(dict(reference="who", edition="WHO 2007", metric=metric, sex=sex, min=61, max=end, posture="standing" if metric == "height" else "", url=hits[0]))
    for metric, file, start, end, posture in [
        ("weight", "wtageinf", 0, 24, ""), ("weight", "wtage", 24, 240, ""),
        ("height", "lenageinf", 0, 24, "recumbent"), ("height", "statage", 24, 240, "standing"),
        ("headCircumference", "hcageinf", 0, 36, ""), ("bmi", "bmiagerev", 24, 240, ""),
    ]:
        for sex in ["male", "female"]:
            specs.append(dict(reference="cdc", edition="CDC 2000", metric=metric, sex=sex, min=start, max=end, posture=posture, url=f"https://www.cdc.gov/growthcharts/data/zscore/{file}.csv"))

    def parse(spec):
        raw = download(spec["url"])
        if spec["reference"] == "who":
            workbook = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            rows = list(workbook.active.values)
            headers = [str(v).strip().lower() for v in rows[0]]
            indexes = [headers.index(k) for k in ["month", "l", "m", "s"]]
            data = [[float(row[i]) for i in indexes] for row in rows[1:] if isinstance(row[indexes[0]], (int, float))]
            workbook.close()
        else:
            rows = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
            source_rows = []
            for original in rows:
                row = {k.strip().lower(): v for k, v in original.items()}
                if row["sex"].strip().lower() == "sex":
                    continue  # CDC repeats the header before the second sex.
                if int(row["sex"]) != (1 if spec["sex"] == "male" else 2):
                    continue
                values = [float(row[k]) for k in ["agemos", "l", "m", "s"]]
                source_rows.append(values)
            data = [row for row in source_rows if spec["min"] <= row[0] <= spec["max"]]
            for boundary in [spec["min"], spec["max"]]:
                if any(row[0] == boundary for row in data):
                    continue
                before = next(row for row in reversed(source_rows) if row[0] < boundary)
                after = next(row for row in source_rows if row[0] > boundary)
                fraction = (boundary - before[0]) / (after[0] - before[0])
                data.append([boundary] + [before[i] + fraction * (after[i] - before[i]) for i in [1, 2, 3]])
            data.sort(key=lambda row: row[0])
        assert len(data) >= 20 and all(len(row) == 4 for row in data), spec
        return {**spec, "sha256": hashlib.sha256(raw).hexdigest(), "data": data}

    # A CDC file contains both sexes: download each URL once before readers run.
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(download, dict.fromkeys(spec["url"] for spec in specs)))
        tables = list(pool.map(parse, specs))
    return {"format": 1, "columns": ["months", "L", "M", "S"], "tables": tables}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    result = build()
    encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n"
    if args.verify:
        assert OUTPUT.read_text(encoding="utf-8") == encoded, "Bundled growth references differ from pinned sources"
    else:
        OUTPUT.write_text(encoded, encoding="utf-8")
    print(f"{'Verified' if args.verify else 'Bundled'} {len(result['tables'])} tables / {sum(len(t['data']) for t in result['tables'])} reference LMS rows")
