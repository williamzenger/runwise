"""Convert the November 2026 G-NAF GDA2020 PSV archive into a local street lookup.
Usage: python index-addresses.py archive.zip (requires duckdb).
"""

import duckdb, zipfile, sqlite3, tempfile, shutil, sys, pathlib

dest = pathlib.Path.home() / ".runwise"
dest.mkdir(exist_ok=True, mode=0o700)
out = dest / "addresses.build"
db = sqlite3.connect(out)
db.executescript(
    """PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-120000;
create table if not exists streets(road text,sub text,state text,postcode text,points text,primary key(road,sub,state,postcode)) without rowid;"""
)
z = zipfile.ZipFile(sys.argv[1])
for state in "NT ACT TAS SA WA QLD VIC NSW OT".split():
    if db.execute("select 1 from streets where state=? limit 1", (state,)).fetchone():
        continue
    with tempfile.TemporaryDirectory() as folder:
        conn = duckdb.connect()
        conn.execute(
            "set threads=2;set preserve_insertion_order=false;set memory_limit='1450MB'"
        )
        conn.execute("set temp_directory='" + folder + "'")
        for alias, key in zip(
            "adgl",
            [
                "ADDRESS_DETAIL",
                "STREET_LOCALITY",
                "ADDRESS_DEFAULT_GEOCODE",
                "LOCALITY",
            ],
        ):
            n = next(
                n
                for n in z.namelist()
                if n.endswith("/" + state + "_" + key + "_psv.psv")
            )
            path = folder + "/" + alias
            with z.open(n) as src, open(path, "wb") as f:
                shutil.copyfileobj(src, f, 1024 * 1024)
            conn.execute(
                f"""create view {alias} as select * from read_csv('{path}',delim='|',header=true,all_varchar=true,quote='',escape='',auto_detect=true)"""
            )
        conn.execute(
            "create table geo as select address_detail_pid,latitude,longitude from g"
        )
        conn.execute(
            "create table sites as select address_detail_pid,street_locality_pid,postcode,locality_pid,number_first,lot_number,lot_number_suffix,number_first_prefix,number_first_suffix,number_last,number_last_suffix, hash(street_locality_pid)%8 as part from a where date_retired is null and (number_first is not null or lot_number is not null)"
        )
        query = (
            """with joined as (
  select concat_ws(' ',d.street_name,d.street_type_code,case d.street_suffix_code when 'N' then 'NORTH' when 'S' then 'SOUTH' when 'W' then 'WEST' when 'E' then 'EAST' else d.street_suffix_code end) road,
  l.locality_name sub,coalesce(a.postcode,l.primary_postcode,'') postcode,
  case when a.number_first is null then concat('LOT ',a.lot_number,a.lot_number_suffix) else concat(a.number_first_prefix,a.number_first,a.number_first_suffix,case when number_last is not null then concat('-',number_last,number_last_suffix) else '' end) end num,
  cast(round(cast(g.latitude as double)*1000000) as integer) lat, cast(round(cast(g.longitude as double)*1000000) as integer) lon
  from sites a join d using(street_locality_pid) join geo g using(address_detail_pid) join l on l.locality_pid=a.locality_pid
  where a.part=? and g.latitude is not null and g.longitude is not null
  ), grouped as (select road,sub,postcode,num,avg(lat)::integer lat,avg(lon)::integer lon from joined group by all)
  select road,sub,'"""
            + state
            + """',postcode,to_json(list([num,lat::varchar,lon::varchar])) from grouped group by all order by road,sub"""
        )
        count = 0
        for part in range(8):
            rows = conn.execute(query, [part])
            while True:
                batch = rows.fetchmany(4096)
                if not batch:
                    break
                db.executemany(
                    "insert into streets values(?,?,?,?,?) on conflict do update set points=substr(points,1,length(points)-1)||','||substr(excluded.points,2)",
                    batch,
                )
                count += len(batch)
        db.commit()
        conn.close()
        print(state, count, flush=True)
db.execute("create index if not exists locality on streets(sub,state,postcode,road)")
db.execute("create index if not exists post on streets(postcode,sub,state)")
db.commit()
db.close()
out.replace(dest / "addresses.sqlite")
