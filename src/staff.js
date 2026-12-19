import { minutes } from "./utils.js";
export function due(iso, day, label) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  const days = Math.round((Date.parse(iso) - Date.parse(day)) / 86400000);
  return days > 30
    ? ""
    : label + (days < 0 ? " overdue" : days === 0 ? " due today" : " due in " + days + "d");
}
export function shiftTotals({ start, end, rest = 0 }, standard = 8) {
  if (!start || !end || minutes(end) <= minutes(start))
    throw Error("Finish must follow start on this planning day.");
  const duration = minutes(end) - minutes(start);
  if (!Number.isInteger(rest) || rest < 0 || rest >= duration)
    throw Error("Break must be shorter than the shift.");
  const worked = duration - rest;
  return { worked, overtime: Math.max(0, worked - Math.round(standard * 60)) };
}
export function hours(n) {
  return Math.floor(n / 60) + "h " + String(n % 60).padStart(2, "0") + "m";
}
export function driverInfo(day, name) {
  const p = day.staff?.find((p) => p.name === name) || {};

  return { profile: p };
}
export function driverRuns(day, name, aliases = []) {
  const names = new Set([name, ...aliases]);
  return day.runs
    .filter((r) => names.has(r.driverAtPublish || day.vehicles.find((v) => v.id === r.v)?.driver))
    .sort((x, y) => x.start - y.start);
}
export function renameDriver(day, index, profile) {
  const old = day.drivers[index],
    name = profile.name;
  const key = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
  if (
    !old ||
    !name.trim() ||
    name.length > 80 ||
    day.drivers.some((d, i) => i !== index && key(d) === key(name)) ||
    day.staff?.some((p) => p.name !== old && p.aliases?.some((a) => key(a) === key(name)))
  )
    throw Error("Enter a unique driver name (1–80 characters).");
  return () => {
    if (name !== old) {
      profile.aliases = [...new Set([...(profile.aliases || []), old])].filter((a) => a !== name);
      day.drivers[index] = name;
      day.leave = day.leave.map((d) => (d === old ? name : d));
      for (const v of day.vehicles) {
        if (v.driver === old) v.driver = name;
        if (v.regular?.driver === old) v.regular.driver = name;
      }
      for (const s of day.shifts || []) if (s.name === old) s.name = name;
    }
    day.staff = [...(day.staff || []).filter((p) => p.name !== old), profile];
  };
}
