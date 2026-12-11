/**
 * One-command local launcher.
 *
 * - creates `.env` from `.env.example` when missing
 * - fills in a stable SESSION_SECRET when it is empty
 * - builds the production bundle when it is missing (or with --build)
 * - starts the standalone server and waits until /api/health responds
 * - opens the browser by default on a local interactive run
 *
 * Usage: npm run start:local [-- --build] [-- --port 3000]
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { config as loadEnvFile } from "dotenv";

const args = process.argv.slice(2);
const forceBuild = args.includes("--build");
const portIndex = args.indexOf("--port");
const port = String(
  portIndex >= 0 && args[portIndex + 1] ? args[portIndex + 1] : process.env.PORT ?? "3000",
);
const hostname = process.env.HOSTNAME ?? "0.0.0.0";
const siteUrl = `http://localhost:${port}`;

function secret() {
  return randomBytes(48).toString("base64url");
}

function ensureEnv() {
  if (!existsSync(".env")) {
    if (!existsSync(".env.example")) {
      console.error("[start-local] .env.example is missing; run this from the repository root.");
      process.exit(1);
    }
    copyFileSync(".env.example", ".env");
    console.log("[start-local] created .env from .env.example");
  }

  let text = readFileSync(".env", "utf8");
  const match = text.match(/^SESSION_SECRET=(.*)$/m);
  const current = match ? match[1].trim().replace(/^["']|["']$/g, "") : "";
  if (!current) {
    const value = secret();
    text = match
      ? text.replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET="${value}"`)
      : `${text.trimEnd()}\nSESSION_SECRET="${value}"\n`;
    writeFileSync(".env", text);
    console.log("[start-local] generated a stable SESSION_SECRET in .env");
  }
}

function buildIfNeeded() {
  if (!forceBuild && existsSync(".next/standalone/server.js")) return;
  console.log("[start-local] building the production app (first run can take a minute)...");
  const result = spawnSync("npm", ["run", "build"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    console.error("[start-local] build failed");
    process.exit(result.status ?? 1);
  }
}

async function waitForHealth(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${siteUrl}/api/health`, {
        signal: AbortSignal.timeout(3000),
      });
      if (response.ok) return true;
    } catch {
      // server is still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function openBrowser(url) {
  if (process.env.OPEN_BROWSER === "0" || !process.stdout.isTTY) return;
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {
    // opening the browser is best-effort
  }
}

ensureEnv();
loadEnvFile({ quiet: true });
buildIfNeeded();

const env = { ...process.env, PORT: port, HOSTNAME: hostname, NODE_ENV: "production" };
const server = spawn(process.execPath, ["scripts/start-standalone.mjs"], {
  stdio: "inherit",
  env,
});

const stop = () => {
  if (!server.killed) server.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));

const healthy = await waitForHealth();
if (!healthy) {
  console.error(`[start-local] server did not answer on ${siteUrl}`);
  server.kill();
  process.exit(1);
}

console.log("");
console.log(`  Cloud Peek is running:  ${siteUrl}`);
console.log("  Press Ctrl+C to stop.");
console.log("");
openBrowser(siteUrl);

// Keep the process alive while the child runs.
const keepAlive = createInterface({ input: process.stdin, output: process.stdout });
keepAlive.on("SIGINT", stop);
