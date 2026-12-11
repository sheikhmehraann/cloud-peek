import vm from "node:vm";
import { load } from "cheerio";
import { safeFetch } from "@/lib/net/ssrf";
import { hostMatchesAllowlist } from "@/lib/net/ssrf";
import type { WebPluginManifest } from "@/lib/plugins/schema";
import { withTimeout } from "@/lib/async";

const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

export interface PluginModule {
  getHome?: (...args: unknown[]) => unknown;
  search?: (...args: unknown[]) => unknown;
  getDetails?: (...args: unknown[]) => unknown;
  getStreams?: (...args: unknown[]) => unknown;
}

function pluginConsole(id: string) {
  const emit = (level: "log" | "warn" | "error") =>
    (...args: unknown[]) => {
      const text = args
        .map((value) => {
          if (typeof value === "string") return value;
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        })
        .join(" ")
        .slice(0, 2000);
      console[level](`[plugin:${id}] ${text}`);
    };
  return { log: emit("log"), info: emit("log"), warn: emit("warn"), error: emit("error") };
}

function validatePluginUrl(raw: string, domains: string[]): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Plugin requested an invalid URL");
  }
  if (url.protocol !== "https:") {
    throw new Error("Web plugins may only make HTTPS requests");
  }
  if (url.username || url.password) {
    throw new Error("Credentials in plugin URLs are not allowed");
  }
  if (!hostMatchesAllowlist(url.hostname, domains)) {
    throw new Error(`Domain ${url.hostname} is not in this plugin's allowed domains`);
  }
  return url;
}

function normaliseHeaders(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (Object.keys(headers).length >= 20) break;
    if (typeof value !== "string") continue;
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(key)) continue;
    headers[key] = value.slice(0, 2000);
  }
  return headers;
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const lengthHeader = Number(response.headers.get("content-length"));
  if (Number.isFinite(lengthHeader) && lengthHeader > maxBytes) {
    await response.body?.cancel();
    throw new Error("Plugin response was too large");
  }
  const body = response.body;
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Plugin response was too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

async function pluginHttpRequest(
  urlRaw: string,
  domains: string[],
  options: {
    method?: "GET" | "POST" | "HEAD";
    headers?: unknown;
    body?: unknown;
  } = {},
) {
  const url = validatePluginUrl(urlRaw, domains);
  const method = options.method ?? "GET";
  const headers = normaliseHeaders(options.headers);
  let body: string | undefined;
  if (options.body !== undefined) {
    if (method !== "POST") throw new Error("Request body is only supported for POST");
    if (typeof options.body === "string") {
      body = options.body;
    } else {
      body = JSON.stringify(options.body);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
        headers["content-type"] = "application/json";
      }
    }
    if (Buffer.byteLength(body, "utf8") > 128 * 1024) {
      throw new Error("Plugin POST body is too large");
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const { response, finalUrl } = await safeFetch(
      url,
      { method, headers, body, signal: controller.signal },
      { allowlist: domains, maxRedirects: 3 },
    );
    const text = method === "HEAD" ? "" : await readLimitedText(response, MAX_RESPONSE_BYTES);
    return {
      status: response.status,
      ok: response.ok,
      url: finalUrl.toString(),
      contentType: response.headers.get("content-type") ?? "",
      body: text,
    };
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Plugin HTTP request timed out");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function safeHtml(html: unknown): string {
  if (typeof html !== "string") throw new Error("Expected an HTML string");
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) {
    throw new Error("HTML document is too large to parse");
  }
  return html;
}

