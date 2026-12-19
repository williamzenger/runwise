import { web } from "./view.js";
import { live, setupComplete, status, persist } from "./workspace.js";
import { nextStep, guide } from "./setup.js";
import { ui } from "./state.js";
import {
  $,
  action,
  all,
  button,
  closeModal,
  closePop,
  count,
  el,
  escapeHtml,
  icon,
  iconButton,
  say,
  sep,
} from "./dom.js";
import { db, depot, runById, setDepot } from "./model.js";
import { clone, planningDay } from "./utils.js";
import { board } from "./dispatch.js";
import { freight } from "./freight.js";
import { fit, setupMap } from "./map.js";

import { calc } from "./runs.js";
import { recordChanges } from "./history.js";
function sidebar() {
  const nav = (id, iconName, name, num) =>
    '<button class="nav ' +
    (ui.page === id ? "active" : "") +
    '" ' +
    action("nav", id) +
    ' title="' +
    name +
    '">' +
    icon(iconName, 19) +
    "<span>" +
    name +
    "</span>" +
    (num ? count(num) : "") +
    "</button>";
  return (
    '<aside class="column"><div class="row logo"><svg width="36" height="35" viewBox="0 0 38 36"><path d="M1 4h23c14 0 16 18 3 21l7 8H22L10 18h13c4 0 4-6 0-6H7Z" fill="#205ff2"/><path d="M2 15h7l6 8-7 10H0l7-10z" fill="#49a3ff"/></svg><span>Runwise</span></div>' +
    '<button class="depot" data-go="depot" title="Edit Depot"><span>' +
    icon("Warehouse", 18) +
    '</span><span class="grow ell">' +
    (live && !db.depot ? "Set up" : escapeHtml(depot.sub)) +
    " Depot<small>" +
    (live && !db.depot
      ? "Australia"
      : escapeHtml(
          [live ? db.company : "", depot.state || "QLD", depot.postcode].filter(Boolean).join(" "),
        )) +
    "</small></span>" +
    icon("Pencil", 15) +
    "</button>" +
    "<h4>Workspace</h4>" +
    nav("freight", "Package", "Freight") +
    nav("dispatch", "Route", "Dispatch") +
    '<div class="navDivider"></div><h4>Management</h4>' +
    nav("vehicles", "Truck", "Vehicles") +
    nav("drivers", "Users", "Drivers") +
    (live
      ? nav(
          "customers",
          "Users",
          "Customers",
          (db.customers || []).filter((c) => c.reports.at(-1) && !c.reports.at(-1).confirmed)
            .length,
        ) + nav("pda", "ClipboardList", "Driver PDA")
      : "") +
    (live ? nav("calendar", "CalendarDays", "Planning days") : "") +
    '<div class="grow"></div><div class="navDivider"></div>' +
    (live && !setupComplete && nextStep().n >= 0
      ? '<button class="nav guideLink" data-go="guide" title="First dispatch">' +
        icon("ListOrdered") +
        "<span>" +
        nextStep().label +
        "</span></button>"
      : "") +
    '<div class="user row"><span class="avatar">' +
    icon("UserRound") +
    '</span><div class="grow ell"><b>' +
    escapeHtml(db.dispatcher || "Dispatcher") +
    '</b><small style="display:block" class="ell">' +
    escapeHtml(db.company || "Local workspace") +
    "</small></div></div></aside>"
  );
}
function render(keep = false) {
  let state = keep
    ? all("[data-scroll]").map((x) => [x.dataset.scroll, x.scrollTop, x.scrollLeft])
    : [];
  closePop();
  const drafts = db.runs.filter((r) => r.ids.length && !r.pub);
  if (web) web.render();
  else
    $("root").innerHTML =
      sidebar() +
      '<main class="column"><header class="top between"><div class="row"><h1>' +
      (ui.page === "dispatch" ? "Dispatch" : "Freight") +
      "</h1>" +
      sep +
      '<div class="date row">' +
      icon("CalendarDays", 16) +
      (live ? "" : "Wed, ") +
      planningDay +
      '</div><span id="saveStatus" class="demo tag blue">' +
      status() +
      '</span></div><div class="row">' +
      (ui.hist.length ? iconButton("undo", "Undo2", "Undo last change") : "") +
      (ui.page === "dispatch"
        ? button(
            "review",
            "Send",
            "Review & publish",
            "",
            "",
            "" + (!drafts.length ? " disabled" : ""),
          ) + button("optimise", "Sparkles", "Optimise", "primary")
        : button("import", "Upload", "Import") + button("new", "Plus", "Add freight", "primary")) +
      "</div></header>" +
      (ui.page === "dispatch" ? board() : freight()) +
      "</main>";
  state.forEach(([k, y, x]) => {
    let p = el('[data-scroll="' + k + '"]');
    if (p) {
      p.scrollTop = y;
      p.scrollLeft = x;
    }
  });
  setupMap();
  syncChecks();
}
function syncChecks() {
  let inp = $("allPick");
  if (!inp) return;
  let list = all("#root [data-pick]:not(#allPick):not(:disabled)");
  let n = list.filter((i) => ui.picked.has(i.dataset.pick)).length;
  inp.indeterminate = !!n && n < list.length;
  inp.checked = !!n && n === list.length;
  inp.disabled = !list.length;
}
function resetUI() {
  ui.picked.clear();
  ui.q = "";
  ui.filter = {};
  ui.tab = "All";
  ui.pg = 0;
  ui.sort = "";
  ui.focusRun = 0;
  ui.collapsed.clear();
  ui.runTab = "Draft";
  ui.mobile = "map";
  fit();
}
function navigate(p) {
  ui.page = p;
  resetUI();
  render();
}
function save() {
  try {
    if (live)
      for (const r of db.runs) {
        if (!r.pub || r.returned || (r.started && r.schedule?.version === (r.version || 1)))
          continue;
        const { breaks, now, stops } = calc(r);
        r.schedule = {
          version: r.version || 1,
          back: now,
          breaks,
          visits: stops.map((g) => g.map((o) => o.id)),
        };
      }
    persist(db);
  } catch {
    say("Storage unavailable. Changes last only for this session.");
  }
}
function commit(fn, msg, opts = {}) {
  if (opts.regionChange) ui.hist = [];
  else ui.hist.push(clone(db));
  if (ui.hist.length > 24) ui.hist.shift();
  fn();
  if (live && !opts.regionChange) recordChanges(ui.hist.at(-1), db, ui.lastAction);
  setDepot(db.depot);
  closeModal();
  ui.picked.clear();
  if (opts.page) {
    ui.page = opts.page;
    resetUI();
  }
  if (!runById(ui.focusRun) || opts.fit) {
    ui.focusRun = 0;
    fit();
  }
  if (opts.tab) ui.runTab = opts.tab;
  if (opts.focus) {
    ui.focusRun = opts.focus;
    fit();
    ui.mobile = "runs";
  }
  render(true);
  say(msg);
  save();
  if (
    live &&
    ui.guiding &&
    ["savefreight", "doimport", "plan", "createrun", "to", "toTemp"].includes(ui.lastAction)
  )
    guide();
  if (opts.focus) el('[data-run="' + ui.focusRun + '"]')?.scrollIntoView({ block: "nearest" });
}

export { commit, navigate, render, resetUI, save };
