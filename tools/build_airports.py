#!/usr/bin/env python3
"""Real outlines of the French aerodromes, from BD TOPO of the IGN (data.geopf.fr, Licence Ouverte 2.0).

usage: python3 tools/build_airports.py [region ...]        needs shapely, rasterio, numpy

Rewrites, in data/alpes/airports.json, what the IGN knows better than a hand can trace: paving (runways, taxiways and
aprons as polygons), buildings near it, and for the altiports the profile of the runway, read in RGE ALTI. A large
aerodrome (`major`) keeps the true outline of its buildings, and gets its holding points and its parking stands, worked
out from the taxiways (see tools/build_coast_airports.py).
Run it after tools/build_data.py. Names, lights, published elevations and the lines of the taxiways are left as they are.
"""
import json, math, os, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from shapely.geometry import shape, LineString, Point
from shapely import transform
from shapely.ops import unary_union

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data/{}/airports.json")

def wfs(layer, box):
    q = dict(SERVICE="WFS", VERSION="2.0.0", REQUEST="GetFeature", TYPENAMES="BDTOPO_V3:" + layer, OUTPUTFORMAT="application/json", SRSNAME="CRS:84", COUNT=5000, BBOX=",".join(map(str, box)) + ",CRS:84")
    for k in range(4):
        try: return json.load(urllib.request.urlopen("https://data.geopf.fr/wfs/ows?" + urllib.parse.urlencode(q), timeout=90))["features"]
        except OSError:
            if k == 3: raise

def heights(pts):
    q = dict(SERVICE="WMS", VERSION="1.3.0", REQUEST="GetMap", LAYERS="ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES", STYLES="", CRS="EPSG:4326", FORMAT="image/x-bil;bits=32")
    lo, la = np.array(pts).T; w, e, s, n = lo.min() - 1e-4, lo.max() + 1e-4, la.min() - 1e-4, la.max() + 1e-4; W, H = round((e - w) * 77900), round((n - s) * 111150)
    a = np.frombuffer(urllib.request.urlopen("https://data.geopf.fr/wms-r?" + urllib.parse.urlencode({**q, "BBOX": f"{s},{w},{n},{e}", "WIDTH": W, "HEIGHT": H}), timeout=90).read(), "<f4").reshape(H, W)
    return [float(np.median(a[max(0, int((n - y) * 111150) - 2):int((n - y) * 111150) + 3, max(0, int((x - w) * 77900) - 2):int((x - w) * 77900) + 3])) for x, y in pts]

def level(r, l, back):
    """Heights of a long runway: kept as a profile where it is not one even slope"""
    a, b = np.array(l.coords); n = max(4, round(l.length / 50)); h = np.array(heights([back(a + (b - a) * i / n) for i in range(n + 1)])); k = np.array([1, 2, 3, 2, 1]) / 9
    h = np.convolve(np.pad(h, 2, mode="edge"), k, "valid"); even = np.linspace(h[0], h[-1], n + 1)
    for e, z in (("a", h[0]), ("b", h[-1])):
        if "ft" not in r[e]: r[e]["ft"] = round(z / .3048)
    h += np.linspace(r["a"]["ft"] * .3048 - h[0], r["b"]["ft"] * .3048 - h[-1], n + 1)          # the ends stand where the country says
    if abs(h - np.linspace(h[0], h[-1], n + 1)).max() > .6: r["profile"] = [[round(l.length * i / n), round(float(z), 1)] for i, z in enumerate(h)]
    print(r["a"]["name"], f"{l.length:.0f} m, {h[0]:.1f} à {h[-1]:.1f} m", "profil" if "profile" in r else "")

