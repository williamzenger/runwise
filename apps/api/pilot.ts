import { suggestedHours } from "../../src/receiving.js";
import { unavailable } from "../../src/roster.js";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import type { Plan } from "../../packages/validation/day.ts";
import { normalise } from "../../src/router.js";
import { denied } from "./postgres.ts";
export const Command = z
  .object({
    run: z.int().positive(),
    version: z.int().positive(),
    vehicle: z.string().min(1),
    driver: z.string().min(1),
    action: z.enum(["start", "arrive", "complete", "fail", "return", "rest", "lunch", "resume"]),
    id: z.string().optional(),
    receiver: z.string().trim().max(100).optional(),
    signature: z
      .string()
      .max(100000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/)
      .optional(),
    photo: z
      .string()
      .max(400000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)
      .optional(),
    reason: z
      .enum(["Site closed", "No answer", "No access", "Damaged freight", "Other"])
      .optional(),
    comment: z.string().trim().max(600).optional(),
  })
  .strict();
type Job = Plan["orders"][number];
function siteKey(o: Job) {
  return [o.name, o.addr, o.sub, o.state || "QLD"].map(normalise).join("|");
}
function conflict(): never {
  throw Object.assign(Error("Run changed"), { statusCode: 409 });
}
function assigned(day: Plan, user?: string) {
  const name = user ? day.staff?.find((s) => s.driverAccount === user)?.name : undefined;
  return day.runs.filter(
    (r) =>
      r.pub && (!user || (name && day.vehicles.some((v) => v.id === r.v && v.driver === name))),
  );
}
export function driverView(day: Plan, user?: string) {
  return assigned(day, user)
    .map((r) => {
      const vehicle = day.vehicles.find((v) => v.id === r.v)!;
      const visits = r.schedule?.visits || [];
      const sequence = new Map(
        visits.flatMap((group, index) => group.map((id) => [id, index + 1] as const)),
      );
      const planned = sequence.size === r.ids.length && r.ids.every((id) => sequence.has(id));
      return {
        run: r.id,
        version: r.version || 1,
        driver: vehicle.driver,
        vehicle: r.v,
        start: r.start,
        started: r.started,
        returned: r.returned,
        schedule: r.schedule,
        pauses: r.pauses || [],
        jobs: (planned ? [...sequence.keys()] : r.ids).map((id, index) => {
          const o = day.orders.find((o) => o.id === id)!;
          const site = day.customers?.find((c) => c.key === siteKey(o));
          return {
            id,
            kind: o.kind,
            name: o.name,
            addr: o.addr,
            sub: o.sub,
            state: o.state,
            postcode: o.postcode,
            person: o.person,
            phone: o.phone,
            items: o.items,
            start: o.start,
            end: o.end,
            pj: o.pj || o.tl,
            forklift: o.forklift,
            ov: o.ov,
            note: String(o.note || ""),
            preference: String(site?.preference || ""),
            arrived: o.arrived,
            completedAt: o.completedAt,
            failed: !!o.failure,
            failedAt: (o.failure as { at?: string } | undefined)?.at,
            stop: planned ? sequence.get(id)! : index + 1,
          };
        }),
      };
    })
    .sort((a, b) => a.start - b.start);
}
export function applyCommand(day: Plan, date: string, c: z.infer<typeof Command>, user?: string) {
  const r = assigned(day, user).find((x) => x.id === c.run);
  if (!r) throw denied();
  const v = day.vehicles.find((x) => x.id === r.v)!;
  if (v.id !== c.vehicle || v.driver !== c.driver || (r.version || 1) !== c.version || r.returned)
    conflict();
  const at = new Date().toISOString();
  const jobs = r.ids.map((id) => day.orders.find((o) => o.id === id)!);
  if (c.action === "start") {
    if (
      r.started ||
      unavailable(day, v) ||
      day.off.includes(v.id) ||
      day.runs.some((other) => other.v === v.id && other.started && !other.returned)
    )
      conflict();
    r.started = at;
    return;
  }
  if (!r.started) conflict();
  const active = r.pauses?.at(-1);
  if (c.action === "resume") {
    if (!active || active.until) conflict();
    active.until = at;
    return;
  }
  if (active && !active.until) conflict();
  if (c.action === "rest" || c.action === "lunch") {
    (r.pauses ??= []).push({ kind: c.action === "rest" ? "Rest" : "Lunch", from: at });
    return;
  }
  if (c.action === "return") {
    if (jobs.some((o) => !o.completedAt && !o.failure)) conflict();
    r.returned = at;
    return;
  }
  const o = jobs.find((o) => o.id === c.id);
  if (!o || o.cancelled || o.completedAt || o.failure) conflict();
  const record = (event: string) => (o.history ??= []).push({ by: c.driver, at, event });
  if (c.action === "arrive") {
    if (o.arrived) conflict();
    o.arrived = at;
    record("Arrived");
    return;
  }
  if (!o.arrived) conflict();
  if (c.action === "fail") {
    if (!c.reason || !c.comment) conflict();
    const report = {
      ...suggestedHours(c.comment),
      id: o.id,
      at,
      date,
      driver: c.driver,
      reason: c.reason,
      comment: c.comment,
    };
    o.failure = report;
    record("Failed · " + c.reason);
    const key = siteKey(o);
    const sites = (day.customers ??= []);
    let site = sites.find((x) => x.key === key);
    if (!site) {
      const { name, addr, sub, state, postcode, person, phone, lat, lon, pj, forklift } = o;
      site = {
        key,
        name,
        addr,
        sub,
        state,
        postcode,
        person,
        phone,
        lat,
        lon,
        pj,
        forklift,
        closing: {},
        reports: [],
      };
      sites.push(site);
    }
    site.reports = [...(Array.isArray(site.reports) ? site.reports : []), report];
    site.updated = Date.now();
    return;
  }
  if (!c.receiver || (!c.photo && !c.signature)) conflict();
  if (c.signature && !c.signature.startsWith("data:image/png;base64,iVBORw0KGgo")) conflict();
  if (c.photo && !c.photo.startsWith("data:image/jpeg;base64,/9j/")) conflict();
  o.completedAt = at;
  o.proof = true;
  record(o.kind === "Pickup" ? "Collected · proof saved" : "Delivered · proof saved");
  return {
    id: o.id,
    kind: o.kind,
    at,
    receiver: c.receiver,
    signature: c.signature,
    photo: c.photo,
    driver: c.driver,
    actor: user || "local",
    vehicle: v.id,
    run: r.id,
    date,
  };
}
// Snapshot writes cannot fabricate POD markers or undo a driver's confirmed events.
export function guardEvents(previous: Plan, next: Plan, cloud = false) {
  if (cloud) {
    const before = new Map(previous.orders.map((o) => [o.id, o]));
    const after = new Map(next.orders.map((o) => [o.id, o]));
    for (const o of [...previous.orders, ...next.orders]) {
      const a = before.get(o.id),
        b = after.get(o.id);
      if (a?.completedAt !== b?.completedAt || !isDeepStrictEqual(a?.failure, b?.failure))
        conflict();
    }
  }
  for (const o of next.orders) {
    const prior = previous.orders.find((p) => p.id === o.id);
    if (o.proof !== prior?.proof || o.arrived !== prior?.arrived) conflict();
  }
  for (const o of previous.orders.filter((o) => o.arrived || o.proof)) {
    const n = next.orders.find((p) => p.id === o.id);
    if (!n || o.completedAt !== n.completedAt || !isDeepStrictEqual(o.failure, n.failure))
      conflict();
  }
  for (const r of next.runs) {
    const prior = previous.runs.find((p) => p.id === r.id);
    if (!isDeepStrictEqual(r.pauses, prior?.pauses)) conflict();
    if (r.started !== prior?.started || r.returned !== prior?.returned) conflict();
  }
  for (const r of previous.runs.filter((r) => r.started)) {
    const n = next.runs.find((p) => p.id === r.id);
    if (
      !n?.pub ||
      r.v !== n.v ||
      r.start !== n.start ||
      !isDeepStrictEqual(r.ids, n.ids.slice(0, r.ids.length)) ||
      (r.returned && n.ids.length !== r.ids.length)
    )
      conflict();
  }
}
