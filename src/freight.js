import { web } from "./view.js";
import { live, date } from "./workspace.js";
import { filtered, selectable } from "./filters.js";
import { ui } from "./state.js";
import { assignmentStatus, calc, revisePublished } from "./runs.js";
import {
  $,
  action,
  all,
  button,
  checkBox,
  choice,
  el,
  empty,
  error,
  escapeHtml,
  field,
  flags,
  icon,
  iconButton,
  inp,
  mark,
  modal,
  ok,
  rows,
  search,
  tabBtn,
  tag,
  val,
  windowLabel,
} from "./dom.js";
import {
  assigned,
  db,
  freightSummary,
  isPick,
  orderById,
  position,
  runTitle,
  vehicleById,
} from "./model.js";
import { formatNumber, formatTime, uniq } from "./utils.js";
import { defaultItem } from "./fleet.js";
import { line, types } from "./fleet.js";
import { customer, remember, closing, weekday } from "./customers.js";
import { combo, addressFields, readAddress, wireAddress } from "./address.js";
import { validate } from "./manifest.js";
import { commit } from "./app.js";

export function freightRows(orders = filtered()) {
  const rows = orders.filter((o) => ui.tab === "All" || assignmentStatus(o) === ui.tab);
  if (!ui.sort) return rows;
  const value = (o) => {
    if (ui.sort === "freight") return o.kind + " " + freightSummary(o);
    if (ui.sort === "run") return assigned(o.id)?.v || "";
    if (ui.sort === "status") return assignmentStatus(o);
    if (ui.sort === "start") return o.start || o.end || "";
    return o[ui.sort];
  };
  const compare = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return rows.sort((a, b) => ui.dir * compare.compare(value(a), value(b)));
}

