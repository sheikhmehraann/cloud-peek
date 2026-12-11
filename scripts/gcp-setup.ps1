# Provisions Cloud Peek's Google Cloud resources and optionally deploys it.
#
# Usage:
#   $env:PROJECT_ID="my-project"; .\scripts\gcp-setup.ps1
#   $env:PROJECT_ID="my-project"; $env:DEPLOY="1"; .\scripts\gcp-setup.ps1
#
# Optional environment variables:
#   REGION (europe-west2), SERVICE (cloud-peek), INSTANCE (cloud-peek),
#   DB_NAME (cloudpeek), DB_USER (cloudpeek), RUNTIME_SA (cloudpeek-run),
#   REPOSITORY (cloud-peek), SITE_URL, DB_PASSWORD, DEPLOY (0/1)
#
# Requires: gcloud authenticated, Node.js and PowerShell 5.1+.

$ErrorActionPreference = "Stop"

if (-not $env:PROJECT_ID) {
  throw "PROJECT_ID is required, e.g. `$env:PROJECT_ID='my-project'; .\scripts\gcp-setup.ps1"
}

$ProjectId = $env:PROJECT_ID
$Region = if ($env:REGION) { $env:REGION } else { "europe-west2" }
$Service = if ($env:SERVICE) { $env:SERVICE } else { "cloud-peek" }
$Instance = if ($env:INSTANCE) { $env:INSTANCE } else { "cloud-peek" }
$DbName = if ($env:DB_NAME) { $env:DB_NAME } else { "cloudpeek" }
$DbUser = if ($env:DB_USER) { $env:DB_USER } else { "cloudpeek" }
$RuntimeSa = if ($env:RUNTIME_SA) { $env:RUNTIME_SA } else { "cloudpeek-run" }
$Repository = if ($env:REPOSITORY) { $env:REPOSITORY } else { "cloud-peek" }
$SiteUrl = if ($env:SITE_URL) { $env:SITE_URL } else { "" }
$Deploy = $env:DEPLOY -eq "1"

$SessionSecretName = "cloudpeek-session-secret"
$AdminTokenName = "cloudpeek-admin-token"
$DatabaseUrlName = "cloudpeek-database-url"

function Write-Step([string]$Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Test-Gcloud([string[]]$Arguments) {
  & gcloud @Arguments 2>$null | Out-Null
  return $LASTEXITCODE -eq 0
}

function New-RandomValue([int]$Bytes, [switch]$UrlSafe) {
  $script = if ($UrlSafe) {
    "process.stdout.write(require('crypto').randomBytes($Bytes).toString('base64url'))"
  } else {
    "process.stdout.write(require('crypto').randomBytes($Bytes).toString('base64'))"
  }
  return (& node -e $script).Trim()
}

function Add-SecretVersion([string]$Name, [string]$Value) {
  $temp = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllText($temp, $Value)
    if (Test-Gcloud @("secrets", "describe", $Name, "--project", $ProjectId)) {
      & gcloud secrets versions add $Name --data-file=$temp --project $ProjectId | Out-Null
      Write-Host "Added new version: $Name"
    } else {
      & gcloud secrets create $Name --replication-policy=automatic --data-file=$temp --project $ProjectId | Out-Null
      Write-Host "Created secret: $Name"
    }
  } finally {
    Remove-Item $temp -Force -ErrorAction SilentlyContinue
  }
}

& gcloud config set project $ProjectId | Out-Null

Write-Step "Enabling Google Cloud APIs"
& gcloud services enable `
  run.googleapis.com cloudbuild.googleapis.com sqladmin.googleapis.com `
  secretmanager.googleapis.com artifactregistry.googleapis.com iamcredentials.googleapis.com `
  --project $ProjectId

Write-Step "Creating Artifact Registry repository (if needed)"
if (-not (Test-Gcloud @("artifacts", "repositories", "describe", $Repository, "--location", $Region, "--project", $ProjectId))) {
  & gcloud artifacts repositories create $Repository `
    --repository-format=docker --location=$Region `
    --description="Cloud Peek container images" --project $ProjectId
} else {
  Write-Host "Already exists: $Repository"
}

Write-Step "Creating Cloud SQL PostgreSQL instance (if needed)"
if (-not (Test-Gcloud @("sql", "instances", "describe", $Instance, "--project", $ProjectId))) {
  & gcloud sql instances create $Instance `
    --database-version=POSTGRES_16 --tier=db-f1-micro --region=$Region `
    --storage-size=10GB --storage-auto-increase --backup-start-time=03:00 `
    --project $ProjectId
} else {
  Write-Host "Already exists: $Instance"
}

