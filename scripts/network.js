import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { localData } from "./addresses.js";

let roads, signals, restrictions;
// Read only nearby OSM tiles, projecting onto a metre grid centred on this depot.
export function networkAt(lat, lon) {
  if (!(lat >= -45 && lat <= -9 && lon >= 95 && lon <= 169))
    throw Error("Invalid Australian depot");
  if (!roads) {
    roads = new DatabaseSync(join(localData, "roads.sqlite"), { readOnly: true });
    signals = new Set(
      roads
        .prepare("select node from signals")
        .all()
        .map((x) => x.node),
    );
    restrictions = roads.prepare("select * from turns").all();
  }
  const scale = 111320 * Math.cos((lat * Math.PI) / 180),
    limit = 34000;
  const xy = (x, y) => [Math.round((x / 1e7 - lon) * scale), Math.round((lat - y / 1e7) * 110820)];
  const tiles = [];
  const rad = Math.ceil((limit / scale) * 10) + 1;
  for (let x = Math.floor(lon * 10) - rad; x <= Math.floor(lon * 10) + rad; x++)
    for (let y = Math.floor(lat * 10) - 4; y <= Math.floor(lat * 10) + 4; y++)
      tiles.push(x * 10000 + y);
  const query =
    "SELECT id,data FROM ways WHERE id IN (SELECT way FROM tiles WHERE tile IN (" +
    tiles.map(() => "?").join(",") +
    ")) ORDER BY id";
  const ways = [],
    seen = new Set(),
    shared = new Set(),
    land = [[], [], [], [], [], []],
    places = {};
  for (const { id, data } of roads.prepare(query).iterate(...tiles)) {
    const [k, name, f, b, flags, pts] = JSON.parse(data);
    const coords = [];
    let near = false;
    for (let j = 0; j < pts.length; j += 3) {
      const [x, y] = xy(pts[j + 1], pts[j + 2]);
      if (Math.abs(x) <= limit && Math.abs(y) <= limit) near = true;
      coords.push(x, y);
    }
    if (!near) continue;
    if (k < 0) {
      land[k === -1 ? 2 : k === -2 ? 5 : 1].push(coords);
      continue;
    }
    for (let j = 0; j < pts.length; j += 3) {
      if (seen.has(pts[j])) shared.add(pts[j]);
      seen.add(pts[j]);
    }
    ways.push({ id, k, name, f, b, flags, pts, coords });
  }
  for (const { x, y, name } of roads.prepare("select * from places").iterate()) {
    const p = xy(x, y);
    if (Math.abs(p[0]) <= limit && Math.abs(p[1]) <= limit) places[name] = p;
  }
  const nodes = [],
    edges = [],
    names = [""],
    nameIndex = new Map([["", 0]]),
    nodeIndex = new Map(),
    ban = [];
  const via = new Map();
  for (const rule of restrictions)
    if (seen.has(rule.via)) {
      if (!via.has(rule.via)) via.set(rule.via, { ins: [], outs: [], rules: [] });
      via.get(rule.via).rules.push(rule);
    }
  function node(id, x, y) {
    if (!nodeIndex.has(id)) {
      nodeIndex.set(id, nodes.length);
      nodes.push([x, y, signals.has(id) ? 1 : 0]);
    }
    return nodeIndex.get(id);
  }
  for (const { id, k, name, f, b, flags, pts, coords: p } of ways) {
    if (!nameIndex.has(name)) {
      nameIndex.set(name, names.length);
      names.push(name);
    }
    let a = 0,
      dist = 0;
    for (let j = 2; j < p.length; j += 2) {
      const end = pts[j * 1.5];
      dist += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]);
      if (j < p.length - 2 && !shared.has(end) && !signals.has(end) && !via.has(end) && j - a < 120)
        continue;
      const start = pts[a * 1.5];
      if (dist > 0 && start !== end) {
        const u = node(start, p[a], p[a + 1]),
          v = node(end, p[j], p[j + 1]),
          arc = edges.length * 2;
        edges.push([
          u,
          v,
          k,
          nameIndex.get(name),
          f,
          b,
          Math.max(1, Math.round(dist)),
          flags,
          ...p.slice(a + 2, j),
        ]);
        if (f) {
          via.get(start)?.outs.push([arc, id]);
          via.get(end)?.ins.push([arc, id]);
        }
        if (b) {
          via.get(end)?.outs.push([arc + 1, id]);
          via.get(start)?.ins.push([arc + 1, id]);
        }
      }
      dist = 0;
      a = j;
    }
  }
  for (const { ins, outs, rules } of via.values())
    for (const { source, target, rule } of rules)
      for (const [i, w] of ins)
        if (w === source)
          for (const [j, t] of outs) {
            if (source === target && rule === "no_u_turn" && j !== (i ^ 1)) continue;
            if ((target === t) !== rule.startsWith("only_")) ban.push([i, j]);
          }
  return {
    origin: { lat, lon, scale, limit },
    nodes,
    edges,
    names,
    land,
    places,
    suburbs: Object.keys(places),
    addresses: {},
    ban,
    via: [],
  };
}
