import { labelPdf } from "./labels.js";
import { switchDay } from "./workspace.js";
import { drivers, operations } from "./operations.js";
import { customer, remember } from "./customers.js";
import { unavailable, equipment } from "./roster.js";
import { runPdf } from "./print.js";
import { depot, vehicleById } from "./model.js";
import { planningDay } from "./utils.js";
import { live, setupComplete, date } from "./workspace.js";
import {
  calendar,
  openDay,
  guide,
  fleetManager,
  fleetImport,
  vehicleForm,
  saveVehicle,
  removeVehicle,
} from "./setup.js";
import { ui } from "./state.js";
import {
  $,
  action,
  all,
  button,
  choice,
  closeModal,
  closePop,
  el,
  empty,
  error,
  escapeHtml,
  field,
  icon,
  info,
  inp,
  menuItem,
  modal,
  note,
  ok,
  pop,
  rows,
  say,
  tag,
  val,
} from "./dom.js";
import {
  assigned,
  db,
  freightSummary,
  groups,
  orderById,
  replaceDay,
  runById,
  runTitle,
  seed,
  truck,
} from "./model.js";
import { calc, check, move, moveCheck, revisePublished } from "./runs.js";
import { formatNumber, formatTime, minutes, sum } from "./utils.js";
import { commit, navigate, render, resetUI, save } from "./app.js";
import { COLORS, fleet, defaultItem } from "./fleet.js";
import { plan, resequence } from "./planner.js";
import { fit, mapPaint, zoom } from "./map.js";
import {
  adjust,
  dataInfo,
  depotEditor,
  roadExport,
  saveDepot,
  setTiming,
  sheet,
} from "./timing.js";
import { nextConnote, detail, edit, filterDialog, itemRow, saveFreight } from "./freight.js";
import { download, importBox } from "./import.js";
import { freightRows } from "./freight.js";

