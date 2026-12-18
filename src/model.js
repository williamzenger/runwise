import {apiFetch} from "./request.js";
import { ensureRoster } from "./roster.js";
import { createRouter, normalise } from "./router.js";
import { COLORS, fleet, useFleet, getMetrics, line } from "./fleet.js";

// Shared domain state. Load a network before creating or restoring the planning day.
const storageKey = "runwise.rocklea.roads.v2";
let db, depot, DEFAULT_DEPOT, router;
export function regionalData({ lat, lon }) {
  return apiFetch("/api/network?" + new URLSearchParams({ lat, lon }), {
    signal: AbortSignal.timeout(45000),
  }).then((res) => {
    if (!res.ok)
      throw Error("Cannot load local roads. Check the Australian road index and restart Runwise.");
    return res.json();
  });
}
export function useRouter(next) {
  router = next;
}
export function makeRouter(data) {
  return createRouter(
    data,
    () => db.orders,
    () => depot,
  );
}
function initialise(data, saved) {
  router = makeRouter(data);
  const site = { sub: "Rocklea", addr: "56 Goburra Street" };
  DEFAULT_DEPOT = { ...router.locate(site), ...site };
  if (data.origin && saved?.depot) {
    // Edge IDs are specific to a road snapshot. Reconnect by location on reload.
    const depotPoint = router.locate(saved.depot);
    if (!depotPoint) throw Error("The saved depot could not be matched to this road index.");
    Object.assign(saved.depot, depotPoint);
    for (const order of saved.orders) {
      const point = router.locate(order);
      if (point) Object.assign(order, point, { offNetwork: false });
      else {
        delete order.nodeKey;
        order.offNetwork = true;
      }
    }
  }
  replaceDay(saved?.orders ? saved : seed());
}
function replaceDay(day) {
  db = day;
  ensureRoster(day);
  useFleet(day.vehicles);
  setDepot(db.depot);
}
function setDepot(site) {
  depot =
    site || (db.vehicles ? { x: 0, y: -5000, sub: "Brisbane", addr: "Set depot" } : DEFAULT_DEPOT);
}
const vehicleById = (id) => fleet.find((v) => v.id === id),
  orderById = (id) => db.orders.find((o) => o.id === id),
  runById = (id) => db.runs.find((r) => r.id === +id),
  assigned = (id) => db.runs.find((r) => r.ids.includes(id));
