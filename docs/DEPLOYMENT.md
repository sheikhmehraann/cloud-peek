# Deployment

Cloud Peek targets **Google Cloud Run** with **Cloud SQL for PostgreSQL**, **Secret Manager**,
**Artifact Registry** and GitHub Actions. It can also run in any Docker host.

> **Status in this workspace:** deployment assets are complete and the production build and tests
> pass locally. The project has **not** been deployed to a live Google Cloud project from this
> checkout: `gcloud` and Docker are not installed here and no Google Cloud credentials were
> available. The procedure below is the exact path to deploy it from an authenticated machine or
> Cloud Shell.

## Target architecture

```
GitHub Actions (Workload Identity Federation)
  │  docker build / push
  ▼
Artifact Registry ──► Cloud Run (Next.js standalone, port 8080)
                          │  Unix socket via Cloud SQL connector
                          ├──► Cloud SQL PostgreSQL
                          └──► Secret Manager (SESSION_SECRET, ADMIN_TOKEN, DATABASE_URL)
```

- One Cloud Run service, region pinned (default `europe-west2`).
- Cloud Run scales to zero; SQL is always on.
- `SESSION_SECRET`, `ADMIN_TOKEN` and `DATABASE_URL` are mounted from Secret Manager, never baked
  into the image.
- The container runs as a non-root user and listens on `0.0.0.0:8080`.
- Media does not pass through Cloud Storage; the app proxies upstream requests at runtime.

## Prerequisites

- A Google Cloud project with billing enabled.
- Permission to create Cloud Run, Cloud SQL, Secret Manager, Artifact Registry and IAM resources.
- `gcloud` authenticated (`gcloud auth login`), or Cloud Shell.
- Docker only if you deploy from GitHub Actions (the runner provides it).
- Optional: a domain you can point at Cloud Run.

Enable the APIs and create resources with either the bash or PowerShell setup script:

```bash
PROJECT_ID=my-project REGION=europe-west2 SITE_URL=https://cloudpeek.example.com \
  ./scripts/gcp-setup.sh

# or deploy immediately
PROJECT_ID=my-project SITE_URL=https://cloudpeek.example.com DEPLOY=1 \
  ./scripts/gcp-setup.sh
```

```powershell
$env:PROJECT_ID="my-project"
$env:REGION="europe-west2"
$env:SITE_URL="https://cloudpeek.example.com"
.\scripts\gcp-setup.ps1
```

The script is idempotent for existing resources. It creates:

| Resource | Default name |
| --- | --- |
| Artifact Registry repository | `cloud-peek` |
| Cloud SQL instance (Postgres 16, `db-f1-micro`, 10 GB) | `cloud-peek` |
| Database | `cloudpeek` |
| Database user | `cloudpeek` |
| Runtime service account | `cloudpeek-run@PROJECT.iam.gserviceaccount.com` |
| Session secret | `cloudpeek-session-secret` |
| Admin token secret | `cloudpeek-admin-token` |
| Database URL secret | `cloudpeek-database-url` |

Existing secret values are preserved. If the database user already exists but the URL secret does
not, the script stops rather than guessing the password.

Read the generated admin token:

```bash
gcloud secrets versions access latest \
  --secret=cloudpeek-admin-token --project=my-project
```

Keep it in a password manager. The UI stores it in this browser's `localStorage` only when you paste
it into Providers or Settings.

## Manual provisioning

If you prefer to create resources yourself:

```bash
PROJECT=my-project
REGION=europe-west2
INSTANCE=cloud-peek
DB=cloudpeek
USER=cloudpeek
PASSWORD="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"

gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  sqladmin.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com iamcredentials.googleapis.com --project "$PROJECT"

gcloud artifacts repositories create cloud-peek \
  --repository-format=docker --location="$REGION" --project "$PROJECT"

gcloud sql instances create "$INSTANCE" \
  --database-version=POSTGRES_16 --tier=db-f1-micro --region="$REGION" \
  --storage-size=10GB --storage-auto-increase --project "$PROJECT"

gcloud sql databases create "$DB" --instance="$INSTANCE" --project "$PROJECT"
gcloud sql users create "$USER" --instance="$INSTANCE" --password="$PASSWORD" --project "$PROJECT"

printf '%s' "$(openssl rand -base64 48)" |
  gcloud secrets create cloudpeek-session-secret --data-file=- --project "$PROJECT"

printf '%s' "$(openssl rand -base64 32 | tr -d '/+=' | cut -c1-40)" |
  gcloud secrets create cloudpeek-admin-token --data-file=- --project "$PROJECT"

printf '%s' "postgres://$USER:$PASSWORD@/$DB?host=/cloudsql/$PROJECT:$REGION:$INSTANCE" |
  gcloud secrets create cloudpeek-database-url --data-file=- --project "$PROJECT"
```

