# CloudStream research and compatibility notes

Research was performed against the public CloudStream repository and its published plugin format
before any Cloud Peek code was written. This document records what CloudStream is, what was
reusable, what was not, and why the browser implementation looks the way it does.

## Upstream project

- **Project:** CloudStream
- **Repository:** <https://github.com/recloudstream/cloudstream>
- **Licence:** GNU General Public License v3.0
- **Platform:** Android (Kotlin/JVM)
- **Extension format:** `.cs3` artifacts (JVM/Android classes packaged for Dex loading)
- **Repository index:** JSON manifest pointing at one or more plugin lists

At the time of research the upstream repository had roughly 11.6k GitHub stars and an active
plugin/repository ecosystem. CloudStream is an Android application, not a web service: providers
are loaded into the app process and rendered with Android UI and ExoPlayer.

## Architecture observed

The upstream codebase separates the app, provider API and extension runtime:

- **`MainAPI`** — global application services, settings, provider registry, HTTP client and plugin
  lifecycle entry points.
- **`PluginManager`** — installs, updates and loads `.cs3` extensions from repository manifests.
- **`BasePlugin` / provider base classes** — define the methods a source implements: home,
  search, load details, load links and load subtitles.
- **Extractor abstractions** — `ExtractorApi`, `ExtractorLink`, `SubtitleFile` and quality enums
  normalise direct media links and subtitle files returned by extractors.
- **Repository manifests** — named JSON documents with a `manifestVersion` and a list of plugin
  list URLs.
- **Plugin lists** — arrays of plugin entries with fields such as `name`, `internalName`, `url`,
  `version`, `status`, `tvTypes`, `authors`, `language` and `iconUrl`.

### Why `.cs3` cannot run in a browser

1. `.cs3` files contain JVM bytecode/Android DEX intended for `DexClassLoader`.
2. Provider code imports Android and Kotlin runtime classes (activities, `OkHttp`, Android
   utilities, `Context`) that do not exist in Node.js or a browser.
3. CloudStream's player, extractors and UI are Android-specific. Re-implementing the loader would
   still leave provider code unexecutable without a full Android/JVM runtime in the browser.
4. Server-side execution of arbitrary Android bytecode would be a much larger and less defensible
   attack surface than the alternative used here.

Shipping a fake "Android plugin works" path was rejected: a plugin that silently cannot run is
worse than an explicit incompatibility.

## Compatibility decision

Cloud Peek implements **discovery-compatible repositories** and **web-native plugins**.

| CloudStream concept | Cloud Peek behaviour |
| --- | --- |
| `repository.json` | Parsed with the same field names; accepts absolute or relative plugin list URLs. |
| `plugins.json` entries | Catalogued with name, version, types, language, status, authors and icon. |
| `.cs3` / JAR / APK artifact | Listed, marked incompatible with an explanation; never downloaded or executed. |
| `webUrl` pointing at `.webplugin.json` | Treated as a Cloud Peek installable web plugin. |
| CloudStream provider methods | Mapped to a JavaScript module: `getHome`, `search`, `getDetails`, `getStreams`. |
| CloudStream extractor links | Normalised into `sources` with URL, quality, label and container type. |
| CloudStream subtitles | Normalised into `subtitles`; SRT is converted to WebVTT by the proxy. |

A repository can publish Android and web entries side by side. The UI shows both, explains which
ones can run here, and only installs the web manifests.

## What was reimplemented, not copied

- Repository and plugin-list schemas.
- Provider interface shape and result normalisation.
- Search aggregation and per-provider error handling.
- Media proxy and subtitle conversion.
- A sandboxed JavaScript plugin runtime with a constrained HTTP bridge.

No Kotlin or Java source from CloudStream was copied into this repository. CloudStream names are
used descriptively; the project is not affiliated with or endorsed by the CloudStream maintainers.

## Built-in provider choice

The Internet Archive provider targets only public-domain collections:

- `feature_films`
- `classic_tv`
- `classic_cartoons`
- `prelinger`

The provider reads the public `advancedsearch.php` and `metadata/<identifier>` endpoints, selects
MP4/WebM video files, groups multi-file TV items into seasons and episodes, and exposes SubRip /
WebVTT sidecar files as subtitles. It does not scrape or bypass paywalls, logins or DRM.

