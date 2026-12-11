# Plugin and repository API

Cloud Peek accepts CloudStream-shaped repository manifests for discovery, but executes only
declarative JavaScript web plugins. This document describes both formats and the web plugin
contract.

## Repository format

`repository.json` is served from any HTTPS URL (or hosted under `/repo/` in this app):

```json
{
  "name": "Example Repository",
  "description": "A short description",
  "manifestVersion": 1,
  "iconUrl": "https://example.com/icon.png",
  "pluginLists": [
    "https://example.com/plugins.json",
    "/repo/plugins.json"
  ]
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `name` | Yes | Display name. |
| `manifestVersion` | Yes | Must be `1`. |
| `pluginLists` | Yes | 1–20 absolute HTTPS or root-relative URLs. |
| `description` | No | Up to 4,000 characters. |
| `iconUrl` | No | HTTP(S) or root-relative image URL. |

Relative list URLs resolve against the repository URL. For the built-in local repository,
`/repo/plugins.json` is resolved against the request origin.

### Plugin list

A plugin list is a JSON array. CloudStream field names are accepted:

```json
[
  {
    "name": "Example Provider",
    "internalName": "ExampleProvider",
    "version": 1,
    "apiVersion": "1",
    "url": "https://example.com/example.cs3",
    "webUrl": "https://example.com/example.webplugin.json",
    "status": 1,
    "authors": ["Example Author"],
    "description": "Provider description",
    "repositoryUrl": "https://example.com",
    "tvTypes": ["Movie", "TvSeries"],
    "language": "en",
    "iconUrl": "https://example.com/icon.png"
  }
]
```

Classification rules:

- If `webUrl` (or `url`) ends in `.webplugin.json`, the entry is **web compatible** and can be
  installed by Cloud Peek.
- If the artifact URL ends in `.cs3`, `.jar`, `.zip` or `.apk`, the entry is **incompatible**:
  Android/JVM extensions require a DEX class loader and are never downloaded or executed.
- Entries without a usable artifact or manifest are flagged as incompatible with a reason.
- `status` values map to UI badges: `1` = ok, `0` = down, `2` = slow, `3` = beta.

## Web plugin manifest

The manifest is a `.webplugin.json` document referenced by `webUrl`:

```json
{
  "id": "example-provider",
  "name": "Example Provider",
  "version": "1.0.0",
  "apiVersion": 1,
  "description": "A short description",
  "author": "Example Author",
  "language": "en",
  "types": ["movie", "series"],
  "icon": "https://example.com/icon.png",
  "homepage": "https://example.com",
  "entry": "example.plugin.js",
  "domains": ["example.com", "cdn.example.com"],
  "sha256": "sha256-<64 hex characters>"
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `id` | Yes | Lowercase letters, digits and dashes; 2–64 chars; globally unique. Provider id becomes `plugin-<id>`. |
| `name` | Yes | 1–120 chars. |
| `version` | Yes | String or number; normalised to string. |
| `apiVersion` | Yes | Must be `1`. |
| `types` | Yes | `["movie"]`, `["series"]` or both. |
| `entry` | Yes | Relative path to the JavaScript module, resolved against the manifest URL. |
| `domains` | Yes | 1–20 media/API hostnames. `*.example.com` is allowed. HTTPS only at runtime. |
| `sha256` | No | Integrity hash of the plugin entry file (`sha256-...` or 64 hex chars). Recommended. |
| `description`, `author`, `language`, `icon`, `homepage` | No | Display metadata. |

The entry file must be hosted on the same origin as the manifest. Absolute and relative paths are
accepted, but cross-origin entries are rejected. The entry must be plain JavaScript, not a native
module.

## Plugin module

The file is evaluated once in a `node:vm` context. Assign an object to `module.exports`:

```js
module.exports = {
  async getHome(ctx) {
    return {
      shelves: [
        {
          title: "Featured",
          items: [
            {
              id: "item-1",
              title: "Example Movie",
              type: "movie",
              year: 2001,
              poster: "https://example.com/poster.jpg",
              description: "Optional summary",
            },
          ],
        },
      ],
      featured: { id: "item-1", title: "Example Movie", type: "movie" },
    };
  },

  async search(query, page, ctx) {
    const response = await ctx.http.get(
      `https://example.com/search?q=${encodeURIComponent(query)}&page=${page}`,
    );
    return {
      items: [{ id: "item-1", title: "Example Movie", type: "movie" }],
      hasNext: false,
    };
  },

  async getDetails(id, ctx) {
    return {
      id,
      title: "Example Movie",
      type: "movie",
      year: 2001,
      description: "A description",
      genres: ["Drama"],
      cast: ["Someone"],
      rating: 7.5,
      runtimeMinutes: 102,
      // Opaque data passed back to getStreams. A string or JSON-serialisable value.
      data: { file: "movie.mp4" },
    };
  },

  async getStreams(ref, meta, ctx) {
    return {
      sources: [
        {
          url: "https://cdn.example.com/movie.mp4",
          quality: "1080p",
          label: "1080p · 2.1 GB",
          type: "mp4", // or "hls" | "webm"
        },
      ],
      subtitles: [
        {
          url: "https://cdn.example.com/movie.en.srt",
          label: "English",
          language: "en",
          format: "srt", // or "vtt"
          default: true,
        },
      ],
    };
  },
};
```

### Method contract

| Method | Required | Arguments | Returns |
| --- | --- | --- | --- |
| `getHome` | No | `(ctx)` | `{ shelves, featured? }` |
| `search` | Yes | `(query, page, ctx)` | `{ items, hasNext }` or an array of items |
| `getDetails` | Yes | `(itemId, ctx)` | Details object |
| `getStreams` | Yes | `(ref, meta, ctx)` | `{ sources, subtitles? }` |

`page` starts at `1`. `ref` is the `data` (or `url`) value returned by `getDetails` for movies, or
the episode's `data`/`url` for series. It may be an object or a string; Cloud Peek serialises
non-strings and passes them back verbatim. `meta` provides
`{ title, type, year, season, episode, episodeTitle }`.

### Summary and detail fields

| Field | Type | Notes |
| --- | --- | --- |
| `id` (or `itemId` / `url`) | string | Required. Stable identifier within the plugin. |
| `title` (or `name`) | string | Required. |
| `type` | `movie` \| `series` | Defaults to the first manifest type. |
| `year` | number | Optional. |
| `poster` (or `image`) | string | Optional HTTP(S) or root-relative URL. |
| `description` | string | Optional. |
| `backdrop` / `background` | string | Detail pages only. |
| `genres` | string[] | Up to 12. |
| `cast` | string[] | Up to 20. |
| `rating` | number | 0–10 display scale. |
| `runtimeMinutes` | number | Movie runtime. |
| `seasons` | array | `[{ number, episodes: [...] }]` for series. |
| `data` | any | Opaque stream reference; never sent to the browser. |

Episode fields: `title`, `number` (or `episode`), `season`, `poster`, `description`,
`durationSeconds`, and `data` / `url` for playback. Missing episode numbers are generated from the
array index. Up to 50 seasons and 1,000 episodes per season are accepted.

### Streams and subtitles

- `sources[].url` must be HTTPS or HTTP and match one of the manifest `domains`. Other URLs are
  dropped; if none remain the call fails with a provider error.
- `quality` is a free-form label such as `1080p`, `720p`, `Auto`; `label` is the display string.
- `type` accepts `mp4`, `hls`/`m3u8`, `webm`; otherwise it is inferred from the URL.
- Subtitles must also match `domains`. `format` is `srt` or `vtt`; the proxy converts SRT to WebVTT.
- At most 30 sources and 30 subtitles are considered.

## Sandbox context

Each call receives a fresh facade over the plugin's context. Available globals inside the module:

`module`, `exports`, `console`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`,
`btoa`.

