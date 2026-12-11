import { expect, test } from "@playwright/test";

test.describe("smoke", () => {
  test("health endpoint reports a live database", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(body.version).toBe("0.1.0");
    expect(["sqlite", "postgres"]).toContain(body.database);
    expect(typeof body.adminProtected).toBe("boolean");
  });

  test("home page renders shelves from enabled providers", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Cloud Peek home" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Public domain films", exact: true }),
    ).toBeVisible({ timeout: 90_000 });
    await expect(
      page.getByRole("heading", { name: "Classic television", exact: true }),
    ).toBeVisible();

    const cards = page.getByRole("main").locator('a[href^="/watch/"]');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThan(5);
  });

  test("primary navigation reaches search, library and settings", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.getByRole("heading", { name: "Find your next watch" })).toBeVisible();

    await page.goto("/library");
    await expect(page.getByRole("heading", { name: "Library", level: 1 })).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(page.getByText("Database", { exact: true })).toBeVisible();
  });
});
