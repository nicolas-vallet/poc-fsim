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
import csv, gzip, json, math, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data")
BOX = {"alpes": (5.3, 7.9, 44.6, 46.8), "salta": (-66.9, -64.6, -26.6, -23.9), "provence": (4.4, 8.2, 42.7, 45.0), "corse": (7.9, 10.2, 40.8, 43.5)}
VAR = {"alpes": 3.0, "salta": -5.1, "provence": 3.2, "corse": 3.5}
ILS = {"LFLB 18": "18", "LIMW 27": "27", "LSGG 05": "04", "LSGG 23": "22", "LSGS 25L": "25", "SASA 02": "02", "SASJ 33": "34", "LFMI 15": "15", "LFMI 16": "15", "LFMY 16": "16", "LFKS 18": "18", "LFMC 09": "09"}      # runways since renumbered
GONE = {*(("provence", i) for i in ("DGN", "IS", "LEZ", "MJ", "MS", "NC", "SCL", "SNE")),      # no longer in the AIP (ENR 4.1 and AD 2.19, 2026)
        *(("corse", i) for i in ("DGN", "IS", "LEZ", "MJ", "MS", "NC", "SCL", "SNE")),
        ("provence", "ML"), ("corse", "RO"),      # the DME of an ILS, written below ; the same frequency as RB, its newer name
        ("alpes", "LNP"),         # replaced by LTP
        ("alpes", "AT")}          # Annecy: no beacon and no ILS left in its AIP page (AD 2.19, 2026), so ANM is not in ILS above
FIX = {                           # what the airport's own page gives
    "CY": {"range": 25, "sector": 10},                                                                           # AIP France, August 2026
    "ISI": {"range": 30, "sector": 8, "width": 2, "gs": {"lat": 46.231861, "lon": 7.385333, "angle": 6.0}},      # AIP Switzerland, March 2020: the glide aerial stands 3.8 km before the runway
    "IAOS": {"gs": {"lat": 45.74, "lon": 7.3736, "angle": 5.0}},      # nav.dat puts it on the axis before the threshold: moved to cross the threshold at 15 m (our estimate)
    "AVN": {"mhz": 114.6, "dme": True}, "ALM": {"khz": 413},                                                     # AIP France, 2026
    "SIO": {"var": 2.0}, "JUJ": {"var": -5.4},
}
# AIP France, AD 2.19, July and August 2026: what the landing systems of the coast are now, in place of nav.dat.
# airport, runway, name, MHz, aerial of the localizer, of the glide path with its angle, of the DME ; "loc": the DME stands with the localizer
dms = lambda t: round(sum(float(v) / 60 ** i for i, v in enumerate(t.split())), 6)
AIP = {
    "provence": [("LFMN", "04L", "NI", 109.95, "43 40 10.2", "7 13 42.2", ("43 39 17.5", "7 12 22.0", 3)),
                 ("LFMN", "04R", "NA", 110.7, "43 40 03.8", "7 13 44.6", ("43 38 52.1", "7 12 21.9", 3)),
                 ("LFML", "13L", "ML", 110.3, "43 25 31.9", "5 13 51.3", ("43 26 39.3", "5 12 07.7", 3)),
                 ("LFML", "13R", "MCE", 108.3, "43 25 29.3", "5 13 32.9", ("43 26 17.6", "5 12 18.7", 3)),
                 ("LFML", "31R", "MPV", 111.15, "43 26 59.0", "5 11 47.3", ("43 25 56.7", "5 13 08.4", 4)),
                 ("LFTH", "05", "HY", 108.1, "43 06 24.0", "6 09 42.8", ("43 05 46.2", "6 08 46.9", 3.5)),
                 ("LFMD", "35", "CMD", 110.35, "43 33 23.5", "6 56 57.6", None)],
    "corse": [("LFKJ", "02", "AC", 110.3, "41 55 58", "8 48 29", ("41 54 54", "8 47 55", 3)),
              ("LFKB", "34", "BP", 111.35, "42 34 05.4", "9 28 38.0", ("42 32 41.6", "9 29 18.9", 3)),
              ("LFKF", "23", "GR", 110.5, "41 29 42.1", "9 05 05.5", ("41 30 32.2", "9 06 16.4", 3.5)),
              ("LFKC", "18", "CLI", 109.5, "42 31 05.6", "8 47 34.9", None)]}
