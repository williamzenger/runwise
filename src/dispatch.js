import { unavailable } from "./roster.js";
import { filtered } from "./filters.js";
import {
  action,
  button,
  checkBox,
  empty,
  escapeHtml,
  filterBtn,
  flags,
  icon,
  iconButton,
  search,
  sep,
  tabBtn,
  title,
  windowLabel,
} from "./dom.js";
import { ui } from "./state.js";
import { formatNumber, formatTime, sum, uniq } from "./utils.js";
import { assigned, db, freightSummary, runById, runTitle } from "./model.js";
import { calc } from "./runs.js";
import { distance, driveLabel } from "./timing.js";
import { fleet } from "./fleet.js";

function loose() {
  let list = filtered();
  if (!list.length)
    return empty(
      ui.q || Object.keys(ui.filter).length
        ? "No matching freight"
        : db.orders.length
          ? "All freight assigned"
          : "No freight yet",
      ui.q || Object.keys(ui.filter).length
        ? button("clear", "", "Clear filters", "compact")
        : button("new", "Plus", "Add freight", "compact"),
      "PackageCheck",
    );
  return uniq(list.map((o) => o.sub))
    .map((sub) => {
      let a = list.filter((o) => o.sub === sub),
        fold = ui.collapsed.has(sub);
      return (
        '<button class="group between" ' +
        action("fold", sub) +
        '><span class="row g4">' +
        icon(fold ? "ChevronRight" : "ChevronDown", 15) +
        sub +
        '</span><span class="muted">' +
        a.length +
        "</span></button>" +
        (fold
          ? ""
          : a
              .map(
                (o) =>
                  '<div class="job ' +
                  (ui.picked.has(o.id) ? "chosen" : "") +
                  '" draggable="false" data-drag="' +
                  o.id +
                  '" ' +
                  action("detail", o.id) +
                  ">" +
                  checkBox(o.id) +
                  '<div class="column grow"><h3>' +
                  escapeHtml(o.name) +
                  '</h3><small class="job-meta">' +
                  o.id +
                  " &nbsp;·&nbsp; " +
                  freightSummary(o) +
                  " &nbsp;·&nbsp; " +
                  formatNumber(o.kg) +
                  ' kg</small><div class="row more wrap">' +
                  (o.start || o.end
                    ? '<span class="row g4">' + icon("Clock3", 13) + windowLabel(o) + "</span>"
                    : "") +
                  flags(o) +
                  '</div></div><span class="grab">' +
                  icon("GripVertical", 16) +
                  "</span></div>",
              )
              .join(""))
      );
    })
    .join("");
}
function card(r) {
  let c = calc(r),
    { v, stops, km, now, num, max } = c,
    f = ui.focusRun === r.id,
    pct = max ? Math.round((100 * num) / max) : null;
  return (
    '<section class="run ' +
    (f ? "selected" : "") +
    '" data-run="' +
    r.id +
    '" style="--c:' +
    r.color +
    '"><div class="runhead" ' +
    action("focus", r.id) +
    '><div class="row g12"><span class="truck">' +
    icon("Truck", 22) +
    '</span><div class="grow"><h3 class="row g4">' +
    runTitle(r) +
    (r.lock ? icon("Lock", 13) : "") +
    '</h3><div class="sub">' +
    escapeHtml([v.driver, v.trailer].filter(Boolean).join(" · ")) +
    "</div></div>" +
    (r.lock || r.started ? "" : iconButton("adjust", "Pencil", "Edit run", r.id)) +
    iconButton("runmenu", "Ellipsis", "Run options", r.id) +
    "</div>" +
    '<div class="load"><div class="between"><span><b style="color:var(--text)">' +
    num +
    "</b> / " +
    (max ?? "—") +
    (v.cap ? " PLT" : " m³") +
    '</span><b style="color:var(--c)">' +
    (pct == null ? "Limit unset" : pct + "%") +
    '</b></div><div class="bar"><i style="width:' +
    (pct ?? 0) +
    '%"></i></div></div>' +
    '<div class="between stats"><span class="row">' +
    icon("MapPin", 14) +
    stops.length +
    (stops.length === 1 ? " stop" : " stops") +
    '</span><span class="row">' +
    icon("Route", 14) +
    km +
    ' km</span><span class="row" title="Estimated return to depot">' +
    "Back " +
    formatTime(now) +
    '</span></div></div><button class="timinglink between" ' +
    action("sheet", r.id) +
    '><span class="row">' +
    icon("Clock3", 14) +
    driveLabel(c) +
    '</span><b class="row g4">ETAs ' +
    icon("ChevronRight", 14) +
    "</b></button>" +
    (c.errs.length ? '<div class="extra red small">' + escapeHtml(c.errs[0]) + "</div>" : "") +
    (r.pub && !r.lock
      ? '<div class="extra between"><span class="small muted">' +
        (r.returned ? "Returned" : r.started ? "In transit" : "Published") +
        " · v" +
        (r.version || 1) +
        "</span>" +
        (r.returned ? "" : button("addJobs", "Plus", "Add jobs", "compact", r.id)) +
        "</div>" +
        (c.warn.length ? '<div class="extra small red">' + escapeHtml(c.warn[0]) + "</div>" : "")
      : "") +
    (ui.picked.size && !r.returned && !r.lock
      ? '<div class="extra">' +
        button("to", "Plus", "Assign selected (" + ui.picked.size + ")", "blue", r.id) +
        "</div>"
      : "") +
    (f
      ? '<div class="extra between small muted"><span>Depart ' +
        formatTime(r.start) +
        "</span><b>Stop ETA</b></div>" +
        stops
          .map(
            (g, i) =>
              '<div class="row stop" ' +
              action("stop", g[0].id) +
              '><span class="number">' +
              (i + 1) +
              '</span><div class="grow"><b>' +
              escapeHtml(g[0].name) +
              "</b><br><small>" +
              g[0].sub +
              " · " +
              distance(g.leg?.m) +
              "</small></div><b>" +
              formatTime(g.eta) +
              "</b></div>",
          )
          .join("") +
        '<div class="extra">' +
        button("sheet", "ClipboardList", "Run sheet", "", r.id) +
        "</div>"
      : "") +
    "</section>"
  );
}
function board() {
  const runs = db.runs.filter((r) => !!r.pub === (ui.runTab === "Published"));
  const un = db.orders.filter((o) => !o.cancelled && !assigned(o.id)).length;
  return (
    '<div class="mobileOnly tabs">' +
    ["freight", "map", "runs"]
      .map((t) =>
        button(
          "mobile",
          "",
          t[0].toUpperCase() + t.slice(1),
          ui.mobile === t ? "compact primary" : "compact plain",
          t,
        ),
      )
      .join("") +
    '</div><div class="board show-' +
    ui.mobile +
    '">' +
    '<div class="left column"><div class="panelhead column"><div class="between">' +
    title("Unassigned", un) +
    iconButton("new", "Plus", "Add freight") +
    '</div><div class="row">' +
    search() +
    filterBtn() +
    '</div></div><div class="scroll grow" data-scroll="left">' +
    loose() +
    '</div><div class="panelfoot between"><label class="check">' +
    checkBox() +
    (ui.picked.size ? ui.picked.size + " selected" : "Select all") +
    "</label>" +
    button(
      "assign",
      "",
      ui.picked.size ? "Assign selected" : "Assign",
      "compact " + (ui.picked.size ? "primary" : ""),
      "",
      ui.picked.size ? "" : "disabled",
    ) +
    "</div></div>" +
    '<div class="map"><div id="canvas"></div><div id="tileStatus"></div><div class="split" data-resize="left" title="Drag to resize · double-click to reset"></div><div class="split" data-resize="right" title="Drag to resize · double-click to reset"></div><div class="maptools between">' +
    button(
      "layers",
      "Layers",
      (ui.focusRun ? runTitle(runById(ui.focusRun)) : "All runs") + icon("ChevronDown", 14),
    ) +
    '<div class="row">' +
    iconButton("dataInfo", "Info", "Road data & ETA assumptions", "", "map-expand") +
    iconButton("big", "Maximize2", "Expand map", "", "map-expand") +
    "</div>" +
    '</div><div class="legend row"><span class="row">' +
    icon("Warehouse", 14) +
    'Depot</span><span class="row">' +
    icon("Package", 13) +
    'Unassigned</span></div><div class="column zoom">' +
    iconButton("fit", "LocateFixed", "Fit map") +
    iconButton("in", "Plus", "Zoom in") +
    iconButton("out", "Minus", "Zoom out") +
    '</div><div class="mapnote"><button data-go="dataInfo">Road estimates</button> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></div><div id="scale"></div></div>' +
    '<div class="right column"><div class="panelhead column"><div class="between">' +
    title("Runs", db.runs.length) +
    button("newrun", "Plus", "New run", "compact") +
    '</div><div class="tabs">' +
    ["Draft", "Published"]
      .map((s) =>
        tabBtn(
          s,
          s,
          db.runs.filter((r) => !!r.pub === (s === "Published")).length,
          ui.runTab === s,
        ),
      )
      .join("") +
    "</div></div>" +
    (ui.runTab === "Published" && runs.length
      ? '<div class="dropHint">Drop jobs here on a run. Check freight is on board and share the revised sheet.</div>'
      : "") +
    '<div class="cards grow scroll" data-scroll="cards">' +
    (runs.map(card).join("") ||
      empty(
        "No " + ui.runTab.toLowerCase() + " runs",
        ui.runTab === "Published"
          ? "Published run sheets will appear here."
          : button("newrun", "Plus", "New run", "compact"),
        "Truck",
      )) +
    "</div>" +
    '<div class="panelfoot row">' +
    [
      [sum(runs, (r) => calc(r).stops.length), "Stops"],
      [(sum(runs, (r) => calc(r).metres) / 1000).toFixed(1), "Total km"],
      [
        uniq(runs.map((r) => r.v)).length +
          "/" +
          fleet.filter((v) => !db.off.includes(v.id) && !unavailable(db, v)).length,
        "Vehicles",
      ],
    ]
      .map(([a, b]) => '<div class="metric">' + a + "<small>" + b + "</small></div>")
      .join(sep) +
    "</div></div></div>"
  );
}

export { board, card, loose };
