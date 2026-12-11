import { randomBytes } from "node:crypto";

const DEV_SECRET = randomBytes(48).toString("base64url");
let warnedAboutSecret = false;

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  return "http://localhost:3000";
}

export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 24) return configured;

  if (isProduction() && !warnedAboutSecret) {
    warnedAboutSecret = true;
    console.warn(
      "[cloud-peek] SESSION_SECRET is not set. Using an ephemeral process secret; " +
        "proxy tokens will break across server restarts and instances.",
    );
  }
  return DEV_SECRET;
}

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function getAdminToken(): string {
  return process.env.ADMIN_TOKEN?.trim() ?? "";
}

export function getAppVersion(): string {
  return process.env.npm_package_version ?? "0.1.0";
}
