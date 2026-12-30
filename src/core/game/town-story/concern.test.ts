/**
 * B · 谁会发现失踪，谁会追查 —— 判别测试
 *
 * 判据：
 *   ① 在意与知道拆开：无信息不追查，关系强不凭空得知死亡
 *   ② overdue→check / rumour→verify / witness|confirmed→investigate|askHelp|mourn
 *   ③ 死者本人、已死观察者、陌生路人、无后续；当值掌柜靠 duty 响应
 *   ④ 同人重复取最可靠证据、稳定 key 重放、handled 幂等、优先级排序平手按 ID
 */
import { describe, it, expect } from "vitest";
import { planConcern, type Observer } from "./concern";

const mk = (over: Partial<Observer> = {}): Observer => ({
  id: over.id ?? "白蘅",
  alive: over.alive ?? true,
  relation: over.relation ?? "partner",
  knows: over.knows ?? "overdue",
  concern: over.concern ?? 70,
  duty: over.duty ?? false,
  risk: over.risk ?? 10,
  canTravel: over.canTravel ?? true,
});

const frozen = <T>(x: T): T => {
  if (x && typeof x === "object") {
    for (const v of Object.values(x as Record<string, unknown>)) frozen(v);
    Object.freeze(x);
  }
  return x;
};

describe("知道与在意拆开", () => {
  it("异地爱人没有任何信息 → 返回空，关系强也不能凭空获知死亡", () => {
    expect(planConcern("ev1", "樊斯瑞", [mk({ knows: "none", concern: 100 })])).toEqual([]);
  });

  it("无人关心且无职责 → 无后续", () => {
    const rows = [
      mk({ id: "路人", relation: "stranger", concern: 5, knows: "confirmed" }),
      mk({ id: "对手", relation: "rival", concern: 10, knows: "overdue" }),
    ];
    expect(planConcern("ev1", "樊斯瑞", rows)).toEqual([]);
  });

  it("死者自己与已死观察者被排除", () => {
    const rows = [
      mk({ id: "樊斯瑞", relation: "partner", knows: "confirmed" }),
      mk({ id: "亡者", alive: false, knows: "confirmed", concern: 100 }),
    ];
    expect(planConcern("ev1", "樊斯瑞", rows)).toEqual([]);
  });

  it("无关系的当值掌柜靠职责响应，不强制与亲属做同一件事", () => {
    const out = planConcern("ev1", "樊斯瑞", [
      mk({ id: "掌柜", relation: "stranger", concern: 10, duty: true, knows: "overdue" }),
      mk({ id: "白蘅", relation: "partner", concern: 90, knows: "confirmed" }),
    ]);
    const byObs = new Map(out.map((c) => [c.observer, c.intent]));
    expect(byObs.get("掌柜")).toBe("check");
    expect(byObs.get("白蘅")).toBe("mourn");
  });
});

