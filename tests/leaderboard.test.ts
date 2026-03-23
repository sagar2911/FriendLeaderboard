import request from "supertest";
import app from "../src/app";
import { migratePostgres } from "../src/db/migrations";
import { clearRedis, clearPostgres } from "../src/db/testHelpers";
import redis from "../src/db/redis";

const GAME = "space-invaders";
const LEVEL = "1";

beforeAll(async () => {
  await migratePostgres();
});

beforeEach(async () => {
  await clearRedis();
  await clearPostgres();
});

import pg from "../src/db/postgres";

afterAll(async () => {
  await clearRedis();
  await clearPostgres();
  await redis.quit();
  await pg.end();
});

test("global and friends leaderboard flow with cached redis sets and postgres fallback", async () => {
  await request(app).post(`/friends/alice/bob`).expect(200);
  await request(app).post(`/friends/alice/carol`).expect(200);

  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/alice/100`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/bob/200`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/carol/150`).expect(200);

  // Global leaderboard: bob->carol->alice
  const globalRes = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/global?top=3`).expect(200);
  expect(globalRes.body.leaderboard).toEqual([
    { user: "bob", score: 200 },
    { user: "carol", score: 150 },
    { user: "alice", score: 100 },
  ]);

  // Friend leaderboard for alice (should build from Postgres and set redis cache)
  const friendRes1 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/alice?top=3`).expect(200);
  expect(friendRes1.body.leaderboard).toEqual([
    { user: "bob", score: 200 },
    { user: "carol", score: 150 },
    { user: "alice", score: 100 },
  ]);

  // Check Redis cache exists
  const cacheKey = `friendleaderboard:${GAME}:${LEVEL}:alice`;
  const cacheExists = await redis.exists(cacheKey);
  expect(cacheExists).toBe(1);

  // Update alice score and test friend leaderboard cache updates by addScore path
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/alice/250`).expect(200);

  const friendRes2 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/alice?top=3`).expect(200);
  expect(friendRes2.body.leaderboard).toEqual([
    { user: "alice", score: 250 },
    { user: "bob", score: 200 },
    { user: "carol", score: 150 },
  ]);

  // Add new friend dave without score and ensure he does not appear
  await request(app).post(`/friends/alice/dave`).expect(200);
  const friendRes3 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/alice?top=5`).expect(200);
  expect(friendRes3.body.leaderboard).toEqual([
    { user: "alice", score: 250 },
    { user: "bob", score: 200 },
    { user: "carol", score: 150 },
  ]);

  // Test that old key expires after TTL and rebuild works
  await redis.expire(cacheKey, 1);
  await new Promise((resolve) => setTimeout(resolve, 1100));

  const friendRes4 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/alice?top=5`).expect(200);
  expect(friendRes4.body.leaderboard).toEqual([
    { user: "alice", score: 250 },
    { user: "bob", score: 200 },
    { user: "carol", score: 150 },
  ]);
});

// Additional scenario 1: peer friend group with partial scoring
test("friend leaderboard respecting separate friend groups and mixed coverage", async () => {
  await request(app).post(`/friends/dan/emma`).expect(200);
  await request(app).post(`/friends/dan/frank`).expect(200);
  await request(app).post(`/friends/emma/frank`).expect(200);

  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/dan/50`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/emma/300`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/frank/210`).expect(200);

  const danFriends = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/dan?top=3`).expect(200);
  expect(danFriends.body.leaderboard).toEqual([
    { user: "emma", score: 300 },
    { user: "frank", score: 210 },
    { user: "dan", score: 50 },
  ]);

  // separate user outside the group should not affect this list
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/gary/900`).expect(200);
  const danRes2 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/dan?top=3`).expect(200);
  expect(danRes2.body.leaderboard).toEqual(danFriends.body.leaderboard);
});

// Additional scenario 2: intersecting friendship groups with a high-cycle user
test("complex friend groups with overlapping relations and cache update correctness", async () => {
  // Chain: heidi <-> iris, iris <-> john, john <-> kim (bi-directional for this test)
  await request(app).post(`/friends/heidi/iris`).expect(200);
  await request(app).post(`/friends/iris/heidi`).expect(200);
  await request(app).post(`/friends/iris/john`).expect(200);
  await request(app).post(`/friends/john/iris`).expect(200);
  await request(app).post(`/friends/john/kim`).expect(200);
  await request(app).post(`/friends/kim/iris`).expect(200);
  await request(app).post(`/friends/iris/kim`).expect(200);

  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/heidi/90`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/iris/220`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/john/180`).expect(200);
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/kim/275`).expect(200);

  // iris sees heidi+john+kim+herself (her direct friends are heidi/john/kim)
  const irisBoard = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/iris?top=5`).expect(200);
  expect(irisBoard.body.leaderboard).toEqual([
    { user: "kim", score: 275 },
    { user: "iris", score: 220 },
    { user: "john", score: 180 },
    { user: "heidi", score: 90 },
  ]);

  // update john and ensure cache path updates (if cached)
  await request(app).post(`/leaderboard/${GAME}/${LEVEL}/score/john/310`).expect(200);

  const irisBoard2 = await request(app).get(`/leaderboard/${GAME}/${LEVEL}/friends/iris?top=5`).expect(200);
  expect(irisBoard2.body.leaderboard).toEqual([
    { user: "john", score: 310 },
    { user: "kim", score: 275 },
    { user: "iris", score: 220 },
    { user: "heidi", score: 90 },
  ]);
});

