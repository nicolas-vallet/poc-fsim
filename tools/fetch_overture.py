#!/usr/bin/env python3
"""Aerodromes of OpenStreetMap (taxiways, holding points, stands, gates), from the public release of Overture Maps.

usage: python3 tools/fetch_overture.py folder      writes folder/ovt_provence.json and folder/ovt_corse.json, for build_coast_airports.py

© OpenStreetMap contributors, ODbL 1.0. Reads only the parts of the files that touch each box.
Needs pyarrow, fsspec, aiohttp and shapely.
"""
import sys,json,urllib.request,urllib.parse,re,concurrent.futures as cf
import pyarrow.parquet as pq, pyarrow.compute as pc, fsspec, shapely
REL="2026-12-16.0"; B="https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
def ls(p):
    out=[];tok=""
    while True:
        x=urllib.request.urlopen(B+"?list-type=2&prefix="+p+(("&continuation-token="+urllib.parse.quote(tok)) if tok else ""),timeout=60).read().decode()
        out+=re.findall(r"<Key>(.*?)</Key>",x); m=re.search(r"<NextContinuationToken>(.*?)<",x)
        if not m: return out
        tok=m[1]
def scan(theme,box,cols,flt=None):
    w,s,e,n=box; keys=ls(f"release/{REL}/{theme}/"); print(theme,len(keys),file=sys.stderr)
    fs=fsspec.filesystem("http",block_size=1<<20)
    def one(k):
        f=pq.ParquetFile(fs.open(B+k)); md=f.metadata; names=[md.row_group(0).column(i).path_in_schema for i in range(md.num_columns)]; ix={c:names.index("bbox."+c) for c in ("xmin","xmax","ymin","ymax")}; rows=[]
        for g in range(md.num_row_groups):
            r=md.row_group(g); st=lambda c:r.column(ix[c]).statistics
            if st("xmin").min>e or st("xmax").max<w or st("ymin").min>n or st("ymax").max<s: continue
            t=f.read_row_group(g,columns=cols+["bbox"]); b=t["bbox"].combine_chunks()
            m=pc.and_(pc.and_(pc.less(b.field("xmin"),e),pc.greater(b.field("xmax"),w)),pc.and_(pc.less(b.field("ymin"),n),pc.greater(b.field("ymax"),s)))
            rows+=t.filter(m).to_pylist()
        return rows
    with cf.ThreadPoolExecutor(16) as ex: return [r for l in ex.map(one,keys) for r in l]
if __name__=="__main__":
    for name,box in (("provence",(4.7,42.9,7.75,44.75)),("corse",(8.3,41.2,9.8,43.1))):
        R=[r for r in scan("theme=base/type=infrastructure",box,["id","geometry","subtype","class","names","source_tags"]) if r["subtype"]=="airport"]
        for r in R: r["geometry"]=shapely.from_wkb(r["geometry"]).__geo_interface__; r.pop("bbox"); r["source_tags"]=dict(r["source_tags"] or []); r["names"]=(r["names"] or {}).get("primary")
        json.dump(R,open(f"{sys.argv[1]}/ovt_{name}.json","w")); from collections import Counter; print(name,Counter(r["class"] for r in R))
