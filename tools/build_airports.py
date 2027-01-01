#!/usr/bin/env python3
"""Real outlines of the French aerodromes, from BD TOPO of the IGN (data.geopf.fr, Licence Ouverte 2.0).

usage: python3 tools/build_airports.py        needs shapely, rasterio, numpy

Rewrites, in data/alpes/airports.json, what the IGN knows better than a hand can trace: paving (runways, taxiways and
aprons as polygons), buildings near it, and for the altiports the profile of the runway, read in RGE ALTI.
Run it after tools/build_data.py. Names, lights, published elevations and the lines of the taxiways are left as they are.
"""
import json, math, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from shapely.geometry import shape, LineString, Point
from shapely import transform
from shapely.ops import unary_union

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data/alpes/airports.json")

def wfs(layer, box):
    q = dict(SERVICE="WFS", VERSION="2.0.0", REQUEST="GetFeature", TYPENAMES="BDTOPO_V3:" + layer, OUTPUTFORMAT="application/json", SRSNAME="CRS:84", COUNT=5000, BBOX=",".join(map(str, box)) + ",CRS:84")
    return json.load(urllib.request.urlopen("https://data.geopf.fr/wfs/ows?" + urllib.parse.urlencode(q), timeout=90))["features"]

def heights(pts):
    q = dict(SERVICE="WMS", VERSION="1.3.0", REQUEST="GetMap", LAYERS="ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES", STYLES="", CRS="EPSG:4326", FORMAT="image/x-bil;bits=32")
    lo, la = np.array(pts).T; w, e, s, n = lo.min() - 1e-4, lo.max() + 1e-4, la.min() - 1e-4, la.max() + 1e-4; W, H = round((e - w) * 77900), round((n - s) * 111150)
    a = np.frombuffer(urllib.request.urlopen("https://data.geopf.fr/wms-r?" + urllib.parse.urlencode({**q, "BBOX": f"{s},{w},{n},{e}", "WIDTH": W, "HEIGHT": H}), timeout=90).read(), "<f4").reshape(H, W)
    return [float(np.median(a[max(0, int((n - y) * 111150) - 2):int((n - y) * 111150) + 3, max(0, int((x - w) * 77900) - 2):int((x - w) * 77900) + 3])) for x, y in pts]

def one(ap):
    if not ap["id"].startswith("LF"): return
    r0 = ap["runways"][0]; O = (r0["a"]["lon"], r0["a"]["lat"]); kx, ky = 111320 * math.cos(math.radians(O[1])), 111150
    to = lambda x, y: ((x - O[0]) * kx, (y - O[1]) * ky); flat = lambda g: transform(shape(g), lambda c: (c - O) * (kx, ky)).buffer(0); back = lambda p: [round(p[0] / kx + O[0], 7), round(p[1] / ky + O[1], 7)]
    P = lambda e: Point(to(e["lon"], e["lat"])); run = [LineString([P(r["a"]), P(r["b"])]) for r in ap["runways"]]
    near = unary_union(run).buffer(900); box = (*back(near.bounds[:2]), *back(near.bounds[2:]))
    hard = unary_union([flat(f["geometry"]) for f in wfs("piste_d_aerodrome", box) if f["properties"]["nature"] == "Piste en dur"])
    hard = [g.simplify(.4) for g in getattr(hard, "geoms", [hard]) if g.area > 300 and g.intersects(unary_union(run).buffer(600))]
    for r, l in zip(ap["runways"], run):
        if not ap.get("altiport"): continue
        # the painted ends stand on the paving: slide, then cut
        a, b = np.array(l.coords); u = (b - a) / l.length; c = LineString([a - u * 80, b + u * 80]).intersection(max(hard, key=lambda g: g.intersection(l.buffer(5)).area))
        t = sorted((np.array(q) - a) @ u for g in getattr(c, "geoms", [c]) for q in g.coords); d = min(max(t[0] - 0, 0), 60) if t[0] > 0 else min(0, t[-1] - l.length)
        s0, s1 = max(t[0], d), min(t[-1], l.length + d); n = round((s1 - s0) / 25); a, b = a + u * s0, a + u * s1
        h = heights([back(a + (b - a) * i / n) for i in range(n + 1)]); L = s1 - s0
        for k, q, z in (("a", a, h[0]), ("b", b, h[-1])): (lo, la) = back(q); r[k].update(lat=la, lon=lo, ft=round(z / .3048))
        r["profile"] = [[round(L * i / n), round(z, 1)] for i, z in enumerate(h)]
        print(ap["id"], f"piste {L:.0f} m, {h[0]:.1f} à {h[-1]:.1f} m, pente maximale {max(abs(np.diff(h))) / (L / n):.1%}")
    ap["paving"] = [[[back(q) for q in ring.coords[:-1]] for ring in (g.exterior, *g.interiors)] for g in hard]
    zone = unary_union(hard); out = []
    for t in ap.get("taxi", []):                 # lines: back to the middle of the taxiway, where it is one
        p = []
        for i, (a, b) in enumerate(zip(t["pts"], t["pts"][1:])):
            a, b = np.array(to(*a)), np.array(to(*b)); l = math.dist(a, b); u = (b - a) / l; v = np.array([-u[1], u[0]]); n = max(1, round(l / 25))
            for k in range(n + (i == len(t["pts"]) - 2)):
                q = a + (b - a) * k / n; c = LineString([q - v * 30, q + v * 30]).intersection(zone); c = min(getattr(c, "geoms", [c]), key=lambda g: g.distance(Point(q)), default=None)
                p.append(np.array(c.centroid.coords[0]) if c is not None and 5 < c.length < 28 else q)
        t["pts"] = [back(q) for q in LineString(p).simplify(.5).coords]
    for f in wfs("batiment", box):
        g = flat(f["geometry"]); p = f["properties"]
        if g.is_empty or g.area < 90 or g.distance(zone) > 160 or g.intersection(unary_union([l.buffer(r["width"] / 2 + 5) for l, r in zip(run, ap["runways"])])).area > 0: continue
        q = list(g.minimum_rotated_rectangle.exterior.coords); e = [(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]) for i in (0, 1)]; w, d = (math.hypot(*v) for v in e); k = math.sqrt(g.area / (w * d)); c = g.centroid
        h = p.get("hauteur") or 6; kind = "tower" if "Tour" in (p.get("nature") or "") and h > 9 else "hangar" if (p.get("nature") or "").startswith("Industriel") else "terminal"
        out.append((-g.area, dict(kind=kind, c=back((c.x, c.y)), w=round(w * k, 1), d=round(d * k, 1), h=round(max(h, 3), 1), hdg=round(math.degrees(math.atan2(e[1][0], e[1][1])) % 180, 1))))
    ap["buildings"] = [b for _, b in sorted(out, key=lambda o: o[0])[:90]]; ap.pop("aprons", None)
    print(ap["id"], len(ap["paving"]), "surfaces,", len(ap["buildings"]), "bâtiments")

A = json.load(open(FILE))
with ThreadPoolExecutor(6) as ex: list(ex.map(one, A))
open(FILE, "w").write("[\n" + ",\n".join(" " + json.dumps(a, ensure_ascii=False) for a in A) + "\n]\n")
