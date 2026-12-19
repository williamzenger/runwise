import { equipment } from "./roster.js";
import { closing } from "./customers.js";
import { calc, check } from "./runs.js";
import {
  assigned,
  db,
  depot,
  groups,
  orderById,
  router,
  runById,
  same,
  vehicleById,
} from "./model.js";
import { clone, minutes, sum } from "./utils.js";
import { COLORS, fleet, isFlatbed } from "./fleet.js";
import { duration } from "./router.js";

// Try candidate insertions, then improve unlocked drafts without moving original freight between runs.
function best(r, ids) {
  let best = null;
  const seq = r.ids.filter((i) => !ids.includes(i));
  for (let j = 0; j <= seq.length; j++) {
    const t = { ...r, ids: [...seq.slice(0, j), ...ids, ...seq.slice(j)] },
      c = calc(t);
    if (c.errs.length) continue;
    let score = c.km + c.late * 0.18 + (c.now - r.start) * 0.055;
    if (!best || score < best.score) best = { r: t, c, score };
  }
  return best;
}
function resequence(r) {
  const gs = groups(r.ids).map((g) => g.map((o) => o.id));
  let curr = best(r, []);
  for (let i = 0; i < 2; i++)
    for (let g of gs) {
      let n = best(curr?.r || r, g);
      if (n && (!curr || n.score < curr.score)) curr = n;
    }
  return curr?.r || r;
}
function plan(ids) {
  const before = clone(db.runs),
    runs = clone(db.runs),
    miss = [],
    added = [],
    startKm = sum(runs, (r) => calc(r).km);
  let serial = db.serial;
  for (let r of runs)
    if (!r.pub && !r.lock) {
      let opt = resequence(r);
      if (!check(opt, runs).errs.length) r.ids = opt.ids;
    }
  let jobs = ids
    .map(orderById)
    .filter((o) => !o.cancelled && !assigned(o.id))
    .sort(
      (a, b) =>
        (closing(a) || "24:00").localeCompare(closing(b) || "24:00") ||
        b.ov - a.ov ||
        Number(!!b.pj) - Number(!!a.pj) ||
        b.tl - a.tl ||
        b.plt - a.plt,
    );
  for (let o of jobs) {
    let options = [];
    function attempt(r, fresh) {
      if (r.lock || r.pub || db.off.includes(r.v)) return;
      let z = best(r, [o.id]);
      if (!z || (!fresh && check(z.r, runs).errs.length)) return;
      let base = calc(r),
        match = r.ids.some((i) => same(o, orderById(i))),
        penalty = isFlatbed(z.c.v) && !o.ov ? 60 : 0;
      const cost =
        z.c.km -
        base.km +
        (z.c.late - base.late) * 0.23 +
        (z.c.now - base.now) * 0.045 +
        (fresh ? 10 : 0) +
        penalty +
        (o.plt === 0 && z.c.v.cap ? 6 : 0) +
        z.c.max * 0.05 -
        (match ? 50 : 0);
      options.push({ cost, r: z.r, fresh });
    }
    runs.forEach((r) => attempt(r, false));
    for (let v of fleet) {
      let prev = runs.filter((r) => r.v === v.id);
      if (prev.length >= 3) continue;
      let start = Math.max(
        450,
        ...prev.map((r) => calc(r).now + 20),
        Math.min(minutes(o.start) - duration(router.roadLeg(depot, o)), 900),
      );
      attempt(
        { id: serial + 1, ids: [], v: v.id, start, color: COLORS[serial % COLORS.length] },
        true,
      );
    }
    let pick = options.sort((a, b) => a.cost - b.cost)[0];
    if (!pick) {
      miss.push(o);
      continue;
    }
    if (pick.fresh) {
      serial++;
      runs.push(pick.r);
    } else runs.find((r) => r.id === pick.r.id).ids = pick.r.ids;
    added.push(o);
  }
  // Improve the inserted work without reassigning the dispatcher's original freight.
  const flexible = new Set(added.map((o) => o.id));
  const objective = (r) => {
    let c = calc(r);
    return c.km + c.late * 0.23 + 0.045 * (c.now - r.start) + (r.ids.length ? 9 : 0);
  };
  for (let k = 0; k < 3 && added.length <= 85; k++) {
    let improved = false;
    for (let src of runs) {
      if (src.lock || src.pub) continue;
      for (let g of groups(src.ids)) {
        if (g.some((o) => !flexible.has(o.id) || !src.ids.includes(o.id))) continue;
        let ids = g.map((o) => o.id),
          a = { ...src, ids: src.ids.filter((i) => !ids.includes(i)) };
        if (calc(a).errs.length) continue;
        let selected,
          delta = -0.05;
        for (let dst of runs) {
          if (
            dst === src ||
            dst.lock ||
            dst.pub ||
            (isFlatbed(equipment(db, vehicleById(dst.v))) && !g[0].ov)
          )
            continue;
          let z = best(dst, ids);
          if (!z) continue;
          let score = objective(a) + objective(z.r) - objective(src) - objective(dst);
          if (score >= delta) continue;
          let next = runs.map((r) => (r === src ? a : r === dst ? z.r : r));
          if (check(a, next).errs.length || check(z.r, next).errs.length) continue;
          selected = z.r;
          delta = score;
        }
        if (selected) {
          src.ids = a.ids;
          runs.find((t) => t.id === selected.id).ids = selected.ids;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  for (let j = runs.length - 1; j >= 0; j--)
    if (!runs[j].ids.length && !runById(runs[j].id)) runs.splice(j, 1);
  for (let r of runs)
    if (!r.pub && !r.lock) {
      let opt = resequence(r);
      if (!check(opt, runs).errs.length) r.ids = opt.ids;
    }
  return { runs, serial, miss, added, startKm, before };
}

export { plan, resequence };
