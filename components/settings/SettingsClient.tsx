"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Database,
  Code2,
  Globe2,
  LoaderCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { AppSettingsData, HealthData } from "@/lib/client/types";
import { useAdminToken } from "@/lib/client/useAdminToken";
import { useToast } from "@/components/ui/ToastProvider";
import { REPO_URL } from "@/lib/constants";
import { cn } from "@/lib/cn";

export function SettingsClient() {
  const { toast } = useToast();
  const { token } = useAdminToken();
  const [settings, setSettings] = useState<AppSettingsData | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [app, healthData] = await Promise.all([
        api<AppSettingsData>("/api/settings"),
        api<HealthData>("/api/health").catch(() => null),
      ]);
      setSettings(app);
      setHealth(healthData);
    } catch (loadError) {
      setError(
        loadError instanceof ApiError ? loadError.message : "Settings could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function recheckHealth() {
    setChecking(true);
    try {
      const data = await api<HealthData>("/api/health");
      setHealth(data);
      toast(
        data.status === "ok" ? "All checks passed" : "Health check reported a problem",
        data.status === "ok" ? "success" : "error",
      );
    } catch (healthError) {
      toast(
        healthError instanceof ApiError ? healthError.message : "Health check failed",
        "error",
      );
    } finally {
      setChecking(false);
    }
  }

  async function resetProfile() {
    if (
      !window.confirm(
        "Reset this local profile? This permanently deletes your watch history and favourites from this deployment.",
      )
    ) {
      return;
    }
    setResetting(true);
    try {
      await api("/api/settings/reset", { method: "POST" });
      toast("Local profile reset. A fresh anonymous profile was created.", "success");
    } catch (resetError) {
      toast(
        resetError instanceof ApiError ? resetError.message : "Could not reset profile",
        "error",
      );
    } finally {
      setResetting(false);
    }
  }

  if (loading && !settings) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-4 py-12 sm:px-6 lg:px-10">
        <div className="skeleton h-10 w-52 rounded-xl" />
        <div className="mt-8 grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-40 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-20 pt-10 sm:px-6 lg:px-10">
      <div className="border-b border-white/[0.06] pb-7">
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-accent/80">
          Under the hood
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-[-0.03em] text-white">
          Settings
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-mist">
          Deployment details, local profile controls and links to the source. Cloud Peek does
          not require an account; your profile lives in a first-party HttpOnly cookie.
        </p>
      </div>

      {error && (
        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/[0.06] px-4 py-3 text-xs text-red-200">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="mt-8 grid gap-3 md:grid-cols-2">
        <section className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">Deployment</h2>
          </div>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Version</dt>
              <dd className="font-mono text-white/80">{settings?.version ?? "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Database</dt>
              <dd className="font-mono text-white/80">{settings?.database ?? "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Cloud Run service</dt>
              <dd className="font-mono text-white/80">{settings?.cloudRun ?? "local"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Region</dt>
              <dd className="font-mono text-white/80">{settings?.region ?? "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Site URL</dt>
              <dd className="max-w-[60%] truncate font-mono text-white/80">
                {settings?.siteUrl ?? "—"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">Health</h2>
            <span
              className={cn(
                "ml-auto rounded-full border px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em]",
                health?.status === "ok"
                  ? "border-accent/20 bg-accent/[0.07] text-accent"
                  : "border-red-400/20 bg-red-400/[0.07] text-red-300",
              )}
            >
              {health?.status ?? "unknown"}
            </span>
          </div>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Database check</dt>
              <dd className="flex items-center gap-1.5 text-white/80">
                {health?.status === "ok" ? (
                  <CheckCircle2 className="size-3.5 text-accent" />
                ) : (
                  <TriangleAlert className="size-3.5 text-red-300" />
                )}
                {health?.database ?? "unavailable"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Storage config</dt>
              <dd className="font-mono text-white/80">{health?.configuredDatabase ?? "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Admin protection</dt>
              <dd className="flex items-center gap-1.5 text-white/80">
                <ShieldCheck className="size-3.5 text-accent" />
                {health?.adminProtected ? "ADMIN_TOKEN set" : "open management"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Uptime</dt>
              <dd className="text-white/80">
                {health?.uptimeSeconds !== undefined ? `${health.uptimeSeconds}s` : "—"}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => void recheckHealth()}
            disabled={checking}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[0.68rem] text-mist transition hover:text-white disabled:opacity-50"
          >
            {checking ? <LoaderCircle className="size-3 spinner" /> : <RefreshCw className="size-3" />}
            Run health check
          </button>
        </section>

        <section className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="flex items-center gap-2">
            <Database className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">Content &amp; plugins</h2>
          </div>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Repositories</dt>
              <dd className="text-white/80">{settings?.repositories ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Installed plugins</dt>
              <dd className="text-white/80">{settings?.plugins ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-mist/55">Admin token in browser</dt>
              <dd className="text-white/80">{token ? "saved" : "none"}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/providers"
              className="rounded-full border border-white/10 px-3 py-1.5 text-[0.68rem] text-mist transition hover:text-white"
            >
              Manage providers
            </Link>
            <Link
              href="/search"
              className="rounded-full border border-white/10 px-3 py-1.5 text-[0.68rem] text-mist transition hover:text-white"
            >
              Search catalogue
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="flex items-center gap-2">
            <UserRound className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">Local profile</h2>
          </div>
          <p className="mt-3 text-xs leading-6 text-mist/65">
            Your history and favourites are keyed to an anonymous cookie and stored in this
            deployment. Resetting creates a new profile and deletes the previous history and
            favourites.
          </p>
          <button
            type="button"
            onClick={() => void resetProfile()}
            disabled={resetting}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-red-400/20 bg-red-400/[0.06] px-3.5 py-2 text-xs font-medium text-red-200 transition hover:bg-red-400/[0.12] disabled:opacity-50"
          >
            {resetting ? <LoaderCircle className="size-3.5 spinner" /> : <Trash2 className="size-3.5" />}
            Reset local profile
          </button>
        </section>
      </div>

      <section className="mt-8 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl border border-white/10 bg-ink text-white">
              <Code2 className="size-4" />
            </span>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">Source &amp; deployment</h2>
              <p className="mt-0.5 text-xs text-mist/55">
                Next.js · TypeScript · Tailwind CSS · PostgreSQL/SQLite · GPL-3.0
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-2 text-xs text-mist transition hover:text-white"
            >
              <Code2 className="size-3.5" />
              GitHub repository
            </a>
            <a
              href={`${REPO_URL}/tree/main/docs`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-2 text-xs text-mist transition hover:text-white"
            >
              <Globe2 className="size-3.5" />
              Documentation
            </a>
          </div>
        </div>
        <p className="mt-4 border-t border-white/[0.05] pt-4 text-[0.68rem] leading-5 text-mist/35">
          Self-hosting note: set SESSION_SECRET, ADMIN_TOKEN and DATABASE_URL before exposing this
          deployment. See docs/DEPLOYMENT.md for Cloud Run and Cloud SQL instructions.
        </p>
      </section>
    </div>
  );
}
