import type { Plan } from "../../packages/validation/day.ts";
import { denied } from "./postgres.ts";
export function visibleDay(p: Plan, role: string) {
  if (role === "owner" || role === "manager") return p;
  if (role === "dispatcher") {
    const { staff, shifts, ...operations } = p;
    return operations;
  }
  if (role !== "viewer") throw denied();
  return {
    runs: p.runs.map((r) => ({ id: r.id, v: r.v, start: r.start, pub: !!r.pub, ids: r.ids })),
    orders: p.orders.map((o) => ({
      id: o.id,
      kind: o.kind,
      sub: o.sub,
      status: o.cancelled
        ? "Cancelled"
        : o.completedAt
          ? "Completed"
          : o.failure
            ? "Failed"
            : p.runs.some((r) => r.ids.includes(o.id))
              ? "Assigned"
              : "Unassigned",
    })),
  };
}
export function restorePrivateFields(p: Plan, previous: Plan, role: string) {
  if (role === "owner" || role === "manager") return;
  if (role !== "dispatcher" || p.staff || p.shifts) throw denied();
  if (previous.staff) p.staff = previous.staff;
  if (previous.shifts) p.shifts = previous.shifts;
}
