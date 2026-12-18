import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { runPdf } from "../src/print.js";
import { previewFleet, pairing, fleetTemplate } from "../src/fleet-import.js";
import { defaultItem, types } from "../src/fleet.js";
import { suggest, localData } from "../scripts/addresses.js";

test("Fleet preview rejects duplicate staff, vehicle IDs and invalid capacities without mutating existing data", () => {
  const existing = [{ id: "H2", driver: "Sam Lee" }];
  const review = previewFleet(fleetTemplate + "\r\nhr01,New name,HR flatbed,10,Yes,,,,,", existing);
  assert.equal(existing.length, 1);
  assert.equal(review[0].vehicle.kg, null);
  assert.match(review[1].error, /already paired/);
  assert.match(review[2].error, /Duplicate/);
  for (const cap of ["0", "-2", "1.5", "", "NaN"])
    assert.throws(() => pairing(["T", "A", "HR curtainsider", cap, "yes"], []));
  assert.equal(pairing(["T", "A", "HR flatbed", "9", "yes"], []).cap, 9);
  assert.throws(() => pairing(["T", "A", "Large van", "0", "no"], []));
  assert.equal(pairing(["T", "A", "Large van", "", "no"], []).cap, null);
  assert.throws(() => pairing(["T", "A", "Large van", "", "No", "-1"], []));
});
test("Every item type supplies editable positive defaults", () => {
  assert.equal(defaultItem().type, "PLT");
  for (const type in types) {
    const { kg, l, w, h } = defaultItem(type);
    assert.ok([kg, l, w, h].every((v) => v > 0));
  }
});
test("30 and 50 stops on one A4 page and 51 on two", async () => {
  for (const n of [30, 50, 51]) {
    const stops = Array.from({ length: n }, (_, i) =>
      Object.assign(
        [
          {
            addr: i + " Test Street",
            sub: "Darwin City",
            postcode: "0800",
            items: [defaultItem("CTN")],
          },
        ],
        { eta: 420 + i * 10 },
      ),
    );
    const doc = await PDFDocument.load(
      await runPdf({
        title: "VAN01",
        driver: "Example",
        day: "12 Dec",
        base: "Test",
        start: 410,
        now: 980,
        km: 90,
        stops,
      }),
    );
    assert.equal(doc.getPageCount(), Math.ceil(n / 50));
    assert.deepEqual(doc.getPage(0).getSize(), { width: 595.28, height: 841.89 });
  }
});
test(
  "National address index matches eight capitals, units, abbreviations and leading zero postcodes",
  { skip: !existsSync(join(localData, "addresses.sqlite")) },
  () => {
    for (const q of [
      "6 Herbert St Darwin City NT 0800",
      "2 Akuna Street City ACT 2601",
      "25 Argyle St Hobart TAS 7000",
      "6B Aberdeen Street Perth WA 6000",
      "15 Ada St Adelaide SA 5000",
      "1 Collins St Melbourne VIC 3000",
      "200 George St Sydney NSW 2000",
      "363 Adelaide Street Brisbane City QLD 4000",
    ]) {
      const results = suggest({ q });
      assert.equal(results[0]?.postcode, q.slice(-4), q);
    }
    assert.equal(
      suggest({ q: "Unit 2/60 Coulson St, Wacol QLD 4076" })[0].addr,
      "2/60 Coulson Street",
    );
    assert.equal(
      suggest({ q: "10 Collins St, Melbourne VIC 3000" })[0].addr,
      "10-12 Collins Street",
    );
    assert.equal(suggest({ q: "0800", kind: "sub" })[0].state, "NT");
    assert.equal(suggest({ q: "5 Smith" }).length, 5);
  },
);

import { visibleTiles } from "../src/atlas.js";
test("The camera can pan to another city and zoom from the national level to local streets", () => {
  const origin = { lat: -27.55, lon: 153, scale: 98760 };
  const national = visibleTiles(origin, [-5500000, -3300000, 5500000, 3300000], 0.00009);
  assert.ok(national.includes("0/19/-4"));
  const x = (151.2 - 153) * 98760,
    y = (33.87 - 27.55) * 110820;
  const local = visibleTiles(origin, [x - 120, y - 120, x + 120, y + 120], 10);
  assert.ok(local.includes("4/3024/-678"));
  assert.ok(local.length < 8);
});

import { search as businessSearch } from "../scripts/addresses.js";
import { ensureRoster, assignPair, pair, defaults, unavailable, equipment } from "../src/roster.js";
test(
  "Northline business and street cross-check outranks same-number interstate streets",
  { skip: !existsSync(join(localData, "addresses.sqlite")) },
  () => {
    for (const business of ["Northline", "North Line", "Northline Darwin"]) {
      const [first] = businessSearch({ business, q: "16 Dawson street", lat: -37.8, lon: 144.9 });
      assert.equal(first.sub, "East Arm");
      assert.equal(first.postcode, "0822");
    }
    assert.equal(
      businessSearch({ business: "Northline", q: "", lat: -27.55, lon: 153 })[0].sub,
      "Bundamba",
    );
  },
);
test("Separate prime movers, semi-trailers and temporary cover", () => {
  const day = {
    vehicles: [
      { id: "PM1", type: "Prime mover + trailer", driver: "One", cap: 22 },
      { id: "HR1", driver: "Two" },
    ],
  };
  ensureRoster(day);
  const [v, w] = day.vehicles;
  assert.equal(v.type, "Prime mover");
  assert.equal(equipment(day, v).cap, 22);
  assert.equal(unavailable(day, v), "");
  assert.throws(() => pair(day, w, "One", "", false));
  assert.throws(() => pair(day, w, "Two", v.trailer, false));
  assignPair(v, "", "", false);
  assert.match(unavailable(day, v), /driver/);
  assignPair(v, "One", "", false);
  assert.match(unavailable(day, v), /trailer/);
  assert.equal(defaults(day).vehicles[0].trailer, "PM1-ST");
  w.defect = true;
  assert.match(unavailable(day, w), /pre-start/);
});

import { suggestedHours } from "../src/customers.js";
test("PDA comments suggest a recurring cutoff only for dispatcher review", () => {
  for (const text of ["客户周五下午1:30关门", "Closed Fridays at 1:30 pm", "Friday 13:30"])
    assert.deepEqual(suggestedHours(text), { day: "Friday", time: "13:30" });
  assert.equal(suggestedHours("Nobody answered"), null);
});
