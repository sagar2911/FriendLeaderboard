import process from "node:process";

const portRaw = process.env.PORT ?? "3000";
const port = Number(portRaw);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: ${portRaw}`);
}

const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
const postgresUrl = process.env.POSTGRES_URL ?? "postgresql://localhost:5432/gamedb";

export const env = {
  port,
  redisUrl,
  postgresUrl,
  leaderboardTtlSec: 30,
};
