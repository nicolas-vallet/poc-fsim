#!/usr/bin/env python3
"""Radio beacons of each region: data/<region>/navaids.json

usage: python3 -I tools/build_navaids.py navaids.csv nav.dat.gz

navaids.csv   OurAirports, public domain    https://ourairports.com/data/
nav.dat.gz    Robin Peel's X-Plane beacons as carried by FlightGear, GPL 2 or later, cycle 2013.10
              https://gitlab.com/flightgear/fgdata  Navaids/nav.dat.gz

OurAirports gives the VORs, DMEs and NDBs; nav.dat gives their range, and the ILSs and markers, which OurAirports lacks.
nav.dat is old: FIX and GONE hold what changed since, each checked against a source of 2020 to 2026.
Distances in nautical miles for `range`, metres for `elev`, degrees true for `course`. `var` is the magnetic alignment of a VOR.
"""
import csv, gzip, json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data")
BOX = {"alpes": (5.3, 7.9, 44.6, 46.8), "salta": (-66.9, -64.6, -26.6, -23.9)}
VAR = {"alpes": 3.0, "salta": -5.1}
ILS = {"LFLB 18": "18", "LIMW 27": "27", "LSGG 05": "04", "LSGG 23": "22", "LSGS 25L": "25", "SASA 02": "02", "SASJ 33": "34"}      # runways since renumbered
GONE = {("alpes", "LNP"),         # replaced by LTP
        ("alpes", "AT")}          # Annecy: no beacon and no ILS left in its AIP page (AD 2.19, 2026), so ANM is not in ILS above
FIX = {                           # what the airport's own page gives
    "CY": {"range": 25, "sector": 10},                                                                           # AIP France, August 2026
    "ISI": {"range": 30, "sector": 8, "width": 2, "gs": {"lat": 46.231861, "lon": 7.385333, "angle": 6.0}},      # AIP Switzerland, March 2020: the glide aerial stands 3.8 km before the runway
    "IAOS": {"gs": {"lat": 45.74, "lon": 7.3736, "angle": 5.0}},      # nav.dat puts it on the axis before the threshold: moved to cross the threshold at 15 m (our estimate)
    "SIO": {"var": 2.0}, "JUJ": {"var": -5.4},
}
NAMES = {"CBY": "Chambéry", "GVA": "Genève", "PAS": "Passeiry", "SPR": "Saint-Prex", "LTP": "La Tour-du-Pin", "FRI": "Fribourg", "TOP": "Turin", "CSL": "Turin Caselle", "CAS": "Turin Caselle", "AMU": "Ambérieu", "SCS": "Aoste", "CH": "Chambéry", "EG": "Grenoble", "OJ": "Jujuy, radioborne extérieure", "OL": "Salta, radioborne extérieure"}
ft = lambda s: round(float(s or 0) * 0.3048)

def main(ours, peel):
    rows = [l.split(None, 8) for l in gzip.open(peel, "rt", encoding="latin-1").read().splitlines()[2:] if len(l.split(None, 8)) == 9]
    for region, (w, e, s, n) in BOX.items():
        near = [r for r in rows if s < float(r[1]) < n and w < float(r[2]) < e]; out = []
        reach = {(r[7], r[0] == "2"): int(r[5]) for r in near if r[0] in ("2", "3", "13")}
        for r in csv.DictReader(open(ours, encoding="utf-8")):
            la, lo, kind, id = float(r["latitude_deg"]), float(r["longitude_deg"]), r["type"], r["ident"]
            if not (s < la < n and w < lo < e) or (region, id) in GONE: continue
            b = {"type": "NDB" if kind.startswith("NDB") else "DME" if kind in ("DME", "TACAN") else "VOR", "id": id, "name": NAMES.get(id, r["name"])}
            f = int(r["frequency_khz"]); b.update({"khz": f} if b["type"] == "NDB" else {"mhz": f / 1000})
            b.update(lat=round(la, 6), lon=round(lo, 6), elev=ft(r["elevation_ft"]), range=reach.get((id, b["type"] == "NDB")) or 25)
            if b["type"] == "VOR": b.update(var=VAR[region], dme="DME" in kind)
            out.append({**b, **FIX.get(id, {})})
        have = {(b["id"], b["type"] == "NDB") for b in out}
        for r in near:                # beacons that only nav.dat knows
            if r[0] not in ("2", "3") or (r[7], r[0] == "2") in have or (region, r[7]) in GONE: continue
            b = {"type": "NDB" if r[0] == "2" else "VOR", "id": r[7], "name": NAMES.get(r[7], r[8].title())}; b.update({"khz": int(r[4])} if r[0] == "2" else {"mhz": int(r[4]) / 100})
            b.update(lat=float(r[1]), lon=float(r[2]), elev=ft(r[3]), range=int(r[5]))
            if r[0] == "3": b.update(var=VAR[region], dme="DME" in r[8])
            out.append(b)
        for r in near:
            place = " ".join(r[8].split()[:2])
            if r[0] not in ("4", "8", "7") or place not in ILS: continue
            ap, rwy = place.split()[0], ILS[place]; at = dict(lat=float(r[1]), lon=float(r[2]), elev=ft(r[3]))
            if r[0] != "4": out.append({"type": "MARKER", "kind": "O" if r[0] == "7" else "M", "ap": ap, "rwy": rwy, **at, "course": float(r[6])}); continue
            b = {"type": "ILS", "id": r[7], "ap": ap, "rwy": rwy, "mhz": int(r[4]) / 100, **at, "course": float(r[6]), "range": int(r[5])}
            for q in near:
                if q[7] != r[7] or " ".join(q[8].split()[:2]) != place: continue
                if q[0] == "6": b["gs"] = {"lat": float(q[1]), "lon": float(q[2]), "angle": int(q[6][:3]) / 100}
                if q[0] == "12": b["dme"] = {"lat": float(q[1]), "lon": float(q[2]), "elev": ft(q[3])}
            out.append({**b, **FIX.get(r[7], {})})
        out.sort(key=lambda b: (["VOR", "DME", "NDB", "ILS", "MARKER"].index(b["type"]), b.get("id", "")))
        with open(os.path.join(ROOT, region, "navaids.json"), "w", encoding="utf-8") as f: f.write("[\n " + ",\n ".join(json.dumps(b, ensure_ascii=False) for b in out) + "\n]\n")
        print(region, len(out))

main(*sys.argv[1:])
