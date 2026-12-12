import { expect, test, type APIRequestContext } from "@playwright/test";

interface SearchItem {
  key: string;
  title: string;
  type: "movie" | "series";
  year: number | null;
  provider: { id: string; name: string };
}

interface SearchResponse {
  items: SearchItem[];
  hasNext: boolean;
}

async function findArchiveTitle(
  request: APIRequestContext,
  query: string,
  title: string,
): Promise<SearchItem> {
  const response = await request.get(`/api/search?q=${encodeURIComponent(query)}`);
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as SearchResponse;
  const item =
    body.items.find(
      (entry) => entry.title === title && entry.provider.name === "Internet Archive",
    ) ?? body.items.find((entry) => entry.title === title);
  expect(item, `expected "${title}" in results for "${query}"`).toBeTruthy();
  return item as SearchItem;
}

test.describe("catalogue and playback", () => {
  test("search fans out to providers and renders results", async ({ page }) => {
    await page.goto("/search");
    const main = page.getByRole("main");

    await main.getByRole("searchbox", { name: "Search" }).fill("His Girl Friday");
    await main.getByRole("button", { name: "Search", exact: true }).click();

    await expect(page).toHaveURL(/\/search\?q=His(\+|%20)Girl(\+|%20)Friday/);
    await expect(page.getByText(/results? for “His Girl Friday”/)).toBeVisible({
      timeout: 90_000,
    });
    const result = main.getByRole("link", { name: /His Girl Friday/ }).first();
    await expect(result).toBeVisible();
    expect(await result.getAttribute("href")).toMatch(/^\/watch\//);
  });

  test("watch page resolves a signed stream", async ({ page }) => {
    const item = await findArchiveTitle(page.request, "His Girl Friday", "His Girl Friday");

    await page.goto(`/watch/${encodeURIComponent(item.key)}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "His Girl Friday" }),
    ).toBeVisible({ timeout: 90_000 });
    await expect(page.locator("video").first()).toBeVisible();
    await expect(page.getByText(/ranked for smooth playback/i).first()).toBeVisible();

    const playbackResponse = await page.request.get(
      `/api/streams?key=${encodeURIComponent(item.key)}`,
    );
    expect(playbackResponse.ok()).toBeTruthy();
    const playback = await playbackResponse.json();
    expect(playback.sources.length).toBeGreaterThan(0);
    expect(playback.sources[0].url).toMatch(/^\/api\/stream\?token=/);
    for (const subtitle of playback.subtitles) {
      expect(subtitle.url).toMatch(/^\/api\/subtitle\?token=/);
    }
  });

  test("signed proxy serves ranged video bytes from a plugin source", async ({ request }) => {
    // The W3C-hosted sample used by the official plugin is reachable from CI
    // runners, unlike Internet Archive media downloads which are frequently
    // blocked or throttled there. This still exercises the real signed proxy,
    // Range forwarding, host allowlist and response headers.
    const repositoriesResponse = await request.get("/api/repositories");
    expect(repositoriesResponse.ok()).toBeTruthy();
    const repositories = await repositoriesResponse.json();
    const official = repositories.repositories.find(
      (entry: { url: string }) => entry.url === "/repo/repository.json",
    );
    expect(official?.catalog).toBeTruthy();
    const plugin = official.catalog.plugins.find(
      (entry: { name: string; compatible: boolean }) =>
        entry.name === "Open Movies" && entry.compatible,
    );
    expect(plugin).toBeTruthy();

    const install = await request.post("/api/plugins", {
      data: { repositoryId: official.id, pluginKey: plugin.key },
    });
    expect(install.status()).toBe(201);

    const searchResponse = await request.get("/api/search?q=Big%20Buck%20Bunny");
    expect(searchResponse.ok()).toBeTruthy();
    const search = await searchResponse.json();
    const item = search.items.find(
      (entry: { provider: { id: string } }) => entry.provider.id === "plugin-open-movies",
    );
    expect(item).toBeTruthy();

    const streamsResponse = await request.get(
      `/api/streams?key=${encodeURIComponent(item.key)}`,
    );
    expect(streamsResponse.ok()).toBeTruthy();
    const playback = await streamsResponse.json();
    expect(playback.sources.length).toBeGreaterThan(0);

    const streamResponse = await request.get(playback.sources[0].url, {
      headers: { Range: "bytes=0-2047" },
      timeout: 120_000,
    });
    expect(streamResponse.status()).toBe(206);
    expect(streamResponse.headers()["content-type"]).toContain("video/");
    expect((await streamResponse.body()).byteLength).toBeGreaterThan(0);
  });

  test("favouriting from the watch page persists to the library", async ({ page }) => {
    const item = await findArchiveTitle(page.request, "His Girl Friday", "His Girl Friday");

    await page.goto(`/watch/${encodeURIComponent(item.key)}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "His Girl Friday" }),
    ).toBeVisible({ timeout: 90_000 });

    const favouriteButton = page.getByRole("button", { name: "Favourite", exact: true });
    if (await favouriteButton.isVisible()) {
      await favouriteButton.click();
    }
    await expect(page.getByRole("button", { name: "In favourites", exact: true })).toBeVisible();

    const libraryResponse = await page.request.get("/api/library");
    expect(libraryResponse.ok()).toBeTruthy();
    const library = await libraryResponse.json();
    expect(
      library.favorites.some((entry: { mediaKey: string }) => entry.mediaKey === item.key),
    ).toBe(true);

    await page.request.delete(
      `/api/library/favorites?key=${encodeURIComponent(item.key)}`,
    );
  });
});
