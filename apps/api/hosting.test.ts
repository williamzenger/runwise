import { expect, it, vi } from "vitest";
import { hosting, verifyIndexes } from "./hosting.ts";
import { server } from "./server.ts";
const pilot = {
  RUNWISE_DEPLOYMENT: "pilot",
  RUNWISE_MODE: "supabase",
  RUNWISE_GEO_DIR: "/opt/runwise/geo",
  APP_ORIGIN: "https://pilot.example.com",
  RUNWISE_PILOT_ORG: crypto.randomUUID(),
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  DATABASE_URL:
    "postgresql://postgres.example:sample@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
};
it("binds only loopback and rejects unsafe pilot configuration", () => {
  expect(hosting(pilot, false).host).toBe("127.0.0.1");
  expect(hosting({ ...pilot, APP_ORIGIN: "https://192.0.2.1" }, false).pilotOrg).toBe(
    pilot.RUNWISE_PILOT_ORG,
  );
  for (const changes of [
    { RUNWISE_MODE: "sqlite" },
    { APP_ORIGIN: "http://example.org" },
    { RUNWISE_PILOT_ORG: "" },
    { RUNWISE_GEO_DIR: "." },
    { SUPABASE_URL: "https://other.supabase.co" },
  ])
    expect(() => hosting({ ...pilot, ...changes }, false)).toThrow();
  expect(() => hosting(pilot, true)).toThrow();
  expect(() => verifyIndexes("/does-not-exist")).toThrow();
});
it("exposes only public settings and denies anonymous work and workspace creation", async () => {
  for (const [name, value] of Object.entries(pilot)) vi.stubEnv(name, value);
  const api = server(pilot.APP_ORIGIN, ":memory:", "supabase", pilot.RUNWISE_PILOT_ORG);
  try {
    const headers = { host: "pilot.example.com", origin: pilot.APP_ORIGIN };
    const status = await api.inject({ url: "/api/status", headers });
    expect(status.json().inviteOnly).toBe(true);
    expect(status.body).not.toContain(pilot.RUNWISE_PILOT_ORG);
    expect(status.body).not.toContain("postgresql");
    expect((await api.inject({ url: "/healthz", headers })).statusCode).toBe(200);
    expect(
      (await api.inject({ url: "/api/organisations", method: "POST", headers })).statusCode,
    ).toBe(403);
    for (const url of [
      "/api/memberships",
      "/api/days/2026-12-20",
      "/api/driver/2026-12-20",
      "/api/proofs/2026-12-20/ABC",
      "/api/network",
      "/api/map/0/12/-1",
    ])
      expect((await api.inject({ url, headers })).statusCode).toBe(403);
  } finally {
    await api.close();
    vi.unstubAllEnvs();
  }
});

it("requires a separate matching project for local cloud development", () => {
  const ref = "abcdefghijklmnopqrst";
  const env = {
    RUNWISE_MODE: "supabase",
    RUNWISE_DEV_PROJECT: ref,
    SUPABASE_URL: "https://" + ref + ".supabase.co",
    DATABASE_URL: "postgresql://postgres:demo@db." + ref + ".supabase.co:5432/postgres",
  };
  expect(hosting({}, true).pilotOrg).toBeUndefined();
  for (const dev of [true, false]) {
    expect(hosting(env, dev).host).toBe("127.0.0.1");
    for (const change of [
      { RUNWISE_DEV_PROJECT: "" },
      { DATABASE_URL: pilot.DATABASE_URL },
      { DATABASE_URL: env.DATABASE_URL + "?host=other" },
      { SUPABASE_URL: pilot.SUPABASE_URL },
    ])
      expect(() => hosting({ ...env, ...change }, dev)).toThrow();
  }
});
