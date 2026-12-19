import { test } from "node:test";
import assert from "node:assert/strict";
import { shiftTotals, due } from "../src/staff.js";
import { previewDrivers } from "../src/fleet-import.js";
import { recordChanges } from "../src/history.js";
test("shift breaks, daily overtime and reminders", () => {
  assert.deepEqual(shiftTotals({ start: "07:15", end: "17:45", rest: 60 }, 7.5), {
    worked: 570,
    overtime: 120,
  });
  assert.throws(() => shiftTotals({ start: "10:00", end: "09:00" }));
  assert.throws(() => shiftTotals({ start: "10:00", end: "11:00", rest: 60 }));
  assert.equal(due("2027-01-01", "2026-12-31", "Rego"), "Rego due in 1d");
  assert.match(due("2026-12-31", "2027-01-01", "Licence"), /overdue/);
});
test("driver-only CSV flags duplicates and invalid dates before import", () => {
  const result = previewDrivers(
    "Driver name,Licence class,Licence expiry\nAlex,hr,2027-12-31\nALEX,HR,\nChris,C,2026-02-29\nPat,HC,",
    ["pat"],
  );
  assert.equal(result[0].profile.licence, "HR");
  assert.ok(result.slice(1).every((r) => r.error));
});
test("history retained across no-op edits", () => {
  const first = { orders: [{ id: "A" }], runs: [] };
  recordChanges({ orders: [], runs: [] }, first, "doimport");
  const next = { orders: [{ id: "A" }], runs: [] };
  recordChanges(first, next, "edit");
  assert.equal(next.orders[0].history[0].event, "Imported");
});
import { renameDriver, driverRuns } from "../src/staff.js";
test("rename updates assignments and keeps old run history", () => {
  const day = {
    drivers: ["Alex", "Lee"],
    leave: ["Alex"],
    vehicles: [{ id: "T1", driver: "Alex", regular: { driver: "Alex" } }],
    runs: [{ v: "T1", driverAtPublish: "Alex" }],
  };
  assert.throws(() => renameDriver(day, 0, { name: "lee" }));
  renameDriver(day, 0, { name: "Sam" })();
  assert.equal(day.vehicles[0].driver, "Sam");
  assert.equal(day.vehicles[0].regular.driver, "Sam");
  assert.deepEqual(day.leave, ["Sam"]);
  assert.equal(driverRuns(day, "Sam", day.staff[0].aliases).length, 1);
});
