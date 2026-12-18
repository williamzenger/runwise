import { web } from "./view.js";
import ICONS from "../assets/icons.json";
import { ui } from "./state.js";
import { isPick } from "./model.js";
import { calc } from "./runs.js";
import { formatTime } from "./utils.js";

const $ = (id) => document.getElementById(id) || document.getElementById("rw-" + id),
  el = (s, p = document) => p.querySelector(s),
  all = (s, p = document) => Array.from(p.querySelectorAll(s));
const escapeHtml = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (k) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[k],
  );
const icon = (n, s = 17) =>
  '<svg class="ic" width="' +
  s +
  '" height="' +
  s +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  (ICONS[n] || ICONS.Circle) +
  "</svg>";
const action = (go, id = "") => ' data-go="' + go + '" data-id="' + escapeHtml(id) + '" ';
const button = (go, iconName, label = "", cls = "", id = "", attr = "") =>
  '<button type="button" class="' +
  (label ? "btn " : "sq ") +
  cls +
  '" ' +
  action(go, id) +
  attr +
  ">" +
  (iconName ? icon(iconName, label ? 16 : 17) : "") +
  label +
  "</button>";
const iconButton = (go, iconName, title, id = "", cls = "plain") =>
  button(
    go,
    iconName,
    "",
    cls,
    id,
    'title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title) + '"',
  );
const tag = (label, cls = "", ic = "") =>
  '<span class="tag ' + cls + '">' + (ic ? icon(ic, 13) : "") + label + "</span>";
const count = (num, cls = "") => '<span class="count ' + cls + '">' + num + "</span>";
const sep = '<span class="sep"></span>',
  label = (a, b) =>
    '<div class="between detailrow"><span class="muted">' + a + "</span><b>" + b + "</b></div>";
const title = (t, n) => '<div class="row"><h2>' + t + "</h2>" + count(n) + "</div>";
const search = () =>
  '<label class="ctrl grow">' +
  icon("Search") +
  '<input id="search" type="search" autocomplete="off" placeholder="' +
  (ui.page === "dispatch" ? "Search freight…" : "Search connote, customer, suburb…") +
  '" value="' +
  escapeHtml(ui.q) +
  '"></label>';
const flags = (o) =>
  (o.failure ? tag("Failed", "red") : "") +
  (o.offNetwork ? tag("Outside local map", "amber") : "") +
  (o.tl ? tag("Tail lift", "amber", "ArrowUp") : "") +
  (o.forklift ? tag("Forklift on site", "green") : "") +
  (o.pj ? tag("Pallet jack", "amber") : "") +
  (o.ov ? tag("Oversize", "red") : "") +
  (isPick(o) ? tag("Pickup", "purple", "ArrowUpRight") : "");
const windowLabel = (o) =>
  o.start && o.end
    ? o.start + "–" + o.end
    : o.end
      ? "By " + o.end
      : o.start
        ? "From " + o.start
        : "Anytime";
const empty = (s, t = "", i = "Inbox") =>
  '<div class="empty">' + icon(i, 33) + "<h3>" + s + "</h3><p>" + t + "</p></div>";
const tabBtn = (id, t, n, active) =>
  '<button class="tab ' +
  (active ? "on" : "") +
  '" ' +
  action("tab", id) +
  ">" +
  t +
  (n != null ? count(n) : "") +
  "</button>";
const mark = (v) => (v ? "checked" : "");
const checkBox = (id = "", disabled = false) =>
  '<input type="checkbox" aria-label="Select ' +
  (id || "all visible") +
  '" data-pick="' +
  id +
  '" ' +
  (id ? mark(ui.picked.has(id)) : 'id="allPick"') +
  " " +
  (disabled ? "disabled" : "") +
  ">";
const filterBtn = () =>
  iconButton(
    "filters",
    "SlidersHorizontal",
    "Filter freight",
    "",
    Object.keys(ui.filter).length ? "primary" : "",
  );
