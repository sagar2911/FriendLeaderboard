import { Router } from "express";
import { addScore, getGlobalLeaderboard, getFriendLeaderboard } from "../services/leaderboardService";

const router = Router();

// POST /leaderboard/:game/:level/score/:user/:score
router.post("/:game/:level/score/:user/:score", async (req, res) => {
  const { game, level, user, score } = req.params;
  const scoreNum = Number(score);

  if (!game || !level || !user || Number.isNaN(scoreNum) || scoreNum < 0) {
    return res.status(400).json({ error: "Invalid game, level, user, or score" });
  }

  try {
    await addScore(game, level, user, scoreNum);
    res.json({ game, level, user, score: scoreNum });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// GET /leaderboard/:game/:level/global?top=10
router.get("/:game/:level/global", async (req, res) => {
  const { game, level } = req.params;
  const top = Number(req.query.top ?? "10");

  if (!game || !level) {
    return res.status(400).json({ error: "Invalid game or level" });
  }

  try {
    const leaderboard = await getGlobalLeaderboard(game, level, top);
    res.json({ game, level, top, leaderboard });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// GET /leaderboard/:game/:level/friends/:user?top=10
router.get("/:game/:level/friends/:user", async (req, res) => {
  const { game, level, user } = req.params;
  const top = Number(req.query.top ?? "10");

  if (!game || !level || !user) {
    return res.status(400).json({ error: "Invalid game, level, or user" });
  }

  try {
    const leaderboard = await getFriendLeaderboard(game, level, user, top);
    res.json({ game, level, user, top, leaderboard });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

export default router;