There is no `process`, `require`, `fetch`, `Buffer`, `setTimeout` or filesystem access. Code
generation (`eval`, `new Function`) and WebAssembly are disabled. The module runs with a 2.5 s
compile budget and methods have a 20 s deadline.

### `ctx.http`

| Method | Signature | Result |
| --- | --- | --- |
| `get` | `get(url, headers?)` | Response |
| `json` | `json(url, headers?)` | Response with an added `data` field |
| `post` | `post(url, body?, headers?)` | Response |

A response is `{ status, ok, url, contentType, body }`; `json()` parses `body` into `data`.
`post()` accepts a string or a JSON-serialisable value (capped at 128 KB). Requests are HTTPS-only,
limited to the manifest `domains` (including subdomains), capped at 4 MB and 15 s, follow at most
three redirects, and are checked against private/loopback address ranges at every hop. Custom
headers are limited to 20 entries, 64-character names and 2,000 characters per value.

### `ctx.html`

Cheerio-backed parsing with a 3 MB document limit:

| Method | Result |
| --- | --- |
| `html.select(html, selector)` | Up to 300 `{ text, html, attrs }` nodes |
| `html.text(html, selector)` | Collapsed text of the first match |
| `html.attr(html, selector, attribute)` | Attribute value or `null` |
| `html.strip(html)` | All text, whitespace-collapsed |

### `ctx.util`

| Method | Result |
| --- | --- |
| `resolveUrl(base, relative)` | Absolute URL string |
| `base64Encode(value)` / `base64Decode(value)` | UTF-8 Base64 codec |
| `decodeURIComponent(value)` | Safe decode; returns the input on malformed escapes |

### `ctx.plugin` and logging

`ctx.plugin` exposes `{ id, name, version }` from the manifest. `ctx.log(...args)` writes a
namespaced line to the server log. Both are read-only metadata/helpers.

## Security expectations

Plugins are admin-trusted code. The sandbox reduces accidental and casual abuse but is not a
hostile-tenant boundary. A plugin that finds a VM escape can affect the entire server. Repository
authors should:

- Pin an entry `sha256` and serve over HTTPS.
- Request the narrowest possible `domains` list.
- Never embed credentials; plugin HTTP requests cannot set `authorization` headers.
- Return only media URLs the provider is authorised to distribute.

## Testing a plugin locally

```bash
npm run validate:plugins
```

This parses `public/repo/repository.json`, every local plugin list, each manifest, and compiles
each entry in the same VM used at runtime. For an end-to-end check, add the repository at
`http://localhost:3000/repo/repository.json` or use the built-in repository in the Providers page.
