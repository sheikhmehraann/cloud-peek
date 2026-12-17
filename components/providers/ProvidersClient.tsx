"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  CloudCog,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  PackageCheck,
  Plug,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  ServerCog,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { api, ApiError, jsonBody } from "@/lib/client/api";
import type {
  AppSettingsData,
  CommunitySyncView,
  InstalledPluginView,
  PublicProvider,
  RepositoryView,
} from "@/lib/client/types";
import { useAdminToken } from "@/lib/client/useAdminToken";
import { useToast } from "@/components/ui/ToastProvider";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { SUGGESTED_REPOSITORIES } from "@/lib/plugins/directory";

type Tab = "providers" | "extensions" | "repositories";

const EXTENSION_PAGE_SIZE = 24;
const REPOSITORY_PAGE_SIZE = 25;

const INPUT_CLASS =
  "h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-text outline-none transition-colors placeholder:text-faint hover:border-line-strong focus:border-accent";

const SEARCH_INPUT_CLASS =
  "h-10 w-full rounded-lg border border-line bg-bg pl-9 pr-3 text-sm text-text outline-none transition-colors placeholder:text-faint hover:border-line-strong focus:border-accent";

interface ProvidersResponse {
  providers: PublicProvider[];
  errors: Record<string, string>;
  adminProtected: boolean;
}

interface RepositoriesResponse {
  repositories: RepositoryView[];
  communitySync: CommunitySyncView;
  communityError: string | null;
  adminProtected: boolean;
}

interface PluginsResponse {
  plugins: InstalledPluginView[];
  adminProtected: boolean;
}

function providerIcon(provider: PublicProvider): string | null {
  if (provider.icon) return provider.icon;
  if (provider.id === "internet-archive") return "/icons/internet-archive.svg";
  if (provider.id.startsWith("plugin-")) return "/icons/open-movies.svg";
  return null;
}

function statusBadge(status: "ok" | "down" | "slow" | "beta") {
  switch (status) {
    case "down":
      return "border-danger/30 bg-danger/10 text-danger";
    case "slow":
      return "border-warn/30 bg-warn/10 text-warn";
    case "beta":
      return "border-sky/30 bg-sky/10 text-sky";
    default:
      return "border-line bg-white/[0.03] text-muted";
  }
}

