// Applica le migrazioni in produzione in modo robusto:
//  1) libera eventuali lock di migrazione Prisma rimasti appesi (connessioni del pooler Neon mai chiuse),
//  2) esegue `prisma migrate deploy` sulla connessione diretta.
import pg from "pg";
import { execSync } from "node:child_process";

const PRISMA_ADVISORY_LOCK = 72707369;
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL mancante");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 15000 });
try {
  await client.connect();
  const { rows } = await client.query(
    "SELECT l.pid, a.state, a.application_name, now() - a.backend_start AS age FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'advisory' AND l.objid = $1 AND l.pid <> pg_backend_pid()",
    [PRISMA_ADVISORY_LOCK],
  );
  for (const r of rows) {
    console.log(`Lock migrazioni appeso (pid ${r.pid}, ${r.state}, ${r.application_name || "-"}, età ${String(r.age).split(".")[0]}): lo chiudo.`);
    await client.query("SELECT pg_terminate_backend($1)", [r.pid]);
  }
  if (!rows.length) console.log("Nessun lock di migrazione appeso.");
} catch (e) {
  console.warn("Controllo lock migrazioni saltato:", e.message);
} finally {
  await client.end().catch(() => {});
}

execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