## Browser and web forks examined

CloudStream itself is Android-only, but several forks expose a browser front end. All of them keep
plugin execution outside the browser:

- **SusyBegula/cloudstream-web-unofficial** — a standalone extraction of the "Modern Web Client"
  from `cloudstream-desktop-unofficial`. A Vite/React front end talks to a Kotlin/Ktor server that
  loads `.cs3` Dalvik plugins on the JVM: it extracts `classes.dex`, converts it with dex2jar,
  rewrites Kotlin inline-class method names with ASM, and loads the result through a
  `URLClassLoader`. `PluginSecurityVerifier` blocks `ProcessBuilder`, `java.io.File`,
  reflection/invoke, `Runtime.exec/load/exit`, `URL.openStream/openConnection`, raw
  `HttpURLConnection` and three-argument `Class.forName`. The server also uses `ffprobe`/`ffmpeg`
  to transcode HEVC for browsers. It is a self-hosted LAN server, not a static site, and it still
  executes third-party JVM bytecode with a denylist rather than a browser sandbox.
- **sherazi5110/stream-goat** (formerly CloudStream for Linux) — Compose Multiplatform builds for
  Android, Windows, macOS and Linux, plus a web build. Its `webapp/app.js` is a static client that
  consumes Stremio add-on manifests directly and stores state in IndexedDB/Google Drive. The source
  states plainly that CloudStream extensions cannot run in a browser and need the native apps or
  the server web app. The web version therefore drops `.cs3` support entirely.
- **XKILLER2006Y/cloudstream-pro** — an Android/TV fork with a hardened Compose UI. Its extension
  system is the upstream one: `.cs3` files loaded by `PluginManager`. See the next section for its
  default repository bundle.

The pattern is consistent: every browser-capable fork either runs plugins on a JVM server or
abandons them for web-native sources. None executes `.cs3` in the browser, which confirms Cloud
Peek's discovery-only compatibility approach.

## XKiLLER CloudStream Pro extension defaults

`app/src/main/java/com/lagradost/cloudstream3/plugins/RepositoryManager.kt` seeds a fresh install:

- `DEFAULT_REPOSITORY_CODE = "864"` resolves to **Phisher Repo**
  (`phisher98/cloudstream-extensions-phisher`, `builds/repo.json`).
- `CS_REPOS` contains six repositories: Phisher, MegaRepo, Aniyomi Compat, CSX/Desi, AMSC French
  and Italian providers.
- `getRepositories()` writes that bundle to `REPOSITORIES_KEY` the first time it runs, then returns
  it merged with `PREBUILT_REPOSITORIES`, deduplicated by URL.
- `parseRepoUrl()` accepts short codes (`864`, `phisher`, `mega`, `megarepo`, `aniyomi`,
  `aniyomicompat`, `csx`, `desi`, `french`, `italian`), strips `cloudstreamrepo://` and
  `https://cs.repo/` prefixes, and prepends `https://` to bare domains.
- Installation still downloads `.cs3` artifacts through `PluginManager`; the defaults only decide
  which repositories appear out of the box.

Cloud Peek adopts the interoperable parts: `normalizeRepositoryUrl` resolves the same short codes,
and the curated directory marks those six repositories as Pro defaults with a one-click
"Add 6 defaults" action. The `.cs3` artifacts remain catalogue-only.

## Automatic community catalogue

The Android CloudStream ecosystem publishes dozens of repositories through the official
`recloudstream/cs-repos` index. Cloud Peek reads that index at runtime so new community
repositories appear without shipping an app update:

1. On the first `/api/repositories` request, `ensureCommunityRepositories()` fetches
   `https://raw.githubusercontent.com/recloudstream/cs-repos/master/repos-db.json`, merges the
   optional Omni extension hub (`omni.asheby.workers.dev/api/repos`, CloudStream entries only) and
   the curated Pro bundle, canonicalises GitHub URLs, and inserts every repository that is not
   already stored.
2. A background worker then syncs each repository with three concurrent fetches, stores the parsed
   catalogue, and records per-repository errors instead of failing the whole page.
