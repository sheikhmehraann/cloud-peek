# Testing

Cloud Peek has three test layers plus offline asset validation.

## Unit tests (Vitest)

```bash
npm test
npm run test:watch
```

Coverage targets the security- and correctness-critical modules that do not need a browser:

| File | What it covers |
| --- | --- |
| `tests/unit/archive.test.ts` | Internet Archive metadata parsing, movie/series detection, duplicate encode grouping, season folders, Lucene sanitising |
| `tests/unit/tokens.test.ts` | HMAC stream tokens, tampering, expiry, kind confusion, oversized lifetimes |
| `tests/unit/subtitles.test.ts` | SRT→WebVTT timestamps, BOM/CRLF handling, UTF-16 decoding |
| `tests/unit/ssrf.test.ts` | Private IPv4/IPv6 classification, scheme/port/credential rejection, allowlist matching |
| `tests/unit/hls.test.ts` | HLS segment, variant, key and map rewriting; `data:` passthrough |
| `tests/unit/plugin-sandbox.test.ts` | VM compilation, global isolation, required methods, domain/HTTPS enforcement, Cheerio helpers |
| `tests/unit/plugins.test.ts` | CloudStream `.cs3` classification, web manifest validation, repository URL normalisation |
| `tests/unit/media-id.test.ts` | URL-safe media key round-trips, malformed keys, stable ids |
| `tests/unit/providers-public.test.ts` | Wikimedia Commons title cleanup, NASA asset labelling and TED summary mapping; HTTPS upgrades, preview filtering and unique ids |
| `tests/unit/peertube.test.ts` | PeerTube item ids, file/HLS ordering, captions and stream data |
| `tests/unit/stremio.test.ts` | Addon manifest validation, torrent candidate parsing, release scoring, episode mapping, DASH/HLS direct sources and upstream proxy headers |
| `tests/unit/search-rank.test.ts` | Relevance ranking, duplicate collapsing and provider tie-breaks |
| `tests/unit/mp4.test.ts` | MP4 `moov` atom detection, fast-start and non-fast-start layouts |
| `tests/unit/vidlink.test.ts` | DASH `SegmentTemplate` substitution, manifest rewriting, placeholder rejection, CDN host matching, HLS playlist/segment rewriting, master-playlist media listing, DASH/HLS language and height parsing |
| `tests/unit/dash.test.ts` | Generic DASH manifest detection, segment template rewriting and placeholder rejection |
| `tests/unit/playback-preferences.test.ts` | Hindi/highest/off defaults, storage round-trip and junk rejection, language aliases and matching, source ordering with HTTP-first tiers and dead swarms last, audio/subtitle pickers, quality labels |
| `tests/unit/stream-rank.test.ts` | Health tiers, HTTP vs measured torrent ordering, dead-swarm demotion, availability flags |
| `tests/unit/home-snapshot.test.ts` | Home shell persistence, signature invalidation, stale-while-revalidate, failed-refresh fallback |

Run a single file with `npx vitest run tests/unit/tokens.test.ts`.

## Offline plugin validation

```bash
npm run validate:plugins
```

Parses the shipped repository, plugin list and manifest, then compiles the plugin entry in the real
sandbox. This catches broken JSON, schema drift, missing files and syntax errors without starting a
server.

Add it to pre-release checks; CI runs it on every push.

## Live smoke test

```bash
npm run smoke
npm run smoke -- --base https://your-deployment.example
```

`scripts/smoke-live.mjs` exercises a **running** instance over HTTP: health, provider listing,
home shelves, the paginated browse catalogue (pages, genres, movies and series), search, media
details, stream sources, an HTTP Range request through the media proxy, a Vidlink DASH manifest and
init segment through `/api/vidlink`, subtitle conversion, history/favourite persistence, continue
watching, repository sync, plugin install, plugin search, plugin playback, provider
enable/disable, and profile reset. It exits non-zero on failure and is the fastest way to prove a
deployment (local or Cloud Run) is working.

Set `ADMIN_TOKEN` in the environment when the instance is admin-protected; the repository-sync and
provider-toggle checks use it. Without it those two checks are skipped, everything else still runs.

## End-to-end tests (Playwright)

```bash
npm run e2e
```