def landing(region):
    """The ILSs of the AIP. Course: from the threshold of airports.json to the aerial, which stands on the axis, or near it when the beam is offset"""
    fields = {a["id"]: a for a in json.load(open(os.path.join(ROOT, region, "airports.json"), encoding="utf-8"))} if region in AIP else {}
    for ap, rwy, id, mhz, la, lo, gs in AIP.get(region, []):
        la, lo = dms(la), dms(lo); ends = [(e, o) for r in fields[ap]["runways"] for e, o in ((r["a"], r["b"]), (r["b"], r["a"])) if e["name"] == rwy]; e, o = ends[0]; k = math.cos(math.radians(e["lat"]))
        L = math.hypot((o["lon"] - e["lon"]) * k, o["lat"] - e["lat"]) * 111100; t = e.get("disp", 0) / L; x, y = e["lon"] + (o["lon"] - e["lon"]) * t, e["lat"] + (o["lat"] - e["lat"]) * t
        b = {"type": "ILS", "id": id, "ap": ap, "rwy": rwy, "mhz": mhz, "lat": la, "lon": lo, "elev": round(e["ft"] * .3048), "course": round(math.degrees(math.atan2((lo - x) * k, la - y)) % 360, 2), "range": 18}
        if gs: b["gs"] = {"lat": dms(gs[0]), "lon": dms(gs[1]), "angle": gs[2]}
        b["dme"] = {"lat": dms(gs[0]) if gs else la, "lon": dms(gs[1]) if gs else lo, "elev": round(e["ft"] * .3048)}
        yield b
NAMES = {"NIZ": "Nice", "MRM": "Marseille", "MTG": "Martigues", "STP": "Saint-Tropez", "AVN": "Avignon", "AJO": "Ajaccio", "BTA": "Bastia", "FGI": "Figari", "CV": "Calvi", "CBY": "Chambéry", "GVA": "Genève", "PAS": "Passeiry", "SPR": "Saint-Prex", "LTP": "La Tour-du-Pin", "FRI": "Fribourg", "TOP": "Turin", "CSL": "Turin Caselle", "CAS": "Turin Caselle", "AMU": "Ambérieu", "SCS": "Aoste", "CH": "Chambéry", "EG": "Grenoble", "OJ": "Jujuy, radioborne extérieure", "OL": "Salta, radioborne extérieure"}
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
            if r[0] not in ("4", "5", "8", "7") or place not in ILS: continue
            ap, rwy = place.split()[0], ILS[place]; at = dict(lat=float(r[1]), lon=float(r[2]), elev=ft(r[3]))
            if r[0] in ("7", "8"): out.append({"type": "MARKER", "kind": "O" if r[0] == "7" else "M", "ap": ap, "rwy": rwy, **at, "course": float(r[6])}); continue
            b = {"type": "ILS", "id": r[7], "ap": ap, "rwy": rwy, "mhz": int(r[4]) / 100, **at, "course": float(r[6]), "range": int(r[5])}
            for q in near:
                if q[7] != r[7] or " ".join(q[8].split()[:2]) != place: continue
                if q[0] == "6": b["gs"] = {"lat": float(q[1]), "lon": float(q[2]), "angle": int(q[6][:3]) / 100}
                if q[0] == "12": b["dme"] = {"lat": float(q[1]), "lon": float(q[2]), "elev": ft(q[3])}
            out.append({**b, **FIX.get(r[7], {})})
        out.extend(landing(region))
        out.sort(key=lambda b: (["VOR", "DME", "NDB", "ILS", "MARKER"].index(b["type"]), b.get("id", "")))
        with open(os.path.join(ROOT, region, "navaids.json"), "w", encoding="utf-8") as f: f.write("[\n " + ",\n ".join(json.dumps(b, ensure_ascii=False) for b in out) + "\n]\n")
        print(region, len(out))

main(*sys.argv[1:])
