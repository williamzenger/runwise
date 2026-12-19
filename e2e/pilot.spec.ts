import { test, expect } from "@playwright/test";
test.use({ baseURL: "http://127.0.0.1:18768" });
test("driver signature, return, dispatcher sync, site import and recovery", async ({
  page,
  request,
  baseURL,
  context,
}) => {
  const { gunzipSync } = await import("node:zlib");
  const { readFileSync } = await import("node:fs");
  const model = await import("../src/model.js");
  const { fleet } = await import("../src/fleet.js");
  model.initialise(
    JSON.parse(gunzipSync(readFileSync("assets/brisbane.json.gz")).toString()),
    null,
  );
  const fixture = model.seed();
  const day = "2027-04-21";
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

  await expect(page.locator("[data-go=detail]").first()).toBeVisible();
  const driver = await context.newPage();
  await driver.setViewportSize({ width: 390, height: 844 });
  await driver.goto("/Runwise.html?driver=1&date=" + day);
  const press = (name: string) => driver.getByRole("button", { name, exact: true }).click();
  await press("Start run");
  await press("Start rest · 15 min");
  await expect(driver.getByRole("button", { name: "Arrive" })).toBeDisabled();
  await driver.reload();
  await driver.getByRole("button", { name: /End rest/ }).click();
  await press("Start lunch · 30 min");
  await driver.getByRole("button", { name: /End lunch/ }).click();
  await press("Arrive");
  await driver.getByLabel("Received by").fill("Sam Pilot");
  await driver.locator("canvas").scrollIntoViewIfNeeded();
  const box = (await driver.locator("canvas").boundingBox())!;
  await driver.mouse.move(box.x + 15, box.y + 12);
  await driver.mouse.down();
  await driver.mouse.move(box.x + 122, box.y + 55, { steps: 10 });
  await driver.mouse.up();
  const image = await driver.locator("canvas").screenshot();
  await driver
    .getByLabel("Proof photo")
    .setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: image });
  await expect(driver.getByAltText("Proof preview")).toBeVisible();
  await press("Complete stop");
  await press("Returned to depot");
  await expect(driver.getByText(/jobs · Returned/)).toBeVisible();
  await driver.reload();
  const timeline = driver.locator(".runTimeline");
  await expect(timeline.locator("time")).toHaveCount(8);
  await expect(timeline.locator("li")).toContainText([
    "Departed depot",
    "Rest started",
    "Rest ended",
    "Lunch started",
    "Lunch ended",
    "Arrived · Stop 1",
    "Delivered · Stop 1",
    "Returned to depot",
  ]);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("[data-go=detail]").first()).toContainText("Completed", {
    timeout: 16000,
  });
  await page.locator("[data-go=detail]").first().click();
  await page.locator("[data-go=showProof]").click();
  await expect(page.locator("#proofView")).toContainText("Sam Pilot");
  await expect(page.locator("#proofView img")).toHaveCount(2);
  for (const image of await page.locator("#proofView img").all())
    await expect
      .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  await page.locator("[data-go=close]").first().click();
  await page.route("**/api/addresses?*", (r) =>
    r.fulfill({
      json: [
        {
          addr: "56 Goburra Street",
          sub: "Rocklea",
          state: "QLD",
          postcode: "4106",
          lat: -27.54,
          lon: 153.0,
        },
      ],
    }),
  );
  await page.locator("aside [data-id=customers]").click();
  await page.locator("[data-go=siteImport]").click();
  const csv =
    "Company,Address,Suburb,State,Postcode,Contact,Phone,PalletJack,ForkliftOnSite,Preference\nPilotSite,56 Goburra Street,Rocklea,QLD,4106,Sam,0400000000,Yes,No,Call ahead";
  await page
    .locator("#siteFile")
    .setInputFiles({ name: "sites.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.locator("#sitePreview")).toContainText("PilotSite");
  await page.route("**/api/days/" + day, (r) => r.abort(), { times: 1 });
  await page.locator("#siteConfirm").click();
  await page.getByText("Retry save").click();
  await expect(page.locator("#saveStatus")).toHaveText("Saved locally");
  const saved = await (await request.get("/api/days/" + day)).json();
  expect(saved.data.customers.some((x: any) => x.name === "PilotSite")).toBe(true);
  expect(JSON.stringify(saved)).not.toContain("Sam Pilot");
  delete saved.data.orders[0].proof;
  expect(
    (
      await request.put("/api/days/" + day, {
        headers: { origin: baseURL! },
        data: { revision: saved.revision, data: saved.data },
      })
    ).status(),
  ).toBe(409);
});
