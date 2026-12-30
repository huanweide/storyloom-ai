import { describe, it, expect, afterAll } from "vitest";
import { unlink } from "fs/promises";
import path from "path";
import type { BattleRecord } from "./battle-types";
import {
  BATTLE_PUBLIC, battleFactsOf, battleKnownBy, battleScale, battleSummaryLine,
  battleTotalDamage, countBattles, decideBattleExposure, filterBattles, inferBattleVenue,
  stampBattleExposure,
} from "./battle-ledger";
import { appendEvent, eventsOf } from "./world-memory";
import { readBattleArchive, readBattles, saveBattle, writeBattles } from "./battle-store";

function rec(over: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: "b_x", sagaId: "s1", title: "巷口一战", mode: "battle",
    left: ["阿九"], right: ["老六"], hp: { 阿九: 50, 老六: 40 }, maxHp: { 阿九: 100, 老六: 100 },
    rounds: [{ index: 1, moves: [{ actor: "阿九", side: "left", move: "一拳", text: "打中", damage: 12 }], narration: "巷口打起来了" }],
    status: "finished", result: "阿九胜出", createdAt: 1, updatedAt: 2,
    ...over,
  };
}

describe("战录升级（v3.92）：一场战录本身就是记录，知晓范围看名望与分量", () => {
  it("流浪汉打的一场小比赛 → witnessed，问谁也不知道，只有亲自看见的人知道", () => {
    expect(decideBattleExposure({ venue: "street", fames: [0, 2], rounds: 2, totalDamage: 30 })).toBe("witnessed");
    expect(decideBattleExposure({ venue: "arena", fames: [0, 0], rounds: 3, totalDamage: 40 })).toBe("witnessed");
    const knownBy = battleKnownBy({ exposure: "witnessed", participants: ["阿九", "老六"], witnesses: ["卖面的王婆", "更夫"] });
    expect(knownBy).toEqual(["阿九", "老六", "卖面的王婆", "更夫"]);
    expect(knownBy).not.toContain(BATTLE_PUBLIC);
  });

  it("名动一方的人出手、或擂台打出门道 → 流言传开；天下闻名/天崩地裂 → 人人皆知", () => {
    expect(decideBattleExposure({ venue: "street", fames: [65, 10], rounds: 2 })).toBe("rumor");
    expect(decideBattleExposure({ venue: "arena", fames: [25, 4], rounds: 6 })).toBe("rumor");
    expect(decideBattleExposure({ venue: "street", fames: [90, 2], rounds: 1 })).toBe("public");
    expect(decideBattleExposure({ venue: "street", fames: [0, 0], rounds: 13, totalDamage: 60 })).toBe("public");
    expect(decideBattleExposure({ venue: "arena", fames: [0, 0], rounds: 4, totalDamage: 420 })).toBe("public");
    expect(battleKnownBy({ exposure: "public", participants: ["剑尊", "阿九"] })).toEqual([BATTLE_PUBLIC]);
  });

  it("暗牢调教只有当事人知晓；私密事不外传", () => {
    expect(decideBattleExposure({ venue: "dungeon", fames: [99, 1], rounds: 0 })).toBe("secret");
    expect(battleKnownBy({ exposure: "secret", participants: ["阮白", "顾砚"], witnesses: ["旁人"] })).toEqual(["阮白", "顾砚"]);
  });

  it("天崩地裂的判据：12 回合或累计伤害 400", () => {
    expect(battleScale(11, 399)).toBe("notable");
    expect(battleScale(12, 0)).toBe("cataclysm");
    expect(battleScale(1, 400)).toBe("cataclysm");
    const big = rec({ rounds: Array.from({ length: 12 }, (_, i) => ({ index: i + 1, moves: [{ actor: "阿九", side: "left" as const, move: "重击", text: "裂地", damage: 20 }], narration: "山摇地动" })) });
    expect(battleTotalDamage(big)).toBe(240);
    expect(decideBattleExposure({ venue: "street", fames: [0, 0], rounds: big.rounds.length, totalDamage: battleTotalDamage(big) })).toBe("public");
  });

  it("旧记录兼容：没有 venue 按标题/id/mode 推断，不丢旧数据", () => {
    expect(inferBattleVenue({ id: "b_1", mode: "battle", title: "巷口切磋" })).toBe("street");
    expect(inferBattleVenue({ id: "b_2", mode: "spar", title: "人物卡切磋" })).toBe("spar");
    expect(inferBattleVenue({ id: "arena_ar1", mode: "battle", title: "地下擂台 · 甲 对 乙" })).toBe("arena");
    expect(inferBattleVenue({ id: "dun_1_阮白_3", mode: "battle", title: "调教" })).toBe("dungeon");
    expect(inferBattleVenue({ id: "b_3", mode: "battle", title: "旧标题", venue: "arena" })).toBe("arena");
  });

  it("stampBattleExposure：补齐场面/曝光/知晓者；已落定的记录不再重算", () => {
    const plain = rec({ left: ["铁疤"], right: ["无名流浪汉"], fames: undefined } as Partial<BattleRecord>);
    const stamped = stampBattleExposure(plain, { fames: [60, 0], witnesses: ["阮白"] });
    expect(stamped.venue).toBe("street");
    expect(stamped.exposure).toBe("rumor");
    expect(stamped.knownBy).toEqual(["铁疤", "无名流浪汉", "阮白"]);
    const frozen = stampBattleExposure(rec({ exposure: "secret", knownBy: ["阿九", "老六"], factsSettledAt: 99 }), { fames: [99, 99] });
    expect(frozen.exposure).toBe("secret");
    expect(frozen.knownBy).toEqual(["阿九", "老六"]);
  });

  it("battleFactsOf：active 不产出事实；收束后按场面产出 fight/spar/deed 与一行摘要", () => {
    expect(battleFactsOf(rec({ status: "active", result: undefined }))).toEqual([]);
    expect(battleSummaryLine(rec())).toBe("阿九 对 老六 · 阿九胜出");
    const street = battleFactsOf(rec({ triggerRound: 7, exposure: "witnessed", knownBy: ["阿九", "老六", "王婆"] }));
    expect(street[0]).toMatchObject({ kind: "fight", round: 7, knownBy: ["阿九", "老六", "王婆"] });
    expect(street[0].line).toContain("街头交手");
    expect(street[0].line).toContain("阿九胜出");
    expect(battleFactsOf(rec({ mode: "spar", venue: "spar" }))[0].kind).toBe("spar");
    expect(battleFactsOf(rec({ venue: "dungeon", id: "dun_x", left: ["阮白"], right: ["顾砚"] }))[0].kind).toBe("deed");
  });

  it("信息差落地：public 的事件路人也能读到；witnessed 的小场只有名单上的人知道", () => {
    let evs = appendEvent([], { line: "街头：阿九 对 老六 · 阿九胜出", kind: "fight", who: ["阿九", "老六"], knownBy: ["阿九", "老六", "王婆"], round: 2, weight: "notable", seed: 1 });
    expect(eventsOf(evs, "阿九")).toHaveLength(1);
    expect(eventsOf(evs, "王婆")).toHaveLength(1);
    expect(eventsOf(evs, "路人甲")).toHaveLength(0);
    evs = appendEvent(evs, { line: "街头：剑尊 对 无名客 · 剑尊胜出", kind: "fight", who: ["剑尊"], knownBy: ["众人"], round: 3, weight: "notable", seed: 2 });
    expect(eventsOf(evs, "路人甲").map((e) => e.line)).toEqual(["街头：剑尊 对 无名客 · 剑尊胜出"]);
    expect(eventsOf(evs, "阿九")).toHaveLength(2);
  });

  it("战录台筛选与计数：四个场面（街头/切磋/擂台/调教）", () => {
    const list = [
      rec({ id: "b1", venue: "street", left: ["阿九"] }),
      rec({ id: "b2", mode: "spar", venue: "spar", left: ["阿九"], right: ["王婆"] }),
      rec({ id: "arena_1", title: "地下擂台 · 铁疤 对 流浪汉", venue: "arena", left: ["铁疤"], right: ["流浪汉"] }),
      rec({ id: "dun_1", title: "暗牢调教", venue: "dungeon", left: ["阮白"], right: ["顾砚"] }),
    ];
    expect(countBattles(list)).toEqual({ all: 4, street: 1, spar: 1, arena: 1, dungeon: 1 });
    expect(filterBattles(list, { venue: "arena" }).map((b) => b.id)).toEqual(["arena_1"]);
    expect(filterBattles(list, { with: "阿九" }).map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(filterBattles(list, { venue: "all" })).toHaveLength(4);
  });

  it("战录账本：超过 20 场不再硬丢，旧场次进归档摘要；进行中的永远留在活跃窗口", async () => {
    const sagaId = `test-ledger-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const active: BattleRecord = rec({ id: "b_active", sagaId, status: "active", result: undefined, createdAt: 1 });
    const rows: BattleRecord[] = [active];
    for (let i = 1; i <= 24; i += 1) {
      rows.push(rec({ id: `b_${i}`, sagaId, left: [`左${i}`], right: [`右${i}`], createdAt: 100 + i, updatedAt: 100 + i, venue: i % 2 ? "arena" : "street" }));
    }
    await writeBattles(sagaId, rows);
    const live = await readBattles(sagaId);
    expect(live).toHaveLength(20);
    expect(live.some((b) => b.id === "b_active")).toBe(true);
    expect(live.some((b) => b.id === "b_1")).toBe(false);
    expect(live[live.length - 1].id).toBe("b_24");
    const archive = await readBattleArchive(sagaId);
    expect(archive.length).toBe(5);
    expect(archive.map((e) => e.id).sort()).toEqual(["b_1", "b_2", "b_3", "b_4", "b_5"]);
    expect(archive.find((e) => e.id === "b_1")?.summary).toContain("左1");
    // 再存一场（含 active 更新），归档不重复膨胀
    await saveBattle(sagaId, { ...active, updatedAt: 999 });
    expect((await readBattleArchive(sagaId)).length).toBe(5);
    await unlink(path.join(process.cwd(), "data", "battles", `${sagaId}.json`)).catch(() => {});
    await unlink(path.join(process.cwd(), "data", "battles", `${sagaId}.archive.json`)).catch(() => {});
  });
});
