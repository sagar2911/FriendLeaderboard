import app from "./app";
import { env } from "./config";
import { migratePostgres } from "./db/migrations";

async function startServer(): Promise<void> {
  await migratePostgres();

  app.listen(env.port, () => {
    console.log(`Server listening on http://localhost:${env.port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server", err);
  process.exit(1);
});