3. Any entry with a browser `webUrl` is installed automatically through the sandboxed plugin
   runtime. Android `.cs3` entries are catalogued only — their bytecode is never downloaded or
   executed.
4. The index and sync progress are cached in the database for 12 hours, so restarts and serverless
   cold starts do not hammer upstream hosts.

Operators can opt out with `COMMUNITY_AUTO_IMPORT=false` or `COMMUNITY_AUTO_SYNC=false`. The
administrator **Sync all** action forces a fresh pass at any time.

## Stremio addon protocol and the torrent engine

Cloud Peek implements the published Stremio addon HTTP protocol:

| Endpoint | Purpose |
| --- | --- |
| `GET /manifest.json` | Addon capabilities: `resources`, `types` and `catalogs`. |
| `GET /catalog/{type}/{id}/{extra}.json` | Catalogue pages with `genre`, `skip` and `search` extras. |
| `GET /meta/{type}/{id}.json` | Title metadata and episode lists. |
| `GET /stream/{type}/{id}.json` | Playable sources (`url`, `infoHash`/`fileIdx` or external links). |
| `GET /subtitles/{type}/{id}.json` | Subtitle tracks. |

Manifests are validated with Zod and stored as data; an addon never executes code. The three
defaults (`v3-cinemeta.strem.io`, `torrentio.strem.fun`, `opensubtitles-v3.strem.io`) are seeded on
first run, and the Settings page installs, toggles and removes any other addon URL.

Torrent results are resolved server-side:

1. Torrentio entries are ranked by a streaming score: live AVC releases score highest because the
   video stream can be copied untouched, HEVC/HDR and CAM rips are demoted even inside an MP4
   container, swarm size dominates dead releases, and file size is weighed against the bitrate the
   target quality needs so a 60 GB remux cannot outrank a lean 1080p release.
2. The winner's `infoHash`, `fileIdx` and trackers are packed into a signed token and exposed as
   `/api/torrent?token=…`; raw magnets never reach the client.
3. `torrent-stream` joins the swarm and caches pieces in the OS cache directory. MP4/M4V/WebM files
   are served with HTTP Range support.
4. MKV/AVI files are piped through ffmpeg (`-c:v copy`, audio to AAC, fragmented MP4), which
   preserves quality and keeps CPU cost low while making the stream playable in every browser.
5. Range responses are capped at 8 MB and the following 8 MB is prefetched only after the current
   response completes, so read-ahead never steals bandwidth from the chunk the viewer is waiting
   for. No unbounded response can pin a stalled read.
6. Opening a watch page pre-warms the highest-ranked torrent, so the first play is faster; the
   health probe has already pulled its opening pieces. The engine releases idle swarms
   after thirty minutes and keeps at most ten active swarms, because every probed release holds a
   swarm open for the five minutes its health result stays valid.
7. The player watches for stalls and media errors: after 15 seconds without progress (25 seconds
   on a cold start) it moves to the next ranked release, keeps the current position and resumes
   automatically when the new release has data. A separate watchdog catches streams that stop
   advancing without firing `waiting`.

The home page builds six catalogue-wide shelves from the addon manifest (`top`, `year` and
`imdbRating` for movies and series) plus thirteen genre shelves, 24 titles each. The `/browse` page
goes past the curated shelves: `/api/catalogue` passes Cinemeta's `skip` parameter as
`(page - 1) * 50`, filters by `genre`, and supports `popular` (`top`), `top` (`imdbRating`) and
`new` (`year`) ordering, so every catalogue title is reachable. Without a season
in the URL, series playback resolves to the first real season: Cinemeta exposes "Specials" as
season 0, and defaulting to it returned almost no torrents. Merged search results are ranked by
title relevance instead of round-robin interleaving, then de-duplicated across providers.

## Vidlink direct HTTP streams

Torrent failure is the common case on a cold or dead swarm, so the worldwide provider also asks
Vidlink for a direct HTTP stream whenever Cinemeta supplies a TMDB id:

1. `GET https://enc-dec.app/api/enc-vidlink?text={tmdbId}` returns the obfuscated id the Vidlink
   player uses. It is cached for thirty minutes per id.
