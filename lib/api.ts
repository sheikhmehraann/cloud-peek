import "server-only";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { AppError, errorMessage } from "@/lib/errors";
import { getAdminToken } from "@/lib/config";
import { z } from "zod";

export function jsonResponse<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
    },
  });
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return jsonResponse({ error: error.message, code: error.code }, error.status);
  }
  if (error instanceof z.ZodError) {
    return jsonResponse(
      {
        error: error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
          .join("; "),
        code: "invalid_request",
      },
      400,
    );
  }
  console.error("[cloud-peek] unhandled API error:", error);
  return jsonResponse(
    { error: errorMessage(error) || "Internal server error", code: "internal_error" },
    500,
  );
}

export async function parseJson(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new AppError("Expected a JSON request body", 415, "unsupported_media_type");
  }
  try {
    return await request.json();
  } catch {
    throw new AppError("Request body is not valid JSON", 400, "invalid_json");
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new AppError("Invalid request origin", 403, "invalid_origin");
  }

  // The URL Next.js reconstructs may use the internal bind host (for example
  // `localhost`), while the browser sends the address it navigated to. Both
  // the Host header and the proxy-supplied forwarded host are authoritative
  // for the request's public origin.
  const allowed = new Set<string>([new URL(request.url).host.toLowerCase()]);
  const host = request.headers.get("host")?.split(",")[0]?.trim().toLowerCase();
  if (host) allowed.add(host);
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedHost) allowed.add(forwardedHost);

  if (!allowed.has(originHost)) {
    throw new AppError("Cross-origin request rejected", 403, "invalid_origin");
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function adminProtectionEnabled(): boolean {
  return getAdminToken().length > 0;
}

export function requireAdmin(request: Request): void {
  const expected = getAdminToken();
  if (!expected) return;
  const provided = request.headers.get("x-admin-token") ?? "";
  if (!provided || !safeEqual(provided, expected)) {
    throw new AppError(
      "Admin token required. Set the x-admin-token header from Settings.",
      401,
      "admin_required",
    );
  }
}

export function requestOrigin(request: Request): string {
  return new URL(request.url).origin;
}

export async function route(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handler();
  } catch (error) {
    return errorResponse(error);
  }
}
