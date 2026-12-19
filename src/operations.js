import { siteImport } from "./site-import.js";
import { apiFetch, portalRole } from "./request.js";
import { staffDialog, saveStaff } from "./staff-dialog.js";
import { combo, addressFields, wireAddress, readAddress } from "./address.js";
import { router } from "./model.js";
import { web } from "./view.js";
import { db, vehicleById, orderById, assigned, runTitle } from "./model.js";
import { bodies, pair, assignPair } from "./roster.js";
import { weekdays, weekday, customer, remember, suggestedHours } from "./customers.js";
import {
  $,
  button as btn,
  field,
  inp,
  choice,
  error,
  escapeHtml as h,
  info,
  modal,
  ok,
  val,
  mark,
} from "./dom.js";
import { commit } from "./app.js";
import { date } from "./workspace.js";
import { fleetManager } from "./setup.js";

const receivingTime = (id, selected) => {
  const slots = Array.from(
    { length: 96 },
    (_, i) =>
      String(Math.floor(i / 4)).padStart(2, "0") + ":" + String((i % 4) * 15).padStart(2, "0"),
  );
  if (selected && !slots.includes(selected)) {
    slots.push(selected);
    slots.sort();
  }
  return choice(id, slots, selected, "Unset");
};
const row = (name, desc, actions) =>
  '<div class="step wrap"><div class="grow"><b>' +
  h(name) +
  "</b><p>" +
  h(desc) +
  "</p></div>" +
  actions +
  "</div>";
