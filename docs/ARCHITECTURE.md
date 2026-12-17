# Architecture

Cloud Peek is a single Next.js application. The App Router serves React UI and Node.js route
handlers from the same process; there is no separate backend service. Storage is abstracted behind
a small SQL adapter so the same code runs on SQLite locally and PostgreSQL in production.

## Runtime topology

```
Browser
  │  React UI (App Router, client components)
  │  <video> + hls.js + dash.js
  ▼
Next.js server
  ├── /api/home, /search, /media, /streams     provider aggregation
  ├── /api/catalogue, /browse                  paginated worldwide catalogue
  ├── /api/stream, /subtitle                   signed media proxy
  ├── /api/torrent, /vidlink                   torrent, DASH and HLS streaming
  ├── /api/library/*                           profile history/favourites
  ├── /api/providers, /plugins, /repositories  admin management
  └── /api/health, /settings                   diagnostics
        │
        ├── SQLite (node:sqlite)  or  PostgreSQL (pg)
        ├── Internet Archive API
        ├── Wikimedia Commons API
        ├── NASA images API
        ├── TED web pages (__NEXT_DATA__)
        ├── Stremio addons (Cinemeta, Torrentio, OpenSubtitles)
        ├── Vidlink direct HTTP streams
        └── installed web plugins (node:vm)
```

## Request flows

### Home

1. `GET /api/home` reads the optional profile cookie.
2. The provider registry loads built-in and installed/enabled plugin providers.
3. Every active provider's `getHome()` runs in parallel with a 25 s timeout.
4. Shelves are normalised, deduplicated and returned with per-provider errors.
5. The first featured item is resolved through `getMediaDetails`; failures fall back to summary
   data. Continue-watching entries are read from the profile.

Home, search and detail responses are cached in-process with TTLs (10 min home, 2 min search,
5 min details). Caches are invalidated by changing the registry signature (provider enablement or
plugin install/uninstall) rather than globally.

The aggregated home shell is also written to `/tmp/cloud-peek-home.json`
(`lib/providers/home-snapshot.ts`) because fanning out to every addon takes 5–20 s on a cold
process. A restarted server serves the persisted shell in a few hundred milliseconds and refreshes
it in the background; `HOME_SNAPSHOT_PATH` overrides the location, failed writes are ignored, a
signature mismatch discards the file, and a failed refresh keeps the previous shell with a 60 s
retry backoff. Continue-watching is always read live per profile and never persisted.

### Search

`GET /api/search?q=&page=&type=` fans out to every active provider in parallel. Results are
filtered by type, deduplicated by media key and merged round-robin so one provider cannot dominate
the first page. A provider failure is returned in `providerErrors` while other results still render.

### Playback

1. `GET /api/streams?key=...&season=&episode=` decodes the media key and finds the provider.
2. Details are loaded and, for series, the requested episode is selected.
3. `getStreams()` returns direct media and subtitle URLs. The Stremio provider runs the addon
   sweep and the Vidlink resolver together, then merges Vidlink's signed adaptive stream in front of
   the torrent list so the fastest source is first without hiding the others. Vidlink answers with
   either a DASH manifest or an HLS playlist depending on the title; both are carried as the same
   signed `/api/vidlink` source, and the manifest's audio languages and tallest representation
   travel with it when the edge answers within the resolver's short inspection window.
4. Sources are ranked by measured health (`lib/providers/stream-rank.ts`): proven HTTP sources
   first, then torrents measured at ≥ 1.5 MB/s, then unproven ones, then swarms flagged dead.
   Dead sources stay in the response for manual retry but the player never fails over into them.
   The player then applies the stored preferences on top (`lib/playback/preferences.ts`):
   direct HTTP releases keep the head of the list because they never wait on a swarm, and the
   preferred audio language, then the preferred resolution, order the torrent band. The ranked
   list is memoized on the source set — rebuilding it must not re-attach the media element.
5. Playback preferences (`audioLanguage`, `subtitleLanguage`, `subtitles`, `quality`) default to
   Hindi, Hindi, off and highest, are stored in `localStorage` under `cloud-peek.playback.v1`,
   and are written back whenever the player's menu changes one. The player reads the manifest's
   own audio tracks through dash.js `getTracksFor("audio")` / hls.js `audioTracks`, so a release
   without a Hindi track keeps its original audio and still lists every track it carries.
