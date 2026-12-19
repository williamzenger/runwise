// Compare business fields only. Road snapping and recalculated metrics are not user edits.
import { formatTime } from "./utils.js";
const fields = [
  "name",
  "addr",
  "sub",
  "state",
  "postcode",
  "person",
  "phone",
  "kind",
  "start",
  "end",
  "pj",
  "forklift",
  "ov",
  "tl",
  "note",
  "items",
];
function index(day) {
  const entries = new Map();
  for (const r of day.runs)
    r.ids.forEach((id, i) =>
      entries.set(
        id,
        [
          r.v,
          "run " + r.id,
          "position " + (i + 1),
          r.pub ? "published" : "draft",
          formatTime(r.start),
        ].join(" · "),
      ),
    );
  return entries;
}
export function recordChanges(before, after, action) {
  const old = new Map(before.orders.map((o) => [o.id, o]));
  const prior = index(before),
    next = index(after);
  for (const o of after.orders) {
    const a = old.get(o.id);
    if (a?.history) o.history = a.history;
    const events = [];
    if (!a)
      events.push(
        o.source
          ? o.source.type + " from " + o.source.id + " · " + o.source.day
          : action === "doimport"
            ? "Imported"
            : "Created",
      );
    else {
      const changed = fields.filter((k) => JSON.stringify(o[k]) !== JSON.stringify(a[k]));
      if (changed.length) events.push("Edited " + changed.join(", "));
      if (o.cancelled && !a.cancelled) events.push("Cancelled · " + o.cancelled);
      if (o.failure && JSON.stringify(o.failure) !== JSON.stringify(a.failure))
        events.push("Failed · " + o.failure.reason + " · " + o.failure.comment);
      if (o.completedAt && !a.completedAt)
        events.push(o.kind === "Pickup" ? "Collected" : "Delivered");
    }
    if (prior.get(o.id) !== next.get(o.id)) events.push(next.get(o.id) || "Unassigned");
    if (events.length)
      o.history = [
        ...(a?.history || []),
        {
          at: new Date().toISOString(),
          by: after.dispatcher || "Dispatcher",
          event: events.join(" / "),
        },
      ];
  }
}
