import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async (sql: TemplateStringsArray, ...params: unknown[]) =>
      db.prepare(sql.join("?")).safeIntegers().all(...params),
  },
}));

const db = new Database(":memory:");

it("从本机各入口的调用记录计总量，区分跨天、未报告与失败，兼容旧数据", async () => {
  db.exec("CREATE TABLE LlmCallLog (role TEXT, promptTokens INT, completionTokens INT, totalTokens INT, createdAt TEXT)");
  const read = async () => {
    const response = await GET();
    expect(response.headers.get("cache-control")).toContain("no-store");
    return response.json();
  };
  expect(await read()).toMatchObject({ total: 0, calls: 0, today: 0 });
  const insert = db.prepare("INSERT INTO LlmCallLog VALUES (?,?,?,?,?)");
  const now = new Date().toISOString();
  insert.run("writer", 10, 4, 14, "2020-01-01T00:00:00.000Z");
  insert.run("assistant", 20, 8, 0, now);
  insert.run("court", 0, 0, 52, now);
  insert.run("general", 0, 0, 0, now);
  insert.run("fail:general", 0, 0, 0, now);
  expect(await read()).toEqual({ total: 94, calls: 4, today: 80, prompt: 30, completion: 12, unreported: 1 });
  db.close();
});
