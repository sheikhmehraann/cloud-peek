"use client";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = "internal_error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = "cloudpeek.adminToken";

export function getAdminToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAdminToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new Event("cloudpeek-admin-token"));
  } catch {
    // Local storage may be unavailable in private mode.
  }
}

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function api<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { timeoutMs = 45_000, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const requestHeaders = new Headers(headers);
  const token = getAdminToken();
  if (token) requestHeaders.set("x-admin-token", token);
  if (rest.body && !requestHeaders.has("content-type")) {
    requestHeaders.set("content-type", "application/json");
  }

  try {
    const response = await fetch(path, {
      ...rest,
      headers: requestHeaders,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type") ?? "";
    const payload = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : null;

    if (!response.ok) {
      const message =
        payload && typeof payload.error === "string"
          ? payload.error
          : `Request failed with HTTP ${response.status}`;
      const code =
        payload && typeof payload.code === "string" ? payload.code : "request_failed";
      throw new ApiError(message, response.status, code);
    }
    return payload as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) {
      throw new ApiError("The request timed out. Try again.", 408, "timeout");
    }
    throw new ApiError(
      error instanceof Error ? error.message : "Network request failed",
      0,
      "network_error",
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}
