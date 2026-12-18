import { join } from "node:path";
import { existsSync } from "node:fs";
import { localData, suggest } from "../scripts/addresses.js";
import { networkAt } from "../scripts/network.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { openStore } from "../scripts/database.js";
import { setImmediate as tick } from "node:timers/promises";

test(
  "First dispatch from an empty day through local publication, reload and retired demo link",
  { timeout: 20000 },
  async () => {
    const db = openStore(":memory:");
    const bundle = await build({
      entryPoints: ["src/main.js"],
      bundle: true,
      write: false,
      outdir: "public",
      target: "es2022",
      loader: { ".gz": "binary" },
    });
    const js = bundle.outputFiles.find((f) => f.path.endsWith("main.js")).text;
    const day = "2026-12-17";
    let requests = 0;
    async function mount(search, regional = false) {
      const events = {},
        els = {},
        noop = () => {};
      const el = (id) =>
        (els[id] ??= {
          value: "",
          style: {},
          remove: noop,
          children: [],
          textContent: "",
          innerHTML: "",
          classList: { toggle: noop },
          setAttribute: noop,
          scrollIntoView: noop,
        });
      const document = {
        getElementById: (id) => (id === "canvas" ? null : el(id)),
        querySelector: () => null,
        body: { append: noop, classList: { add: noop, remove: noop } },
        createElement: () => el("floatjob"),
        elementFromPoint: () => ({
          closest: () => ({ dataset: { run: "1" }, classList: { add: noop } }),
        }),
        querySelectorAll: (s) =>
          s === "[data-pub]:checked"
            ? [{ dataset: { pub: "1" } }]
            : s === "#items .itemrow"
              ? [
                  {
                    querySelector: () => ({ value: "PLT" }),
                    querySelectorAll: () => [1, 440, 120, 120, 140].map((value) => ({ value })),
                  },
                ]
              : [],
        addEventListener: (key, fn, capture) => {
          if (!capture) events[key] = fn;
        },
      };
      let error;
      let listening = false;
      const context = {
        EventSource: class {
          constructor(url) {
            assert.equal(url, "/esbuild");
          }
          addEventListener(type, listener) {
            assert.equal(type, "change");
            assert.equal(typeof listener, "function");
            listening = true;
          }
        },
        location: { protocol: "http:", search },
        URLSearchParams,
        innerWidth: 1440,
        document,
        window: { addEventListener: noop },
        Blob,
        Response,
        DecompressionStream,
        Uint8Array,
        AbortSignal,
        clearTimeout: noop,
        setTimeout: regional
          ? (fn, ms) => {
              if (ms === 170) queueMicrotask(fn);
            }
          : noop,
        localStorage: { getItem: () => null, setItem: noop },
        console: { error: (e) => (error = e) },
        fetch: async (url, init) => {
          requests++;
          if (regional && url.startsWith("/api/addresses?"))
            return Response.json(
              suggest(Object.fromEntries(new URL(url, "http://localhost").searchParams)),
            );
          if (regional && url.startsWith("/api/network?")) {
            const params = new URL(url, "http://localhost").searchParams;
            return Response.json(networkAt(+params.get("lat"), +params.get("lon")));
          }
          if (regional) {
            assert.equal(url, "/api/days/2026-12-18");
            if (!init) return Response.json(db.read("2026-12-18"));
            const body = JSON.parse(init.body);
            return Response.json({ revision: db.save("2026-12-18", body.revision, body.data) });
          }
          assert.equal(url, "/api/days/" + day);
          if (!init) return Response.json(db.read(day));
          const body = JSON.parse(init.body);
          return Response.json({ revision: db.save(day, body.revision, body.data) });
        },
      };
      runInNewContext(js, context);
      while (!listening && !error && !el("root").innerHTML?.includes("Open local workspace"))
        await tick();
      if (error) throw error;
      assert.ok(listening || search === "?demo=1", "Reload listener attached after startup");
      function click(go, id = "", expectedError = "") {
        const target = {
          dataset: { go, id },
          closest: () => target,
          matches: () => false,
          classList: { contains: () => false },
        };
        events.click({ target });
        assert.equal(el("err").textContent, expectedError);
        el("err").textContent = "";
      }
      function enter(fields) {
        for (const [id, value] of Object.entries(fields)) el(id).value = value;
      }
      return { click, enter, el, events, root: el("root"), dialog: el("overlay") };
    }
    try {
      const { click, enter, root, dialog, el, events } = await mount("?date=" + day);
      assert.match(dialog.innerHTML, /Your first dispatch/);
      assert.doesNotMatch(root.innerHTML, /Alex Taylor|Rocklea|HR001|CN10482|Reset demo/);
      click("depot");
      assert.doesNotMatch(dialog.innerHTML, /Latitude|Longitude|datalist/);
      assert.match(dialog.innerHTML, /role="combobox"/);
      enter({
        company: "Test company",
        dispatcher: "Test Dispatcher",
        sub: "Rocklea",
        addr: "56 Goburra Street",
      });
      click("setdepot");
      assert.match(dialog.innerHTML, /data-go="vehicleForm"/);
      click("fleetImport");
      const upload = async (text) => {
        const input = el("pairFile");
        input.isConnected = true;
        input.files = [{ size: text.length, text: async () => text }];
        await input.onchange();
      };
      const header = "Vehicle ID,Driver name,Vehicle type,Pallet spaces,Tail lift\n";
      await upload(header + "T1,Driver 1,HR flatbed,0,Yes");
      assert.match(el("pairPreview").innerHTML, /Pallet spaces must/);
      assert.equal(el("pairConfirm").disabled, true);
      await upload(header + "T1,Driver 1,HR flatbed,10,Yes");
      assert.equal(el("pairConfirm").disabled, false);
      assert.equal(db.read(day).data.vehicles.length, 0);
      click("close");
      click("guide");
      click("fleetSetup");
      assert.match(dialog.innerHTML, /Build your fleet/);
      click("vehicleForm");
      assert.match(dialog.innerHTML, /data-cap="14"/);
      assert.match(dialog.innerHTML, /Optional/);
      enter({
        reg: "T1",
        driverName: "First driver",
        capacity: "14",
        volume: "50",
        payload: "8000",
        lengthCm: "850",
        widthCm: "240",
        heightCm: "250",
        vehicleType: "HR curtainsider",
      });
      click("saveVehicle");
      assert.doesNotMatch(dialog.innerHTML, /Pairings/);
      assert.match(dialog.innerHTML, /Assign/);
      assert.match(dialog.innerHTML, /Trailers/);
      click("nav", "trailers");
      assert.match(dialog.innerHTML, /Semi-trailers/);
      click("nav", "drivers");
      click("addDriver");
      enter({ staff: "First driver" });
      click("staffSave");
      click("nav", "vehicles");
      click("pair", "T1");
      enter({ staff: "First driver", period: "Save as default" });
      click("pairSave", "T1");
      click("new");
      assert.doesNotMatch(dialog.innerHTML, /Latitude|Longitude|datalist/);
      let added;
      el("items").insertAdjacentHTML = (_, html) => {
        added = html;
      };
      click("additem");
      assert.match(added, /value="PLT" selected/);
      const timeSelect = dialog.innerHTML.match(/id="start"[^>]*>(.*?)<\/select>/)[1];
      assert.equal((timeSelect.match(/<option/g) || []).length, 97);
      assert.match(timeSelect, /15:45/);
      assert.doesNotMatch(timeSelect, /15:46/);
      const cells = [3, 450, 120, 120, 150].map((value) => ({ value }));
      events.change({
        target: {
          matches: () => true,
          value: "CTN",
          closest: () => ({ querySelectorAll: () => cells }),
        },
      });
      assert.deepEqual(
        cells.map((i) => i.value),
        [3, 10, 50, 40, 35],
      );
      enter({
        name: "Test consignee",
        sub: "Wacol",
        addr: "60 Coulson Street",
        kind: "Delivery",
        person: "Dispatch",
        phone: "12345",
      });
      click("savefreight");
      assert.match(dialog.innerHTML, /data-go="optimise"/);
      click("optimise");
      assert.match(dialog.innerHTML, /Apply to drafts/);
      click("plan");
      assert.match(dialog.innerHTML, /data-go="review"/);
      click("adjust", "1");
      assert.match(dialog.innerHTML, /Edit run/);
      enter({ editVehicle: "T1", depart: "07:00", buffer: "1", extra: "2" });
      const originalId = el("preview").ids[0];
      const remove = { dataset: { go: "editRemove", id: "0" } };
      el("editStops").onclick({ target: { closest: () => remove }, stopPropagation() {} });
      assert.equal(el("preview").ids.length, 0);
      assert.match(el("editAvailable").innerHTML, /Add freight/);
      el("editAdd").value = originalId;
      el("editAdd").onchange();
      assert.equal(el("preview").ids[0], originalId);
      el("editStops").onclick({ target: { closest: () => remove }, stopPropagation() {} });
      click("close");
      click("adjust", "1");
      assert.equal(el("preview").ids.length, 1);
      enter({ editVehicle: "T1", depart: "07:00", buffer: "1", extra: "2" });
      click("setTiming", "1");
      assert.match(dialog.innerHTML, /07:00/);
      click("review");
      click("publish");
      assert.match(dialog.innerHTML, /Print/);
      assert.match(dialog.innerHTML, /12345/);
      await tick();
      const record = db.read(day);
      assert.equal(record.revision, 8);
      assert.ok(record.data.runs[0].publishedAt);
      assert.equal(record.data.runs[0].v, "T1");
      assert.equal(record.data.orders.length, 1);
      assert.doesNotMatch(root.innerHTML, /guideLink|Quick guide|Pairings|Trailers/);
      const reload = await mount("?date=" + day);
      assert.match(reload.root.innerHTML, /<h1>Freight<\/h1>/);
      assert.doesNotMatch(reload.root.innerHTML, /guideLink|Quick guide/);
      reload.click("nav", "dispatch");
      reload.click("tab", "Published");
      assert.match(reload.root.innerHTML, /First driver/);
      reload.click("depot");
      assert.match(reload.dialog.innerHTML, /Edit Depot/);
      assert.doesNotMatch(reload.dialog.innerHTML, /New depot|Other depots/);
      reload.click("new");
      reload.enter({
        connote: "URGENT",
        person: "Dispatch",
        phone: "12345",
        kind: "Pickup",
        sub: "Wacol",
        addr: "60 Coulson Street",
        name: "Late order",
        end: "16:15",
        start: "",
      });
      reload.click("savefreight");
      await tick();
      reload.click("tab", "Published");
      assert.match(reload.root.innerHTML, /By 16:15/);
      reload.click("addJobs", "1");
      assert.match(reload.dialog.innerHTML, /URGENT/);
      reload.click("close");
      const job = { dataset: { drag: "URGENT" }, setPointerCapture: () => {} };
      const mouse = {
        target: { closest: (s) => (s === "[data-drag]" ? job : null) },
        button: 0,
        pointerType: "mouse",
        pointerId: 1,
        clientX: 50,
        clientY: 80,
      };
      reload.events.pointerdown(mouse);
      reload.events.pointermove({ ...mouse, clientX: 1100 });
      assert.match(reload.el("floatjob").textContent, /Add to T1/);
      reload.events.pointerup({ ...mouse, clientX: 1100 });
      await tick();
      const published = db.read(day).data.runs[0];
      assert.equal(published.version, 2);
      assert.equal(published.pub, true);
      assert.equal(published.ids.at(-1), "URGENT");
      assert.ok(published.updatedAt);
      const revised = await mount("?date=" + day);
      revised.click("sheet", "1");
      assert.match(revised.dialog.innerHTML, /Est. finish/);
      assert.match(revised.dialog.innerHTML, /URGENT/);
      assert.match(revised.dialog.innerHTML, /v2/);
      reload.click("addJobs", "1");
      reload.click("newForRun", "1");
      assert.match(reload.dialog.innerHTML, /Create & add to run/);
      reload.enter({
        connote: "EXTRA",
        kind: "Delivery",
        name: "Extra",
        addr: "60 Coulson Street",
        sub: "Wacol",
        start: "",
        end: "",
      });
      reload.click("savefreight");
      await tick();
      const third = db.read(day).data.runs[0];
      assert.equal(third.version, 3);
      assert.deepEqual(third.ids, [...published.ids, "EXTRA"]);
      reload.click("adjust", "1");
      reload.enter({ editVehicle: "T1", depart: "07:15", buffer: "1", extra: "1" });
      reload.click("setTiming", "1", "Confirm that the run has not departed.");
      assert.equal(db.read(day).data.runs[0].version, 3);
      reload.el("beforeDeparture").checked = true;
      reload.click("setTiming", "1");
      await tick();
      const fourth = db.read(day).data.runs[0];
      assert.equal(fourth.version, 4);
      assert.equal(fourth.start, 435);
      assert.equal(fourth.edits[0].start, 420);
      assert.deepEqual(fourth.ids, third.ids);
      reload.click("nav", "drivers");
      reload.click("fleetImport");
      const second = reload.el("pairFile");
      second.isConnected = true;
      second.files = [
        {
          size: 100,
          text: async () => header + "V2,Jo Smith,Large van,,No\nH1,Lin Hu,HR flatbed,10,Yes",
        },
      ];
      await second.onchange();
      assert.equal(db.read(day).data.vehicles.length, 1);
      reload.el("pairConfirm").onclick();
      await tick();
      assert.equal(db.read(day).data.vehicles.length, 3);
      reload.click("nav", "pda");
      reload.click("pre", "T1");
      reload.enter({ plate: "NT01", odo: "10100", condition: "Ready", remarks: "Checked" });
      reload.click("preSave", "T1");
      reload.click("fail", "EXTRA");
      reload.enter({
        reason: "Site closed",
        comment: "Friday closes at 1:30 pm",
        weekday: "Friday",
        closeAt: "13:30",
      });
      reload.el("comment").oninput();
      assert.equal(reload.el("closeAt").value, "13:30");
      reload.click("report", "EXTRA");
      assert.match(reload.dialog.innerHTML, /Friday closes/);

      await tick();
      const client = db.read(day).data.customers.find((c) => c.name === "Extra").key;
      reload.click("client", String(client));
      assert.match(reload.dialog.innerHTML, /13:30/);
      reload.enter({ Friday: "13:30", pref: "Call first" });
      reload.click("prefSave", String(client));
      await tick();
      const next = db.read("2026-12-18").data;
      assert.equal(next.customers.find((c) => c.name === "Extra").closing.Friday, "13:30");
      assert.equal(next.vehicles[0].odometer, 10100);
      assert.equal(next.vehicles[0].prestart, undefined);
      const afterImport = db.read(day);
      const before = requests;
      const demo = await mount("?demo=1");
      assert.match(demo.root.innerHTML, /Open local workspace/);
      assert.doesNotMatch(demo.root.innerHTML, /HR001|CN10482|Try demo/);
      assert.equal(requests, before);
      assert.deepEqual(db.read(day), afterImport);
      if (["addresses", "roads"].every((n) => existsSync(join(localData, n + ".sqlite")))) {
        const url = "?date=2026-12-18";
        const local = await mount(url, true);
        const choose = async (q) => {
          const input = local.el("addr");
          input.value = q;
          input.oninput();
          await tick();
          assert.match(local.el("addrList").innerHTML, /role="option"/);
          input.onkeydown({ key: "Enter", preventDefault: () => {}, stopPropagation: () => {} });
          assert.equal(local.el("state").value, "NT");
          assert.equal(local.el("postcode").value, "0800");
        };
        local.click("depot");
        local.enter({ company: "Synthetic", dispatcher: "Test" });
        await choose("1 Barneson St Darwin City NT 0800");
        local.click("setdepot");
        await tick();
        assert.ok(db.read("2026-12-18").data.depot.origin);
        local.click("new");
        local.enter({ kind: "Delivery", name: "Test NT", person: "Dispatch", phone: "12345" });
        await choose("6 Herbert St Darwin City NT 0800");
        local.click("savefreight");
        await tick();
        const saved = db.read("2026-12-18").data;
        assert.equal(saved.orders[0].sub, "Darwin City");
        assert.ok(saved.orders[0].nodeKey);
        const darwin = await mount(url, true);
        darwin.click("optimise");
        assert.match(darwin.dialog.innerHTML, /Apply to drafts/);
        assert.doesNotMatch(darwin.dialog.innerHTML, /NaN|Infinity/);
      }
    } finally {
      db.close();
    }
  },
);
