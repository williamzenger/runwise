import { parseCsv } from "./manifest.js";
import { lookup } from "./address.js";
import { customer, siteKey } from "./customers.js";
import { normalise } from "./router.js";
import { $, modal, button } from "./dom.js";

const columns =
  "Company,Address,Suburb,State,Postcode,Contact,Phone,PalletJack,ForkliftOnSite,Preference";
export function siteImport(commit) {
  modal(
    "Import customer sites",
    '<p>Use the template columns. Enter Yes or No for equipment. Existing sites are never replaced.</p><input id="siteFile" type="file" accept=".csv"><div id="sitePreview" style="white-space:pre-wrap"></div>',
    button("close", "", "Cancel") +
      '<button class="btn" id="siteTemplate">CSV template</button><button class="btn primary" id="siteConfirm" disabled>Import sites</button>',
    "wide",
  );
  const file = $("siteFile"),
    preview = $("sitePreview"),
    add = $("siteConfirm");
  $("siteTemplate").onclick = () => {
    const a = document.createElement("a");
    a.download = "Runwise-sites.csv";
    a.href = "data:text/csv;charset=utf-8," + encodeURIComponent(columns + "\r\n");
    a.click();
  };
  file.onchange = async () => {
    const f = file.files[0];
    add.disabled = true;
    preview.textContent = "";
    if (!f) return;
    const sites = [],
      seen = new Set(),
      current = () => file.isConnected && file.files[0] === f;
    try {
      if (f.size > 1000000) throw Error("File too large.");
      const [head, ...rows] = parseCsv((await f.text()).replace(/^\uFEFF/, "")).filter((r) =>
        r.some((x) => x.trim()),
      );
      if (
        head
          ?.map((x) => x.trim())
          .join(",")
          .toLowerCase() !== columns.toLowerCase() ||
        !rows.length ||
        rows.length > 500
      )
        throw Error("Use the template header and 1–500 rows.");
      for (const [i, row] of rows.entries()) {
        if (!current()) return;
        preview.textContent = "Checking " + (i + 1) + " of " + rows.length;
        const [name, q, sub, state, code, person, phone, pj, fl, preference] = row.map((x) =>
          x.trim(),
        );
        const fail = (msg) => {
          throw Error("Row " + (i + 2) + " · " + msg);
        };
        if (
          row.length !== 10 ||
          ![name, q, sub, state, person, phone].every(Boolean) ||
          !/^\d{3,4}$/.test(code) ||
          ![pj, fl].every((x) => /^(yes|no)?$/i.test(x))
        )
          fail("Check required fields and equipment.");
        const postcode = code.padStart(4, "0");
        const found = (await lookup({ q, sub, state: state.toUpperCase(), postcode })).filter(
          (r) =>
            normalise(r.addr) === normalise(q) &&
            normalise(r.sub) === normalise(sub) &&
            r.state === state.toUpperCase() &&
            String(r.postcode) === postcode,
        );
        if (found.length !== 1) fail("Check street, suburb, state and postcode.");
        const site = {
          ...found[0],
          name,
          person,
          phone,
          pj: /yes/i.test(pj),
          forklift: /yes/i.test(fl),
          preference,
        };
        if (customer(site) || seen.has(siteKey(site))) fail("Duplicate customer site.");
        seen.add(siteKey(site));
        sites.push(site);
      }
      if (!current()) return;
      preview.textContent = sites
        .map((s) =>
          [
            s.name,
            s.addr,
            s.sub,
            s.state,
            s.postcode,
            s.person,
            s.phone,
            s.pj && "PJ",
            s.forklift && "FL",
            s.preference,
          ]
            .filter(Boolean)
            .join(" · "),
        )
        .join("\n");
      add.textContent = "Import " + sites.length + " sites";
      add.disabled = false;
      add.onclick = () => {
        if (current() && !add.disabled) {
          add.disabled = true;
          commit(sites);
        }
      };
    } catch (e) {
      if (current()) preview.textContent = e.message;
    }
  };
}