function position(o) {
  let point = router.locate(o);
  if (!point && o.lat && o.lon) return { ...o, ...getMetrics(o.items), offNetwork: true };
  if (!point)
    throw Error(
      "Address not found · " + o.sub + " / " + o.addr + ". Choose a matching street address.",
    );
  return { ...o, ...getMetrics(o.items), ...point };
}
function seed() {
  const orders = [
    ["Apex Industrial", "Wacol", "60 Coulson Street", 3, 480, "T", "08:00", "11:00"],
    ["Summit Packaging", "Wacol", "346 Progress Road", 2, 360, "", "09:00", "13:00"],
    ["Pacific Metals", "Richlands", "206 Archerfield Road", 4, 520, "", "07:00", "12:00"],
    ["Northline Supplies", "Richlands", "123 Pine Road", 2, 325, "P", "09:00", "14:00"],
    ["Oak & Co Interiors", "Moorooka", "1213 Ipswich Road", 1, 390, "T", "10:00", "13:00"],
    ["Urban Office Co.", "Moorooka", "358 Beaudesert Road", 6, 18, "C", "08:30", "15:00"],
    ["Atlas Equipment", "Salisbury", "201 Evans Road", 2, 595, "T", "07:30", "11:30"],
    ["Valley Mechanical", "Salisbury", "52 Assembly Street", 1, 800, "O", "09:00", "15:00"],
    ["Delta Hydraulics", "Tennyson", "47 King Arthur Terrace", 3, 480, "T"],
    ["Cedar Works", "Sherwood", "423 Oxley Road", 2, 410, ""],
    ["Bright Home", "Corinda", "65 Nelson Street", 1, 540, "T"],
    ["Oxley Trade Centre", "Oxley", "61 Bannerman Street", 5, 490, ""],
    ["Forge Tools", "Archerfield", "166 Beatty Road", 2, 570, "T"],
    ["Cobalt Services", "Acacia Ridge", "416 Bradman Street", 4, 340, ""],
    ["Hanley Goods", "Coopers Plains", "67 Meadow Avenue", 3, 265, ""],
    ["Orion Labs", "Sunnybank", "183 Station Road", 3, 420, "T"],
    ["Westlink Parts", "Yeronga", "51 Park Road", 4, 350, ""],
    ["Metro Print", "West End", "123 Boundary Street", 2, 250, ""],
    ["River City Fitness", "South Brisbane", "89 Grey Street", 2, 450, ""],
    ["Eastside Traders", "Woolloongabba", "14 Logan Road", 2, 380, "P"],
    ["Carter Electrical", "Annerley", "92 Ekibin Road", 1, 350, ""],
    ["Cedar Works", "Sherwood", "423 Oxley Road", 3, 16, "C"],
  ].map(([name, sub, addr, q, kg, t, start = "", end = ""], i) => {
    const items =
      t === "C"
        ? [line("CTN", q, kg, 60, 50, 40)]
        : t === "O"
          ? [line("MCH", 1, kg, 360, 140, 160)]
          : [line("PLT", q, kg, 120, 120, 120 + (i % 3) * 15)];
    if (!i) items.push(line("CTN", 2, 15, 45, 40, 35));
    return position({
      id: "CN" + (10482 - i),
      name,
      sub,
      addr,
      items,
      phone: "04•• ••• " + (120 + i),
      person:
        ["Alex", "Oscar", "Sophie", "Ella", "Jack"][i % 5] +
        " " +
        ["Taylor", "Brooks", "Mason"][i % 3],
      tl: t === "T",
      ov: t === "O",
      kind: t === "P" ? "Pickup" : "Delivery",
      start,
      end,
      note:
        t === "T"
          ? "No forklift on site. Call before arrival."
          : t === "O"
            ? "Long machinery. Flatbed required."
            : "Report to receiving desk on arrival.",
    });
  });
  return {
    orders,
    factor: 1,
    runs: [
      { id: 1, v: "HR001", ids: [8, 9, 21, 10, 11] },
      { id: 2, v: "HR006", ids: [12, 13, 15, 14] },
      { id: 3, v: "HR003", ids: [17, 18, 19, 20, 16] },
    ].map((r, i) => ({
      ...r,
      ids: r.ids.map((n) => orders[n].id),
      color: COLORS[i],
      start: 420 + 15 * i,
    })),
    off: [],
    serial: 3,
    next: 10483,
  };
}
const isPick = (o) => o.kind === "Pickup",
  runTitle = (r) =>
    r.v +
    " · Run " +
    (db.runs
      .filter((a) => a.v === r.v)
      .sort((a, b) => a.start - b.start || a.id - b.id)
      .findIndex((a) => a.id === r.id) +
      1);
const byId = (r) => r.ids.map(orderById),
  freightSummary = (o) => o.items.map((i) => i.q + " " + i.type).join(" + "),
  truck = (v) => (v.cap ? v.cap + " PLT" : v.cube ? v.cube + " m³" : "Volume unset");
const same = (a, b) =>
  normalise(a.addr) === normalise(b.addr) &&
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
  a.sub === b.sub &&
  a.nodeKey === b.nodeKey &&
  a.kind === b.kind;
function groups(ids) {
  const g = [];
  for (let o of ids.map(orderById)) {
    let a = g.find(
      (a) =>
        same(a[0], o) &&
        a.every(
          (b) =>
            (b.end || "24:00") >= (o.start || "00:00") &&
            (b.start || "00:00") <= (o.end || "24:00"),
        ),
    );
    if (a) a.push(o);
    else g.push([o]);
  }
  return g;
}

export {
  assigned,
  byId,
  db,
  depot,
  freightSummary,
  groups,
  initialise,
  isPick,
  orderById,
  position,
  replaceDay,
  router,
  runById,
  runTitle,
  same,
  seed,
  setDepot,
  storageKey,
  truck,
  vehicleById,
};
