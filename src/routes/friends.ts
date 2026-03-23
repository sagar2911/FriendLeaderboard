import { Router } from "express";
import { addFriend } from "../services/friendService";

const router = Router();

router.post("/:user/:friend", async (req, res) => {
  const { user, friend } = req.params;

  if (!user || !friend) {
    return res.status(400).json({ error: "user and friend are required" });
  }

  try {
    await addFriend(user, friend);
    res.json({ user, friend });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message ?? "Failed to add friend" });
  }
});

export default router;