Create the runtime service account and grant:

```bash
SA="cloudpeek-run@$PROJECT.iam.gserviceaccount.com"
gcloud iam service-accounts create cloudpeek-run --project "$PROJECT"
for role in roles/cloudsql.client roles/secretmanager.secretAccessor roles/artifactregistry.reader; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member="serviceAccount:$SA" --role="$role" --condition=None
done
```

## Deploy with Cloud Build

From the repository root, after setup:

```bash
gcloud builds submit \
  --project my-project \
  --config cloudbuild.yaml \
  --substitutions=_INSTANCE=my-project:europe-west2:cloud-peek,_RUNTIME_SA=cloudpeek-run@my-project.iam.gserviceaccount.com,_REGION=europe-west2,_SITE_URL=https://cloudpeek.example.com \
  .
```

`cloudbuild.yaml` builds an image tagged with the Cloud Build id, pushes it to Artifact Registry,
and deploys Cloud Run with:

- 1 GiB memory, 1 CPU, concurrency 40, request timeout 300 s
- 0–4 instances
- Cloud SQL socket mount
- secrets from Secret Manager
- `PG_POOL_MAX=5` to stay within the small SQL tier's connection limit
- public unauthenticated access

Get the service URL:

```bash
gcloud run services describe cloud-peek \
  --project my-project --region europe-west2 --format='value(status.url)'
```

## Deploy from GitHub Actions

The `Deploy to Cloud Run` workflow is manual (`workflow_dispatch`) and uses Workload Identity
Federation — no long-lived JSON keys.

### 1. Create a deploy service account

```bash
PROJECT=my-project
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"

gcloud iam service-accounts create github-deploy \
  --display-name="Cloud Peek GitHub deploy" --project "$PROJECT"

for role in roles/artifactregistry.writer roles/run.admin \
            roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member="serviceAccount:github-deploy@$PROJECT.iam.gserviceaccount.com" \
    --role="$role" --condition=None
done
```

`roles/iam.serviceAccountUser` lets the deploy account act as the runtime service account during
Cloud Run deployment.

### 2. Create the Workload Identity pool and provider

```bash
PROJECT=my-project
REPO_OWNER=sheikhmehraann
REPO_NAME=cloud-peek

gcloud iam workload-identity-pools create github \
  --project "$PROJECT" --location global --display-name "GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc github \
  --project "$PROJECT" --location global --workload-identity-pool github \
  --display-name "GitHub OIDC" \
  --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition "assertion.repository=='$REPO_OWNER/$REPO_NAME'"

gcloud iam service-accounts add-iam-policy-binding \
  "github-deploy@$PROJECT.iam.gserviceaccount.com" \
  --project "$PROJECT" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO_OWNER/$REPO_NAME"
```

Provider resource name for the secret:

```bash
gcloud iam workload-identity-pools providers describe github \
  --project "$PROJECT" --location global --workload-identity-pool github \
  --format 'value(name)'
```

### 3. Configure the GitHub repository

Secrets (`Settings → Secrets and variables → Actions → Secrets`):

| Secret | Value |
| --- | --- |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | Full provider resource name from above |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `github-deploy@PROJECT.iam.gserviceaccount.com` |

Variables (`Settings → Secrets and variables → Actions → Variables`):

| Variable | Value |
| --- | --- |
| `GCP_PROJECT_ID` | `my-project` |
| `GCP_SQL_INSTANCE` | `my-project:europe-west2:cloud-peek` |
| `GCP_RUNTIME_SERVICE_ACCOUNT` | `cloudpeek-run@my-project.iam.gserviceaccount.com` |
| `GCP_ARTIFACT_REPOSITORY` | `cloud-peek` |

Run **Actions → Deploy to Cloud Run → Run workflow**, supplying the region and public site URL.
The workflow builds with Docker, pushes to Artifact Registry, deploys Cloud Run and prints the
service URL.

## Custom domain

```bash
gcloud run domain-mappings create \
  --service cloud-peek --domain cinema.example.com \
  --region europe-west2 --project my-project
```

Add the DNS records shown by the command, wait for the managed certificate, then set
`NEXT_PUBLIC_SITE_URL=https://cinema.example.com` in the deployment (rebuild the image so static
metadata picks it up, or redeploy with the updated env). Alternatively use a global external
Application Load Balancer with a serverless NEG for full TLS/certificate control.

## Verification

```bash
URL="$(gcloud run services describe cloud-peek --project my-project --region europe-west2 --format='value(status.url)')"
curl -fsS "$URL/api/health"
curl -fsS "$URL/api/home" | head
```

Run the complete live check (also works against localhost):

```bash
ADMIN_TOKEN="$(gcloud secrets versions access latest --secret=cloudpeek-admin-token --project my-project)" \
  npm run smoke -- --base "$URL"
```

