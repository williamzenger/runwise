// Production smoke check. Use a fresh browser context, no account and no writes.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const origin = new URL(process.argv[2]).origin;
assert.ok(origin.startsWith("https://"));
const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 850 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.name));
    const response = await page.goto(origin, { waitUntil: "domcontentloaded" });
    assert.equal(response.status(), 200);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByText("Create an account")).toHaveCount(0);
    assert.deepEqual(errors, []);
    const status = await (await context.request.get(origin + "/api/status")).json();
    assert.equal(status.inviteOnly, true);
    assert.equal(status.mode, "supabase");
    assert.equal((await context.request.get(origin + "/readyz")).status(), 200);
    for (const path of [
      "/api/memberships",
      "/api/driver/2026-12-20",
      "/api/days/2026-12-20",
      "/api/map/0/1/-1",
      "/api/proofs/2026-12-20/TEST",
    ]) {
      assert.equal((await context.request.get(origin + path)).status(), 403);
    }
    console.log(width, "login page and anonymous access checks passed");
    await context.close();
  }
} finally {
  await browser.close();
}