function createPluginContext(manifest: WebPluginManifest) {
  const domains = manifest.domains;
  return {
    http: {
      async get(url: string, headers?: unknown) {
        return pluginHttpRequest(url, domains, { method: "GET", headers });
      },
      async post(url: string, body?: unknown, headers?: unknown) {
        return pluginHttpRequest(url, domains, { method: "POST", headers, body });
      },
      async json(url: string, headers?: unknown) {
        const result = await pluginHttpRequest(url, domains, { method: "GET", headers });
        try {
          return { ...result, data: JSON.parse(result.body) };
        } catch {
          throw new Error("Response was not valid JSON");
        }
      },
    },
    html: {
      select(html: string, selector: string) {
        const document = load(safeHtml(html));
        if (typeof selector !== "string" || selector.length > 500) {
          throw new Error("Invalid selector");
        }
        return document(selector)
          .slice(0, 300)
          .toArray()
          .map((element) => {
            const node = document(element);
            const attrs: Record<string, string> = {};
            const rawAttribs =
              "attribs" in element && element.attribs && typeof element.attribs === "object"
                ? (element.attribs as Record<string, unknown>)
                : {};
            for (const [key, value] of Object.entries(rawAttribs)) {
              attrs[key] = String(value);
            }
            return {
              text: node.text().replace(/\s+/g, " ").trim(),
              html: node.html() ?? "",
              attrs,
            };
          });
      },
      text(html: string, selector: string) {
        const document = load(safeHtml(html));
        return document(selector).first().text().replace(/\s+/g, " ").trim();
      },
      attr(html: string, selector: string, attribute: string) {
        const document = load(safeHtml(html));
        return document(selector).first().attr(attribute) ?? null;
      },
      strip(html: string) {
        return load(safeHtml(html)).text().replace(/\s+/g, " ").trim();
      },
    },
    util: {
      resolveUrl(base: string, relative: string) {
        return new URL(relative, base).toString();
      },
      base64Encode(value: string) {
        return Buffer.from(String(value), "utf8").toString("base64");
      },
      base64Decode(value: string) {
        return Buffer.from(String(value), "base64").toString("utf8");
      },
      decodeURIComponent(value: string) {
        try {
          return decodeURIComponent(value);
        } catch {
          return value;
        }
      },
    },
    plugin: {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
    },
  };
}

export interface CompiledPlugin {
  id: string;
  manifest: WebPluginManifest;
  module: PluginModule;
  context: ReturnType<typeof createPluginContext>;
}

export function compilePlugin(code: string, manifest: WebPluginManifest): CompiledPlugin {
  if (Buffer.byteLength(code, "utf8") > 1_500_000) {
    throw new Error("Plugin code exceeds the 1.5 MB limit");
  }

  const moduleObject = { exports: {} as PluginModule };
  const sandbox: Record<string, unknown> = {
    module: moduleObject,
    exports: moduleObject.exports,
    console: pluginConsole(manifest.id),
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
  };

  const context = vm.createContext(sandbox, {
    name: `cloud-peek-plugin:${manifest.id}`,
    codeGeneration: { strings: false, wasm: false },
  });

  const script = new vm.Script(code, {
    filename: `plugin-${manifest.id}.js`,
  });
  script.runInContext(context, { timeout: 2500 });

  const exported = (moduleObject.exports ?? {}) as PluginModule;
  if (!exported || typeof exported !== "object") {
    throw new Error("Plugin must assign an object to module.exports");
  }
  const allowedMethods = ["getHome", "search", "getDetails", "getStreams"] as const;
  for (const method of allowedMethods) {
    if (exported[method] !== undefined && typeof exported[method] !== "function") {
      throw new Error(`module.exports.${method} must be a function`);
    }
  }
  for (const required of ["search", "getDetails", "getStreams"] as const) {
    if (typeof exported[required] !== "function") {
      throw new Error(`Plugin is missing required method: ${required}`);
    }
  }

  return {
    id: manifest.id,
    manifest,
    module: exported,
    context: createPluginContext(manifest),
  };
}

export async function callPlugin<T>(
  plugin: CompiledPlugin,
  method: "getHome" | "search" | "getDetails" | "getStreams",
  args: unknown[],
  timeoutMs = 20_000,
): Promise<T> {
  const fn = plugin.module[method];
  if (typeof fn !== "function") {
    throw new Error(`Plugin does not implement ${method}`);
  }
  const context = {
    ...plugin.context,
    log: pluginConsole(plugin.manifest.id).log,
  };
  try {
    const result = fn(...args, context);
    return (await withTimeout(Promise.resolve(result), timeoutMs, `Plugin ${method}`)) as T;
  } catch (error) {
    if (error instanceof Error && error.message.includes("timed out")) throw error;
    throw new Error(
      `Plugin ${plugin.manifest.name} failed during ${method}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
