import assert from "node:assert/strict";
import { test } from "node:test";
import { openStore } from "../scripts/database.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Local database starts empty, persists, separates dates and rejects stale saves", () => {
  const dir = mkdtempSync(join(tmpdir(), "runwise-"));
  const file = join(dir, "test.sqlite"),
    date = "2026-12-17";
  let store = openStore(file);
  try {
    const { data, revision } = store.read(date);
    assert.deepEqual(data.orders, []);
    assert.deepEqual(data.vehicles, []);
    assert.equal(data.depot, undefined);
    data.depot = { sub: "Wacol" };
    data.vehicles.push({ id: "L1", driver: "Driver" });
    data.orders.push({ id: "A" });
    data.runs.push({ v: "L1", ids: ["A"] });
    assert.equal(store.save(date, revision, data), 1);
    assert.equal(store.save(date, revision, { ...data, company: "stale" }), null);
    assert.throws(() => store.save(date, 1, { ...data, runs: [...data.runs, ...data.runs] }));
    store.close();
    store = openStore(file);
    assert.deepEqual(store.read(date).data, data);
    const next = store.read("2026-12-18").data;
    assert.deepEqual(next.vehicles, data.vehicles);
    assert.deepEqual(next.depot, data.depot);
    assert.deepEqual(next.orders, []);
    assert.deepEqual(next.runs, []);
    next.vehicles[0].driver = "New driver";
    store.save("2026-12-18", 0, next);
    assert.equal(store.read(date).data.vehicles[0].driver, "Driver");
    assert.equal(store.read("2026-12-19").data.vehicles[0].driver, "New driver");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Only the main depot is available and setup persists across days", () => {
  const db = openStore(":memory:");
  try {
    const day = "2026-12-17";
    const { data, setupComplete } = db.read(day);
    assert.equal(setupComplete, false);
    assert.throws(() => db.read(day, 27), /Invalid depot/);
    assert.throws(() => db.save(day, 0, data, 27), /Invalid depot/);
    data.vehicles = [{ id: "HR1", driver: "Sam" }];
    data.orders = [{ id: "JOB1" }];
    data.runs = [{ v: "HR1", ids: ["JOB1"], pub: true, publishedAt: new Date().toISOString() }];
    db.save(day, 0, data);
    assert.equal(db.read("2026-12-18").setupComplete, true);
  } finally {
    db.close();
  }
});
