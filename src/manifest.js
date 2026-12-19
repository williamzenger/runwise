import { orderById, position, router } from "./model.js";
import { line, types } from "./fleet.js";
import { formatTime } from "./utils.js";
import { normalise } from "./router.js";

const headers = [
  "Connote",
  "Consignee",
  "Address",
  "Suburb",
  "Task",
  "Type",
  "Qty",
  "Kg",
  "Length",
  "Width",
  "Height",
  "TailLift",
  "Oversize",
  "Start",
  "End",
  "Contact",
  "Phone",
  "Instructions",
  "State",
  "Postcode",
  "PalletJack",
  "ForkliftOnSite",
];
function validate(o) {
  if (
    !o.addr ||
    !o.name ||
    !o.sub ||
    /[<>]/.test(o.sub) ||
    (!o.lat && !Object.hasOwn(router.zones, o.sub))
  )
    return "Enter a name, street address and supported suburb.";
  if (!o.lat && (!router.locate(o) || (o.state && o.state !== "QLD")))
    return "Choose a street address from the suggestions.";
  if (!o.person?.trim() || !o.phone?.trim())
    return "Contact person and contact phone are required.";
  if (!["Delivery", "Pickup"].includes(o.kind)) return "Enter Delivery or Pickup.";
  if ([o.start, o.end].some((t) => t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
    return "Use HH:MM for a window time or leave it blank.";
  if (o.start && o.end && o.start >= o.end) return "Window end must follow start.";
  if (
    !o.items.length ||
    o.items.some(
      (i) =>
        !Object.hasOwn(types, i.type) ||
        !Number.isInteger(i.q) ||
        [i.q, i.l, i.w, i.h, i.kg].some((x) => !Number.isFinite(x) || x <= 0 || x > 100000),
    )
  )
    return "Check the freight type, whole quantity, weight and dimensions. Use positive values.";
}
function parseCsv(s) {
  let a = [],
    row = [],
    v = "",
    quote = false;
  for (let i = 0; i < s.length; i++) {
    let ch = s[i];
    if (ch === '"') {
      if (quote && s[i + 1] === '"') {
        i++;
        v += '"';
      } else quote = !quote;
    } else if (!quote && ch === ",") {
      row.push(v);
      v = "";
    } else if (!quote && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(v);
      a.push(row);
      row = [];
      v = "";
    } else v += ch;
  }
  if (quote) throw Error("Unclosed quote in CSV");
  a.push([...row, v]);
  return a;
}
function parseRows(rowsIn, matches = new Map()) {
  let data = rowsIn.filter((r) => r.some((v) => String(v || "").trim()));
  if (data.length < 2 || data.length > 501) throw Error("Use a header and 1–500 item rows.");
  let h = data.shift().map((s) => String(s).trim().toLowerCase());
  if (
    headers
      .slice(0, 13)
      .filter((x) => x !== "TailLift")
      .some((x) => !h.includes(x.toLowerCase()))
  )
    throw Error("Missing columns. Use the CSV template headers.");
  let result = new Map();
  data.forEach((row, j) => {
    let [
      id,
      name,
      addr,
      sub,
      kind,
      type,
      q,
      kg,
      l,
      w,
      hi,
      tl,
      ov,
      start,
      end,
      person,
      phone,
      note,
      state,
      postcode,
      pj,
      forklift,
    ] = headers.map((x) => String(row[h.indexOf(x.toLowerCase())] || "").trim());
    let fail = (s) => {
      throw Error("Row " + (j + 2) + " · " + s);
    };
    if (
      ["cancelled", "failed", "completed"].includes(
        String(row[h.indexOf("status")] || "")
          .trim()
          .toLowerCase(),
      )
    )
      fail("Remove completed, failed and cancelled jobs. Use Rebook for a failed attempt.");
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,28}$/.test(id) || orderById(id))
      fail("Use a new, unique alphanumeric connote.");
    let time = (s) => (s && +s >= 0 && +s < 1 ? formatTime(Math.round(+s * 1440)) : s);
    let yn = (s) => {
      if (!/^(yes|no|true|false|0|1)$/i.test(s)) fail("Use Yes or No for equipment flags.");
      return /^(yes|true|1)$/i.test(s);
    };
    sub = Object.keys(router.zones).find((s) => normalise(s) === normalise(sub)) || sub;
    let o = {
      id,
      name,
      addr,
      sub,
      kind,
      start: time(start),
      end: time(end),
      tl: tl ? yn(tl) : false,
      forklift: forklift ? yn(forklift) : false,
      pj: pj ? yn(pj) : false,
      ov: yn(ov),
      person,
      phone,
      note,
      state: state.toUpperCase(),
      postcode,
      ...matches.get(row),
    };
    let i = line(type.toUpperCase(), +q, +kg, +l, +w, +hi),
      err = validate({ ...o, items: [i] });
    if (err) fail(id + " · " + err);
    if (!result.has(id)) result.set(id, { ...o, items: [] });
    let a = result.get(id);
    if (Object.keys(o).some((k) => a[k] !== o[k])) fail("Repeated connote has different details.");
    a.items.push(i);
  });
  return Array.from(result.values()).map(position);
}

export { headers, parseCsv, parseRows, validate };
