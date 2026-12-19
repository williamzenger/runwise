import { customer } from "./customers.js";
import { lookup } from "./address.js";
import { normalise } from "./router.js";
import { live, date } from "./workspace.js";
import { headers, parseCsv, parseRows } from "./manifest.js";
import { calc, assignmentStatus } from "./runs.js";
import { formatNumber, formatTime, sum } from "./utils.js";
import { duration } from "./router.js";
import { $, all, button, el, error, info, modal, escapeHtml as h } from "./dom.js";
import { ui } from "./state.js";

function download(a, name, r) {
  const cells = (v) =>
    '"' +
    (!/^-?\d+(?:\.\d+)?$/.test(v) && /^[\s]*[=+@-]/.test(v) ? "'" : "") +
    String(v).replace(/"/g, '""') +
    '"';
  let counted = new Set(),
    rows = [
      r
        ? headers.concat([
            "Stop",
            "Vehicle",
            "Leg metres",
            "Drive min",
            "Wait min",
            "Service min",
            "Return ETA",
            "Return metres",
            "Return drive min",
            "Total metres",
            "Planning date",
            "Driver",
            "Published at",
            "Revision",
            "Updated at",
          ])
        : name === "Freight"
          ? headers.concat(["Status", "Outcome", "Source connote", "Source day"])
          : headers,
    ];
  for (let o of a)
    for (let i of o.items) {
      let data = [
        o.id,
        o.name,
        o.addr,
        o.sub,
        o.kind,
        i.type,
        i.q,
        i.kg,
        i.l,
        i.w,
        i.h,
        o.tl ? "Yes" : "No",
        o.ov ? "Yes" : "No",
        o.start,
        o.end,
        o.person,
        o.phone,
        o.note,
        o.state || "",
        o.postcode || "",
        o.pj ? "Yes" : "No",
        o.forklift ? "Yes" : "No",
      ];
      if (r) {
        let g = calc(r).stops,
          j = g.findIndex((s) => s.includes(o));
        let c = calc(r);
        data.push(
          j + 1,
          r.v,
          ...(counted.has(j)
            ? ["", "", "", ""]
            : [g[j].leg?.m, duration(g[j].leg, r), g[j].wait, g[j].service]),
          formatTime(c.now),
          ...(counted.size ? ["", "", ""] : [c.back?.m, duration(c.back, r), c.metres]),
        );
        data.push(
          date,
          c.v.driver,
          r.publishedAt || "",
          r.version || 1,
          r.updatedAt || r.publishedAt || "",
        );
        counted.add(j);
      }
      if (!r && name === "Freight")
        data.push(
          assignmentStatus(o),
          o.cancelled || o.failure?.reason || o.completedAt || "",
          o.source?.id || "",
          o.source?.day || "",
        );
      rows.push(data);
    }
  let l = document.createElement("a");
  l.href = URL.createObjectURL(
    new Blob(["\uFEFF", rows.map((a) => a.map(cells).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    }),
  );
  l.download = "Runwise-" + name + ".csv";
  l.click();
  setTimeout(() => URL.revokeObjectURL(l.href), 5000);
}
async function excel(file) {
  const a = new Uint8Array(await file.arrayBuffer()),
    data = new DataView(a.buffer),
    u = (i) => data.getUint16(i, true),
    n = (i) => data.getUint32(i, true),
    str = (b) => new TextDecoder().decode(b);
  let end = a.length - 22;
  while (end > 0 && n(end) !== 0x06054b50) end--;
  if (!end) throw Error("Invalid XLSX. Try saving as CSV.");
  let p = n(end + 16),
    files = {};
  for (let i = 0; i < u(end + 10); i++) {
    let path = str(a.slice(p + 46, p + 46 + u(p + 28)));
    if (path === "xl/worksheets/sheet1.xml" || path === "xl/sharedStrings.xml") {
      let loc = n(p + 42),
        begin = loc + 30 + u(loc + 26) + u(loc + 28);
      if (n(p + 24) > 4000000) throw Error("Sheet too large");
      let b = a.slice(begin, begin + n(p + 20));
      if (u(p + 10) === 8) {
        let reader = new Blob([b])
            .stream()
            .pipeThrough(new DecompressionStream("deflate-raw"))
            .getReader(),
          parts = [],
          len = 0;
        while (true) {
          let { done, value } = await reader.read();
          if (done) break;
          len += value.length;
          if (len > 4000000) {
            await reader.cancel();
            throw Error("Sheet too large");
          }
          parts.push(value);
        }
        b = new Uint8Array(await new Blob(parts).arrayBuffer());
      }
      files[path] = new DOMParser().parseFromString(str(b), "application/xml");
    }
    p += 46 + u(p + 28) + u(p + 30) + u(p + 32);
  }
  let strings = files["xl/sharedStrings.xml"],
    ss = strings ? all("si", strings).map((s) => s.textContent) : [],
    xml = files["xl/worksheets/sheet1.xml"];
  if (!xml) throw Error("Use a workbook with data on Sheet 1.");
  return all("row", xml).map((row) => {
    let r = [];
    for (let c of all("c", row)) {
      let k = c.getAttribute("r").replace(/[0-9]/g, ""),
        idx = [...k].reduce((v, s) => v * 26 + s.charCodeAt(0) - 64, 0) - 1;
      let v = el("v", c)?.textContent || "";
      if (idx >= 0 && idx < 80)
        r[idx] =
          c.getAttribute("t") === "s"
            ? ss[+v]
            : c.getAttribute("t") === "inlineStr"
              ? c.textContent
              : v;
    }
    return r;
  });
}
function importBox() {
  ui.pending = null;
  modal(
    "Import manifest",
    "<p>Use a CSV or XLSX file with the template headers. One row per item type and size. Repeat the connote to group items. Weights are per unit in kg, dimensions in cm. Enter times as HH:MM.</p><br>" +
      button("template", "Download", live ? "Download CSV template" : "Download sample CSV") +
      "<br>" +
      info(
        "First worksheet · 500 rows · 2 MB maximum. Enter street number, street and suburb. Include state and postcode for ambiguous addresses.",
      ) +
      '<br><input type="file" hidden id="filepick" accept=".csv,.xlsx">' +
      button("file", "FileUp", "Choose manifest") +
      '<div id="result"></div>',
    button("close", "", "Cancel") +
      button("doimport", "Upload", "Import freight", "primary", "", 'id="upload" disabled'),
    "wide",
  );
  $("filepick").onchange = async (e) => {
    let f = e.target.files[0];
    if (!f) return;
    ui.pending = null;
    $("upload").disabled = true;
    $("err").textContent = "";
    $("result").innerHTML = "";
    try {
      if (f.size > 2e6) throw Error("File is larger than 2 MB.");
      const rows = /\.xlsx$/i.test(f.name) ? await excel(f) : parseCsv(await f.text());
      let matches = new Map();
      if (live) {
        const data = rows.filter((row) => row.some((c) => String(c || "").trim()));
        if (data.length > 501) throw Error("Use 1–500 item rows.");
        const head = data.shift()?.map((c) => String(c).trim().toLowerCase()) || [],
          cache = new Map();
        $("result").textContent = "Checking addresses…";
        for (const [i, row] of data.entries()) {
          if (!e.target.isConnected || e.target.files[0] !== f) return;
          const get = (k) => String(row[head.indexOf(k)] || "").trim();
          const q = get("address"),
            sub = get("suburb"),
            state = get("state"),
            postcode = get("postcode").padStart(get("postcode") ? 4 : 0, "0");
          const key = JSON.stringify({ q, sub, state, postcode });
          if (!cache.has(key)) {
            const found = (await lookup({ q, sub, state, postcode })).filter(
              (r) => normalise(r.addr) === normalise(q) && normalise(r.sub) === normalise(sub),
            );
            if (found.length !== 1)
              throw Error("Row " + (i + 2) + " · Check street, suburb, state and postcode.");
            cache.set(key, found[0]);
          }
          matches.set(row, cache.get(key));
        }
      }
      let a = parseRows(rows, matches);
      if (!e.target.isConnected || e.target.files[0] !== f) return;
      for (const o of a) {
        const c = customer(o);
        if (c?.pj) o.pj = true;
        if (c?.forklift) o.forklift = true;
      }
      ui.pending = a;
      $("result").innerHTML =
        "<br>" +
        info(
          a.length +
            " consignments ready to import · " +
            formatNumber(sum(a, (o) => o.kg)) +
            " kg" +
            (a.some((o) => o.offNetwork)
              ? " · " + a.filter((o) => o.offNetwork).length + " outside local road map"
              : ""),
        );
      $("result").innerHTML +=
        '<div class="scroll fleetPreview"><table><thead><tr><th>Connote</th><th>Task</th><th>Customer</th><th>Address</th><th>Items</th><th>Requirements</th></tr></thead><tbody>' +
        a
          .map(
            (o) =>
              "<tr>" +
              [
                o.id,
                o.kind,
                o.name,
                o.addr + ", " + o.sub,
                o.items.map((i) => i.q + " " + i.type).join(" + "),
                [
                  o.pj && "Pallet jack",
                  o.forklift && "Forklift",
                  o.ov && "Oversize",
                  o.offNetwork && "Outside map",
                ]
                  .filter(Boolean)
                  .join(", "),
              ]
                .map((x) => "<td>" + h(x) + "</td>")
                .join("") +
              "</tr>",
          )
          .join("") +
        "</tbody></table></div>";
      $("upload").disabled = false;
    } catch (ex) {
      if (e.target.isConnected && e.target.files[0] === f) error(ex.message);
    }
  };
}

export { download, importBox };
