import { expect, test } from "@playwright/test";

const MEDIA_KEY = "internet-archive~ZTJlLWxpYnJhcnktZmVhdHVyZQ";
const TITLE = "E2E Library Feature";

test.describe("library and profile", () => {
  test("history, continue watching and favourites render", async ({ page }) => {
    await page.goto("/");

    const historyResponse = await page.request.put("/api/library/history", {
      data: {
        mediaKey: MEDIA_KEY,
        title: TITLE,
        type: "movie",
        poster: null,
        providerId: "internet-archive",
        providerName: "Internet Archive",
        season: 0,
        episode: 0,
        position: 120,
        duration: 600,
      },
    });
    expect(historyResponse.ok()).toBeTruthy();

    const favoriteResponse = await page.request.post("/api/library/favorites", {
      data: {
        mediaKey: MEDIA_KEY,
        title: TITLE,
        type: "movie",
        poster: null,
        providerId: "internet-archive",
        providerName: "Internet Archive",
        year: 1950,
      },
    });
    expect(favoriteResponse.ok()).toBeTruthy();

    await page.goto("/library");
    await expect(page.getByRole("heading", { name: "The library", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Continue watching", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp(TITLE) }).first(),
    ).toBeVisible();
    await expect(page.getByText("8:00 left").first()).toBeVisible();

    await page.getByRole("button", { name: /Favourites/ }).click();
    await expect(page.getByRole("heading", { name: TITLE, level: 3 })).toBeVisible();

    const libraryResponse = await page.request.get("/api/library");
    const library = await libraryResponse.json();
    expect(library.history[0].mediaKey).toBe(MEDIA_KEY);
    expect(library.continue[0].mediaKey).toBe(MEDIA_KEY);
    expect(library.favorites[0].mediaKey).toBe(MEDIA_KEY);
  });

  test("resetting the local profile clears history and favourites", async ({ page }) => {
    await page.goto("/");
    const seed = await page.request.put("/api/library/history", {
      data: {
        mediaKey: MEDIA_KEY,
        title: TITLE,
        type: "movie",
        position: 30,
        duration: 300,
      },
    });
    expect(seed.ok()).toBeTruthy();

    await page.goto("/settings");
    page.once("dialog", (dialog) => {
      void dialog.accept();
    });
    const [resetResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/settings/reset") &&
          response.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Reset local profile" }).click(),
    ]);
    expect(resetResponse.ok()).toBeTruthy();

    await page.goto("/library");
    await expect(page.getByText("Nothing here yet")).toBeVisible();

    const libraryResponse = await page.request.get("/api/library");
    const library = await libraryResponse.json();
    expect(library.history).toHaveLength(0);
    expect(library.favorites).toHaveLength(0);
  });
});
