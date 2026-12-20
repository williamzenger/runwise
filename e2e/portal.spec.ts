import { test, expect } from "./fixtures";
// Deliberately use the same day in both scenarios to catch database leakage.
const workingDay = "2026-12-20";
test("fresh workspace can reach every primary control", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(workingDay + "T12:00:00"));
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
  const date = workingDay;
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
  await page.locator("#extra").fill("110");
  await tap("setTiming");
  await expect(page.getByRole("heading", { name: /Run sheet/ })).toBeVisible();
  await tap("close");
  await tap("review");
  await tap("publish");
  const download = page.waitForEvent("download", { timeout: 10000 });
  await tap("print");
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.locator("#saveStatus")).toHaveText("Saved locally");
  const published = await (await request.get("/api/driver/" + date)).json();
  expect(
    published.find((r: any) => r.run === 1).schedule.breaks.map((b: any) => b.minutes),
  ).toEqual([15, 30]);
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

test("dispatch exception, cross-day rebook, labels, site and driver records", async ({
  page,
  request,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  const { gunzipSync } = await import("node:zlib");
  const { readFileSync } = await import("node:fs");
  const model = await import("../src/model.js");
  const { fleet } = await import("../src/fleet.js");
  model.initialise(
    JSON.parse(gunzipSync(readFileSync("assets/brisbane.json.gz")).toString()),
    null,
  );
  const fixture = model.seed();
  const day = "2027-01-08",
    next = "2027-01-09";
  const order = fixture.orders[0];
  const data = {
    ...fixture,
    depot: model.depot,
    company: "Test",
    orders: [order],
    drivers: [fleet[0].driver],
    vehicles: [fleet[0]],
    trailers: [],
    runs: [{ id: 1, v: fleet[0].id, start: 450, pub: true, color: "#2563eb", ids: [order.id] }],
  };
  const res = await request.put("/api/days/" + day, {
    headers: { origin: baseURL! },
    data: { revision: 0, data },
  });
  expect(res.status()).toEqual(200);
  await page.goto("/Runwise.html?date=" + day);
  const tap = async (key: string) =>
    page
      .locator("[data-go=" + key + "]")
      .first()
      .click();
  const nav = async (key: string) => page.locator("aside [data-id=" + key + "]").click();
  const fill = async (k: string, v: string) => page.locator("#" + k).fill(v);
  const saved = async () => expect(page.locator("#saveStatus")).toHaveText("Saved locally");
  await nav("drivers");
  await tap("staffProfile");
  await fill("area", "Wacol");
  await page.locator("#licence").selectOption("HR");
  await expect(page.locator("#clockIn")).toHaveCount(0);
  await fill("driverName", "Taylor North");
  await tap("saveStaffProfile");
  await saved();
  await tap("close");
  await nav("vehicles");
  await tap("profile");
  await tap("maintenance");
  await fill("expires", "2027-01-09");
  await tap("saveMaintenance");
  await expect(page.getByText(/Rego due in 1d/)).toBeVisible();
  await tap("close");
  await nav("pda");
  await tap("fail");
  await fill("comment", "Friday 1:30 pm close");
  await tap("report");
  await tap("client");
  await expect(page.locator("#Friday")).toHaveValue("13:30");
  await expect(page.locator("#Friday option")).toHaveCount(97);
  await page.locator("#openFriday").selectOption("08:15");
  await tap("prefSave");
  await saved();
  await tap("close");
  await tap("detail");
  await tap("duplicateJob");
  await fill("connote", "COPY1");
  await tap("savefreight");
  await saved();
  await page.locator("tr[data-id=COPY1]").click();
  const download = page.waitForEvent("download");
  await tap("labels");
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.load(readFileSync(await (await download).path()));
  expect(pdf.getPageCount()).toBe(5);
  await tap("cancelJob");
  await fill("cancelReason", "Test cancellation");
  await tap("cancelConfirm");
  await saved();
  await page.reload();
  await expect(page.locator("tr[data-id=COPY1]")).toContainText("Cancelled");
  await page.locator("tr[data-id=" + order.id + "]").click();
  await tap("retryJob");
  await fill("retryDay", next);
  await tap("retryConfirm");
  await expect(page.locator("#connote")).toBeVisible();
  await fill("connote", "RETRY1");
  await tap("savefreight");
  await saved();
  await tap("detail");
  await expect(page.getByRole("dialog")).toContainText("Rebook from " + order.id);
  await tap("close");
  await nav("drivers");
  await tap("staffProfile");
  await expect(page.locator("#area")).toHaveValue("Wacol");
  await expect(page.locator("#driverName")).toHaveValue("Taylor North");
  await page.locator("#staffDay").selectOption(day);
  await expect(page.locator("#staffLog")).toContainText(order.id);
  await tap("close");
  await nav("drivers");
  await tap("driverImport");
  await page.locator("#pairFile").setInputFiles({
    name: "drivers.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Driver name,Licence class,Preferred area\nJamie Taylor,HR,South"),
  });
  await expect(page.locator("#pairPreview")).toContainText("Jamie Taylor");
  await page.locator("#pairConfirm").click();
  await expect(page.getByRole("dialog")).toContainText("Jamie Taylor");
  await tap("close");
  await nav("customers");
  await page.locator('[data-go=addSite][data-id]:not([data-id=""])').first().click();
  await fill("addr", "346 Progress Road");
  await fill("sub", "Wacol");
  await fill("person", "Jamie");
  await fill("phone", "0400000000");
  await tap("createSite");
  await page.locator("#closedFriday").check();
  await tap("prefSave");
  await saved();
  await expect(page.getByRole("dialog")).toContainText("Closed Friday");
  expect(errors).toEqual([]);
});

