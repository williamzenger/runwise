import {apiFetch} from "./request.js";
import { $, inp, field, escapeHtml, val } from "./dom.js";
import { router, depot, db } from "./model.js";
import { normalise, latLon } from "./router.js";
import { savedMatches } from "./customers.js";
import { live } from "./workspace.js";

export function combo(id, label, value, hint) {
  return (
    '<div class="lookup"><label class="field" for="' +
    id +
    '">' +
    label +
    "</label>" +
    inp(
      id,
      value,
      hint,
      "text",
      'autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="' +
        id +
        'List"',
    ) +
    '<div role="listbox" hidden class="suggestions" id="' +
    id +
    'List"></div></div>'
  );
}
export function addressFields(o) {
  return (
    '<div class="locationFields">' +
    combo(
      "addr",
      "Street address",
      o.addr,
      "Start typing a number and street, or paste the full address",
    ) +
    '<div class="locality">' +
    combo("sub", "Suburb", o.sub, "Suburb or postcode") +
    field("State", inp("state", o.state || "", "State", "text", "readonly")) +
    field("Postcode", inp("postcode", o.postcode || "", "Postcode", "text", "readonly")) +
    '</div><div class="small muted" role="status" id="locationStatus"></div></div>'
  );
}
function nearby(input) {
  const out = [];
  for (const [sub, roads] of Object.entries(router.addresses)) {
    if (input.kind === "sub") {
      if (normalise(sub).startsWith(normalise(input.q))) out.push({ sub, state: "QLD" });
    } else if (!input.sub || input.sub === sub) {
      for (const [road, points] of Object.entries(roads)) {
        for (let j = 0; j < points.length; j += 3) {
          const addr = points[j] + " " + road;
          if (normalise(addr).startsWith(normalise(input.q))) out.push({ addr, sub, state: "QLD" });
          if (out.length >= 5) return out;
        }
      }
    }
    if (out.length >= 5) break;
  }
  return out;
}
export async function lookup(input) {
  if (!live) return nearby(input);
  const focus = db.depot ? (depot.lat ? [depot.lat, depot.lon] : latLon(depot.px, depot.py)) : [];
  const params = new URLSearchParams(input);
  if (focus.length) {
    params.set("lat", focus[0]);
    params.set("lon", focus[1]);
  }
  const response = await apiFetch("/api/addresses?" + params, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error("Australian address lookup unavailable. Check the address index.");
  return response.json();
}
export function readAddress() {
  const site = {
    addr: val("addr"),
    sub: val("sub"),
    state: val("state"),
    postcode: val("postcode"),
  };
  const hit = $("addr").matched;
  if (
    hit &&
    hit.addr === site.addr &&
    hit.sub === site.sub &&
    hit.lat &&
    hit.state === site.state &&
    hit.postcode === site.postcode
  )
    Object.assign(site, { lat: hit.lat, lon: hit.lon });
  return site;
}
export function wireAddress(o, setup = false) {
  const street = $("addr"),
    status = $("locationStatus");
  street.matched = { ...o, state: o.state || "", postcode: o.postcode || "" };
  const hint = live
    ? "Select a match to fill suburb, state and postcode."
    : "Search the Brisbane demo by street number and name.";
  status.textContent = hint;
  let sequence = 0,
    timer;
  const business = setup ? "company" : "name";
  for (const id of [business, "addr", "sub"]) {
    if (!$(id)) continue;
    const input = $(id),
      list = $(id + "List");
    let options = [],
      index = -1;
    const hide = () => {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute?.("aria-activedescendant");
    };
    const choose = (item) => {
      sequence++;
      const keep = street.matched;
      if (item.business) $(business).value = item.business;
      if (item.addr) street.value = item.addr;
      if (!setup && item.addr) street.onmatch?.(item);
      $("sub").value = item.sub;
      $("state").value = item.state || "";
      $("postcode").value = item.postcode || "";
      street.matched = item.addr
        ? item
        : keep?.sub === item.sub && keep?.postcode === item.postcode
          ? keep
          : null;
      status.textContent = item.addr
        ? !setup && !router.locate(item)
          ? "Outside the local road map. You can save this job, but cannot route it."
          : "Address matched · Check the unit and entrance against the booking."
        : "Now choose the street address.";
      hide();
      if (!item.addr) {
        street.focus();
        if (street.value) street.oninput();
      }
    };
    function render() {
      list.innerHTML = options
        .map(
          (r, i) =>
            '<button type="button" role="option" tabindex="-1" id="' +
            id +
            i +
            '" aria-selected="' +
            (i === index) +
            '"><b>' +
            escapeHtml((r.business ? r.business + " · " : "") + (r.addr || r.sub)) +
            "</b><span>" +
            escapeHtml([r.addr ? r.sub : "", r.state, r.postcode].filter(Boolean).join(" ")) +
            "</span></button>",
        )
        .join("");
      if (index >= 0) input.setAttribute("aria-activedescendant", id + index);
      for (const [i, button] of [...list.children].entries()) {
        button.onmousedown = (e) => e.preventDefault();
        button.onclick = () => choose(options[i]);
      }
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    input.oninput = () => {
      hide();
      options = [];
      clearTimeout(timer);
      const token = ++sequence,
        q = val(id);
      if (street.matched?.business) {
        if (!setup) {
          $("person").value = $("phone").value = "";
          $("siteNotes").textContent = "";
        }
        if (id === business) {
          for (const name of ["addr", "sub", "state", "postcode"]) $(name).value = "";
          street.matched = null;
        }
      }
      if (id !== business && (id === "sub" || street.matched?.addr)) {
        $("state").value = $("postcode").value = "";
        if (id === "addr") $("sub").value = "";
      }
      if (id !== business) street.matched = null;
      status.textContent = hint;
      if (q.length < 2) return;
      timer = setTimeout(async () => {
        try {
          const name = $(business) ? val(business) : "";
          const local =
            setup || id === "sub"
              ? []
              : savedMatches(name, id === "addr" ? q : "", id === "addr" ? val("sub") : "");
          const remote = await lookup(
            id === "sub"
              ? { q, kind: "sub" }
              : id === business
                ? { business: name, q: "" }
                : {
                    business: name,
                    q,
                    sub: val("sub"),
                    state: val("state"),
                    postcode: val("postcode"),
                  },
          );
          if (token !== sequence || input.isConnected === false) return;
          options = [
            ...local,
            ...remote.filter((r) => !local.some((l) => l.addr === r.addr && l.sub === r.sub)),
          ].slice(0, 5);
          if (id === business && !live) options = local;
          index = -1;
          if (options.length) {
            if (name && id === "addr" && !options.some((r) => r.business))
              status.textContent = "Street matches only. Confirm the business and suburb.";
            render();
          } else
            status.textContent =
              id === business
                ? "Enter a street address to search the national index."
                : "No match. Check the spelling, street number and suburb.";
        } catch (err) {
          if (token === sequence) status.textContent = err.message;
        }
      }, 170);
    };
    input.onfocus = () => {
      if (input.value && !street.matched && id === "addr") input.oninput();
      if (id === "addr" && !input.value && $(business) && val(business).length >= 2) {
        const token = ++sequence;
        lookup({ business: val(business), q: "" })
          .then((rows) => {
            if (sequence !== token) return;
            options = [...(setup ? [] : savedMatches(val(business))), ...(live ? rows : [])].slice(
              0,
              5,
            );
            index = -1;
            if (options.length) render();
          })
          .catch(() => {});
      }
    };
    input.onblur = () => {
      sequence++;
      if (!list.hidden && options.length === 1 && id === "addr") {
        const result = options[0];
        const typed = normalise(val("addr"));
        if (
          typed === normalise(result.addr) ||
          typed === normalise([result.addr, result.sub, result.state, result.postcode].join(" "))
        )
          choose(result);
      }
      hide();
    };
    input.onkeydown = (e) => {
      if (list.hidden) return;
      if (!["Escape", "Enter", "ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return hide();
      if (e.key === "Enter") return choose(options[Math.max(0, index)]);
      index =
        (index + (e.key === "ArrowDown" ? 1 : index < 0 ? 0 : -1) + options.length) %
        options.length;
      render();
    };
  }
}
