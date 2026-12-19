// Exercise the same tenant role and serializers as the API, without committing test records.
import { applyCommand, driverView } from "./pilot.ts";
import { connect } from "./connection.ts";
import { read, save, scoped } from "./postgres.ts";
import { Day } from "../../packages/validation/day.ts";
import { z } from "zod";
import assert from "node:assert/strict";
const who = {
  org: z.uuid().parse(process.env.IMPORT_ORG_ID),
  user: z.uuid().parse(process.env.IMPORT_OWNER_ID),
};
const db = connect(process.env.DATABASE_URL || "");
const rollback = new Error("intentional rollback");
const day = "2098-01-01";
const driverAccount = crypto.randomUUID();
const job = {
  id: "TEST1",
  kind: "Delivery",
  name: "Test",
  addr: "Test address",
  sub: "Test",
  person: "Test",
  phone: "000",
  items: [{ type: "PLT", q: 1, l: 120, w: 120, h: 100, kg: 10 }],
};
const data = Day.parse({
  vehicles: [{ id: "T1", driver: "Test", cap: 14 }],
  drivers: ["Test"],
  trailers: [],
  staff: [
    {
      driverAccount,
      name: "Test",
      licence: "HR",
      expiry: "",
      phone: "",
      area: "Test",
      standard: 8,
    },
  ],
  shifts: [{ name: "Test", standard: 8, start: "07:00", end: "16:00", rest: 30 }],
  orders: [job, { ...job, id: "TEST2", cancelled: "Cancelled" }],
  runs: [{ id: 1, ids: ["TEST1"], v: "T1", pub: true, start: 420 }],
  off: [],
  serial: 1,
  next: 3,
});
try {
  await db
    .transaction((q) =>
      scoped(q, who, true, async () => {
        const previous = await read(q, who.org, day);
        assert.equal(previous.revision, 0);
        assert.equal(await save(q, who, day, 0, data), 1);
        const check = await read(q, who.org, day);
        for (const field of ["staff", "shifts", "orders", "runs"] as const)
          assert.deepEqual(check.data[field], data[field]);
        const next = await read(q, who.org, "2098-01-02");
        assert.deepEqual(next.data.staff, data.staff);
        assert.equal(next.data.shifts, undefined);
        assert.equal(driverView(check.data, driverAccount).length, 1);
        const command = { run: 1, version: 1, vehicle: "T1", driver: "Test", id: "TEST1" };
        applyCommand(check.data, day, { ...command, action: "start" }, driverAccount);
        applyCommand(check.data, day, { ...command, action: "arrive" }, driverAccount);
        const proof = applyCommand(
          check.data,
          day,
          {
            ...command,
            action: "complete",
            receiver: "Test",
            photo: "data:image/jpeg;base64,/9j/2Q==",
          },
          driverAccount,
        );
        assert.ok(proof);
        applyCommand(check.data, day, { ...command, action: "return" }, driverAccount);
        assert.equal(await save(q, who, day, 1, check.data), 2);
        await q("insert into runwise.delivery_proofs values($1,$2,$3,$4)", [
          who.org,
          day,
          proof.id,
          proof,
        ]);
        assert.equal((await read(q, who.org, day)).data.orders[0].proof, true);
        assert.equal(
          (
            await q(
              "select evidence from runwise.delivery_proofs where org=$1 and day=$2 and connote=$3",
              [who.org, day, proof.id],
            )
          ).rows[0].evidence.receiver,
          "Test",
        );
        throw rollback;
      }),
    )
    .catch((e) => {
      if (e !== rollback) throw e;
    });
  await db.transaction((q) =>
    scoped(q, who, false, async () => {
      assert.equal((await read(q, who.org, day)).revision, 0);
      assert.equal(
        (await q("select 1 from runwise.delivery_proofs where org=$1 and day=$2", [who.org, day]))
          .rows.length,
        0,
      );
    }),
  );
  console.log("Scoped dispatch and POD round trip and rollback verified.");
} catch {
  console.error(
    "Dispatch verification failed. Check project configuration, access and unused test dates.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
