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

## Known limits

- No DRM playback.
- No live streams.
- No Chromecast/AirPlay (browser controls and Picture-in-Picture are available).
- No user accounts or cross-device sync; profiles are anonymous and deployment-local.
- CloudStream `.cs3` extensions remain unsupported by design.
- Third-party metadata quality varies; provider failures are isolated and shown in the UI.

## References

- CloudStream repository: <https://github.com/recloudstream/cloudstream>
- GNU GPL v3: <https://www.gnu.org/licenses/gpl-3.0.html>
- Internet Archive advanced search: <https://archive.org/advancedsearch.php>
- Internet Archive metadata API: <https://archive.org/developers/md-read.html>
- WebVTT specification: <https://www.w3.org/TR/webvtt1/>
