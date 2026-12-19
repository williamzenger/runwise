import { online } from "./workspace.js";
import { drawAtlas, resetTiles } from "./atlas.js";
import { assigned, db, depot, isPick, router, runTitle } from "./model.js";
import { bbox, tile } from "./router.js";
import { $, action, closePop, el, escapeHtml, icon } from "./dom.js";
import { ui } from "./state.js";
import { calc } from "./runs.js";
import { formatTime } from "./utils.js";

// Geometry is drawn in the same local coordinates used by the path finder.
let view = { x: -39, y: -20, k: 1 },
  grabbed,
  backdrop,
  towns;
const priority = new Set([
  "Rocklea",
  "Sherwood",
  "Wacol",
  "Yeronga",
  "Oxley",
  "Archerfield",
  "Annerley",
  "Richlands",
  "Salisbury",
  "Acacia Ridge",
  "Sunnybank",
  "Indooroopilly",
  "Toowong",
  "Fortitude Valley",
  "South Brisbane",
  "Jindalee",
]);
let bound = false;
function initMap() {
  backdrop = router.network.land.map((ar) => ar.map((p) => [...bbox(p), p]));

  towns = Object.entries(router.places).sort(
    (a, b) =>
      Number(b[0] === "Brisbane City") - Number(a[0] === "Brisbane City") ||
      Number(priority.has(b[0])) - Number(priority.has(a[0])),
  );
  if (bound) return;
  bound = true;
  window.addEventListener("resize", () => {
    closePop();
    repaint();
  });
}
function mapData() {
  const runs = db.runs.filter((r) => !ui.focusRun || r.id === ui.focusRun),
    pts = [],
    lines = [];
  for (let r of runs) {
    let c = calc(r);
    c.stops.forEach((g, i) => {
      if (g.leg) lines.push({ r, leg: g.leg, n: i + 1 });
      pts.push({ o: g[0], r, g, i: i + 1 });
    });
    if (c.back) lines.push({ r, leg: c.back, ret: true });
  }
  if (!ui.focusRun)
    for (let o of db.orders) if (!o.offNetwork && !o.cancelled && !assigned(o.id)) pts.push({ o });
  return { pts, lines };
}
function fit() {
  const { pts, lines } = mapData();
  let all = [depot.x, depot.y];
  for (let { o } of pts) all.push(o.x, o.y);
  for (let { leg } of lines) all.push(...leg.points);
  if (all.length === 2) all.push(depot.x - 8500, depot.y - 8500, depot.x + 8500, depot.y + 8500);
  let [l, t, r, b] = bbox(all);
  view = {
    x: (l + r) / 2,
    y: (t + b) / 2,
    w: Math.max(1400, r - l),
    h: Math.max(1400, b - t),
    k: 1,
  };
}
function project(ctx, W, H, x, y, s) {
  const X = (v) => (v - x) * s + W / 2 - 10,
    Y = (v) => (v - y) * s + H / 2;
  const l = x - (W / 2 + 50) / s,
    r = x + (W / 2 + 50) / s,
    u = y - (H / 2 + 50) / s,
    b = y + (H / 2 + 50) / s;
  ctx.fillStyle = "#ebeff3";
  ctx.fillRect(0, 0, W, H);
  function poly(p) {
    ctx.moveTo(X(p[0]), Y(p[1]));
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(X(p[i]), Y(p[i + 1]));
  }
  function stroke(color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function fill(c) {
    ctx.fillStyle = c;
    ctx.fill();
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const origin = router.network.origin || { lat: -27.55, lon: 153, scale: 98760 };
  const extent = origin.limit || 17800;
  if (online && (s < 0.009 || Math.max(-l, r, -u, b) > extent)) {
    return { X, Y, poly, stroke, ...drawAtlas(ctx, origin, [l, u, r, b], s, X, Y, repaint) };
  }
  resetTiles();
  if ($("tileStatus")) $("tileStatus").textContent = "";
  for (let i = 0; i < backdrop.length; i++) {
    ctx.beginPath();
    for (let [a, m, c, n, p] of backdrop[i])
      if (a <= r && c >= l && m <= b && n >= u && ((c - a + n - m) * s >= 2 || i > 2)) poly(p);
    if (i < 3) fill(["#e1e6ec", "#cfe8cf", "#a9d5fb"][i]);
    else if (i === 3) stroke("#abd5f8", s > 0.11 ? 2 : 1);
    else if (i === 4) {
      stroke("#c6cdd7", 1.2);
      ctx.setLineDash([3, 4]);
      stroke("#f5f7f9", 0.7);
      ctx.setLineDash([]);
    } else stroke("#a9d5fb", 2);
  }
  let byClass = Array.from({ length: 7 }, () => []),
    candidates = [],
    seen = new Set();
  for (let a = Math.max(-55, Math.floor(l / 750)); a <= Math.min(55, Math.floor(r / 750)); a++)
    for (let z = Math.max(-55, Math.floor(u / 750)); z <= Math.min(55, Math.floor(b / 750)); z++) {
      for (let j of router.grid.get(tile(a, z)) || []) {
        if (seen.has(j)) continue;
        seen.add(j);
        let e = router.edges[j],
          k = e[2];
        if ((k < 1 && s < 0.052) || (k === 1 && s < 0.013)) continue;
        byClass[k].push(e);
        if (e[3] && e[6] * s > 12) candidates.push(e);
      }
    }
  const m = Math.min(3, Math.max(0.6, Math.sqrt(s / 0.035)));
  for (let k = 0; k <= 6; k++) {
    ctx.beginPath();
    for (let e of byClass[k]) poly(e.p);
    const width = [1, 1.6, 2.5, 3.4, 4.1, 4.6, 5.3][k] * m;
    if (k > 1 || s > 0.08) stroke(k > 4 ? "#e5c98e" : "#d3dae3", width + 1.3);
    stroke(k > 4 ? "#ffe2a0" : k === 4 ? "#fff8e8" : "#fff", width);
  }
  return { X, Y, candidates, poly, stroke };
}
function mapPaint() {
  const box = $("canvas");
  if (!box) return;
  const W = box.clientWidth,
    H = box.clientHeight;
  if (!W || !H) return;
  if (!el("canvas", box)) box.innerHTML = '<canvas class="atlas"></canvas><div class="pins"></div>';
  const canvas = el("canvas", box),
    ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = W * ratio;
  canvas.height = H * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const s =
    view.scale ??
    Math.max(
      0.00005,
      Math.min(Math.max(80, W - 124) / view.w, Math.max(70, H - 178) / view.h, 0.24),
    );
  box.dataset.scale = s;
  const { X, Y, candidates, poly, stroke, labels } = project(ctx, W, H, view.x, view.y, s);
  const { pts, lines } = mapData();
  const thick = ui.focusRun ? 4.6 : 3.75;
  for (let layer = 0; layer < 2; layer++)
    for (let { r, leg, ret } of lines) {
      if (leg.m === 0) continue;
      ctx.beginPath();
      poly(leg.points);
      if (ret) ctx.setLineDash([7, 6]);
      stroke(layer ? r.color : "#ffffffed", layer ? thick : thick + 3);
      ctx.setLineDash([]);
    }
  const busy = [
    [0, 0, 140, 60],
    [W - 65, 0, W, 70],
    [W - 59, H - 152, W, H],
    [0, H - 77, 177, H],
    [0, H - 18, W, H],
  ];
  function blocked(x, y, w, h) {
    return busy.some(([l, t, r, b]) => x + w > l && x - w < r && y + h > t && y - h < b);
  }
  function reserve(x, y, w, h) {
    busy.push([x - w, y - h, x + w, y + h]);
  }
  function free(x, y, w, h) {
    return x >= w + 2 && x <= W - w - 2 && y >= h + 2 && y <= H - h - 2 && !blocked(x, y, w, h);
  }
  let html = "",
    placed = [];
  function marker(o, body, title, cls, style) {
    let x = X(o.x),
      y = Y(o.y),
      a = x,
      b = y;
    if (x < -22 || x > W + 22 || y < -20 || y > H + 20) return;
    for (let i = 1; i <= 80 && placed.some((q) => Math.hypot(a - q[0], b - q[1]) < 29); i++) {
      a = x + Math.cos(i * 2.4) * 4.9 * Math.sqrt(i);
      b = y + Math.sin(i * 2.4) * 4.9 * Math.sqrt(i);
    }
    if (Math.hypot(a - x, b - y) > 6) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(a, b);
      stroke("#fff", 3.3);
      stroke("#536883", 1.4);
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#425a7e";
      ctx.fill();
    }
    reserve(a, b, 16, 16);
    placed.push([a, b]);
    html +=
      '<button class="marker ' +
      cls +
      '" ' +
      action(o === depot ? "depot" : "mapstop", o.id) +
      ' aria-label="' +
      escapeHtml(title) +
      '" title="' +
      escapeHtml(title) +
      '" style="left:' +
      a +
      "px;top:" +
      b +
      "px;" +
      style +
      '">' +
      body +
      "</button>";
  }
  if (!db.vehicles || db.depot)
    marker(depot, icon("Warehouse", 19), depot.sub + " depot · " + depot.addr, "home", "");
  for (let { o, r, g, i } of pts) {
    marker(
      o,
      r ? i : icon(isPick(o) ? "ArrowUp" : "Package", 14),
      o.name +
        " · " +
        o.sub +
        (r ? " · ETA " + formatTime(g.eta) + " · " + runTitle(r) : " · Unassigned"),
      (r ? "active" : "") + (ui.picked.has(o.id) ? " picked" : ""),
      "--c:" + (r?.color || "#526279"),
    );
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  function label(text, x, y, size, col, angle = 0, bold = 550) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = bold + " " + size + "px -apple-system, BlinkMacSystemFont, Arial, sans-serif";
    ctx.strokeStyle = "#fcfdffee";
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = col;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  for (let [name, [a, b], major] of labels || towns) {
    const city = major || name === "Brisbane City",
      word = name === "Brisbane City" ? "Brisbane" : name,
      sz = city ? 19 : router.zones[name] ? 12 : 11,
      x = X(a),
      y = Y(b),
      pad = s < 0.024 ? 20 : 7;
    if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
    if (!city && !priority.has(name) && s < (labels ? 0.0009 : 0.027)) continue;
    for (let dy of city ? [0, -23, -40, 20] : [0, -19, 20]) {
      const w = word.length * sz * 0.285 + pad;
      if (!free(x, y + dy, w, sz * 0.75 + 1)) continue;
      reserve(x, y + dy, w, sz * 0.83 + 4);
      label(
        word,
        x,
        y + dy,
        sz,
        city ? "#263c59" : router.zones[name] ? "#556781" : "#6f8093",
        0,
        city ? 700 : 570,
      );
      break;
    }
  }
  const seen = new Set();
  if (s > 0.022)
    for (let e of candidates.sort((a, b) => b[6] - a[6])) {
      let p = e.p,
        name = (e.name || router.names[e[3]])
          .replace(/ Road$/, " Rd")
          .replace(/ Street$/, " St")
          .replace(/ Avenue$/, " Ave")
          .replace(/ Motorway$/, " Mwy");
      if (seen.has(name) || name.length > 24 || (s < 0.15 && e[2] < 2)) continue;
      let dx = X(p.at(-2)) - X(p[0]),
        dy = Y(p.at(-1)) - Y(p[1]),
        len = Math.hypot(dx, dy);
      if (len < name.length * 3.3 || len < e[6] * s * 0.83) continue;
      let angle = Math.atan2(dy, dx);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      let w = Math.abs(Math.cos(angle)) * name.length * 2.9 + 7,
        h = Math.abs(Math.sin(angle)) * name.length * 2.9 + 8;
      let x = X(p[0]) + dx / 2,
        y = Y(p[1]) + dy / 2;
      if (!free(x, y, w, h)) continue;
      reserve(x, y, w + 13, h + 9);
      seen.add(name);
      label(name, x, y, s > 0.2 ? 11 : 10, "#6b7888", angle, 500);
    }
  el(".pins", box).innerHTML = html;
  const bar = $("scale");
  if (bar) {
    const unit = 10 ** Math.floor(Math.log10(93 / s));
    const len = [5, 2, 1].map((n) => n * unit).find((x) => x * s <= 93) ?? unit;
    bar.style.width = len * s + "px";
    bar.textContent = len < 1000 ? len + " m" : len / 1000 + " km";
  }
}
let raf = 0;
function repaint() {
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0;
      mapPaint();
    });
}
function setupMap() {
  let canvas = $("canvas");
  if (!canvas) return;
  mapPaint();
  const board = el(".board");
  for (const [side, w] of Object.entries(ui.panelWidths))
    board.style.setProperty("--" + side, w + "px");
  if (Object.keys(ui.panelWidths).length) repaint();
  for (const handle of document.querySelectorAll("[data-resize]")) {
    const side = handle.dataset.resize;
    handle.onpointerdown = (e) => {
      handle.setPointerCapture(e.pointerId);
      const width = el("." + side, board).clientWidth,
        x = e.clientX;
      const other = el(side === "left" ? ".right" : ".left", board).clientWidth;
      handle.onpointermove = (event) => {
        const delta = (event.clientX - x) * (side === "left" ? 1 : -1);
        const next = Math.max(210, Math.min(board.clientWidth - other - 200, width + delta));
        ui.panelWidths[side] = next;
        board.style.setProperty("--" + side, next + "px");
        repaint();
      };
    };
    handle.onlostpointercapture = () => (handle.onpointermove = null);
    handle.ondblclick = () => {
      delete ui.panelWidths[side];
      board.style.removeProperty("--" + side);
      repaint();
    };
  }

  canvas.onpointerdown = (e) => {
    if (e.target.closest("button")) return;
    grabbed = { x: e.clientX, y: e.clientY, v: { ...view } };
    canvas.setPointerCapture(e.pointerId);
    closePop();
  };
  canvas.onpointermove = (e) => {
    if (!grabbed) return;
    view.x = grabbed.v.x - (e.clientX - grabbed.x) / canvas.dataset.scale;
    view.y = grabbed.v.y - (e.clientY - grabbed.y) / canvas.dataset.scale;
    repaint();
  };
  canvas.onlostpointercapture = () => (grabbed = null);
  canvas.onwheel = (e) => {
    e.preventDefault();
    let rect = canvas.getBoundingClientRect();
    zoom(
      Math.exp(
        -Math.max(-0.5, Math.min(0.5, e.deltaY * (e.deltaMode ? 0.08 : e.ctrlKey ? 0.014 : 0.003))),
      ),
      e.clientX - rect.left - rect.width / 2 + 10,
      e.clientY - rect.top - rect.height / 2,
    );
  };
}
function zoom(n, x = 0, y = 0) {
  let old = view.scale ?? Number($("canvas").dataset.scale);
  if (!old) return;
  const next = Math.min(32, Math.max(0.00005, old * n));
  view.scale = next;
  view.x += x * (1 / old - 1 / next);
  view.y += y * (1 / old - 1 / next);
  closePop();
  repaint();
}

export { fit, initMap, mapPaint, setupMap, zoom };
