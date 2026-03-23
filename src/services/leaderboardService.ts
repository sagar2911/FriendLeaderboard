import redis from "../db/redis";
import pg from "../db/postgres";
import { getFriends, getFriendSortedKey } from "./friendService";

export type LeaderboardEntry = { user: string; score: number };

const leaderboardKey = (game: string, level: string) => `leaderboard:${game}:${level}`;
const friendLeaderboardCacheKey = (game: string, level: string, user: string) =>
  `friendleaderboard:${game}:${level}:${user}`;
const friendLeaderboardMembershipSet = (member: string) =>
  `cacheFollower:${member}`; // pointer to cached friend leaderboard keys that include this member

function validateGameLevel(game: string, level: string): void {
  if (!game || !level) throw new Error("game and level are required");
}

async function parseZWithScores(members: string[]): Promise<LeaderboardEntry[]> {
  const result: LeaderboardEntry[] = [];
  for (let i = 0; i < members.length; i += 2) {
    result.push({ user: members[i], score: Number(members[i + 1]) });
  }
  return result;
}

async function upsertScoreInPostgres(game: string, level: string, user: string, score: number): Promise<void> {
  await pg.query(
    `
    CREATE TABLE IF NOT EXISTS scores (
      game TEXT NOT NULL,
      level TEXT NOT NULL,
      username TEXT NOT NULL,
      score BIGINT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (game, level, username)
    )
  `,
  );
  await pg.query(
    `INSERT INTO scores (game, level, username, score, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (game, level, username)
     DO UPDATE SET score = GREATEST(scores.score, EXCLUDED.score), updated_at = EXCLUDED.updated_at`,
    [game, level, user, score],
  );
}

async function getScoresFromPostgres(game: string, level: string, users: string[], top: number): Promise<LeaderboardEntry[]> {
  if (users.length === 0) {
    return [];
  }

  const result = await pg.query(
    `SELECT username, score FROM scores
     WHERE game = $1 AND level = $2 AND username = ANY($3)
     ORDER BY score DESC
     LIMIT $4`,
    [game, level, users, top],
  );

  return result.rows.map((row) => ({ user: row.username, score: Number(row.score) }));
}

async function enrichFriendCache(game: string, level: string, user: string, top: number): Promise<LeaderboardEntry[]> {
  const friends = await getFriends(user);
  // Include querying user in the friend leaderboard set by design (self + direct friends)
  // This keeps the user’s own score contextually comparable with friends.
  const users = Array.from(new Set([user, ...friends]));

  const scores = await getScoresFromPostgres(game, level, users, top);

  const cacheKey = friendLeaderboardCacheKey(game, level, user);

  if (scores.length > 0) {
    const zaddArgs: (string | number)[] = [];
    for (const entry of scores) {
      zaddArgs.push(entry.score, entry.user);
    }
    await redis.del(cacheKey);
    if (zaddArgs.length > 0) {
      await redis.zadd(cacheKey, ...zaddArgs);
    }
  } else {
    await redis.del(cacheKey);
  }

  await redis.expire(cacheKey, 30);

  // register this cache for all members so updates are quick
  for (const member of users) {
    await redis.sadd(friendLeaderboardMembershipSet(member), cacheKey);
  }

  return scores;
}

export async function addScore(game: string, level: string, user: string, score: number): Promise<void> {
  validateGameLevel(game, level);
  if (!user || Number.isNaN(score) || score < 0) {
    throw new Error("Invalid user or score");
  }

  await Promise.all([
    redis.zadd(leaderboardKey(game, level), score, user),
    upsertScoreInPostgres(game, level, user, score),
  ]);

  const cacheKeys = await redis.smembers(friendLeaderboardMembershipSet(user));
  if (cacheKeys.length > 0) {
    const memberScore = score;
    await Promise.all(
      cacheKeys.map(async (cacheKey) => {
        const exists = await redis.exists(cacheKey);
        if (exists) {
          await redis.zadd(cacheKey, memberScore, user);
        } else {
          await redis.srem(friendLeaderboardMembershipSet(user), cacheKey);
        }
      }),
    );
  }
}

export async function getGlobalLeaderboard(game: string, level: string, top = 10): Promise<LeaderboardEntry[]> {
  validateGameLevel(game, level);
  if (top <= 0) throw new Error("top must be positive");

  const members = await redis.zrevrange(leaderboardKey(game, level), 0, top - 1, "WITHSCORES");
  return await parseZWithScores(members);
}

export async function getFriendLeaderboard(game: string, level: string, user: string, top = 10): Promise<LeaderboardEntry[]> {
  validateGameLevel(game, level);
  if (!user) throw new Error("Invalid user");
  if (top <= 0) throw new Error("top must be positive");

  const cacheKey = friendLeaderboardCacheKey(game, level, user);
  const exists = await redis.exists(cacheKey);

  if (exists) {
    const members = await redis.zrevrange(cacheKey, 0, top - 1, "WITHSCORES");
    return await parseZWithScores(members);
  }

  // Build from postgres + current friend relationships
  const results = await enrichFriendCache(game, level, user, top);
  return results;
}


