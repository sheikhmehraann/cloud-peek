import { expect, test } from "@playwright/test";

test.describe("worldwide addon catalogue", () => {
  test("default addons, catalogue search and source resolution", async ({ request }) => {
    const addonsResponse = await request.get("/api/addons");
    expect(addonsResponse.ok()).toBeTruthy();
    const addons = await addonsResponse.json();
    const names = addons.addons.map((entry: { name: string }) => entry.name);
    expect(names).toContain("Cinemeta");
    expect(names).toContain("Torrentio");
    expect(
      addons.addons.every((entry: { enabled: boolean }) => entry.enabled),
    ).toBe(true);

    const homeResponse = await request.get("/api/home", { timeout: 180_000 });
    expect(homeResponse.ok()).toBeTruthy();
    const home = await homeResponse.json();
    const worldwide = home.shelves.filter(
      (shelf: { provider: { id: string } }) => shelf.provider.id === "stremio",
    );
    expect(worldwide.length).toBeGreaterThan(2);
    const popular = worldwide.find(
      (shelf: { title: string }) => shelf.title === "Popular movies",
    );
    expect(popular.items.length).toBeGreaterThan(5);
    expect(home.featured.provider.id).toBe("stremio");

    const searchResponse = await request.get(
      "/api/search?q=interstellar&type=movie&page=1",
      { timeout: 120_000 },
    );
    expect(searchResponse.ok()).toBeTruthy();
    const search = await searchResponse.json();
    const match = search.items.find(
      (item: { provider: { id: string }; title: string }) =>
        item.provider.id === "stremio" && /interstellar/i.test(item.title),
    );
    expect(match).toBeTruthy();

    const mediaResponse = await request.get(
      `/api/media?key=${encodeURIComponent(match.key)}`,
      { timeout: 120_000 },
    );
    expect(mediaResponse.ok()).toBeTruthy();
    const media = await mediaResponse.json();
    expect(media.media.rating).toBeGreaterThan(5);
    expect(media.media.genres.length).toBeGreaterThan(0);

    const streamsResponse = await request.get(
      `/api/streams?key=${encodeURIComponent(match.key)}`,
      { timeout: 180_000 },
    );
    expect(streamsResponse.ok()).toBeTruthy();
    const streams = await streamsResponse.json();
    expect(streams.sources.length).toBeGreaterThan(0);
    const torrent = streams.sources.find(
      (source: { kind?: string }) => source.kind === "torrent",
    );
    expect(torrent).toBeTruthy();
    expect(torrent.url).toMatch(/^\/api\/torrent\?token=/);
    expect(streams.subtitles.length).toBeGreaterThan(0);
  });

  test("settings exposes the addon manager", async ({ page }) => {
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { name: /Catalogue & stream addons/ }),
    ).toBeVisible();
    await expect(page.getByText("Cinemeta").first()).toBeVisible();
    await expect(page.getByLabel("Addon manifest URL")).toBeVisible();
  });

  test("playback defaults start Hindi, highest and subtitles off, and persist", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Playback defaults" })).toBeVisible();

    const audio = page.getByLabel("Default audio language");
    const subtitles = page.getByLabel("Default subtitle mode");
    const quality = page.getByLabel("Default playback quality");
    await expect(audio).toHaveValue("hi");
    await expect(subtitles).toHaveValue("off");
    await expect(quality).toHaveValue("highest");

    await audio.selectOption("ta");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("cloud-peek.playback.v1")))
      .toContain('"audioLanguage":"ta"');

    await page.reload();
    await expect(audio).toHaveValue("ta");
    await expect(subtitles).toHaveValue("off");
    await expect(quality).toHaveValue("highest");
  });
});
