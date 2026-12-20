import { test as base, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

// The national indexes live outside the checkout. Exercise the real lookup API
// with the one street used by the CSV test and an empty background tile index.
function setupIndexes(home: string) {
  const dir = join(home, ".runwise");
  mkdirSync(dir, { recursive: true });
  const indexes = {
    addresses: `CREATE TABLE streets(road TEXT, sub TEXT, state TEXT, postcode TEXT, points TEXT);
      INSERT INTO streets VALUES ('GOBURRA STREET','ROCKLEA','QLD','4106','[["56",-27540000,153000000]]')`,
    business: "CREATE TABLE business(key TEXT, name TEXT, addr TEXT, sub TEXT, post TEXT)",
    map: "CREATE TABLE tiles(id TEXT PRIMARY KEY, body BLOB)",
  };
  for (const [name, sql] of Object.entries(indexes)) {
    const db = new DatabaseSync(join(dir, name + ".sqlite"));
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
  }
}

// Every scenario owns its day revisions, onboarding state, roster and customers.
// Pages and API requests inside the same scenario still share one database.
export const test = base.extend({
  baseURL: async ({}, use, testInfo) => {
    const host = "127.0.0.1";
    const port = 18767 + testInfo.parallelIndex;
    const origin = "http://" + host + ":" + port;
    const home = testInfo.outputPath("home");
    setupIndexes(home);
    const child = spawn(process.execPath, ["--import", "tsx", "apps/api/start.ts"], {
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        PORT: String(port),
        APP_ORIGIN: origin,
        RUNWISE_MODE: "sqlite",
        RUNWISE_DB: ":memory:",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const closed = once(child, "close");
    const output = createInterface({ input: child.stdout });
    try {
      // Wait for this process to bind. Never send fixture writes to an unrelated listener.
      for await (const line of output) {
        if (line.includes(origin + "/Runwise.html")) {
          await use(origin);
          return;
        }
      }
      throw Error("Runwise test server exited before listening on " + origin);
    } finally {
      output.close();
      child.kill();
      await closed;
    }
  },
});

export { expect };
