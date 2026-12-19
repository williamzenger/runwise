import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  db,
  depot,
  initialise,
  replaceDay,
  router,
  runById,
  seed,
  setDepot,
} from "../src/model.js";
import { breakPlan, calc, check, moveCheck } from "../src/runs.js";
import { duration } from "../src/router.js";
import { plan } from "../src/planner.js";
import { headers, parseCsv, parseRows } from "../src/manifest.js";
import { fleet } from "../src/fleet.js";

const bytes = readFileSync(new URL("../assets/brisbane.json.gz", import.meta.url));
initialise(JSON.parse(gunzipSync(bytes)));
beforeEach(() => replaceDay(seed()));

test("V1.1 reference runs retain their distances, stop ETAs and depot returns", () => {
  assert.equal(fleet.length, 12);
  assert.equal(db.orders.length, 22);
  const trips = db.runs.map((run) => {
    const result = calc(run);
    return [run.v, result.metres, result.stops.map((group) => group.eta), result.now];
  });
  assert.deepEqual(trips, [
    ["HR001", 17805, [429, 456, 470, 495], 520],
    ["HR006", 19083, [441, 470, 493, 522], 540],
    ["HR003", 25941, [470, 485, 506, 526, 539], 562],
  ]);
});

test("Every stop and the return leg count towards the totals exactly once", () => {
  for (const run of db.runs) {
    const result = calc(run);
    let time = run.start;
    let metres = 0;
    for (const stop of result.stops) {
      assert.equal(stop.eta, time + duration(stop.leg, run));
      assert.equal(stop.leave, stop.eta + stop.wait + stop.service);
      time = stop.leave;
      metres += stop.leg.m;
    }
    assert.equal(result.now, time + duration(result.back, run));
    assert.equal(result.metres, metres + result.back.m);
    assert.equal(result.now, run.start + result.drive + result.wait + result.service);
  }
});

test("Changing departure, travel buffer and stop allowance updates the return time", () => {
  assert.equal(calc({ ...runById(1), start: 440, factor: 1.25, extra: 2 }).now, 556);
});

test("An early pickup waits until opening and a missed pickup blocks the run", () => {
  const pickup = { ...runById(3), ids: ["CN10479"] };
  const result = calc(pickup);
  assert.ok(result.wait > 0);
  assert.equal(result.stops[0].leave, 550);
  assert.ok(
    calc({ ...pickup, start: 840 }).errs.some((reason) => reason.includes("Pickup window missed")),
  );
});

test("Address lookup and GPS agree, unknown addresses have no fabricated coordinates", () => {
  for (const order of db.orders) {
    assert.ok(order.addr.endsWith(order.road) && order.snapDist < 50);
  }
  assert.ok(!router.locate({ sub: "Wacol", addr: "1 Invalid Street" }));
  const a = router.locate({ sub: "Wacol", addr: "60 Coulson St" });
  const b = router.locate({ lat: -27.600505, lon: 152.935956 });
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 10);
  const original = calc(runById(1)).metres;
  setDepot(a);
  assert.notEqual(calc(runById(1)).metres, original);
});

test("Every pair of sample road points is connected and its geometry agrees with its distance", () => {
  const points = [depot, ...db.orders];
  for (const start of points)
    for (const end of points) {
      const leg = router.roadLeg(start, end);
      assert.ok(leg);
      let length = 0;
      const line = leg.points;
      for (let i = 2; i < line.length; i += 2)
        length += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
      assert.ok(Math.abs(length - leg.m) < 10 + 0.02 * length, start.addr + " to " + end.addr);
    }
});

test("Equipment mismatches and unavailable vehicles block assignments", () => {
  const run = { ...runById(1), v: "HR003", ids: ["CN10482"] };
  assert.ok(calc(run).errs.includes("Tail lift required"));
  assert.ok(calc({ ...run, ids: ["CN10475"] }).errs.includes("Oversize requires flatbed review"));
  assert.ok(calc({ ...run, v: "VAN001" }).errs.includes("Van accepts cartons only"));
  db.off.push("HR003");
  assert.ok(calc(run).errs.includes("Vehicle unavailable"));
});

test("Planning protects locked and published runs, assigns the sample freight once and leaves drafts unchanged", () => {
  runById(1).lock = true;
  runById(2).pub = true;
  assert.ok(moveCheck(["CN10482"], 1));
  const snapshot = structuredClone(db);
  const ids = db.orders.map((order) => order.id);
  const result = plan(ids);
  assert.deepEqual(db, snapshot);
  assert.deepEqual(result.runs.slice(0, 2), snapshot.runs.slice(0, 2));
  assert.deepEqual(result.runs.flatMap((r) => r.ids).sort(), ids.sort());
  for (const run of result.runs) assert.deepEqual(check(run, result.runs).errs, []);
});

