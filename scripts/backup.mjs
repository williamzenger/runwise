import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, chmodSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { deepStrictEqual } from "node:assert";
const source = process.env.RUNWISE_DB || ".local/dispatch.sqlite";
const restore = process.argv[2];
mkdirSync(".local/backups", { recursive: true, mode: 0o700 });
const dest = resolve(
  restore
    ? ".local/restored-" + Date.now() + ".sqlite"
    : ".local/backups/dispatch-" + Date.now() + ".sqlite",
);
if (existsSync(dest)) throw Error("Destination already exists");
const db = new DatabaseSync(restore || source, { readOnly: true });
try {
  await backup(db, dest);
} finally {
  db.close();
}
chmodSync(dest, 0o600);
const check = new DatabaseSync(dest, { readOnly: true });
try {
  deepStrictEqual(check.prepare("pragma integrity_check").get().integrity_check, "ok");
  check.prepare("select count(*) from days").get();
  console.log(dest);
} finally {
  check.close();
}
