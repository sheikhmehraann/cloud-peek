# Free hosting

Cloud Peek needs a Node.js server, so it cannot run on GitHub Pages. These are the
no-cost options, ordered by how little setup they need.

## Option A — instant public URL from this machine (no account)

```powershell
npm run start:local          # terminal 1
cloudflared tunnel --url http://127.0.0.1:3000
```

`cloudflared` prints a `https://*.trycloudflare.com` URL. It is public, HTTPS and
works with streaming, Range requests, subtitles and plugins. The URL stays up while
this computer and both processes keep running; it changes every restart and is not
suitable as a permanent home page link. Install it with `choco install cloudflared`.

## Option B — Render free web service (no card)

Render's free instance gives 512 MB RAM and 750 hours/month. It sleeps after 15
minutes without traffic and cold-starts in under a minute. The blueprint uses the
Singapore region (closest to Kashmir/India; change it to `oregon` or another region
in `render.yaml` if most of your users are elsewhere).

1. Create a free Postgres database at <https://neon.tech> (GitHub sign-in, no card)
   and copy the **pooled** connection string.
2. In [Render](https://dashboard.render.com) choose **New → Blueprint**, connect the
   `sheikhmehraann/cloud-peek` repository and apply `render.yaml`.
3. Paste the Neon URL as `DATABASE_URL` when prompted (use `?sslmode=require`).
4. After the first deploy, set `NEXT_PUBLIC_SITE_URL` to the `onrender.com` URL
   Render gives you and redeploy.

Notes:

- Neon's free plan includes 0.5 GB storage, which is plenty for profiles, history
  and favourites.
- Render's own free Postgres **expires after 30 days**, so use Neon for durability.
- Free Render services have no persistent disk: if you skip Postgres, SQLite still
  works but resets on every deploy or restart.

## Option C — Google Cloud Run (free trial, card required)

Cloud Run scales to zero and a new Google Cloud account usually includes $300 of
credit, but a billing account with a card is mandatory. See
[DEPLOYMENT.md](DEPLOYMENT.md) for the full scripted procedure.
