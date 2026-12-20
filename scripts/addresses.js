import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
export const localData = process.env.RUNWISE_GEO_DIR || join(homedir(), ".runwise");
let index;
const title = (s) => s.toLowerCase().replace(/(^|[ '-])\w/g, (c) => c.toUpperCase());
const clean = (s) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
const states = /\b(NSW|VIC|SA|WA|ACT|QLD|NT|TAS|OT)\b$/;
const types = {
  ST: "STREET",
  RD: "ROAD",
  AV: "AVENUE",
  AVE: "AVENUE",
  HWY: "HIGHWAY",
  DR: "DRIVE",
  PL: "PLACE",
  TCE: "TERRACE",
  CCT: "CIRCUIT",
  CT: "COURT",
  PDE: "PARADE",
  BLVD: "BOULEVARD",
  LN: "LANE",
  CRES: "CRESCENT",
  CR: "CRESCENT",
};
export function suggest(input) {
  index ??= new DatabaseSync(join(localData, "addresses.sqlite"), { readOnly: true });
  let q = clean(input.q).replace(/\s+AUSTRALIA$/, ""),
    sub = clean(input.sub),
    state = clean(input.state),
    post = clean(input.postcode);
  const tail = q.match(/\b(\d{4})$/);
  if (tail) {
    post = tail[1];
    q = q.slice(0, -4).trim();
  }
  const suffix = q.match(states);
  if (suffix) {
    state = suffix[1];
    q = q.slice(0, -state.length).trim();
  }
  if (input.kind === "sub") {
    const prefix = sub || q;
    if (!prefix && !post) return [];
    return index
      .prepare(
        "SELECT DISTINCT sub,state,postcode FROM streets WHERE " +
          (post ? "postcode=?" : "sub>=? and sub<?") +
          " AND (?='' OR state=?) LIMIT 5",
      )
      .all(...(post ? [post] : [prefix, prefix + "\uffff"]), state, state)
      .map((r) => ({ ...r, sub: title(r.sub) }));
  }
  const parts = q.match(
    /^(?:(?:UNIT |APT |SUITE |SHOP |U)?([0-9A-Z-]+)\s*\/\s*|(?:UNIT |APT |SUITE |SHOP |U)([0-9A-Z-]+) )?((?:LOT )?\d+[A-Z]?(?:-\d+[A-Z]?)?)\s+(.+)$/,
  );
  const number = parts?.[3],
    unit = parts?.[1] || parts?.[2] || "";
  let phrase = parts?.[4] || q;
  if (phrase.length < 2) return [];
  if (/[^A-Z0-9 '\-/&()]/.test(phrase)) return [];
  const words = phrase.split(" ");
  for (let i = 1; i < words.length; i++)
    if (Object.hasOwn(types, words[i])) words[i] = types[words[i]];
  phrase = words.join(" ");
  const prefix = words[0];
  let conditions = ["road>=?", "road<?"],
    args = [prefix, prefix + "\uffff"];
  if (state) {
    conditions.push("state=?");
    args.push(state);
  }
  if (post) {
    conditions.push("postcode=?");
    args.push(post);
  }
  if (sub) {
    conditions.push("sub>=?", "sub<?");
    args.push(sub, sub + "\uffff");
  }
  conditions.push("substr(road||' '||sub,1,length(?))=?");
  args.push(phrase, phrase);
  const sql =
    "SELECT road,sub,state,postcode,points FROM streets WHERE " +
    conditions.join(" AND ") +
    " LIMIT 1400";
  let results = [];
  for (const row of index.prepare(sql).iterate(...args)) {
    const { road, sub, state, postcode } = row;
    const points = JSON.parse(row.points);
    const exact = number ? points.filter(([n]) => n === number) : [];
    // Offer a registered range as a suggestion without claiming an exact unit match.
    const picked = !number
      ? points.slice(0, 5)
      : exact.length
        ? exact
        : points.filter(([n]) => n.startsWith(number + "-"));
    for (const [n, y, x] of picked) {
      const lat = +y / 1e6,
        lon = +x / 1e6;
      const score =
        (input.lat ? Math.hypot(input.lat - lat, input.lon - lon) : 0) +
        (number && number !== n ? 100 : 0);
      results.push({
        addr: (unit ? unit + "/" : "") + n + " " + title(road),
        sub: title(sub),
        state,
        postcode,
        lat,
        lon,
        score,
      });
    }
    if (results.length >= 5 && !input.lat) break;
  }
  return results
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map(({ score, ...item }) => item);
}

// Public branch locations from https://www.northline.com.au/locations/.
// Require a matching G-NAF street number and locality before suggesting a site.
const branches = [
  ["16 Dawson Street", "East Arm", "0822", "Darwin"],
  ["8 McDonald Street", "Alice Springs", "0870"],
  ["20 Wood Street", "Bundamba", "4304", "Brisbane"],
  ["20 Gallipoli Drive", "Regency Park", "5010", "Adelaide"],
  ["103 Draper Street", "Portsmith", "4870", "Cairns"],
  ["40-88 Forrester Road", "St Marys", "2760", "Sydney"],
];
const fold = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
let directory;
export function search(input) {
  const company = fold(input.business);
  if (company.length < 2 || input.kind === "sub") return suggest(input);
  const places = branches
    .map(([addr, sub, post, city]) => ({ name: "Northline", addr, sub, post, city }))
    .filter((p) => fold(p.name + " " + (p.city || p.sub)).startsWith(company));
  try {
    directory ??= new DatabaseSync(join(localData, "business.sqlite"), { readOnly: true });
    places.push(
      ...directory
        .prepare(
          "SELECT name,addr,sub,post FROM business WHERE key>=? AND key<? ORDER BY key LIMIT 1000",
        )
        .all(company, company + "~"),
    );
  } catch (e) {
    if (e.code !== "ERR_SQLITE_ERROR") throw e;
  }
  const keys = new Set(),
    hits = [];
  const q = fold(clean(input.q).replace(/\s+(?:NSW|QLD|NT|WA|ACT|SA|VIC|TAS)(?:\s+\d{4})?$/, ""));
  for (const p of places) {
    if (
      !fold(p.addr + " " + p.sub).startsWith(q) &&
      !fold(p.addr + " " + (p.city || "")).startsWith(q)
    )
      continue;
    if (input.sub && !fold(p.sub).startsWith(fold(input.sub))) continue;
    if (input.postcode && input.postcode !== p.post) continue;
    const street = clean(p.addr).replace(/ (ST|RD|DR|CT|AVE|HWY)$/, (_, t) => " " + types[t]);
    const parts = street.match(/^(\S+) (.+)$/);
    if (!parts) continue;
    index ??= new DatabaseSync(join(localData, "addresses.sqlite"), { readOnly: true });
    const rows = index
      .prepare("SELECT * FROM streets WHERE road=? AND (?='' OR sub=?) AND (?='' OR postcode=?)")
      .all(parts[2], clean(p.sub), clean(p.sub), p.post, p.post);
    if (rows.length !== 1) continue;
    const row = rows[0],
      point = JSON.parse(row.points).find(([n]) => n === parts[1]);
    if (!point || (input.state && input.state !== row.state)) continue;
    const requestedState = clean(input.q).match(
      /\b(NSW|QLD|NT|WA|ACT|SA|VIC|TAS)(?:\s+\d{4})?$/,
    )?.[1];
    const requestedPost = clean(input.q).match(/\s(\d{4})$/)?.[1];
    if (
      (requestedState && requestedState !== row.state) ||
      (requestedPost && requestedPost !== row.postcode)
    )
      continue;
    const addr = point[0] + " " + title(row.road),
      sub = title(row.sub);
    const key = addr + sub + row.state;
    if (keys.has(key)) continue;
    keys.add(key);
    hits.push({
      business: p.name,
      addr,
      sub,
      state: row.state,
      postcode: row.postcode,
      lat: +point[1] / 1e6,
      lon: +point[2] / 1e6,
    });
  }
  if (input.lat)
    hits.sort(
      (a, b) =>
        Math.hypot(input.lat - a.lat, input.lon - a.lon) -
        Math.hypot(input.lat - b.lat, input.lon - b.lon),
    );
  if (!q) return hits.slice(0, 5);
  return [...hits, ...suggest(input).filter((r) => !keys.has(r.addr + r.sub + r.state))].slice(
    0,
    5,
  );
}
