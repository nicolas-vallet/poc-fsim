#!/usr/bin/env python3
"""Prepare the terrain, imagery and land cover of the regions.

Every output is one *source* of the catalogue (catalog.json): a layer, an
area, a cell size, a licence and a priority. Each region has its own catalogue,
data/<region>/catalog.json. The engine asks it for the finest source under a
point. Adding a region: an entry in REGIONS here, then data/<region>/region.json,
airports.json and navaids.json.

  python3 -I tools/build_data.py alpes [id or layer ...]

Inputs are open data read straight from public S3 buckets:
  relief      Copernicus DEM GLO-30
  imagery     Sentinel-2 L2A true colour, cloud free (scenes-<region>.json)
  land cover  ESA WorldCover 2021 v200
and, where a country gives finer data:
  France       IGN, RGE ALTI relief and BD ORTHO photographs (data.geopf.fr)
  Switzerland  swisstopo, swissALTI3D relief and SWISSIMAGE photographs (data.geo.admin.ch)
"""
import io, json, os, sys, urllib.parse, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image

os.environ.update(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                  GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1", VSI_CACHE="TRUE")
HERE = os.path.dirname(os.path.abspath(__file__))
DEM = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif"
S2 = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
WC = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"

# id, layer, west, south, east, north, width, height, priority
SALTA = [
    ("relief-noa",      "relief",   -66.65, -26.35, -64.90, -24.15, 1280, 1760, 0),
    ("relief-salta",    "relief",   -65.66, -25.02, -65.30, -24.70, 1200, 1184, 2),
    ("relief-conchas",  "relief",   -66.02, -26.16, -65.50, -25.64, 960, 1056, 1),
    ("relief-cachi",    "relief",   -66.28, -25.22, -65.98, -24.98, 704, 608, 1),
    ("image-noa",       "image",    -66.65, -26.35, -64.90, -24.15, 3072, 4224, 0),
    ("image-salta",     "image",    -65.60, -24.98, -65.34, -24.73, 2624, 2752, 2),
    ("image-conchas",   "image",    -66.02, -26.16, -65.50, -25.64, 1536, 1664, 1),
    ("image-cachi",     "image",    -66.28, -25.22, -65.98, -24.98, 1024, 896, 1),
    ("cover-noa",       "cover",    -66.65, -26.35, -64.90, -24.15, 1536, 2048, 0),
    ("cover-salta",     "cover",    -65.60, -24.98, -65.34, -24.73, 1312, 1376, 2),
]
FIELDS = [
    ("lflp", 6.072, 45.911, 6.126, 45.947), ("lflb", 5.857, 45.619, 5.905, 45.658), ("lflj", 6.556, 45.386, 6.656, 45.420),
    ("lfhm", 6.630, 45.809, 6.669, 45.837), ("lfhu", 6.062, 45.074, 6.104, 45.102), ("lfli", 6.248, 46.181, 6.288, 46.203),
    ("lfka", 6.312, 45.614, 6.345, 45.638), ("lflg", 5.832, 45.206, 5.865, 45.230), ("lfle", 5.959, 45.550, 5.992, 45.573),
    ("lsgs", 7.294, 46.203, 7.360, 46.235),
]
ALPES = [
    ("relief-alpes",      "relief",   5.62, 44.90, 7.55, 46.40, 2560, 2784, 0),
    ("relief-montblanc",  "relief",   6.54, 45.75, 7.08, 46.03, 2784, 2080, 1),
    ("relief-annecy",     "relief",   6.00, 45.75, 6.38, 45.99, 1968, 1776, 1),
    ("relief-chambery",   "relief",   5.76, 45.52, 6.02, 45.81, 1344, 2144, 1),
    ("relief-tarentaise", "relief",   6.46, 45.29, 6.82, 45.51, 1872, 1632, 1),
    ("relief-oisans",     "relief",   5.97, 44.99, 6.37, 45.17, 2096, 1328, 1),
    ("image-alpes",       "image",    5.62, 44.90, 7.55, 46.40, 4096, 4480, 0),
    ("image-montblanc",   "image",    6.56, 45.76, 7.06, 46.02, 3840, 2880, 1),
    ("image-annecy",      "image",    6.02, 45.76, 6.36, 45.98, 2624, 2432, 1),
    ("image-chambery",    "image",    5.77, 45.53, 6.01, 45.80, 1856, 2976, 1),
    ("image-tarentaise",  "image",    6.48, 45.30, 6.80, 45.50, 2496, 2208, 1),
    ("image-geneve",      "image",    6.02, 46.14, 6.32, 46.30, 2304, 1760, 1),
    ("image-oisans",      "image",    5.98, 45.00, 6.36, 45.16, 1984, 1184, 1),
    ("cover-alpes",       "cover",    5.62, 44.90, 7.55, 46.40, 2560, 2784, 0),
    ("cover-montblanc",   "cover",    6.56, 45.76, 7.06, 46.02, 1920, 1440, 1),
    ("cover-annecy",      "cover",    6.02, 45.76, 6.36, 45.98, 1312, 1216, 1),
    ("cover-chambery",    "cover",    5.77, 45.53, 6.01, 45.80, 928, 1488, 1),
    ("cover-tarentaise",  "cover",    6.48, 45.30, 6.80, 45.50, 1248, 1104, 1),
    ("cover-geneve",      "cover",    6.02, 46.14, 6.32, 46.30, 1152, 880, 1),
    *[(f"{layer}-{name}", layer, w, s, e, n, round((e - w) * 77900 / m), round((n - s) * 111150 / m), 2)      # around the aerodromes
      for name, w, s, e, n in FIELDS for layer, m in (("relief", 5), ("image", 2.5))],
]
def boxes(table, mx, relief=5, image=2.5):
    """Patches around aerodromes: id, west, south, east, north, and a finer picture where given"""
    return [(f"{layer}-{f[0]}", layer, *f[1:5], round((f[3] - f[1]) * mx / m), round((f[4] - f[2]) * 111100 / m), 2)
            for f in table for layer, m in (("relief", relief), ("image", 8 if f[0] in MASKED else f[5] if len(f) > 5 else image))]
MASKED = {"lfth", "lfmi", "lfmy", "lfmc", "lfks"}          # military fields: the IGN blurs them, the satellite does not
def zones(table, mx, relief=20, image=13, cover=20):
    """Areas inside a region: id, west, south, east, north, and the step of the picture and of the relief where it differs"""
    return [(f"{layer}-{f[0]}", layer, *f[1:5], round((f[3] - f[1]) * mx / m / 16) * 16, round((f[4] - f[2]) * 111100 / m / 16) * 16, 1)
            for f in table for layer, m in (("relief", f[6] if len(f) > 6 else relief), ("image", f[5] if len(f) > 5 else image), ("cover", cover))]
PROVENCE = [
    ("relief-provence", "relief", 4.72, 42.88, 7.70, 44.72, 3264, 2816, 0),
    ("image-provence",  "image",  4.72, 42.88, 7.70, 44.72, 4608, 3936, 0),
    ("cover-provence",  "cover",  4.72, 42.88, 7.70, 44.72, 3264, 2816, 0),
    *zones([("nice", 6.88, 43.50, 7.46, 43.86, 11), ("marseille", 5.02, 43.17, 5.62, 43.56), ("verdon", 6.05, 43.69, 6.66, 43.93),
            ("toulon", 5.68, 42.96, 6.26, 43.28), ("sainttropez", 6.40, 43.13, 6.90, 43.50), ("ubaye", 6.48, 44.27, 6.98, 44.50),
            ("durance", 5.86, 43.98, 6.32, 44.26), ("mercantour", 6.96, 43.94, 7.56, 44.20), ("ventoux", 5.14, 44.08, 5.44, 44.22)], 80600),
    *boxes([("lfmn", 7.176, 43.634, 7.250, 43.684, 2), ("lfml", 5.172, 43.412, 5.252, 43.462, 2), ("lfth", 6.124, 43.078, 6.178, 43.116, 2),
            ("lfmv", 4.874, 43.886, 4.930, 43.928, 2), ("lfmd", 6.932, 43.528, 6.974, 43.564, 2), ("lftz", 6.462, 43.194, 6.502, 43.217),
            ("lfmq", 5.762, 43.238, 5.808, 43.266), ("lfma", 5.346, 43.490, 5.388, 43.521), ("lfna", 6.018, 44.440, 6.056, 44.468),
            ("lftf", 6.100, 43.234, 6.154, 43.261), ("lfmi", 4.894, 43.494, 4.956, 43.554), ("lfmy", 5.090, 43.588, 5.130, 43.626),
            ("lfmr", 6.590, 44.378, 6.628, 44.396), ("lfmc", 6.364, 43.370, 6.408, 43.398)], 80600),
]
CORSE = [
    ("relief-corse", "relief", 8.20, 40.92, 9.95, 43.15, 2240, 3840, 0),
    ("image-corse",  "image",  8.20, 40.92, 9.95, 43.15, 3072, 5248, 0),
    ("cover-corse",  "cover",  8.20, 40.92, 9.95, 43.15, 2240, 3840, 0),
    *zones([("ajaccio", 8.54, 41.79, 9.02, 42.06), ("balagne", 8.52, 42.20, 9.00, 42.66), ("corte", 8.86, 42.06, 9.26, 42.42),
            ("bastia", 9.28, 42.48, 9.56, 43.04), ("sud", 8.96, 41.34, 9.46, 41.86)], 82800),
    *boxes([("lfkj", 8.768, 41.896, 8.824, 41.944, 2), ("lfkb", 9.458, 42.528, 9.508, 42.576, 2), ("lfkc", 8.770, 42.506, 8.816, 42.554, 2),
            ("lfkf", 9.068, 41.480, 9.126, 41.524, 2), ("lfks", 9.380, 41.898, 9.424, 41.950), ("lfko", 8.866, 41.650, 8.914, 41.671),
            ("lfkt", 9.172, 42.280, 9.208, 42.304)], 82800),
]
# the whole sea between the two, and the lands around it, coarse: what is seen from afar, and under what the regions above do not cover
MEDITERRANEE = [
    ("relief-large", "relief", 4.20, 40.50, 10.80, 45.10, 2240, 2128, 0),
    ("image-large",  "image",  4.20, 40.50, 10.80, 45.10, 2688, 2560, 0),
    ("cover-large",  "cover",  4.20, 40.50, 10.80, 45.10, 2240, 2128, 0),
]
REGIONS = {
    "salta": dict(sources=SALTA, image_years="2025-2026", cover=dict(flora="andes", habitat="andes")),
    "alpes": dict(sources=ALPES, france=True, image_years="2026", cover=dict(flora="alpes", habitat="alpes"), fields=True),
    # sea: a coast. `open` names the sides where nothing but sea lies beyond the data (see src/world/sources.js)
    "provence": dict(sources=PROVENCE, france=True, image_years="2026", cover=dict(flora="provence", habitat="provence"), fields=True, sea=(7, 26, 46), open="s"),
    "corse": dict(sources=CORSE, france=True, image_years="2026", cover=dict(flora="corse", habitat="corse"), fields=True, sea=(7, 26, 46), open="nsew"),
    # joins the two above (region.json, `parts`): only the coarse layers are its own. like: the picture whose colours it takes
    "mediterranee": dict(sources=MEDITERRANEE, image_years="2021", cover=dict(flora="provence", habitat="provence"), sea=(7, 26, 46), open="", composite=True, like=("provence", "corse")),
}
LICENCE = {
    "relief": "Copernicus DEM GLO-30, © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l'Union européenne et l'ESA",
    "image": "Contient des données Copernicus Sentinel-2 modifiées, {years}",
    "cover": "© ESA WorldCover 2021, contient des données Copernicus Sentinel modifiées, CC BY 4.0",
}
IGN = "IGN, {}, Licence Ouverte 2.0"
SWISS = "© swisstopo, {}"

def ign(src, layer, fmt, factor=1):
    """One picture from the map server of the IGN, in pieces of at most 4000 pixels"""
    _, _, w, s, e, n, W, H, _ = src
    W, H = W * factor, H * factor; bil = "bil" in fmt
    out = np.zeros((H, W) if bil else (H, W, 3), "f4" if bil else "u1")
    for y in range(0, H, 4000):
        for x in range(0, W, 4000):
            a, b = min(4000, W - x), min(4000, H - y)
            box = (n - (y + b) * (n - s) / H, w + x * (e - w) / W, n - y * (n - s) / H, w + (x + a) * (e - w) / W)
            q = dict(SERVICE="WMS", VERSION="1.3.0", REQUEST="GetMap", LAYERS=layer, STYLES="", CRS="EPSG:4326", BBOX=",".join(f"{v:.9f}" for v in box), WIDTH=a, HEIGHT=b, FORMAT=fmt)
            for k in range(4):
                try: d = urllib.request.urlopen("https://data.geopf.fr/wms-r?" + urllib.parse.urlencode(q), timeout=120).read(); break
                except OSError:
                    if k == 3: raise
            out[y:y + b, x:x + a] = np.frombuffer(d, "<f4").reshape(b, a) if bil else np.asarray(Image.open(io.BytesIO(d)).convert("RGB"))
    return out

def swiss(src, collection, resampling, bands):
    """Mosaic of the 2 m files of swisstopo, latest year of each square kilometre"""
    _, _, w, s, e, n, W, H, _ = src
    url, last = f"https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.{collection}/items?bbox={w},{s},{e},{n}&limit=100", {}
    while url:
        j = json.load(urllib.request.urlopen(url, timeout=60)); url = next((l["href"] for l in j["links"] if l["rel"] == "next"), None)
        for f in j["features"]:
            year, tile = f["id"].split("_")[-2:]
            href = next((a["href"] for a in f["assets"].values() if "_2_2056" in a["href"] and a["href"].endswith(".tif")), None)
            if href and year > last.get(tile, ("",))[0]: last[tile] = (year, href)
    out = np.zeros((bands, H, W), "f4")
    with ThreadPoolExecutor(8) as ex:
        for a in ex.map(lambda p: warp("/vsicurl/" + p[1], src, resampling, None, 0 if bands == 3 else -9999), last.values()):
            a = a[:bands].astype("f4"); ok = a.min(0) > 0; out[:, ok] = a[:, ok]
    return out

def soft(mask, r):
    """Distance-like ramp, 0 outside the mask and 1 at r cells inside it"""
    m = mask.astype("f4")
    for ax in (0, 1):
        c = np.cumsum(np.pad(m, [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode="edge"), ax, dtype="f8")
        m = ((np.take(c, range(2 * r + 1, c.shape[ax]), ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)).astype("f4")
    return np.clip(m * 2 - 1, 0, 1) * mask

def warp(path, src, resampling, band=None, nodata=None, **opts):
    _, _, w, s, e, n, W, H, _ = src
    with rasterio.open(path, **opts) as d:
        kw = dict(crs="EPSG:4326", transform=from_bounds(w, s, e, n, W, H), width=W, height=H, resampling=resampling)
        if nodata is not None: kw.update(src_nodata=nodata, nodata=nodata)
        with WarpedVRT(d, **kw) as v: return v.read(band) if band else v.read()

def relief(src):
    _, _, w, s, e, n, W, H, _ = src
    out = np.full((H, W), -9999, "f4")
    for la in range(int(np.floor(s)), int(np.ceil(n))):
        for lo in range(int(np.floor(w)), int(np.ceil(e))):
            name = f"Copernicus_DSM_COG_10_{'NS'[la < 0]}{abs(la):02d}_00_{'EW'[lo < 0]}{abs(lo):03d}_00_DEM"
            try: a = warp(DEM.format(name), src, Resampling.average if (e - w) / W > 4e-4 else Resampling.cubic, 1, -9999)
            except rasterio.errors.RasterioIOError:
                if sea(): continue            # no file where there is only sea
                raise
            out = np.where(a > -9000, a, out)
    if sea(): out[out < -9000] = 0
    # holes of a pixel along tile seams
    for _ in range(4):
        bad = out < -9000
        if not bad.any(): break
        for ax in (0, 1):
            for d in (1, -1):
                r = np.roll(out, d, ax); out = np.where((out < -9000) & (r > -9000), r, out)
    if not sea(): assert out.min() > 0, src; return national(src, out)
    wet = abs(out) < .02; out, more = national(src, np.maximum(out, 0))      # the world model lays the sea flat at 0
    out[wet] = 0
    if not src[-1]: shore(out, 0)
    return np.maximum(out, 0), more

def sea(): return "sea" in REGIONS[REGION]
def shore(a, value, r=6):
    """The last cells on the open sides are sea: what lies beyond the data repeats them"""
    for side, cut in dict(n=np.s_[:r], s=np.s_[-r:], w=np.s_[:, :r], e=np.s_[:, -r:]).items():
        if side in REGIONS[REGION]["open"]: a[cut] = value
def offshore(src):
    """Metres to the nearest land"""
    from scipy.ndimage import distance_transform_edt
    _, _, w, s, e, n, W, H, pr = src; k = max(1, round((60 if src[-1] < 2 else 15) / ((n - s) * 111100 / H))); q = ("x", "relief", w - .03, s - .03, e + .03, n + .03); h, v = [round(x * (1 + .06 / d) / k) for x, d in ((W, e - w), (H, n - s))]
    out = np.zeros((v, h), "f4")
    for la in range(int(np.floor(s - .03)), int(np.ceil(n + .03))):
        for lo in range(int(np.floor(w - .03)), int(np.ceil(e + .03))):
            name = f"Copernicus_DSM_COG_10_N{la:02d}_00_E{lo:03d}_00_DEM"
            try: out = np.maximum(out, warp(DEM.format(name), (*q, h, v, 0), Resampling.nearest, 1, -9999))
            except rasterio.errors.RasterioIOError: pass
    d = distance_transform_edt(out < .02, sampling=((n - s + .06) * 111100 / v, (e - w + .06) * 80600 / h)).astype("f4")
    x = (np.arange(W) + .5) / W * (e - w) + .03; y = (np.arange(H) + .5) / H * (n - s) + .03; x = np.clip(x / (e - w + .06) * h - .5, 0, h - 1.01); y = np.clip(y / (n - s + .06) * v - .5, 0, v - 1.01)
    i, j = x.astype(int), y.astype(int); a, b = (x - i).astype("f4")[None], (y - j).astype("f4")[:, None]; g = lambda p, q: d[np.ix_(p, q)]
    return (g(j, i) * (1 - a) + g(j, i + 1) * a) * (1 - b) + (g(j + 1, i) * (1 - a) + g(j + 1, i + 1) * a) * b
def deepen(src, a):
    """Away from the coast the sea takes one colour: no glitter of that day, no seam between passes, nothing to store"""
    if not sea(): return a
    d = offshore(src); deep = np.array(REGIONS[REGION]["sea"], "f4"); far = (d > 900) & (d < 4000); a = a.astype("f4")
    if far.sum() > 500: a -= np.maximum(np.median(a[far], 0) - deep, 0) * np.clip(d / 70, 0, 1)[..., None]                 # the sheen of the sky on the water, the same everywhere
    t = np.clip((d - 200) / 1500, 0, 1); t = (t * t * (3 - 2 * t))[..., None]; a = (np.maximum(a, deep * .8) * (1 - t) + deep * t).astype("u1")
    if not src[-1]: shore(a, REGIONS[REGION]["sea"])
    return a

def national(src, out):
    """The ground itself, from the country's own survey, over the world model that also holds trees and roofs"""
    i, H, W = src[0], *out.shape; fine, licence = None, LICENCE["relief"]
    if i.endswith("-lsgs"): fine, name = swiss(src, "swissalti3d", Resampling.average, 1)[0], SWISS.format("swissALTI3D")
    elif REGIONS[REGION].get("france"):
        k = 2 if W < 2200 else 1; a = ign(src, "ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES", "image/x-bil;bits=32", k); a[a < (-9 if sea() else 50)] = np.nan
        fine, name = np.nan_to_num(a.reshape(H, k, W, k).mean((1, 3)), nan=-99), IGN.format("RGE ALTI")
    if fine is None: return out, {}
    ok = (fine > (-9 if sea() else 50)) & (abs(fine - out) < 250); w = soft(ok, 6); print("  ", i, name, f"{ok.mean():.1%}", flush=True)
    cell = (src[5] - src[3]) * 111150 / H
    return out * (1 - w) + fine * w, dict(native=round(max(cell, 2)), licence=name if ok.mean() > .995 else name + " ; ailleurs " + licence)

def pack_relief(a):
    """Decimetres for fine grids are noise: metres x 2, then a planar predictor, byte planes and deflate."""
    q = np.round(a * 2).astype("i4")
    p = q.copy()
    p[1:, 1:] = q[1:, 1:] - q[1:, :-1] - q[:-1, 1:] + q[:-1, :-1]
    p[0, 1:] = np.diff(q[0]); p[1:, 0] = np.diff(q[:, 0])
    z = ((p << 1) ^ (p >> 31)).astype("u2")
    return zlib.compress((z & 255).astype("u1").tobytes() + (z >> 8).astype("u1").tobytes(), 9)

def scenes(src):
    """Latest clear scenes first; each fills what the previous ones left empty."""
    _, _, w, s, e, n, *_ = src
    tiles = json.load(open(os.path.join(HERE, f"scenes-{REGION}.json")))
    if "scenes" in tiles: return [S2 + p + "TCI.tif" for p in tiles["scenes"]]      # already in order of preference
    good = []
    for t, r in tiles.items():
        for cc, nod, path in r:
            d = path.split("_")[-3]
            if cc < 0.6: good.append((nod > 45, d[:4] != "2026", d[4:6] == "06", nod, S2 + path + "TCI.tif"))
    return [g[-1] for g in sorted(good)]

def photo(src):
    """Aerial photographs, brought to the colours of the satellite image around them"""
    if src[0].endswith("-lsgs"): a, name = np.moveaxis(swiss(src, "swissimage-dop10", Resampling.average, 3), 0, 2), SWISS.format("SWISSIMAGE")
    else: a, name = ign(src, "ORTHOIMAGERY.ORTHOPHOTOS.BDORTHO", "image/jpeg").astype("f4"), IGN.format("BD ORTHO")
    _, _, w, s, e, n, W, H, _ = src; gw, gh = max(8, W // 48), max(8, H // 48)              # compared on squares of 120 m
    sat = image(("x", "image", w, s, e, n, gw * 12, gh * 12, 0)).astype("f4").reshape(gh, 12, gw, 12, 3).mean((1, 3))
    if sea(): return deepen(src, by_the_sea(src, a, gw, gh)), dict(licence=name + ", couleurs accordées à Sentinel-2")
    low = np.stack([np.asarray(Image.fromarray(a[:, :, c]).resize((gw, gh), Image.BOX)) for c in range(3)], 2)
    g = np.clip(sat / np.maximum(low, 8), .25, 2.2); g = np.pad(g, ((2, 2), (2, 2), (0, 0)), "edge")
    g = sum(g[j:j + gh, i:i + gw] for j in range(5) for i in range(5)) / 25
    m = g.mean(2, keepdims=True); g = m * np.clip(g / m, .8, 1.25)                          # fields ripen: light follows the satellite, hue only a little
    g = np.stack([np.asarray(Image.fromarray(g[:, :, c]).resize((W, H), Image.BICUBIC)) for c in range(3)], 2)
    return deepen(src, np.clip(a * g, 1, 255).astype("u1")), dict(licence=name + ", couleurs accordées à Sentinel-2")

def by_the_sea(src, a, gw, gh):
    """The same, on a coast: colours are compared on land only, and the water is that of the satellite"""
    from scipy.ndimage import uniform_filter
    _, _, w, s, e, n, W, H, _ = src; box = lambda x, size: np.asarray(Image.fromarray(x.astype("f4")).resize(size, Image.BOX)); up = lambda x: np.stack([np.asarray(Image.fromarray(x[:, :, c].astype("f4")).resize((W, H), Image.BICUBIC)) for c in range(3)], 2)
    sat = image(("x", "image", w, s, e, n, gw * 12, gh * 12, 0)).astype("f4"); d = offshore(src); land = (d < 12).astype("f4"); k = np.maximum(box(land, (gw, gh)), 1e-4); fine = np.asarray(Image.fromarray(d).resize((gw * 12, gh * 12), Image.BILINEAR)) < 12; kf = np.maximum(box(fine, (gw, gh)), 1e-4)
    g = np.stack([(box(sat[:, :, c] * fine, (gw, gh)) / kf) / np.maximum(box(a[:, :, c] * land, (gw, gh)) / k, 8) for c in range(3)], 2); g = np.clip(g, .25, 2.2)
    v = np.minimum(k, kf) * (k > .25) + 1e-6; g = np.stack([uniform_filter(g[:, :, c] * v, 7) / uniform_filter(v, 7) for c in range(3)], 2)
    for _ in range(40):                # far from land there is nothing to compare with: carry the nearest colours on
        far = uniform_filter(v, 7) < 1e-4
        if not far.any(): break
        v = np.where(far, 1e-6, 1); g = np.where(far[..., None], np.stack([uniform_filter(g[:, :, c] * v, 7) / uniform_filter(v, 7) for c in range(3)], 2), g); v = np.where(uniform_filter(v, 7) < 1e-4, 1e-6, 1)
    m = g.mean(2, keepdims=True); g = m * np.clip(g / m, .8, 1.25); t = np.clip((d - 25) / 90, 0, 1)[..., None]
    return np.clip(a * up(g) * (1 - t) + up(sat) * t, 1, 255).astype("u1")

def composite(src):
    """Cloudless picture of a whole year, coarse, brought to the colours of the finer ones it goes with"""
    _, _, w, s, e, n, W, H, _ = src; out = np.zeros((3, H, W), "f4")
    def one(q):
        try: return warp(f"/vsicurl/https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N{q[0]:02d}/ESA_WorldCover_10m_2021_v200_N{q[0]:02d}E{q[1]:03d}_S2RGBNIR.tif", src, Resampling.average, [1, 2, 3], 0, overview_level=2)
        except rasterio.errors.RasterioIOError: return None      # no file where there is only sea
    with ThreadPoolExecutor(8) as ex:
        for a in ex.map(one, [(la, lo) for la in range(int(s), int(np.ceil(n))) for lo in range(int(w), int(np.ceil(e)))]):
            if a is not None: out = np.where(a > 0, a, out)
    out = np.moveaxis(out, 0, 2); pairs = []
    for r in REGIONS[REGION]["like"]:
        d = next(d for d in json.load(open(os.path.join(HERE, "..", "data", r, "catalog.json"))) if d["layer"] == "image" and not d["priority"]); b = d["bounds"]
        x0, x1, y0, y1 = [round(v) for v in ((b[0] - w) / (e - w) * W, (b[2] - w) / (e - w) * W, (n - b[3]) / (n - s) * H, (n - b[1]) / (n - s) * H)]
        f = np.asarray(Image.open(os.path.join(HERE, "..", "data", r, d["file"])).convert("RGB").resize((x1 - x0, y1 - y0), Image.BOX)).astype("f4"); g = out[y0:y1, x0:x1]; land = (g[..., 0] > 250) & (g.min(2) > 0) & (f[..., 0] > 20); pairs.append((g[land], f[land]))
    g, f = [np.concatenate(x) for x in zip(*pairs)]
    for c in range(3): k = np.linspace(0, 100, 41); out[..., c] = np.interp(out[..., c], np.percentile(g[:, c], k), np.percentile(f[:, c], k), left=None)
    return deepen(src, np.clip(out, 1, 255).astype("u1"))

def image(src):
    if REGIONS[REGION].get("composite"): return composite(src)
    from rasterio.warp import transform_bounds
    _, _, w, s, e, n, W, H, _ = src
    acc = np.zeros((3, H, W), "u1"); hole = np.ones((H, W), bool)
    res = (n - s) / H * 111000; coarse = {"overview_level": 1} if res > 45 else {"overview_level": 0} if res > 25 else {}
    spent = {}; dates = set()
    for p in scenes(src):
        tile = p.split("/")[-2].split("_")[1]
        if spent.get(tile, 0) >= 2: continue
        with rasterio.open(p) as d: b = transform_bounds(d.crs, "EPSG:4326", *d.bounds)
        if b[0] > e or b[2] < w or b[1] > n or b[3] < s: continue
        x0, x1 = [int(np.clip((v - w) / (e - w) * W, 0, W)) for v in (b[0], b[2])]
        y0, y1 = [int(np.clip((n - v) / (n - s) * H, 0, H)) for v in (b[3], b[1])]
        if not hole[y0:y1, x0:x1].any(): continue
        a = warp(p, src, Resampling.average if (n - s) / H > 2e-4 else Resampling.cubic, None, 0, **coarse)
        ok = hole & (a.min(0) > 0)
        # match the newcomer's colour to what is already there, on the overlap
        both = ~hole & (a.min(0) > 0)
        if both.sum() > 5000 and p.split('_')[-3] not in dates:
            for c in range(3):
                g = acc[c][both].mean() / max(1, a[c][both].mean())
                a[c] = np.clip(a[c].astype("f4") * np.clip(g, .75, 1.33), 1, 255)
        acc[:, ok] = a[:, ok]; hole &= ~ok; dates.add(p.split('_')[-3])
        if ok.mean() < 1e-4: spent[tile] = spent.get(tile, 0) + 1
        print("  ", src[0], p.split("/")[-2], f"reste {hole.mean():.3%}", flush=True)
        if hole.mean() < 1e-5: break
    a = np.moveaxis(acc, 0, 2)
    if sea() and hole.any(): a[hole] = REGIONS[REGION]["sea"]
    return a if src[0] == "x" else deepen(src, a)

def cover(src):
    out = None
    _, _, w, s, e, n, *_ = src
    for t in [f"{'NS'[la < 0]}{abs(la):02d}{'EW'[lo < 0]}{abs(lo):03d}"      # files of 3 degrees, named by their south-west corner
              for la in range(int(np.floor(s / 3)) * 3, int(np.ceil(n)), 3) for lo in range(int(np.floor(w / 3)) * 3, int(np.ceil(e)), 3)]:
        try: a = warp(WC.format(t), src, Resampling.mode, 1, 0)
        except rasterio.errors.RasterioIOError:
            if sea(): continue
            raise
        out = a if out is None else np.where(out > 0, out, a)
    if sea(): out[out == 0] = 80; not src[-1] and shore(out, 80)
    return (out // 10).astype("u1")      # 1 trees 2 shrub 3 grass 4 crops 5 built 6 bare 7 snow 8 water 9 wetland

def build(src):
    i, layer = src[0], src[1]
    if layer == "relief":
        a, more = relief(src); f = i + ".bin"; open(os.path.join(OUT, f), "wb").write(pack_relief(a))
        extra = {"min": float(a.min()), "max": float(a.max()), "native": 30, **more}      # native: step of the source; a finer grid only softens it
    elif layer == "image":
        f = i + ".webp"; a, extra = photo(src) if src[-1] == 2 and i.split("-")[1] not in MASKED else (image(src), {}); Image.fromarray(a).save(os.path.join(OUT, f), quality=72, method=6)
        if REGIONS[REGION].get("composite"): extra["licence"] = "Contient des données Copernicus Sentinel-2 modifiées, 2021, moyenne annuelle ESA WorldCover, CC BY 4.0"
    else:
        f = i + ".png"; Image.fromarray(cover(src), "L").save(os.path.join(OUT, f), optimize=True); extra = REGIONS[REGION]["cover"]      # which plants and houses the land cover stands for
    size = os.path.getsize(os.path.join(OUT, f))
    print(f, size // 1024, "Ko", extra, flush=True)
    w, s, e, n, W, H, pr = src[2:]
    if pr == 2 and REGIONS[REGION].get("fields"): extra["nested"] = True        # lies inside a finer zone: used by tiles that are wholly in it
    return dict(id=i, layer=layer, file=f, bounds=[w, s, e, n], width=W, height=H, priority=pr,
                cell=round((n - s) * 111132 / H, 1), **{"licence": LICENCE[layer].format(years=REGIONS[REGION]["image_years"]), **extra})

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in REGIONS: sys.exit("usage: build_data.py " + "|".join(REGIONS) + " [id ou couche ...]")
    REGION, only = sys.argv[1], sys.argv[2:]; SOURCES = REGIONS[REGION]["sources"]
    OUT = os.path.join(HERE, "..", "data", REGION); os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "catalog.json")
    known = {d["id"]: d for d in json.load(open(path))} if os.path.exists(path) else {}
    with ThreadPoolExecutor(4) as ex:
        for d in ex.map(build, [s for s in SOURCES if not only or s[0] in only or s[1] in only]):
            known[d["id"]] = d                     # written as it goes: an interrupted run keeps what it has done
            json.dump([known[s[0]] for s in SOURCES if s[0] in known], open(path, "w"), ensure_ascii=False, indent=1)
