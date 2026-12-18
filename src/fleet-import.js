import { parseCsv } from "./manifest.js";

export const vehicleTypes = ["HR curtainsider", "Prime mover", "HR flatbed", "Large van"];
export const limits = ["kg", "cube", "lengthCm", "widthCm", "heightCm"];
export const fleetColumns = [
  "Vehicle ID",
  "Driver name",
  "Vehicle type",
  "Pallet spaces",
  "Tail lift",
  "Payload (kg)",
  "Volume (m³)",
  "Usable length (cm)",
  "Usable width (cm)",
  "Usable height (cm)",
];
export const fleetTemplate = [
  fleetColumns,
  ["HR01", "Alex Harper", vehicleTypes[0], 14, "Yes", "", "", "", "", ""],
  ["VAN01", "Sam Lee", vehicleTypes[3], "", "No", "", "14", "", "", ""],
]
  .map((row) => row.join(","))
  .join("\r\n");
const clean = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
const key = (v) => clean(v).toLowerCase();
export function pairing(fields, existing) {
  const [reg, driver, typeName, cap, lift, ...values] = fields.map(clean);
  const id = reg.toUpperCase(),
    type =
      typeName === "Prime mover + trailer"
        ? typeName
        : vehicleTypes.find((t) => key(t) === key(typeName));
  if (!/^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(id))
    throw Error("Check vehicle ID. Use letters, numbers, hyphens or underscores.");
  if (existing.some((v) => v.id === id)) throw Error("Duplicate vehicle ID");
  if (driver.length > 80) throw Error("Enter a driver name up to 80 characters.");
  if (driver && existing.some((v) => key(v.driver) === key(driver)))
    throw Error("Driver already paired. Add initials for different drivers with the same name.");
  if (!type) throw Error("Unknown vehicle type");
  const van = type === vehicleTypes[3] || type === "Prime mover";
  if (van ? !!cap : !/^\d+$/.test(cap) || +cap < 1 || +cap > 500)
    throw Error(
      van
        ? "Leave pallet spaces empty for vans and prime movers."
        : "Pallet spaces must be a whole number from 1 to 500.",
    );
  if (!/^(yes|no|true|false|1|0)$/i.test(lift)) throw Error("Enter Yes or No for tail lift.");
  const v = { id, driver, type, tl: /^(yes|true|1)$/i.test(lift), cap: van ? null : +cap };
  limits.forEach((name, i) => {
    const x = values[i];
    if (x && (!/^\d*\.?\d+$/.test(x) || !(+x > 0 && +x <= 100000)))
      throw Error("Check " + fleetColumns[i + 5] + ". Use a positive number or leave blank.");
    v[name] = x ? +x : null;
  });
  return v;
}
export function previewFleet(text, existing) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const header = rows.shift().map(key);
  const indices = fleetColumns.map((h) => header.indexOf(key(h)));
  if (
    indices.slice(0, 5).includes(-1) ||
    new Set(header).size !== header.length ||
    header.some((h) => !fleetColumns.map(key).includes(h))
  )
    throw Error("Use the five required columns in the template and unique headers.");
  const seen = [...existing],
    preview = [];
  for (const [index, row] of rows.entries()) {
    if (!row.some(clean)) continue;
    const result = { line: index + 2, fields: indices.map((i) => clean(row[i])) };
    try {
      if (row.length !== header.length) throw Error("Column count does not match the header.");
      result.vehicle = pairing(result.fields, seen);
      seen.push(result.vehicle);
    } catch (e) {
      result.error = e.message;
    }
    preview.push(result);
  }
  if (!preview.length || preview.length > 500) throw Error("Use 1–500 vehicle and driver pairs.");
  return preview;
}
