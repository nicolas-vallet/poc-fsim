#!/usr/bin/env python3
"""First draft of the aerodromes of Provence and Corsica: data/<region>/airports.json

usage: python3 tools/build_coast_airports.py overture_provence.json overture_corse.json       then tools/build_airports.py <region>

MAJOR   thresholds, displaced thresholds, elevations, lights and PAPI typed from the text of the French AIP, AD 2.12 and 2.14
        (Marseille 19 March 2026; Ajaccio, Calvi, Hyères, Avignon 6 August 2026; Figari 9 July 2026; Nice, Cannes, Bastia 12 June 2025)
MINOR   runways measured on OpenStreetMap, lights assumed: none
The two other files are the class « airport » of Overture Maps, theme infrastructure, drawn from OpenStreetMap (ODbL 1.0):
named taxiways and gates. See tools/fetch_overture.py.
"""
import json, math, os, sys
from shapely.geometry import shape, LineString, Point
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data")
def dms(t): a, b, c = t.split(); return round(float(a) + float(b) / 60 + float(c) / 3600, 7)
def end(name, lat, lon, ft, disp=None, **k):
    e = dict(name=name, lat=dms(lat), lon=dms(lon), ft=ft, **k)
    if disp: la, lo = dms(disp[0]), dms(disp[1]); e["disp"] = round(math.hypot((la - e["lat"]) * 111100, (lo - e["lon"]) * 111320 * math.cos(math.radians(la))))
    return e