test("CSV lines with the same connote combine pallet and carton quantities", () => {
  const csv = [
    headers.join(","),
    'X1,"Demo, Ltd",60 Coulson St,Wacol,Delivery,PLT,2,200,120,120,120,Yes,No,08:00,10:00,Sam,12345',
    'X1,"Demo, Ltd",60 Coulson St,Wacol,Delivery,CTN,3,11,20,40,60,Yes,No,08:00,10:00,Sam,12345',
  ].join("\n");
  const orders = parseRows(parseCsv(csv));
  assert.equal(orders.length, 1);
  assert.equal(orders[0].kg, 433);
  assert.equal(orders[0].plt, 2);
  assert.equal(orders[0].items.length, 2);
  assert.throws(
    () => parseRows(parseCsv(csv.replace("Delivery,CTN", "Pickup,CTN"))),
    /different details/,
  );
});
test("Dispatch warns for missing limits, enforces supplied limits and rejects unmapped stops", () => {
  const day = seed();
  day.depot = depot;
  day.vehicles = fleet.map((v) => ({ ...v, kg: null, cube: null }));
  replaceDay(day);
  const r = day.runs[0];
  assert.deepEqual(calc(r).errs, []);
  assert.match(calc(r).warn.join(), /unset/);
  day.vehicles[0].kg = 1;
  assert.match(calc(r).errs.join(), /Payload/);
  const job = day.orders.find((o) => o.id === r.ids[0]);
  job.offNetwork = true;
  delete job.nodeKey;
  assert.match(calc(r).errs.join(), /outside local road map/);
});

import { move } from "../src/runs.js";
import { validate } from "../src/manifest.js";
import { cargoLabel, requirements } from "../src/fleet.js";

test("Deadline-only, earliest-only, blank and reversed booking windows", () => {
  const o = db.orders.find((o) => o.id === "CN10479");
  const run = { ...runById(1), ids: [o.id] };
  o.start = "";
  o.end = "07:00";
  assert.equal(validate(o), undefined);
  assert.ok(calc(run).errs.some((x) => x.includes("Pickup window missed")));
  o.kind = "Delivery";
  assert.ok(calc(run).warn.some((x) => x.includes("preferred window")));
  o.start = "09:00";
  assert.match(validate(o), /follow start/);
  o.end = "";
  o.kind = "Pickup";
  assert.equal(validate(o), undefined);
  assert.ok(calc(run).wait > 0);
  o.start = "";
  assert.equal(validate(o), undefined);
  assert.equal(calc(run).wait, 0);
  o.end = "00:00";
  assert.ok(calc(run).errs.length);
});

