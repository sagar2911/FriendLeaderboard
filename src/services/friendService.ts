import redis from "../db/redis";
import pg from "../db/postgres";

const friendKey = (user: string) => `user:${user}:friends`;
const friendZsetKey = (user: string) => `user:${user}:friends:sorted`;

export async function addFriend(user: string, friend: string): Promise<void> {
  if (user === friend) {
    throw new Error("User cannot friend themselves");
  }

  // NOTE: friendship updates need cache invalidation for any derived structures
  // (friendleaderboard:{game}:{level}:{member} and cacheFollower:{member}).
  // The current implementation writes to Redis for fast access but relies on
  // Postgres as source of truth. In production, add explicit invalidation paths
  // here after insert (or use an event stream / pubsub to refresh cached keys).
  await Promise.all([
    redis.sadd(friendKey(user), friend),
    redis.zadd(friendZsetKey(user), 0, friend),
    pg.query(`INSERT INTO friends (username, friend) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [user, friend]),
  ]);
}

export async function getFriends(user: string): Promise<string[]> {
  // Always read friendships from Postgres as the source of truth to avoid cache
  // invalidation complexity and stale relationship materialization.
  const { rows } = await pg.query(`SELECT friend FROM friends WHERE username = $1`, [user]);
  const friends = rows.map((row) => row.friend);

  // We keep Redis writes in addFriend only for fast friends set writes used by
  // any future Redis-only operations, but we don't depend on Redis cache hits.
  return friends;
}

// getFriendSortedKey is not currently used but retained for future ZSET friend-range operations
export function getFriendSortedKey(user: string): string {
  return friendZsetKey(user);
}
