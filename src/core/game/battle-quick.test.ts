import { describe, it, expect } from "vitest";
import { quickResolveBattle } from "./battle-quick";
import type { BattleRecord } from "./battle-types";

const make = (patch: Partial<BattleRecord> = {}): BattleRecord => ({
  id: "b_test",
  sagaId: "saga1",
  title: "周恒 vs 苏晚晴",
  mode: "battle",
  left: ["周恒"],
  right: ["苏晚晴"],
  hp: { 周恒: 60, 苏晚晴: 60 },
  maxHp: { 周恒: 100, 苏晚晴: 100 },
  rounds: [{ index: 1, moves: [], narration: "开场", events: [] }],
  status: "active",
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});

describe("v3.111.0 战录 · 纯后端瞬时判定", () => {
  it("玩家不在：一次调用就分出胜负并收束战录，败方体力归零、多一条带说明的回合", () => {
    const input = make();
    const seq = [0.9, 0.1]; // 左方扰动大、右方小
    const r = quickResolveBattle(input, { rng: () => seq.shift() ?? 0.5, now: 123 });
    expect(r.outcome).toBe("left");
    expect(r.battle.status).toBe("finished");
    expect(r.battle.outcome).toBe("left");
    expect(r.battle.result).toContain("周恒");
    expect(r.battle.hp.苏晚晴).toBe(0);
    expect(r.battle.hp.周恒).toBe(60);
    expect(r.battle.rounds).toHaveLength(2);
    expect(r.round).toMatchObject({ index: 2, atMs: 123 });
    expect(r.battle.rounds[1].events).toContain("后端判定 · 玩家不在场");
    expect(r.battle.rounds[1].narration).toContain("周恒");
    expect(r.battle.updatedAt).toBe(123);
    // 纯函数：入参没被改
    expect(input.status).toBe("active");
    expect(input.hp.苏晚晴).toBe(60);
    expect(input.rounds).toHaveLength(1);
  });

  it("双方旗鼓相当 → 平手言和，不动体力", () => {
    const seq = [0.5, 0.5];
    const r = quickResolveBattle(make({ mode: "spar" }), { rng: () => seq.shift() ?? 0.5 });
    expect(r.outcome).toBe("draw");
    expect(r.battle.status).toBe("finished");
    expect(r.battle.outcome).toBe("draw");
    expect(r.battle.hp).toEqual({ 周恒: 60, 苏晚晴: 60 });
    expect(r.battle.rounds[1].narration).toContain("相视一笑");
    expect(r.battle.rounds[1].events).toContain("后端判定 · 玩家不在场");
  });

  it("人数 / 体力 / 战力系数真进算式：两个残血打不过一个满血的", () => {
    const b = make({
      left: ["甲"],
      right: ["乙", "丙"],
      hp: { 甲: 100, 乙: 10, 丙: 10 },
      maxHp: { 甲: 100, 乙: 100, 丙: 100 },
    });
    // 随机扰动固定（左 0.2 / 右 0.8）→ 比的是战力：甲 1×(0.5+0.5)×0.75=0.75；
    // 乙丙各 (0.5+0.05)=0.55 → 1.1 × 1.35 = 1.485 → 右方胜
    const seq = [0.2, 0.8];
    const r = quickResolveBattle(b, { rng: () => seq.shift() ?? 0.5 });
    expect(r.outcome).toBe("right");
    expect(r.battle.hp.甲).toBe(0);
    expect(r.battle.result).toContain("乙、丙");
  });

  it("已经结束的战录原样返回（幂等），不会再追加回合", () => {
    const done = make({ status: "finished", outcome: "left", result: "周恒胜出（后端判定）" });
    const r = quickResolveBattle(done, { rng: () => 0.99 });
    expect(r.round).toBeNull();
    expect(r.battle).toBe(done);
    expect(r.outcome).toBe("left");
  });
});
