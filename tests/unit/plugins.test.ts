import { describe, expect, it } from "vitest";
import {
  classifyCloudstreamPlugin,
  normalizeRepositoryUrl,
  cloudstreamRepositorySchema,
  cloudstreamPluginListSchema,
  formatZodError,
  webPluginManifestSchema,
} from "@/lib/plugins/schema";

describe("CloudStream repository compatibility", () => {
  it("classifies a .cs3 Android extension as incompatible", () => {
    const plugin = classifyCloudstreamPlugin(
      {
        name: "Android Provider",
        internalName: "AndroidProvider",
        url: "https://example.com/provider.cs3",
        tvTypes: ["TvSeries", "Movie"],
      },
      "https://example.com/plugins.json",
      "https://example.com/repository.json",
    );
    expect(plugin.compatible).toBe(false);
    expect(plugin.incompatibilityReason).toMatch(/Android/);
    expect(plugin.types).toEqual(["movie", "series"]);
  });

  it("accepts a webUrl pointing to a .webplugin.json manifest", () => {
    const plugin = classifyCloudstreamPlugin(
      {
        name: "Web Provider",
        internalName: "WebProvider",
        url: "https://example.com/provider.cs3",
        webUrl: "https://example.com/provider.webplugin.json",
        tvTypes: ["Movie"],
        status: 1,
      },
      "https://example.com/plugins.json",
      "https://example.com/repository.json",
    );
    expect(plugin.compatible).toBe(true);
    expect(plugin.webManifestUrl).toBe("https://example.com/provider.webplugin.json");
    expect(plugin.status).toBe("ok");
  });

  it("validates a repository manifest", () => {
    const result = cloudstreamRepositorySchema.safeParse({
      name: "Test",
      description: "Desc",
      manifestVersion: 1,
      pluginLists: ["/repo/plugins.json"],
    });
    expect(result.success).toBe(true);
  });

  it("parses a plugin list", () => {
    const result = cloudstreamPluginListSchema.safeParse([
      { name: "A", url: "https://example.com/a.cs3" },
    ]);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data[0].url).toBe("https://example.com/a.cs3");
    }
  });

  it("rejects manifests with a missing entry or invalid id", () => {
    const missing = webPluginManifestSchema.safeParse({
      id: "bad id!",
      name: "Test",
      version: "1",
      apiVersion: 1,
      types: ["movie"],
      domains: ["example.com"],
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(formatZodError(missing.error)).toMatch(/id|entry/);
    }
  });

  it("validates web manifest URLs", () => {
    expect(normalizeRepositoryUrl(" /repo/repository.json ")).toBe("/repo/repository.json");
    expect(() => normalizeRepositoryUrl("/repo/other.json")).toThrow();
    expect(() => normalizeRepositoryUrl("ftp://example.com/repo.json")).toThrow();
    expect(normalizeRepositoryUrl("https://example.com/repository.json#section")).toBe(
      "https://example.com/repository.json",
    );
  });

  it("resolves CloudStream Pro repository short codes", () => {
    expect(normalizeRepositoryUrl("864")).toBe(
      "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/repo.json",
    );
    expect(normalizeRepositoryUrl("Phisher")).toBe(normalizeRepositoryUrl("864"));
    expect(normalizeRepositoryUrl("MEGA")).toContain("self-similarity/MegaRepo");
    expect(normalizeRepositoryUrl("aniyomi")).toContain("AniyomiCompatExtension");
    expect(normalizeRepositoryUrl("csx")).toContain("SaurabhKaperwan/CSX");
    expect(normalizeRepositoryUrl("french")).toContain("cloudstream-frenchrepo");
    expect(normalizeRepositoryUrl("italian")).toContain("ItalianProvider");
    expect(() => normalizeRepositoryUrl("not-a-real-code")).toThrow();
  });
});
