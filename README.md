# Cloud Peek

[![CI](https://github.com/sheikhmehraann/cloud-peek/actions/workflows/ci.yml/badge.svg)](https://github.com/sheikhmehraann/cloud-peek/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)

A browser-native streaming front end with a CloudStream-inspired provider, repository and plugin
system. Built with Next.js, React and TypeScript; runs on a laptop with SQLite or on Google Cloud
Run with Cloud SQL Postgres.

Cloud Peek does not host video. It aggregates catalogue and playback metadata from providers you
enable, then plays the media through a signed, domain-restricted reverse proxy.

**Project status:** feature-complete for local/self-hosted use and covered by unit and end-to-end
tests. Google Cloud deployment assets are included, but this checkout has not been deployed to a
live GCP project — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the guarded procedure.

## What works

- **Worldwide catalogue** — every movie and series in the IMDb catalogue through the open Stremio
  addon protocol. Cinemeta supplies posters, ratings and episodes; Torrentio supplies playable
  sources in every language; OpenSubtitles v3 supplies subtitles. All three are installed and
  enabled on first run, and any other addon manifest URL can be added from Settings. The home page
  mixes six catalogue-wide shelves (popular, new and top rated, movies and series) with thirteen
  genre shelves, 24 titles each, and **Browse** pages through the whole catalogue 50 titles at a
  time with type, sort and genre filters.
- **Real playback** — MP4 torrents stream straight to the browser with Range seeking. MKV and AVI
  releases are remuxed to fragmented MP4 on the fly: video is copied untouched and audio is
  converted to AAC, so Chromium and Safari can play them. The torrent engine caches pieces in the
  OS cache directory (`%LOCALAPPDATA%\CloudPeek\torrents` on Windows) and also plays HLS, DASH and
  direct addon streams. When a title has a TMDB match, Vidlink supplies an adaptive DASH or HLS
  manifest (480p to 1080p, Hindi and English audio tracks where the CDN publishes them); its
  manifest and segments are proxied with the CDN cookie the browser cannot send, held in an
  in-memory segment cache and prefetched six segments ahead of the playhead.
- **Local files** — videos in `%USERPROFILE%\Videos\Movies` (or the semicolon-separated folders in
  `LOCAL_MEDIA_DIRS`) appear through the built-in Local Files provider: one card per movie, each
  cut listed as a quality option, streamed through a signed same-origin endpoint with Range
  seeking. Files still being written stay hidden until they have been quiet for 30 seconds.
- **Playback defaults** — Hindi audio, the highest available resolution and subtitles off, stored
  per browser under `cloud-peek.playback.v1`. The Settings page edits the same values; the player
  writes back whenever a language, resolution or subtitle is picked, so the next title opens the
  same way. A release without a Hindi track keeps its own audio and lists every track the manifest
  carries, and subtitles stay off until one is chosen.
- **Buffering protection** — the player sorts the resolved releases itself: direct HTTP streams
  first, then health-measured torrents, slow swarms, unmeasured swarms and dead torrents last, with
  the chosen language and resolution ordering each band. A release that never produces a first
  chunk is flagged dead, kept for manual retry and skipped by the automatic failover. The watch
  page pre-warms the top source, torrent Range responses are capped at 8 MB and the next 8 MB is
  fetched only after the current chunk completes, the torrent proxy answers 504 within 9–12
  seconds instead of hanging on an empty swarm, and the Vidlink proxy buffers each segment whole,
  retries a wedged upstream and answers with a real `Content-Length` instead of truncating a
  chunked body. A stall re-attaches the same release twice at the current position before another
  direct source is considered, and failover only enters a source the server measured as ready;
  the first re-attach lands within 12 s mid-film, 20 s on start or 25 s for a cold seek, and the
  watchdog also catches streams that stop advancing without firing `waiting`.
- **Slate and lime interface** — a near-black slate canvas with a lime accent and cool off-white
  type, Bricolage Grotesque display headings against Instrument Sans body copy and JetBrains Mono
  labels, a billboard hero, poster rails with scroll-aware arrows, a compact top navigation bar and
  an iOS-style bottom dock on phones. Glass is reserved for floating chrome, the player deck and
  notices; content sits on flat surfaces.
- **Worldwide catalogue** — `/browse` pages through every movie and series the catalogue addons
  know, with type, sort and genre filters and 50 titles per page, so the catalogue is not limited
  to the rows on the home page.
- **Providers** — five built-in public-media libraries: Internet Archive (public-domain films,
  silent era, sci-fi, classic TV, cartoons), Wikimedia Commons (freely licensed films and
  animation), PeerTube (federated video from Blender, Framatube, MakerTube, TILvids, Diode Zone,
  Lone Earth and more community instances), NASA (missions, launches and documentaries) and TED
  (technology, science, design, global issues and business talks), plus a bundled, sandboxed
  `Open Movies` web plugin installed on first run.
- **CloudStream-format repositories** — read `repository.json` / `plugins.json`, catalogue `.cs3`
  Android extensions and mark them incompatible instead of downloading them; install web plugins
  published through a `webUrl` pointing at a `.webplugin.json` manifest. On first run Cloud Peek
  imports the official CloudStream community index plus a curated bundle, syncs every catalogue in
  the background, and auto-installs browser-compatible web plugins. The Extensions tab is
  searchable and paginated, and the Repositories tab accepts CloudStream Pro short codes such as
  `864` as well as one-click **Add all** / **Add 6 defaults**.
- **Search** — fan-out search across enabled providers with type filters, pagination and
  relevance merging: exact and prefix title matches rank first, the worldwide catalogue outranks
  archive duplicates, and results are de-duplicated across providers.
- **Details** — movies and multi-season series, episode lists, posters, metadata, cast, genres,
  ratings and runtime.
- **Playback** — signed media proxy with Range support, HLS playlist rewriting, DASH manifest and
  segment rewriting, SSRF protection, provider host allowlists and SRT→WebVTT subtitle conversion.
- **Player** — custom React player built on `<video>` + `hls.js` + `dash.js`, keyboard shortcuts,
  audio-language, resolution and source selection, subtitle tracks, resume prompt, autoplay-next
  episode, fullscreen and Picture-in-Picture.
- **Library** — anonymous profile cookie with watch history, continue watching, favourites,
  progress restore, per-entry removal and profile reset.
- **Admin controls** — enable/disable providers, install/uninstall plugins, sync and add
  repositories, protected by an optional `ADMIN_TOKEN`.
- **Storage** — zero-config SQLite (`node:sqlite`) for local use; PostgreSQL (`pg`) in production.

## Quick start

Requirements: Node.js 22.5+ (Node 24+ recommended for unflagged `node:sqlite`) and npm. MKV remuxing
uses ffmpeg: `ffmpeg-static` is installed automatically, and a local `.tools/ffmpeg` binary or
`FFMPEG_PATH` is used when that package cannot download one.

The simplest path builds and runs the production app, opens the browser and keeps a stable local
secret:

```bash
npm install
npm run start:local
```

Open <http://localhost:3000>. With no configuration Cloud Peek creates `./.data/cloudpeek.db`, uses
SQLite, enables the worldwide addon catalogue (Cinemeta, Torrentio, OpenSubtitles v3) plus Internet
Archive, Wikimedia Commons, PeerTube, NASA and TED, and installs the bundled `Open Movies` web
plugin on first boot, so every provider is ready without setup. The database path is pinned to the project
root even when the production server runs from `.next/standalone`. Use `npm run start:local --
--build` to force a rebuild and `-- --port 3200` to change the port.

For development with hot reload:

```bash
npm run dev
```

On Windows PowerShell everything is the same:

```powershell
npm install
npm run start:local
```

> If you open the dev server through `127.0.0.1` or a LAN address, Cloud Peek automatically allows
> those origins so React hydrates correctly. Production builds are not affected.

### Run permanently on Windows

`npm run start:local` stops when its terminal closes. To keep Cloud Peek running in the background
at sign-in, register it as a Windows scheduled task once:

```powershell
npm run install:service
```

That registers the `CloudPeek` task, starts it immediately, and points it at
`scripts/local-service.ps1`, which restarts the server if it ever exits. Logs are written to
`.data/logs/server.log`. The site stays at <http://localhost:3000>, the SQLite library and torrent
cache survive restarts in `.data/`, and the task survives reboots.

```powershell
Get-ScheduledTask CloudPeek                     # check status
Stop-ScheduledTask CloudPeek                    # stop
Start-ScheduledTask CloudPeek                   # start again
Unregister-ScheduledTask CloudPeek -Confirm:$false   # remove autostart
```

Run `npm run serve:local` instead if you want the same supervised loop attached to a visible
terminal session.

Run the live feature check against any running instance:

```bash
npm run smoke
npm run smoke -- --base http://localhost:3000
```

### Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `SESSION_SECRET` | Production | HMAC key for stream/subtitle proxy tokens. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. |
| `DATABASE_URL` | No | `sqlite:./.data/cloudpeek.db` or a Postgres URL. Empty means local SQLite. |
| `SQLITE_PATH` | No | Overrides the SQLite file path. |
| `ADMIN_TOKEN` | Production | When set, all provider/plugin/repository mutations require `x-admin-token`. |
| `FFMPEG_PATH` | No | Path to an ffmpeg binary for MKV remuxing. Defaults to `ffmpeg-static`, then `.tools/ffmpeg`, then `ffmpeg` on `PATH`. |
| `TORRENT_PATH` | No | Where the torrent engine caches pieces. Defaults to the OS cache directory (`%LOCALAPPDATA%\CloudPeek\torrents`, `~/Library/Caches/CloudPeek/torrents` or `~/.cache/cloudpeek/torrents`). Keep it outside the repository. |
| `TORRENT_DISABLE` | No | Set `true` to disable the torrent engine and expose only direct/HLS addon streams. |
| `LOCAL_MEDIA_DIRS` | No | Semicolon-separated folders the Local Files provider indexes. Defaults to `%USERPROFILE%\Videos\Movies` (`~/Videos/Movies` on macOS/Linux). |
| `COMMUNITY_AUTO_IMPORT` | No | Set `false` to stop importing the official CloudStream repository index on first visit. Default `true`. |
| `COMMUNITY_AUTO_SYNC` | No | Set `false` to stop the background catalogue sync. Default `true`. |
| `NEXT_PUBLIC_SITE_URL` | Production | Public origin, e.g. `https://cloudpeek.example.com`. |
| `NEXT_PUBLIC_REPO_URL` | No | GitHub repository link shown in the UI. |
| `HOME_SNAPSHOT_PATH` | No | Where the last home-catalogue snapshot is persisted for instant restarts. Defaults to `cloud-peek-home.json` in the OS temp directory. |

Never commit `.env`. `.data/` and `.env` are gitignored.

## Scripts

```bash
npm run dev              # development server with hot reload
npm run start:local      # build (once) + start production + open browser
npm run serve:local      # supervised local server (restarts on exit)
npm run install:service  # Windows: start automatically at sign-in
npm run build            # production build (standalone output)
npm start                # start an existing standalone build
npm run smoke            # live feature check against a running instance
npm run typecheck        # tsc --noEmit
npm test                 # Vitest unit suite
npm run e2e              # Playwright end-to-end suite (builds first)
npm run validate:plugins # offline validation of public/repo assets
npm run db:init          # print DB dialect and table summary
```

`npm start` runs `scripts/start-standalone.mjs`, which copies `public/` and `.next/static/` into
`.next/standalone/` before launching the server. This is required because the repository uses
`output: "standalone"`.

## How providers work

A provider implements four optional methods:

```ts
interface Provider {
  manifest: ProviderManifest;
  getHome(): Promise<ProviderHome>;
  search(query, page, options): Promise<SearchResultPage>;
  getDetails(itemId): Promise<MediaDetails>;
  getStreams(details, episode?): Promise<{ sources: StreamSource[]; subtitles: SubtitleSource[] }>;
}
```

`lib/providers/service.ts` fans out calls across enabled providers with per-call timeouts and TTL
caches, wraps failures per provider, merges results round-robin and signs every playable URL with an
HMAC token bound to the provider's allowed media hosts.

### CloudStream compatibility

CloudStream is a GPL-3.0 Android/Kotlin application; its extensions are JVM `.cs3` artifacts loaded
with Android's `DexClassLoader`. They cannot execute in a browser or in Node.js. Cloud Peek therefore
implements the same repository discovery format while running only declarative, sandboxed
JavaScript plugins. See [docs/RESEARCH.md](docs/RESEARCH.md) and
[docs/PLUGIN_API.md](docs/PLUGIN_API.md).

No CloudStream source code is copied. Formats and concepts are reimplemented from public
documentation and source inspection.

## Security model

- Media and subtitle URLs are proxied through `/api/stream` and `/api/subtitle` with HMAC-signed
  tokens containing an expiry and host allowlist. The proxy rejects private/link-local targets,
  credentials, non-HTTP(S) schemes and allowlist escapes on every redirect.
- Web plugins run in a `node:vm` context with no `process`, `require`, filesystem or network
  globals, code generation disabled, a 2.5 s compile budget, per-call timeouts, response-size caps
  and an HTTPS-only HTTP bridge restricted to the manifest's declared domains.
- Plugin code is admin-trusted. The VM is a hardening boundary, not a hostile-tenant sandbox; do
  not install repositories you do not trust.
- Profiles are anonymous, HttpOnly, `SameSite=Lax` cookies. There are no user accounts and no
  third-party analytics.
- Mutating endpoints require same-origin requests and, when configured, an admin token.

Report vulnerabilities privately — see [SECURITY.md](SECURITY.md).

## Deployment

Docker, Cloud Build, Cloud Run, Cloud SQL, Secret Manager and GitHub Actions assets live in this
repository. Start with [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Google Cloud, or
[docs/FREE_HOSTING.md](docs/FREE_HOSTING.md) for no-card options (Cloudflare Tunnel and Render).

## Documentation

- [docs/RESEARCH.md](docs/RESEARCH.md) — CloudStream research, findings and compatibility decisions
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — runtime architecture, request flows and data model
- [docs/PLUGIN_API.md](docs/PLUGIN_API.md) — repository and web plugin authoring
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Google Cloud and Docker deployment
- [docs/FREE_HOSTING.md](docs/FREE_HOSTING.md) — free public URL and Render/Neon setup
- [docs/TESTING.md](docs/TESTING.md) — test suites, CI and manual QA
- [SECURITY.md](SECURITY.md) — threat model and hardening

## Licence

Cloud Peek is licensed under the GNU General Public License v3.0 or later
(`GPL-3.0-or-later`). See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Streaming metadata and media are provided by third parties under their own terms. Built-in providers
query public collections and make their metadata available for browsing: Internet Archive, Wikimedia
Commons, NASA and TED, plus public PeerTube instances where creators set their own licences. Cloud
Peek ships no media.
