import { describe, it, expect } from "vitest";
import {
  ULTIMATE_CHARGE_FULL,
  ULTIMATE_TIMING,
  declarationFor,
  planUltimate,
  ultimateBeatSheet,
  ultimateReady,
} from "./battle-ultimate";
import { begin, step, type Context } from "./battle-exchange";

function arena(): Context {
  return {
    me: "沈青",
    sheets: {
      沈青: { speed: 30, abilities: ["穿云掌"], place: "市集", personality: "孤傲剑客" },
      陆云: { speed: 12, role: "刀客", personality: "悍勇", place: "市集" },
    },
    items: [],
    ext: { places: { current: "市集" }, partyMembers: [] },
    sagaId: "s",
    sessionId: "a",
    round: 1,
  };
}
const open = (c: Context) => begin(c, { left: [c.me], right: ["陆云"], mode: "battle" });
const play = (c: Context, b: ReturnType<typeof open>, cmd: Record<string, unknown>) =>
  step(c, b, { battleId: b.id, revision: b.revision, ...cmd });

describe("大招 · 攒点规则", () => {
  it("战势满两点才算攒够，一点未满", () => {
    expect(ULTIMATE_CHARGE_FULL).toBe(2);
    expect(ultimateReady(0)).toBe(false);
    expect(ultimateReady(1)).toBe(false);
    expect(ultimateReady(2)).toBe(true);
    expect(ultimateReady(3)).toBe(true);
    expect(ultimateReady(undefined)).toBe(false);
  });

  it("时机表：短起势、持续五击、收尾顿帧", () => {
    expect(ULTIMATE_TIMING.pauseMs).toBe(620);
    expect(ULTIMATE_TIMING.hits).toBe(5);
    expect(ULTIMATE_TIMING.stepMs).toBeGreaterThan(0);
    expect(ULTIMATE_TIMING.hitstopMs).toBeLessThanOrEqual(250);
  });
});

describe("大招 · 喊出来的那句", () => {
  it("角色卡写了自己的宣言就用它，不是招式名也认", () => {
    expect(declarationFor("陆云", { ultimateLine: "我有一剑可斩天下人" })).toBe("我有一剑可斩天下人");
    expect(declarationFor("陆云", { ultimate: { line: "这一刀只问生死" } })).toBe("这一刀只问生死");
  });

  it("没写就按性情挑池子，同一个人固定同一句（回看不变）", () => {
    const a = declarationFor("陆云", { personality: "悍勇刀客" });
    const b = declarationFor("陆云", { personality: "悍勇刀客" });
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(4);
    expect(declarationFor("沈青", { personality: "孤傲剑客" })).not.toBe("");
  });

  it("planUltimate：不是大招返回 null；是大招照时机表出计划", () => {
    expect(planUltimate({ move: { move: "直拳", actor: "沈青" } })).toBeNull();
    const plan = planUltimate({
      move: { move: "穿云掌", actor: "沈青", target: "陆云", ultimate: true, declaration: "我有一剑可斩天下人" },
    });
    expect(plan).toMatchObject({
      actor: "沈青",
      target: "陆云",
      name: "穿云掌",
      line: "我有一剑可斩天下人",
      pauseMs: 620,
      hits: 5,
    });
  });
});

describe("大招 · 拍点表（五拍与舞台三拍同一把尺子）", () => {
  it("五拍都落在起势停顿之后、拍距 stepMs，收尾与 cutinMs 对齐", () => {
    const s = ultimateBeatSheet(ULTIMATE_TIMING);
    expect(s.kickAt).toBe(ULTIMATE_TIMING.pauseMs);
    expect(s.beatAt).toHaveLength(ULTIMATE_TIMING.hits);
    expect(s.beatAt[0]).toBe(ULTIMATE_TIMING.pauseMs + ULTIMATE_TIMING.stepMs);
    expect(s.beatAt[4] - s.beatAt[3]).toBe(ULTIMATE_TIMING.stepMs);
    expect(s.finishAt).toBe(ULTIMATE_TIMING.cutinMs);
  });

  it("舞台三拍连击与 Cut-in 五拍读同一张表：comboAt 拍距 = stepMs = 220", () => {
    const s = ultimateBeatSheet(ULTIMATE_TIMING);
    expect(s.comboAt).toHaveLength(ULTIMATE_TIMING.comboBeats);
    expect(s.comboAt).toEqual([0, ULTIMATE_TIMING.stepMs, 2 * ULTIMATE_TIMING.stepMs]);
    expect(s.comboAt[1] - s.comboAt[0]).toBe(s.beatAt[1] - s.beatAt[0]);
    expect(ULTIMATE_TIMING.cutinMs).toBe(
      ULTIMATE_TIMING.pauseMs + ULTIMATE_TIMING.hits * ULTIMATE_TIMING.stepMs + ULTIMATE_TIMING.hitstopMs,
    );
  });

  it("改拍速只改 stepMs：整张表跟着走", () => {
    const slow = ultimateBeatSheet({ pauseMs: 1000, hits: 3, stepMs: 300, hitstopMs: 200 });
    expect(slow.beatAt).toEqual([1300, 1600, 1900]);
    expect(slow.comboAt[0]).toBe(0);
    expect(slow.comboAt.slice(1)).toEqual([1, 2].map((i) => i * 300));
    expect(slow.finishAt).toBe(2100);
  });
});

describe("大招 · 实战判定（battle-exchange）", () => {
  it("势满三点的重击 = 大招：落标记、带宣言、战势清零、正文里喊出来", () => {
    const c = arena();
    const b = open(c);
    b.fighters[0].momentum = 3;
    const after = play(c, b, { kind: "attack", target: "p1", stance: "heavy" });
    const round = after.rounds.at(-1)!;
    const move = round.moves[0];
    expect(move.ultimate).toBe(true);
    expect(String(move.declaration || "").length).toBeGreaterThan(3);
    expect(after.fighters[0].momentum).toBe(0);
    expect(round.narration).toContain(String(move.declaration));
  });

  it("势未满（一点）的重击不是大招", () => {
    const c = arena();
    const b = open(c);
    b.fighters[0].momentum = 1;
    const after = play(c, b, { kind: "attack", target: "p1", stance: "heavy" });
    const move = after.rounds.at(-1)!.moves[0];
    expect(move.ultimate).toBeFalsy();
    expect(after.fighters[0].momentum).toBeGreaterThan(0);
  });

  it("势满但只出稳打，不算大招（要押上重手才配）", () => {
    const c = arena();
    const b = open(c);
    b.fighters[0].momentum = 3;
    const after = play(c, b, { kind: "attack", target: "p1", stance: "steady" });
    const move = after.rounds.at(-1)!.moves[0];
    expect(move.ultimate).toBeFalsy();
  });

  it("大招伤害高于同一手非大招（×1.6 口径）", () => {
    const base = arena();
    const b1 = open(base);
    b1.fighters[0].momentum = 1;
    const normal = play(base, b1, { kind: "attack", target: "p1", stance: "heavy" });
    const normalDmg = normal.rounds.at(-1)!.moves[0].damage || 0;

    const boosted = arena();
    const b2 = open(boosted);
    b2.fighters[0].momentum = 3;
    const ult = play(boosted, b2, { kind: "attack", target: "p1", stance: "heavy" });
    const ultDmg = ult.rounds.at(-1)!.moves[0].damage || 0;
    expect(ultDmg).toBeGreaterThan(normalDmg);
  });
});