const compact = (action, label, id) => btn(action, "", label, "compact", id);
const locked = (id) => db.runs.some((r) => r.v === id && (r.pub || r.lock));
const back = () => btn("close", "", "Done");
export function drivers() {
  modal(
    "Drivers",
    web
      ? ""
      : compact("nav", "Vehicles", "vehicles") +
          db.drivers
            .map((d, i) => {
              const v = db.vehicles.find((v) => v.driver === d);
              return row(
                d,
                db.leave.includes(d) ? "On leave" : v?.id || "Available",
                compact("leave", db.leave.includes(d) ? "Return" : "On leave", i),
              );
            })
            .join(""),
    back() +
      (portalRole === "dispatcher" ? "" : btn("driverImport", "Upload", "Import CSV")) +
      btn("addDriver", "Plus", "Add driver", "primary"),
    "wide",
    "",
    "drivers",
  );
}
function trailers() {
  modal(
    "Semi-trailers",
    web
      ? ""
      : compact("nav", "Back to vehicles", "vehicles") +
          db.trailers
            .map((t) =>
              row(
                t.id + " · " + t.body,
                [
                  t.rego,
                  t.cap + " PLT",
                  db.vehicles.find((v) => v.trailer === t.id)?.id || "Unassigned",
                  t.off ? "Offline" : "Available",
                ]
                  .filter(Boolean)
                  .join(" · "),
                compact("trailerEdit", "Edit", t.id) +
                  compact("trailerStatus", t.off ? "Restore" : "Offline", t.id),
              ),
            )
            .join(""),
    back() + btn("trailerEdit", "Plus", "Add semi-trailer", "primary"),
    "wide",
    "",
    "trailers",
  );
}
function pda() {
  modal(
    "Driver operations",
    web
      ? ""
      : info(
          "Submit a pre-start or report a failed job. Entries save to this depot and planning day.",
        ) +
          db.vehicles
            .filter((v) => v.driver)
            .map(
              (v) =>
                row(
                  v.driver,
                  v.id +
                    " · " +
                    (v.prestart?.condition ||
                      (v.defect ? "Defect • offline" : "Pre-start pending")),
                  compact("pre", "Pre-start", v.id),
                ) +
                db.runs
                  .filter((r) => r.pub && r.v === v.id)
                  .flatMap((r) =>
                    r.ids.map((id) =>
                      row(
                        id,
                        orderById(id).name + " · " + runTitle(r),
                        compact("fail", "Report failure", id),
                      ),
                    ),
                  )
                  .join(""),
            )
            .join(""),
    back(),
    "wide",
    "",
    "pda",
  );
}
function clients() {
  modal(
    "Customers & feedback",
    web
      ? ""
      : info(
          "Closing times apply to this business and address every week. Review driver notes before setting a rule.",
        ) +
          (db.customers || [])
            .map((c, i) =>
              row(
                c.name,
                c.addr +
                  ", " +
                  c.sub +
                  " · " +
                  [
                    c.preference,
                    ...Object.entries(c.closing).map(([d, t]) => d + " before " + t),
                    c.reports.at(-1)?.comment,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                compact("client", "Preferences", c.key),
              ),
            )
            .join(""),
    back() +
      btn("siteImport", "Upload", "Import CSV") +
      btn("addSite", "Plus", "Add site", "primary"),
    "wide",
    "",
    "customers",
  );
}
const screens = { drivers, trailers, pda, customers: clients };
export function operations(a, id) {
  if (a === "nav" && Object.hasOwn(screens, id)) {
    screens[id]();
    return true;
  }
  const v = vehicleById(id),
    t = db.trailers?.find((t) => t.id === id),
    o = orderById(id);
  const done = (fn, msg, show) => {
    commit(fn, msg);
    show();
  };
  try {
    switch (a) {
      case "siteImport":
        siteImport((sites) =>
          done(
            () =>
              sites.forEach((s) =>
                remember(s, { confirmedProfile: true, preference: s.preference }),
              ),
            sites.length + " sites imported",
            clients,
          ),
        );
        break;
      case "showProof": {
        const url = "/api/proofs/" + date + "/" + encodeURIComponent(id);
        modal("Proof · " + h(id), '<div id="proofView">Loading proof…</div>', back());
        const box = $("proofView");
        apiFetch(url)
          .then(async (r) => {
            if (!r.ok) throw Error();
            const proof = await r.json();
            box.textContent = [
              proof.kind,
              proof.receiver,
              new Date(proof.at).toLocaleString(),
              proof.driver,
              proof.vehicle,
            ].join(" · ");
            for (const key of ["signature", "photo"])
              if (proof[key]) {
                const img = document.createElement("img");
                img.alt = key;
                img.src = proof[key];
                img.style.cssText =
                  "display:block;width:100%;margin-top:14px;border:1px solid #ddd";
                box.append(img);
              }
          })
          .catch(() => {
            box.textContent = "Proof unavailable. Check your connection and access.";
          });
        break;
      }
      case "staffProfile":
        staffDialog(id);
        break;
      case "saveStaffProfile":
        saveStaff(id, drivers);
        break;
      case "maintenance": {
        const asset = v;
        modal(
          "Maintenance · " + h(id),
          field("Rego expiry", inp("expires", asset.expiry, "", "date")) +
            field("Next service due", inp("dueDate", asset.service, "", "date")) +
            field("Repair or service notes", inp("repairNotes", asset.repairNotes)) +
            info(
              "Reminders appear from 30 days before the due date. Use Offline to take equipment out of service.",
            ),
          ok("saveMaintenance", "Save maintenance", id),
        );
        break;
      }
      case "saveMaintenance": {
        const changes = {
          expiry: val("expires"),
          service: val("dueDate"),
          repairNotes: val("repairNotes"),
        };
        done(
          () => {
            Object.assign(v, changes);
            (v.maintenance ??= []).push({ ...changes, day: date });
          },
          "Maintenance saved",
          () => fleetManager("vehicles"),
        );
        break;
      }
      case "profile": {
        modal(
          "Vehicle · " + h(id),
          info(
            h(
              [
                v.type,
                v.rego,
                v.driver,
                v.trailer,
                v.service && "Service " + v.service,
                v.expiry && "Rego expires " + v.expiry,
                v.repairNotes,
                v.defect ? "Defect • offline" : v.prestart?.condition || "Pre-start pending",
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          ) +
            (v.maintenance || [])
              .slice()
              .reverse()
              .map((m) => row(m.day, [m.service, m.repairNotes].filter(Boolean).join(" · "), ""))
              .join("") +
            "<br><h3>Pre-start history</h3>" +
            ((v.inspections || [])
              .slice()
              .reverse()
              .map((i) =>
                row(
                  i.day + " · " + i.driver,
                  [i.rego, i.km + " km", i.condition, i.notes].join(" · "),
                  "",
                ),
              )
              .join("") || "<p>No inspections yet.</p>"),
          back() +
            btn("maintenance", "", "Maintenance", "", id) +
            btn("pre", "Plus", "Pre-start", "primary", id),
        );
        break;
      }
      case "addDriver":
        modal("Add driver", field("Driver name", inp("staff")), ok("staffSave", "Save driver"));
        break;
      case "staffSave": {
        const d = val("staff");
        if (!d || d.length > 80 || db.drivers.some((s) => s.toLowerCase() === d.toLowerCase()))
          throw Error("Enter a unique driver name.");
        done(() => db.drivers.push(d), "Driver saved", drivers);
        break;
      }
      case "leave": {
        const d = db.drivers[id],
          x = db.vehicles.find((v) => v.driver === d);
        if (x && locked(x.id)) throw Error("Driver has a published or locked run.");
        done(
          () => {
            if (db.leave.includes(d)) db.leave = db.leave.filter((s) => s !== d);
            else {
              db.leave.push(d);
              if (x) assignPair(x, "", x.trailer || "", false);
            }
          },
          "Availability updated",
          drivers,
        );
        break;
      }
      case "trailerStatus":
      case "trailerEdit": {
        if (db.vehicles.some((w) => w.trailer === id && locked(w.id)))
          throw Error("Trailer allocated to a published or locked run.");
        if (a === "trailerStatus") {
          done(() => (t.off = !t.off), "Availability updated", trailers);
          break;
        }
        modal(
          "Semi-trailer",
          field("Trailer ID", inp("trId", id, "ST01", "text", id ? "disabled" : "")) +
            field("Rego", inp("trPlate", t?.rego)) +
            field("Rego expiry", inp("trExpiry", t?.expiry, "", "date")) +
            field("Next service due", inp("trService", t?.service, "", "date")) +
            field("Repair notes", inp("trRepair", t?.repairNotes)) +
            field("Body type", choice("body", bodies, t?.body)) +
            field("Pallet spaces", inp("trCap", t?.cap ?? 22, "", "number", 'min="1"')) +
            '<label class="check"><input type="checkbox" id="trLift" ' +
            mark(t?.tl) +
            ">Tail lift & pallet jack</label>",
          ok("trSave", "Save trailer", id),
        );
        break;
      }
      case "trSave": {
        const code = val("trId").toUpperCase(),
          cap = +val("trCap");
        if (
          !/^[A-Z0-9_-]{1,30}$/.test(code) ||
          (!t && db.trailers.some((z) => z.id === code)) ||
          !Number.isInteger(cap) ||
          cap < 1 ||
          cap > 500
        )
          throw Error("Check trailer ID and pallet spaces.");
        const data = {
          id: code,
          rego: val("trPlate").toUpperCase(),
          body: val("body"),
          expiry: val("trExpiry"),
          service: val("trService"),
          repairNotes: val("trRepair"),
          cap,
          tl: $("trLift").checked,
        };
        done(
          () => (t ? Object.assign(t, data) : db.trailers.push(data)),
          "Trailer saved",
          trailers,
        );
        break;
      }
      case "pair":
        modal(
          "Assign · " + h(id),
          field(
            "Driver",
            choice(
              "staff",
              db.drivers.filter((d) => !db.leave.includes(d)),
              v.driver,
              "Unassigned",
            ),
          ) +
            (v.type === "Prime mover"
              ? field(
                  "Semi-trailer",
                  choice(
                    "tr",
                    db.trailers
                      .filter((t) => !t.off)
                      .map((t) => [t.id, t.id + " · " + t.body + " · " + t.cap + " PLT"]),
                    v.trailer,
                    "Unassigned",
                  ),
                )
              : "") +
            field("Apply to", choice("period", ["Today only", "Save as default"])),
          ok("pairSave", "Save assignment", id),
        );
        break;
      case "pairSave": {
        if (locked(id)) throw Error("Run locked or published.");
        const d = val("staff"),
          tr = v.type === "Prime mover" ? val("tr") : "",
          regular = val("period") !== "Today only";
        pair(db, v, d, tr, regular);
        done(
          () => assignPair(v, d, tr, regular),
          "Assignment saved",
          () => fleetManager("vehicles"),
        );
        break;
      }
      case "pre":
        modal(
          "Pre-start · " + h(id),
          field("Rego", inp("plate", v.rego)) +
            field("Odometer (km)", inp("odo", v.odometer, "", "number")) +
            field(
              "Condition",
              choice("condition", ["Ready", "Defect • offline"], v.prestart?.condition),
            ) +
            field("Condition notes", inp("remarks", v.prestart?.notes)),
          ok("preSave", "Submit pre-start", id),
        );
        break;
      case "preSave": {
        const rego = val("plate").toUpperCase(),
          km = +val("odo"),
          condition = val("condition");
        if (!rego || !val("odo") || !Number.isSafeInteger(km) || km < (v.odometer || 0))
          throw Error("Enter rego and a valid non-decreasing odometer reading.");
        if (!v.driver) throw Error("Assign a driver before submitting a pre-start.");
        const report = {
          day: date,
          driver: v.driver,
          rego,
          km,
          condition,
          notes: val("remarks"),
          at: new Date().toISOString(),
        };
        done(
          () => {
            Object.assign(v, { rego, odometer: km, prestart: report });
            (v.inspections ??= []).push(report);
            v.defect = condition !== "Ready";
          },
          "Pre-start synced",
          pda,
        );
        break;
      }
      case "completeJob":
        if (!assigned(id)?.pub || o.failure || o.completedAt)
          throw Error("This job is not pending.");
        done(
          () => {
            o.completedAt = new Date().toISOString();
          },
          "Job completed",
          pda,
        );
        break;
      case "fail":
        modal(
          o.kind + " failure · " + id,
          field("Reason", choice("reason", ["Site closed", "No answer", "No access", "Other"])) +
            field("Driver comment", inp("comment", "", "Friday closing time is 13:30")) +
            field("Recurring closing day", choice("weekday", weekdays, weekday())) +
            field("Reported closing time · optional", inp("closeAt", "", "", "time")) +
            info("The dispatcher can confirm recurring hours in Customers."),
          ok("report", "Submit report", id),
        );
        $("comment").oninput = () => {
          const hint = suggestedHours(val("comment"));
          if (hint) {
            $("weekday").value = hint.day;
            $("closeAt").value = hint.time;
          }
        };
        break;
      case "report": {
        const report = {
          at: new Date().toISOString(),
          date,
          driver: vehicleById(assigned(id).v).driver,
          id,
          reason: val("reason"),
          comment: val("comment"),
          day: val("weekday"),
          time: val("closeAt"),
        };
        if (!report.comment) throw Error("Enter a comment.");
        done(
          () => {
            o.failure = report;
            const c = customer(o) || remember(o);
            c.updated = Date.now();
            c.reports.push(report);
          },
          "Feedback synced",
          clients,
        );
        break;
      }
      case "addSite": {
        const c = db.customers?.find((x) => x.key === id) || {};
        modal(
          "Add customer site",
          '<div class="formgrid">' +
            combo("name", "Business", c.name, "Search nearby businesses") +
            addressFields({}) +
            field("Contact person *", inp("person")) +
            field("Contact phone *", inp("phone", "", "", "tel")) +
            '</div><div id="siteNotes"></div>',
          ok("createSite", "Set preferences"),
          "wide",
        );
        wireAddress({});
        break;
      }
      case "createSite": {
        const site = {
          ...readAddress(),
          name: val("name"),
          phone: val("phone"),
          person: val("person"),
        };
        if (
          !site.name ||
          !site.phone ||
          !site.person ||
          !site.addr ||
          !site.sub ||
          (!site.lat && !router.locate(site))
        )
          throw Error("Choose a street address and enter both contact fields.");
        if (customer(site))
          throw Error("This customer site already exists. Edit its preferences instead.");
        let key;
        done(
          () => {
            key = remember(site, { confirmedProfile: true }).key;
          },
          "Site saved",
          () => operations("client", key),
        );
        break;
      }
      case "client": {
        const c = db.customers.find((c) => c.key === id),
          last = c.reports.at(-1);
        modal(
          h(c.name),
          "<p>" +
            h(c.addr + ", " + c.sub) +
            "</p>" +
            c.reports
              .slice()
              .reverse()
              .map((r) =>
                info(
                  h(
                    [r.date, r.driver, r.reason, r.comment, r.time && r.day + " " + r.time]
                      .filter(Boolean)
                      .join(" · "),
                  ),
                ),
              )
              .join("") +
            '<div class="formgrid">' +
            field("Contact person *", inp("sitePerson", c.person)) +
            field("Contact phone *", inp("sitePhone", c.phone, "", "tel")) +
            '<label class="check"><input type="checkbox" id="siteFL" ' +
            mark(c.forklift) +
            '>Forklift on site</label><label class="check"><input type="checkbox" id="sitePJ" ' +
            mark(c.pj) +
            ">Pallet jack required</label></div>" +
            field("Standing instructions", inp("pref", c.preference)) +
            '<div class="block"><h3>Weekly receiving hours</h3><p>Leave unknown hours blank. Early arrivals wait. Closed days and arrival at or after closing block dispatch.</p>' +
            [...weekdays.slice(1), weekdays[0]]
              .map(
                (d) =>
                  '<div class="hoursRow"><b>' +
                  d +
                  "</b>" +
                  field("Opens", receivingTime("open" + d, c.opening?.[d])) +
                  field(
                    "Closes",
                    receivingTime(
                      d,
                      last?.day === d && !last.confirmed && last.time ? last.time : c.closing[d],
                    ),
                  ) +
                  '<label class="check"><input type="checkbox" id="closed' +
                  d +
                  '" ' +
                  mark(c.closed?.includes(d)) +
                  ">Closed</label></div>",
              )
              .join("") +
            "</div>",
          ok("prefSave", "Confirm preferences", id),
          "wide",
        );
        break;
      }
      case "prefSave": {
        const c = db.customers.find((c) => c.key === id);
        const person = val("sitePerson"),
          phone = val("sitePhone");
        if (!person || !phone) throw Error("Both contact fields are required.");
        const closed = weekdays.filter((d) => $("closed" + d).checked);
        const openDays = weekdays.filter((d) => !closed.includes(d));
        for (const d of openDays)
          if (val("open" + d) && val(d) && val("open" + d) >= val(d))
            throw Error(d + ": closing time must follow opening.");
        done(
          () => {
            Object.assign(c, {
              confirmedProfile: true,
              person,
              phone,
              closed,
              pj: $("sitePJ").checked,
              forklift: $("siteFL").checked,
              opening: Object.fromEntries(
                openDays.filter((d) => val("open" + d)).map((d) => [d, val("open" + d)]),
              ),
            });
            c.preference = val("pref");
            c.closing = Object.fromEntries(openDays.filter((d) => val(d)).map((d) => [d, val(d)]));
            c.updated = Date.now();
            for (const report of c.reports) report.confirmed = true;
          },
          "Preferences saved",
          clients,
        );
        break;
      }
      default:
        return false;
    }
  } catch (e) {
    error(e.message);
  }
  return true;
}