R = lambda a, b, width, **k: dict(a=a, b=b, width=width, **k)
LIT = dict(lights=True, papi=True); NO = dict(approach=[])
MAJOR = {"provence": [
    dict(id="LFMN", name="Nice Côte d’Azur", short="Nice", towered=True, major=True, runways=[
        R(end("04L", "43 39 06.50", "7 12 14.55", 10, ("43 39 08.57", "7 12 17.38"), papi=3.0), end("22R", "43 40 06.76", "7 13 37.42", 10, ("43 40 05.44", "7 13 35.60"), glide=3.2, **NO), 45, centre=30, **LIT),
        R(end("04R", "43 38 48.26", "7 12 08.98", 10, papi=3.0), end("22L", "43 39 56.19", "7 13 42.40", 12, glide=3.2, **NO), 45, centre=30, edge=50, **LIT)]),
    dict(id="LFML", name="Marseille Provence", short="Marseille", towered=True, major=True, runways=[
        R(end("13R", "43 26 27.32", "5 12 12.77", 8, **NO), end("31L", "43 25 33.11", "5 13 27.67", 64, ("43 25 35.51", "5 13 24.36"), glide=4, **NO), 45, **LIT),
        R(end("13L", "43 26 56.90", "5 11 50.34", 9, ("43 26 49.25", "5 12 01.22"), approach=["cat1", 420], bars=True, touchdown=True), end("31R", "43 25 38.14", "5 13 42.44", 70, ("43 25 52.98", "5 13 21.32"), glide=4, approach=["cat1", 900], bars=True), 45, centre=15, **LIT)]),
    dict(id="LFTH", name="Toulon-Hyères", short="Hyères", towered=True, major=True, runways=[
        R(end("13", "43 06 04.37", "6 08 26.74", 11, ("43 06 00.09", "6 08 32.57"), nopapi=True, **NO), end("31", "43 05 22.90", "6 09 23.17", 5, ("43 05 25.40", "6 09 19.78"), **NO), 45, **LIT),
        R(end("05", "43 05 40.25", "6 08 28.35", 5, ("43 05 44.52", "6 08 35.62"), glide=3.5, flash=True, **NO), end("23", "43 06 21.98", "6 09 39.43", 6, **NO), 45, **LIT)]),
    dict(id="LFMV", name="Avignon Caumont", short="Avignon", towered=True, major=True, runways=[
        R(end("17", "43 54 56.16", "4 53 58.54", 115, ("43 54 49.80", "4 54 00.26"), **NO), end("35", "43 53 56.41", "4 54 14.67", 124, ("43 54 06.26", "4 54 12.01"), **NO), 45, edge=50, **LIT)]),
    dict(id="LFMD", name="Cannes Mandelieu", short="Cannes", towered=True, major=True, runways=[
        R(end("04", "43 32 36.28", "6 57 12.14", 7, ("43 32 38.34", "6 57 14.99"), **NO), end("22", "43 32 53.80", "6 57 36.42", 10, ("43 32 53.17", "6 57 35.54"), **NO), 18, lights=False, papi=False),
        R(end("17", "43 33 15.90", "6 56 58.96", 14, ("43 33 12.05", "6 56 59.64"), glide=4, **NO), end("35", "43 32 26.41", "6 57 07.73", 7, ("43 32 35.47", "6 57 06.12"), glide=4, **NO), 45, **LIT)]),
], "corse": [
    dict(id="LFKJ", name="Ajaccio Napoléon Bonaparte", short="Ajaccio", towered=True, major=True, runways=[
        R(end("02", "41 54 46.0", "8 47 43.8", 15, **NO), end("20", "41 55 53.6", "8 48 25.9", 19, ("41 55 47.4", "8 48 22.0"), glide=3.7, **NO), 45, **LIT)]),
    dict(id="LFKB", name="Bastia Poretta", short="Bastia", towered=True, major=True, runways=[
        R(end("16", "42 33 48.85", "9 28 44.96", 13, **NO), end("34", "42 32 30.60", "9 29 17.78", 26, **NO), 45, **LIT)]),
    dict(id="LFKC", name="Calvi Sainte-Catherine", short="Calvi", towered=True, major=True, runways=[
        R(end("18", "42 32 28.24", "8 47 34.59", 65, flash=True, **NO), end("36", "42 31 13.51", "8 47 34.90", 210, ("42 31 19.80", "8 47 34.87"), glide=3.5, **NO), 45, **LIT)]),
    dict(id="LFKF", name="Figari Sud-Corse", short="Figari", towered=True, major=True, runways=[
        R(end("05", "41 29 41.00", "9 05 09.64", 40, ("41 29 42.32", "9 05 11.55"), glide=3.5, flash=True, **NO), end("23", "41 30 35.29", "9 06 28.55", 85, glide=3.5, flash=True, **NO), 45, **LIT)]),
]}
# parking stands read on the aerial photographs of the IGN: rows from one nose to another, number, heading, half of the wing span in metres
ROWS = {
    "LFMN": [[7.206483, 43.66228, 7.206694, 43.660197, 5, 265, 18], [7.207008, 43.6598, 7.199, 43.669, 1, 262, 18], [7.206905, 43.659328, 7.199, 43.669, 1, 296, 18], [7.206454, 43.658979, 7.199, 43.669, 1, 330, 18], [7.205664, 43.658502, 7.20476, 43.657787, 3, 312, 18], [7.208741, 43.663925, 7.213259, 43.664282, 7, 350, 18], [7.21436, 43.664629, 7.216295, 43.665753, 4, 320, 18], [7.208205, 43.662464, 7.208487, 43.660932, 5, 262, 18], [7.20956, 43.662566, 7.2098, 43.661361, 4, 82, 18], [7.211226, 43.660708, 7.214699, 43.663281, 6, 315, 18], [7.216153, 43.664119, 7.218765, 43.665814, 4, 315, 18], [7.220177, 43.66706, 7.221306, 43.66803, 4, 315, 10]],
    "LFML": [[5.219636, 43.441789, 5.222848, 43.439508, 7, 46, 18], [5.217725, 43.443102, 5.216578, 43.442134, 3, 130, 18], [5.218275, 43.442624, 5.217205, 43.441711, 3, 310, 18], [5.22346, 43.438952, 5.223521, 43.438462, 2, 90, 18], [5.224301, 43.438896, 5.224332, 43.438407, 2, 270, 18], [5.216501, 43.446129, 5.217113, 43.44653, 2, 330, 18], [5.220447, 43.439096, 5.221059, 43.438651, 1, 315, 18]],
    "LFKB": [[9.481305, 42.548812, 9.482309, 42.545712, 7, 253, 18]],
    "LFKC": [[8.79073, 42.526274, 8.790777, 42.524732, 4, 290, 18]],
    "LFKF": [[9.097024, 41.499184, 9.09827, 41.500015, 3, 140, 18]],
    "LFMD": [[6.95261, 43.552585, 6.95279, 43.550463, 5, 80, 9], [6.95351, 43.54777, 6.953802, 43.545893, 4, 80, 10]],
}
# id, name, width, then for each runway its two names and a point near the middle of each piece of it on the map
MINOR = {"provence": [("LFTZ", "La Môle Saint-Tropez", 30, [("06", "24")]), ("LFMQ", "Le Castellet", 30, [("12", "30")]), ("LFMA", "Aix-Les Milles", 30, [("14", "32")]), ("LFNA", "Gap-Tallard", 30, [("02", "20")]),
                      ("LFTF", "Cuers-Pierrefeu", 30, [("11", "29")]), ("LFMI", "Istres-Le Tubé", 60, [("15", "33")]), ("LFMY", "Salon-de-Provence", 45, [("16", "34")]), ("LFMR", "Barcelonnette Saint-Pons", 30, [("09", "27")]),
                      ("LFMC", "Le Luc-Le Cannet", 30, [("09", "27"), ("13", "31")])],
         "corse": [("LFKS", "Solenzara", 45, [("18", "36")]), ("LFKO", "Propriano Tavaria", 30, [("09", "27")]), ("LFKT", "Corte", 20, [("12", "30")])]}
