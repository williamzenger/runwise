import { expect, it } from "vitest";
import { Day } from "../../packages/validation/day.ts";
import { applyCommand, driverView, guardEvents } from "./pilot.ts";
const user = crypto.randomUUID(),
  date = "2027-01-08";
const sequence = <T>(n: number, fn: (i: number) => T) => Array.from({ length: n }, (_, i) => fn(i));
const plan = () =>
  Day.parse({
    off: [],
    next: 13,
    serial: 150,
    staff: [
      { name: "Driver 0", area: "", phone: "", licence: "HR", expiry: "", driverAccount: user },
    ],
    vehicles: sequence(12, (i) => ({ id: "T" + i, driver: "Driver " + i, cap: 14 })),
    orders: sequence(150, (i) => ({
      id: "C" + i,
      kind: i % 2 ? "Pickup" : "Delivery",
      name: "Site " + i,
      addr: "16 Example Street",
      sub: "Wacol",
      phone: "0400000000",
      person: "Alex",
      items: [{ type: "CTN", q: 1, l: 20, w: 20, h: 20, kg: 2 }],
    })),
    runs: sequence(12, (i) => ({
      id: i + 1,
      v: "T" + i,
      ids: sequence(i < 6 ? 13 : 12, (j) => "C" + (i + 12 * j)),
      start: 480,
      pub: i !== 11,
    })),
  });
const dispatch = { run: 1, driver: "Driver 0", vehicle: "T0", version: 1 };
it("scopes 150 jobs and 12 vehicles to a driver's published work", () => {
  const day = plan();
  expect(driverView(day, user)).toHaveLength(1);
  expect(driverView(day, user)[0].jobs).toHaveLength(13);
  expect(driverView(day, crypto.randomUUID())).toEqual([]);
  expect(driverView(day)).toHaveLength(11);
  expect(() => applyCommand(day, date, { ...dispatch, action: "start", run: 2 }, user)).toThrow(
    "Access denied",
  );
  expect(() => applyCommand(day, date, { ...dispatch, action: "start", version: 2 }, user)).toThrow(
    "Run changed",
  );
});
it("requires arrival, evidence and outcomes and keeps failed site notes", () => {
  const day = plan();
  const send = (action: Parameters<typeof applyCommand>[2]["action"], id = "C0") =>
    applyCommand(day, date, { ...dispatch, action, id }, user);
  send("start");
  send("rest");
  expect(() => send("arrive")).toThrow();
  expect(() => send("lunch")).toThrow();
  send("resume");
  expect(() => send("resume")).toThrow();
  expect(() => send("return")).toThrow();
  expect(() => send("fail")).toThrow();
  send("arrive");
  expect(() => send("complete")).toThrow();
  applyCommand(
    day,
    date,
    { ...dispatch, action: "fail", id: "C0", reason: "Site closed", comment: "Friday 13:30" },
    user,
  );
  expect(driverView(day, user)[0].jobs[0].failedAt).toBeTruthy();
  expect(day.customers?.[0].reports).toMatchObject([
    { day: "Friday", time: "13:30", comment: "Friday 13:30" },
  ]);
  expect(() => send("arrive")).toThrow();
  for (const id of day.runs[0].ids.slice(1)) {
    send("arrive", id);
    const cmd = {
      ...dispatch,
      id,
      action: "complete" as const,
      receiver: "Alex",
      photo: "data:image/jpeg;base64,/9j/2Q==",
    };
    expect(applyCommand(day, date, cmd, user)?.receiver).toBe("Alex");
    expect(() => applyCommand(day, date, cmd, user)).toThrow();
  }
  send("return");
  expect(day.runs[0].returned).toBeTruthy();
  expect(() => send("start")).toThrow();
  const changed = structuredClone(day);
  changed.runs[0].ids.push("C1");
  expect(() => guardEvents(day, changed, true)).toThrow();
  expect(() => guardEvents(plan(), day, true)).toThrow();
});
