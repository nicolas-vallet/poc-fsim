#!/usr/bin/env python3
"""Prepare the terrain, imagery and land cover of the pilot region.

Every output is one *source* of the catalogue (data/catalog.json): a layer, an
area, a cell size, a licence and a priority. The simulator never knows which
region it is flying over: it asks the catalogue for the finest source under a
point. Adding a region means adding entries to SOURCES and running this again.

Inputs are open data read straight from public S3 buckets:
  relief      Copernicus DEM GLO-30
  imagery     Sentinel-2 L2A true colour, autumn 2026 and 2025, cloud free
  land cover  ESA WorldCover 2021 v200
"""
import json, os, sys, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image

os.environ.update(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                  GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1", VSI_CACHE="TRUE")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
DEM = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif"
S2 = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
WC = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"

# id, layer, west, south, east, north, width, height, priority
SOURCES = [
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
LICENCE = {
    "relief": "Copernicus DEM GLO-30, © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l'Union européenne et l'ESA",
    "image": "Contient des données Copernicus Sentinel-2 modifiées, 2025-2026",
    "cover": "© ESA WorldCover 2021, contient des données Copernicus Sentinel modifiées, CC BY 4.0",
}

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
            name = f"Copernicus_DSM_COG_10_S{-la:02d}_00_W{-lo:03d}_00_DEM"
            a = warp(DEM.format(name), src, Resampling.average if (e - w) / W > 4e-4 else Resampling.cubic, 1, -9999)
            out = np.where(a > -9000, a, out)
    # holes of a pixel along tile seams
    for _ in range(4):
        bad = out < -9000
        if not bad.any(): break
        for ax in (0, 1):
            for d in (1, -1):
                r = np.roll(out, d, ax); out = np.where((out < -9000) & (r > -9000), r, out)
    assert out.min() > 0, src
    return out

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
    tiles = json.load(open(os.path.join(OUT, "..", "tools", "scenes.json")))
    good = []
    for t, r in tiles.items():
        for cc, nod, path in r:
            d = path.split("_")[-3]
            if cc < 0.6: good.append((nod > 45, d[:4] != "2026", d[4:6] == "06", nod, S2 + path + "TCI.tif"))
    return [g[-1] for g in sorted(good)]

def image(src):
    from rasterio.warp import transform_bounds
    _, _, w, s, e, n, W, H, _ = src
    acc = np.zeros((3, H, W), "u1"); hole = np.ones((H, W), bool)
    coarse = {"overview_level": 1} if (e - w) / W > 4e-4 else {}     # 40 m overview is enough
    spent = {}
    for p in scenes(src):
        tile = p.split("/")[-2].split("_")[1]
        if spent.get(tile, 0) >= 2: continue
        with rasterio.open(p) as d: b = transform_bounds(d.crs, "EPSG:4326", *d.bounds)
        if b[0] > e or b[2] < w or b[1] > n or b[3] < s: continue
        x0, x1 = [int(np.clip((v - w) / (e - w) * W, 0, W)) for v in (b[0], b[2])]
        y0, y1 = [int(np.clip((n - v) / (n - s) * H, 0, H)) for v in (b[3], b[1])]
        if not hole[y0:y1, x0:x1].any(): continue
        a = warp(p, src, Resampling.average if (e - w) / W > 2e-4 else Resampling.cubic, None, 0, **coarse)
        ok = hole & (a.min(0) > 0)
        # match the newcomer's colour to what is already there, on the overlap
        both = ~hole & (a.min(0) > 0)
        if both.sum() > 5000:
            for c in range(3):
                g = acc[c][both].mean() / max(1, a[c][both].mean())
                a[c] = np.clip(a[c].astype("f4") * np.clip(g, .75, 1.33), 1, 255)
        acc[:, ok] = a[:, ok]; hole &= ~ok
        if ok.mean() < 1e-4: spent[tile] = spent.get(tile, 0) + 1
        print("  ", src[0], p.split("/")[-2], f"reste {hole.mean():.3%}", flush=True)
        if hole.mean() < 1e-5: break
    return np.moveaxis(acc, 0, 2)

def cover(src):
    out = None
    for t in ("S27W066", "S27W069"):
        if t == "S27W069" and src[2] >= -66: continue
        a = warp(WC.format(t), src, Resampling.mode, 1, 0)
        out = a if out is None else np.where(out > 0, out, a)
    return (out // 10).astype("u1")      # 1 trees 2 shrub 3 grass 4 crops 5 built 6 bare 7 snow 8 water 9 wetland

def build(src):
    i, layer = src[0], src[1]
    if layer == "relief":
        a = relief(src); f = i + ".bin"; open(os.path.join(OUT, f), "wb").write(pack_relief(a))
        np.save(f"/tmp/w/{i}.npy", a); extra = {"min": float(a.min()), "max": float(a.max())}
    elif layer == "image":
        f = i + ".webp"; Image.fromarray(image(src)).save(os.path.join(OUT, f), quality=72, method=6); extra = {}
    else:
        f = i + ".png"; Image.fromarray(cover(src), "L").save(os.path.join(OUT, f), optimize=True); extra = {}
    size = os.path.getsize(os.path.join(OUT, f))
    print(f, size // 1024, "Ko", extra, flush=True)
    w, s, e, n, W, H, pr = src[2:]
    return dict(id=i, layer=layer, file=f, bounds=[w, s, e, n], width=W, height=H, priority=pr,
                cell=round((n - s) * 111132 / H, 1), licence=LICENCE[layer], **extra)

if __name__ == "__main__":
    only = sys.argv[1:]
    todo = [s for s in SOURCES if not only or s[0] in only or s[1] in only]
    with ThreadPoolExecutor(6) as ex: done = {d["id"]: d for d in ex.map(build, todo)}
    path = os.path.join(OUT, "catalog.json")
    old = {d["id"]: d for d in json.load(open(path))} if os.path.exists(path) else {}
    old.update(done)
    json.dump([old[s[0]] for s in SOURCES if s[0] in old], open(path, "w"), ensure_ascii=False, indent=1)
