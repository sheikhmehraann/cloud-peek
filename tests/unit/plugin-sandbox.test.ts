import { describe, expect, it } from "vitest";
import { compilePlugin, callPlugin } from "@/lib/plugins/sandbox";
import { webPluginManifestSchema } from "@/lib/plugins/schema";

const manifest = webPluginManifestSchema.parse({
  id: "test-plugin",
  name: "Test Plugin",
  version: "1.0.0",
  apiVersion: 1,
  types: ["movie"],
  entry: "test.js",
  domains: ["archive.org"],
});

const code = `
module.exports = {
  async search(query, page) {
    return {
      items: [{ id: "item-1", title: "Result for " + query, type: "movie", year: 1950 }],
      hasNext: false
    };
  },
  async getDetails(id) {
    return {
      id, title: "Detail " + id, type: "movie",
      description: "A description",
      data: JSON.stringify({ sources: [{ url: "https://archive.org/download/x/y.mp4", quality: "720p" }] })
    };
  },
  async getStreams(ref) {
    const parsed = JSON.parse(ref);
    return { sources: parsed.sources, subtitles: [] };
  }
};
`;

describe("plugin sandbox", () => {
  it("compiles and runs a valid plugin", async () => {
    const plugin = compilePlugin(code, manifest);
    const result = await callPlugin<{ items: Array<{ title: string }> }>(plugin, "search", [
      "noir",
      1,
    ]);
    expect(result.items[0].title).toBe("Result for noir");
  });

  it("does not expose Node globals", async () => {
    const probing = `
      module.exports = {
        search() {
          return { items: [{
            id: typeof process === "undefined" && typeof require === "undefined" ? "safe" : "leaked",
            title: typeof process, type: "movie"
          }], hasNext: false };
        },
        getDetails() { return { title: "x", type: "movie" }; },
        getStreams() { return { sources: [{ url: "https://archive.org/x.mp4" }] }; }
      };
    `;
    const plugin = compilePlugin(probing, manifest);
    const result = await callPlugin<{ items: Array<{ id: string; title: string }> }>(
      plugin,
      "search",
      ["x", 1],
    );
    expect(result.items[0].id).toBe("safe");
    expect(result.items[0].title).toBe("undefined");
  });

  it("requires search, getDetails and getStreams", () => {
    expect(() => compilePlugin("module.exports = { search() {} }", manifest)).toThrow(
      /getDetails/,
    );
  });

  it("rejects HTTP requests outside the allowlist before fetching", async () => {
    const plugin = compilePlugin(code, manifest);
    await expect(plugin.context.http.get("https://evil.example/x")).rejects.toThrow(
      /allowed domains/,
    );
  });

  it("rejects non-HTTPS plugin requests", async () => {
    const plugin = compilePlugin(code, manifest);
    await expect(plugin.context.http.get("http://archive.org/x")).rejects.toThrow(/HTTPS/);
  });

  it("provides a Cheerio-backed HTML helper", () => {
    const plugin = compilePlugin(code, manifest);
    const rows = plugin.context.html.select(
      '<div><a href="/one" data-id="1">One</a><a href="/two">Two</a></div>',
      "a",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].text).toBe("One");
    expect(rows[0].attrs.href).toBe("/one");
    expect(plugin.context.html.text("<p>Hello <b>world</b></p>", "p")).toBe("Hello world");
  });

  it("returns copies of plugin errors with context", async () => {
    const failing = `
      module.exports = {
        search() { throw new Error("upstream exploded"); },
        getDetails() { return { title: "x", type: "movie" }; },
        getStreams() { return { sources: [] }; }
      };
    `;
    const plugin = compilePlugin(failing, manifest);
    await expect(callPlugin(plugin, "search", ["x", 1])).rejects.toThrow(/upstream exploded/);
  });
});
