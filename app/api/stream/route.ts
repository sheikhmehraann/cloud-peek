import { handleStreamProxy } from "@/lib/media/proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return handleStreamProxy(request, token);
}

export async function HEAD(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return handleStreamProxy(request, token);
}
