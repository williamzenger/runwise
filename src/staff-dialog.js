import { field, inp, modal, button, choice, escapeHtml as h, val, $, error } from "./dom.js";
import { db } from "./model.js";
import { commit } from "./app.js";
import { apiFetch, portalRole } from "./request.js";
import { date, dates } from "./workspace.js";
import { formatTime } from "./utils.js";
import { driverInfo, driverRuns, renameDriver } from "./staff.js";

function log(day, name, aliases) {
  return (
    driverRuns(day, name, aliases)
      .map(
        (r) =>
          '<div class="step"><div><b>' +
          h(r.v + " · " + formatTime(r.start) + " · " + (r.pub ? "Published" : "Draft")) +
          "</b><p>" +
          h(r.ids.length + " jobs · " + r.ids.join(", ")) +
          "</p></div></div>",
      )
      .join("") || "<p>No runs assigned.</p>"
  );
}
export function staffDialog(id) {
  const name = db.drivers[id],
    { profile: p } = driverInfo(db, name);
  const days = [...new Set([date, ...dates])];
  const vehicle = db.vehicles.find((v) => (v.regular?.driver ?? v.driver) === name);
  modal(
    h(name),
    " <h3>Driver profile</h3><div class='formgrid'>" +
      field("Driver name", inp("driverName", name, "", "text", 'maxlength="80" required')) +
      field("Phone", inp("staffPhone", p.phone, "", "tel")) +
      (portalRole === "local"
        ? ""
        : field(
            "Driver login",
            '<select class="inp" id="driverAccount" disabled><option>Loading accounts…</option></select>',
          )) +
      field("Preferred area", inp("area", p.area, "Suburbs or region")) +
      field(
        "Licence class",
        choice("licence", ["C", "LR", "MR", "HR", "HC", "MC"], p.licence, "Not recorded"),
      ) +
      field("Licence expiry", inp("licenceExpiry", p.expiry, "", "date")) +
      field("Default vehicle", '<span class="inp">' + h(vehicle?.id || "Unassigned") + "</span>") +
      '</div><p>Change the default through Vehicles → Assign → Save as default.</p><div class="block"><h3>Run history</h3></div>' +
      field("View planning day", choice("staffDay", days, date)) +
      '<div id="staffLog">' +
      log(db, name, p.aliases) +
      "</div>",
    button("nav", "", "Drivers", "", "drivers") +
      button("saveStaffProfile", "", "Save profile", "primary", id),
    "wide",
  );
  const login = $("driverAccount");
  if (login)
    apiFetch("/api/team")
      .then((r) => r.json())
      .then((list) => {
        if (!login.isConnected) return;
        const drivers = list.filter((x) => x.role === "driver");
        login.innerHTML = choice(
          "",
          drivers.map((x) => [x.id, x.email]),
          p.driverAccount,
          "Unlinked",
        ).replace(/^<select[^>]*>|<\/select>$/g, "");
        login.disabled = false;
      })
      .catch(() => {
        login.innerHTML = "<option>Accounts unavailable</option>";
      });
  $("staffDay").onchange = async () => {
    const target = val("staffDay"),
      box = $("staffLog");
    box.textContent = "Loading…";
    try {
      const data =
        target === date ? db : (await (await apiFetch("/api/days/" + target)).json()).data;
      if (box.isConnected && target === val("staffDay")) box.innerHTML = log(data, name, p.aliases);
    } catch {
      box.textContent = "Could not load this day.";
    }
  };
}
export function saveStaff(id, show) {
  try {
    const old = db.drivers[id],
      name = val("driverName").replace(/\s+/g, " ");
    const profile = {
      ...driverInfo(db, old).profile,
      name,
      phone: val("staffPhone"),
      area: val("area"),
      licence: val("licence"),
      expiry: val("licenceExpiry"),
    };
    if ($("driverAccount") && !$("driverAccount").disabled) {
      profile.driverAccount = val("driverAccount") || undefined;
      if (
        profile.driverAccount &&
        db.staff?.some((p) => p.name !== old && p.driverAccount === profile.driverAccount)
      )
        throw Error("This login already belongs to another driver.");
    }
    const update = renameDriver(db, Number(id), profile);
    commit(update, "Driver profile saved");
    show();
  } catch (e) {
    error(e.message);
  }
}