6. Every URL is checked against the provider's `allowedMediaHosts`.
7. Accepted URLs are signed into short-lived tokens and returned as `/api/stream?token=...`,
   `/api/subtitle?token=...` and `/api/vidlink?token=...`.
8. The browser player requests the proxy, which validates the token, re-checks the target against
   SSRF rules, forwards the request and streams the response back.

### Browse

`GET /api/catalogue?type=&sort=&genre=&page=` pages through Cinemeta's catalogue with
`skip = (page - 1) * 50`, validates the query with zod and returns `items`, `hasNext` and the genre
list. `app/browse/page.tsx` renders `BrowseClient` with type, sort and genre controls; the home page,
top nav and mobile dock all link to it.

Saved progress for the exact profile/media/season/episode is included in the playback response.

## Media proxy

`lib/media/proxy.ts` and `lib/media/tokens.ts` implement:

- HMAC-SHA256 tokens with payload `{ v, u, p, k, exp, h, x }` (version, upstream URL, provider id,
  kind, expiry, host allowlist, upstream headers).
- Maximum token lifetime of 24 hours; default 4 hours.
- Constant-time signature comparison.
- Rejection of non-HTTP(S), credentialed and private/link-local targets.
- DNS resolution checks for private, loopback, link-local, CGNAT and unique-local ranges on every
  request and redirect hop.
- Provider host allowlist enforcement on redirects and on every HLS child URL.
- Range request forwarding and `206 Partial Content` passthrough for seeking.
- HLS playlist rewriting: segment URIs, variant playlists, `EXT-X-KEY`, `EXT-X-MAP`,
  `EXT-X-MEDIA` and `EXT-X-I-FRAME-STREAM-INF` are rewritten through the proxy; `data:` URIs are
  left alone.
- DASH manifest rewriting in `/api/stream` and `/api/vidlink`: `SegmentTemplate` init and media
  templates are signed into same-origin URLs, `$RepresentationID$`/`$Number` are substituted per
  segment request and any CDN headers (cookies, `X-MB-Token`, referer) travel inside the signed
  token, never in the query string. Direct addon DASH releases reuse the same `/api/stream` proxy.
- Vidlink segment cache (`lib/providers/vidlink-cache.ts`): manifest, init and media segments are
  held in memory (96 MB LRU, 10 min TTL). One upstream download per segment is shared by the
  prewarm and the player; a cold segment is buffered whole and answered with a real
  `Content-Length`, because a truncated chunked body is a network error dash.js cannot repair. A
  30 s body-stall watchdog aborts a wedged edge connection and the fetch retries from zero, cache
  hits are served locally with Range slicing, and the resolver prewarms the manifest, both init
  segments and the opening six segments while the watch page is still rendering.
- Subtitle decoding (UTF-8, UTF-16LE/BE with BOM) and SRT→WebVTT conversion.

## Providers

`lib/providers/types.ts` defines the internal contract. A provider returns normalised objects; the
public serialisers (`lib/providers/public.ts`) add encoded media keys and strip internal stream
data before it reaches the browser.

Built-ins are registered in `lib/providers/registry.ts`. Installed plugins are wrapped by
`lib/plugins/provider.ts` into the same interface, so aggregation never branches on provider type.

Provider enable/disable state is stored in `app_settings` and reflected in the registry signature.
Plugin providers are identified as `plugin-<manifest id>`.

## Plugin sandbox

`lib/plugins/sandbox.ts` compiles plugin code with `node:vm`:

- Context exposes only `module`, `exports`, `console`, `URL`, `URLSearchParams`, `TextEncoder`,
  `TextDecoder`, `atob` and `btoa`.
- No `process`, `require`, `fetch`, `Buffer`, filesystem or timer globals are exposed directly.
- Code generation from strings and WebAssembly are disabled.
- Compilation is limited to 2.5 s; method calls have per-call deadlines (20 s default).
- The HTTP bridge is HTTPS-only, restricted to the manifest domains (wildcards allowed), limited
  to 15 s, 4 MB responses and three redirects, and blocks private addresses.
- HTML helpers use Cheerio with a 3 MB input cap and a 300-node selection cap.

The runtime is deliberately described as **admin-trusted**. A VM escape would affect the whole
server; only install plugins and repositories you trust. See [SECURITY.md](../SECURITY.md).

