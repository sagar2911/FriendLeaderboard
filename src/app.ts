import express from "express";
import friendsRouter from "./routes/friends";
import leaderboardRouter from "./routes/leaderboard";
import healthRouter from "./routes/health";

const app = express();

app.use(express.json());

app.use("/friends", friendsRouter);
app.use("/leaderboard", leaderboardRouter);
app.use("/health", healthRouter);

app.get("/", (_req, res) => {
  res.json({ message: "Game leaderboard service is running" });
});

export default app;
