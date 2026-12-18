"""Build a local business directory from addressed Australian OSM features."""

import osmium as osm
import sqlite3, sys, re, pathlib

dest = pathlib.Path.home() / ".runwise"
tmp = dest / "business.build"
db = sqlite3.connect(tmp)
db.execute(
    "create table if not exists business(key text,name text,addr text,sub text,post text,unique(key,addr,sub,post))"
)
for f in osm.FileProcessor(sys.argv[1], osm.osm.NODE | osm.osm.WAY).with_filter(
    osm.filter.KeyFilter("addr:housenumber")
):
    t = f.tags
    name = t.get("name") or t.get("brand") or t.get("operator")
    street = t.get("addr:street")
    sub = t.get("addr:suburb") or t.get("addr:city") or ""
    post = t.get("addr:postcode") or ""
    if not name or not street or not (post or sub):
        continue
    key = re.sub("[^a-z0-9]", "", name.lower())
    db.execute(
        "insert or ignore into business values(?,?,?,?,?)",
        (key, name, t.get("addr:housenumber") + " " + street, sub, post),
    )
db.commit()
print(db.execute("select count(*) from business").fetchone())
db.close()
tmp.replace(dest / "business.sqlite")
