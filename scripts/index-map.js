// Generate display-only vector tiles. Routing keeps its own directed edges.
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { renameSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { localData } from "./addresses.js";
import { levels } from "../src/levels.js";

const roads = new DatabaseSync(join(localData, "roads.sqlite"), { readOnly: true });
const target = join(localData, "map.build");
const out = new DatabaseSync(target);
out.exec(
  "PRAGMA journal_mode=OFF; CREATE TABLE tiles(id TEXT PRIMARY KEY,body BLOB) WITHOUT ROWID",
);
const write = out.prepare("INSERT INTO tiles VALUES(?,?)");
const capitals = new Set([
  "Brisbane",
  "Brisbane City",
  "Melbourne",
  "Hobart",
  "Canberra",
  "Sydney",
  "Adelaide",
  "Perth",
  "Darwin",
  "Alice Springs",
  "Cairns",
  "Townsville",
  "Newcastle",
  "Broome",
  "Gold Coast",
  "Port Hedland",
  "Mount Isa",
]);
const buckets = new Map();
function add(id, line) {
  if (!buckets.has(id)) buckets.set(id, []);
  buckets.get(id).push(line);
}
const places = roads.prepare("SELECT name,x,y FROM places").all();
for (const [level, { step }] of levels.entries()) {
  for (const { x, y, name } of places) {
    const important = capitals.has(name);
    if (level === 0 && !important) continue;
    add(
      level + "/" + Math.floor(x / step) + "/" + Math.floor(y / step),
      JSON.stringify([-4, name, [x, y], important]),
    );
  }
}
for (const { data } of roads.prepare("SELECT data FROM ways").iterate()) {
  const [kind, name, , , , pts] = JSON.parse(data);
  for (const [level, { step, min, spacing }] of levels.entries()) {
    if (
      (kind >= 0 && kind < min) ||
      (level < 2 && kind < 0 && kind !== -2) ||
      (kind === -3 && level < 3)
    )
      continue;
    const path = [],
      keys = new Set();
    let x0, y0;
    for (let i = 1; i < pts.length; i += 3) {
      const x = pts[i],
        y = pts[i + 1];
      if (i > 1 && i + 3 < pts.length && Math.max(Math.abs(x - x0), Math.abs(y - y0)) < spacing)
        continue;
      {
        if (x0 !== undefined) {
          const n = Math.ceil((Math.max(Math.abs(x - x0), Math.abs(y - y0)) * 2) / step);
          for (let j = 1; j < n; j++)
            keys.add(
              Math.floor((x0 + ((x - x0) * j) / n) / step) +
                "/" +
                Math.floor((y0 + ((y - y0) * j) / n) / step),
            );
        }
        keys.add(Math.floor(x / step) + "/" + Math.floor(y / step));
      }
      path.push(x, y);
      x0 = x;
      y0 = y;
    }
    if (
      path.length < 4 ||
      (path.length === 4 && Math.max(Math.abs(path[0] - x0), Math.abs(path[1] - y0)) < spacing / 3)
    )
      continue;
    const row = JSON.stringify([kind, level >= 3 ? name : "", path]);
    for (const key of keys) add(level + "/" + key, row);
  }
}
out.exec("BEGIN");
for (const [id, rows] of buckets) {
  write.run(id, gzipSync("[" + rows.join(",") + "]", { level: 2 }));
  buckets.delete(id);
}
out.exec("COMMIT");
console.log(out.prepare("select count(*) tiles from tiles").get());
roads.close();
out.close();
renameSync(target, join(localData, "map.sqlite"));
