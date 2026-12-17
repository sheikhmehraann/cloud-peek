"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Code2,
  Database,
  Globe2,
  Languages,
  Layers,
  LoaderCircle,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { AddonsData, AppSettingsData, HealthData } from "@/lib/client/types";
import { useAdminToken } from "@/lib/client/useAdminToken";
import { usePlaybackPreferences } from "@/lib/client/usePlaybackPreferences";
import {
  PLAYBACK_LANGUAGE_OPTIONS,
  PLAYBACK_QUALITY_OPTIONS,
} from "@/lib/playback/preferences";
import { useToast } from "@/components/ui/ToastProvider";
import { REPO_URL } from "@/lib/constants";
import { cn } from "@/lib/cn";

const FIELD_CLASS =
  "mt-2 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-text outline-none transition-colors hover:border-line-strong focus:border-accent";

function sameAddonUrl(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    return left.hostname === right.hostname && left.pathname.replace(/\/+$/, "") === right.pathname.replace(/\/+$/, "");
  } catch {
    return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
  }
}

export function SettingsClient() {
  const { toast } = useToast();
  const { token } = useAdminToken();
  const { preferences: playback, update: updatePlayback } = usePlaybackPreferences();
  const [settings, setSettings] = useState<AppSettingsData | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [addons, setAddons] = useState<AddonsData | null>(null);
  const [addonUrl, setAddonUrl] = useState("");
  const [addonBusy, setAddonBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [app, healthData, addonData] = await Promise.all([
        api<AppSettingsData>("/api/settings"),
        api<HealthData>("/api/health").catch(() => null),
        api<AddonsData>("/api/addons").catch(() => null),
      ]);
      setSettings(app);
      setHealth(healthData);
      setAddons(addonData);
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

  async function installAddonUrl(rawUrl: string, busyKey: string) {
    const url = rawUrl.trim();
    if (!url) return;
    setAddonBusy(busyKey);
    try {
      await api("/api/addons", { method: "POST", body: JSON.stringify({ url }) });
      if (busyKey === "install") setAddonUrl("");
      await load();
      toast("Addon installed. Its catalogue and sources are live.", "success");
    } catch (installError) {
      toast(
        installError instanceof ApiError ? installError.message : "Could not install addon",
        "error",
      );
    } finally {
      setAddonBusy(null);
    }
  }

  function installAddon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void installAddonUrl(addonUrl, "install");
  }

  async function toggleAddon(id: string, enabled: boolean) {
    setAddonBusy(id);
    try {
      await api("/api/addons", {
        method: "PATCH",
        body: JSON.stringify({ id, enabled }),
      });
      setAddons((current) =>
        current
          ? {
              ...current,
              addons: current.addons.map((addon) =>
                addon.id === id ? { ...addon, enabled } : addon,
              ),
            }
          : current,
      );
      toast(enabled ? "Addon enabled" : "Addon disabled", "success");
    } catch (toggleError) {
      toast(
        toggleError instanceof ApiError ? toggleError.message : "Could not update addon",
        "error",
      );
    } finally {
      setAddonBusy(null);
    }
  }

  async function removeAddon(id: string) {
    if (!window.confirm("Remove this addon? Its catalogue and sources disappear immediately.")) {
      return;
    }
    setAddonBusy(id);
    try {
      await api(`/api/addons?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
      toast("Addon removed", "success");
    } catch (removeError) {
      toast(
        removeError instanceof ApiError ? removeError.message : "Could not remove addon",
        "error",
      );
    } finally {
      setAddonBusy(null);
    }
  }

  if (loading && !settings) {
    return (
      <div className="mx-auto w-full max-w-[1180px] px-[var(--page-gutter)] py-10 sm:py-14">
        <div className="skeleton h-10 w-56 rounded-lg" />
        <div className="skeleton mt-3 h-4 w-full max-w-xl rounded" />
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-48 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const installedAddons = addons?.addons ?? [];
  const suggestedAddons = (addons?.suggested ?? []).filter(
    (entry) => !installedAddons.some((addon) => sameAddonUrl(addon.url, entry.url)),
  );

  return (
    <div className="mx-auto w-full max-w-[1180px] px-[var(--page-gutter)] pb-24 pt-8 sm:pt-12">
      <header className="border-b border-line-soft pb-7">
        <p className="mono text-xs uppercase tracking-[0.14em] text-accent">Settings</p>
        <h1 className="display mt-2 text-[clamp(2.2rem,5vw,3.6rem)] text-text">
          The settings
        </h1>
        <p className="mt-3 max-w-2xl text-[0.95rem] leading-7 text-muted">
          Addons, playback defaults, deployment details and local profile controls. No account is
          required; your profile lives in a first-party cookie.
        </p>
      </header>

      {error && (
        <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-danger/35 bg-danger/[0.07] px-4 py-3 text-sm text-text">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className="glass-card p-5">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-[1.1rem] font-semibold text-text">Deployment</h2>
          </div>
          <dl className="mt-4 divide-y divide-line-soft text-sm">
            {[
              ["Version", settings?.version ?? "—"],
              ["Database", settings?.database ?? "—"],
              ["Cloud Run service", settings?.cloudRun ?? "local"],
              ["Region", settings?.region ?? "—"],
              ["Site URL", settings?.siteUrl ?? "—"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted">{label}</dt>
                <dd className="max-w-[62%] truncate font-mono text-[0.8rem] text-text">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="glass-card p-5">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-[1.1rem] font-semibold text-text">Health</h2>
            <span
              className={cn(
                "ml-auto rounded-md border px-2 py-0.5 font-mono text-[0.68rem] uppercase tracking-[0.1em]",
                health?.status === "ok"
                  ? "border-ok/30 bg-ok/10 text-ok"
                  : "border-danger/30 bg-danger/10 text-danger",
              )}
            >
              {health?.status ?? "unknown"}
            </span>
          </div>
          <dl className="mt-4 divide-y divide-line-soft text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Database check</dt>
              <dd className="flex items-center gap-1.5 text-text">
                {health?.status === "ok" ? (
                  <CheckCircle2 className="size-3.5 text-ok" aria-hidden="true" />
                ) : (
                  <TriangleAlert className="size-3.5 text-danger" aria-hidden="true" />
                )}
                {health?.database ?? "unavailable"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Storage config</dt>
              <dd className="font-mono text-[0.8rem] text-text">
                {health?.configuredDatabase ?? "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Admin protection</dt>
              <dd className="flex items-center gap-1.5 text-text">
                <ShieldCheck
                  className={cn("size-3.5", health?.adminProtected ? "text-ok" : "text-warn")}
                  aria-hidden="true"
                />
                {health?.adminProtected ? "ADMIN_TOKEN set" : "open management"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Uptime</dt>
              <dd className="font-mono text-[0.8rem] text-text">
                {health?.uptimeSeconds !== undefined ? `${health.uptimeSeconds}s` : "—"}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => void recheckHealth()}
            disabled={checking}
            className="btn-glass mt-4 h-9 px-3.5 text-xs"
          >
            {checking ? (
              <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            Run health check
          </button>
        </section>

        <section className="glass-card p-5">
          <div className="flex items-center gap-2">
            <Languages className="size-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-[1.1rem] font-semibold text-text">Playback defaults</h2>
          </div>
          <p className="mt-2.5 text-sm leading-6 text-muted">
            Hindi audio, the highest available quality and subtitles off are the defaults. These
            choices are stored in this browser and apply the next time a title opens.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-muted">Audio language</span>
              <select
                value={playback.audioLanguage}
                onChange={(event) => updatePlayback({ audioLanguage: event.target.value })}
                className={FIELD_CLASS}
                aria-label="Default audio language"
              >
                {PLAYBACK_LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label} — {option.native}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-muted">Subtitle language</span>
              <select
                value={playback.subtitleLanguage}
                onChange={(event) => updatePlayback({ subtitleLanguage: event.target.value })}
                className={FIELD_CLASS}
                aria-label="Default subtitle language"
              >
                {PLAYBACK_LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label} — {option.native}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-muted">Subtitles</span>
              <select
                value={playback.subtitles}
                onChange={(event) =>
                  updatePlayback({ subtitles: event.target.value === "auto" ? "auto" : "off" })
                }
                className={FIELD_CLASS}
                aria-label="Default subtitle mode"
              >
                <option value="off">Off</option>
                <option value="auto">On — preferred language</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-muted">Quality</span>
              <select
                value={playback.quality}
                onChange={(event) =>
                  updatePlayback({
                    quality: event.target.value as typeof playback.quality,
                  })
                }
                className={FIELD_CLASS}
                aria-label="Default playback quality"
              >
                {PLAYBACK_QUALITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-3 text-xs leading-5 text-faint">
            A release without the preferred audio language keeps its original track; the player
            lists every track the source carries.
          </p>
        </section>

        <section className="glass-card flex flex-col p-5">
          <div className="flex items-center gap-2">
            <UserRound className="size-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-[1.1rem] font-semibold text-text">Local profile</h2>
          </div>
          <p className="mt-2.5 text-sm leading-6 text-muted">
            History and favourites are keyed to an anonymous cookie and stored in this deployment.
            Resetting creates a new profile and deletes the previous history and favourites.
          </p>
          <dl className="mt-4 divide-y divide-line-soft border-y border-line-soft text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Repositories</dt>
              <dd className="font-mono text-text">{settings?.repositories ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Installed plugins</dt>
              <dd className="font-mono text-text">{settings?.plugins ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted">Admin token in browser</dt>
              <dd className="text-text">{token ? "saved" : "not saved"}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/providers" className="btn-glass h-9 px-3.5 text-xs">
              Manage providers
            </Link>
            <Link href="/search" className="btn-glass h-9 px-3.5 text-xs">
              Search catalogue
            </Link>
            <button
              type="button"
              onClick={() => void resetProfile()}
              disabled={resetting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger/35 px-3.5 text-xs font-medium text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
            >
              {resetting ? (
                <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
              ) : (
                <Trash2 className="size-3.5" aria-hidden="true" />
              )}
              Reset local profile
            </button>
          </div>
        </section>
      </div>

      <section className="glass-card mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-accent" aria-hidden="true" />
            <h2 className="font-display text-[1.1rem] font-semibold text-text">
              Catalogue &amp; stream addons
            </h2>
            <span className="rounded-md border border-line px-2 py-0.5 font-mono text-[0.68rem] text-muted">
              {installedAddons.filter((addon) => addon.enabled).length} active
            </span>
          </div>
          <span className="font-mono text-[0.7rem] text-faint">
            Torrent engine: {addons?.torrentEngine ?? "enabled"}
          </span>
        </div>
        <p className="mt-2.5 max-w-3xl text-sm leading-6 text-muted">
          Addons provide the worldwide catalogue, streams and subtitles through the open Stremio
          addon protocol. Install any manifest URL or pick one of the community addons below.
        </p>

        <form onSubmit={installAddon} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            value={addonUrl}
            onChange={(event) => setAddonUrl(event.target.value)}
            placeholder="https://addon.example.com/manifest.json"
            className="h-10 flex-1 rounded-lg border border-line bg-bg px-3 text-sm text-text outline-none transition-colors placeholder:text-faint hover:border-line-strong focus:border-accent"
            aria-label="Addon manifest URL"
          />
          <button
            type="submit"
            disabled={addonBusy === "install" || !addonUrl.trim()}
            className="btn-primary h-10 px-4 text-sm"
          >
            {addonBusy === "install" ? (
              <LoaderCircle className="size-4 spinner" aria-hidden="true" />
            ) : (
              <Plus className="size-4" aria-hidden="true" />
            )}
            Install addon
          </button>
        </form>

        {suggestedAddons.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-muted">Suggested addons</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {suggestedAddons.map((entry) => {
                const busyKey = `suggest-${entry.url}`;
                return (
                  <div
                    key={entry.url}
                    className="flex items-start justify-between gap-3 rounded-lg border border-line bg-bg px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text">{entry.name}</p>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
                        {entry.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={addonBusy !== null}
                      onClick={() => void installAddonUrl(entry.url, busyKey)}
                      className="btn-glass h-8 shrink-0 px-3 text-xs"
                    >
                      {addonBusy === busyKey ? (
                        <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                      ) : (
                        <Plus className="size-3.5" aria-hidden="true" />
                      )}
                      {addonBusy === busyKey ? "Adding" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-5 space-y-2">
          {installedAddons.map((addon) => (
            <div
              key={addon.id}
              className="flex flex-col gap-3 rounded-lg border border-line bg-bg px-3.5 py-3 sm:flex-row sm:items-center"
            >
              <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface">
                {addon.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={addon.logo} alt="" className="size-7 rounded object-contain" />
                ) : (
                  <Layers className="size-4 text-muted" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-text">{addon.name}</p>
                  <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[0.66rem] text-muted">
                    v{addon.version}
                  </span>
                  {addon.capabilities.catalog && (
                    <span className="rounded bg-accent/10 px-1.5 py-0.5 text-[0.68rem] font-medium text-accent">
                      catalogue
                    </span>
                  )}
                  {addon.capabilities.stream && (
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[0.68rem] text-muted">
                      streams
                    </span>
                  )}
                  {addon.capabilities.subtitles && (
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[0.68rem] text-muted">
                      subtitles
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate font-mono text-[0.7rem] text-faint">{addon.url}</p>
                {addon.description && (
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
                    {addon.description}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={addon.enabled}
                  aria-label={`${addon.enabled ? "Disable" : "Enable"} ${addon.name}`}
                  onClick={() => void toggleAddon(addon.id, !addon.enabled)}
                  disabled={addonBusy === addon.id}
                  className={cn(
                    "relative h-6 w-11 rounded-full border transition-colors disabled:opacity-50",
                    addon.enabled
                      ? "border-accent bg-accent"
                      : "border-line-strong bg-surface",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-transform",
                      addon.enabled
                        ? "left-[calc(100%-1.125rem)] bg-accent-ink"
                        : "left-1 bg-muted",
                    )}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void removeAddon(addon.id)}
                  disabled={addonBusy === addon.id}
                  aria-label={`Remove ${addon.name}`}
                  className="grid size-9 place-items-center rounded-lg border border-line text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50"
                >
                  {addonBusy === addon.id ? (
                    <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                  ) : (
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ))}
          {addons && addons.addons.length === 0 && (
            <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              No addons installed. Add Cinemeta to restore the worldwide catalogue.
            </p>
          )}
        </div>
      </section>

      <section className="glass-card mt-4 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg border border-line bg-bg text-text">
            <Code2 className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-[1.1rem] font-semibold text-text">
              Source &amp; deployment
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Next.js · TypeScript · Tailwind CSS · PostgreSQL/SQLite · GPL-3.0
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="btn-glass h-9 px-3.5 text-xs"
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            GitHub repository
          </a>
          <a
            href={`${REPO_URL}/tree/main/docs`}
            target="_blank"
            rel="noreferrer"
            className="btn-glass h-9 px-3.5 text-xs"
          >
            <Globe2 className="size-3.5" aria-hidden="true" />
            Documentation
          </a>
        </div>
      </section>

      <p className="mt-5 border-t border-line-soft pt-4 text-xs leading-5 text-faint">
        Self-hosting note: set SESSION_SECRET, ADMIN_TOKEN and DATABASE_URL before exposing this
        deployment. See docs/DEPLOYMENT.md for Cloud Run and Cloud SQL instructions.
      </p>
    </div>
  );
}
