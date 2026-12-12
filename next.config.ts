import { hostname, networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Next.js 16 blocks dev assets/HMR when the page is opened from an origin
// other than the one the dev server advertises. Without this, opening the
// site via 127.0.0.1 or the LAN address leaves React unhydrated on skeletons.
// Production builds do not use these origins.
function developmentOrigins(): string[] {
  if (process.env.NODE_ENV === "production") return [];
  const origins = new Set<string>(["localhost", "127.0.0.1", hostname()]);
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) origins.add(address.address);
    }
  }
  return [...origins];
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  // Runtime data (SQLite, logs, leftover caches) must never be traced into the
  // standalone bundle; tracing a multi-gigabyte sparse torrent file used to
  // crash the production build.
  outputFileTracingExcludes: {
    "*": [".data/**", "test-results/**", "playwright-report/**"],
  },
  serverExternalPackages: ["pg", "torrent-stream", "ffmpeg-static"],
  allowedDevOrigins: developmentOrigins(),
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
