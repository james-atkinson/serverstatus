import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateConfig, config } from "./config/env.js";
import { initDb, LegacyDataFileError } from "./db/sqlite.js";
import { apiRouter } from "./routes/api.js";
import { startScheduler } from "./jobs/scheduler.js";
import { basicAuth } from "./security/basicAuth.js";

validateConfig();
try {
  initDb();
} catch (error) {
  if (!(error instanceof LegacyDataFileError)) throw error;
  console.error(error.message);
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
if (config.dashboardAuth) {
  app.use(basicAuth(config.dashboardAuth));
}
// No CORS middleware: the UI is served from this origin in production and via
// the Vite proxy in dev, so cross-origin reads of the API are not needed.
app.use("/api", apiRouter);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDist = path.resolve(__dirname, "../../frontend/dist");
app.use(express.static(frontendDist));

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(frontendDist, "index.html"));
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(config.port, async (error) => {
  // Express 5 passes listen errors (e.g. EADDRINUSE) here instead of throwing.
  if (error) throw error;
  console.log(
    `Media status server listening on port ${config.port}` +
      (config.dashboardAuth ? " (login required)" : " (no login; keep it on your LAN)")
  );
  await startScheduler();
});