test("single membership opens directly, multiple memberships prompt and supervisor has no edit controls", async ({
  page,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  await page.route("https://fixture.supabase.co/**", (r) => r.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.evaluate(() =>
    localStorage.setItem(
      "sb-fixture-auth-token",
      JSON.stringify({
        access_token: "fixture",
        refresh_token: "refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "id" },
      }),
    ),
  );
  const m = { org: "one", name: "Example", role: "viewer" };
  await page.route("**/api/memberships", (r) => r.fulfill({ json: [m] }));
  await page.route("**/api/days/*", (r) => r.fulfill({ json: { data: { orders: [], runs: [] } } }));
  await page.reload();
  await expect(page.getByText("Example · Operations overview")).toBeVisible();
  await expect(page.getByText("Add freight")).toHaveCount(0);
  await page.evaluate(() => sessionStorage.clear());
  await page.route("**/api/memberships", (r) =>
    r.fulfill({ json: [m, { ...m, org: "two", name: "Second" }] }),
  );
  await page.reload();
  await expect(page.getByText("Choose your organisation")).toBeVisible();
});
test("password recovery requests a link and confirms a replacement password", async ({
  page,
  baseURL,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  let updated = false;
  await page.route("https://fixture.supabase.co/**", (r) => {
    const req = r.request();
    if (req.url().includes("/recover"))
      expect(decodeURIComponent(req.url())).toContain(baseURL + "/Runwise.html?reset=1");
    if (req.method() === "PUT") {
      expect(req.postDataJSON().password).toBe("new-test-pass");
      updated = true;
    }
    return r.fulfill({
      json: { id: "fixture", email: "test@example.com", app_metadata: {}, user_metadata: {} },
    });
  });
  await page.goto("/");
  await page.getByText("Forgot password?").click();
  await page.getByLabel("Email").fill("test@example.com");
  await page.getByText("Send reset link").click();
  await expect(page.getByRole("status")).toContainText("check your inbox");
  await page.goto(
    "/Runwise.html?reset=1#access_token=fixture&refresh_token=refresh&expires_in=3600&token_type=bearer&type=recovery",
  );
  await page.getByLabel("New password").fill("new-test-pass");
  await page.getByLabel("Confirm password").fill("new-test-pass");
  await page.getByText("Update password").click();
  await expect(page.getByText(/Password updated/)).toBeVisible();
  expect(updated).toBe(true);
});

test("owner adds a verified account through team controls and dispatcher cannot see admin controls", async ({
  page,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  await page.route("https://fixture.supabase.co/**", (r) => r.abort());
  await page.addInitScript(() =>
    localStorage.setItem(
      "sb-fixture-auth-token",
      JSON.stringify({
        access_token: "fixture",
        refresh_token: "refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "id" },
      }),
    ),
  );
  let role = "owner";
  await page.route("**/api/memberships", (r) =>
    r.fulfill({ json: [{ org: "a", role, name: "Example" }] }),
  );
  await page.route("**/api/days/*", (r) =>
    r.fulfill({
      json: {
        data: { vehicles: [], runs: [], orders: [], off: [], serial: 0, next: 1 },
        dates: [],
        setupComplete: true,
        revision: 0,
      },
    }),
  );
  await page.route("**/api/team", (r) => {
    const members = [{ id: "1", email: "owner@example.com", role: "owner", self: true }];
    if (r.request().method() === "POST") {
      expect(r.request().postDataJSON()).toEqual({
        action: "add",
        email: "member@example.com",
        role: "dispatcher",
      });
      members.push({ id: "2", email: "member@example.com", role: "dispatcher", self: false });
    }
    return r.fulfill({ json: members });
  });
  await page.goto("/");
  await page.getByText("Users & permissions").click();
  await page.getByLabel("Work email").fill("member@example.com");
  await page.getByLabel("New member role").selectOption("dispatcher");
  await page.getByText("Add member").click();
  await expect(page.getByText("member@example.com", { exact: true })).toBeVisible();
  role = "dispatcher";
  await page.reload();
  await expect(page.getByRole("heading", { name: "Freight", exact: true })).toBeVisible();
  await expect(page.getByText("Users & permissions")).toHaveCount(0);
  role = "driver";
  await page.route("**/api/driver/*", (r) => r.fulfill({ json: [] }));
  await page.reload();
  await expect(page.getByText("No published runs assigned for this date.")).toBeVisible();
  await expect(page.locator("aside")).toHaveCount(0);
});
test("account fields show inline hints, focus the first error and clear on correction", async ({
  page,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  await page.route("https://fixture.supabase.co/**", (r) => r.abort());
  await page.goto("/");
  const email = page.getByLabel("Email", { exact: true });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription("Enter your email address.");
  await email.fill("abc@domain");
  await expect(email).toHaveAccessibleDescription("Use an email like name@company.com.");
  await email.fill("name@example.com");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await page.getByText("Forgot password?").click();
  await email.fill("");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(email).toHaveAccessibleDescription("Enter your email address.");
});

test("registration requires matching passwords before sending one signup request", async ({
  page,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: { mode: "supabase", url: "https://fixture.supabase.co", key: "sb_publishable_fixture" },
    }),
  );
  const requests: Record<string, unknown>[] = [];
  await page.route("https://fixture.supabase.co/**", (r) => {
    if (r.request().url().includes("/signup")) requests.push(r.request().postDataJSON());
    return r.fulfill({ json: { id: "fixture", email: "person@example.com" } });
  });
  await page.goto("/");
  const confirm = page.getByLabel("Confirm password", { exact: true });
  await expect(confirm).toHaveCount(0);
  await page.getByText("Create an account").click();
  await page.getByLabel("Email").fill("person@example.com");
  const pass = page.getByLabel("Password", { exact: true });
  const submit = page.getByRole("button", { name: "Register", exact: true });
  await pass.fill("test-password");
  await submit.click();
  await expect(confirm).toHaveAccessibleDescription("Confirm your password.");
  await confirm.fill("test-password ");
  await submit.click();
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleDescription("Passwords do not match.");
  expect(requests).toHaveLength(0);
  await confirm.fill("test-password");
  await expect(confirm).toHaveAttribute("aria-invalid", "false");
  await pass.fill("different-password");
  await submit.click();
  await expect(confirm).toHaveAccessibleDescription("Passwords do not match.");
  await pass.fill("test-password");
  await expect(confirm).toHaveAttribute("aria-invalid", "false");
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("Check your email");
  expect(requests).toHaveLength(1);
  expect(requests[0]).not.toHaveProperty("confirm");
  await expect(confirm).toHaveCount(0);
});

test("invitation-only pilot has no self-service registration or workspace creation", async ({
  page,
}) => {
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: {
        mode: "supabase",
        inviteOnly: true,
        url: "https://fixture.supabase.co",
        key: "sb_publishable_fixture",
      },
    }),
  );
  await page.route("https://fixture.supabase.co/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByText("Create an account")).toHaveCount(0);
  await page.route("**/api/memberships", (r) => r.fulfill({ json: [] }));
  await page.evaluate(() =>
    localStorage.setItem(
      "sb-fixture-auth-token",
      JSON.stringify({
        access_token: "test",
        refresh_token: "test",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "test" },
      }),
    ),
  );
  await page.reload();
  await expect(page.getByText(/This pilot is invitation only/)).toBeVisible();
  await expect(page.getByText("Create workspace")).toHaveCount(0);
});
