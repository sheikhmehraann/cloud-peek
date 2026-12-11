#!/usr/bin/env bash
# Provisions Cloud Peek's Google Cloud resources and (optionally) deploys it.
#
# Usage:
#   PROJECT_ID=my-project ./scripts/gcp-setup.sh
#   PROJECT_ID=my-project DEPLOY=1 ./scripts/gcp-setup.sh
#
# Optional environment:
#   REGION=europe-west2 SERVICE=cloud-peek INSTANCE=cloud-peek
#   DB_NAME=cloudpeek DB_USER=cloudpeek RUNTIME_SA=cloudpeek-run
#   REPOSITORY=cloud-peek SITE_URL=https://cloudpeek.example.com
#   DB_PASSWORD=<password>   (only used when the database user is created)
#
# Requires: gcloud (authenticated), bash, openssl, and permission to manage the project.

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-}"
if [[ -z "$PROJECT_ID" ]]; then
  echo "PROJECT_ID is required, e.g. PROJECT_ID=my-project $0" >&2
  exit 1
fi

REGION="${REGION:-europe-west2}"
SERVICE="${SERVICE:-cloud-peek}"
INSTANCE="${INSTANCE:-cloud-peek}"
DB_NAME="${DB_NAME:-cloudpeek}"
DB_USER="${DB_USER:-cloudpeek}"
RUNTIME_SA="${RUNTIME_SA:-cloudpeek-run}"
REPOSITORY="${REPOSITORY:-cloud-peek}"
SITE_URL="${SITE_URL:-}"
DEPLOY="${DEPLOY:-0}"

SESSION_SECRET_NAME="cloudpeek-session-secret"
ADMIN_TOKEN_NAME="cloudpeek-admin-token"
DATABASE_URL_NAME="cloudpeek-database-url"

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

require() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1" >&2
    exit 1
  }
}

require gcloud
require openssl
require base64

gcloud config set project "$PROJECT_ID" >/dev/null

log "Enabling Google Cloud APIs"
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  sqladmin.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com \
  iamcredentials.googleapis.com \
  --project "$PROJECT_ID"

log "Creating Artifact Registry repository (if needed)"
if ! gcloud artifacts repositories describe "$REPOSITORY" \
  --location "$REGION" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPOSITORY" \
    --repository-format=docker \
    --location "$REGION" \
    --description="Cloud Peek container images" \
    --project "$PROJECT_ID"
else
  echo "Already exists: $REPOSITORY"
fi

log "Creating Cloud SQL PostgreSQL instance (if needed)"
if ! gcloud sql instances describe "$INSTANCE" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud sql instances create "$INSTANCE" \
    --database-version=POSTGRES_16 \
    --tier=db-f1-micro \
    --region="$REGION" \
    --storage-size=10GB \
    --storage-auto-increase \
    --backup-start-time=03:00 \
    --project "$PROJECT_ID"
else
  echo "Already exists: $INSTANCE"
fi

log "Creating database (if needed)"
if ! gcloud sql databases describe "$DB_NAME" \
  --instance "$INSTANCE" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud sql databases create "$DB_NAME" \
    --instance "$INSTANCE" --project "$PROJECT_ID"
else
  echo "Already exists: $DB_NAME"
fi

secret_exists() {
  gcloud secrets describe "$1" --project "$PROJECT_ID" >/dev/null 2>&1
}

add_secret_version() {
  local name="$1" value="$2" temp
  temp="$(mktemp)"
  printf '%s' "$value" >"$temp"
  if secret_exists "$name"; then
    gcloud secrets versions add "$name" --data-file="$temp" --project "$PROJECT_ID" >/dev/null
    echo "Added new version: $name"
  else
    gcloud secrets create "$name" \
      --replication-policy=automatic \
      --data-file="$temp" \
      --project "$PROJECT_ID" >/dev/null
    echo "Created secret: $name"
  fi
  rm -f "$temp"
}

log "Creating secrets (existing values are preserved)"
if ! secret_exists "$SESSION_SECRET_NAME"; then
  add_secret_version "$SESSION_SECRET_NAME" "$(openssl rand -base64 48 | tr -d '\n')"
else
  echo "Already exists: $SESSION_SECRET_NAME"
fi