## Repository sync

`lib/plugins/repository.ts`:

1. Normalises the repository URL (HTTPS or the built-in `/repo/repository.json` path).
2. Fetches and validates `repository.json`.
3. Resolves each `pluginLists` entry relative to the repository URL.
4. Validates each plugin list and classifies entries:
   - web-compatible when `webUrl` or `url` ends in `.webplugin.json`
   - incompatible when it is a `.cs3`, JAR, ZIP or APK artifact
5. Stores the catalogue as JSON with a sync timestamp and warning list.
6. On install, fetches the web manifest, validates it, enforces an optional SHA-256 hash, fetches
   the plugin code, checks declared domains and compiles it before persisting.

The official repository ships with the app and cannot be removed. It lists one real web plugin.

## Storage

`lib/db/index.ts` selects SQLite or PostgreSQL from `DATABASE_URL`.

| Table | Purpose |
| --- | --- |
| `profiles` | Anonymous profile ids |
| `history` | Progress per profile/media/season/episode, unique constraint |
| `favorites` | Favourites per profile/media |
| `app_settings` | Provider enable/disable flags and profile metadata |
| `repositories` | Repository URL, display data, cached catalogue, last sync |
| `plugins` | Installed manifest JSON, source code, enabled flag |

SQLite uses `node:sqlite`'s `DatabaseSync`; the Postgres adapter uses `pg` and rewrites `?`
placeholders to `$n`. Migrations are idempotent `CREATE TABLE IF NOT EXISTS` statements executed on
first DB access, and the official repository row is seeded with `ON CONFLICT DO NOTHING`.

## Front end

- `app/page.tsx` → `HomeClient` (featured hero, shelves, continue watching)
- `app/search/page.tsx` → `SearchClient` (filters, pagination, suggestions)
- `app/browse/page.tsx` → `BrowseClient` (worldwide catalogue, type/sort/genre, 50 per page)
- `app/watch/[key]/page.tsx` → `WatchClient` + `VideoPlayer`
- `app/library/page.tsx` → `LibraryClient` (continue, history, favourites)
- `app/providers/page.tsx` → `ProvidersClient` (tabs for providers/extensions/repositories)
- `app/settings/page.tsx` → `SettingsClient` (health, storage, profile reset)

Client data access goes through `lib/client/api.ts` (timeouts, typed errors, admin token header)
and types re-exported from `lib/client/types.ts`. The theme uses Tailwind CSS 4 and no external
image CDN dependency.

### Design system

The interface is built on tokens declared in `app/globals.css`, not ad-hoc colours:

- Palette: warm near-black canvas `#080706`, panel `#0e0c09`, ivory text `#f4efe5`, mist body,
  marquee amber accent `#e9b44c`, soft accent `#f0cd85`.
- Type: Instrument Serif for display headings (`.display`), JetBrains Mono for labels and
  metadata (`.mono`, `.eyebrow`), Inter for body copy. All three are bundled through Fontsource so
  the app renders without a network font request.
- Components: `.surface` / `.surface-raised` for content, `.btn-primary` (ivory), `.btn-accent`
  (amber), `.btn-glass` / `.btn-ghost` for secondary actions, `.chip` / `.chip-active` for filters,
  `.poster-frame` for consistent poster radii and `.hero-scrim` for the billboard wash.
- Glass is reserved for floating chrome (navigation, mobile dock, player deck, notices). Content
  surfaces stay flat; a 3.5% grain overlay supplies texture.
- Layout uses `var(--page-gutter)` and a `1600px` max width; the home hero is an inset billboard
  that tucks under the floating header.

## Configuration modules

- `lib/config.ts` — version, site URL, admin token, SQLite path, validation
- `lib/constants.ts` — public app name, description and repository URL
- `lib/errors.ts` — typed application/provider/validation errors with status codes
- `lib/api.ts` — response helpers, same-origin and admin checks, route wrapper

## Design constraints

- Server-only modules import `server-only` where possible. `lib/plugins/sandbox.ts` is importable
  by tests without the client guard, but is only imported from server routes.
- No global mutable state beyond the DB adapter and provider registry singletons, both keyed on
  `globalThis` to survive Next.js dev reloads.
- All provider network calls go through `safeFetch` and timeouts.
- Browser APIs are feature-detected; unsupported HLS falls back to native playback when available.
