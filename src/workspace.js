import { apiFetch } from "./request.js";
import { storageKey } from "./model.js";
import { setPlanningDay } from "./utils.js";

export const online =
  typeof location !== "undefined" &&
  ["https:", "http:"].includes(location.protocol) &&
  !document.querySelector("meta[name=standalone]");
const params = new URLSearchParams(online ? location.search : "");
export const live = online && typeof __RUNWISE_FIXTURES__ === "undefined";
const parts = new Intl.DateTimeFormat("en-AU", {
  timeZone: live ? undefined : "Australia/Brisbane",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).formatToParts(new Date());
export const today = ["year", "month", "day"]
  .map((key) => parts.find((part) => part.type === key).value)
  .join("-");
export const date = live ? params.get("date") || today : "2026-12-16";
export let setupComplete = false;
const dayUrl = "/api/days/" + date;
export let cloud = false;
export function useCloud() {
  cloud = true;
}
let revision = 0,
  pending = 0,
  failure = "",
  queue = Promise.resolve();
export let dates = [];
export function status() {
  return !live
    ? "Demo"
    : failure
      ? "Not saved"
      : pending
        ? "Saving…"
        : revision
          ? cloud
            ? "Saved"
            : "Saved locally"
          : cloud
            ? "Connected"
            : "Local";
}
function update() {
  const el = document.getElementById("saveStatus");
  if (el) {
    el.textContent = status();
    el.classList.toggle("unsaved", !!failure);
  }
}
export async function loadDay() {
  if (!live) {
    try {
      return JSON.parse(localStorage.getItem(storageKey));
    } catch {
      return null;
    }
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw Error("Invalid date. Open /Runwise.html.");
  setPlanningDay(date);
  const res = await apiFetch(dayUrl);
  if (!res.ok) throw Error("Cannot load workspace. Check access and reload.");
  const result = await res.json();
  revision = result.revision;
  dates = result.dates;
  setupComplete = !!result.setupComplete;
  window.addEventListener("beforeunload", (event) => {
    if (pending || failure) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  if (!Array.isArray(result.data?.orders)) throw Error("Invalid local workspace data.");
  return result.data;
}
export function persist(day) {
  if (!live) {
    localStorage.setItem(storageKey, JSON.stringify(day));
    return;
  }
  if (day.runs.some((r) => r.pub)) setupComplete = true;
  const data = JSON.stringify(day);
  pending++;
  update();
  queue = queue
    .then(async () => {
      if (failure) return;
      const res = await apiFetch(dayUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: '{"revision":' + revision + ',"data":' + data + "}",
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 409)
        throw Error("Another tab saved a newer version. Export your work before reloading.");
      if (!res.ok) throw Error("Save failed. Export your work before reloading.");
      revision = (await res.json()).revision;
      if (!dates.includes(date)) dates.unshift(date);
    })
    .catch((err) => {
      failure = err.message;
      const banner = document.createElement("div");
      banner.className = "saveFailure";
      banner.textContent = "Changes not saved. " + failure + " ";
      const backup = document.createElement("button");
      backup.textContent = "Download recovery copy";
      backup.onclick = async () => {
        const { db } = await import("./model.js");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: "application/json" }));
        a.download = "Runwise-recovery-" + date + ".json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      };
      banner.append(backup);
      if (!/newer version/.test(failure)) {
        const retry = document.createElement("button");
        retry.textContent = "Retry save";
        retry.onclick = async () => {
          const { db } = await import("./model.js");
          if (pending || !failure) return;
          banner.remove();
          failure = "";
          persist(db);
        };
        banner.append(retry);
      }
      document.body.append(banner);
    })
    .finally(() => {
      pending--;
      update();
    });
  return queue;
}
export async function switchDay(target, extra = {}) {
  await queue;
  if (!failure) location.assign("/Runwise.html?" + new URLSearchParams({ date: target, ...extra }));
}

// Never replace a draft or a pending write with the result of a background read.
export function watchDay(ready, apply) {
  if (!live || !window.setInterval) return;
  let running = false;
  const tick = async () => {
    const base = revision;
    const idle = () => !pending && !failure && revision === base && !document.hidden && ready();
    if (running || !idle()) return;
    running = true;
    try {
      const request = async (path) => {
        const r = await apiFetch(path, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw Error();
        return r.json();
      };
      const marker = await request("/api/revisions/" + date);
      if (!idle()) return;
      if (marker.revision > base) {
        const result = await request(dayUrl);
        if (!idle() || result.revision <= base) return;
        apply(result.data);
        revision = result.revision;
        dates = result.dates;
        setupComplete = !!result.setupComplete;
      }
      update();
    } catch {
      const el = document.getElementById("saveStatus");
      if (el && idle()) el.textContent = "Sync unavailable";
    } finally {
      running = false;
    }
  };
  window.setInterval(tick, 10000);
  window.addEventListener("online", tick);
}
