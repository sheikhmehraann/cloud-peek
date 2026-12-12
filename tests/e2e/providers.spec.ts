import { expect, test } from "@playwright/test";

test.describe("providers, plugins and repositories", () => {
  test("official repository catalogs and installs the web plugin", async ({ request }) => {
    const repositoriesResponse = await request.get("/api/repositories");
    expect(repositoriesResponse.ok()).toBeTruthy();
    const repositories = await repositoriesResponse.json();
    const official = repositories.repositories.find(
      (entry: { url: string }) => entry.url === "/repo/repository.json",
    );
    expect(official).toBeTruthy();
    expect(official.catalog).toBeTruthy();

    const plugin = official.catalog.plugins.find(
      (entry: { name: string }) => entry.name === "Open Movies",
    );
    expect(plugin).toBeTruthy();
    expect(plugin.compatible).toBe(true);
    expect(plugin.webManifestUrl).toMatch(/open-movies\.webplugin\.json$/);

    const installResponse = await request.post("/api/plugins", {
      data: { repositoryId: official.id, pluginKey: plugin.key },
    });
    expect(installResponse.status()).toBe(201);
    const installed = await installResponse.json();
    expect(installed.plugin.id).toBe("open-movies");

    const providersResponse = await request.get("/api/providers");
    const providers = await providersResponse.json();
    const provider = providers.providers.find(
      (entry: { id: string }) => entry.id === "plugin-open-movies",
    );
    expect(provider).toBeTruthy();
    expect(provider.enabled).toBe(true);

    const searchResponse = await request.get("/api/search?q=Big%20Buck%20Bunny");
    expect(searchResponse.ok()).toBeTruthy();
    const search = await searchResponse.json();
    const result = search.items.find(
      (entry: { provider: { id: string } }) => entry.provider.id === "plugin-open-movies",
    );
    expect(result).toBeTruthy();

    const streamsResponse = await request.get(
      `/api/streams?key=${encodeURIComponent(result.key)}`,
    );
    expect(streamsResponse.ok()).toBeTruthy();
    const playback = await streamsResponse.json();
    expect(playback.sources.length).toBeGreaterThan(0);
  });

  test("providers page exposes management controls", async ({ page, request }) => {
    await page.goto("/providers");
    await expect(
      page.getByRole("heading", { name: "Providers & plugins", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Internet Archive").first()).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText("Wikimedia Commons").first()).toBeVisible();
    await expect(page.getByText("NASA", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("TED", { exact: true }).first()).toBeVisible();

    await page
      .getByRole("button", { name: /Extensions/ })
      .click();
    await expect(page.getByRole("heading", { name: "Extension catalogue" })).toBeVisible();
    await expect(page.getByText("Open Movies").first()).toBeVisible();
    await expect(page.getByPlaceholder(/Search extensions/)).toBeVisible();

    await page
      .getByRole("button", { name: /Repositories/ })
      .click();
    await expect(page.getByText("Cloud Peek Official").first()).toBeVisible();
    await expect(page.getByText("Community repositories").first()).toBeVisible();
    await expect(page.getByPlaceholder(/Search repositories/)).toBeVisible();
    await expect(page.getByLabel("Add a CloudStream-format repository")).toBeVisible();

    const providersResponse = await request.get("/api/providers");
    const providers = await providersResponse.json();
    const archive = providers.providers.find(
      (entry: { id: string }) => entry.id === "internet-archive",
    );
    expect(archive).toBeTruthy();

    try {
      const disable = await request.patch("/api/providers", {
        data: { id: "internet-archive", enabled: false },
      });
      expect(disable.ok()).toBeTruthy();
      const disabled = await disable.json();
      expect(
        disabled.providers.find(
          (entry: { id: string }) => entry.id === "internet-archive",
        ).enabled,
      ).toBe(false);
    } finally {
      await request.patch("/api/providers", {
        data: { id: "internet-archive", enabled: true },
      });
    }
  });

  test("unknown plugin installs and unsafe repository URLs are rejected", async ({ request }) => {
    const pluginsResponse = await request.get("/api/plugins");
    expect(pluginsResponse.ok()).toBeTruthy();

    const missing = await request.post("/api/plugins", {
      data: { repositoryId: "official", pluginKey: "does-not-exist" },
    });
    expect(missing.status()).toBe(400);

    const unsafe = await request.post("/api/repositories", {
      data: { url: "http://127.0.0.1:6379/repository.json" },
    });
    expect(unsafe.status()).toBe(400);

    const local = await request.post("/api/repositories", {
      data: { url: "/repo/other.json" },
    });
    expect(local.status()).toBe(400);
  });
});