PAVED = dict(LFTZ=(6.482, 43.206), LFMQ=(5.785, 43.253), LFMA=(5.367, 43.505), LFNA=(6.037, 44.454), LFTF=(6.127, 43.248), LFMI=(4.924, 43.523), LFMY=(5.109, 43.607), LFMR=(6.609, 44.387), LFMC=(6.385, 43.384), LFKS=(9.405, 41.924), LFKO=(8.89, 41.661), LFKT=(9.19, 42.291))
GLIDE = dict(LFTZ=4.5, LFKT=4.5, LFMR=4, LFNA=4, LFKO=4)          # steeper than 3° for the hills around: our choice, no PAPI there

def longest(lines, a, b):
    """The ends of a runway drawn in several pieces, along its own axis"""
    k = math.cos(math.radians(lines[0].coords[0][1])); main = max(lines, key=lambda l: l.length); (x, y), (X, Y) = main.coords[0], main.coords[-1]; u = ((X - x) * k, Y - y); L = math.hypot(*u); u = (u[0] / L, u[1] / L)
    pts = [p for l in lines for p in (l.coords[0], l.coords[-1])]; t = [((p[0] - x) * k * u[0] + (p[1] - y) * u[1], abs(-(p[0] - x) * k * u[1] + (p[1] - y) * u[0])) for p in pts]; t = [s for s, off in t if off < 1.5e-4]; e = [(x + u[0] * s / k, y + u[1] * s) for s in (min(t), max(t))]
    want = int(a[:2]) * 10; got = math.degrees(math.atan2(e[1][0] * k - e[0][0] * k, e[1][1] - e[0][1])) % 360
    return e if abs((got - want + 180) % 360 - 180) < 90 else e[::-1]

def main(files):
    for region, f in zip(("provence", "corse"), files):
        rows = json.load(open(f)); out = list(MAJOR[region])
        for id, name, width, runs in MINOR[region]:
            at = PAVED[id]; near = [(r, shape(r["geometry"])) for r in rows if r["class"] == "runway"]; near = [(r, g) for r, g in near if g.geom_type == "LineString" and abs(g.centroid.x - at[0]) < .02 and abs(g.centroid.y - at[1]) < .02]
            ap = dict(id=id, name=name, runways=[])
            for a, b in runs:
                q = max((g for r, g in near if r["source_tags"].get("ref", "").replace("-", "/") == f"{a}/{b}" and r["source_tags"].get("surface") in ("asphalt", "concrete", "paved")), key=lambda g: g.length); (x, y), (X, Y) = q.coords[0], q.coords[-1]; line = LineString([(x - (X - x), y - (Y - y)), (X + X - x, Y + Y - y)])
                same = [g for r, g in near if r["source_tags"].get("surface") in ("asphalt", "concrete", "paved", None) and line.distance(Point(g.coords[0])) < 1e-4 and line.distance(Point(g.coords[-1])) < 1e-4]
                e = longest(same, a, b); ap["runways"].append(dict(a=dict(name=a, lat=round(e[0][1], 7), lon=round(e[0][0], 7)), b=dict(name=b, lat=round(e[1][1], 7), lon=round(e[1][0], 7)), width=width, lights=False, papi=False, **({"glide": GLIDE[id]} if id in GLIDE else {})))
            out.append(ap)
        for ap in out:
            if ap["id"] in ROWS: ap["rows"] = ROWS[ap["id"]]
            for r in ap["runways"]:
                r["margin"] = 30; r["ramp"] = 70      # the sea is near, and the relief already fine: level no more than the strip
                for e in (r["a"], r["b"]):
                    if e.pop("nopapi", None): e["papi"] = 0
            run = [LineString([(r["a"]["lon"], r["a"]["lat"]), (r["b"]["lon"], r["b"]["lat"])]) for r in ap["runways"]]; zone = run[0].union(run[-1]).buffer(.014); ap["taxi"] = []; ap["gates"] = []
            for r in rows:
                g = shape(r["geometry"])
                if not g.within(zone): continue
                ref = (r["source_tags"].get("ref") or "").replace(" ", "")
                if r["class"] in ("taxiway", "taxilane") and g.geom_type == "LineString" and len(g.coords) > 1: ap["taxi"].append(dict(w=float(str(r["source_tags"].get("width") or 15).split()[0]), **({"name": ref} if ref and len(ref) < 5 else {}), pts=[[round(x, 7), round(y, 7)] for x, y in g.coords]))
                if r["class"] == "airport_gate" and ap.get("major") and ref: ap["gates"].append([ref, round(g.x, 6), round(g.y, 6)])
            if not ap["gates"]: del ap["gates"]
        json.dump(out, open(os.path.join(ROOT, region, "airports.json"), "w"), ensure_ascii=False)
        for ap in out: print(ap["id"], len(ap["taxi"]), "voies", [(r["a"]["name"], r["a"].get("disp"), r["b"]["name"], r["b"].get("disp"), round(LineString([(r["a"]["lon"] * .7235, r["a"]["lat"]), (r["b"]["lon"] * .7235, r["b"]["lat"])]).length * 111200)) for r in ap["runways"]])
main(sys.argv[1:])
