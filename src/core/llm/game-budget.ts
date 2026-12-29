import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const gameLimits = {
  minute: 6,
  day: 40,
  chars: 48000,
  output: 4096,
} as const;

// 所有游戏本进程共用出站账。只存毫秒时间，不保存请求、正文或凭据。
export function reserveGameCall(now = Date.now(), file = gameBudgetFile()) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file, { timeout: 2000 });
  try {
    db.exec("CREATE TABLE IF NOT EXISTS requests(at INTEGER NOT NULL)");
    db.transaction(() => {
      db.prepare("DELETE FROM requests WHERE at <= ?").run(now - 86400000);
      const { day, minute } = db
        .prepare(
          "SELECT count(*) AS day, count(CASE WHEN at > ? THEN 1 END) AS minute FROM requests",
        )
        .get(now - 60000) as { day: number; minute: number };
      if (day >= gameLimits.day)
        throw Error("游戏本 Gemini 过去 24 小时已用完 40 次额度，已暂停请求。");
      if (minute >= gameLimits.minute)
        throw Error("游戏本 Gemini 一分钟内已请求 6 次，请稍后再试。");
      db.prepare("INSERT INTO requests(at) VALUES (?)").run(now);
    }).immediate();
  } finally {
    db.close();
  }
}

function gameBudgetFile() {
  if (process.env.NODE_ENV === "test") return ":memory:";
  const url = process.env.DATABASE_URL || "file:./data/novelforge.db";
  const folder = url.startsWith("file:")
    ? dirname(resolve(url.slice(5)))
    : resolve("data");
  return resolve(folder, "game-gemini-budget.db");
}