export function ProvidersClient() {
  const { toast } = useToast();
  const { token, save } = useAdminToken();
  const [tab, setTab] = useState<Tab>("providers");
  const [providers, setProviders] = useState<PublicProvider[]>([]);
  const [providerErrors, setProviderErrors] = useState<Record<string, string>>({});
  const [repositories, setRepositories] = useState<RepositoryView[]>([]);
  const [plugins, setPlugins] = useState<InstalledPluginView[]>([]);
  const [settings, setSettings] = useState<AppSettingsData | null>(null);
  const [adminProtected, setAdminProtected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [repoInput, setRepoInput] = useState("");
  const [communitySync, setCommunitySync] = useState<CommunitySyncView | null>(null);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<"all" | "compatible" | "android">("all");
  const [catalogPage, setCatalogPage] = useState(0);
  const [repoQuery, setRepoQuery] = useState("");
  const [repoPage, setRepoPage] = useState(0);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    const results = await Promise.allSettled([
      api<ProvidersResponse>("/api/providers"),
      api<RepositoriesResponse>("/api/repositories"),
      api<PluginsResponse>("/api/plugins"),
      api<AppSettingsData>("/api/settings"),
    ]);
    const failures: string[] = [];

    const providerResult = results[0];
    if (providerResult.status === "fulfilled") {
      const value = providerResult.value;
      setProviders(value.providers);
      setProviderErrors(value.errors);
      setAdminProtected((current) => value.adminProtected || current);
    } else {
      failures.push("providers");
    }
    const repositoriesResult = results[1];
    if (repositoriesResult.status === "fulfilled") {
      const value = repositoriesResult.value;
      setRepositories(value.repositories);
      setCommunitySync(value.communitySync ?? null);
      setCommunityError(value.communityError ?? null);
      setAdminProtected((current) => value.adminProtected || current);
    } else {
      failures.push("repositories");
    }
    const pluginsResult = results[2];
    if (pluginsResult.status === "fulfilled") {
      const value = pluginsResult.value;
      setPlugins(value.plugins);
      setAdminProtected((current) => value.adminProtected || current);
    } else {
      failures.push("plugins");
    }
    const settingsResult = results[3];
    if (settingsResult.status === "fulfilled") {
      const value = settingsResult.value;
      setSettings(value);
      setAdminProtected((current) => value.adminProtected || current);
    } else {
      failures.push("settings");
    }

    if (failures.length === 4) {
      setError("The provider API could not be reached. Check /api/health.");
    } else if (failures.length > 0 && !silent) {
      setError(`Some sections failed to load: ${failures.join(", ")}.`);
    }
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setTokenInput(token);
  }, [token]);

  useEffect(() => {
    if (!communitySync?.running) return;
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [communitySync?.running, loadAll]);

  const installableCount = useMemo(
    () =>
      repositories.reduce(
        (count, repository) =>
          count + (repository.catalog?.plugins.filter((plugin) => plugin.compatible).length ?? 0),
        0,
      ),
    [repositories],
  );

  const addedRepositoryUrls = useMemo(
    () => new Set(repositories.map((repository) => repository.url.toLowerCase())),
    [repositories],
  );

  const catalogPlugins = useMemo(
    () =>
      repositories.flatMap((repository) => {
        const catalog = repository.catalog;
        if (!catalog) return [];
        return catalog.plugins.map((plugin) => ({
          ...plugin,
          repositoryId: repository.id,
          repositoryName: catalog.repositoryName || repository.name || repository.url,
        }));
      }),
    [repositories],
  );

  const filteredCatalog = useMemo(() => {
    const query = catalogQuery.trim().toLowerCase();
    return catalogPlugins.filter((plugin) => {
      if (catalogFilter === "compatible" && !plugin.compatible) return false;
      if (catalogFilter === "android" && plugin.compatible) return false;
      if (!query) return true;
      return [plugin.name, plugin.internalName, plugin.language, plugin.repositoryName]
        .filter((value): value is string => typeof value === "string")
        .some((value) => value.toLowerCase().includes(query));
    });
  }, [catalogPlugins, catalogFilter, catalogQuery]);

  const catalogPageCount = Math.max(
    1,
    Math.ceil(filteredCatalog.length / EXTENSION_PAGE_SIZE),
  );
  const catalogPageSafe = Math.min(catalogPage, catalogPageCount - 1);
  const catalogPageItems = filteredCatalog.slice(
    catalogPageSafe * EXTENSION_PAGE_SIZE,
    (catalogPageSafe + 1) * EXTENSION_PAGE_SIZE,
  );

  const filteredRepositories = useMemo(() => {
    const query = repoQuery.trim().toLowerCase();
    if (!query) return repositories;
    return repositories.filter((repository) => {
      const name = repository.catalog?.repositoryName || repository.name || "";
      return (
        name.toLowerCase().includes(query) ||
        repository.url.toLowerCase().includes(query)
      );
    });
  }, [repositories, repoQuery]);

  const repositoryPageCount = Math.max(
    1,
    Math.ceil(filteredRepositories.length / REPOSITORY_PAGE_SIZE),
  );
  const repositoryPageSafe = Math.min(repoPage, repositoryPageCount - 1);
  const repositoryPageItems = filteredRepositories.slice(
    repositoryPageSafe * REPOSITORY_PAGE_SIZE,
    (repositoryPageSafe + 1) * REPOSITORY_PAGE_SIZE,
  );

  function handleAdminError(actionError: unknown): void {
    if (actionError instanceof ApiError && actionError.status === 401) {
      toast("Admin token rejected. Paste the deployment's ADMIN_TOKEN below and save.", "error");
      return;
    }
    toast(
      actionError instanceof ApiError ? actionError.message : "The action could not be completed.",
      "error",
    );
  }

  async function runAction(key: string, action: () => Promise<void>) {
    setBusy(key);
    try {
      await action();
    } catch (actionError) {
      handleAdminError(actionError);
    } finally {
      setBusy(null);
    }
  }

  async function toggleProvider(provider: PublicProvider) {
    await runAction(`provider-${provider.id}`, async () => {
      await api("/api/providers", {
        method: "PATCH",
        body: jsonBody({ id: provider.id, enabled: !provider.enabled }),
      });
      setProviders((current) =>
        current.map((entry) =>
          entry.id === provider.id ? { ...entry, enabled: !entry.enabled } : entry,
        ),
      );
      toast(
        `${provider.name} ${provider.enabled ? "disabled" : "enabled"}`,
        "success",
      );
    });
  }

  async function togglePlugin(plugin: InstalledPluginView) {
    await runAction(`plugin-${plugin.id}`, async () => {
      await api("/api/plugins", {
        method: "PATCH",
        body: jsonBody({ id: plugin.id, enabled: !plugin.enabled }),
      });
      setPlugins((current) =>
        current.map((entry) =>
          entry.id === plugin.id ? { ...entry, enabled: !entry.enabled } : entry,
        ),
      );
      toast(`${plugin.manifest?.name ?? plugin.id} ${plugin.enabled ? "disabled" : "enabled"}`, "success");
    });
  }

  async function uninstallPlugin(plugin: InstalledPluginView) {
    if (!window.confirm(`Uninstall ${plugin.manifest?.name ?? plugin.id}?`)) return;
    await runAction(`remove-${plugin.id}`, async () => {
      await api(`/api/plugins?id=${encodeURIComponent(plugin.id)}`, { method: "DELETE" });
      setPlugins((current) => current.filter((entry) => entry.id !== plugin.id));
      await loadAll();
      toast("Plugin uninstalled", "success");
    });
  }

  async function installPlugin(repositoryId: string, pluginKey: string, name: string) {
    await runAction(`install-${pluginKey}`, async () => {
      await api("/api/plugins", {
        method: "POST",
        body: jsonBody({ repositoryId, pluginKey }),
      });
      await loadAll();
      toast(`${name} installed and enabled`, "success");
    });
  }

  async function addRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = repoInput.trim();
    if (!url) return;
    await runAction("add-repository", async () => {
      const result = await api<{ repositories: RepositoryView[] }>("/api/repositories", {
        method: "POST",
        body: jsonBody({ url }),
      });
      setRepositories(result.repositories);
      setRepoInput("");
      setTab("extensions");
      toast("Repository added and catalog synced", "success");
    });
  }

  async function addDirectoryRepository(entry: (typeof SUGGESTED_REPOSITORIES)[number]) {
    await runAction(`add-directory-${entry.url}`, async () => {
      const result = await api<{ repositories: RepositoryView[] }>("/api/repositories", {
        method: "POST",
        body: jsonBody({ url: entry.url }),
      });
      setRepositories(result.repositories);
      toast(`${entry.name} added`, "success");
    });
  }

  async function addDirectoryEntries(
    entries: typeof SUGGESTED_REPOSITORIES,
    busyKey: string,
    label: string,
  ) {
    const pending = entries.filter(
      (entry) => !repositories.some((row) => row.url.toLowerCase() === entry.url.toLowerCase()),
    );
    if (pending.length === 0) {
      toast(`${label} already added`, "success");
      return;
    }
    setBusy(busyKey);
    let added = 0;
    let lastError: unknown = null;
    try {
      for (const entry of pending) {
        try {
          const result = await api<{ repositories: RepositoryView[] }>("/api/repositories", {
            method: "POST",
            body: jsonBody({ url: entry.url }),
          });
          setRepositories(result.repositories);
          added += 1;
        } catch (error) {
          lastError = error;
        }
      }
      if (added > 0) {
        toast(`${label}: ${added} of ${pending.length} repositories added`, "success");
      }
      if (lastError) handleAdminError(lastError);
    } finally {
      setBusy(null);
    }
  }

  async function addAllDirectoryRepositories() {
    await addDirectoryEntries(SUGGESTED_REPOSITORIES, "add-all-directory", "Community directory");
  }

  async function addCloudStreamProDefaults() {
    await addDirectoryEntries(
      SUGGESTED_REPOSITORIES.filter((entry) => entry.proDefault),
      "add-pro-defaults",
      "CloudStream Pro bundle",
    );
  }

  async function syncAllRepositories() {
    await runAction("sync-all", async () => {
      const result = await api<{ communitySync: CommunitySyncView }>(
        "/api/repositories/sync-all",
        { method: "POST" },
      );
      setCommunitySync(result.communitySync);
      toast("Syncing every repository in the background", "success");
    });
  }

  async function syncRepository(repository: RepositoryView) {
    await runAction(`sync-${repository.id}`, async () => {
      await api("/api/repositories/sync", {
        method: "POST",
        body: jsonBody({ id: repository.id }),
      });
      await loadAll();
      toast(`${repository.name ?? repository.url} synced`, "success");
    });
  }

  async function removeRepository(repository: RepositoryView) {
    if (!window.confirm(`Remove repository ${repository.name ?? repository.url}?`)) return;
    await runAction(`delete-${repository.id}`, async () => {
      await api(`/api/repositories?id=${encodeURIComponent(repository.id)}`, { method: "DELETE" });
      setRepositories((current) => current.filter((entry) => entry.id !== repository.id));
      toast("Repository removed", "success");
    });
  }

  async function saveToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save(tokenInput.trim());
    if (!tokenInput.trim()) {
      toast("Admin token cleared from this browser", "info");
      return;
    }
    try {
      await api("/api/admin/verify", { method: "POST" });
      toast("Admin token verified", "success");
    } catch (verifyError) {
      handleAdminError(verifyError);
    }
  }

  async function copyUrl(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast("URL copied", "success");
    } catch {
      toast("Could not access the clipboard", "error");
    }
  }

  if (loading && providers.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] py-12">
        <div className="skeleton h-3 w-28 rounded" />
        <div className="skeleton mt-4 h-14 w-96 rounded-xl" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-36 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const allDirectoryAdded = SUGGESTED_REPOSITORIES.every((entry) =>
    addedRepositoryUrls.has(entry.url.toLowerCase()),
  );
  const proDefaultsAdded = SUGGESTED_REPOSITORIES.filter((entry) => entry.proDefault).every((entry) =>
    addedRepositoryUrls.has(entry.url.toLowerCase()),
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-24 pt-8 sm:pt-12">
      <div className="flex flex-col gap-5 border-b border-line-soft pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mono text-xs uppercase tracking-[0.14em] text-accent">Control room</p>
          <h1 className="display mt-2 text-[clamp(2.4rem,5.5vw,4rem)] text-text">
            Providers &amp; plugins
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-muted">
            Cloud Peek is provider-agnostic. Enable built-in sources, install sandboxed web
            plugins, and add CloudStream-format repositories. Android extensions are catalogued
            but never executed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="chip">
            <ServerCog className="size-3.5" aria-hidden="true" />
            {settings?.database ?? "database"}
          </span>
          <span className="chip">
            <Plug className="size-3.5" aria-hidden="true" />
            {providers.length} providers
          </span>
          <span className="chip">
            <Puzzle className="size-3.5" aria-hidden="true" />
            {installableCount} web extensions
          </span>
        </div>
      </div>

      {error && (
        <div className="mt-6 flex items-start gap-2.5 rounded-lg border border-danger/35 bg-danger/[0.07] px-4 py-3 text-sm text-text">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      <section className="glass-card mt-6 p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border",
                adminProtected
                  ? "border-warn/30 bg-warn/10 text-warn"
                  : "border-accent/30 bg-accent/10 text-accent",
              )}
            >
              {adminProtected ? (
                <ShieldAlert className="size-4" aria-hidden="true" />
              ) : (
                <ShieldCheck className="size-4" aria-hidden="true" />
              )}
            </span>
            <div>
              <p className="text-sm font-medium text-text">
                {adminProtected ? "Admin token required for changes" : "Open management"}
              </p>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
                {adminProtected
                  ? "This deployment sets ADMIN_TOKEN. The token stays in this browser's localStorage and is sent only in the x-admin-token header."
                  : "ADMIN_TOKEN is not set, so anyone who can reach this page can manage providers and plugins. Set ADMIN_TOKEN before exposing Cloud Peek publicly."}
              </p>
            </div>
          </div>
          <form onSubmit={saveToken} className="flex w-full max-w-md items-center gap-2">
            <div className="relative flex-1">
              <KeyRound
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                type="password"
                value={tokenInput}
                onChange={(event) => setTokenInput(event.target.value)}
                placeholder={adminProtected ? "Paste ADMIN_TOKEN" : "Optional admin token"}
                autoComplete="off"
                aria-label="Admin token"
                className="h-10 w-full rounded-lg border border-line bg-bg pl-9 pr-3 text-sm text-text outline-none transition-colors placeholder:text-faint hover:border-line-strong focus:border-accent"
              />
            </div>
            <button type="submit" className="btn-glass h-10 shrink-0 px-4 text-sm">
              Save
            </button>
          </form>
        </div>
        {token && (
          <div className="mt-3 flex items-center justify-between border-t border-line-soft pt-3 text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-ok" aria-hidden="true" />
              A token is saved in this browser
            </span>
            <button
              type="button"
              onClick={() => {
                save("");
                setTokenInput("");
                toast("Admin token cleared", "info");
              }}
              className="font-medium text-muted transition-colors hover:text-text"
            >
              Forget token
            </button>
          </div>
        )}
      </section>

      <div
        role="group"
        aria-label="Provider management sections"
        className="mt-8 flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-line bg-surface p-1"
      >
        {(
          [
            { key: "providers", label: "Providers", icon: PlayIcon },
            { key: "extensions", label: "Extensions", icon: Puzzle },
            { key: "repositories", label: "Repositories", icon: CloudCog },
          ] as const
        ).map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.key}
              type="button"
              aria-pressed={tab === entry.key}
              onClick={() => setTab(entry.key)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-medium transition-colors",
                tab === entry.key
                  ? "bg-text text-bg"
                  : "text-muted hover:bg-white/[0.04] hover:text-text",
              )}
            >
              <Icon className="size-3.5" />
              {entry.label}
            </button>
          );
        })}
      </div>

      {tab === "providers" && (
        <div className="mt-5 space-y-2.5">
          {providers.map((provider) => {
            const error = providerErrors[provider.id];
            return (
              <div
                key={provider.id}
                className="glass-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-4">
                  <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-bg">
                    {providerIcon(provider) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={providerIcon(provider) ?? ""}
                        alt=""
                        className="size-8"
                        width={32}
                        height={32}
                      />
                    ) : (
                      <Plug className="size-4 text-muted" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-semibold text-text">
                        {provider.name}
                      </h2>
                      <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.1em] text-muted">
                        {provider.builtIn ? "built-in" : "plugin"} · v{provider.version}
                      </span>
                      {error && (
                        <span className="rounded border border-danger/30 bg-danger/10 px-1.5 py-0.5 text-[0.66rem] text-danger">
                          load error
                        </span>
                      )}
                    </div>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
                      {provider.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {provider.types.map((type) => (
                        <span
                          key={type}
                          className="rounded border border-line px-1.5 py-0.5 text-[0.66rem] uppercase tracking-[0.1em] text-muted"
                        >
                          {type}
                        </span>
                      ))}
                      <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[0.66rem] text-faint">
                        {provider.id}
                      </span>
                    </div>
                    {error && <p className="mt-2 text-xs text-danger">{error}</p>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3 sm:pl-4">
                  <span className={cn("text-xs font-medium", provider.enabled ? "text-accent" : "text-faint")}>
                    {provider.enabled ? "Enabled" : "Disabled"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={provider.enabled}
                    aria-label={`Toggle ${provider.name}`}
                    disabled={busy === `provider-${provider.id}`}
                    onClick={() => void toggleProvider(provider)}
                    className={cn(
                      "relative h-6 w-11 rounded-full border transition-colors disabled:opacity-50",
                      provider.enabled
                        ? "border-accent bg-accent"
                        : "border-line-strong bg-surface",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-all",
                        provider.enabled
                          ? "left-[calc(100%-1.125rem)] bg-accent-ink"
                          : "left-1 bg-muted",
                      )}
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "extensions" && (
        <div className="mt-6 space-y-8">
          {plugins.length > 0 && (
            <section>
              <h2 className="font-display text-lg font-semibold text-text">Installed plugins</h2>
              <div className="mt-3 space-y-2">
                {plugins.map((plugin) => (
                  <div
                    key={plugin.id}
                    className="glass-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-text">
                          {plugin.manifest?.name ?? plugin.id}
                        </p>
                        <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.1em] text-muted">
                          {plugin.manifest?.version ? `v${plugin.manifest.version}` : "broken"}
                        </span>
                        {plugin.broken && (
                          <span className="rounded border border-danger/30 bg-danger/10 px-1.5 py-0.5 text-[0.66rem] text-danger">
                            invalid
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {plugin.manifest?.description ?? plugin.error}
                      </p>
                      {plugin.manifest && (
                        <p className="mt-1.5 font-mono text-[0.68rem] text-faint">
                          {plugin.manifest.domains.join(" · ")}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void togglePlugin(plugin)}
                        disabled={busy === `plugin-${plugin.id}` || plugin.broken}
                        className={cn(
                          "h-8 rounded-lg border px-3 text-xs font-medium transition-colors disabled:opacity-50",
                          plugin.enabled
                            ? "border-accent/40 bg-accent/10 text-accent"
                            : "border-line text-muted hover:text-text",
                        )}
                      >
                        {busy === `plugin-${plugin.id}` ? "Working…" : plugin.enabled ? "Enabled" : "Disabled"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void uninstallPlugin(plugin)}
                        disabled={busy === `remove-${plugin.id}`}
                        className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50"
                        aria-label={`Uninstall ${plugin.id}`}
                      >
                        {busy === `remove-${plugin.id}` ? (
                          <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                        ) : (
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-text">
                  Extension catalogue
                </h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {catalogPlugins.length} extensions from{" "}
                  {repositories.filter((repository) => repository.catalog).length} synced
                  repositories · {installableCount} browser-compatible
                </p>
              </div>
              <button
                type="button"
                onClick={() => void syncAllRepositories()}
                disabled={busy === "sync-all" || communitySync?.running}
                className="btn-glass h-8 px-3 text-xs"
              >
                {communitySync?.running || busy === "sync-all" ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                {communitySync?.running
                  ? `Syncing ${communitySync.done}/${communitySync.total}`
                  : "Sync all"}
              </button>
            </div>

            {communitySync && (communitySync.running || communitySync.total > 0) && (
              <div className="mt-3 rounded-lg border border-line bg-surface px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>
                    {communitySync.running
                      ? `Background sync: ${communitySync.done} of ${communitySync.total} repositories`
                      : `Last sync: ${communitySync.done}/${communitySync.total} repositories, ${communitySync.failed} failed`}
                  </span>
                  <span>{communitySync.installed} web plugins auto-installed</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{
                      width: `${communitySync.total > 0 ? Math.round((communitySync.done / communitySync.total) * 100) : 0}%`,
                    }}
                  />
                </div>
                {communitySync.lastError && (
                  <p className="mt-1.5 truncate text-xs text-warn">{communitySync.lastError}</p>
                )}
              </div>
            )}

            {communityError && (
              <p className="mt-3 text-xs leading-5 text-warn">{communityError}</p>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative flex-1">
                <span className="sr-only">Search extensions</span>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={catalogQuery}
                  onChange={(event) => setCatalogQuery(event.target.value)}
                  placeholder="Search extensions, languages or repositories"
                  className={SEARCH_INPUT_CLASS}
                />
              </label>
              <div className="flex gap-1.5">
                {(["all", "compatible", "android"] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => {
                      setCatalogFilter(filter);
                      setCatalogPage(0);
                    }}
                    className={cn("chip h-9 px-3 capitalize", catalogFilter === filter && "chip-active")}
                  >
                    {filter === "android" ? "Android only" : filter}
                  </button>
                ))}
              </div>
            </div>

            {catalogPageItems.length > 0 ? (
              <>
                <div className="mt-4 grid gap-2 lg:grid-cols-2">
                  {catalogPageItems.map((plugin) => {
                    const installed = plugins.some(
                      (entry) => entry.manifest?.name === plugin.name,
                    );
                    const instalBusy = busy === `install-${plugin.key}`;
                    return (
                      <div
                        key={`${plugin.repositoryId}:${plugin.key}`}
                        className="rounded-lg border border-line bg-surface p-3.5"
                      >
                        <div className="flex items-start gap-3">
                          <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-bg">
                            {plugin.iconUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={plugin.iconUrl} alt="" className="size-7 rounded" />
                            ) : (
                              <Puzzle className="size-4 text-muted" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-medium text-text">{plugin.name}</p>
                              <span
                                className={cn(
                                  "rounded border px-1.5 py-0.5 font-mono text-[0.64rem] uppercase tracking-[0.08em]",
                                  statusBadge(plugin.status),
                                )}
                              >
                                {plugin.status}
                              </span>
                              {plugin.language && (
                                <span className="text-[0.66rem] uppercase text-faint">
                                  {plugin.language}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted">
                              {plugin.repositoryName}
                            </p>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
                              {plugin.description ?? "No description supplied."}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "rounded border px-1.5 py-0.5 text-[0.64rem] font-medium",
                                  plugin.compatible
                                    ? "border-accent/30 bg-accent/10 text-accent"
                                    : "border-line text-muted",
                                )}
                              >
                                {plugin.compatible ? "web compatible" : "Android / incompatible"}
                              </span>
                              {plugin.types.map((type) => (
                                <span
                                  key={type}
                                  className="rounded border border-line px-1.5 py-0.5 text-[0.64rem] text-faint"
                                >
                                  {type}
                                </span>
                              ))}
                            </div>
                            {!plugin.compatible && plugin.incompatibilityReason && (
                              <p className="mt-2 text-[0.68rem] leading-5 text-faint">
                                {plugin.incompatibilityReason}
                              </p>
                            )}
                            <div className="mt-3 flex items-center gap-2">
                              {installed ? (
                                <span className="inline-flex items-center gap-1.5 text-xs text-accent">
                                  <PackageCheck className="size-3.5" aria-hidden="true" />
                                  Installed
                                </span>
                              ) : plugin.compatible ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void installPlugin(
                                      plugin.repositoryId,
                                      plugin.key,
                                      plugin.name,
                                    )
                                  }
                                  disabled={instalBusy}
                                  className="btn-primary h-8 px-3 text-xs"
                                >
                                  {instalBusy ? (
                                    <LoaderCircle className="size-3 spinner" aria-hidden="true" />
                                  ) : (
                                    <Download className="size-3" aria-hidden="true" />
                                  )}
                                  Install
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-[0.68rem] text-faint">
                                  <XCircle className="size-3" aria-hidden="true" />
                                  Not installable here
                                </span>
                              )}
                              {plugin.webManifestUrl && (
                                <a
                                  href={plugin.webManifestUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="grid size-7 place-items-center rounded-md text-faint transition-colors hover:bg-white/[0.05] hover:text-text"
                                  aria-label="Open plugin manifest"
                                >
                                  <ExternalLink className="size-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {filteredCatalog.length > EXTENSION_PAGE_SIZE && (
                  <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted">
                    <span className="font-mono">
                      Page {catalogPageSafe + 1} of {catalogPageCount}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogPage(Math.max(0, catalogPageSafe - 1));
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        disabled={catalogPageSafe === 0}
                        className="btn-glass h-9 px-3.5 text-xs"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogPage(Math.min(catalogPageCount - 1, catalogPageSafe + 1));
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        disabled={catalogPageSafe >= catalogPageCount - 1}
                        className="btn-glass h-9 px-3.5 text-xs"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="mt-4 rounded-xl border border-line bg-surface p-8 text-center">
                <Puzzle className="mx-auto size-6 text-faint" aria-hidden="true" />
                <p className="mt-3 text-sm text-text">
                  {catalogPlugins.length === 0
                    ? "Community directory imported"
                    : "No extensions match this filter"}
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted">
                  {catalogPlugins.length === 0
                    ? "Cloud Peek is syncing every repository in the background. Extensions appear here automatically as each catalogue arrives."
                    : "Try a different search or filter."}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "repositories" && (
        <div className="mt-6 space-y-4">
          <form
            onSubmit={addRepository}
            className="glass-card flex flex-col gap-3 p-4 md:flex-row md:items-center"
          >
            <div className="flex-1">
              <label htmlFor="repo-url" className="text-sm font-medium text-text">
                Add a CloudStream-format repository
              </label>
              <p className="mt-1 text-xs leading-5 text-muted">
                Paste an HTTPS repository.json URL, or use a CloudStream Pro short code such as{" "}
                <code className="text-text">864</code>,{" "}
                <code className="text-text">phisher</code>, <code className="text-text">mega</code>,{" "}
                <code className="text-text">csx</code>, <code className="text-text">french</code> or{" "}
                <code className="text-text">italian</code>. Android extensions are catalogued but
                never downloaded.
              </p>
            </div>
            <div className="flex w-full gap-2 md:max-w-md">
              <input
                id="repo-url"
                type="text"
                value={repoInput}
                onChange={(event) => setRepoInput(event.target.value)}
                placeholder="https://example.com/repository.json or 864"
                className={`${INPUT_CLASS} min-w-0 flex-1`}
              />
              <button
                type="submit"
                disabled={busy === "add-repository" || !repoInput.trim()}
                className="btn-primary h-10 shrink-0 px-4 text-sm"
              >
                {busy === "add-repository" ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <Plus className="size-3.5" aria-hidden="true" />
                )}
                Add
              </button>
            </div>
          </form>

          <div className="glass-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text">Community repository directory</p>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
                  Popular public CloudStream repositories. Add one to catalogue its extensions;
                  browser-compatible web plugins become installable automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void addAllDirectoryRepositories()}
                disabled={busy === "add-all-directory" || allDirectoryAdded}
                className="btn-glass h-8 shrink-0 px-3 text-xs"
              >
                {busy === "add-all-directory" ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <Download className="size-3.5" aria-hidden="true" />
                )}
                Add all
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/25 bg-accent/[0.05] px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">
                  XKiLLER&apos;s CloudStream Pro bundle
                </p>
                <p className="mt-0.5 text-xs leading-5 text-muted">
                  CloudStream Pro seeds these six repositories on a fresh Android install. They run
                  Android <code className="text-text">.cs3</code> plugins, so Cloud Peek
                  catalogues them without executing them.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void addCloudStreamProDefaults()}
                disabled={busy === "add-pro-defaults" || proDefaultsAdded}
                className="btn-primary h-8 shrink-0 px-3 text-xs"
              >
                {busy === "add-pro-defaults" ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                )}
                Add 6 defaults
              </button>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {SUGGESTED_REPOSITORIES.map((entry) => {
                const added = addedRepositoryUrls.has(entry.url.toLowerCase());
                const adding = busy === `add-directory-${entry.url}`;
                return (
                  <div
                    key={entry.url}
                    className="flex items-start gap-3 rounded-lg border border-line bg-bg p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-medium text-text">{entry.name}</p>
                        {entry.proDefault && (
                          <span className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[0.64rem] text-accent">
                            Pro default
                          </span>
                        )}
                        <span className="rounded border border-line px-1.5 py-0.5 text-[0.64rem] text-muted">
                          {entry.language}
                        </span>
                        <span className="rounded border border-line px-1.5 py-0.5 text-[0.64rem] text-muted">
                          {entry.pluginCount} plugins
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted">{entry.description}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={added ? `${entry.name} added` : `Add ${entry.name}`}
                      onClick={() => void addDirectoryRepository(entry)}
                      disabled={
                        added || adding || busy === "add-all-directory" || busy === "add-pro-defaults"
                      }
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-60",
                        added
                          ? "border-accent/40 bg-accent/10 text-accent"
                          : "border-line-strong text-muted hover:text-text",
                      )}
                    >
                      {adding ? (
                        <LoaderCircle className="size-3 spinner" aria-hidden="true" />
                      ) : added ? (
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                      ) : (
                        <Plus className="size-3" aria-hidden="true" />
                      )}
                      {added ? "Added" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="glass-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-text">Community repositories</p>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
                  {repositories.length} repositories imported from the official CloudStream
                  index plus the curated bundle. Every catalogue is synced in the background, and
                  browser-compatible plugins are installed automatically.
                </p>
                {communitySync && (
                  <p className="mt-1.5 font-mono text-[0.68rem] text-faint">
                    {communitySync.running
                      ? `Syncing ${communitySync.done}/${communitySync.total} repositories…`
                      : `Last sync: ${communitySync.done}/${communitySync.total} repositories · ${communitySync.failed} failed · ${communitySync.installed} plugins installed`}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void syncAllRepositories()}
                disabled={busy === "sync-all" || communitySync?.running}
                className="btn-glass h-8 shrink-0 px-3 text-xs"
              >
                {busy === "sync-all" || communitySync?.running ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                Sync all
              </button>
            </div>
            <label className="relative mt-3 block">
              <span className="sr-only">Search repositories</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint"
                aria-hidden="true"
              />
              <input
                type="search"
                value={repoQuery}
                onChange={(event) => {
                  setRepoQuery(event.target.value);
                  setRepoPage(0);
                }}
                placeholder="Search repositories by name or URL"
                className={SEARCH_INPUT_CLASS}
              />
            </label>
          </div>

          <div className="space-y-2">
            {repositoryPageItems.map((repository) => (
              <div
                key={repository.id}
                className="glass-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-text">
                    {repository.catalog?.repositoryName ?? repository.name ?? "Unnamed repository"}
                  </p>
                  <p className="mt-1 truncate font-mono text-[0.68rem] text-faint">
                    {repository.url}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Last synced {formatDate(repository.lastSyncedAt)}
                    {repository.catalog
                      ? ` · ${repository.catalog.plugins.length} plugins`
                      : " · not synced"}
                  </p>
                  {repository.syncError && (
                    <p className="mt-1 text-xs text-warn">{repository.syncError}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void syncRepository(repository)}
                    disabled={busy === `sync-${repository.id}`}
                    className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:border-line-strong hover:text-text disabled:opacity-50"
                    aria-label="Sync repository"
                  >
                    {busy === `sync-${repository.id}` ? (
                      <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyUrl(repository.url)}
                    className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:border-line-strong hover:text-text"
                    aria-label="Copy repository URL"
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                  </button>
                  {repository.url !== "/repo/repository.json" && (
                    <button
                      type="button"
                      onClick={() => void removeRepository(repository)}
                      disabled={busy === `delete-${repository.id}`}
                      className="grid size-8 place-items-center rounded-lg border border-line text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50"
                      aria-label="Remove repository"
                    >
                      {busy === `delete-${repository.id}` ? (
                        <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                      ) : (
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {repositoryPageCount > 1 && (
            <div className="flex items-center justify-between gap-3 text-xs text-muted">
              <span className="font-mono">
                Page {repositoryPageSafe + 1} of {repositoryPageCount} ·{" "}
                {filteredRepositories.length} matching repositories
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRepoPage(Math.max(0, repositoryPageSafe - 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  disabled={repositoryPageSafe === 0}
                  className="btn-glass h-9 px-3.5 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRepoPage(Math.min(repositoryPageCount - 1, repositoryPageSafe + 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  disabled={repositoryPageSafe >= repositoryPageCount - 1}
                  className="btn-glass h-9 px-3.5 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          {filteredRepositories.length === 0 && (
            <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
              No repositories match that search.
            </p>
          )}

          <div className="rounded-xl border border-sky/20 bg-sky/[0.04] p-4">
            <p className="text-sm font-medium text-sky">How repository compatibility works</p>
            <p className="mt-1.5 text-xs leading-6 text-muted">
              CloudStream repositories publish a <code className="text-text">plugins.json</code>{" "}
              list. Entries point at JVM <code className="text-text">.cs3</code> artifacts that
              depend on Android and DEX loading, so they cannot execute in a Windows browser.
              Cloud Peek accepts the same repository format for discovery, and installs only entries
              that point to a <code className="text-text">.webplugin.json</code> manifest
              through <code className="text-text">webUrl</code>. A repository author can publish
              both side by side.
            </p>
          </div>
        </div>
      )}

      <div className="mt-12 flex items-center gap-2 border-t border-line-soft pt-5 text-xs text-faint">
        <PackageCheck className="size-3.5" aria-hidden="true" />
        Plugin code runs in an isolated VM with a 20 second execution budget and declared domain
        allowlists.
      </div>
    </div>
  );
}

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m10 9 5 3-5 3V9Z" fill="currentColor" stroke="none" />
    </svg>
  );
}
