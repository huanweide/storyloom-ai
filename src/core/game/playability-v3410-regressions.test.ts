/**
 * v3.41.1 · TDD 回归：v3.41.0 可玩性层（闭关/世情大事记/势力/因果）在公开接缝上锁死的几条真实行为。
 * 每条都先红后绿：测试写在导出的纯函数上，不伸手进内部，不镜像实现。
 */
import { describe, it, expect } from "vitest";
import { mergeChronicleEvents } from "./world-chronicle";
import { addFactionFacts, buildFactionApplyPrompt } from "./faction-lore";
import { normalizeMyFactions } from "./world-factions";
import { inheritCrossChapterMemory } from "./session-extensions";
import type { WorldEvent } from "./world-events";

function ev(i: number, importance: "minor" | "notable" | "major"): WorldEvent {
  return {
    id: `ev-${i}`,
    tick: i,
    round: i,
    scope: importance === "major" ? "global" : "local",
    place: "",
    text: `事件 ${i}`,
    importance,
    knownBy: [],
    source: "test",
  };
}

describe("世情大事记 · 合并上限（v3.41.1 修复）", () => {
  it("大事自己就占满上限时，不夹带旧小事，总量不超上限", () => {
    const existing: WorldEvent[] = Array.from({ length: 120 }, (_, i) => ev(i, "minor"));
    const incoming: WorldEvent[] = Array.from({ length: 30 }, (_, i) => ev(1000 + i, "major"));
    const merged = mergeChronicleEvents(existing, incoming, 20);
    expect(merged.length).toBe(20);
    expect(merged.every((e) => e.importance === "major")).toBe(true);
    expect(merged.map((e) => e.id)).toEqual(incoming.slice(-20).map((e) => e.id));
  });
});

describe("投帖裁断 · 要看得到修为（v3.41.1 修复）", () => {
  it("裁断者的提示词里有投帖人的修为境界与功力，不只给身份和背景", () => {
    const pr = buildFactionApplyPrompt({
      playerName: "阮白",
      faction: { name: "天山剑阁", members: ["老剑主"], facts: [] },
      playerSheet: { title: "炉鼎", role: "主角", background: "太阴炉鼎之体。", cultivation: { points: 198, realm: "筑基" } },
      relations: [],
      recentNarrative: "",
      note: "想拜入剑阁。",
      round: 6,
    });
    expect(pr.user).toContain("筑基");
    expect(pr.user).toContain("198");
  });
});

describe("势力位阶 · 对方授的位阶不能被归一化抹掉（v3.41.1 修复）", () => {
  it("投帖被收下时授的「亲传弟子」，存档读回后仍是亲传弟子（贡献 0 也不降成外门）", () => {
    const mine = normalizeMyFactions([{ name: "玄天神宫", contribution: 0, rank: "亲传弟子", joinedRound: 5 }]);
    expect(mine[0].rank).toBe("亲传弟子");
  });
  it("贡献涨过授的位阶，就按真实功绩升上去", () => {
    const mine = normalizeMyFactions([{ name: "玄天神宫", contribution: 1500, rank: "内门弟子", joinedRound: 5 }]);
    expect(mine[0].rank).toBe("峰主");
  });
  it("不认识的位阶字眼不认，按贡献重算", () => {
    const mine = normalizeMyFactions([{ name: "玄天神宫", contribution: 0, rank: "圣子", joinedRound: 5 }]);
    expect(mine[0].rank).toBe("外门弟子");
  });
});

describe("跨章携带 · 天下大事不能被普通事件挤出（v3.41.1 修复）", () => {
  it("上一章 70 条世界事件、最早 6 条是大事：换章后 6 条大事仍在，总量仍封顶 60", () => {
    const events: WorldEvent[] = [
      ...Array.from({ length: 6 }, (_, i) => ev(i, "major")),
      ...Array.from({ length: 64 }, (_, i) => ev(100 + i, "notable")),
    ];
    const carried = inheritCrossChapterMemory({ worldEvents: events });
    const ids = (carried.worldEvents || []).map((e) => e.id);
    expect(ids.length).toBe(60);
    for (let i = 0; i < 6; i++) expect(ids).toContain(`ev-${i}`);
    expect(ids).toContain("ev-163");
  });
});

describe("跨章携带 · 因果账的手标覆盖不再带到下一章（v3.41.1 清理）", () => {
  it("上一章残留的 karmaSettled 不跟着换章（因果只认真事，手标状态已废弃）", () => {
    const carried = inheritCrossChapterMemory({ karmaSettled: { "promise:p1": "settled" }, clock: { day: 9, period: 1 } });
    expect(carried.karmaSettled).toBeUndefined();
    expect(carried.clock?.day).toBe(9);
  });
});

describe("势力见闻 · 没打听到东西就别造空卡（v3.41.1 修复）", () => {
  it("一次打听什么都没得到（空数组 / 全是太短的碎句）：不新建空白认知卡", () => {
    expect(addFactionFacts(undefined, "玄天神宫", [], 9)).toEqual([]);
    expect(addFactionFacts(undefined, "玄天神宫", [{ text: "短" }], 9)).toEqual([]);
  });
  it("已有认知卡的势力追加空见闻：原样保留，不丢已有内容", () => {
    const lore = addFactionFacts(undefined, "玄天神宫", [{ text: "弟子下山不与散修同席。" }], 3);
    const again = addFactionFacts(lore, "玄天神宫", [], 9);
    expect(again).toEqual(lore);
    expect(again[0].facts).toHaveLength(1);
  });
});
