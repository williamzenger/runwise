import {
  assigned,
  byId,
  db,
  depot,
  groups,
  isPick,
  router,
  runById,
  vehicleById,
} from "./model.js";
import { formatNumber, minutes, sum } from "./utils.js";
import { customer, closing, weekday } from "./customers.js";
import { equipment, unavailable } from "./roster.js";
import { isFlatbed } from "./fleet.js";
import { due, driverInfo } from "./staff.js";
import { date } from "./workspace.js";
import { duration } from "./router.js";

// Times are minutes from midnight at the depot. Distances are metres until display.
function publishedGroups(r) {
  const boundaries = [0, ...r.additions.map((batch) => batch.offset), r.ids.length];
  return boundaries.slice(1).flatMap((end, i) => groups(r.ids.slice(boundaries[i], end)));
}
// Qualify against the original depot-to-depot estimate, never time added by a break.
export function breakPlan(start, end, stops = []) {
  return [
    { kind: "Rest", limit: 330, minutes: 15 },
    { kind: "Lunch", limit: 480, minutes: 30 },
  ]
    .filter((b) => end - start > b.limit)
    .map(({ kind, limit, minutes }) => {
      const target = start + limit;
      // Prefer a completed visit within the preceding hour. Otherwise reserve time
      // in the long segment without assuming a particular roadside location.
      const gap = stops.find(
        (g) => g.wait >= minutes && g.eta <= target && g.eta + g.wait - minutes >= target - 60,
      );
      const at = gap
        ? Math.min(target, gap.eta + gap.wait - minutes)
        : (stops.findLast((g) => g.leave <= target && g.leave >= target - 60)?.leave ?? target);
      return { kind, at, minutes };
    });
}
function calc(r) {
  const base = calculate(r, []);
  const plan = breakPlan(r.start, base.now, base.stops);
  return plan.length ? calculate(r, plan) : base;
}
function calculate(r, plan) {
  const v = equipment(db, vehicleById(r.v)),
    a = byId(r),
    // An appended booking cannot silently become part of an earlier, possibly
    // completed visit. Merge matching orders within the same update only.
    stops = r.pub && r.additions?.length ? publishedGroups(r) : groups(r.ids),
    errs = [],
    warn = [],
    del = a.filter((o) => !isPick(o)),
    load = {};
  let km = 0,
    now = r.start,
    last = depot,
    late = 0;
  for (const k of ["kg", "cube", "plt"]) load[k] = sum(del, (o) => o[k]);
  const peak = { ...load };
  if (db.vehicles && [v.kg, v.cube, v.lengthCm, v.widthCm, v.heightCm].some((n) => !n))
    warn.push("Some vehicle limits are unset. Check weight, volume and fit manually.");
  const trailer = db.trailers?.find((t) => t.id === v.trailer);
  for (const reminder of [
    due(v.expiry, date, "Vehicle rego"),
    due(v.service, date, "Vehicle service"),
    due(trailer?.expiry, date, "Trailer rego"),
    due(trailer?.service, date, "Trailer service"),
    due(driverInfo(db, v.driver).profile.expiry, date, "Driver licence"),
  ])
    if (reminder) warn.push(reminder);
  const block = unavailable(db, v);
  if (block) errs.push(block);
  if (db.off.includes(v.id)) errs.push("Vehicle unavailable");
  if (a.some((o) => o.cancelled)) errs.push("Cancelled freight cannot be assigned");
  if (a.some((o) => o.tl) && !v.tl) errs.push("Tail lift required");
  if (a.some((o) => o.pj) && !(v.pj ?? v.tl)) errs.push("Pallet jack required");
  if (a.some((o) => o.ov) && !isFlatbed(v)) errs.push("Oversize requires flatbed review");
  if (a.some((o) => !o.ov && o.items.some((i) => i.type === "CTN")) && isFlatbed(v))
    errs.push("Enclosed space required for cartons");
  if (!v.cap && a.some((o) => o.plt)) errs.push("Van accepts cartons only");
  if (
    a.some((o) =>
      o.items.some(
        (i) =>
          i.l > (v.lengthCm ?? (db.vehicles ? Infinity : v.cap ? v.cap * 60 : 350)) ||
          i.w > (v.widthCm ?? (db.vehicles ? Infinity : v.cap ? 245 : 175)) ||
          i.h > (v.heightCm ?? (db.vehicles ? Infinity : v.cap ? 260 : 190)),
      ),
    )
  )
    errs.push("Item exceeds vehicle dimensions");
  let drive = 0,
    wait = 0,
    service = 0,
    flags = 0,
    metres = 0;
  const breaks = [];
  let rest = 0,
    delay = 0;
  function advance(delta, opening = null) {
    let end = now + delta;
    const waiting = opening !== null;
    const baselineEnd = waiting ? Math.max(now - delay, opening) : end - delay;
    while (breaks.length < plan.length) {
      const next = plan[breaks.length];
      const at = Math.max(now, next.at + (waiting ? 0 : delay));
      if (at >= end) break;
      breaks.push({ ...next, at });
      rest += next.minutes;
      delay += next.minutes;
      end = waiting ? Math.max(end, at + next.minutes) : end + next.minutes;
    }
    delay = end - baselineEnd;
    now = end;
  }
  function travel(o) {
    const leg = router.roadLeg(last, o);
    if (!leg) {
      errs.push(
        o.offNetwork
          ? o.id + " outside local road map"
          : "No road connection to " + (o.id || "depot"),
      );
      last = o;
      return null;
    }
    const legMinutes = duration(leg, r);
    metres += leg.m;
    advance(legMinutes);
    drive += legMinutes;
    flags |= leg.flags;
    last = o;
    return leg;
  }
  for (let group of stops) {
    let o = group[0];
    group.leg = travel(o);
    group.eta = now;
    const end = Math.min(...group.map((b) => (b.end ? minutes(b.end) : 1440))),
      start = Math.max(...group.map((b) => minutes(b.start)));
    let opening = 0;
    const previousRest = rest;
    for (const job of group) {
      const site = customer(job);
      if (site?.pj && !(v.pj ?? v.tl)) errs.push(job.id + " · site requires a pallet jack");
      if (site?.closed?.includes(weekday())) errs.push(job.id + " · closed on " + weekday());
      opening = Math.max(opening, minutes(site?.opening?.[weekday()]));
    }
    if (isPick(o)) opening = Math.max(opening, start);
    advance(Math.max(0, opening - now), opening);
    if (isPick(o) && now > end) errs.push("Pickup window missed · " + o.id);
    if (!isPick(o) && (start || end < 1440)) {
      const gap = Math.max(0, start - now, now - end);
      if (gap) {
        warn.push(o.id + " outside preferred window");
        late += gap;
      }
    }
    for (const job of group) {
      const cutoff = closing(job);
      if (cutoff && now >= minutes(cutoff))
        errs.push(job.id + " · " + weekday() + " closing " + cutoff + " · arrive earlier");
    }
    group.wait = now - group.eta - (rest - previousRest);
    wait += group.wait;
    for (const b of group)
      for (const k in load) {
        load[k] += b.failure ? 0 : b[k] * (isPick(b) ? 1 : -1);
        peak[k] = Math.max(load[k], peak[k]);
      }
    group.free = v.cap - load.plt;
    group.remaining = [
      v.cap && group.free + " PLT",
      v.kg && formatNumber(v.kg - load.kg) + " kg",
      v.cube && formatNumber(v.cube - load.cube) + " m³",
    ]
      .filter(Boolean)
      .join(" · ");
    group.service =
      6 +
      (r.extra || 0) +
      sum(group, (b) => b.plt * 2) +
      (group.some((b) => b.tl || b.pj) ? 10 : 0);
    service += group.service;
    advance(group.service);
    group.leave = now;
  }
  const back = travel(depot);
  km = metres / 1000;
  if (flags & 1) warn.push("Possible toll road");
  if (flags & 2) warn.push("Check signed vehicle limits on this route");
  if (peak.plt > v.cap && v.cap)
    errs.push("Needs " + peak.plt + " spaces · " + v.cap + " available");
  if (v.kg && peak.kg > v.kg) errs.push("Payload exceeds " + formatNumber(v.kg) + " kg");
  if (v.cube && peak.cube > v.cube) errs.push("Volume exceeds " + v.cube + " m³");
  if (now > 18 * 60) errs.push("Returns after depot cutoff at 18:00");
  return {
    v,
    stops,
    drive,
    breaks,
    rest,
    service,
    wait,
    back,
    metres,
    flags,
    km: Math.round(km * 10) / 10,
    now,
    errs,
    warn,
    late,
    peak,
    num: v.cap ? peak.plt : +peak.cube.toFixed(1),
    max: v.cap || v.cube,
  };
}
function check(r, runs = db.runs, ignore = []) {
  const c = calc(r);
  for (let b of runs)
    if (
      b.id !== r.id &&
      b.v === r.v &&
      !ignore.includes(b.id) &&
      r.start < calc(b).now + 20 &&
      c.now + 20 > b.start
    )
      c.errs.push("Vehicle busy · allow 20 min between runs");
  return c;
}
const assignmentStatus = (o) =>
  o.cancelled
    ? "Cancelled"
    : o.failure
      ? "Failed"
      : o.completedAt
        ? "Completed"
        : assigned(o.id)?.pub
          ? "Published"
          : assigned(o.id)
            ? "Assigned"
            : "Unassigned";
