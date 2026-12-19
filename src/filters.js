import { assigned, db, freightSummary } from "./model.js";
import { ui } from "./state.js";

function filtered() {
  return db.orders.filter(
    (o) =>
      (ui.page !== "dispatch" || (!o.cancelled && !assigned(o.id))) &&
      (!ui.filter.sub || ui.filter.sub === o.sub) &&
      (!ui.filter.tl || o.tl) &&
      (!ui.filter.ov || o.ov) &&
      (!ui.filter.kind || o.kind === ui.filter.kind) &&
      (!ui.filter.win || o.start || o.end) &&
      (!ui.filter.pj || o.pj) &&
      [
        o.id,
        o.name,
        o.sub,
        o.state,
        o.postcode,
        o.addr,
        o.person,
        o.phone,
        o.kind,
        freightSummary(o),
        o.tl ? "tail lift tailgate" : "",
        o.pj ? "pallet jack" : "",
        o.ov ? "oversize" : "",
        assigned(o.id)?.v,
      ]
        .join(" ")
        .toLowerCase()
        .includes(ui.q.toLowerCase().trim()),
  );
}
function selectable(o) {
  let r = assigned(o.id);
  return !(o.cancelled || r?.lock || r?.pub);
}

export { filtered, selectable };