function closePop() {
  $("menu").innerHTML = "";
}
function pop(target, body) {
  let b = target.getBoundingClientRect(),
    m = $("menu");
  m.innerHTML = '<div class="popup">' + body + "</div>";
  let p = m.firstChild;
  p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 9, b.left)) + "px";
  p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, b.bottom + 5)) + "px";
}
const menuItem = (a, ic, t, id, cl = "") =>
  '<button class="nav ' + cl + '" ' + action(a, id) + ">" + icon(ic, 16) + t + "</button>";
function modal(t, body, foot = "", cls = "", sub = "", screen = "", value = null) {
  closePop();
  if (web) return web.modal({ title: t, body, foot, cls, sub, screen, value });
  $("overlay").innerHTML =
    '<div class="shade"><div role="dialog" aria-modal="true" class="dialog column ' +
    cls +
    '"><div class="between modalhead"><div><h2>' +
    t +
    "</h2>" +
    (sub ? '<div class="muted small">' + sub + "</div>" : "") +
    "</div>" +
    iconButton("close", "X", "Close") +
    '</div><div class="modalbody scroll">' +
    body +
    '<div id="err" role="alert"></div></div>' +
    (foot ? '<div class="row footer wrap">' + foot + "</div>" : "") +
    "</div></div>";
}
function error(msg) {
  $("err").textContent = msg;
  $("err").scrollIntoView({ block: "nearest" });
}
function closeModal() {
  if (web) web.close();
  else $("overlay").innerHTML = "";
  closePop();
}
let timeout;
function say(msg) {
  $("toast").innerHTML = '<div class="row">' + icon("Info", 16) + escapeHtml(msg) + "</div>";
  clearTimeout(timeout);
  timeout = setTimeout(() => ($("toast").innerHTML = ""), 3600);
}
const ok = (a, t, id = "", ic = "") =>
  button("close", "", "Cancel") + button(a, ic, t, "primary", id);
const info = (text, cls = "") =>
  '<div class="info row ' + cls + '">' + icon("Info", 17) + "<div>" + text + "</div></div>";
function choice(s, arr, val, blank) {
  return (
    '<select class="inp" id="' +
    s +
    '">' +
    (blank ? '<option value="">' + blank + "</option>" : "") +
    arr
      .map((a) => {
        let [v, n] = Array.isArray(a) ? a : [a, a];
        return (
          '<option value="' +
          escapeHtml(v) +
          '" ' +
          (v === val ? "selected" : "") +
          ">" +
          escapeHtml(n) +
          "</option>"
        );
      })
      .join("") +
    "</select>"
  );
}
const field = (name, input, cls = "") =>
  '<label class="field ' + cls + '">' + name + input + "</label>";
const val = (id) => $(id).value.trim();
const inp = (id, v = "", placeholder = "", type = "text", extra = "") =>
  '<input class="inp" id="' +
  id +
  '" type="' +
  type +
  '" placeholder="' +
  escapeHtml(placeholder) +
  '" value="' +
  escapeHtml(v) +
  '" ' +
  extra +
  ">";
const rows = (arr) => '<div class="detailrows">' + arr.map((a) => label(...a)).join("") + "</div>";
const note = (r) => {
  let c = calc(r);
  return (
    '<div class="small muted">' +
    c.stops.length +
    (c.stops.length === 1 ? " stop" : " stops") +
    " · " +
    c.km +
    " km · " +
    formatTime(r.start) +
    "–" +
    formatTime(c.now) +
    "</div>"
  );
};

export {
  $,
  action,
  all,
  button,
  checkBox,
  choice,
  closeModal,
  closePop,
  count,
  el,
  empty,
  error,
  escapeHtml,
  field,
  filterBtn,
  flags,
  icon,
  iconButton,
  info,
  inp,
  mark,
  menuItem,
  modal,
  note,
  ok,
  pop,
  rows,
  say,
  search,
  sep,
  tabBtn,
  tag,
  title,
  val,
  windowLabel,
};
