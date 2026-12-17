/**
 * Live smoke test for a running Cloud Peek deployment.
 *
 *   node scripts/smoke-live.mjs [--base http://127.0.0.1:3000]
 *
 * Checks every public feature: health, home shelves, search, details,
 * streams, Range-seeking, subtitles, library writes/reads/reset, provider
 * toggling, repository sync, plugin install and plugin playback. Exits
 * non-zero if any required check fails.
 */
const argBase = process.argv[process.argv.indexOf("--base") + 1];
const BASE = (process.argv.includes("--base") ? argBase : process.env.BASE_URL) || "http://127.0.0.1:3000";
const ADMIN = process.env.ADMIN_TOKEN ?? "";

let cookie = "";
let failures = 0;
let skips = 0;

function record(name, ok, detail = "") {
  if (ok) {
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function skip(name, reason) {
  skips++;
  console.log(`  SKIP  ${name} — ${reason}`);
}

function absorbCookies(response) {
  const lines = response.headers.getSetCookie?.() ?? [];
  for (const line of lines) {
    const pair = line.split(";")[0];
    if (pair.startsWith("cloudpeek_profile=")) cookie = pair;
  }
}

async function call(path, options = {}, timeout = 120_000) {
  const headers = { ...(options.headers ?? {}) };
  if (cookie) headers.cookie = cookie;
  if (options.body && !headers["content-type"]) headers["content-type"] = "application/json";
  if (ADMIN) headers["x-admin-token"] = ADMIN;
  const response = await fetch(BASE + path, {
    ...options,
    headers,
    signal: AbortSignal.timeout(timeout),
  });
  absorbCookies(response);
  return response;
}

async function json(path, options) {
  const response = await call(path, options);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

async function main() {
  console.log(`\nCloud Peek live smoke test — ${BASE}\n`);

  const health = await json("/api/health");
  record("health endpoint", health.status === "ok" && ["sqlite", "postgres"].includes(health.database), `db=${health.database} adminProtected=${health.adminProtected}`);

  const providers = await json("/api/providers");
  const enabled = providers.providers.filter((entry) => entry.enabled);
  record("providers listed", providers.providers.length > 0, `${enabled.length} enabled`);
  const requiredProviders = ["stremio", "internet-archive", "wikimedia-commons", "peertube", "nasa", "ted"];
  const providerIds = new Set(providers.providers.map((entry) => entry.id));
  record(
    "built-in providers registered",
    requiredProviders.every((id) => providerIds.has(id)),
    requiredProviders.filter((id) => providerIds.has(id)).join(", "),
  );

  const home = await json("/api/home", {}, 180_000);
  const homeItems = home.shelves.flatMap((shelf) => shelf.items);
  record("home shelves", home.shelves.length > 0 && homeItems.length > 0, `${home.shelves.length} shelves, ${homeItems.length} titles`);
  const shelfProviders = new Set(home.shelves.map((shelf) => shelf.provider.id));
  record(
    "shelves from every built-in provider",
    requiredProviders.every((id) => shelfProviders.has(id)),
    [...shelfProviders].join(", "),
  );
  if (home.providerErrors.length > 0) {
    record("home provider errors", false, home.providerErrors.map((e) => e.providerId).join(", "));
  } else {
    record("home provider errors", true, "none");
  }

  // ---- worldwide addon catalogue ------------------------------------------
  const addons = await json("/api/addons", {}, 120_000);
  const addonNames = addons.addons.map((entry) => entry.name);
  record(
    "default addons installed",
    ["Cinemeta", "Torrentio", "OpenSubtitles v3"].every((name) => addonNames.includes(name)),
    addonNames.join(", "),
  );
  record(
    "addons enabled",
    addons.addons.length >= 3 && addons.addons.every((entry) => entry.enabled),
    `${addons.addons.length} addons`,
  );
  record(
    "torrent engine",
    addons.torrentEngine === "enabled",
    addons.torrentEngine,
  );

  const worldwideShelves = home.shelves.filter((shelf) => shelf.provider.id === "stremio");
  record(
    "worldwide catalogue shelves",
    worldwideShelves.length >= 3,
    `${worldwideShelves.length} shelves`,
  );

  // ---- paginated worldwide browse -----------------------------------------
  const catalogue = await json("/api/catalogue?type=movie&sort=top&page=1", {}, 120_000);
  record(
    "browse catalogue",
    catalogue.items.length > 0 && catalogue.genres.length > 5,
    `${catalogue.items.length} movies, ${catalogue.genres.length} genres`,
  );
  const catalogueNext = await json("/api/catalogue?type=movie&sort=top&page=2", {}, 120_000);
  const catalogueKeys = new Set(catalogue.items.map((item) => item.key));
  record(
    "browse catalogue paging",
    catalogueNext.items.length > 0 &&
      catalogueNext.items.every((item) => !catalogueKeys.has(item.key)),
    `${catalogueNext.items.length} on page 2, no overlap`,
  );
  const genre = catalogue.genres[0];
  const catalogueGenre = await json(
    `/api/catalogue?type=movie&sort=top&page=1&genre=${encodeURIComponent(genre)}`,
    {},
    120_000,
  );
  record(
    "browse catalogue genre filter",
    catalogueGenre.items.length > 0,
    `${genre} → ${catalogueGenre.items.length} titles`,
  );
  const seriesCatalogue = await json("/api/catalogue?type=series&sort=popular&page=1", {}, 120_000);
  record(
    "browse catalogue series",
    seriesCatalogue.items.length > 0 && seriesCatalogue.items.every((item) => item.type === "series"),
    `${seriesCatalogue.items.length} series`,
  );

  const worldwideSearch = await json("/api/search?q=Interstellar&type=movie&page=1", {}, 120_000);
  const worldwideItem = worldwideSearch.items.find(
    (item) => item.provider.id === "stremio" && /interstellar/i.test(item.title),
  );
  record("worldwide search", Boolean(worldwideItem), worldwideItem?.title ?? "missing");

  if (worldwideItem) {
    const worldwideDetails = await json(
      `/api/media?key=${encodeURIComponent(worldwideItem.key)}`,
      {},
      120_000,
    );
    record(
      "worldwide details",
      Boolean(worldwideDetails.media?.title) && worldwideDetails.media.genres.length > 0,
      `${worldwideDetails.media.title} · ${worldwideDetails.media.rating ?? "?"}/10`,
    );
    const worldwideStreams = await json(
      `/api/streams?key=${encodeURIComponent(worldwideItem.key)}`,
      {},
      180_000,
    );
    record(
      "worldwide streams",
      worldwideStreams.sources.length > 0,
      `${worldwideStreams.sources.length} sources, ${worldwideStreams.subtitles.length} subtitles`,
    );
    record(
      "worldwide sources are signed",
      worldwideStreams.sources.every(
        (source) =>
          source.url.startsWith("/api/torrent?token=") ||
          source.url.startsWith("/api/stream?token=") ||
          source.url.startsWith("/api/vidlink?token="),
      ),
      worldwideStreams.sources[0]?.quality ?? "none",
    );

    let vidlinkSource = worldwideStreams.sources.find((source) =>
      source.url.startsWith("/api/vidlink?token="),
    );
    if (!vidlinkSource) {
      // Vidlink has no HTTP stream for every title; sample a title that does
      // rather than leaving the DASH proxy untested.
      const fallback = await json("/api/search?q=Inception&type=movie&page=1", {}, 120_000);
      const fallbackItem = fallback.items.find(
        (item) => item.provider.id === "stremio" && item.title === "Inception",
      );
      if (fallbackItem) {
        const fallbackStreams = await json(
          `/api/streams?key=${encodeURIComponent(fallbackItem.key)}`,
          {},
          180_000,
        );
        vidlinkSource = fallbackStreams.sources.find((source) =>
          source.url.startsWith("/api/vidlink?token="),
        );
      }
    }
    if (!vidlinkSource) {
      skip("vidlink DASH proxy", "no HTTP stream for the sampled titles");
    } else {
      try {
        const manifest = await call(vidlinkSource.url, {}, 120_000);
        const xml = await manifest.text();
        const init = /initialization="([^"]+)"/.exec(xml)?.[1]?.replace(/&amp;/g, "&");
        record(
          "vidlink DASH manifest",
          manifest.ok &&
            (manifest.headers.get("content-type") ?? "").includes("dash+xml") &&
            xml.includes("<SegmentTemplate"),
          `HTTP ${manifest.status}, ${xml.length} bytes`,
        );
        const representation = /<Representation[^>]*id="([^"]+)"/.exec(xml)?.[1];
        if (init && representation) {
          const segmentPath = init.replace(/\$RepresentationID\$/g, representation);
          const segment = await call(segmentPath, { headers: { range: "bytes=0-511" } }, 120_000);
          const bytes = Buffer.from(await segment.arrayBuffer());
          record(
            "vidlink DASH segment",
            (segment.status === 200 || segment.status === 206) && bytes.length > 0,
            `HTTP ${segment.status}, ${bytes.length} bytes`,
          );
        } else {
          skip("vidlink DASH segment", "manifest has no SegmentTemplate");
        }
      } catch (error) {
        record("vidlink DASH proxy", false, error instanceof Error ? error.message : String(error));
      }
    }

    if (process.env.SMOKE_TORRENT === "1") {
      const torrentSource = worldwideStreams.sources.find(
        (source) => source.kind === "torrent" && /\.mp4$/i.test(source.note ?? ""),
      );
      if (!torrentSource) {
        skip("torrent playback", "no MP4 torrent source returned");
      } else {
        try {
          const streamResponse = await call(
            torrentSource.url,
            { headers: { range: "bytes=0-131071" } },
            240_000,
          );
          const bytes = Buffer.from(await streamResponse.arrayBuffer());
          const isMp4 = bytes.length > 8 && bytes.subarray(4, 8).toString("latin1") === "ftyp";
          record(
            "torrent playback bytes",
            streamResponse.ok && isMp4 && bytes.length > 1000,
            `HTTP ${streamResponse.status}, ${bytes.length} bytes, mp4=${isMp4}`,
          );
        } catch (error) {
          record("torrent playback bytes", false, error.message);
        }
      }
    }
  }

  const search = await json("/api/search?q=His%20Girl%20Friday", {}, 180_000);
  record("search results", search.items.length > 0, `${search.items.length} items`);
  const archiveItem = search.items.find((item) => item.provider.id === "internet-archive") ?? search.items[0];
  if (!archiveItem) throw new Error("search returned nothing to play");

  const details = await json(`/api/media?key=${encodeURIComponent(archiveItem.key)}`);
  record("media details", Boolean(details.media?.title), details.media?.title);

  const playback = await json(`/api/streams?key=${encodeURIComponent(archiveItem.key)}`);
  record("stream sources", playback.sources.length > 0, `${playback.sources.length} sources`);
  if (playback.sources.length > 0) {
    const range = await call(playback.sources[0].url, { headers: { range: "bytes=0-2047" } }, 180_000);
    const bytes = (await range.arrayBuffer()).byteLength;
    record("stream proxy range", range.status === 206 && bytes > 0, `HTTP ${range.status}, ${bytes} bytes`);
  }

  if (playback.subtitles.length > 0) {
    const subtitle = await call(playback.subtitles[0].url, {}, 180_000);
    const text = await subtitle.text();
    record("subtitle proxy", subtitle.ok && text.includes("WEBVTT"), `${playback.subtitles[0].label}`);
  } else {
    skip("subtitle proxy", "no subtitle track on the sampled title");
  }

  // ---- additional built-in public providers -------------------------------
  const providerProbes = [
    { id: "nasa", query: "apollo", label: "NASA" },
    { id: "wikimedia-commons", query: "charlie chaplin", label: "Wikimedia Commons" },
    { id: "peertube", query: "peertube", label: "PeerTube" },
    { id: "ted", query: "apollo", label: "TED" },
  ];
  for (const probe of providerProbes) {
    try {
      const results = await json(`/api/search?q=${encodeURIComponent(probe.query)}`, {}, 180_000);
      const item = results.items.find((entry) => entry.provider.id === probe.id);
      record(`${probe.label} search`, Boolean(item), item?.title ?? "no result");
      if (!item) continue;

      const itemDetails = await json(`/api/media?key=${encodeURIComponent(item.key)}`, {}, 180_000);
      record(`${probe.label} details`, Boolean(itemDetails.media?.title), itemDetails.media?.title);

      const itemPlayback = await json(`/api/streams?key=${encodeURIComponent(item.key)}`, {}, 180_000);
      record(`${probe.label} streams`, itemPlayback.sources.length > 0, `${itemPlayback.sources.length} sources`);
      if (itemPlayback.sources.length > 0) {
        const range = await call(
          itemPlayback.sources[0].url,
          { headers: { range: "bytes=0-2047" } },
          180_000,
        );
        const bytes = (await range.arrayBuffer()).byteLength;
        record(
          `${probe.label} stream proxy`,
          range.status === 206 && bytes > 0,
          `HTTP ${range.status}, ${bytes} bytes`,
        );
      }
    } catch (error) {
      record(`${probe.label} integration`, false, error instanceof Error ? error.message : String(error));
    }
  }

  const mediaKey = archiveItem.key;
  const history = await call("/api/library/history", {
    method: "PUT",
    body: JSON.stringify({
      mediaKey,
      title: archiveItem.title,
      type: archiveItem.type,
      poster: archiveItem.poster ?? null,
      providerId: archiveItem.provider.id,
      providerName: archiveItem.provider.name,
      season: 0,
      episode: 0,
      position: 120,
      duration: 600,
    }),
  });
  record("save history", history.ok, `HTTP ${history.status}`);

  const favourite = await call("/api/library/favorites", {
    method: "POST",
    body: JSON.stringify({
      mediaKey,
      title: archiveItem.title,
      type: archiveItem.type,
      poster: archiveItem.poster ?? null,
      providerId: archiveItem.provider.id,
      providerName: archiveItem.provider.name,
      year: archiveItem.year ?? null,
    }),
  });
  record("add favourite", favourite.ok, `HTTP ${favourite.status}`);

  const library = await json("/api/library");
  const hasHistory = library.history.some((entry) => entry.mediaKey === mediaKey);
  const hasFavourite = library.favorites.some((entry) => entry.mediaKey === mediaKey);
  const hasContinue = library.continue.some((entry) => entry.mediaKey === mediaKey);
  record("library persistence", hasHistory && hasFavourite && hasContinue, `history=${hasHistory} favourite=${hasFavourite} continue=${hasContinue}`);

  // ---- plugins and repositories -------------------------------------------
  const repos = await json("/api/repositories");
  const official = repos.repositories.find((entry) => entry.url === "/repo/repository.json");
  record("official repository", Boolean(official?.catalog), official?.name ?? "missing");

  const community = repos.repositories.filter((entry) => entry.url !== "/repo/repository.json");
  const communityPlugins = community.reduce(
    (count, entry) => count + (entry.catalog?.plugins.length ?? 0),
    0,
  );
  record(
    "community repositories imported",
    community.length >= 10,
    `${community.length} repositories`,
  );
  record(
    "community catalogue synced",
    communityPlugins > 0,
    `${communityPlugins} plugins`,
  );
  if (repos.communitySync) {
    record(
      "community sync status",
      repos.communitySync.running || repos.communitySync.total > 0,
      `running=${repos.communitySync.running} done=${repos.communitySync.done}/${repos.communitySync.total}`,
    );
  }

  if (official?.catalog) {
    const catalogPlugin = official.catalog.plugins.find((entry) => entry.webManifestUrl && entry.compatible);
    if (catalogPlugin) {
      const installed = (await json("/api/plugins")).plugins.some(
        (entry) => entry.manifest?.id === catalogPlugin.key || entry.manifest?.id === "open-movies",
      );
      let pluginId = "open-movies";
      if (!installed) {
        const install = await call("/api/plugins", {
          method: "POST",
          body: JSON.stringify({ repositoryId: official.id, pluginKey: catalogPlugin.key }),
        });
        const body = await install.json().catch(() => ({}));
        pluginId = body.plugin?.id ?? pluginId;
        record("install web plugin", install.status === 201, `${catalogPlugin.name} → ${pluginId}`);
      } else {
        record("install web plugin", true, `${catalogPlugin.name} already installed`);
      }

      const pluginProviderId = `plugin-${pluginId}`;
      const providerState = (await json("/api/providers")).providers.find((entry) => entry.id === pluginProviderId);
      record("plugin provider registered", Boolean(providerState?.enabled), pluginProviderId);

      const pluginSearch = await json("/api/search?q=Big%20Buck%20Bunny", {}, 180_000);
      const pluginItem = pluginSearch.items.find((item) => item.provider.id === pluginProviderId);
      record("plugin search", Boolean(pluginItem), pluginItem?.title ?? "no result");

      if (pluginItem) {
        const pluginPlayback = await json(`/api/streams?key=${encodeURIComponent(pluginItem.key)}`);
        record("plugin streams", pluginPlayback.sources.length > 0, `${pluginPlayback.sources.length} sources`);
        if (pluginPlayback.sources.length > 0) {
          const probe = await call(pluginPlayback.sources[0].url, { headers: { range: "bytes=0-1023" } }, 180_000);
          record("plugin stream proxy", probe.status === 206, `HTTP ${probe.status}`);
        }
      }
    } else {
      skip("web plugin", "official repository lists no compatible web plugin");
    }

    const sync = await call("/api/repositories/sync", {
      method: "POST",
      body: JSON.stringify({ id: official.id }),
    });
    if (health.adminProtected && !ADMIN) {
      skip("repository sync", "ADMIN_TOKEN is set; run with ADMIN_TOKEN=... to test it");
    } else {
      record("repository sync", sync.ok, `HTTP ${sync.status}`);
    }
  }

  // ---- provider toggle (needs the admin token when protected) -------------
  if (health.adminProtected && !ADMIN) {
    skip("provider toggle", "ADMIN_TOKEN is set; run with ADMIN_TOKEN=... to test it");
  } else {
    const off = await call("/api/providers", {
      method: "PATCH",
      body: JSON.stringify({ id: "internet-archive", enabled: false }),
    });
    const offBody = await off.json().catch(() => ({}));
    const offState = offBody.providers?.find((entry) => entry.id === "internet-archive");
    record("disable provider", off.ok && offState?.enabled === false, `HTTP ${off.status}`);
    const on = await call("/api/providers", {
      method: "PATCH",
      body: JSON.stringify({ id: "internet-archive", enabled: true }),
    });
    const onBody = await on.json().catch(() => ({}));
    const onState = onBody.providers?.find((entry) => entry.id === "internet-archive");
    record("enable provider", on.ok && onState?.enabled === true, `HTTP ${on.status}`);
  }

  // ---- reset the test profile ---------------------------------------------
  const reset = await call("/api/settings/reset", { method: "POST" });
  record("profile reset", reset.ok, `HTTP ${reset.status}`);
  const after = await json("/api/library");
  record("reset clears library", after.history.length === 0 && after.favorites.length === 0, `${after.history.length} history, ${after.favorites.length} favourites`);

  console.log("");
  if (failures > 0) {
    console.log(`${failures} check(s) failed, ${skips} skipped.`);
    process.exit(1);
  }
  console.log(`All checks passed${skips ? ` (${skips} skipped)` : ""}.`);
}

main().catch((error) => {
  console.error("\nSmoke test aborted:", error instanceof Error ? error.message : error);
  process.exit(1);
});