The Playwright config builds the app, starts the standalone server on port `3100` with an isolated
SQLite database at `./.data/e2e.db`, and runs against a real browser. Local runs use installed
Google Chrome; CI uses Playwright's bundled Chromium. Tests call the real Internet Archive,
Wikimedia Commons, PeerTube, NASA and TED, plus the built-in `Open Movies` plugin, so they require
outbound network access.

Useful switches:

```bash
E2E_PORT=3200 npm run e2e          # different port
E2E_USE_DEV=1 npm run e2e          # run the dev server instead of a build
E2E_SKIP_BUILD=1 npm run e2e       # reuse an existing build (starts it for you)
npx playwright test tests/e2e/smoke.spec.ts
npx playwright show-report
```

| Spec | What it proves |
| --- | --- |
| `smoke.spec.ts` | Health endpoint, home shelves render, navigation and headings |
| `catalog.spec.ts` | Search UI + API, watch page, signed source URLs, HTTP 206 Range through the media proxy (W3C source, reachable from CI), favourite persistence |
| `library.spec.ts` | History/continue/favourites rendering, percentage/remaining time, profile reset clears data |
| `providers.spec.ts` | Official repository catalogue, web plugin install, plugin search/streams, provider page tabs, provider toggle restore, unsafe repository rejection |
| `worldwide.spec.ts` | Worldwide search and stream resolution, addon manager, playback defaults starting Hindi/highest/off and surviving a reload |

The suite is deliberately serial (`workers: 1`) because it shares one SQLite file and browser
profile. It cleans up mutations it creates (favourites, provider enablement) where practical.

### Troubleshooting E2E

- **Browser not found** — install Chrome, or remove `channel` in `playwright.config.ts` and run
  `npx playwright install chromium`.
- **Port already in use** — set `E2E_PORT` or stop the previous server.
- **`next start` warning** — the project uses `output: "standalone"`; use
  `scripts/start-standalone.mjs` (the config already does).
- **Slow first run** — the Internet Archive API can take several seconds. Tests use 90 s timeouts.
- **Stale data** — delete `./.data/e2e.db` to start from a clean profile/repository state.

## Type checking and build

```bash
npm run typecheck
npm run build
```

`typecheck` is a strict `tsc --noEmit`. The production build also type-checks. Both are required in
CI.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. `npm run validate:plugins`
5. `npm run build`
6. Playwright Chromium install + `npm run e2e`

`E2E_SKIP_BUILD=1` lets the E2E job reuse the build produced in step 5. A separate deploy workflow
is manual-only and requires GCP Workload Identity Federation configuration; see
[DEPLOYMENT.md](DEPLOYMENT.md).

## Manual QA checklist

Before tagging a release, verify in a real browser:

- [ ] Home renders hero and at least three shelves; Refresh works.
- [ ] Browse pages through movies and series, changes sort and genre, and page 2 shows new titles.
- [ ] Search with an empty query is rejected; type filters work; paging loads more.
- [ ] A movie opens, plays, seeks, changes quality, toggles subtitles and enters fullscreen/PiP.
- [ ] Resuming a partially watched title prompts and seeks to the saved position.
- [ ] A series episode plays; autoplay-next appears at the end and advances.
- [ ] Removing a history entry and "clear all" update Continue watching.
- [ ] Favourite toggles from watch and library pages.
- [ ] Providers: disable/enable Internet Archive, Wikimedia Commons, PeerTube, NASA and TED; install/uninstall
  Open Movies; sync the official
      repository; add a bad URL and see a clear error.
- [ ] Settings: health check passes; reset profile requires confirmation and clears data.
- [ ] `ADMIN_TOKEN` set: mutations fail with 401 until the token is saved in the browser.
- [ ] Mobile viewport: navigation sheet, rails and player controls remain usable.

## Known test limitations

- No coverage for DRM (not supported).
- E2E depends on third-party network availability; provider outages can fail catalogue tests.
  GitHub Actions runners are often blocked or throttled by `archive.org` for media downloads, so the
  HTTP Range assertion uses the W3C-hosted sample exposed by the official plugin. Internet Archive
  catalogue/search/detail integration is still exercised, and `npm run smoke` verifies IA byte
  streaming on a normal network and against deployments.
- The Postgres adapter is exercised only in deployment/smoke checks, not in the default unit run.
- VM isolation is tested for obvious escapes, not formally verified.
