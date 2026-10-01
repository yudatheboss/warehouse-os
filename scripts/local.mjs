/**
 * A copy of Warehouse OS that runs only on this computer, for trying things
 * without touching the real data. `npm run local`.
 *
 * The database is PGlite (Postgres compiled to run inside Node), kept in the
 * local-test/ folder, so there is nothing else to install. Uploaded files go to
 * local-test/uploads. The app never sees the real database's address, so it
 * cannot reach it. `npm run local -- --fresh` starts again from empty.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const root = resolve(import.meta.dirname, "..");
const dir = resolve(root, "local-test");
const DB_PORT = 54329;
const APP_PORT = Number(process.env.PORT) || 3000;

if (process.argv.includes("--fresh") && existsSync(dir)) {
  rmSync(dir, { recursive: true, force: true });
  console.log("Started again from empty.");
}
mkdirSync(resolve(dir, "uploads"), { recursive: true });

const db = await PGlite.create(resolve(dir, "db"));
const server = new PGLiteSocketServer({ db, port: DB_PORT, host: "127.0.0.1" });
await server.start();

const url = `http://localhost:${APP_PORT}`;
const app = spawn("npx", ["next", "dev", "-p", String(APP_PORT)], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    // Set here, so they win over anything in .env.local.
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`,
    POSTGRES_URL: "",
    DATABASE_POOL_MAX: "1",
    LOCAL_UPLOAD_DIR: resolve(dir, "uploads"),
    SUPABASE_URL: "",
    NEXT_PUBLIC_SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    SUPABASE_SECRET_KEY: "",
    RESEND_API_KEY: "",
    WOS_LOCAL_COPY: "1",
  },
});

console.log(`\nWarehouse OS test copy: ${url}\nData is kept in ${dir}\nPress Ctrl+C to stop.\n`);
if (process.platform === "darwin" && !process.argv.includes("--no-open")) {
  setTimeout(() => spawn("open", [url], { stdio: "ignore" }), 6000);
}

async function stop() {
  app.kill("SIGINT");
  await server.stop();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", stop);
