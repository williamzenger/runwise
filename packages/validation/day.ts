import { z } from "zod";
const id = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^<>"&]+$/);
const item = z.looseObject({
  type: id,
  q: z.int().positive(),
  kg: z.number().positive(),
  l: z.number().positive(),
  w: z.number().positive(),
  h: z.number().positive(),
});
const time = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional();
const order = z
  .looseObject({
    id,
    kind: z.enum(["Pickup", "Delivery"]),
    name: z.string().min(1),
    addr: z.string().min(1),
    sub: z.string().min(1),
    items: z.array(item).min(1),
    start: time,
    end: time,
    person: z.string().optional(),
    phone: z.string().optional(),
  })
  .refine((o) => !o.start || !o.end || o.start < o.end);
const vehicle = z.looseObject({
  id,
  driver: z.string().optional(),
  trailer: z.string().optional(),
  cap: z.int().positive().nullable().optional(),
});
const run = z.looseObject({
  id: z.int().positive(),
  ids: z.array(id),
  v: id,
  start: z.int().min(0).max(1439),
  pub: z.boolean().optional(),
  version: z.int().positive().optional(),
});
export const Day = z
  .looseObject({
    vehicles: z.array(vehicle),
    trailers: z.array(z.looseObject({ id })).optional(),
    drivers: z.array(z.string()).optional(),
    orders: z.array(order),
    runs: z.array(run),
    off: z.array(id),
    serial: z.int().nonnegative(),
    next: z.int().nonnegative(),
    customers: z.array(z.looseObject({ key: z.string().min(1) })).optional(),
  })
  .superRefine((d, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const unique = (list: (string | number)[]) => {
      const set = new Set(list);
      if (set.size !== list.length) issue("Duplicate identifier or assignment");
      return set;
    };
    const vehicles = unique(d.vehicles.map((v) => v.id)),
      orders = unique(d.orders.map((o) => o.id));
    unique(d.runs.map((r) => r.id));
    unique(d.runs.flatMap((r) => r.ids));
    unique(d.vehicles.flatMap((v) => (v.driver ? [v.driver] : [])));
    unique(d.vehicles.flatMap((v) => (v.trailer ? [v.trailer] : [])));
    for (const r of d.runs) {
      if (!vehicles.has(r.v) || r.ids.some((i) => !orders.has(i)))
        issue("Unknown vehicle or consignment");
      if (r.pub && !r.ids.length) issue("Cannot publish an empty run");
      if (d.runs.filter((b) => r.v === b.v).length > 3) issue("Too many runs for this vehicle");
    }
  });
export const Change = z.object({ revision: z.int().nonnegative(), data: Day });
export type Plan = z.infer<typeof Day>;
export function requireContacts(plan: Plan, old?: Plan) {
  for (const o of plan.orders) {
    const prior = old?.orders.find((a) => a.id === o.id);
    if (
      (!o.phone?.trim() || !o.person?.trim()) &&
      (!prior ||
        prior.phone !== o.phone ||
        prior.person !== o.person ||
        prior.name !== o.name ||
        prior.addr !== o.addr)
    )
      throw Object.assign(Error("Missing contact"), { statusCode: 422 });
  }
}