function freight() {
  const a = filtered(),
    tabs = ["All", "Unassigned", "Assigned", "Published"],
    b = freightRows(a);
  let pages = Math.ceil(b.length / 20) || 1;
  ui.pg = Math.max(0, Math.min(ui.pg, pages - 1));
  let cols = [
    ["id", "Connote"],
    ["name", "Consignee"],
    ["sub", "Suburb"],
    ["freight", "Freight"],
    ["kg", "Weight"],
    ["start", "Window"],
    ["run", "Run"],
    ["status", "Status"],
  ];
  return (
    '<div class="freight column grow"><div class="freightHead between wrap"><div class="tabs scroll">' +
    tabs
      .map((s) =>
        tabBtn(
          s,
          s,
          a.filter((o) => s === "All" || assignmentStatus(o) === s).length,
          ui.tab === s,
        ),
      )
      .join("") +
    '</div><div class="taskTypes" role="group" aria-label="Task type">' +
    ["Both", "Pickup", "Delivery"]
      .map((kind) =>
        button(
          "taskType",
          "",
          kind,
          "compact",
          kind,
          'aria-pressed="' + ((ui.filter.kind || "Both") === kind) + '"',
        ),
      )
      .join("") +
    '</div></div><div class="tablebox column grow"><div class="between tools wrap"><div class="row grow">' +
    search() +
    button(
      "filters",
      "SlidersHorizontal",
      "Filters" + (Object.keys(ui.filter).length ? " (" + Object.keys(ui.filter).length + ")" : ""),
      Object.keys(ui.filter).length ? "primary" : "",
    ) +
    (Object.keys(ui.filter).length ? button("clear", "", "Clear", "plain") : "") +
    '</div><div class="row">' +
    (ui.picked.size
      ? '<b class="small blue">' +
        ui.picked.size +
        " selected</b>" +
        button("assign", "Truck", "Assign to run", "primary")
      : button("export", "Download", "Export")) +
    "</div></div>" +
    '<div class="scroll grow" data-scroll="table"><table><thead><tr><th>' +
    checkBox() +
    "</th>" +
    cols
      .map(
        ([k, t]) =>
          (ui.sort === k
            ? '<th aria-sort="' + (ui.dir > 0 ? "ascending" : "descending") + '">'
            : "<th>") +
          (k
            ? '<button class="row g4" ' +
              action("sort", k) +
              ">" +
              t +
              icon(ui.sort === k ? (ui.dir > 0 ? "ArrowUp" : "ArrowDown") : "ChevronsUpDown", 13) +
              "</button>"
            : t) +
          "</th>",
      )
      .join("") +
    "<th></th></tr></thead><tbody>" +
    b
      .slice(ui.pg * 20, ui.pg * 20 + 20)
      .map((o) => {
        let r = assigned(o.id);
        return (
          "<tr " +
          action("detail", o.id) +
          ' class="' +
          (ui.picked.has(o.id) ? "chosen" : "") +
          '"><td>' +
          checkBox(o.id, !selectable(o)) +
          '</td><td><b class="blue">' +
          o.id +
          '</b></td><td><b class="ell" style="display:block;max-width:190px">' +
          escapeHtml(o.name) +
          "</b><small>" +
          escapeHtml(o.addr) +
          "</small></td><td>" +
          escapeHtml(o.sub) +
          (o.state
            ? "<small>" + escapeHtml([o.state, o.postcode].filter(Boolean).join(" ")) + "</small>"
            : "") +
          "</td><td><b>" +
          freightSummary(o) +
          '</b><div class="row g4">' +
          (isPick(o) ? "" : tag("Delivery", "blue")) +
          flags(o) +
          "</div></td><td>" +
          formatNumber(o.kg) +
          " kg</td><td>" +
          windowLabel(o) +
          "</td><td>" +
          (r
            ? '<button class="row g4" ' +
              action("showrun", r.id) +
              '><span class="dot" style="color:' +
              r.color +
              '"></span>' +
              r.v +
              "</button>"
            : "—") +
          "</td><td>" +
          tag(
            o.arrived && !o.completedAt && !o.failure ? "Arrived" : assignmentStatus(o),
            r ? (r.pub ? "green" : "blue") : "",
          ) +
          "</td><td>" +
          icon("ChevronRight", 15) +
          "</td></tr>"
        );
      })
      .join("") +
    "</tbody></table>" +
    (!b.length
      ? empty(
          "No matching consignments",
          button("clear", "", "Clear filters", "compact"),
          "SearchX",
        )
      : "") +
    '</div><div class="between panelfoot muted"><span>' +
    (b.length ? ui.pg * 20 + 1 : 0) +
    "–" +
    Math.min(ui.pg * 20 + 20, b.length) +
    " of " +
    b.length +
    ' consignments</span><div class="row">Page ' +
    (ui.pg + 1) +
    " of " +
    pages +
    iconButton("prev", "ChevronLeft", "Previous page") +
    iconButton("next", "ChevronRight", "Next page") +
    "</div></div></div></div>"
  );
}
function filterDialog() {
  modal(
    "Filter freight",
    '<div class="column g16">' +
      field(
        "Suburb",
        choice("suburb", uniq(db.orders.map((o) => o.sub)).sort(), ui.filter.sub, "All suburbs"),
      ) +
      field("Task type", choice("kind", ["Delivery", "Pickup"], ui.filter.kind, "Both")) +
      [
        ["tl", "Tail lift required"],
        ["pj", "Pallet jack required"],
        ["ov", "Oversize freight"],
        ["win", "Has a time window"],
      ]
        .map(
          ([k, n]) =>
            '<label class="check"><input type="checkbox" id="' +
            k +
            '" ' +
            mark(ui.filter[k]) +
            ">" +
            n +
            "</label>",
        )
        .join("") +
      "</div>",
    button("clear", "", "Clear filters") + button("apply", "", "Apply filters", "primary"),
  );
}
function detail(o) {
  let r = assigned(o.id),
    s = selectable(o);
  modal(
    o.id + " &nbsp; " + o.kind,
    '<div class="row wrap">' +
      tag(
        o.arrived && !o.completedAt && !o.failure ? "Arrived" : assignmentStatus(o),
        r ? "blue" : "",
      ) +
      (o.proof ? button("showProof", "", "View proof", "compact", o.id) : "") +
      flags(o) +
      '</div><div class="block"><h2>' +
      escapeHtml(o.name) +
      "</h2><p>" +
      escapeHtml(o.addr) +
      ", " +
      escapeHtml(o.sub) +
      ", " +
      escapeHtml([o.state || "QLD", o.postcode].filter(Boolean).join(" ")) +
      "</p></div>" +
      rows([
        [
          "Road point",
          o.offNetwork
            ? "Outside local road map"
            : escapeHtml(o.road) + " · " + o.snapDist + " m away",
        ],
        ["Contact", escapeHtml(o.person || "—")],
        ["Phone", escapeHtml(o.phone || "—")],
        [isPick(o) ? "Pickup window" : "Preferred delivery", windowLabel(o)],
        ["Forklift on site", o.forklift ? "Yes" : "Not confirmed"],
        ["Customer notes", escapeHtml(customer(o)?.preference || "—")],
        ["Closing time", closing(o) ? weekday() + " before " + closing(o) : "—"],
        ["Driver feedback", escapeHtml(customer(o)?.reports?.at(-1)?.comment || "—")],
        ["Pallet jack", o.pj || o.tl ? "Required" : "Not required"],
        [
          "Run",
          r
            ? '<button class="blue" ' +
              action("showrun", r.id) +
              ">" +
              runTitle(r) +
              " " +
              icon("ArrowUpRight", 14) +
              "</button>"
            : "Unassigned",
        ],
        ...(r
          ? [
              ["Driver", escapeHtml(vehicleById(r.v).driver)],
              ["Stop ETA", formatTime(calc(r).stops.find((g) => g.includes(o)).eta)],
              ["Estimated finish", formatTime(calc(r).stops.find((g) => g.includes(o)).leave)],
              ["Return to depot", formatTime(calc(r).now)],
              ["Road schedule", button("sheet", "Clock", "View ETAs", "compact", r.id)],
            ]
          : []),
      ]) +
      '<div class="block"><h3>Freight items</h3><small>Dimensions in cm · weight per item</small></div>' +
      o.items
        .map(
          (i) =>
            '<div class="row detailrow">' +
            icon("Package", 18) +
            '<div class="grow"><b>' +
            i.q +
            " × " +
            types[i.type] +
            '</b><div class="small muted">' +
            i.l +
            " × " +
            i.w +
            " × " +
            i.h +
            " cm</div></div>" +
            formatNumber(i.kg) +
            " kg each</div>",
        )
        .join("") +
      '<div class="block row wrap">' +
      tag(formatNumber(o.kg) + " kg") +
      tag(formatNumber(o.cube) + " m³") +
      tag(o.plt + " pallet spaces") +
      "</div><h3>Instructions</h3><p>" +
      escapeHtml(o.note || "No instructions") +
      "</p>" +
      (o.cancelled ? '<p class="red">Cancelled · ' + escapeHtml(o.cancelled) + "</p>" : "") +
      (o.failure
        ? '<p class="red">' + escapeHtml(o.failure.reason + " · " + o.failure.comment) + "</p>"
        : "") +
      '<div class="block row wrap">' +
      button("duplicateJob", "", "Copy", "compact", o.id) +
      (!o.cancelled ? button("labels", "", "Labels PDF", "compact", o.id) : "") +
      (o.failure ? button("retryJob", "", "Rebook", "compact primary", o.id) : "") +
      (s ? button("cancelJob", "", "Cancel job", "compact danger", o.id) : "") +
      "</div><h3>Activity</h3>" +
      ((o.history || [])
        .slice()
        .reverse()
        .map(
          (e) =>
            '<div class="step"><div><b>' +
            escapeHtml(e.event) +
            "</b><p>" +
            escapeHtml(new Date(e.at).toLocaleString("en-AU") + " · " + e.by) +
            "</p></div></div>",
        )
        .join("") || "<p>No recorded changes yet.</p>"),
    o.cancelled
      ? button("close", "", "Close")
      : s
        ? (!r
            ? button("edit", "Pencil", "Edit", "", o.id)
            : button("remove", "", "Unassign", "", o.id)) +
          button("assign", "Truck", r ? "Move to run" : "Assign to run", "primary", o.id)
        : button("showrun", "Route", "View run", "primary", r.id),
    "drawer",
  );
}
function itemRow(i) {
  return (
    '<div class="itemrow">' +
    choice("", Object.entries(types), i.type) +
    ["q", "kg", "l", "w", "h"]
      .map(
        (k) =>
          '<input type="number" aria-label="' +
          k +
          '" min="0.01" step="any" class="inp" value="' +
          i[k] +
          '">',
      )
      .join("") +
    iconButton("delitem", "X", "Remove item") +
    "</div>"
  );
}
function windowTime(id, selected) {
  const times = Array.from({ length: 96 }, (_, i) => formatTime(i * 15));
  // Keep any original minute value when editing old or imported bookings.
  if (selected && !times.includes(selected)) {
    times.push(selected);
    times.sort();
  }
  return choice(id, times, selected, "No " + (id === "start" ? "start time" : "deadline"));
}
function edit(o, appendTo = null, source = null) {
  ui.source = source;
  if (source) {
    const c = customer(o);
    if (c)
      o = {
        ...o,
        pj: c.pj || o.pj,
        forklift: c.forklift ?? o.forklift,
        person: c.person || o.person,
        phone: c.phone || o.phone,
      };
  }
  ui.appendTo = appendTo;
  ui.formID = source ? "" : o?.id || "";
  o = o || {
    kind: ui.filter.kind || "Delivery",
    items: [defaultItem()],
  };
  modal(
    ui.formID
      ? "Edit " + ui.formID
      : source
        ? source.type + " · " + escapeHtml(source.id) + " · " + source.day
        : "New consignment" + (appendTo ? " · " + runTitle(appendTo) : ""),
    web
      ? ""
      : '<div class="formgrid">' +
          (live && !ui.formID
            ? field("Connote number", inp("connote", "", "Auto-generate if blank"))
            : "") +
          field("Task type", choice("kind", ["Delivery", "Pickup"], o.kind)) +
          combo("name", "Consignee / business", o.name, "Search nearby businesses") +
          addressFields(o) +
          field("Contact person *", inp("person", o.person, "Required", "text", "required")) +
          field("Contact phone *", inp("phone", o.phone, "Required", "tel", "required")) +
          '<div class="spanAll" id="siteNotes"></div>' +
          field("Window start · optional", windowTime("start", o.start)) +
          field("Window end · optional", windowTime("end", o.end)) +
          '<label class="check"><input type="checkbox" id="forklift" ' +
          mark(o.forklift) +
          '>Forklift on site</label><label class="check"><input id="pj" type="checkbox" ' +
          mark(o.pj || o.tl) +
          '>Pallet jack required</label><label class="check"><input type="checkbox" id="ov" ' +
          mark(o.ov) +
          ">Oversize · flatbed</label></div>" +
          '<div class="block"><div class="between"><h3>Freight items</h3>' +
          button("additem", "Plus", "Add item", "compact") +
          '</div><div class="small muted">Changing type resets suggested kg and cm per item. Check and edit before saving.</div></div><div class="scroll"><div class="itemrow muted small"><span>Type</span><span>Qty</span><span>kg</span><span>L</span><span>W</span><span>H</span></div><div id="items">' +
          o.items.map(itemRow).join("") +
          "</div></div><br>" +
          field("Instructions", inp("note", o.note, "Optional")),
    appendTo
      ? button("close", "", "Cancel") +
          button("saveUnassigned", "", "Save unassigned") +
          button("savefreight", "Plus", "Create & add to run", "primary")
      : ok("savefreight", ui.formID ? "Save changes" : "Create consignment"),
    "wide",
    "",
    "booking",
    o,
  );
  wireAddress(o);
  const show = (c) => {
    $("siteNotes").innerHTML = c
      ? escapeHtml(
          [
            c.preference,
            c.closed?.length && "Closed: " + c.closed.join(", "),
            ...Object.entries(c.opening || {}).map(([d, t]) => d + " · opens " + t),
            ...Object.entries(c.closing || {}).map(([d, t]) => d + " · arrive before " + t),
            c.reports?.at(-1)?.comment,
          ]
            .filter(Boolean)
            .join(" · "),
        )
      : "";
  };
  show(customer(o));
  $("addr").onmatch = (item) => {
    const c = customer({ ...item, name: val("name") });
    show(c);
    if (c) {
      $("person").value = c.person || "";
      $("phone").value = c.phone || "";
      $("forklift").checked = !!c.forklift;
      $("pj").checked = !!c.pj;
    }
  };
}
export function nextConnote() {
  return live
    ? "CN" + date.replaceAll("-", "") + "-" + String(db.next).padStart(4, "0")
    : "CN" + db.next;
}
function saveFreight(unassigned = false) {
  let items = all("#items .itemrow").map((d) =>
    line(el("select", d).value, ...all("input", d).map((i) => +i.value)),
  );
  const manual = live && !ui.formID ? val("connote") : "";
  if (manual && (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,28}$/.test(manual) || orderById(manual)))
    return error("Use a unique connote with letters, numbers, hyphens or underscores.");
  let o = {
    id: ui.formID || manual || nextConnote(),
    items,
    tl: false,
    forklift: !!$("forklift").checked,
    pj: !!$("pj").checked,
    ov: $("ov").checked,
  };
  for (let k of ["name", "person", "phone", "start", "end", "note", "kind"]) o[k] = val(k);
  Object.assign(o, readAddress());
  if (validate(o)) return error(validate(o));
  const saved = customer(o);
  if (saved?.pj && !o.pj)
    return error(
      "Pallet jack required by this site. Update Customers first to remove the requirement.",
    );
  const order = position(o);
  const prior = orderById(ui.formID);
  if (prior?.source) order.source = prior.source;
  if (ui.source) order.source = ui.source;
  if (
    ui.source?.type === "Rebook" &&
    db.orders.some(
      (x) =>
        !x.cancelled &&
        x.source?.type === "Rebook" &&
        x.source.id === ui.source.id &&
        x.source.day === ui.source.day,
    )
  )
    return error("A replacement already exists on this planning day.");
  let update;
  if (ui.appendTo && !unassigned) {
    // Check the complete proposed load before committing the new job and run together.
    db.orders.push(order);
    try {
      update = revisePublished([o.id], ui.appendTo.id);
    } finally {
      db.orders.pop();
    }
    if (update.reason) return error(update.reason + " You can save this job unassigned.");
  }
  commit(
    () => {
      remember(order);
      if (ui.formID) db.orders[db.orders.indexOf(orderById(ui.formID))] = order;
      else {
        db.orders.unshift(order);
        if (update) db.runs = update.next;
        do {
          db.next++;
        } while (orderById(nextConnote()));
      }
    },
    update
      ? o.id + " added · v" + update.revised.version + ". Share the updated sheet with your driver."
      : o.id + " saved",
    update
      ? { page: "dispatch", tab: "Published", focus: update.revised.id }
      : {
          tab: ui.page === "dispatch" ? ui.runTab : undefined,
          page: ui.page,
        },
  );
}

export { detail, edit, filterDialog, freight, itemRow, saveFreight };
