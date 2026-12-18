import { sum } from "./utils.js";

const COLORS = [
  "#2563eb",
  "#049d89",
  "#8852e8",
  "#e07724",
  "#d14786",
  "#208cbc",
  "#8e913d",
  "#aa508e",
  "#486687",
  "#aa6142",
  "#378344",
  "#a76dd3",
];
const types = {
  PLT: "Pallet",
  CTN: "Carton",
  SKD: "Skid",
  CRT: "Crate",
  BDL: "Bundle",
  DRM: "Drum",
  MCH: "Machinery",
  PCS: "Piece",
};
const sampleFleet = [
  "HR001",
  "HR002",
  "HR003",
  "HR004",
  "HR005",
  "HR006",
  "HR007",
  "PM001",
  "PM002",
  "FB001",
  "VAN001",
  "VAN002",
].map((id, i) => ({
  id,
  driver: [
    "James Walker",
    "Olivia Chen",
    "Liam Parker",
    "Sarah Patel",
    "Daniel Wu",
    "Marcus Lee",
    "Mia Collins",
    "Caleb Wilson",
    "Nathan Hall",
    "Will Singh",
    "Amelia Scott",
    "Grace Taylor",
  ][i],
  cap: [14, 14, 14, 14, 14, 12, 12, 22, 22, 10, 0, 0][i],
  kg: [8500, 8500, 8500, 8500, 8500, 7000, 7000, 22000, 22000, 6500, 1250, 1250][i],
  cube: [52, 52, 52, 52, 52, 44, 44, 86, 86, 50, 14, 14][i],
  tl: [0, 1, 3, 5, 6].includes(i),
  type:
    i < 7
      ? "HR curtainsider"
      : i < 9
        ? "Prime mover + trailer"
        : i === 9
          ? "HR flatbed"
          : "Large van",
}));
let fleet = sampleFleet;
export function useFleet(vehicles) {
  fleet = vehicles ?? sampleFleet;
}
export function isFlatbed(vehicle) {
  return (
    vehicle.type === "HR flatbed" ||
    ["Flat top", "Drop deck", "Extendable", "Low loader"].includes(vehicle.body)
  );
}
const line = (type, q, kg, l, w, h) => ({ type, q, kg, l, w, h });
export function defaultItem(type = "PLT", quantity = 1) {
  const defaults = {
    PLT: [450, 120, 120, 150],
    CTN: [10, 50, 40, 35],
    SKD: [250, 110, 90, 100],
    CRT: [100, 100, 80, 90],
    BDL: [50, 180, 40, 40],
    DRM: [200, 60, 60, 90],
    MCH: [500, 180, 120, 140],
    PCS: [5, 35, 25, 20],
  };
  return line(type, quantity, ...defaults[type]);
}
const getMetrics = (items) => ({
  kg: sum(items, (i) => i.q * i.kg),
  cube: sum(items, (i) => i.q * i.l * i.w * i.h) / 1e6,
  plt: sum(items, (i) =>
    i.type === "CTN" ? 0 : i.q * Math.ceil(i.l / 120) * Math.ceil(i.w / 120),
  ),
});

export { COLORS, fleet, getMetrics, line, types };

// One summary per physical visit, including every connote at this stop.
export function cargoLabel(group, compact = false) {
  const totals = new Map();
  for (const { items } of group)
    for (const { type, q } of items) totals.set(type, (totals.get(type) || 0) + q);
  return [...totals]
    .map(([t, q]) => q + " " + (compact ? t : types[t] + (q !== 1 && t !== "MCH" ? "s" : "")))
    .join(" + ");
}
export function requirements(group, compact = false) {
  return [
    [group.some((o) => o.pj), "Pallet jack", "PJ"],
    [group.some((o) => o.forklift), "Forklift on site", "FL"],
    [group.some((o) => o.ov), "Oversize", "OS"],
  ]
    .filter(([required]) => required)
    .map((r) => r[compact ? 2 : 1])
    .join(" + ");
}
