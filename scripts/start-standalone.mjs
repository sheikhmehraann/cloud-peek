/**
 * Starts the Next.js standalone server after copying the static assets that
 * `next build` does not include in `.next/standalone` automatically.
 *
 * Used by Playwright (E2E) and the container image.
 */
import { cpSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";

const root = process.cwd();
const standalone = ".next/standalone";

if (!existsSync(`${standalone}/server.js`)) {
  console.error(
    `[start-standalone] ${standalone}/server.js is missing. Run "npm run build" first.`,
  );
  process.exit(1);
}

if (existsSync("public")) {
  cpSync("public", `${standalone}/public`, { recursive: true });
}
if (existsSync(".next/static")) {
  cpSync(".next/static", `${standalone}/.next/static`, { recursive: true });
}

const port = process.env.PORT ?? "3000";
const hostname = process.env.HOSTNAME ?? "0.0.0.0";

console.log(`[start-standalone] listening on http://${hostname}:${port}`);

const child = spawn(process.execPath, [`${standalone}/server.js`], {
  stdio: "inherit",
  env: { ...process.env, PORT: port, HOSTNAME: hostname },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