2. `GET https://vidlink.pro/api/b/movie/{id}?multiLang=0` (or `/api/b/tv/{id}/{season}/{episode}`)
   with `x-playback-environment: dash-hevc` returns `stream.playlist` (an MPD), a
   `stream.playlistHeaders.Cookie` and a caption list. Every other value of that header returns a
   decoy `stream.qualities` ladder whose hosts (`www.fzmovies.cms`) do not resolve, so the resolver
   only accepts responses that carry a real `.mpd` plus the edge cookie.
3. The MPD lives on `*.hakunaymatata.com` and answers 403 without `Edge-Cache-Cookie`, which a
   browser cannot attach to a media request. The playlist URL and the cookie therefore travel inside
   one HMAC-signed media token (`x` field) to `/api/vidlink`; the token is the only way either value
   can reach the CDN, and the route refuses any host outside `hakunaymatata.com`.
4. The route fetches the manifest server-side, rewrites every `SegmentTemplate` (both
   `initialization` and `media`) into signed same-origin URLs that carry `$RepresentationID$` and
   `$Number%05d$` as query parameters, substitutes those parameters per segment request, and streams
   the CDN bytes back. Templates using `$Time$` or `$Bandwidth$` are rejected instead of being
   rewritten into links that cannot resolve.
5. The edge is slow on a cold title and fast afterwards: measured manifest fetches took 5.7 s cold,
   the first 1.5 MB video segment 16–28 s, and later segments 0.2–8 s. `lib/providers/vidlink-cache.ts`
   therefore keeps the manifest (60 s) and segments (10 min, 96 MB LRU) in memory, prewarms the
   manifest, both init segments and the opening three segments of each adaptation set when the watch
   page resolves a source, and deduplicates concurrent downloads of one segment into a single
   upstream session shared by the prewarm and the player. Cold segments stream through to the
   browser; only completed bodies are cached, and cache hits are served locally with Range slicing.
6. The player attaches the result with `dash.js`, buffering up to 30 s (45 s at top quality) so the
   prefetch can run ahead of the playhead, with a 20 s attach deadline. The free edge currently
   serves a 480p HEVC ladder (`bandwidth="500000"` video, 128 kbps audio), so a stalled CDN is a
   bandwidth problem, not a codec one; a decode failure still fails over to the next ranked release.
7. Captions (`.srt`) go through `/api/subtitle`, which proxies them and converts to WebVTT, so the
   CDN's CORS policy never matters.

## MovieBox and Punkflix HTTP resolvers

The worldwide provider also resolves two TMDB/title-keyed catalogues for every detail request,
alongside Vidlink and the addons:

1. **MovieBox** (`lib/providers/moviebox.ts`). The MovieBox 4.x APK talks to
   `api*.aoneroom.com/wefeed-mobile-bff/*` with signed app headers, but its public web BFF
   `https://h5-api.aoneroom.com/wefeed-h5api-bff` answers guests: bootstrapping `/home?host=moviebox.ph`
   sets an `x-user` guest JWT (kept in memory until its `exp`), `POST /subject/search` finds
   titles, `GET /detail?detailPath=` lists seasons/episodes, and
   `GET {player-domain}/wefeed-h5api-bff/subject/play` returns direct MP4 ladders (360p–2160p,
   often Hindi, H.264/AAC). The CDN (`*.hakunaymatata.com`) returns 429 without a Referer, so the
   proxy replays signed upstream headers from the media token's `x` field. `.SRT` captions come
   from `/subject/caption` on a signed CloudFront host and convert to WebVTT through `/api/subtitle`.
   Title matching strips `[Hindi]`, `S1-S5` and `Dual Audio` tags and boosts Hindi releases and
   exact years (`lib/providers/moviebox-match.ts`).
