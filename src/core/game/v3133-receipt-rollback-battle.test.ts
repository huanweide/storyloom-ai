import { describe, it, expect, afterEach, vi } from "vitest";
import { rm } from "fs/promises";
import path from "path";
import { buildTurnReceipt } from "./turn-receipt";
import { stripBattleNarratives } from "./battle-narrative";
import { purgeBattlesFromRound, readBattles, saveBattle } from "./battle-store";
import type { BattleRecord } from "./battle-types";

const tempSagas: string[] = [];

function makeTempSaga(): string {
  const id = `test_v3133_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  tempSagas.push(id);
  return id;
}

function makeBattle(over: Partial<BattleRecord>): BattleRecord {
  return {
    id: over.id || `b_${Math.random().toString(36).slice(2, 8)}`,
    sagaId: over.sagaId || "s1",
    sessionId: over.sessionId ?? "sess1",
    title: over.title || "测试交锋",
    mode: over.mode || "battle",
    left: ["阿飞"],
    right: ["洪七公"],
    hp: { 阿飞: 100, 洪七公: 100 },
    maxHp: { 阿飞: 100, 洪七公: 100 },
    rounds: [],
    status: over.status || "finished",
    triggerRound: over.triggerRound ?? 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...over,
  };
}

afterEach(async () => {
  while (tempSagas.length) {
    const id = tempSagas.pop()!;
    await rm(path.join(process.cwd(), "data", "battles", `${id}.json`), { force: true }).catch(() => {});
    await rm(path.join(process.cwd(), "data", "battles", `${id}.archive.json`), { force: true }).catch(() => {});
  }
  vi.restoreAllMocks();
});

describe("v3.133 得失回执主角归属过滤", () => {
  it("NPC 后台产出的半张残页不会混入主角得失", () => {
    const r = buildTurnReceipt({
      round: 1,
      playerName: "阿飞",
      outcome: "undecided",
      outcomeLabel: "本轮未落定",
      itemDeltas: [
        { operation: "gain", name: "半张残页", quantity: 1, owner: "洪七公" },
        { operation: "transfer", name: "玄铁令", quantity: 1, owner: "欧阳锋", fromOwner: "黄药师" },
      ],
    });
    expect(r).not.toBeNull();
    expect(r!.items).toEqual([]);
  });

  it("归属主角的 gain 与主角被 transfer 走均正确记账；blocked 忽略 gain", () => {
    const r1 = buildTurnReceipt({
      round: 2,
      playerName: "阿飞",
      outcome: "gained",
      itemDeltas: [
        { operation: "gain", name: "金疮药", quantity: 2, owner: "阿飞" },
        { operation: "transfer", name: "碎银", quantity: 1, owner: "周掌柜", fromOwner: "阿飞" },
        { operation: "gain", name: "暗账", quantity: 1, owner: "NPC甲" },
      ],
    });
    expect(r1!.items).toEqual([
      { op: "gain", name: "金疮药", qty: 2 },
      { op: "lose", name: "碎银", qty: 1 },
    ]);

    const r2 = buildTurnReceipt({
      round: 3,
      playerName: "阿飞",
      outcome: "blocked",
      itemDeltas: [{ operation: "gain", name: "秘籍", quantity: 1, owner: "阿飞" }],
    });
    expect(r2!.items).toEqual([]);
  });
});

describe("v3.133 战录正文剥离", () => {
  it("支持按指定 id 或全量剥离【战录·...】块", () => {
    const text = [
      "陆九爷停下算盘，抬头看阿飞。",
      "【战录·arena_1】\n阿飞与洪七公交手三招。",
      "【战录·arena_2】\n欧阳锋斜刺一杖。",
    ].join("\n\n");

    expect(stripBattleNarratives(text, ["arena_1"])).toBe(
      "陆九爷停下算盘，抬头看阿飞。\n\n【战录·arena_2】\n欧阳锋斜刺一杖。",
    );
    expect(stripBattleNarratives(text)).toBe("陆九爷停下算盘，抬头看阿飞。");
  });
});

describe("v3.133 回退彻底清除磁盘战录", () => {
  it("仅删除目标会话 >= fromRound 的战录，保留旧章与更早轮次", async () => {
    const sagaId = makeTempSaga();
    await saveBattle(sagaId, makeBattle({ id: "old_sess_r1", sagaId, sessionId: "sess_old", triggerRound: 1, status: "finished" }));
    await saveBattle(sagaId, makeBattle({ id: "cur_r1", sagaId, sessionId: "sess_cur", triggerRound: 1, status: "finished" }));
    await saveBattle(sagaId, makeBattle({ id: "cur_r2_active", sagaId, sessionId: "sess_cur", triggerRound: 2, status: "active" }));
    await saveBattle(sagaId, makeBattle({ id: "cur_r3", sagaId, sessionId: "sess_cur", triggerRound: 3, status: "finished" }));

    const purged = await purgeBattlesFromRound(sagaId, "sess_cur", 2);
    expect(purged.sort()).toEqual(["cur_r2_active", "cur_r3"]);

    const left = await readBattles(sagaId);
    expect(left.map((b) => b.id).sort()).toEqual(["cur_r1", "old_sess_r1"]);
  });
});
