import {apiFetch} from "./request.js";
import { levels } from "./levels.js";

// The map camera can leave the routing graph. Keep display tiles separate from
// route edges so zooming never changes a saved distance, ETA or vehicle check.
export function visibleTiles(origin, bounds, scale) {
  const level = [0.001, 0.004, 0.017, 0.052, Infinity].findIndex((max) => scale < max);
  const span = levels[level].step / 1e7;
  const [l, t, r, b] = bounds;
  const left = Math.floor(Math.max(95, origin.lon + l / origin.scale) / span);
  const right = Math.floor(Math.min(169, origin.lon + r / origin.scale) / span);
  const bottom = Math.floor(Math.max(-45, origin.lat - b / 110820) / span);
  const top = Math.floor(Math.min(-9, origin.lat - t / 110820) / span);
  const keys = [];
  for (let x = left; x <= right; x++)
    for (let y = bottom; y <= top; y++) keys.push(level + "/" + x + "/" + y);
  return keys;
}
const cache = new Map(),
  pending = new Map();
let needed = new Set();
export function resetTiles() {
  needed.clear();
  for (const req of pending.values()) req.abort();
}
function request(key, repaint) {
  if (pending.has(key) || cache.has(key) || pending.size >= 6) return;
  const ctrl = new AbortController();
  pending.set(key, ctrl);
  apiFetch("/api/map/" + key, { signal: ctrl.signal })
    .then((res) => {
      if (!res.ok) throw Error("Map tiles unavailable");
      return res.json();
    })
    .then((rows) => cache.set(key, rows))
    .catch(() => {
      if (!ctrl.signal.aborted) cache.set(key, null);
    })
    .finally(() => {
      pending.delete(key);
      repaint();
    });
}
export function drawAtlas(ctx, origin, bounds, s, X, Y, repaint) {
  const keys = visibleTiles(origin, bounds, s);
  needed = new Set(keys);
  for (const [key, ctrl] of pending) if (!needed.has(key)) ctrl.abort();
  for (const key of cache.keys())
    if (cache.size > Math.max(60, needed.size) && !needed.has(key)) cache.delete(key);
  const paths = Array.from({ length: 10 }, () => []),
    labels = [],
    candidates = [];
  let failed = false;
  for (const key of keys) {
    request(key, repaint);
    const rows = cache.get(key);
    if (rows === null) failed = true;
    if (!rows) continue;
    for (const row of rows) {
      const [k, name, p, capital] = row;
      if (k === -4)
        labels.push([
          name,
          [(p[0] / 1e7 - origin.lon) * origin.scale, (origin.lat - p[1] / 1e7) * 110820],
          capital,
        ]);
      else paths[k + 3].push(row);
    }
  }
  const colors = [
    "#cfe8cf",
    "#88badf",
    "#a9d5fb",
    "#fff",
    "#fff",
    "#fff",
    "#fff",
    "#fff6df",
    "#f6d490",
    "#f1bd65",
  ];
  for (const [idx, rows] of paths.entries()) {
    if (!rows.length) continue;
    ctx.beginPath();
    for (const [k, name, p] of rows) {
      const pointX = (i) => (p[i] / 1e7 - origin.lon) * origin.scale,
        pointY = (i) => (origin.lat - p[i] / 1e7) * 110820;
      ctx.moveTo(X(pointX(0)), Y(pointY(1)));
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(X(pointX(i)), Y(pointY(i + 1)));
      if (name && s > 0.022) {
        const ends = [pointX(0), pointY(1), pointX(p.length - 2), pointY(p.length - 1)];
        const length = Math.hypot(ends[0] - ends[2], ends[1] - ends[3]);
        if (length * s > 45) candidates.push({ 2: k, 6: length, p: ends, name });
      }
    }
    if (idx === 0 || idx === 2) {
      ctx.fillStyle = colors[idx];
      ctx.fill("evenodd");
    } else {
      ctx.lineWidth =
        idx === 1 ? 1 : Math.max(0.75, Math.min(5, Math.sqrt(s / 0.025)) * (idx - 1) * 0.43);
      ctx.strokeStyle = colors[idx];
      ctx.stroke();
    }
  }
  const status = document.getElementById("tileStatus");
  if (status)
    status.textContent = failed
      ? "Offline map unavailable"
      : keys.some((k) => !cache.has(k))
        ? "Loading map…"
        : "";
  return { labels: labels.sort((a, b) => Number(b[2]) - Number(a[2])), candidates };
}
