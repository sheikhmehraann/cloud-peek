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
  enabled on first run, and any other addon manifest URL can be added from Settings.
- **Real playback** — MP4 torrents stream straight to the browser with Range seeking. MKV and AVI
  releases are remuxed to fragmented MP4 on the fly: video is copied untouched and audio is
  converted to AAC, so Chromium and Safari can play them. The torrent engine caches pieces in
  `.data/torrents` and also plays HLS and direct addon streams.
- **Buffering protection** — releases are scored for real streamability, not just resolution:
  lean H.264 MP4s with healthy swarms rank above huge remuxes and HEVC/HDR files. The watch page
  pre-warms the top two sources in parallel, Range responses are capped at 8 MB and the next 8 MB
  is fetched ahead, and the player automatically fails over to the next ranked release when a
  stream stalls or errors.
- **Liquid Glass interface** — Apple-style frosted surfaces with real backdrop blur, a specular
  rim, a floating capsule navigation and an iOS-style bottom dock on phones, a full-bleed hero,
  rating pills and a frosted player control deck.
- **Providers** — four built-in public-media libraries: Internet Archive (public-domain films,
  silent era, sci-fi, classic TV, cartoons), Wikimedia Commons (freely licensed films and
  animation), NASA (missions, launches and documentaries) and TED (technology, science, design,
  global issues and business talks), plus a bundled, sandboxed `Open Movies` web plugin installed
  on first run.
- **CloudStream-format repositories** — read `repository.json` / `plugins.json`, catalogue `.cs3`
  Android extensions and mark them incompatible instead of downloading them; install web plugins
  published through a `webUrl` pointing at a `.webplugin.json` manifest. On first run Cloud Peek
  imports the official CloudStream community index plus a curated bundle, syncs every catalogue in
  the background, and auto-installs browser-compatible web plugins. The Extensions tab is
  searchable and paginated, and the Repositories tab accepts CloudStream Pro short codes such as
  `864` as well as one-click **Add all** / **Add 6 defaults**.
- **Search** — fan-out search across enabled providers with type filters, pagination and
  round-robin result merging.
- **Details** — movies and multi-season series, episode lists, posters, metadata, cast, genres,
  ratings and runtime.
- **Playback** — signed media proxy with Range support, HLS playlist rewriting, SSRF protection,
  provider host allowlists and SRT→WebVTT subtitle conversion.
- **Player** — custom React player built on `<video>` + `hls.js`, keyboard shortcuts, quality and
  source selection, subtitle tracks, resume prompt, autoplay-next episode, fullscreen and
  Picture-in-Picture.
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
Archive, Wikimedia Commons, NASA and TED, and installs the bundled `Open Movies` web plugin on
first boot, so every provider is ready without setup. The database path is pinned to the project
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
| `TORRENT_PATH` | No | Where the torrent engine caches pieces. Defaults to `.data/torrents`. |
| `TORRENT_DISABLE` | No | Set `true` to disable the torrent engine and expose only direct/HLS addon streams. |
| `COMMUNITY_AUTO_IMPORT` | No | Set `false` to stop importing the official CloudStream repository index on first visit. Default `true`. |
| `COMMUNITY_AUTO_SYNC` | No | Set `false` to stop the background catalogue sync. Default `true`. |
| `NEXT_PUBLIC_SITE_URL` | Production | Public origin, e.g. `https://cloudpeek.example.com`. |
| `NEXT_PUBLIC_REPO_URL` | No | GitHub repository link shown in the UI. |

Never commit `.env`. `.data/` and `.env` are gitignored.

## Scripts

```bash
npm run dev              # development server with hot reload
npm run start:local      # build (once) + start production + open browser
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
only surface public-domain or openly licensed collections (Internet Archive, Wikimedia Commons, NASA
and TED). Cloud Peek ships no media.
