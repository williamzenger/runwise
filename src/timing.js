import { web } from "./view.js";
import { customer, closing } from "./customers.js";
import { combo, addressFields, wireAddress, readAddress } from "./address.js";
import { makeRouter, useRouter, regionalData } from "./model.js";
import { initMap } from "./map.js";
import { fleetManager } from "./setup.js";
import { live } from "./workspace.js";

import bytes from "../assets/brisbane.json.gz";
import {
  $,
  action,
  all,
  button,
  choice,
  error,
  escapeHtml,
  field,
  icon,
  info,
  inp,
  modal,
  ok,
  rows,
  tag,
  val,
  windowLabel,
} from "./dom.js";
import { duration } from "./router.js";
import { check } from "./runs.js";
import { formatNumber, formatTime, minutes, planningDay } from "./utils.js";
import { assigned, db, depot, groups, router, runTitle, setDepot } from "./model.js";
import { commit } from "./app.js";
import { fleet, cargoLabel, requirements } from "./fleet.js";

const distance = (m) =>
  m == null ? "Unavailable" : m < 1000 ? m + " m" : (m / 1000).toFixed(2) + " km";
const driveLabel = (c) => c.drive + " min drive";
function legLine(leg, r, back = false) {
  if (!leg) return info("No connecting road. Check this stop.", "amber");
  const roads = leg.segments.map((k) => escapeHtml(k.name)).join(" → ");
  return (
    '<details class="leg"><summary>' +
    icon(back ? "CornerDownLeft" : "Route", 14) +
    "<b>" +
    distance(leg.m) +
    "</b> · " +
    duration(leg, r) +
    " min" +
    (leg.via ? " via " + escapeHtml(leg.via) : "") +
    icon("ChevronDown", 12) +
    '</summary><p class="small">' +
    (roads || "Same road point") +
    "</p></details>"
  );
}
function sheet(r) {
  const c = check(r),
    edit = !r.lock && !r.pub;
  const header =
    '<div class="timehero" style="--c:' +
    r.color +
    '"><div class="between"><b class="row">' +
    icon("Truck", 18) +
    escapeHtml([c.v.driver, c.v.rego, c.v.trailer].filter(Boolean).join(" · ")) +
    "</b>" +
    tag(c.km + " km", "blue", "Route") +
    '</div><div class="timetrack"><div>Departure<strong>' +
    formatTime(r.start) +
    '</strong></div><div class="grow"><span>' +
    (c.now - r.start) +
    " min</span></div><div>Depot ETA<strong>" +
    formatTime(c.now) +
    '</strong></div></div><div class="between"><span>' +
    driveLabel(c) +
    "</span><span>" +
    c.service +
    " min service</span><span>" +
    c.wait +
    " min wait</span></div></div>";
  let body =
    (live
      ? '<p class="sheetdate">' +
        escapeHtml(db.company) +
        " · " +
        planningDay +
        " · " +
        (r.pub ? "Published" : "Draft") +
        "</p>"
      : "") +
    header +
    (c.breaks.length
      ? info(
          "Planned breaks · " +
            c.breaks
              .map(
                (b) =>
                  b.kind +
                  " " +
                  formatTime(b.at) +
                  "–" +
                  formatTime(b.at + b.minutes) +
                  " (" +
                  b.minutes +
                  " min)",
              )
              .join(" · "),
        )
      : "") +
    (r.lastEdit && r.lastEdit === r.updatedAt
      ? info("Run updated. Share this revision with the driver and withdraw the previous sheet.")
      : r.additions?.length
        ? info(
            "Latest update · " +
              escapeHtml(r.additions.at(-1).ids.join(", ")) +
              ". Share the revised sheet with your driver.",
          )
        : "") +
    '<div class="between row block"><b>' +
    escapeHtml(depot.sub) +
    " Depot</b>" +
    tag("Depart " + formatTime(r.start)) +
    "</div><small>" +
    escapeHtml(depot.addr) +
    " · Depot local time</small>";
  body += c.stops
    .map(
      (g, i) =>
        legLine(g.leg, r) +
        '<div class="visit" style="--c:' +
        r.color +
        '"><div class="row"><span class="number">' +
        (i + 1) +
        '</span><div class="grow"><b>' +
        escapeHtml(g[0].name) +
        '</b></div><b class="eta">ETA ' +
        formatTime(g.eta) +
        '</b></div><p class="small">' +
        escapeHtml(g[0].addr) +
        ", " +
        escapeHtml(g[0].sub) +
        '</p><div class="row wrap visitCargo">' +
        tag(cargoLabel(g), "blue") +
        (requirements(g) ? tag(requirements(g), "amber") : "") +
        "</div>" +
        g
          .map(
            (o) =>
              '<div class="between"><button class="blue small" ' +
              action("detail", o.id) +
              ">" +
              o.id +
              " · " +
              o.kind +
              (o.failure ? " · Failed" : o.completedAt ? " · Completed" : "") +
              '</button><span class="small">' +
              windowLabel(o) +
              "</span></div>" +
              (live
                ? '<p class="small">' +
                  escapeHtml(
                    [
                      g.length > 1 ? cargoLabel([o]) : "",
                      o.kg + " kg",
                      o.items.map((i) => i.l + " × " + i.w + " × " + i.h + " cm").join(", "),
                      g.length > 1 ? requirements([o]) : "",
                      customer(o)?.preference,
                      closing(o) && "Arrive before " + closing(o),
                      o.person,
                      o.phone,
                      o.note,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ) +
                  "</p>"
                : ""),
          )
          .join("") +
        '<div class="between service"><span>' +
        (g.wait ? g.wait + " min wait · " : "") +
        g.service +
        " min service</span><b>Est. finish " +
        formatTime(g.leave) +
        "</b></div>" +
        (g.remaining
          ? '<p class="small muted">Remaining after stop · ' + escapeHtml(g.remaining) + "</p>"
          : "") +
        (edit && c.stops.length > 1
          ? '<div class="row">' +
            (i ? button("up", "ArrowUp", "Earlier", "compact", g[0].id) : "") +
            (i < c.stops.length - 1
              ? button("down", "ArrowDown", "Later", "compact", g[0].id)
              : "") +
            "</div>"
          : "") +
        "</div>",
    )
    .join("");
  body +=
    legLine(c.back, r, true) +
    '<div class="visit"><div class="between"><b class="row">' +
    icon("Warehouse", 17) +
    "" +
    escapeHtml(depot.sub) +
    ' Depot</b><b class="eta">' +
    formatTime(c.now) +
    "</b></div><small>Return to depot · excludes unloading</small></div>" +
    '<div class="block small muted">Peak load · ' +
    c.num +
    " / " +
    (c.max ?? "—") +
    (c.v.cap ? " PLT" : " m³") +
    " · " +
    formatNumber(c.peak.kg) +
    " kg</div>" +
    (c.errs.length || c.warn.length ? info([...c.errs, ...c.warn].join("<br>"), "amber") : "") +
    '<p class="small" style="margin-top:12px">Road-based estimates' +
    (r.factor > 1 ? " · " + Math.round((r.factor - 1) * 100) + "% drive buffer" : "") +
    ". No live traffic. Check truck access before dispatch.</p>";
  modal(
    runTitle(r) + " · Run sheet" + (r.pub ? " · v" + (r.version || 1) : ""),
    body,
    (r.pub && !r.returned && !r.lock ? button("addJobs", "Plus", "Add jobs", "", r.id) : "") +
      (!r.lock && !r.started ? button("adjust", "Pencil", "Edit run", "", r.id) : "") +
      (r.pub ? button("print", "Download", "Print A4 PDF", "", r.id) : "") +
      button("csvsheet", "Download", "Export CSV", "primary", r.id),
    "drawer etaSheet",
  );
}
function adjust(r) {
  if (!r || r.lock) return error("Unlock the draft before editing.");
  const options = fleet.map((v) => [
    v.id,
    [v.id, v.driver || "No driver", v.trailer, v.type].filter(Boolean).join(" · "),
  ]);
  modal(
    "Edit run · " + runTitle(r),
    '<div class="column g16">' +
      field("Vehicle · assigned driver", choice("editVehicle", options, r.v)) +
      field("Departure · depot time", inp("depart", formatTime(r.start), "", "time")) +
      field(
        "Extra driving time",
        choice(
          "buffer",
          [
            [1, "Standard estimate"],
            [1.15, "+15% buffer"],
            [1.25, "+25% buffer"],
            [1.5, "+50% buffer"],
          ],
          r.factor || 1,
        ),
      ) +
      field(
        "Extra service minutes per stop",
        inp("extra", r.extra || 0, "", "number", 'min="0" max="120" step="1"'),
      ) +
      '<div id="preview"></div>' +
      (r.pub
        ? '<label class="row"><input type="checkbox" id="beforeDeparture">I confirm this run has not departed. I will replace the previous sheet with the new revision.</label>'
        : '<div id="editStops"></div><div id="editAvailable"></div>') +
      "</div>",
    button("close", "", "Cancel") + ok("setTiming", r.pub ? "Save revision" : "Save changes", r.id),
    "wide",
  );
  const preview = $("preview");
  preview.ids = [...r.ids];
  const update = () => {
    const t = timed(r);
    if (!t.v || !val("depart")) {
      preview.innerHTML = info("Choose a vehicle and departure time.");
      return;
    }
    const c = check(t);
    preview.innerHTML =
      rows([
        ["Stops / distance", c.stops.length + " / " + c.km + " km"],
        ["Return ETA", formatTime(c.now)],
        ["Driving / service / waiting", [c.drive, c.service, c.wait].join(" / ") + " min"],
        ...(c.rest
          ? [["Planned breaks", c.breaks.map((b) => b.kind + " " + b.minutes + " min").join(" · ")]]
          : []),
      ]) + [...c.errs, ...c.warn].map((m) => info(escapeHtml(m), "amber")).join("");
  };
  for (const id of ["editVehicle", "depart", "buffer", "extra"]) $(id).oninput = update;
  if (!r.pub) {
    const refresh = () => {
      const visits = groups(preview.ids);
      $("editStops").innerHTML =
        "<b>Stops</b><p class=small>Removed freight returns to Unassigned when you save.</p>" +
        visits
          .map(
            (g, i) =>
              '<div class="step wrap"><div class="grow"><b>' +
              (i + 1) +
              ". " +
              escapeHtml(g[0].name + " · " + g[0].sub) +
              "</b><p>" +
              escapeHtml(g.map((o) => o.id).join(", ")) +
              "</p></div>" +
              (i ? button("editEarlier", "", "Earlier", "compact", i) : "") +
              (i + 1 < visits.length ? button("editLater", "", "Later", "compact", i) : "") +
              button("editRemove", "", "Remove", "compact", i) +
              "</div>",
          )
          .join("");
      const available = db.orders.filter(
        (o) =>
          !o.cancelled &&
          !preview.ids.includes(o.id) &&
          (!assigned(o.id) || assigned(o.id).id === r.id),
      );
      $("editAvailable").innerHTML = available.length
        ? field(
            "Add freight",
            choice(
              "editAdd",
              available.map((o) => [o.id, [o.id, o.kind, o.name, o.sub].join(" · ")]),
              "",
              "Choose a consignment",
            ),
          )
        : "";
      if (available.length)
        $("editAdd").onchange = () => {
          if (!val("editAdd")) return;
          preview.ids.push(val("editAdd"));
          refresh();
        };
      $("editStops").onclick = (event) => {
        const target = event.target.closest("[data-go]");
        if (!target) return;
        event.stopPropagation();
        const i = Number(target.dataset.id);
        const [visit] = visits.splice(i, 1);
        if (target.dataset.go !== "editRemove")
          visits.splice(i + (target.dataset.go === "editEarlier" ? -1 : 1), 0, visit);
        preview.ids = visits.flat().map((o) => o.id);
        refresh();
      };
      update();
    };
    refresh();
  } else update();
}
const timed = (r) => ({
  ...r,
  v: val("editVehicle"),
  ids: r.pub ? r.ids : $("preview").ids,
  start: minutes(val("depart")),
  factor: +val("buffer"),
  extra: +val("extra"),
});
function setTiming(r) {
  if (r?.started) return error("Cannot reschedule a started run.");
  if (!r || r.lock) return error("This run cannot be edited.");
  const t = timed(r);
  if (!t.ids.length)
    return error("Add at least one consignment or remove the draft from Run options.");
  if (!fleet.some((v) => v.id === t.v)) return error("Choose a vehicle.");
  if (db.runs.filter((b) => b.id !== r.id && b.v === t.v).length >= 3)
    return error("This vehicle already has three runs.");
  if (
    !Number.isInteger(t.start) ||
    t.start < 360 ||
    t.start > 1080 ||
    ![1, 1.15, 1.25, 1.5].includes(t.factor) ||
    !Number.isInteger(t.extra) ||
    t.extra < 0 ||
    t.extra > 120
  )
    return error("Enter a departure between 06:00 and 18:00 and 0–120 extra minutes.");
  const c = check(t);
  if (c.errs.length) return error(c.errs[0]);
  if (r.pub) {
    if (!$("beforeDeparture").checked) return error("Confirm that the run has not departed.");
    if (
      r.v === t.v &&
      r.start === t.start &&
      (r.factor || 1) === t.factor &&
      (r.extra || 0) === t.extra
    )
      return error("Change a setting before saving a revision.");
    if (r.ids.some((id) => db.orders.some((o) => o.id === id && (o.completedAt || o.failure))))
      return error("This run already has recorded outcomes.");
    t.driverAtPublish = c.v.driver;
    t.version = (r.version || 1) + 1;
    t.lastEdit = t.updatedAt = new Date().toISOString();
    t.edits = [
      ...(r.edits || []),
      {
        at: t.updatedAt,
        version: r.version || 1,
        v: r.v,
        start: r.start,
        factor: r.factor || 1,
        extra: r.extra || 0,
      },
    ];
  }
  commit(
    () => Object.assign(r, t),
    r.pub ? "Revision saved · share the new sheet" : "Run updated",
    { focus: r.id },
  );
  sheet(r);
}
function dataInfo() {
  modal(
    "Local road network",
    "<p>The map, driving distances and travel times use the same offline road network. The depot is at " +
      escapeHtml(depot.addr) +
      ", " +
      escapeHtml(depot.sub) +
      ".</p><br>" +
      rows([
        ["Road segments", formatNumber(router.edges.length)],
        ["Mapped places", router.network.suburbs.length + " suburbs"],
        ["Clock", "Depot local time"],
        ["Road snapshot", router.network.origin ? "16 Dec 2026" : "12 Dec 2026"],
      ]) +
      "<h3>Travel time</h3><p>Routes favour shorter driving times using road type, speed tags, turns and signal allowances. Each leg rounds up to a minute. Distances include the return trip. Dashed lines show the way back.</p><br>" +
      "<h3>Arrival vs departure</h3><p>ETA is physical arrival at the mapped road point. Early pickups wait until opening. Delivery windows are preferences. Service and waiting time delay all later arrivals. Change the departure or add a buffer in each run sheet.</p><br>" +
      info(
        "Planning estimates only. No live traffic, GPS or closures. General vehicle routing does not verify heavy vehicle access, dimensions, weight or all turn restrictions. Check receiving entrances and truck suitability separately.",
        "amber",
      ) +
      '<br><p class="small">Map &amp; routing data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> via ' +
      (router.network.origin
        ? '<a href="https://download.geofabrik.de/" target="_blank" rel="noopener">Geofabrik</a>'
        : "BBBike") +
      ' . Derived database under <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>.</p><br>' +
      (live
        ? '<p class="small">G-NAF © Geoscape Australia licensed by the Commonwealth of Australia under the Open G-NAF EULA. Verify delivery addresses against the customer booking.</p><br>'
        : "") +
      button("roadData", "Download", "Download road database", "compact"),
    button("close", "", "Done", "primary"),
  );
}
function roadExport() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    router.network.origin
      ? new Blob([JSON.stringify(router.network)], { type: "application/json" })
      : new Blob([bytes], { type: "application/gzip" }),
  );
  a.download = router.network.origin ? "Runwise-local-OSM-ODbL.json" : "Brisbane-OSM-ODbL.json.gz";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function depotEditor() {
  const site = live && !db.depot ? {} : depot;
  let canChange = !db.runs.some((r) => r.pub || r.lock);
  modal(
    live && !db.depot ? "Set up depot" : "Edit Depot",
    web
      ? ""
      : '<p>Start and end point for every run · depot local time</p><br><div class="formgrid">' +
          (live
            ? combo("company", "Company", db.company, "Search business or depot") +
              field("Dispatcher", inp("dispatcher", db.dispatcher, "Your name"))
            : "") +
          addressFields(site) +
          "</div><br>" +
          info(
            canChange
              ? "Updating the depot recalculates driving distances and ETAs for all drafts. Choose a suggestion. Local routes cover up to 34 km in each direction around a new depot."
              : "The current location is fixed for locked or published runs. Edit the depot on a planning day without locked or published runs.",
          ) +
          rows([
            ["Planning day", planningDay],
            ["Vehicles available", fleet.length - db.off.length],
            ["Consignments", db.orders.length],
          ]),
    canChange
      ? button("close", "", "Cancel") + button("setdepot", "Warehouse", "Save depot", "primary")
      : button("close", "", "Close", "primary"),
    "wide",
    "",
    "depot",
    {
      ...site,
      company: db.company,
      dispatcher: db.dispatcher,
      canChange,
      vehicles: fleet.length - db.off.length,
      count: db.orders.length,
    },
  );
  wireAddress(site, true);
  if (!canChange) all("#overlay input,#overlay select").forEach((e) => (e.disabled = true));
}
async function saveDepot() {
  const site = readAddress();
  const company = live ? val("company") : "",
    dispatcher = live ? val("dispatcher") : "";
  if (live && (!company || !dispatcher || company.length > 100 || dispatcher.length > 80))
    return error("Enter a company and dispatcher name.");
  let next = router;
  if (!site.addr || !site.sub || (!site.lat && !Object.hasOwn(router.zones, site.sub)))
    return error("Choose a suggested address.");
  const changing =
    live &&
    site.lat &&
    (!router.network.origin || site.lat !== depot.lat || site.lon !== depot.lon);
  if (changing && !db.orders.length) {
    const control = $("addr");
    if (control.busy) return;
    control.busy = true;
    $("locationStatus").textContent = "Preparing the local road map…";
    try {
      const network = await regionalData(site);
      if (control !== $("addr") || JSON.stringify(site) !== JSON.stringify(readAddress())) return;
      next = makeRouter(network);
    } catch (e) {
      if (control === $("addr")) error(e.message);
      return;
    } finally {
      control.busy = false;
    }
  }
  const p = next.locate(site);
  if (!p)
    return error(
      db.orders.length
        ? "Choose a depot on this day's map. Open an empty planning day to move to another region."
        : "Choose a suggested address near a mapped road.",
    );
  if (next.network.origin) site.origin = next.network.origin;
  const original = depot;
  let issue;
  try {
    setDepot({ ...site, ...p });
    issue = db.runs
      .map((r) => {
        let reason = check(r).errs[0];
        return reason ? runTitle(r) + " · " + reason : "";
      })
      .find(Boolean);
  } finally {
    setDepot(original);
  }
  if (issue) return error("Change conflicts with the current plan. " + issue);
  const regionChange = next !== router;
  if (regionChange) {
    useRouter(next);
    initMap();
  }
  commit(
    () => {
      if (live) Object.assign(db, { company, dispatcher });
      db.depot = { ...site, ...p };
    },
    "Depot changed. Road distances and ETAs updated.",
    { fit: true, regionChange },
  );
  if (live && !fleet.length) fleetManager("vehicles");
}

export {
  adjust,
  dataInfo,
  depotEditor,
  distance,
  driveLabel,
  roadExport,
  saveDepot,
  setTiming,
  sheet,
};
