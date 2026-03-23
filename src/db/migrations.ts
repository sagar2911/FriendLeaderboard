import pg from "./postgres";

export async function migratePostgres(): Promise<void> {
  await pg.query(`
    CREATE TABLE IF NOT EXISTS scores (
      game TEXT NOT NULL,
      level TEXT NOT NULL,
      username TEXT NOT NULL,
      score BIGINT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (game, level, username)
    );
  `);

  await pg.query(`
    CREATE INDEX IF NOT EXISTS idx_scores_game_level_score ON scores (game, level, score DESC);
  `);

  await pg.query(`
    CREATE INDEX IF NOT EXISTS idx_scores_username ON scores (username);
  `);

  await pg.query(`
    CREATE TABLE IF NOT EXISTS friends (
      username TEXT NOT NULL,
      friend TEXT NOT NULL,
      PRIMARY KEY (username, friend)
    );
  `);

  await pg.query(`
    CREATE INDEX IF NOT EXISTS idx_friends_username ON friends (username);
  `);
}
