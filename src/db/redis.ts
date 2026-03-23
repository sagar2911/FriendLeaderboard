import Redis from "ioredis";
import { env } from "../config";

const redis = new Redis(env.redisUrl);
redis.on("connect", () => console.log("Redis connected"));
redis.on("error", (err) => console.error("Redis error:", err));

export default redis;