Write-Step "Creating database (if needed)"
if (-not (Test-Gcloud @("sql", "databases", "describe", $DbName, "--instance", $Instance, "--project", $ProjectId))) {
  & gcloud sql databases create $DbName --instance $Instance --project $ProjectId
} else {
  Write-Host "Already exists: $DbName"
}

Write-Step "Creating secrets (existing values are preserved)"
if (-not (Test-Gcloud @("secrets", "describe", $SessionSecretName, "--project", $ProjectId))) {
  Add-SecretVersion $SessionSecretName (New-RandomValue 48)
} else {
  Write-Host "Already exists: $SessionSecretName"
}

if (-not (Test-Gcloud @("secrets", "describe", $AdminTokenName, "--project", $ProjectId))) {
  Add-SecretVersion $AdminTokenName (New-RandomValue 32 -UrlSafe)
} else {
  Write-Host "Already exists: $AdminTokenName"
}

$users = & gcloud sql users list --instance $Instance --project $ProjectId --format="value(name)"
$dbUserExists = $users -contains $DbUser

if ($dbUserExists) {
  if (-not (Test-Gcloud @("secrets", "describe", $DatabaseUrlName, "--project", $ProjectId))) {
    throw "Database user '$DbUser' exists but secret '$DatabaseUrlName' does not. Set the password and create the secret manually (see docs/DEPLOYMENT.md)."
  }
  Write-Host "Database user and URL secret already exist; leaving them unchanged."
} else {
  $dbPassword = if ($env:DB_PASSWORD) { $env:DB_PASSWORD } else { New-RandomValue 32 -UrlSafe }
  & gcloud sql users create $DbUser --instance $Instance --password $dbPassword --project $ProjectId
  Add-SecretVersion $DatabaseUrlName "postgres://$DbUser`:$dbPassword@/$DbName`?host=/cloudsql/${ProjectId}:${Region}:${Instance}"
}

Write-Step "Creating runtime service account (if needed)"
$SaEmail = "$RuntimeSa@$ProjectId.iam.gserviceaccount.com"
if (-not (Test-Gcloud @("iam", "service-accounts", "describe", $SaEmail, "--project", $ProjectId))) {
  & gcloud iam service-accounts create $RuntimeSa --display-name="Cloud Peek Cloud Run runtime" --project $ProjectId
} else {
  Write-Host "Already exists: $SaEmail"
}

foreach ($role in @("roles/cloudsql.client", "roles/secretmanager.secretAccessor", "roles/artifactregistry.reader")) {
  & gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$SaEmail" --role=$role --condition=None --quiet | Out-Null
}

Write-Step "Granting Cloud Build permissions"
$ProjectNumber = (& gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
$BuildSa = (& gcloud builds get-default-service-account --project $ProjectId 2>$null)
if (-not $BuildSa) { $BuildSa = "$ProjectNumber@cloudbuild.gserviceaccount.com" }
$BuildSa = $BuildSa.Trim()
Write-Host "Cloud Build service account: $BuildSa"

foreach ($role in @("roles/artifactregistry.writer", "roles/run.admin", "roles/iam.serviceAccountUser")) {
  & gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$BuildSa" --role=$role --condition=None --quiet | Out-Null
}

Write-Step "Resources are ready"
Write-Host "Cloud SQL connection: $ProjectId`:$Region`:$Instance"
Write-Host "Runtime service account: $SaEmail"
Write-Host "Secrets: $SessionSecretName, $AdminTokenName, $DatabaseUrlName"
Write-Host ""
Write-Host "Read the admin token with:"
Write-Host "  gcloud secrets versions access latest --secret=$AdminTokenName --project=$ProjectId"
Write-Host ""
Write-Host "Deploy with:"
Write-Host "  gcloud builds submit --project=$ProjectId --config=cloudbuild.yaml --substitutions=_INSTANCE=$ProjectId`:$Region`:$Instance,_RUNTIME_SA=$SaEmail,_REGION=$Region,_SITE_URL=$SiteUrl ."

if ($Deploy) {
  Write-Step "Deploying via Cloud Build"
  if (-not $SiteUrl) { $SiteUrl = "http://localhost:3000" }
  & gcloud builds submit `
    --project $ProjectId `
    --config cloudbuild.yaml `
    --substitutions="_INSTANCE=${ProjectId}:${Region}:${Instance},_RUNTIME_SA=$SaEmail,_REGION=$Region,_SITE_URL=$SiteUrl" `
    .
  if ($LASTEXITCODE -ne 0) { throw "Cloud Build failed" }
  & gcloud run services describe $Service --project $ProjectId --region $Region --format="value(status.url)"
}