test("A published run accepts additional pickups and deliveries without merging a previous stop", () => {
  const r = runById(1);
  r.pub = true;
  const before = calc(r),
    copy = {
      ...db.orders.find((o) => o.id === r.ids[0]),
      id: "EXTRA",
      tl: false,
      pj: false,
      plt: 1,
    };
  db.orders.push(copy);
  const extra = ["EXTRA", "CN10479"];
  assert.equal(moveCheck(extra, 1), "");
  const updated = move(db.runs, extra, 1)[0],
    after = calc(updated);
  assert.equal(updated.version, 2);
  assert.ok(updated.pub);
  assert.deepEqual(updated.ids, [...r.ids, ...extra]);
  assert.deepEqual(
    after.stops.slice(0, before.stops.length).map((g) => g.eta),
    before.stops.map((g) => g.eta),
  );
  assert.equal(after.stops.length, before.stops.length + 2);
  assert.ok(after.now > before.now);
  assert.match(moveCheck([r.ids[0]], 0), /published/);
  assert.match(moveCheck([r.ids[0]], 1), /unassigned/);
  copy.plt = 99;
  assert.match(moveCheck(extra, 1), /spaces/);
  copy.plt = 1;
  db.runs.push({ v: r.v, ids: [], start: before.now + 20, id: 9 });
  assert.match(moveCheck(extra, 1), /busy/);
});
test("Pallet jack required is an independent constraint and cargo is summed by type", () => {
  const o = db.orders[0];
  o.tl = false;
  o.pj = true;
  assert.match(moveCheck([o.id], 3), /Pallet jack/);
  assert.equal(requirements([o]), "Pallet jack");
  const second = { items: [{ type: "PLT", q: 2 }], tl: true };
  assert.equal(cargoLabel([o, second]), "5 Pallets + 2 Cartons");
  assert.equal(requirements([second]), "");
  assert.equal(requirements([o, second]), "Pallet jack");
  const row = headers.map(
    (key) =>
      ({
        Connote: "ZA1",
        Consignee: "Test",
        Contact: "Sam",
        Phone: "12345",
        Address: "60 Coulson St",
        Suburb: "Wacol",
        Task: "Delivery",
        Type: "PLT",
        Qty: "1",
        Kg: "400",
        Length: "120",
        Width: "120",
        Height: "150",
        TailLift: "No",
        Oversize: "No",
        End: "15:45",
        PalletJack: "Yes",
      })[key] || "",
  );
  const [imported] = parseRows([headers, row]);
  assert.equal(imported.pj, true);
  assert.equal(imported.end, "15:45");
  assert.equal(imported.start, "");
});
import { remember, weekday } from "../src/customers.js";
test("Weekly customer closing time is a hard arrival cutoff, scoped to one site", () => {
  const order = db.orders.find((o) => o.id === "CN10482");
  const c = remember(order);
  const run = { ...runById(1), ids: [order.id] };
  run.start += 810 - calc(run).stops[0].eta;
  assert.equal(calc(run).stops[0].eta, 810);
  assert.equal(weekday("2026-12-18"), "Friday");
  c.closing[weekday()] = "13:30";
  assert.ok(calc(run).errs.some((s) => s.includes("closing 13:30")));
  assert.equal(calc({ ...run, start: run.start - 1 }).errs.length, 0);
  order.addr = "Other branch";
  assert.equal(calc(run).errs.length, 0);
});
test("New freight requires both contact fields", () => {
  const order = db.orders[0];
  assert.match(validate({ ...order, person: "" }), /Contact/);
  assert.match(validate({ ...order, phone: " " }), /Contact/);
});

test("site hours wait before service, closed days block, failed freight stays on board", () => {
  const o = db.orders[0],
    c = remember(o),
    run = { ...runById(1), ids: [o.id] };
  c.opening = { [weekday()]: "09:00" };
  const visit = calc(run).stops[0];
  assert.equal(visit.wait + visit.eta, 540);
  c.closed = [weekday()];
  assert.match(calc(run).errs.join(), /closed on/);
  o.failure = { reason: "Closed" };
  assert.equal(calc(run).stops[0].free, visit.free - o.plt);
  const pickup = db.orders.find((x) => x.kind === "Pickup");
  pickup.failure = { reason: "No access" };
  assert.equal(calc({ ...run, ids: [pickup.id] }).peak.plt, 0);
});
test("cancelled freight stays out of planning and manual moves", () => {
  const job = db.orders[0];
  job.cancelled = "Duplicate";
  assert.ok(moveCheck([job.id], 1));
  assert.equal(
    plan([job.id]).runs.some((r) => r.ids.includes(job.id)),
    false,
  );
});

test("strict thresholds use original duration and never qualify lunch through a short break", () => {
  for (const [minutes, expected] of [
    [330, []],
    [331, [15]],
    [470, [15]],
    [480, [15]],
    [481, [15, 30]],
  ]) {
    assert.deepEqual(
      breakPlan(360, 360 + minutes).map((b) => b.minutes),
      expected,
    );
  }
});
test("long run includes breaks once, shifts following stops and blocks a tight next run", () => {
  const run = { ...db.runs[0], extra: 110, start: 360 };
  const c = calc(run);
  assert.equal(c.rest, 45);
  assert.equal(c.now, run.start + c.drive + c.wait + c.service + 45);
  assert.equal(
    c.stops.at(-1).eta,
    c.stops.at(-2).leave +
      duration(c.stops.at(-1).leg, run) +
      c.breaks.filter((b) => b.at === c.stops.at(-2).leave).reduce((n, b) => n + b.minutes, 0),
  );
  assert.ok(
    check(run, [run, { ...run, id: 99, ids: [], start: c.now + 19 }]).errs.some((s) =>
      s.includes("Vehicle busy"),
    ),
  );
  assert.deepEqual(calc(run).breaks, c.breaks);
});
test("waiting can absorb break time without losing lunch", () => {
  const run = { ...db.runs[0], start: 360 };
  const first = db.orders.find((o) => o.id === run.ids[0]);
  first.kind = "Pickup";
  first.start = "13:40";
  first.end = "16:00";
  const c = calc(run);
  assert.equal(c.rest, 45);
  assert.equal(c.now, run.start + c.drive + c.wait + c.service + c.rest);
  assert.equal(c.stops[0].leave, 820 + c.stops[0].service);
});