function assign(ids) {
  ui.temp = ids;
  if (!ids.length) return say("Select freight first");
  let a = db.runs
    .filter((r) => !r.lock && (!r.pub || ids.every((i) => !assigned(i))))
    .map((r) => {
      const reason = moveCheck(ids, r.id),
        z = check(move(db.runs, ids, r.id).find((x) => x.id === r.id)),
        c = calc(r);
      return { r, reason, c, z };
    })
    .sort((a, b) => !!a.reason - !!b.reason || a.z.km - a.c.km - (b.z.km - b.c.km));
  modal(
    "Assign to run",
    '<div class="muted small">' +
      ids.length +
      (ids.length === 1 ? " consignment · " : " consignments · ") +
      sum(ids, (i) => orderById(i).plt) +
      " PLT · " +
      formatNumber(sum(ids, (i) => orderById(i).kg)) +
      " kg</div><br>" +
      a
        .map(
          ({ r, reason, c, z }) =>
            '<button class="option" ' +
            action("toTemp", r.id) +
            (reason ? " disabled" : "") +
            '><span class="truck" style="--c:' +
            r.color +
            '">' +
            icon("Truck", 20) +
            '</span><div class="grow"><b>' +
            runTitle(r) +
            (r.pub ? " · Published" : " · Draft") +
            " · " +
            escapeHtml(c.v.driver) +
            '</b><div class="small ' +
            (reason ? "red" : "muted") +
            '">' +
            (reason ||
              z.num +
                "/" +
                (z.max ?? "—") +
                (z.v.cap ? " PLT" : " m³") +
                " · " +
                formatNumber(z.km - c.km) +
                " extra km · return " +
                formatTime(z.now)) +
            "</div></div>" +
            icon("ChevronRight") +
            "</button>",
        )
        .join("") +
      (!a.length ? empty("No available runs", "Create a run to assign freight.") : "") +
      '<p class="small">Published runs keep existing visits in order. New stops go before the depot return. Confirm any delivery freight is on board and share the updated sheet.</p>',
    button("close", "", "Cancel") + button("createFor", "Plus", "New run", "primary"),
  );
}
function to(ids, id) {
  let reason = moveCheck(ids, id);
  if (reason) return say(reason);
  const target = runById(id);
  if (target?.pub) {
    const { next, revised } = revisePublished(ids, id);
    const result = calc(revised);
    commit(
      () => {
        db.runs = next;
      },
      runTitle(target) +
        " · v" +
        revised.version +
        " · Return " +
        formatTime(result.now) +
        ". Share the revised sheet with the driver.",
      { tab: "Published", focus: +id },
    );
    if (ui.page !== "dispatch") sheet(revised);
    return;
  }
  commit(
    () => (db.runs = move(db.runs, ids, id)),
    id ? "Assigned to " + runTitle(runById(id)) : "Freight unassigned",
    { fit: true, tab: "Draft" },
  );
}
function runForm(ids = []) {
  ui.temp = ids;
  let vs = fleet.filter(
    (v) =>
      !unavailable(db, v) &&
      !db.off.includes(v.id) &&
      db.runs.filter((r) => r.v === v.id).length < 3,
  );
  let opt = vs.map((v) => {
    let prev = db.runs.filter((r) => r.v === v.id),
      start = Math.max(420, ...prev.map((r) => calc(r).now + 20)),
      r = { v: v.id, start, ids },
      err = calc(r).errs[0];
    return { v, err, start };
  });
  opt.sort((a, b) => !!a.err - !!b.err || a.start - b.start);
  if (!opt.length) return say("No available vehicles for another run");
  modal(
    "New run",
    '<div class="column g16">' +
      field(
        "Vehicle and driver",
        choice(
          "vehicle",
          opt.map(({ v, err }) => [
            v.id,
            v.id +
              " · " +
              v.driver +
              " · " +
              truck(equipment(db, v)) +
              (v.tl ? " · Tail lift" : "") +
              (err ? " ⚠" : ""),
          ]),
        ),
      ) +
      field("Departure · depot time", inp("depart", formatTime(opt[0].start), "", "time")) +
      info(
        ids.length
          ? ids.length + " selected consignments will move to this run."
          : "Start with an empty run, then drag freight onto its card.",
      ) +
      '<div id="avail"></div></div>',
    ok("createrun", "Create run"),
  );
  function update() {
    let sel = opt.find((a) => a.v.id === val("vehicle"));
    $("depart").value = formatTime(sel.start);
    $("avail").innerHTML =
      "<p>" +
      sel.v.type +
      " · " +
      (sel.v.kg ? formatNumber(sel.v.kg) : "—") +
      " kg<br>Available from " +
      formatTime(sel.start) +
      "</p>";
  }
  $("vehicle").onchange = update;
  update();
}
function newRun() {
  if (!val("depart") || minutes(val("depart")) < 360)
    return error("Choose a departure from 06:00 onwards.");
  let r = {
    v: val("vehicle"),
    start: minutes(val("depart")),
    ids: ui.temp,
    id: db.serial + 1,
    color: COLORS[db.serial % COLORS.length],
  };
  let runs = [...move(db.runs, ui.temp, 0), r];
  let e = runs.flatMap((a) => check(a, runs).errs)[0];
  if (e) return error(e);
  commit(
    () => {
      db.serial++;
      db.runs = runs;
    },
    "New draft run created",
    { page: "dispatch", tab: "Draft" },
  );
  el('[data-run="' + r.id + '"]')?.scrollIntoView({ block: "nearest" });
}
function planningDialog(ids) {
  ui.planning = plan(ids);
  let { runs, added, miss, before } = ui.planning,
    changed = runs.filter((r) => r.ids.join() !== runById(r.id)?.ids.join());
  modal(
    "Review optimisation",
    info(
      "Planning uses local roads, equipment, capacity and time windows. No live traffic or truck-specific navigation.",
    ) +
      rows([
        ["New assignments", added.length + " of " + ids.length],
        ["New runs", runs.length - before.length],
        ["Distance incl. new work", (sum(runs, (r) => calc(r).metres) / 1000).toFixed(1) + " km"],
      ]) +
      '<div class="block"><h3>Proposed changes</h3></div>' +
      (changed
        .map((r) => {
          let c = calc(r);
          return (
            '<div class="option column"><div class="between"><b class="row"><span class="dot" style="color:' +
            r.color +
            '"></span>' +
            r.v +
            " · " +
            escapeHtml(c.v.driver) +
            "</b>" +
            tag(c.num + " / " + (c.max ?? "—") + (c.v.cap ? " PLT" : " m³"), "blue") +
            "</div>" +
            note(r) +
            '<p class="small">' +
            c.stops.map((g) => g[0].sub).join(" → ") +
            "</p>" +
            (c.warn.length ? '<small class="red">' + c.warn.join("<br>") + "</small>" : "") +
            "</div>"
          );
        })
        .join("") || "<p>No feasible improvement found.</p>") +
      (miss.length
        ? info(
            "Needs manual review · no compatible slot found for " +
              miss.map((o) => o.id).join(", "),
            "amber",
          )
        : ""),
    button("close", "", "Cancel") +
      (changed.length ? button("plan", "Check", "Apply to drafts", "primary") : ""),
    "wide",
  );
}
function review() {
  let a = db.runs.filter((r) => !r.pub && r.ids.length);
  modal(
    "Review & publish",
    "<p>Published stops stay in order. You can append unassigned jobs. Print or export each run sheet for the driver. No messages are sent.</p><br>" +
      a
        .map((r) => {
          let c = check(r);
          return (
            '<label class="option row">' +
            '<input type="checkbox" data-pub="' +
            r.id +
            '" ' +
            (c.errs.length ? "disabled" : "checked") +
            '><div class="grow"><div class="row"><span class="dot" style="color:' +
            r.color +
            '"></span><b>' +
            runTitle(r) +
            (r.pub ? " · Published" : " · Draft") +
            " · " +
            escapeHtml(c.v.driver) +
            "</b></div>" +
            note(r) +
            (c.warn.length
              ? '<div class="small" style="color:#995405">' + c.warn.join("<br>") + "</div>"
              : "") +
            (c.errs.length ? '<div class="red small">' + c.errs.join(", ") + "</div>" : "") +
            "</div>" +
            button("sheet", "", "View", "compact", r.id) +
            "</label>"
          );
        })
        .join("") +
      info(
        db.orders.filter((o) => !o.cancelled && !assigned(o.id)).length +
          " unassigned consignments will remain on the board.",
      ),
    ok("publish", "Publish runs", "", "Send"),
    "wide",
  );
}
function fleetDialog(t) {
  let drivers = t === "drivers";
  modal(
    drivers ? "Drivers" : "Vehicles",
    info("Default driver pairings · Vehicles with a tail lift also carry a pallet jack.") +
      "<br>" +
      fleet
        .map(
          (v) =>
            '<div class="option row"><span class="truck" style="--c:#2864ea">' +
            icon(drivers ? "UserRound" : "Truck", 20) +
            '</span><div class="grow"><b>' +
            (drivers ? v.driver : v.id) +
            " · " +
            (drivers ? v.id : v.type) +
            '</b><div class="small muted">' +
            (drivers ? v.type : truck(equipment(db, v)) + " · " + formatNumber(v.kg) + " kg") +
            (v.tl ? " · Tail lift" : "") +
            "</div></div>" +
            (db.runs.some((r) => r.v === v.id)
              ? tag("Allocated", "blue")
              : button(
                  "off",
                  "",
                  db.off.includes(v.id) ? "Offline" : "Available",
                  "compact",
                  v.id,
                )) +
            "</div>",
        )
        .join(""),
    button("close", "", "Done", "primary"),
    "drawer",
  );
}
function focus(id) {
  ui.focusRun = +id;
  if (+id) ui.runTab = runById(id).pub ? "Published" : "Draft";
  fit();
  render(true);
  if (id) el('[data-run="' + id + '"]')?.scrollIntoView({ block: "nearest" });
}
function go(a, id, t) {
  const o = orderById(id),
    r = runById(id);
  ui.lastAction = a;
  if (live) {
    const fleetNavigation = a === "nav" && ["vehicles", "drivers", "trailers"].includes(id);
    if (a === "close" || a === "publish" || (a === "nav" && !fleetNavigation)) ui.guiding = false;
    if (["reset", "resetNow"].includes(a)) return;
    if (
      !db.depot &&
      [
        "vehicleForm",
        "fleetImport",
        "fleetSetup",
        "new",
        "import",
        "optimise",
        "newrun",
        "assign",
        "createFor",
      ].includes(a)
    )
      return depotEditor();
    if (["optimise", "newrun", "assign", "createFor"].includes(a) && !fleet.length)
      return vehicleForm();
    if (a === "optimise" && !db.orders.length && !setupComplete) return guide();
    if (a === "nav" && !db.depot && ["drivers", "trailers", "customers", "pda"].includes(id))
      return depotEditor();
    if (operations(a, id)) return;
    if (a === "nav" && id === "calendar") return calendar();
    if (a === "nav" && ["vehicles", "drivers"].includes(id))
      return db.depot ? fleetManager(id) : depotEditor();
    if (a === "guide") return guide();
    if (a === "day") return openDay(id);
    if (a === "fleetImport" || a === "driverImport")
      return fleetImport(a === "driverImport" ? drivers : null);
    if (a === "fleetSetup") return fleetManager("vehicles");
    if (a === "vehicleForm") return vehicleForm(id);
    if (a === "saveVehicle") return saveVehicle();
    if (a === "removeVehicle" || a === "confirmVehicle")
      return removeVehicle(id, a === "confirmVehicle");
  }
  switch (a) {
    case "print": {
      if (!r?.pub) return;
      const report = calc(r);
      return runPdf({
        ...report,
        stops: report.stops.map((group) =>
          group.map((job) => ({ ...job, siteInstructions: customer(job)?.preference })),
        ),
        title: runTitle(r) + " · v" + (r.version || 1),
        driver: [vehicleById(r.v).driver, vehicleById(r.v).rego, vehicleById(r.v).trailer]
          .filter(Boolean)
          .join(" · "),
        day: planningDay,
        base: depot.sub + " depot",
        start: r.start,
      })
        .then((data) => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
          a.download =
            "Runwise-" + date + "-" + r.v + "-" + r.id + "-v" + (r.version || 1) + ".pdf";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        })
        .catch(() => say("PDF could not be generated. Please retry."));
    }
    case "nav":
      if (["drivers", "vehicles"].includes(id)) fleetDialog(id);
      else navigate(id);
      break;
    case "off":
      commit(
        () => (db.off = db.off.includes(id) ? db.off.filter((v) => v !== id) : db.off.concat(id)),
        "Availability updated",
      );
      if (live) fleetManager("vehicles");
      else fleetDialog("vehicles");
      break;
    case "depot":
      depotEditor();
      break;
    case "setdepot":
      saveDepot();
      break;
    case "undo":
      if (ui.hist.length) {
        replaceDay(ui.hist.pop());
        resetUI();
        render();
        save();
        say("Last change undone");
      }
      break;
    case "close":
      closeModal();
      break;
    case "tab":
      if (ui.page === "dispatch") {
        ui.runTab = id;
        ui.focusRun = 0;
        fit();
      } else {
        ui.picked.clear();
        ui.tab = id;
        ui.pg = 0;
      }
      render();
      break;
    case "fold":
      ui.collapsed.has(id) ? ui.collapsed.delete(id) : ui.collapsed.add(id);
      render(true);
      break;
    case "taskType":
      if (id === "Both") delete ui.filter.kind;
      else ui.filter.kind = id;
      ui.pg = 0;
      ui.picked.clear();
      render();
      break;
    case "filters":
      filterDialog();
      break;
    case "apply":
      ui.filter = {};
      if (val("suburb")) ui.filter.sub = val("suburb");
      if ($("kind") && val("kind")) ui.filter.kind = val("kind");
      for (let k of ["tl", "pj", "ov", "win"]) if ($(k).checked) ui.filter[k] = true;
      ui.pg = 0;
      closeModal();
      ui.picked.clear();
      render();
      break;
    case "clear":
      ui.q = "";
      ui.tab = "All";
      ui.filter = {};
      ui.picked.clear();
      ui.pg = 0;
      closeModal();
      render();
      break;
    case "sort":
      ui.dir = ui.sort === id ? -ui.dir : 1;
      ui.sort = id;
      ui.pg = 0;
      render();
      break;
    case "prev":
      ui.pg--;
      render();
      break;
    case "next":
      ui.pg++;
      render();
      break;
    case "detail":
      detail(o);
      break;
    case "new":
      edit();
      break;
    case "edit":
      edit(o);
      break;
    case "additem":
      $("items").insertAdjacentHTML("beforeend", itemRow(defaultItem()));
      break;
    case "delitem":
      t.closest(".itemrow").remove();
      break;
    case "saveUnassigned":
      saveFreight(true);
      break;
    case "savefreight":
      saveFreight();
      break;
    case "duplicateJob":
      return edit(o, null, { type: "Copy", id, day: date });
    case "labels":
      t.disabled = true;
      return labelPdf(o,date,{company:db.company,depot,preference:customer(o)?.preference})
        .then((bytes) => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          link.download = "Runwise-" + id + "-labels.pdf";
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        })
        .catch((e) => say(e.message))
        .finally(() => {
          t.disabled = false;
        });
    case "cancelJob":
      return modal(
        "Cancel " + id + "?",
        field("Reason", inp("cancelReason")) +
          info("The connote stays in Freight and is removed from any unlocked draft."),
        ok("cancelConfirm", "Cancel job", id),
      );
    case "cancelConfirm": {
      const reason = val("cancelReason"),
        run = assigned(id);
      if (!reason || run?.lock || run?.pub)
        return error("Enter a reason for an unlocked, unpublished job.");
      return commit(
        () => {
          o.cancelled = reason;
          if (run) run.ids = run.ids.filter((i) => i !== id);
        },
        "Job cancelled",
        { fit: true },
      );
    }
    case "retryJob":
      return modal(
        "Rebook " + id,
        field("New planning day", inp("retryDay", date, "", "date", 'min="' + date + '"')) +
          info(
            "Review the new booking and time window before saving. The original failed attempt stays on its run.",
          ),
        ok("retryConfirm", "Review booking", id),
      );
    case "retryConfirm": {
      const target = val("retryDay");
      if (!target || target < date) return error("Choose this planning day or later.");
      if (target !== date) return switchDay(target, { from: date, retry: id });
      return edit({ ...o, start: "", end: "" }, null, { type: "Rebook", id, day: date });
    }
    case "addJobs": {
      const jobs = db.orders.filter((o) => !o.cancelled && !assigned(o.id));
      return modal(
        "Add jobs · " + runTitle(r),
        info(
          "New stops go before the return to depot. Confirm delivery freight is on board. Send the revised sheet to your driver.",
        ) +
          "<br>" +
          (jobs
            .map((o) => {
              const reason = moveCheck([o.id], r.id);
              return (
                '<label class="option"><input type="checkbox" data-extra="' +
                o.id +
                '" ' +
                (reason ? "disabled" : "") +
                "><span><b>" +
                escapeHtml(o.id + " · " + o.kind + " · " + o.name) +
                "</b><br>" +
                escapeHtml(o.sub + " · " + freightSummary(o)) +
                (reason ? '<br><span class="red">' + escapeHtml(reason) + "</span>" : "") +
                "</span></label>"
              );
            })
            .join("") || "<p>No unassigned jobs. Create a new consignment first.</p>"),
        button("close", "", "Cancel") +
          button("newForRun", "Plus", "New consignment", jobs.length ? "" : "primary", id) +
          (jobs.length ? button("appendJobs", "Plus", "Add selected", "primary", id) : ""),
      );
    }
    case "newForRun":
      return edit(null, r);
    case "appendJobs": {
      const ids = all("[data-extra]:checked").map((p) => p.dataset.extra);
      const reason = moveCheck(ids, id);
      if (reason) return error(reason);
      return to(ids, +id);
    }
    case "assign":
      assign(id ? [id] : [...ui.picked]);
      break;
    case "remove":
      to([id], 0);
      break;
    case "to":
      to([...ui.picked], +id);
      break;
    case "toTemp":
      to(ui.temp, +id);
      break;
    case "newrun":
      runForm([...ui.picked]);
      break;
    case "createFor":
      runForm(ui.temp);
      break;
    case "createrun":
      newRun();
      break;
    case "focus":
      focus(ui.focusRun === +id ? 0 : +id);
      break;
    case "showrun":
      closeModal();
      if (ui.page !== "dispatch") navigate("dispatch");
      ui.mobile = "runs";
      focus(id);
      break;
    case "runmenu":
      pop(
        t,
        menuItem("sheet", "ClipboardList", "Run sheet", id) +
          (r.lock ? "" : menuItem("adjust", "Pencil", "Edit run", id)) +
          (r.pub
            ? ""
            : menuItem(
                "lock",
                r.lock ? "LockOpen" : "Lock",
                r.lock ? "Unlock draft" : "Lock draft",
                id,
              ) +
              (r.lock
                ? ""
                : menuItem("reorder", "Route", "Optimise sequence", id) +
                  menuItem("dropRun", "Trash2", "Remove run", id, "danger"))),
      );
      break;
    case "reorder": {
      let opt = resequence(r);
      if (check(opt).errs.length || opt.ids.join() === r.ids.join())
        return say("No better sequence found");
      commit(() => (r.ids = opt.ids), "Stops reordered", { focus: r.id });
      break;
    }
    case "lock":
      commit(() => (r.lock = !r.lock), r.lock ? "Run unlocked" : "Run locked");
      break;
    case "dropRun":
      modal(
        "Remove " + runTitle(r) + "?",
        "<p>" + r.ids.length + " consignments will return to Unassigned.</p>",
        ok("dropYes", "Remove run", r.id),
      );
      break;
    case "dropYes":
      commit(() => (db.runs = db.runs.filter((x) => x !== r)), "Draft removed", { fit: true });
      break;
    case "stop":
    case "mapstop": {
      const b = assigned(id);
      if (!b) return detail(o);
      const g = calc(b).stops.find((g) => g.includes(o));
      if (g.length === 1) return detail(o);
      modal(
        escapeHtml(o.name),
        "<p>" +
          escapeHtml(o.addr) +
          ", " +
          o.sub +
          " · ETA " +
          formatTime(calc(b).stops.find((s) => s.includes(o)).eta) +
          "</p><br>" +
          g
            .map(
              (x) =>
                '<button class="option between" ' +
                action("detail", x.id) +
                ">" +
                x.id +
                " · " +
                freightSummary(x) +
                icon("ChevronRight") +
                "</button>",
            )
            .join(""),
        button("sheet", "ClipboardList", "Run sheet", "primary", b.id),
      );
      break;
    }
    case "sheet":
      sheet(r);
      break;
    case "adjust":
      adjust(r);
      break;
    case "setTiming":
      setTiming(r);
      break;
    case "dataInfo":
      dataInfo();
      break;
    case "roadData":
      roadExport();
      break;
    case "up":
    case "down": {
      let z = assigned(id),
        g = groups(z.ids),
        i = g.findIndex((p) => p.includes(o)),
        j = i + (a === "up" ? -1 : 1);
      [g[i], g[j]] = [g[j], g[i]];
      let ids = g.flat().map((b) => b.id),
        reason = check({ ...z, ids }).errs[0];
      if (reason) return error(reason);
      commit(() => (z.ids = ids), "Stop order updated");
      sheet(z);
      break;
    }
    case "optimise":
      planningDialog(
        ui.picked.size
          ? [...ui.picked]
          : db.orders.filter((o) => !o.cancelled && !assigned(o.id)).map((o) => o.id),
      );
      break;
    case "plan":
      commit(
        () => {
          db.runs = ui.planning.runs;
          db.serial = ui.planning.serial;
        },
        "Draft plan updated",
        { page: "dispatch", fit: true, tab: "Draft" },
      );
      break;
    case "review":
      review();
      break;
    case "publish": {
      let runs = all("[data-pub]:checked").map((x) => runById(x.dataset.pub));
      if (!runs.length) return error("Select a run to publish.");
      if (runs.some((r) => check(r).errs.length))
        return error("Resolve run conflicts before publishing.");
      commit(
        () =>
          runs.forEach((r) => {
            r.pub = true;
            r.driverAtPublish = vehicleById(r.v).driver;
            r.lock = false;
            r.version = 1;
            r.publishedAt = new Date().toISOString();
          }),
        runs.length + " run sheets published",
        { fit: true, tab: "Published" },
      );
      if (live) sheet(runs[0]);
      break;
    }
    case "big": {
      let x = el(".board").classList.toggle("big");
      t.innerHTML = icon(x ? "Minimize2" : "Maximize2");
      t.title = x ? "Restore map" : "Expand map";
      mapPaint();
      break;
    }
    case "layers":
      pop(
        t,
        menuItem("focus", "Layers", "All runs", 0) +
          db.runs.map((r) => menuItem("focus", "Truck", runTitle(r), r.id)).join(""),
      );
      break;
    case "fit":
      fit();
      mapPaint();
      break;
    case "in":
      zoom(1.25);
      break;
    case "out":
      zoom(0.8);
      break;
    case "mobile":
      ui.mobile = id;
      render(true);
      break;
    case "export":
      download(freightRows(), "Freight");
      break;
    case "csvsheet":
      download(calc(r).stops.flat(), date + "-" + r.v + "-Run-" + id, r);
      break;
    case "import":
      importBox();
      break;
    case "template":
      download(
        live
          ? []
          : seed()
              .orders.slice(0, 3)
              .map((o, i) => ({ ...o, id: "EX000" + (i + 1) })),
        "Template",
      );
      break;
    case "file":
      $("filepick").click();
      break;
    case "doimport":
      commit(
        () => {
          ui.pending.forEach((o) => remember(o));
          db.orders.unshift(...ui.pending);
          while (orderById(nextConnote())) db.next++;
        },
        ui.pending.length + " consignments imported",
        { page: "freight" },
      );
      break;
  }
}
let carrying = null;
function release() {
  document.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
  $("floatjob")?.remove();
  document.body.classList.remove("carrying");
  carrying = null;
}
function hoverRun(e) {
  return document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-run]");
}
function bindActions() {
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-go]");
    closePop();
    if (e.target.classList.contains("shade")) return closeModal();
    if (!t || e.target.matches("input,select,textarea")) return;
    go(t.dataset.go, t.dataset.id || "", t);
  });
  document.addEventListener("change", (e) => {
    let p = e.target;
    if (p.matches?.("#items .itemrow select")) {
      const inputs = all("input", p.closest(".itemrow"));
      const item = defaultItem(p.value);
      ["kg", "l", "w", "h"].forEach((key, i) => (inputs[i + 1].value = item[key]));
      return;
    }
    if (!p.hasAttribute("data-pick")) return;
    let ids =
      p.id === "allPick"
        ? all("#root [data-pick]:not(#allPick):not(:disabled)").map((x) => x.dataset.pick)
        : [p.dataset.pick];
    ids.forEach((id) => (p.checked ? ui.picked.add(id) : ui.picked.delete(id)));
    render(true);
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "search" && !e.isComposing) {
      let n = e.target.selectionStart;
      ui.q = e.target.value;
      ui.pg = 0;
      ui.picked.clear();
      render(true);
      $("search").focus();
      $("search").setSelectionRange(n, n);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (carrying) {
        release();
        return;
      }
      if ($("menu").innerHTML) closePop();
      else if ($("overlay").innerHTML) closeModal();
      else if (ui.page === "dispatch") focus(0);
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "k" && !$("overlay").innerHTML) {
      e.preventDefault();
      $("search").focus();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    let job = e.target.closest("[data-drag]");
    if (!job || e.target.closest("input,button") || e.button !== 0 || e.pointerType === "touch")
      return;
    carrying = { id: job.dataset.drag, x: e.clientX, y: e.clientY, job };
  });
  document.addEventListener("pointermove", (e) => {
    if (!carrying) return;
    let { x, y, job, id } = carrying;
    if (!carrying.active) {
      if (Math.hypot(x - e.clientX, y - e.clientY) < 5) return;
      job.setPointerCapture(e.pointerId);
      carrying.active = true;
      let ids = ui.picked.has(id) ? [...ui.picked] : [id];
      carrying.ids = ids;
      let f = document.createElement("div");
      f.id = "floatjob";
      f.textContent = ids.length === 1 ? orderById(id).name : ids.length + " consignments";
      document.body.append(f);
      document.body.classList.add("carrying");
    }
    let f = $("floatjob");
    f.style.top = e.clientY + 13 + "px";
    f.style.left = Math.min(innerWidth - 175, e.clientX + 8) + "px";
    document.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
    let r = hoverRun(e);
    if (r) {
      const reason = moveCheck(carrying.ids, +r.dataset.run);
      r.classList.add("over");
      r.dataset.drop = reason ? "blocked" : "ready";
      f.textContent = reason || "Add to " + runTitle(runById(r.dataset.run));
    } else
      f.textContent =
        carrying.ids.length === 1 ? orderById(id).name : carrying.ids.length + " consignments";
    let area = el(".cards"),
      rect = area?.getBoundingClientRect();
    if (
      rect &&
      e.clientX >= rect.left &&
      e.clientY <= rect.bottom + 20 &&
      e.clientY >= rect.top - 20
    ) {
      if (e.clientY > rect.bottom - 32) area.scrollTop += 15;
      if (e.clientY < rect.top + 30) area.scrollTop -= 15;
    }
  });
  document.addEventListener("pointerup", (e) => {
    if (!carrying) return;
    let { active, ids } = carrying;
    release();
    if (!active) return;
    let r = hoverRun(e);
    function cancelClick(x) {
      x.preventDefault();
      x.stopImmediatePropagation();
    }
    document.addEventListener("click", cancelClick, true);
    setTimeout(() => document.removeEventListener("click", cancelClick, true), 80);
    if (r) to(ids, +r.dataset.run);
  });
  document.addEventListener("pointercancel", release);
  window.addEventListener("blur", release);
}

export { bindActions };
