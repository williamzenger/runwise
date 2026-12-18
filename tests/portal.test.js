import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

// Exercise the real browser entry point with a minimal DOM. Pixel layout still needs a browser.
test(
  "The portal starts, opens a run sheet and switches to Freight",
  { timeout: 15000 },
  async () => {
    const bundle = await build({
      entryPoints: ["src/main.js"],
      bundle: true,
      define: { __RUNWISE_FIXTURES__: "true" },
      write: false,
      outdir: "public",
      target: "es2022",
      loader: { ".gz": "binary" },
    });
    const events = {};
    const root = {};
    const overlay = {};
    const pins = {};
    const canvas = {
      dataset: {},
      clientWidth: 640,
      clientHeight: 680,
      setPointerCapture() {},
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 640, height: 680 };
      },
      querySelector(s) {
        return s === ".pins" ? pins : { getContext: () => new Proxy({}, { get: () => () => {} }) };
      },
    };
    const elements = { root, overlay, menu: {}, canvas, scale: { style: {} } };
    let paint;
    const tiles = [];
    const document = {
      getElementById: (id) => elements[id] ?? null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (type, handler) => {
        events[type] = handler;
      },
    };
    const ready = new Promise((resolve, reject) => {
      const window = { addEventListener() {} };
      // The first render is synchronous once decompression completes.
      Object.defineProperty(root, "innerHTML", {
        set(html) {
          this.html = html;
          queueMicrotask(resolve);
        },
      });
      runInNewContext(bundle.outputFiles.find((file) => file.path.endsWith("main.js")).text, {
        window,
        requestAnimationFrame(fn) {
          paint = fn;
          return 1;
        },
        AbortController,
        location: { protocol: "http:", search: "" },
        fetch: async (url) => {
          tiles.push(url);
          return Response.json([]);
        },
        devicePixelRatio: 1,
        URLSearchParams,
        document,
        Blob,
        Response,
        DecompressionStream,
        Uint8Array,
        localStorage: { getItem: () => null },
        console: { error: reject },
      });
    });
    await ready;
    function click(go, id) {
      const target = {
        dataset: { go, id },
        closest: () => target,
        classList: { contains: () => false },
        matches: () => false,
      };
      events.click({ target });
    }
    assert.match(root.html, /<h1>Freight<\/h1>/);
    click("nav", "dispatch");
    assert.match(root.html, /<h1>Dispatch<\/h1>/);
    assert.match(root.html, /HR001/);
    const initial = canvas.dataset.scale;
    assert.match(pins.innerHTML, /Rocklea/);
    canvas.onpointerdown({
      target: { closest: () => null },
      clientX: 100,
      clientY: 100,
      pointerId: 1,
    });
    canvas.onpointermove({ clientX: 100 - 150000 * initial, clientY: 100 });
    paint();
    assert.ok(tiles.length > 0);
    assert.doesNotMatch(pins.innerHTML, /Rocklea/);
    canvas.onlostpointercapture();
    for (let i = 0; i < 18; i++)
      canvas.onwheel({ clientX: 310, clientY: 340, deltaY: 300, preventDefault() {} });
    paint();
    assert.ok(canvas.dataset.scale < 0.005);
    click("fit");
    assert.equal(canvas.dataset.scale, initial);
    assert.match(pins.innerHTML, /Rocklea/);
    for (let i = 0; i < 25; i++) click("in");
    paint();
    assert.ok(canvas.dataset.scale > 1.6);
    click("fit");
    click("sheet", "1");
    assert.match(overlay.innerHTML, /Depot ETA<strong>08:40/);
    assert.match(overlay.innerHTML, /ETA 07:09/);
    click("close");
    click("nav", "freight");
    assert.match(root.html, /<h1>Freight<\/h1>/);
    assert.match(root.html, /CN10482/);
    assert.doesNotMatch(root.html, /data-id="pickups"/);
    click("taskType", "Pickup");
    assert.match(root.html, /CN10479/);
    assert.doesNotMatch(root.html, /CN10482/);
    click("taskType", "Delivery");
    assert.match(root.html, /CN10482/);
    assert.doesNotMatch(root.html, /CN10479/);
    click("taskType", "Both");
    click("sort", "freight");
    assert.match(root.html, /aria-sort="ascending"/);
    const firstRow = () => root.html.split("<tbody>")[1].split("</tr>")[0];
    assert.match(firstRow(), /Delivery/);
    assert.doesNotMatch(root.html, /CN10479/);
    click("next");
    assert.match(firstRow(), /Pickup/);
    assert.match(root.html, /CN10479/);
    click("sort", "freight");
    assert.match(root.html, /aria-sort="descending"/);
    assert.match(firstRow(), /Pickup/);
    click("detail", "CN10482");
    assert.match(overlay.innerHTML, /Apex Industrial/);
  },
);
