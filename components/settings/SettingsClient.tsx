"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Database,
  Code2,
  Globe2,
  Languages,
  Layers,
  LoaderCircle,
  PackageCheck,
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

  async function resetProfile() {    if (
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

  async function installAddon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = addonUrl.trim();
    if (!url) return;
    setAddonBusy("install");
    try {
      await api("/api/addons", { method: "POST", body: JSON.stringify({ url }) });
      setAddonUrl("");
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
      <div className="mx-auto w-full max-w-[1200px] px-[var(--page-gutter)] py-12">
        <div className="skeleton h-3 w-28 rounded" />
        <div className="skeleton mt-4 h-14 w-72 rounded-xl" />
        <div className="mt-8 grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-40 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-[var(--page-gutter)] pb-24 pt-10 sm:pt-14">
      <div className="pb-7">
        <p className="eyebrow eyebrow-accent">Under the hood</p>
        <h1 className="display mt-3 text-[clamp(2.6rem,6vw,4.4rem)] text-[#f6f0e3]">
          The <span className="italic text-accent">settings</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-mist">
          Addons, deployment details, local profile controls and links to the source. Cloud Peek
          does not require an account; your profile lives in a first-party HttpOnly cookie.
        </p>
      </div>

      {error && (
        <div className="glass mt-5 flex items-start gap-2.5 rounded-2xl border-red-400/20 px-4 py-3 text-xs text-red-200">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <section className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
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

        <section className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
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

        <section className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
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

        <section className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
          <div className="flex items-center gap-2">
            <Languages className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">Playback defaults</h2>
          </div>
          <p className="mt-3 text-xs leading-6 text-mist/65">
            Hindi audio, the highest available quality and subtitles off are the defaults. These
            choices are stored in this browser and apply the next time a title opens.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mono text-[0.55rem] uppercase tracking-[0.14em] text-mist/55">
                Audio language
              </span>
              <select
                value={playback.audioLanguage}
                onChange={(event) => updatePlayback({ audioLanguage: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-ink/60 px-3 text-xs text-white outline-none transition focus:border-accent/35"
                aria-label="Default audio language"
              >
                {PLAYBACK_LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label} · {option.native}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mono text-[0.55rem] uppercase tracking-[0.14em] text-mist/55">
                Subtitle language
              </span>
              <select
                value={playback.subtitleLanguage}
                onChange={(event) => updatePlayback({ subtitleLanguage: event.target.value })}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-ink/60 px-3 text-xs text-white outline-none transition focus:border-accent/35"
                aria-label="Default subtitle language"
              >
                {PLAYBACK_LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label} · {option.native}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mono text-[0.55rem] uppercase tracking-[0.14em] text-mist/55">
                Subtitles
              </span>
              <select
                value={playback.subtitles}
                onChange={(event) =>
                  updatePlayback({ subtitles: event.target.value === "auto" ? "auto" : "off" })
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-ink/60 px-3 text-xs text-white outline-none transition focus:border-accent/35"
                aria-label="Default subtitle mode"
              >
                <option value="off">Off</option>
                <option value="auto">On · preferred language</option>
              </select>
            </label>
            <label className="block">
              <span className="mono text-[0.55rem] uppercase tracking-[0.14em] text-mist/55">
                Quality
              </span>
              <select
                value={playback.quality}
                onChange={(event) =>
                  updatePlayback({
                    quality: event.target.value as typeof playback.quality,
                  })
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-ink/60 px-3 text-xs text-white outline-none transition focus:border-accent/35"
                aria-label="Default playback quality"
              >
                {PLAYBACK_QUALITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} · {option.note}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-3 text-[0.68rem] leading-5 text-mist/40">
            A release without the preferred audio language keeps its original track; the player
            lists every track the manifest carries.
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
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

      <section className="mt-8 rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-white">
              Catalogue &amp; stream addons
            </h2>
            <span className="rounded-full border border-white/10 px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-mist/55">
              {addons?.addons.filter((addon) => addon.enabled).length ?? 0} active
            </span>
          </div>
          <span className="text-[0.65rem] text-mist/40">
            Torrent engine: {addons?.torrentEngine ?? "enabled"}
          </span>
        </div>
        <p className="mt-2 max-w-3xl text-xs leading-6 text-mist/60">
          Addons provide the worldwide catalogue, streams and subtitles through the open Stremio
          addon protocol. The three defaults are all you need; paste any addon manifest URL to
          add more.
        </p>

        <form onSubmit={installAddon} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            value={addonUrl}
            onChange={(event) => setAddonUrl(event.target.value)}
            placeholder="https://example.com/addon/manifest.json"
            className="h-10 flex-1 rounded-full border border-white/10 bg-ink/60 px-4 text-xs text-white outline-none transition placeholder:text-mist/35 focus:border-accent/35"
            aria-label="Addon manifest URL"
          />
          <button
            type="submit"
            disabled={addonBusy === "install" || !addonUrl.trim()}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-ink transition hover:bg-white/90 disabled:opacity-50"
          >
            {addonBusy === "install" ? (
              <LoaderCircle className="size-3.5 spinner" />
            ) : (
              <Plus className="size-3.5" />
            )}
            Install addon
          </button>
        </form>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {(addons?.suggested ?? []).map((entry) => {
            const installed = addons?.addons.some((addon) =>
              addon.url.toLowerCase().includes(new URL(entry.url).hostname),
            );
            return (
              <button
                key={entry.url}
                type="button"
                disabled={installed || addonBusy === "install"}
                onClick={() => setAddonUrl(entry.url)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[0.62rem] transition",
                  installed
                    ? "border-accent/20 bg-accent/[0.06] text-accent/70"
                    : "border-white/10 text-mist/60 hover:border-white/20 hover:text-white",
                )}
                title={entry.description}
              >
                {installed ? "✓ " : "+ "}
                {entry.name}
              </button>
            );
          })}
        </div>

        <div className="mt-4 space-y-2">
          {(addons?.addons ?? []).map((addon) => (
            <div
              key={addon.id}
              className="glass-soft flex flex-col gap-3 rounded-xl p-3.5 sm:flex-row sm:items-center"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.03]">
                {addon.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={addon.logo} alt="" className="size-7 rounded" />
                ) : (
                  <Layers className="size-4 text-mist" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-white">{addon.name}</p>
                  <span className="rounded-full border border-white/10 px-1.5 py-0.5 text-[0.55rem] text-mist/45">
                    v{addon.version}
                  </span>
                  {addon.capabilities.catalog && (
                    <span className="rounded-md border border-accent/20 bg-accent/[0.06] px-1.5 py-0.5 text-[0.55rem] text-accent/80">
                      catalogue
                    </span>
                  )}
                  {addon.capabilities.stream && (
                    <span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[0.55rem] text-mist/50">
                      streams
                    </span>
                  )}
                  {addon.capabilities.subtitles && (
                    <span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[0.55rem] text-mist/50">
                      subtitles
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate font-mono text-[0.6rem] text-mist/35">{addon.url}</p>
                {addon.description && (
                  <p className="mt-1 line-clamp-2 text-[0.68rem] leading-5 text-mist/55">
                    {addon.description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleAddon(addon.id, !addon.enabled)}
                  disabled={addonBusy === addon.id}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.68rem] font-medium transition disabled:opacity-50",
                    addon.enabled
                      ? "border-accent/30 bg-accent/[0.08] text-accent"
                      : "border-white/10 text-mist hover:text-white",
                  )}
                >
                  {addonBusy === addon.id ? (
                    <LoaderCircle className="size-3 spinner" />
                  ) : addon.enabled ? (
                    <PackageCheck className="size-3" />
                  ) : (
                    <Plus className="size-3" />
                  )}
                  {addon.enabled ? "Enabled" : "Disabled"}
                </button>
                <button
                  type="button"
                  onClick={() => void removeAddon(addon.id)}
                  disabled={addonBusy === addon.id}
                  aria-label={`Remove ${addon.name}`}
                  className="grid size-8 place-items-center rounded-full border border-white/10 text-mist transition hover:border-red-400/30 hover:text-red-300 disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
          {addons && addons.addons.length === 0 && (
            <p className="glass-soft rounded-xl p-5 text-center text-xs text-mist/55">
              No addons installed. Add Cinemeta to restore the worldwide catalogue.
            </p>
          )}
        </div>
      </section>

      <section className="mt-8 rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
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
