import type { Plan } from "./day.ts";
import { equipment, unavailable } from "../../src/roster.js";
import { getMetrics, isFlatbed } from "../../src/fleet.js";
import { isDeepStrictEqual } from "node:util";
// Recheck changed published jobs even if the web UI was bypassed.
// A later driver defect must still be recordable against an existing publication.
export function validatePublication(data: Plan, old: Plan) {
  const reject = () => {
    throw Object.assign(new Error("Invalid publication"), { statusCode: 422 });
  };
  for (const r of data.runs.filter((v) => v.pub)) {
    const was = old.runs.find((v) => v.id === r.id);
    const jobs = r.ids.map((id) => data.orders.find((o) => o.id === id)!);
    const previous = r.ids.map((id) => old.orders.find((o) => o.id === id));
    // Recording a stop outcome remains possible even after a breakdown.
    const dispatchFields = (o: (typeof jobs)[number] | undefined) => {
      if (!o) return null;
      const { history, failure, completedAt, arrived, proof, ...fields } = o;
      return fields;
    };
    if (
      isDeepStrictEqual(was, r) &&
      isDeepStrictEqual(jobs.map(dispatchFields), previous.map(dispatchFields))
    )
      continue;
    const v = equipment(
      data,
      data.vehicles.find((x) => x.id === r.v),
    );
    if (!v || unavailable(data, v) || data.off.includes(r.v) || !r.ids.length) reject();
    const load = { plt: 0, kg: 0, cube: 0 };
    const move = (o: (typeof jobs)[number], sign: number) => {
      const metrics = getMetrics(o.items);
      for (const k of ["plt", "kg", "cube"] as const) load[k] += sign * metrics[k];
      if (load.plt > (v.cap ?? 0) || (v.kg && load.kg > v.kg) || (v.cube && load.cube > v.cube))
        reject();
    };
    for (const o of jobs) {
      if ((o.tl && !v.tl) || (o.pj && !(v.pj ?? v.tl)) || (o.ov && !isFlatbed(v))) reject();
      if (
        o.items.some(
          (i) =>
            i.l > (v.lengthCm ?? Infinity) ||
            i.w > (v.widthCm ?? Infinity) ||
            i.h > (v.heightCm ?? Infinity) ||
            (!o.ov && i.type === "CTN" && isFlatbed(v)),
        )
      )
        reject();
      if (o.kind === "Delivery") move(o, 1);
    }
    for (const o of jobs) if (!o.failure) move(o, o.kind === "Pickup" ? 1 : -1);
  }
}
