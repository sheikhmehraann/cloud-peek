import { getDb } from "@/lib/db";
import { getAppVersion, getDatabaseUrl } from "@/lib/config";
import { adminProtectionEnabled } from "@/lib/api";
import { jsonResponse } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const startedAt = Date.now();

export async function GET() {
  try {
    const db = await getDb();
    const check = await db.get<{ ok: number }>("SELECT 1 AS ok");
    if (!check) throw new Error("Database check failed");
    return jsonResponse({
      status: "ok",
      version: getAppVersion(),
      database: db.dialect,
      configuredDatabase: getDatabaseUrl() ? "DATABASE_URL" : "local",
      adminProtected: adminProtectionEnabled(),
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[cloud-peek] health check failed:", error);
    return jsonResponse(
      {
        status: "error",
        database: "unavailable",
        message: "Database health check failed",
      },
      503,
    );
  }
}
