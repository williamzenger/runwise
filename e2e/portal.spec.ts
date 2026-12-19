import { test, expect } from "@playwright/test";
test("fresh workspace can reach every primary control", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/Runwise.html");
  await expect(page.getByRole("heading", { name: "Freight", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText("Your first dispatch")).toBeVisible();
  await page.locator("[data-go=close]").first().click();
  await page.locator("[data-go=taskType][data-id=Pickup]").click();
  await expect(page.locator("[data-id=Pickup]")).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-go=depot]").click();
  await expect(page.locator("#company")).toBeVisible();
  await page.locator("#company").fill("Test organisation");
  await page.locator("#dispatcher").fill("Test dispatcher");
  await page.locator("#addr").fill("56 Goburra Street");
  await page.locator("#sub").fill("Rocklea");
  await page.locator("[data-go=setdepot]").click();
  await expect(page.locator("[data-go=vehicleForm]")).toBeVisible();
  await page.locator("[data-go=vehicleForm]").first().click();
  await page.locator("#reg").fill("HR01");
  await page.locator("[data-go=saveVehicle]").click();
  await expect(page.locator("[data-go=pair]")).toBeVisible();
  await page.locator("[data-go=close]").first().click();
  await expect(page.locator("#saveStatus")).toHaveText("Saved locally");
  await page.locator("[data-go=nav][data-id=dispatch]").click();
  await expect(page.locator("canvas.atlas")).toBeVisible();
  expect(errors).toEqual([]);
});
test("working day across management, freight, dispatch, publishing, PDF and reload", async ({
  page,
  request,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const date = "2026-12-20";
  const { gunzipSync } = await import("node:zlib");
  const { readFileSync } = await import("node:fs");
  const model = await import("../src/model.js");
  const { fleet } = await import("../src/fleet.js");
  model.initialise(
    JSON.parse(gunzipSync(readFileSync("assets/brisbane.json.gz")).toString()),
    null,
  );
  const day = {
    ...model.seed(),
    company: "Fixture",
    dispatcher: "Fixture",
    depot: model.depot,
    vehicles: fleet.slice(0, 7),
  };
  const response = await request.put("/api/days/" + date, {
    headers: { origin: baseURL! },
    data: { revision: 0, data: day },
  });
  expect(response.status()).toBe(200);
  await page.goto("/Runwise.html?date=" + date);
  await expect(page.locator("tbody tr")).toHaveCount(20, { timeout: 15000 });
  const tap = (action: string) =>
    page
      .locator('[data-go="' + action + '"]')
      .first()
      .click({ timeout: 4500 });
  for (const id of ["vehicles", "drivers", "customers", "pda", "calendar"]) {
    await page.locator('aside [data-id="' + id + '"]').click();
    await expect(page.getByRole("dialog")).toBeVisible();
    if (id === "vehicles") {
      await page.locator("[data-id=trailers]").click();
      await expect(page.getByText("Semi-trailers", { exact: true })).toBeVisible();
    }
    await tap("close");
  }
  await tap("new");
  await expect(page.locator("#name")).toBeVisible();
  await expect(page.locator("#phone")).toBeVisible();
  await expect(page.locator("#start option")).toHaveCount(97);
  await page.locator("#items select").selectOption("CTN");
  await tap("additem");
  await expect(page.locator("#items select")).toHaveCount(2);
  await expect(page.locator("#items select").last()).toHaveValue("PLT");
  await tap("close");
  await page.locator("[data-go=taskType][data-id=Pickup]").click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.locator("[data-go=nav][data-id=dispatch]").click();
  await expect(page.locator(".runhead")).toHaveCount(3);
  await tap("adjust");
  await page.locator("#extra").fill("1");
  await tap("setTiming");
  await expect(page.getByRole("heading", { name: /Run sheet/ })).toBeVisible();
  await tap("close");
  await tap("review");
  await tap("publish");
  const download = page.waitForEvent("download", { timeout: 10000 });
  await tap("print");
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.locator("#saveStatus")).toHaveText("Saved locally");
  await page.reload();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await page.locator("[data-go=nav][data-id=dispatch]").click();
  await page.locator("[data-go=tab][data-id=Published]").click();
  await expect(page.locator("[data-go=addJobs]").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("cloud onboarding requests only the company name with a verified session", async ({
  page,
}) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  await page.route("https://fixture.supabase.co/**", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("button", { name: "Register" })).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem(
      "sb-fixture-auth-token",
      JSON.stringify({
        access_token: "test-token",
        refresh_token: "test-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "test-user" },
      }),
    ),
  );
  await page.route("**/api/memberships", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/organisations", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer test-token");
    expect(route.request().postDataJSON()).toEqual({ name: "Fixture Freight" });
    await route.fulfill({ status: 409, json: {} });
  });
  await page.reload();
  await page.getByLabel("Company name").fill("Fixture Freight");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("alert")).toContainText("already belong");
});