function move(runs, ids, id) {
  return runs.map((r) => {
    if (r.pub) {
      if (r.id !== +id || r.lock) return r;
      return {
        ...r,
        ids: [...r.ids, ...ids],
        version: (r.version || 1) + 1,
        additions: [...(r.additions || []), { offset: r.ids.length, ids: [...ids] }],
      };
    }
    return { ...r, ids: [...r.ids.filter((i) => !ids.includes(i)), ...(r.id === +id ? ids : [])] };
  });
}
export function revisePublished(ids, id) {
  const reason = moveCheck(ids, id);
  if (reason || !runById(id)?.pub) return { reason: reason || "Choose a published run." };
  const next = move(db.runs, ids, id),
    revised = next.find((r) => r.id === +id);
  revised.updatedAt = new Date().toISOString();
  revised.additions.at(-1).at = revised.updatedAt;
  return { next, revised };
}
function moveCheck(ids, id) {
  if (!ids.length) return "Select freight first";
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !db.orders.some((o) => o.id === id && !o.cancelled))
  )
    return "Check the selected connotes.";
  const target = runById(id);
  if (target?.returned) return "Run already returned to depot.";
  if (+id && !target) return "Run unavailable";
  if (target?.pub && ids.some((i) => assigned(i)))
    return "Only unassigned jobs can be added to a published run.";
  if (
    ids.some((i) => {
      let a = assigned(i);
      return a?.lock || a?.pub;
    })
  )
    return "Existing published stops and locked drafts cannot be moved.";
  if (target?.lock) return "Run is locked";
  const updated = move(db.runs, ids, id);
  for (let b of updated)
    if (b.id === +id || runById(b.id).ids.length !== b.ids.length) {
      let e = check(b, updated).errs[0];
      if (e) return e;
    }
  return "";
}

export { assignmentStatus, calc, check, move, moveCheck };
