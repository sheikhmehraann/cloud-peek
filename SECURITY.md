# Security policy and threat model

## Reporting a vulnerability

Do not open a public issue for a vulnerability that could put deployments at risk. Contact the
maintainer privately through the GitHub repository's security advisory tab
(<https://github.com/sheikhmehraann/cloud-peek/security/advisories>) with:

- affected version or commit,
- reproduction steps or proof of concept,
- impact assessment,
- any suggested fix.

You will receive an acknowledgement as soon as possible. Please allow time for a fix before public
disclosure.

## Scope

In scope:

- Authentication/authorisation bypass of admin-only mutations.
- SSRF or allowlist bypass in provider/plugin HTTP or the media proxy.
- HMAC token forgery, replay beyond expiry, or cross-provider token reuse.
- Plugin sandbox escape that grants filesystem, process or unrestricted network access.
- Stored/reflected XSS, CSRF that mutates state, or cookie/session issues.
- Path traversal in plugin entry resolution or repository fetching.
- Denial of service caused by unbounded responses, redirects, decompression or playlist expansion.

Out of scope:

- Content legality or availability of third-party media.
- Vulnerabilities in upstream providers, browsers or Cloud Run itself.
- Self-XSS or attacks requiring the admin token.
- Reports from automated scanners without a concrete impact.

## Assets and trust boundaries

| Asset | Trust |
| --- | --- |
| `SESSION_SECRET` | Critical. Forging it allows arbitrary proxied requests. |
| `ADMIN_TOKEN` | Critical. Grants provider/plugin/repository management. |
| Database credentials | Critical. Profiles, plugin source and settings. |
| Anonymous profile cookie | Low sensitivity, but personal viewing history. |
| Plugin source | **Admin-trusted**; runs with access to the app's HTTP egress. |
| Upstream media/metadata | Untrusted input; validated and proxied. |

There are no user accounts, passwords, payment data or email addresses.

## Controls

### Admin mutations

- `ADMIN_TOKEN` is optional only for local use. Production deployments must set it.
- Requests compare the `x-admin-token` header in constant time.
- Mutating routes also enforce a same-origin check using `Origin` and the request's public host
  (`Host` or `X-Forwarded-Host`).
- The token is kept in browser `localStorage`; it is never placed in a cookie or URL.

### Media proxy

- HMAC-SHA256 signed tokens with a version, URL, provider, kind, expiry and host allowlist.
- Default 1-hour lifetime, hard maximum 24 hours; constant-time signature verification.
- Only HTTP(S), no embedded credentials, standard ports only for plugins.
- DNS and redirect validation block loopback, private, link-local, CGNAT, multicast, unspecified
  and unique-local addresses for IPv4 and IPv6, including mapped IPv4.
- Provider-supplied host allowlists are enforced on the initial request and every redirect/HLS
  child URL. An empty allowlist means the provider has none and is treated as public.
- Response bodies are streamed; HLS playlists are capped and rewritten; subtitle bodies are capped.

### Provider and plugin HTTP

- All provider fetches go through `safeFetch` with timeouts and size limits.
- Plugin HTTP is HTTPS-only, domain-restricted, redirect-limited and private-address blocked on
  every hop.
- Custom plugin headers are bounded (20 entries, 64-character names, 2,000-character values) and
  requests default to no credentials or cookies. Plugins never receive browser cookies.
- Request bodies are limited to POST and 128 KB.

### Plugin sandbox

- `node:vm` context with a minimal global surface; no `process`, `require`, `fetch`, `Buffer`,
  filesystem, timers or native modules.
- `codeGeneration` disabled for strings and WASM.
- Compile budget 2.5 s, method budget 20 s, 4 MB HTTP response cap, 3 MB HTML cap, 300-node
  selection cap.
- Manifest `domains` are mandatory and enforced at runtime.
- Entry path resolution rejects escapes outside the manifest directory.

**Important:** the VM is a hardening layer, not a security boundary against a determined malicious
plugin. Node's `vm` is documented as unsuitable for running untrusted code. Anyone who can install
a plugin effectively has code execution in the server process. Only add repositories and plugins
you trust, and protect `ADMIN_TOKEN`.

### Input validation

- Zod schemas validate API bodies, query strings, repository manifests and web plugin manifests.
- Media keys are base64url provider/id pairs; malformed keys are rejected before provider lookup.
- SQL uses parameterised statements only; Postgres placeholders are rewritten from `?` to `$n`
  without string interpolation of values.
- React escapes rendered text. External images are loaded by URL; no `dangerouslySetInnerHTML` is
  used for provider data (descriptions are stripped to text).
- Next.js sets `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and a restrictive
  `Permissions-Policy` on responses.

### Profiles and privacy

- The profile cookie is HttpOnly, `SameSite=Lax`, `Secure` in production, one year.
- Resetting a profile rotates the cookie and deletes the old profile's history and favourites.
- No analytics, no third-party scripts, no account email.
- Deployment operators are responsible for database access, backups and retention.

## Known limitations

- No CSRF token beyond same-origin checks; `SameSite=Lax` blocks cross-site cookie sends for
  non-GET requests, and the Origin check adds defence in depth.
- No rate limiting on public read APIs or the media proxy. Put Cloud Armor or an upstream rate
  limiter in front of a large public deployment.
- Media proxy URLs are bearer tokens: anyone with a token can use it until expiry. Do not share
  them; tokens are scoped to a provider host allowlist but not to a profile.
- Plugin code can consume CPU and memory within the VM budget and can make requests to allowed
  hosts. A malicious plugin can be a denial-of-service vector.
- Cloud Run's default request timeout is 300 s; long media transfers rely on client Range requests
  and may be re-established by the player.
- `npm audit` reports moderate transitive `css-what` selector-parsing advisories through Cheerio.
  There is no non-breaking upstream fix at the time of writing; plugin HTML is capped at 3 MB and
  selector use is limited to admin-trusted plugin code, which bounds exposure. Re-check after
  Cheerio updates.
- Dependencies should be monitored with `npm audit`; the project intentionally ships no automatic
  telemetry.

## Hardening checklist for operators

- [ ] Set strong `SESSION_SECRET` and `ADMIN_TOKEN` from Secret Manager.
- [ ] Use PostgreSQL with backups and a least-privilege user.
- [ ] Keep the runtime service account limited to `cloudsql.client`,
      `secretmanager.secretAccessor` and `artifactregistry.reader`.
- [ ] Restrict Secret Manager access; rotate tokens after any exposure.
- [ ] Put Cloud Armor/rate limiting in front of public deployments.
- [ ] Review every repository and plugin before installing.
- [ ] Run `npm audit`, `npm run typecheck`, `npm test`, `npm run e2e` before deploys.
- [ ] Monitor Cloud Run 5xx rates and provider error logs.