2. **Punkflix** (`lib/providers/punkflix.ts`). The Cinezo player's backend answers
   `https://punkflix.net/movie/{tmdbId}.json` and `/tv/{tmdbId}/{season}/{episode}.json` with a
   4K/1080p HLS master playlist that carries separate audio renditions (frequently Hindi
   DDP/EAC3 5.1) and VTT subtitle tracks. JSON, playlist, segments and subtitles all require the
   `Referer: https://player.cinezo.live/` header; it travels in the signed token `x` field and the
   HLS rewriter carries it onto every child playlist/segment token. The host sits behind
   Cloudflare and intermittently rate-limits; failures are cached briefly and never block other
   sources.

The Blogger-based sites `dekho.fun`, `mwsguy.com`, `movienora.com` and `4kcinema.sbs` are frontends
on one network: their home/search pages render TMDB metadata and their players embed the same
third-party hosts (`nxsha`, `flixer`, `videasy`-style, `hdplay4u`). The embed pages either hide
streams behind a sealed/empty payload (`hdplay4u`) or fetch them through WASM/poster-server
protocols (`flixer`); `downloads2.wing.st` does return direct links but they are almost all large
Matroska files browsers cannot play, so those sites are not wired in.

Sources are ranked by measured health, not by reputation. `lib/providers/stream-rank.ts` assigns a
tier — `ready` (proven to deliver bytes), `slow`, `unproven`, `dead` — and sorts within a tier. An
HTTP source starts at `slow`; a torrent only outranks it after the engine measures ≥ 1.5 MB/s. A
swarm that yields no first chunk within the probe window is marked `dead`, kept in the list for a
manual retry, and never used for automatic failover.

## Running permanently on Windows

`scripts/local-service.ps1` is a supervised loop: it starts the production server, restarts it
five seconds after any exit, and refuses to start a second copy when `/api/health` already
answers. `scripts/install-local-service.ps1` registers it as the `CloudPeek` scheduled task at
sign-in with an unlimited execution window, so the site survives terminal closes and reboots.
Logs go to `.data/logs/server.log`. Torrent pieces live in the OS cache directory rather than the
repository because tracing multi-gigabyte sparse files during `next build` crashed the build.

## Liquid Glass interface

The visual system follows the Apple Liquid Glass language used by XKiLLER's CloudStream Pro:

- **Real frosted surfaces** — `.glass`, `.glass-soft` and `.glass-strong` combine translucent
  fills, `backdrop-filter` blur with saturation, an inset top highlight and a deep drop shadow.
  They sit above a fixed aurora backdrop, so the blur has colour to refract. Because Lightning CSS
  can drop the unprefixed property when both variants are declared, `globals.css` only declares
  `backdrop-filter` and lets the build add prefixes.
- **Floating navigation** — the desktop header is a capsule with a specular sheen, white active
  pill and inline search. Phones get an iOS-style bottom dock (`MobileDock`) that is hidden on the
  watch page so it never covers player controls.
- **Hero and cards** — the featured title is a full-bleed backdrop with a centred title, rating
  pill and a white primary action. Cards use large radii, hover lift, a play affordance and IMDb
  rating pills from the catalogue data.
- **Player chrome** — the transport controls float as a single frosted deck instead of a full-width
  gradient, with glass popover menus for quality, speed and subtitles.
- **Consistent management pages** — Search, Settings, Library and Providers use the same glass
  cards, pill tabs and white primary buttons.

## Known limits

- No DRM playback.
- No live streams.
- No Chromecast/AirPlay (browser controls and Picture-in-Picture are available).
- No user accounts or cross-device sync; profiles are anonymous and deployment-local.
- CloudStream `.cs3` extensions remain unsupported by design.
- Third-party metadata quality varies; provider failures are isolated and shown in the UI.

## References

- CloudStream repository: <https://github.com/recloudstream/cloudstream>
- CloudStream Web (unofficial): <https://github.com/SusyBegula/cloudstream-web-unofficial>
- Stream Goat: <https://github.com/sherazi5110/stream-goat>
- CloudStream Pro (XKiLLER2006Y): <https://github.com/XKILLER2006Y/cloudstream-pro>
- GNU GPL v3: <https://www.gnu.org/licenses/gpl-3.0.html>
- Internet Archive advanced search: <https://archive.org/advancedsearch.php>
- Internet Archive metadata API: <https://archive.org/developers/md-read.html>
- WebVTT specification: <https://www.w3.org/TR/webvtt1/>