// Large test: 20 users, 3 games, 6 levels, complex friendships
test("large graph: 20 users across multiple games and levels, global and friend leaderboards", async () => {
  const users = Array.from({ length: 20 }, (_, idx) => `user${idx + 1}`);
  const games = ["space-invaders", "battle-raid", "tower-defense"];
  const levels = ["1", "2", "3", "4", "5", "6"];

  // complex friendship topology
  const friendships: Array<[string, string]> = [];
  // cluster1 (1..7)
  for (let i = 1; i <= 7; i++) {
    for (let j = i + 1; j <= 7; j++) {
      friendships.push([`user${i}`, `user${j}`]);
      friendships.push([`user${j}`, `user${i}`]);
    }
  }
  // cluster2 (8..14)
  for (let i = 8; i <= 14; i++) {
    for (let j = i + 1; j <= 14; j++) {
      if((i+j)%2===0) {
        friendships.push([`user${i}`, `user${j}`]);
        friendships.push([`user${j}`, `user${i}`]);
      }
    }
  }
  // cluster3 (15..20)
  for (let i = 15; i <= 20; i++) {
    for (let j = i + 1; j <= 20; j++) {
      if ((i + j) % 3 !== 0) {
        friendships.push([`user${i}`, `user${j}`]);
      }
    }
  }
  // cross connections
  friendships.push(["user5", "user10"]);
  friendships.push(["user10", "user5"]);
  friendships.push(["user7", "user15"]);
  friendships.push(["user15", "user7"]);
  friendships.push(["user12", "user18"]);
  friendships.push(["user18", "user12"]);

  for (const [a, b] of friendships) {
    await request(app).post(`/friends/${a}/${b}`).expect(200);
  }

  // score generator; top score is monotonic with user/games/level
  const scoreFor = (user: string, game: string, level: string) => {
    const userId = Number(user.replace("user", ""));
    const gameIdx = games.indexOf(game);
    const levelId = Number(level);
    return userId * 100 + gameIdx * 10000 + levelId * 10;
  };

  // populate all score entries
  for (const game of games) {
    for (const level of levels) {
      for (const user of users) {
        await request(app)
          .post(`/leaderboard/${game}/${level}/score/${user}/${scoreFor(user, game, level)}`)
          .expect(200);
      }
    }
  }

  // check global for game2-level4
  const gameCheck = "battle-raid";
  const levelCheck = "4";
  const globalAll = users
    .map((u) => ({ user: u, score: scoreFor(u, gameCheck, levelCheck) }))
    .sort((a, b) => b.score - a.score);

  const globalRes = await request(app)
    .get(`/leaderboard/${gameCheck}/${levelCheck}/global?top=5`)
    .expect(200);
  expect(globalRes.body.leaderboard).toEqual(globalAll.slice(0, 5));

  // friend leaderboards for some sample users
  const sampleUsers = ["user5", "user12", "user18"];

  for (const u of sampleUsers) {
    const friendRes = await request(app)
      .get(`/leaderboard/${gameCheck}/${levelCheck}/friends/${u}?top=7`)
      .expect(200);

    const directFriends = friendships
      .filter(([a, b]) => a === u)
      .map(([, b]) => b);

    const expected = [u, ...directFriends]
      .map((friend) => ({ user: friend, score: scoreFor(friend, gameCheck, levelCheck) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 7);

    expect(friendRes.body.leaderboard).toEqual(expected);
  }

  // update a heavy user to validate cache update writes
  await request(app).post(`/leaderboard/${gameCheck}/${levelCheck}/score/user12/999999`).expect(200);

  const updatedFriendRes = await request(app)
    .get(`/leaderboard/${gameCheck}/${levelCheck}/friends/user18?top=5`)
    .expect(200);

  // user18 friend list includes user12, plus maybe others; user12 should now top
  expect(updatedFriendRes.body.leaderboard[0]).toEqual({ user: "user12", score: 999999 });
});
