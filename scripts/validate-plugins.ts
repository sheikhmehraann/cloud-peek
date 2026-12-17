import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { compilePlugin } from "../lib/plugins/sandbox";
import {
  cloudstreamPluginListSchema,
  cloudstreamRepositorySchema,
  formatZodError,
  webPluginManifestSchema,
} from "../lib/plugins/schema";

const root = process.cwd();
const publicRoot = path.join(root, "public");

async function readJson(relativePath: string): Promise<unknown> {
  const file = path.join(publicRoot, relativePath.replace(/^\//, ""));
  const text = await readFile(file, "utf8");
  return JSON.parse(text) as unknown;
}

async function main() {
  const repository = cloudstreamRepositorySchema.parse(
    await readJson("/repo/repository.json"),
  );
  console.log(`OK repository.json: ${repository.name}`);

  let listCount = 0;
  let compatibleCount = 0;

  for (const listUrl of repository.pluginLists) {
    if (!listUrl.startsWith("/")) {
      console.log(`skip remote plugin list ${listUrl}`);
      continue;
    }
    const list = cloudstreamPluginListSchema.parse(await readJson(listUrl));
    listCount += list.length;
    console.log(`OK ${listUrl}: ${list.length} entries`);

    for (const entry of list) {
      const manifestUrl = entry.webUrl ?? (entry.url?.endsWith(".webplugin.json") ? entry.url : undefined);
      if (!manifestUrl) {
        console.log(`  PASS ${entry.name}: no web plugin manifest (Android-only)`);
        continue;
      }
      if (!manifestUrl.startsWith("/")) {
        console.log(`  skip ${entry.name}: remote manifest, skipped by offline validator`);
        continue;
      }

      const manifest = webPluginManifestSchema.parse(await readJson(manifestUrl));
      const entryPath = path.posix.join(path.posix.dirname(manifestUrl), manifest.entry);
      const entryFile = path.join(publicRoot, entryPath.replace(/^\//, ""));
      const code = await readFile(entryFile, "utf8");
      compilePlugin(code, manifest);
      compatibleCount++;
      console.log(
        `  OK ${manifest.name} v${manifest.version}: manifest valid, sandbox compiled (${Buffer.byteLength(code)} bytes)`,
      );
    }
  }

  console.log(
    `\nSummary: ${listCount} catalog entries, ${compatibleCount} web plugin(s) compiled successfully.`,
  );
}

main().catch((error) => {
  if (error && typeof error === "object" && "issues" in error) {
    console.error("Schema error:", formatZodError(error as never));
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