if ! secret_exists "$ADMIN_TOKEN_NAME"; then
  add_secret_version "$ADMIN_TOKEN_NAME" "$(openssl rand -base64 32 | tr -d '\n/+=' | cut -c1-40)"
else
  echo "Already exists: $ADMIN_TOKEN_NAME"
fi

DB_USER_EXISTS=0
if gcloud sql users list --instance "$INSTANCE" --project "$PROJECT_ID" \
  --format="value(name)" | grep -qx "$DB_USER"; then
  DB_USER_EXISTS=1
fi

if [[ "$DB_USER_EXISTS" -eq 1 ]]; then
  if ! secret_exists "$DATABASE_URL_NAME"; then
    cat >&2 <<EOF
The database user "$DB_USER" already exists but secret "$DATABASE_URL_NAME" does not.
Set its password or create the secret manually:
  printf '%s' 'postgres://$DB_USER:PASSWORD@/$DB_NAME?host=/cloudsql/$PROJECT_ID:$REGION:$INSTANCE' \\
    | gcloud secrets create $DATABASE_URL_NAME --data-file=- --project $PROJECT_ID
EOF
    exit 1
  fi
  echo "Database user and URL secret already exist; leaving them unchanged."
else
  DB_PASSWORD="${DB_PASSWORD:-$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')}"
  gcloud sql users create "$DB_USER" \
    --instance "$INSTANCE" \
    --password "$DB_PASSWORD" \
    --project "$PROJECT_ID"
  add_secret_version "$DATABASE_URL_NAME" \
    "postgres://$DB_USER:$DB_PASSWORD@/$DB_NAME?host=/cloudsql/$PROJECT_ID:$REGION:$INSTANCE"
fi

log "Creating runtime service account (if needed)"
SA_EMAIL="$RUNTIME_SA@$PROJECT_ID.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$SA_EMAIL" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$RUNTIME_SA" \
    --display-name="Cloud Peek Cloud Run runtime" \
    --project "$PROJECT_ID"
else
  echo "Already exists: $SA_EMAIL"
fi

for role in roles/cloudsql.client roles/secretmanager.secretAccessor roles/artifactregistry.reader; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$SA_EMAIL" \
    --role="$role" \
    --condition=None \
    --quiet >/dev/null
done

log "Granting Cloud Build permissions"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
BUILD_SA="$(gcloud builds get-default-service-account --project "$PROJECT_ID" 2>/dev/null || true)"
if [[ -z "$BUILD_SA" ]]; then
  BUILD_SA="$PROJECT_NUMBER@cloudbuild.gserviceaccount.com"
fi
echo "Cloud Build service account: $BUILD_SA"

for role in roles/artifactregistry.writer roles/run.admin roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$BUILD_SA" \
    --role="$role" \
    --condition=None \
    --quiet >/dev/null
done

log "Resources are ready"
cat <<EOF

Cloud SQL connection: $PROJECT_ID:$REGION:$INSTANCE
Runtime service account: $SA_EMAIL
Secrets: $SESSION_SECRET_NAME, $ADMIN_TOKEN_NAME, $DATABASE_URL_NAME

Read the admin token with:
  gcloud secrets versions access latest --secret=$ADMIN_TOKEN_NAME --project=$PROJECT_ID

Deploy with:
  gcloud builds submit --project=$PROJECT_ID --config=cloudbuild.yaml \\
    --substitutions=_INSTANCE=$PROJECT_ID:$REGION:$INSTANCE,_RUNTIME_SA=$SA_EMAIL,_REGION=$REGION,_SITE_URL=$SITE_URL .
EOF

if [[ "$DEPLOY" == "1" ]]; then
  log "Deploying via Cloud Build"
  SITE_URL="${SITE_URL:-http://localhost:3000}"
  gcloud builds submit \
    --project "$PROJECT_ID" \
    --config cloudbuild.yaml \
    --substitutions="_INSTANCE=$PROJECT_ID:$REGION:$INSTANCE,_RUNTIME_SA=$SA_EMAIL,_REGION=$REGION,_SITE_URL=$SITE_URL" \
    .
  gcloud run services describe "$SERVICE" \
    --project "$PROJECT_ID" \
    --region "$REGION" \
    --format='value(status.url)' || true
fi
