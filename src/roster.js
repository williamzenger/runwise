export const bodies = [
  "Tautliner",
  "Flat top",
  "Drop deck",
  "Low loader",
  "Extendable",
  "Pantech",
  "Refrigerated van",
  "Skel",
  "Sideloader",
  "Tipper",
  "Tanker",
];
export function ensureRoster(day) {
  if (!day.vehicles) return;
  day.drivers ??= [];
  day.trailers ??= [];
  day.leave ??= [];
  for (const v of day.vehicles) {
    if (v.driver && !day.drivers.includes(v.driver)) day.drivers.push(v.driver);
    if (v.type === "Prime mover + trailer") {
      v.type = "Prime mover";
      v.trailer = v.id + "-ST";
      while (day.trailers.some((t) => t.id === v.trailer)) v.trailer += "1";
      day.trailers.push({ id: v.trailer, body: bodies[0], cap: v.cap || 22, tl: v.tl });
    }
  }
}
export function equipment(day, v) {
  if (v.type !== "Prime mover") return v;
  const trailer = day.trailers?.find((t) => t.id === v.trailer);
  return { ...v, cap: trailer?.cap || null, tl: !!trailer?.tl, body: trailer?.body };
}
export function unavailable(day, v) {
  if (!day.vehicles) return "";
  if (!v.driver || day.leave?.includes(v.driver)) return "Assign an available driver";
  if (v.defect || v.prestart?.condition === "Defect • offline") return "Vehicle failed pre-start";
  if (v.type === "Prime mover") {
    const t = day.trailers?.find((t) => t.id === v.trailer);
    if (!t || t.off) return "Assign an available semi-trailer";
    if (["Skel", "Sideloader", "Tipper", "Tanker"].includes(t.body))
      return "Specialist trailer · general freight unavailable";
  }
  return "";
}
export function pair(day, v, driver, trailer, regular) {
  if (driver && (!day.drivers.includes(driver) || day.leave.includes(driver)))
    throw Error("Choose an available driver.");
  if (trailer && !day.trailers.some((t) => t.id === trailer && !t.off))
    throw Error("Choose an available trailer.");
  for (const w of day.vehicles) {
    if (w === v) continue;
    if ((driver && w.driver === driver) || (trailer && w.trailer === trailer))
      throw Error("Already assigned. Unpair the other vehicle first.");
    if (
      regular &&
      ((driver && (w.regular?.driver ?? w.driver) === driver) ||
        (trailer && (w.regular?.trailer ?? w.trailer) === trailer))
    )
      throw Error("Already on another regular pairing. Clear that default first.");
  }
}
export function assignPair(v, driver, trailer, regular) {
  if (regular) delete v.regular;
  else v.regular ??= { driver: v.driver, trailer: v.trailer || "" };
  Object.assign(v, { driver, trailer });
}
export function defaults({ vehicles, depot, company, dispatcher, drivers, trailers, staff }) {
  return {
    vehicles: vehicles.map(({ regular, prestart, ...v }) => ({ ...v, ...regular })),
    depot,
    company,
    dispatcher,
    ...(staff ? { staff } : {}),
    drivers,
    trailers: trailers?.map(({ off, ...t }) => t),
  };
}
