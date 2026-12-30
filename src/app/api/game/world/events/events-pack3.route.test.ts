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
  sandbox.file = join(tmpdir(), "storyloom-events-p3-" + randomUUID() + ".db");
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

describe("月度世界奇遇路由（包 3）：离线自演 · 打听解锁 · 守关收编 · 无目击不招祸", () => {
  it("完整闭环：离线演生 → 打听解锁 → 守关收编 → 无目击拿宝零招祸", async () => {
    const id = "events-p3-loop";
    await prisma.gameSaga.create({
      data: { id, title: "奇遇测", playAsName: "阿青", characterSheets: { 阿青: { name: "阿青", age: 22 } } },
    });
    await prisma.gameSagaChapter.create({ data: { id, sagaId: id, index: 1, title: "云游" } });
    await prisma.gameSession.create({
      data: {
        id,
        sagaId: id,
        sagaChapterId: id,
        currentRound: 2,
        extensions: {
          clock: { day: 31, period: 1, clockVersion: 2 },
          places: { current: "落石镇", known: ["落石镇"], visits: {} },
        },
        states: { create: { round: 2, playerAction: "启程", narrative: "山雨初歇。", items: [] } },
      },
    });

    const adv = await POST(
      new Request("http://localhost/api/game/world/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: id, action: "advance_month" }),
      }),
    );
    const advJson = await adv.json();
    expect(advJson.ok).toBe(true);
    expect(advJson.spawnedCount).toBeGreaterThanOrEqual(1);

    // 未打听前 GET 不泄露事件详情
    const gHidden = await (await GET(new Request(`http://localhost/api/game/world/events?sessionId=${id}`))).json();
    expect(gHidden.events).toHaveLength(0);
    expect(gHidden.hiddenCount).toBeGreaterThanOrEqual(1);

    // 取出真实 eventId 模拟打听解锁
    const row = await prisma.gameSession.findUniqueOrThrow({ where: { id }, select: { extensions: true } });
    const ev = (row.extensions as { worldAutoEvents: { events: Array<{ id: string; guardian?: { name: string } }> } }).worldAutoEvents.events[0];
    const disc = await (
      await POST(
        new Request("http://localhost/api/game/world/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: id, action: "discover", eventId: ev.id }),
        }),
      )
    ).json();
    expect(disc.ok).toBe(true);
    expect(disc.unlockedPlace).toBeTruthy();

    // 若有守关者，收编入伙
    if (ev.guardian) {
      const rec = await (
        await POST(
          new Request("http://localhost/api/game/world/events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: id, action: "guardian_act", eventId: ev.id, approach: "recruit", offer: "平分" }),
          }),
        )
      ).json();
      expect(rec.ok).toBe(true);
      expect(rec.recruitedName).toBe(ev.guardian.name);
    }

    // 无目击拿宝 → 零招祸挂钩
    const claim = await (
      await POST(
        new Request("http://localhost/api/game/world/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: id, action: "claim_treasure", eventId: ev.id, witnesses: [] }),
        }),
      )
    ).json();
    expect(claim.ok).toBe(true);
    const gAfter = await (await GET(new Request(`http://localhost/api/game/world/events?sessionId=${id}`))).json();
    expect(gAfter.troubleHooks).toEqual([]);
  });
});
