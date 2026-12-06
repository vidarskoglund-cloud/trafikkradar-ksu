"""Enrich mapped inspections with exact-date official control-point grades."""
import csv
import datetime as dt
import json
import sys
from collections import defaultdict
from email.utils import parsedate_to_datetime
from pathlib import Path

def enrich(data, rows):
    places = data["places"]
    targets = {p["inspectionId"]: p for p in places}
    matches = defaultdict(dict)
    bad = set()
    for row in rows:
        key = (row.get("tilsynid") or "").strip()
        if key not in targets:
            continue
        try:
            date = dt.datetime.strptime(row["dato"].strip(), "%d%m%Y").date().isoformat()
            if date != targets[key]["inspectionDate"]:
                continue
            name = row["kravpunktnavn"].strip()
            code = row["tema.kravpunkt"].strip()
            grade = int(row["karakter"])
            if not name or not code or grade not in range(6):
                raise ValueError("Invalid control point")
            value = {"name": name, "grade": grade}
            if code in matches[key] and matches[key][code] != value:
                bad.add(key)
            matches[key][code] = value
        except (ValueError, AttributeError, KeyError, TypeError):
            bad.add(key)
    counts = defaultdict(int)
    for p in places:
        key = p["inspectionId"]
        assessed = [v for v in matches[key].values() if v["grade"] <= 3]
        p.pop("violations", None)
        if key not in bad and assessed and max(v["grade"] for v in assessed) == p["grade"]:
            p["violations"] = sorted((v for v in assessed if v["grade"] > 0),
                                     key=lambda v: (-v["grade"], v["name"].casefold()))
            counts["verified"] += 1
            counts["with_violations"] += bool(p["violations"])
        else:
            counts["unavailable"] += 1
    return dict(counts)

def main():
    path, csv_path, headers_path = map(Path, sys.argv[1:])
    data = json.loads(path.read_text(encoding="utf-8"))
    with csv_path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file, delimiter=";")
        reader.fieldnames = [x.strip().lower() for x in (reader.fieldnames or [])]
        print("Control point CSV fields:", reader.fieldnames)
        required = {"tilsynid", "dato", "tema.kravpunkt", "kravpunktnavn", "karakter"}
        if not required <= set(reader.fieldnames):
            raise ValueError("Missing control point fields: " + str(required - set(reader.fieldnames)))
        counts = enrich(data, reader)
    if not counts.get("verified"):
        raise ValueError("No control point records verified")
    dates = [line.split(":", 1)[1].strip() for line in headers_path.read_text(encoding="iso-8859-1").splitlines()
             if line.lower().startswith("last-modified:")]
    data["controlPointsSource"] = {"url": "https://smilefjes.mattilsynet.no/api/kravpunkter.csv",
                                   "license": "NLOD", "lastModified": parsedate_to_datetime(dates[-1]).isoformat() if dates else None}
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Control point matches:", counts)
    print("Violation types (aggregate):", dict(__import__("collections").Counter(
        v["name"] for p in data["places"] for v in p.get("violations", []))))

if __name__ == "__main__":
    main()
