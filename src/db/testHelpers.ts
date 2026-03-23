import redis from "./redis";
import pg from "./postgres";

export async function clearRedis(): Promise<void> {
  await redis.flushdb();
}

export async function clearPostgres(): Promise<void> {
  await pg.query("DELETE FROM friends");
  await pg.query("DELETE FROM scores");
}
