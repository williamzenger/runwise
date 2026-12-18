"""Build a local road tile store from Geofabrik's Australia OSM PBF. Requires osmium."""

import sys, sqlite3, json, pathlib, osmium as osm

dest = pathlib.Path.home() / ".runwise"
dest.mkdir(mode=0o700, exist_ok=True)
out = dest / "roads.build"
db = sqlite3.connect(out)
db.executescript(
    """PRAGMA journal_mode=OFF;PRAGMA synchronous=OFF;PRAGMA cache_size=-120000;
CREATE TABLE ways(id INTEGER PRIMARY KEY,data TEXT);
CREATE TABLE tiles(tile INTEGER,way INTEGER);
CREATE TABLE places(x INTEGER,y INTEGER,name TEXT);
CREATE TABLE turns(source INTEGER,via INTEGER,target INTEGER,rule TEXT);
CREATE TABLE signals(node INTEGER PRIMARY KEY);
"""
)
kinds = {
    "service": 0,
    "living_street": 0,
    "residential": 1,
    "unclassified": 1,
    "tertiary": 2,
    "secondary": 3,
    "primary": 4,
    "trunk": 5,
    "motorway": 6,
}


def permitted(t):
    return (
        t.get("motorcar")
        or t.get("motor_vehicle")
        or t.get("vehicle")
        or t.get("access")
    )


count = 0
source = sys.argv[1]
for n in osm.FileProcessor(source, osm.osm.NODE).with_filter(
    osm.filter.KeyFilter("place", "highway")
):
    t = n.tags
    if t.get("place") in ["city", "town", "suburb", "village", "hamlet"] and t.get(
        "name"
    ):
        db.execute(
            "INSERT INTO places VALUES(?,?,?)",
            (n.location.x, n.location.y, t.get("name")),
        )
    if t.get("highway") == "traffic_signals":
        db.execute("INSERT INTO signals VALUES(?)", (n.id,))
print("places", db.execute("select count(*) from places").fetchone(), flush=True)
for w in (
    osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
    .with_filter(osm.filter.KeyFilter("highway", "natural", "waterway", "leisure"))
):
    t = w.tags
    h = t.get("highway", "")
    k = kinds.get(h.split("_link")[0])
    if k is None:
        if t.get("natural") == "water":
            k = -1
        elif t.get("natural") == "coastline" or t.get("waterway") == "river":
            k = -2
        elif t.get("leisure") in ("park", "nature_reserve"):
            k = -3
        else:
            continue
        if k != -2 and not w.is_closed():
            continue
        name = ""
        f = b = flags = 0
    else:
        if (
            permitted(t)
            in ("private", "no", "agricultural", "forestry", "customers", "permit")
            or t.get("area") == "yes"
            or t.get("service")
            in ("parking_aisle", "driveway", "drive-through", "emergency_access")
        ):
            continue
        if h == "service" and not t.get("name") and permitted(t) != "yes":
            continue
        if h.endswith("_link"):
            k = max(2, k - 1)
        sign = t.get(
            "oneway",
            (
                "yes"
                if h == "motorway" or t.get("junction") in ("roundabout", "circular")
                else "no"
            ),
        )
        name = t.get("name") or t.get("ref") or ""
        s = t.get("maxspeed", "")
        speed = round(
            min(
                max(int(s) if s.isdigit() else [20, 50, 50, 60, 60, 70, 100][k], 5),
                [25, 50, 60, 70, 75, 90, 105][k],
            )
            * [0.63, 0.57, 0.68, 0.74, 0.78, 0.83, 0.88][k]
        )
        f = 0 if sign == "-1" else speed
        b = 0 if sign in ("yes", "true", "1") else speed
        flags = (
            int(t.get("toll") == "yes")
            + 2
            * int(
                t.get("hgv") in ("no", "destination")
                or bool(t.get("maxheight") or t.get("maxweight"))
            )
            + 4 * int(t.get("tunnel") == "yes")
        )
    pts = []
    tiles = set()
    for n in w.nodes:
        p = n.location
        if not p.valid():
            continue
        x, y = p.x, p.y
        tiles.add(x // 1000000 * 10000 + y // 1000000)
        pts.extend((n.ref, x, y))
    if len(pts) < 6:
        continue
    db.execute(
        "insert into ways values (?,?)",
        (w.id, json.dumps([k, name, f, b, flags, pts], separators=(",", ":"))),
    )
    db.executemany("insert into tiles values(?,?)", ((tile, w.id) for tile in tiles))
    count += 1
    if count % 200000 == 0:
        print(count, flush=True)
        db.commit()
for r in osm.FileProcessor(source, osm.osm.RELATION).with_filter(
    osm.filter.TagFilter(("type", "restriction"))
):
    rule = (
        r.tags.get("restriction:motorcar")
        or r.tags.get("restriction:motor_vehicle")
        or r.tags.get("restriction")
    )
    if not rule or "motorcar" in r.tags.get("except", ""):
        continue
    members = {m.role: m for m in r.members}
    if (
        all(role in members for role in ["from", "via", "to"])
        and members["via"].type == "n"
    ):
        db.execute(
            "insert into turns values(?,?,?,?)",
            (members["from"].ref, members["via"].ref, members["to"].ref, rule),
        )
db.execute("create index tileid on tiles(tile,way)")
db.commit()
db.close()
out.replace(dest / "roads.sqlite")
print("done", count, flush=True)
