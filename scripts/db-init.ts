import "dotenv/config";
import { getDb, closeDb } from "../lib/db/index";

async function main() {
  const db = await getDb();
  const tables = await db.all<{ name: string }>(
    db.dialect === "sqlite"
      ? "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      : "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  console.log(`Database: ${db.dialect}`);
  console.log(`Tables: ${tables.map((entry) => entry.name).join(", ")}`);
  const repositories = await db.get<{ count: number | string }>(
    "SELECT COUNT(*) AS count FROM repositories",
  );
  console.log(`Repositories: ${repositories?.count ?? 0}`);
  await closeDb();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