def major(ap, run, zone, hard, flat, to, back, box):
    """Taxiways by name, holding points, stands and the true shape of the buildings"""
    lines = [(t, LineString([to(*p) for p in t["pts"]])) for t in ap["taxi"]]; lines = [(t, l) for t, l in lines if l.length > 4 and l.centroid.distance(zone) < 60]
    strip = [l.buffer(r["width"] / 2, cap_style=2) for l, r in zip(run, ap["runways"])]; ap["holds"] = []; ap["stands"] = []
    # where a taxiway comes within 90 m of the axis of a runway (75 m on a narrow strip): one line to hold at, for each way in
    for r, axis in zip(ap["runways"], run):
        for far in (90, 75, 60, 45):
            ring = axis.buffer(far).exterior; got = []
            for t, l in lines:
                c = l.intersection(ring)
                for p in getattr(c, "geoms", [c]):
                    if p.geom_type != "Point" or not zone.buffer(2).contains(p): continue
                    s = l.project(p); a, b = (np.array(l.interpolate(max(0, min(l.length, s + d))).coords[0]) for d in (-6, 6)); u = (b - a) / max(math.dist(a, b), .1); q = np.array(axis.interpolate(axis.project(p)).coords[0]) - np.array(p.coords[0])
                    if u @ q < 0: u = -u
                    if abs(u @ q) / math.hypot(*q) < .35: continue                    # runs along the runway
                    name = t.get("name") or next((o["name"] for o, m in lines if o.get("name") and m.distance(p) < 25), "")
                    if all(p.distance(Point(g[1])) > 30 for g in got): got.append((name, p.coords[0], u))
            if len(got) >= 2: break
        for name, p, u in got:
            if any(math.dist(p, to(*h["at"])) < 25 for h in ap["holds"]) or any(s.contains(Point(p)) for s in strip): continue
            ap["holds"].append(dict(**({"name": name} if name else {}), rwy=f'{r["a"]["name"]}-{r["b"]["name"]}', at=back(p), hdg=round(math.degrees(math.atan2(u[0], u[1])) % 360, 1)))
    # buildings, by their outline
    out = []; solid = []
    for f in wfs("batiment", box):
        g = flat(f["geometry"]); p = f["properties"]
        if g.is_empty or g.area < 60 or g.distance(zone) > 260 or any(g.intersects(s) for s in strip): continue
        solid.append(g); g = g.simplify(.6); h = p.get("hauteur") or 6; n = p.get("nature") or ""; kind = "tower" if "Tour" in n and h > 9 else "hangar" if n.startswith("Industriel") or "agricole" in n else "terminal"
        if kind == "hangar" and any(g.distance(Point(to(*e[1:]))) < 30 for e in ap.get("gates", [])): kind = "terminal"      # passengers board from it
        for q in getattr(g, "geoms", [g]):
            if q.area > 40: out.append((-q.area, dict(kind=kind, h=round(max(h, 3), 1), ring=[back(c) for c in q.exterior.coords[:-1]], **({"holes": [[back(c) for c in i.coords[:-1]] for i in q.interiors if len(i.coords) > 3]} if q.interiors else {}))))
    ap["buildings"] = [b for _, b in sorted(out, key=lambda o: o[0])[:420]]; ap.pop("aprons", None); built = unary_union(solid)
    # stands: a taxiway that stops on the paving, away from the runways, is where somebody parks. A nose at the building, or the way the line points
    ends = [(t, l, c, c2) for t, l in lines for c, c2 in ((l.coords[0], l.interpolate(min(15, l.length)).coords[0]), (l.coords[-1], l.interpolate(max(0, l.length - 15)).coords[0]))]; names = ap.pop("gates", [])
    for lo, la, LO, LA, n, hdg, r in ap.pop("rows", []):           # placed by hand, kept where they really are on the paving, clear of walls and of one another
        u = np.array([math.sin(math.radians(hdg)), math.cos(math.radians(hdg))])
        for i in range(n):
            c = np.array(to(lo + (LO - lo) * i / max(1, n - 1), la + (LA - la) * i / max(1, n - 1))); body = Point(c - u * r).buffer(r * .9)
            for _ in range(12):
                if built.distance(Point(c)) > 4 and built.intersection(body).area < 1: break
                c = c - u * 2; body = Point(c - u * r).buffer(r * .9)
            if zone.buffer(3).contains(Point(c - u * r)) and built.intersection(body).area < 1 and all(math.dist(c - u * r, np.array(to(*s["at"])) - s["r"] * np.array([math.sin(math.radians(s["hdg"])), math.cos(math.radians(s["hdg"]))])) > (r + s["r"]) * .9 for s in ap["stands"]): ap["stands"].append(dict(at=back(c), hdg=hdg % 360, r=r, busy=1))
            else: print("  ", ap["id"], "poste écarté", i, hdg)
    for t, l, c, c2 in ends:
        p = Point(c)
        if any(m is not l and m.distance(p) < 3 for _, m in lines) or any(math.dist(c, to(*s["at"])) < 45 for s in ap["stands"]) or not zone.contains(p) or unary_union(run).distance(p) < 190: continue
        u = np.array(c) - np.array(c2); u /= max(math.hypot(*u), .1); wall = built.distance(p); free = min((math.dist(c, to(*s["at"])) for s in ap["stands"]), default=99)
        size = next((k for k in (18, 12, 6) if free > 2 * k + 2 and wall > 3 and built.intersection(Point(np.array(c) - u * k).buffer(k * .95)).area < 1), 0)
        if size: ap["stands"].append(dict(at=back(c), hdg=round(math.degrees(math.atan2(u[0], u[1])) % 360, 1), r=size, **({"name": t["name"]} if t.get("name", "").isdigit() else {})))
    near = [(math.dist(to(x, y), to(*s["at"])), i, n) for n, x, y in names for i, s in enumerate(ap["stands"])]; used = set()
    for d, i, n in sorted(near):
        if d < 70 and "name" not in ap["stands"][i] and n not in used: ap["stands"][i]["name"] = n; used.add(n)
    if names: ap["gates"] = names
    ap["taxi"] = [dict(**{k: v for k, v in t.items() if k != "pts"}, pts=[back(q) for q in l.simplify(.15).coords]) for t, l in lines]
    print(ap["id"], len(ap["paving"]), "surfaces,", len(ap["taxi"]), "voies,", len(ap["holds"]), "points d'arrêt,", len(ap["stands"]), "postes dont", len(used), "nommés,", len(ap["buildings"]), "bâtiments")

