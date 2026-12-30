import { afterAll, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

const sandbox = vi.hoisted(() => ({ file: "" }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { DatabaseSync } = await import("node:sqlite");
  sandbox.file = join(tmpdir(), "storyloom-secl-p3-" + randomUUID() + ".db");
  const url = "file:" + sandbox.file.replaceAll("\\", "/");
  const ddl = execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" } },
  );
  const db = new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) }) };
});

import { prisma } from "@/lib/prisma";
import { GET, POST } from "./route";

afterAll(async () => {
  try { await prisma.$disconnect(); } finally {
    if (sandbox.file) {
      for (const s of ["", "-shm", "-wal", "-journal"]) {
        if (existsSync(sandbox.file + s)) unlinkSync(sandbox.file + s);
      }
    }
  }
});

describe("洞府路由（包 3）：每月 1 次硬锁 · 秘籍参悟 · 虚空悟道", () => {
  it("同月二次修炼返回 409 硬锁，跨月恢复可修并识别秘籍", async () => {
    const id = "secl-lock-test";
    await prisma.gameSaga.create({
      data: { id, title: "洞府测", playAsName: "阿青", characterSheets: { 阿青: { name: "阿青", age: 20 } } },
    });
    await prisma.gameSagaChapter.create({ data: { id, sagaId: id, index: 1, title: "初修" } });
    await prisma.gameSession.create({
      data: {
        id,
        sagaId: id,
        sagaChapterId: id,
        currentRound: 1,
        extensions: { clock: { day: 1, period: 0, clockVersion: 2 } },
        states: {
          create: {
            round: 1,
            playerAction: "入府",
            narrative: "静坐。",
            items: [{ name: "青莲剑谱", quantity: 1, owner: "阿青", description: "残缺剑谱" }],
          },
        },
      },
    });

    const g1 = await GET(new Request(`http://localhost/api/game/world/seclusion?sessionId=${id}`));
    const g1Json = await g1.json();
    expect(g1Json.ok).toBe(true);
    expect(g1Json.monthlyLock.ok).toBe(true);
    expect(g1Json.manuals.map((m: { name: string }) => m.name)).toContain("青莲剑谱");

    // 第一次参悟（不论成败都占用本月 1 次硬锁）
    const p1 = await POST(
      new Request("http://localhost/api/game/world/seclusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id, action: "comprehend", manualName: "青莲剑谱" }),
      }),
    );
    expect(p1.status).toBe(200);
    const p1Json = await p1.json();
    expect(p1Json.ok).toBe(true);
    expect(p1Json.monthlyLock.ok).toBe(false);

    // 同月再次虚空悟道必须返回 409
    const p2 = await POST(
      new Request("http://localhost/api/game/world/seclusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id, action: "void_enlighten" }),
      }),
    );
    expect(p2.status).toBe(409);

    // 跨入下一游戏月（day=32）后解锁
    await prisma.gameSession.update({
      where: { id },
      data: {
        extensions: {
          clock: { day: 32, period: 1, clockVersion: 2 },
          cultivationState: { lastActionMonth: 0, insights: 2, combatCount: 0, manualCooldowns: {}, arts: [], history: [] },
        },
      },
    });
    const p3 = await POST(
      new Request("http://localhost/api/game/world/seclusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id, action: "void_enlighten" }),
      }),
    );
    expect(p3.status).toBe(200);
  });
});