Expected health shape:

```json
{
  "status": "ok",
  "version": "0.1.0",
  "database": "postgres",
  "configuredDatabase": "DATABASE_URL",
  "adminProtected": true
}
```

Then, in the browser:

1. Home shows Internet Archive shelves.
2. Search for a title and open it.
3. Play/pause, seek, change quality, enable subtitles.
4. Favourite it, open Library, reset the profile.
5. Open Providers, paste the admin token, install `Open Movies`, search for `Big Buck Bunny`.
6. Sync the official repository.

If `adminProtected` is `false`, the `ADMIN_TOKEN` secret is empty or was not mounted. Never expose
an unprotected management UI publicly.

## Operations

### Logs

```bash
gcloud run services logs read cloud-peek --project my-project --region europe-west2 --limit 100
```

Every provider error is isolated and logged with a `[cloud-peek]` prefix. Plugin `console.log`
output is namespaced per plugin id.

### Updates

Re-run the deploy workflow, or run `gcloud builds submit` again. Database migrations are idempotent
and run on first database access. The official repository row is seeded with
`ON CONFLICT (url) DO NOTHING`.

### Rollback

```bash
gcloud run revisions list --service cloud-peek --region europe-west2 --project my-project
gcloud run services update-traffic cloud-peek \
  --region europe-west2 --project my-project \
  --to-revisions=cloud-peek-00007-abc=100
```

Images are also tagged with their Cloud Build id; redeploy an earlier image with
`gcloud run deploy`.

### Database

```bash
gcloud sql connect cloud-peek --user=cloudpeek --database=cloudpeek --project my-project
```

Use `gcloud sql backups list --instance cloud-peek` to confirm the daily backup created by the
setup script. For production, enable point-in-time recovery and increase the tier if you expect
concurrency.

### Secrets rotation

```bash
printf '%s' "$(openssl rand -base64 48)" |
  gcloud secrets versions add cloudpeek-session-secret --data-file=- --project my-project

gcloud run services update cloud-peek \
  --region europe-west2 --project my-project \
  --update-secrets=SESSION_SECRET=cloudpeek-session-secret:latest
```

Rotating `SESSION_SECRET` invalidates outstanding stream/subtitle tokens (players retry on reload)
but does not affect stored profiles. Rotate `ADMIN_TOKEN` the same way and update the browser copy.

## Cost notes

Approximate, region-dependent, and not a quote:

- Cloud Run scales to zero; idle cost is near zero, with per-request CPU/memory billing.
- Cloud SQL `db-f1-micro` is the dominant fixed cost (roughly $9–12/month plus storage/backups).
- Artifact Registry stores a few hundred MB of images (small monthly charge).
- Secret Manager charges per 10k access operations; Cloud Run caches env values per instance.

Delete everything with:

```bash
gcloud run services delete cloud-peek --region europe-west2 --project my-project
gcloud sql instances delete cloud-peek --project my-project
gcloud artifacts repositories delete cloud-peek --location europe-west2 --project my-project
gcloud secrets delete cloudpeek-session-secret --project my-project
gcloud secrets delete cloudpeek-admin-token --project my-project
gcloud secrets delete cloudpeek-database-url --project my-project
```

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `DATABASE_URL` invalid, `ECONNREFUSED` on socket | Instance connection name mismatch, missing `--add-cloudsql-instances`, or runtime SA lacks `roles/cloudsql.client`. |
| `password authentication failed` | Database URL secret is stale. Reset the user password and add a new secret version. |
| `adminProtected: false` | `ADMIN_TOKEN` secret empty or not referenced in `--set-secrets`. Add a version and redeploy. |
| 500 from `/api/home` | Check logs; an upstream provider may be down. `/api/health` only checks the DB and app. |
| Streams return 403/502 | Proxy token expired, upstream blocked the request, or the media host is not in the provider allowlist. Tokens default to one hour. |
| Cloud Run 503 at startup | The container must listen on `PORT` (8080) and `HOSTNAME=0.0.0.0`; the Dockerfile sets both. |
| GitHub deploy auth fails | The WIF attribute condition must match `OWNER/REPO`; the deploy SA needs `roles/iam.workloadIdentityUser` binding for the repository principal set. |
| Slow cold starts | Expected with `min-instances=0`; raise the minimum for a production SLA. |

## Local Docker run

```bash
docker build -t cloud-peek .
docker run --rm -p 8080:8080 \
  -e SESSION_SECRET="$(openssl rand -base64 48)" \
  -e DATABASE_URL="sqlite:./.data/cloudpeek.db" \
  -v "$PWD/.data:/app/.data" \
  cloud-peek
```

Open <http://localhost:8080>. For Postgres, pass a normal `postgres://` URL (without a socket host)
and a reachable database.
