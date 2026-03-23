import { Router } from "express";
import redis from "../db/redis";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const pong = await redis.ping();
    res.json({ status: "ok", redis: pong });
  } catch (err) {
    res.status(500).json({ status: "error", error: "redis unavailable" });
  }
});

export default router;
