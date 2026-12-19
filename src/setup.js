import { web } from "./view.js";
import { ensureRoster, equipment } from "./roster.js";
import { all } from "./dom.js";
import {
  vehicleTypes,
  limits,
  pairing,
  fleetColumns,
  fleetTemplate,
  previewFleet,
  driverColumns,
  previewDrivers,
} from "./fleet-import.js";
import { db, vehicleById, runById } from "./model.js";
import { live, setupComplete, date, dates, switchDay, today } from "./workspace.js";
import {
  $,
  button,
  choice,
  error,
  field,
  icon,
  info,
  inp,
  modal,
  ok,
  val,
  escapeHtml,
  mark,
  tag,
  closeModal,
} from "./dom.js";
import { commit } from "./app.js";
import { ui } from "./state.js";

function steps() {
  return [
    [!!db.depot, "Set up depot", "Choose your departure and return point.", "depot"],
    [
      !!db.vehicles?.some((v) => v.driver && (v.type !== "Prime mover" || v.trailer)),
      "Add vehicle & driver",
      "Assign a driver in Vehicles or import a fleet CSV.",
      "fleetSetup",
    ],
    [
      db.orders.some((o) => !o.cancelled),
      "Add freight",
      "Create a consignment or import a manifest.",
      "new",
    ],
    [
      db.runs.some((r) => r.ids.length),
      "Plan a run",
      "Review the suggested route and apply it to drafts.",
      "optimise",
    ],
    [
      db.runs.some((r) => r.pub),
      "Publish run sheet",
      "Check arrival times and release the sheet for print or CSV.",
      "review",
    ],
  ];
}
export function nextStep() {
  const list = steps(),
    n = list.findIndex((row) => !row[0]);
  return {
    label: n < 0 ? "Dispatch guide" : "Setup · " + list.filter((row) => row[0]).length + "/5",
    n,
    list,
  };
}
export function guide() {
  ui.guiding = true;
  const { n, list } = nextStep();
  const complete = n < 0;
  const first = db.runs.find((r) => r.pub);
  modal(
    complete ? "First dispatch complete" : "Your first dispatch",
    web
      ? ""
      : '<div class="welcome"><div class="row">' +
          icon("Route", 24) +
          "<strong>" +
          (complete ? "Run sheet ready" : "Welcome to Runwise") +
          "</strong></div><p>" +
          (complete
            ? "Print your published run sheet or export it to share with the driver."
            : "Start with your own data. Your work stays on this computer.") +
          "</p></div>" +
          list
            .map(
              ([done, title, description], i) =>
                '<div class="step ' +
                (done ? "done" : i === n ? "current" : "") +
                '"><span>' +
                (done ? icon("Check", 16) : i + 1) +
                "</span><div><b>" +
                title +
                "</b><p>" +
                description +
                "</p></div></div>",
            )
            .join(""),
    (n === 2 ? button("import", "Upload", "Import") : "") +
      (complete
        ? button("sheet", "FileText", "View sheet", "primary", first.id)
        : button(list[n][3], "ArrowRight", list[n][1], "primary")),
    "",
    "",
    "guide",
  );
}
export function calendar() {
  modal(
    "Planning days",
    field("Planning date", inp("planningDate", date, "", "date")) +
      "<br>" +
      info(
        "A new date starts with your saved depot and vehicle assignments. Freight, runs and vehicle availability are separate for each day.",
      ) +
      "<br>" +
      (dates.length ? "<h3>Saved days</h3>" : "") +
      dates
        .map((d) => button("day", "CalendarDays", d, "compact " + (d === date ? "blue" : ""), d))
        .join(" "),
    button("day", "", "Today", "", today) + button("day", "ArrowRight", "Open date", "primary"),
  );
}
export function openDay(id) {
  const target = id || val("planningDate");
  if (!/^\d{4}-\d\d-\d\d$/.test(target)) return error("Select a valid date.");
  if (target === date) return closeModal();
  switchDay(target);
}
function allocated(id) {
  return db.runs.some((r) => r.v === id);
}
export function fleetManager(kind) {
  const drivers = kind === "drivers",
    setup = !setupComplete && !db.orders.length && !!db.depot;
  const has = db.vehicles.length > 0;
  modal(
    setup ? "Step 2 of 5 · Vehicles & drivers" : drivers ? "Drivers" : "Vehicles",
    web
      ? ""
      : info("Use Assign to select a driver and, for prime movers, a trailer.") +
          (!has
            ? '<div class="empty"><h3>Build your fleet</h3><p>Start with one vehicle and driver. You can add more any time.</p></div>'
            : "") +
          db.vehicles
            .map((v) => equipment(db, v))
            .map(
              (v) =>
                '<div class="step"><div class="grow"><b>' +
                escapeHtml(drivers ? v.driver : v.id) +
                "</b><p>" +
                escapeHtml(v.driver || "Unassigned") +
                " · " +
                v.type +
                "</p><p>" +
                [
                  escapeHtml(v.rego),
                  v.service && "Service " + escapeHtml(v.service),
                  v.odometer != null && v.odometer + " km",
                  escapeHtml(v.trailer),
                  escapeHtml(
                    v.prestart?.condition || (v.defect ? "Defect • offline" : "Pre-start pending"),
                  ),
                  escapeHtml(v.prestart?.notes),
                  v.cap && v.cap + " PLT",
                  v.tl && "Tail lift",
                  v.kg && v.kg + " kg",
                  v.cube && v.cube + " m³",
                  limits.some((k) => !v[k]) && "Some limits unset",
                ]
                  .filter(Boolean)
                  .join(" · ") +
                "</p></div>" +
                (db.runs.some((r) => r.v === v.id && (r.pub || r.lock))
                  ? ""
                  : button("pair", "", "Assign", "compact", v.id)) +
                button("profile", "", "Profile", "compact", v.id) +
                (v.defect
                  ? tag("Offline", "red")
                  : allocated(v.id)
                    ? tag("Allocated", "blue")
                    : button(
                        "off",
                        "",
                        db.off.includes(v.id) ? "Offline" : "Available",
                        "compact",
                        v.id,
                      ) + button("vehicleForm", "Pencil", "Edit", "compact", v.id)) +
                "</div>",
            )
            .join(""),
    button("nav", "", "Drivers", "compact", "drivers") +
      button("nav", "", "Trailers", "compact", "trailers") +
      button("fleetImport", "Upload", "Import CSV") +
      button("vehicleForm", "Plus", "Add vehicle", has ? "" : "primary") +
      (setup && db.vehicles.some((v) => v.driver && (v.type !== "Prime mover" || v.trailer))
        ? button("new", "ArrowRight", "Next · Add freight", "primary")
        : has
          ? button("close", "", "Done", "primary")
          : ""),
    "wide",
    "",
    "vehicles",
  );
}
export function vehicleForm(id) {
  const v = vehicleById(id) || {};
  if (allocated(id)) return;
  ui.vehicleId = v.id;
  const cap = v.cap || 14;
  modal(
    v.id ? "Vehicle profile" : "Add vehicle",
    '<div class="formgrid">' +
      field("Vehicle ID", inp("reg", v.id, "e.g. HR01", "text", v.id ? "disabled" : "")) +
      field("Rego", inp("rego", v.rego, "Licence plate")) +
      field("Rego expiry", inp("vehicleExpiry", v.expiry, "", "date")) +
      field("Next service due", inp("service", v.service, "", "date")) +
      field("Vehicle type", choice("vehicleType", vehicleTypes, v.type)) +
      '<label class="check"><input id="lift" type="checkbox" ' +
      mark(v.tl) +
      ">Tail lift & pallet jack</label>" +
      '<div id="palletGroup" class="spanAll"><label class="field" for="capacity">Pallet spaces</label><div class="spacePicker">' +
      [6, 8, 10, 12, 14, 16, 18, 20, 22]
        .map((n) => '<button type="button" data-cap="' + n + '">' + n + "</button>")
        .join("") +
      inp(
        "capacity",
        cap,
        "Other",
        "number",
        'min="1" max="500" step="1" aria-label="Custom pallet spaces"',
      ) +
      '</div><small class="muted">Choose a preset or enter a custom positive whole number.</small></div>' +
      '<details class="limits spanAll"><summary>Load limits & dimensions · Optional</summary><div class="formgrid">' +
      limits
        .map((k, i) =>
          field(
            fleetColumns[5 + i],
            inp(
              k === "kg" ? "payload" : k === "cube" ? "volume" : k,
              v[k] ?? "",
              "Add later",
              "number",
              'min="0" step="any"',
            ),
          ),
        )
        .join("") +
      "</div></details></div><br>" +
      info(
        "Add missing limits later in Vehicles → Edit. Runwise only checks the limits you enter. Verify the load before dispatch.",
      ),
    (v.id ? button("removeVehicle", "Trash2", "Remove", "danger", v.id) : "") +
      ok("saveVehicle", "Save vehicle"),
    "wide",
  );
  const input = $("capacity"),
    buttons = all("#palletGroup [data-cap]");
  const highlight = () =>
    buttons.forEach((b) => b.setAttribute("aria-pressed", b.dataset.cap === input.value));
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        input.value = b.dataset.cap;
        highlight();
      }),
  );
  input.oninput = highlight;
  const update = () => {
    const van = ["Large van", "Prime mover"].includes(val("vehicleType"));
    $("palletGroup").hidden = van;
    input.disabled = van;
    highlight();
  };
  $("vehicleType").onchange = () => {
    input.value = { "Prime mover + trailer": "22", "HR flatbed": "10" }[val("vehicleType")] || "14";
    update();
  };
  update();
}
export function saveVehicle() {
  let data;
  try {
    const type = val("vehicleType");
    const fields = [
      ui.vehicleId || val("reg"),
      vehicleById(ui.vehicleId)?.driver || "",
      type,
      ["Large van", "Prime mover"].includes(type) ? "" : val("capacity"),
      $("lift").checked ? "Yes" : "No",
      ...["payload", "volume", "lengthCm", "widthCm", "heightCm"].map((k) => {
        if ($(k).validity?.badInput) throw Error("Check the optional limits.");
        return val(k);
      }),
    ];
    data = pairing(
      fields,
      db.vehicles.filter((v) => v.id !== ui.vehicleId),
    );
  } catch (e) {
    return error(e.message);
  }
  commit(() => {
    data.rego = val("rego").toUpperCase();
    data.service = val("service");
    data.expiry = val("vehicleExpiry");
    if (data.type !== "Prime mover" && vehicleById(ui.vehicleId)?.type === "Prime mover")
      data.trailer = "";
    if (ui.vehicleId) Object.assign(vehicleById(ui.vehicleId), data);
    else db.vehicles.push(data);
  }, "Vehicle saved");
  fleetManager("vehicles");
}
export function fleetImport(afterDrivers) {
  const driversOnly = !!afterDrivers;
  let preview = [];
  modal(
    driversOnly ? "Import drivers" : "Import vehicles & drivers",
    (driversOnly
      ? "<p>One row per driver. Only Driver name is required. Use YYYY-MM-DD for expiry dates.</p>"
      : '<p>One row per vehicle. Use the first five columns in the template. Remove example rows before importing. Leave pallet spaces blank for vans and prime movers. Driver names are optional. Load limits are optional.</p><p class="small muted">' +
        vehicleTypes.join(" · ") +
        "</p><br>") +
      '<div class="row wrap"><button class="btn" id="pairTemplate">Download CSV template</button><input type="file" accept=".csv,text/csv" id="pairFile" aria-label="Choose fleet CSV"></div><div id="pairPreview" aria-live="polite"></div>',
    button("close", "", "Cancel") +
      '<button class="btn primary" id="pairConfirm" disabled>Confirm import</button>',
    "wide",
  );
  const file = $("pairFile"),
    confirm = $("pairConfirm"),
    previewBox = $("pairPreview");
  $("pairTemplate").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff", driversOnly ? driverColumns.join(",") : fleetTemplate], {
        type: "text/csv;charset=utf-8",
      }),
    );
    a.download = driversOnly ? "Runwise-Drivers.csv" : "Runwise-Fleet.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  file.onchange = async () => {
    const f = file.files[0];
    preview = [];
    confirm.disabled = true;
    previewBox.innerHTML = "";
    $("err").textContent = "";
    if (!f) return;
    try {
      if (f.size > 2e6) throw Error("Use a CSV file under 2 MB.");
      const text = await f.text();
      if (!file.isConnected || f !== file.files[0]) return;
      preview = driversOnly ? previewDrivers(text, db.drivers) : previewFleet(text, db.vehicles);
      const errors = preview.filter((r) => r.error).length;
      previewBox.innerHTML =
        "<br>" +
        info(
          preview.length +
            " rows · " +
            (errors
              ? errors + " errors. Fix the CSV and select it again."
              : "Review before confirming. Nothing has been added yet."),
          errors ? "amber" : "",
        ) +
        '<div class="scroll fleetPreview"><table><thead><tr>' +
        ["Row", "Check", ...(driversOnly ? driverColumns : fleetColumns)]
          .map((h) => "<th>" + h + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        preview
          .map(
            (r) =>
              "<tr><td>" +
              r.line +
              "</td><td>" +
              tag(escapeHtml(r.error || "Ready"), r.error ? "red" : "green") +
              "</td>" +
              r.fields.map((v) => "<td>" + escapeHtml(v || "—") + "</td>").join("") +
              "</tr>",
          )
          .join("") +
        "</tbody></table></div>";
      confirm.disabled = !!errors;
    } catch (e) {
      error(e.message);
    } finally {
      if (file.files[0] === f) file.value = "";
    }
  };
  confirm.onclick = () => {
    if (confirm.disabled || !preview.length || preview.some((r) => r.error)) return;
    confirm.disabled = true;
    if (driversOnly) {
      commit(() => {
        db.drivers.push(...preview.map((r) => r.profile.name));
        (db.staff ??= []).push(...preview.map((r) => r.profile));
      }, preview.length + " drivers added");
      return afterDrivers();
    }
    commit(() => {
      db.vehicles.push(...preview.map((r) => r.vehicle));
      ensureRoster(db);
    }, preview.length + " vehicles added");
    fleetManager("vehicles");
  };
}
export function removeVehicle(id, confirm) {
  if (!live || allocated(id)) return;
  if (!confirm)
    return modal(
      "Remove " + escapeHtml(id) + "?",
      "This removes its driver pairing from this day and future defaults. Existing saved days stay unchanged.",
      ok("confirmVehicle", "Remove", id),
    );
  commit(() => {
    db.vehicles.splice(db.vehicles.indexOf(vehicleById(id)), 1);
    db.off = db.off.filter((v) => v !== id);
  }, "Vehicle removed");
  fleetManager("vehicles");
}