def one(ap):
    if not ap["id"].startswith("LF"): return
    r0 = ap["runways"][0]; O = (r0["a"]["lon"], r0["a"]["lat"]); kx, ky = 111320 * math.cos(math.radians(O[1])), 111150
    to = lambda x, y: ((x - O[0]) * kx, (y - O[1]) * ky); flat = lambda g: transform(shape(g), lambda c: (c - O) * (kx, ky)).buffer(0); back = lambda p: [round(p[0] / kx + O[0], 7), round(p[1] / ky + O[1], 7)]
    P = lambda e: Point(to(e["lon"], e["lat"])); run = [LineString([P(r["a"]), P(r["b"])]) for r in ap["runways"]]
    near = unary_union(run).buffer(900); box = (*back(near.bounds[:2]), *back(near.bounds[2:]))
    hard = unary_union([flat(f["geometry"]) for f in wfs("piste_d_aerodrome", box) if f["properties"]["nature"] == "Piste en dur"])
    hard = [g.simplify(.4) for g in getattr(hard, "geoms", [hard]) if g.area > 300 and g.intersects(unary_union(run).buffer(600))]
    for r, l in zip(ap["runways"], run):
        if not ap.get("altiport"): level(r, l, back); continue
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
    if "gates" in ap or ap.get("major"): return major(ap, run, zone, hard, flat, to, back, box)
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

for region in sys.argv[1:] or ["alpes"]:
    A = json.load(open(FILE.format(region)))
    with ThreadPoolExecutor(6) as ex: list(ex.map(one, A))
    open(FILE.format(region), "w").write("[\n" + ",\n".join(" " + json.dumps(a, ensure_ascii=False) for a in A) + "\n]\n")