describe("证据阶段决定可选动作", () => {
  it("错过约定先查音讯，听到流言先核实", () => {
    const rows = [
      mk({ id: "白蘅", knows: "overdue" }),
      mk({ id: "琴童", relation: "friend", knows: "rumour", concern: 60 }),
    ];
    const out = planConcern("ev1", "樊斯瑞", rows);
    expect(out.find((c) => c.observer === "白蘅")?.intent).toBe("check");
    expect(out.find((c) => c.observer === "琴童")?.intent).toBe("verify");
    expect(out.every((c) => c.intent !== "investigate" && c.intent !== "mourn")).toBe(true);
  });

  it("亲眼见到或确认后才可追问死因、求助或悼念，绝不认定凶手", () => {
    const out = planConcern("ev1", "樊斯瑞", [
      mk({ id: "琴童", relation: "friend", knows: "witness", concern: 60 }),
      mk({ id: "白蘅", relation: "partner", knows: "confirmed", concern: 90 }),
      mk({ id: "掌柜", relation: "employer", knows: "confirmed", duty: true, concern: 40 }),
    ]);
    expect(out.map((c) => c.intent)).not.toContain("check");
    expect(out.find((c) => c.observer === "琴童")?.intent).toBe("investigate");
    expect(out.find((c) => c.observer === "白蘅")?.intent).toBe("mourn");
    expect(out.find((c) => c.observer === "掌柜")?.intent).toBe("investigate");
  });

  it("不能远行或高风险不等于无动于衷 → 求助", () => {
    const out = planConcern("ev1", "樊斯瑞", [
      mk({ id: "伤病爱人", canTravel: false, knows: "witness", concern: 80 }),
      mk({ id: "怕事掌柜", relation: "employer", duty: true, risk: 90, knows: "confirmed", concern: 30 }),
    ]);
    expect(out.find((c) => c.observer === "伤病爱人")?.intent).toBe("askHelp");
    expect(out.find((c) => c.observer === "怕事掌柜")?.intent).toBe("askHelp");
  });

  it("后续从失约得到确证：证据升级后产生新的候选而非被旧阶段锁死", () => {
    const first = planConcern("ev1", "樊斯瑞", [mk({ knows: "overdue" })]);
    expect(first[0].intent).toBe("check");
    const handled = first.map((c) => c.key);
    const later = planConcern("ev1", "樊斯瑞", [mk({ knows: "confirmed", concern: 90 })], handled);
    expect(later).toHaveLength(1);
    expect(later[0].intent).toBe("mourn");
    expect(later[0].basis).toBe("confirmed");
    expect(later[0].key).not.toBe(first[0].key);
  });
});

describe("稳定 key、幂等与排序", () => {
  it("同人重复输入取最可靠证据，每人每阶段最多一条", () => {
    const rows = [
      mk({ id: "白蘅", knows: "overdue", concern: 20 }),
      mk({ id: "白蘅", knows: "confirmed", concern: 90 }),
      mk({ id: "白蘅", knows: "rumour", concern: 50 }),
    ];
    const out = planConcern("ev1", "樊斯瑞", rows);
    expect(out).toHaveLength(1);
    expect(out[0].basis).toBe("confirmed");
    expect(out[0].key).toBe("ev1|白蘅|confirmed");
  });

  it("重放与 handled 幂等，输入深冻结不受影响", () => {
    const rows = frozen([
      mk({ id: "白蘅", knows: "overdue" }),
      mk({ id: "琴童", relation: "friend", knows: "rumour" }),
    ]);
    const a = planConcern("ev1", "樊斯瑞", rows);
    const b = planConcern("ev1", "樊斯瑞", rows);
    expect(a).toEqual(b);
    expect(planConcern("ev1", "樊斯瑞", rows, a.map((c) => c.key))).toEqual([]);
    expect(rows).toHaveLength(2);
  });

  it("优先级按证据阶段与意愿排序，平手按 ID 字典序", () => {
    const out = planConcern("ev1", "樊斯瑞", [
      mk({ id: "o-b", relation: "friend", knows: "confirmed", concern: 50 }),
      mk({ id: "o-a", relation: "friend", knows: "confirmed", concern: 50 }),
      mk({ id: "o-c", relation: "partner", knows: "overdue", concern: 90 }),
    ]);
    expect(out.map((c) => c.observer)).toEqual(["o-a", "o-b", "o-c"]);
    for (let i = 1; i < out.length; i += 1) expect(out[i - 1].priority).toBeGreaterThanOrEqual(out[i].priority);
  });

  it("concern/risk 超界与非法值按 0–100 裁切，不抛异常", () => {
    const out = planConcern("ev1", "樊斯瑞", [
      mk({ id: "甲", concern: 999, risk: -50, knows: "overdue" }),
      mk({ id: "乙", concern: -99, risk: 999, knows: "overdue", duty: true }),
    ]);
    expect(out).toHaveLength(2);
    expect(out.every((c) => Number.isInteger(c.priority))).toBe(true);
  });
});
