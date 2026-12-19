import { db } from "./model.js";
import { normalise } from "./router.js";
import { date } from "./workspace.js";
export const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const weekday = (day = date) => weekdays[new Date(day + "T12:00Z").getUTCDay()];
export const siteKey = (o) => [o.name, o.addr, o.sub, o.state || "QLD"].map(normalise).join("|");
export function customer(o) {
  return db.customers?.find((c) => c.key === siteKey(o));
}
export function remember(o, changes = {}) {
  const { name, addr, sub, state, postcode, lat, lon, phone, person, forklift, pj } = o;
  const list = (db.customers ??= []);
  let c = customer(o);
  if (!c) {
    c = { key: siteKey(o), closing: {}, reports: [] };
    list.push(c);
  }
  // A one-off job must not overwrite a confirmed site profile.
  if (c.confirmedProfile && !Object.keys(changes).length) return c;
  Object.assign(
    c,
    { name, addr, sub, state, postcode, lat, lon, phone, person, forklift, pj },
    changes,
    { updated: Date.now() },
  );
  return c;
}
export function closing(o) {
  return customer(o)?.closing?.[weekday()];
}
export function savedMatches(name, q = "", sub = "") {
  const key = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  return (db.customers || [])
    .filter(
      (c) =>
        key(c.name).includes(key(name)) &&
        key(c.addr).startsWith(key(q)) &&
        key(c.sub).startsWith(key(sub)),
    )
    .sort((a, b) => b.updated - a.updated)
    .map((c) => ({ ...c, business: c.name }));
}

// Suggest structured fields for review. Comments never create a confirmed rule.
export function suggestedHours(comment) {
  const day =
    weekdays.find((d) => new RegExp("\\b" + d + "s?\\b", "i").test(comment)) ||
    weekdays["日一二三四五六".indexOf(comment.match(/(?:周|星期)([日一二三四五六])/)?.[1])];
  const match = comment.match(/(?:^|[^0-9])(\d{1,2})[:：]([0-5]\d)\s*(am|pm)?/i);
  if (!day || !match || +match[1] > 23) return null;
  let hour = +match[1];
  if (hour < 12 && (/下午/.test(comment) || match[3]?.toLowerCase() === "pm")) hour += 12;
  if (hour === 12 && match[3]?.toLowerCase() === "am") hour = 0;
  return { day, time: String(hour).padStart(2, "0") + ":" + match[2] };
}
