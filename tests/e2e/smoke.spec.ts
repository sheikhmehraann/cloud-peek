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
      page.getByRole("heading", { name: "Popular movies", exact: true }),
    ).toBeVisible({ timeout: 90_000 });

    // The first screen mounts a bounded set of rails; the rest of the
    // catalogue is one click away instead of a thousand posters in the DOM.
    const showAll = page.getByRole("button", { name: /Show all \d+ shelves/ });
    if (await showAll.isVisible()) await showAll.click();

    await expect(
      page.getByRole("heading", { name: "Public domain films", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: "Classic television", exact: true }),
    ).toBeVisible();

    const cards = page.getByRole("main").locator('a[href^="/watch/"]');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThan(5);
  });

  test("public providers are registered and serve shelves", async ({ request }) => {
    const providersResponse = await request.get("/api/providers");
    expect(providersResponse.ok()).toBeTruthy();
    const providers = await providersResponse.json();
    for (const id of ["internet-archive", "wikimedia-commons", "nasa", "ted", "peertube"]) {
      expect(
        providers.providers.some(
          (entry: { id: string; enabled: boolean }) => entry.id === id && entry.enabled,
        ),
        `${id} should be registered and enabled`,
      ).toBe(true);
    }

    const homeResponse = await request.get("/api/home", { timeout: 150_000 });
    expect(homeResponse.ok()).toBeTruthy();
    const home = await homeResponse.json();
    const shelfProviders = new Set(
      home.shelves.map((shelf: { provider: { id: string } }) => shelf.provider.id),
    );
    expect(shelfProviders.has("wikimedia-commons")).toBe(true);
    expect(shelfProviders.has("nasa")).toBe(true);
    expect(shelfProviders.has("ted")).toBe(true);
    expect(shelfProviders.has("peertube")).toBe(true);

    const searchResponse = await request.get("/api/search?q=apollo", { timeout: 90_000 });
    expect(searchResponse.ok()).toBeTruthy();
    const search = await searchResponse.json();
    expect(
      search.items.some((item: { provider: { id: string } }) => item.provider.id === "nasa"),
    ).toBe(true);

    const peerTubeResponse = await request.get("/api/search?q=peertube", { timeout: 90_000 });
    expect(peerTubeResponse.ok()).toBeTruthy();
    const peerTube = await peerTubeResponse.json();
    expect(
      peerTube.items.some(
        (item: { provider: { id: string }; title: string }) =>
          item.provider.id === "peertube" && /peertube/i.test(item.title),
      ),
    ).toBe(true);
  });

  test("primary navigation reaches search, library and settings", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.getByRole("heading", { name: "Find your next watch" })).toBeVisible();

    await page.goto("/library");
    await expect(page.getByRole("heading", { name: "The library", level: 1 })).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "The settings", level: 1 })).toBeVisible();
    await expect(page.getByText("Database", { exact: true })).toBeVisible();
  });
});
