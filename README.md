# Game Leaderboard Service

A minimal Node.js + TypeScript service with Redis and PostgreSQL hybrid leaderboard storage.

## Features

- Global leaderboards by game + level (Redis sorted sets)
- Friend leaderboards (Redis cache + Postgres source of truth fallback)
- Friend relations stored in Postgres (and written to Redis for optional fast access)
- Postgres audit persist of all user scores
- Auto DB migration on startup via `src/db/migrations.ts`
- End-to-end tests with Jest + Supertest

## Prerequisites

- Node 16+
- pnpm
- Redis (default localhost:6379)
- PostgreSQL with URL (e.g. `postgresql://postgres:password@localhost:5432/mydb`)

## Setup

1. Install dependencies:

```bash
pnpm install
```

2. Configure env (example):

```bash
export POSTGRES_URL='postgresql://postgres:password@localhost:5432/friendleaderboard'
export PORT=3000
```

3. Ensure Postgres DB exists, then run migrations (auto-run on startup, but explicit can help):

```bash
node --experimental-specifier-resolution=node src/index.ts
```

4. Start app:

```bash
pnpm run build
pnpm start
```

> Note: this app assumes Redis at `localhost:6379` and Postgres reachable by `POSTGRES_URL`.

## API Endpoints

- `POST /friends/:user/:friend` - add friend relation
- `POST /leaderboard/:game/:level/score/:user/:score` - submit score
- `GET /leaderboard/:game/:level/global?top=N` - global top N leaderboard
- `GET /leaderboard/:game/:level/friends/:user?top=N` - friend leaderboard top N
- `GET /health` - health check (Redis ping)

## Redis helper commands

```bash
redis-cli keys "leaderboard:*"
redis-cli zrevrange "leaderboard:space-invaders:1" 0 9 withscores
redis-cli zrevrange "friendleaderboard:space-invaders:1:alice" 0 9 withscores
redis-cli smembers "user:alice:friends"
redis-cli smembers "cacheFollower:alice"
```

## Test

Run (use dedicated test DB):

```bash
POSTGRES_URL='postgresql://postgres:password@localhost:5432/friendleaderboard_test' pnpm test
```

Ensure Postgres / Redis are running before test execution.

## Scripts

### Populate sample data

`./scripts/populateLeaderboard.sh` (created in project root)

### Query leaderboards

```bash
curl -s "http://localhost:3000/leaderboard/space-invaders/1/global?top=5" | jq .
curl -s "http://localhost:3000/leaderboard/space-invaders/1/friends/alice?top=5" | jq .
```

## Notes

- `addScore` updates both Redis (hot PvP leaderboard) and Postgres (audit, fallback)
- `getFriendLeaderboard` uses cached Redis key if present, else rebuilds from Postgres and sets TTL
- caches are auto-updated when users with existing friend caches get new scores
- all database writes can be migrated to queue-based background process for high volume

## Production hardening and missing features

This reference implementation focuses on core leaderboard behavior. For production :

- Authentication middleware (JWT / OAuth / API keys). Only authenticated users should be able to write data.
- Authorization policy:
  - read endpoints (`GET /leaderboard/...`) could be public or scoped, but write endpoints (`POST /leaderboard/.../score`, `POST /friends/...`) must be private and tied to the acting user.
  - friend updates should enforce that `user` is the authenticated identity.
- Rate limiting for write and read endpoints:
  - protect against score spam (e.g. 1 write per user-second, or cooldown per game-level).
  - protect public read endpoints from scraping (bucket by IP or API key).
- Input validation on all path params and body values (e.g. strict game/level IDs, user IDs, score bounds).
- Cache invalidation strategy for friend caches on relationship changes:
  - invalidate `friendleaderboard:{game}:{level}:{user}` when friend list changes or any direct friend score updates.
- Edge case handling:
  - user doesn’t exist, blank friends, expired caches, Redis unavailable or partial failure.
- Observability:
  - structured logging, request tracing, metrics (cache hit/miss, DB latency, failure rates).
- Security:
  - sanitize all inputs, use TLS, avoid sensitive data in logs.
- CI/CD:
  - automated tests, lint, type checks, deployment pipelines.

