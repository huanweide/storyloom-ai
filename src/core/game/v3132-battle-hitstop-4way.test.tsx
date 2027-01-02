import { describe, expect, it } from "vitest";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";
import { formationSlots } from "./battle-formation";
import { profileFighterCombat } from "./battle-persona";

function mk4WayCtx(): Context {
  return {
    me: "沈青",
    sheets: {
      沈青: { role: "快剑游侠", speed: 24, abilities: ["小李飞刀", "追风刺"], place: "市集" },
      韩七: { role: "护卫", speed: 18, abilities: ["穿云掌"], place: "市集" },
      陆云: { role: "丐帮帮主", speed: 15, abilities: ["降龙十八掌"], place: "市集" },
      燕五: { role: "西毒", personality: "阴狠毒辣", speed: 12, abilities: ["蛤蟆功"], place: "市集" },
      黄药师: { role: "东邪宗师", personality: "孤傲儒雅，精通奇门", speed: 16, abilities: ["落英神剑掌"], place: "市集" },
    },
    items: [{ name: "薄刃飞刀", owner: "主角", quantity: 1, equipped: true }],
    ext: { places: { current: "市集" }, partyMembers: ["韩七"] },
    sagaId: "s-4way",
    sessionId: "sess-4way",
    round: 1,
  };
}

describe("4 人群战逻辑验证（2v2 与 1v3）", () => {
  it("2v2：四人站位不重叠、队列有序、挡刀保护队友、击倒一人不提前结束直到全清", async () => {
    const c = mk4WayCtx();
    let b = begin(c, { left: ["沈青", "韩七"], right: ["陆云", "燕五"], mode: "battle" });
    expect(b.fighters).toHaveLength(4);
    expect(formationSlots(4, b.fighters)).toEqual(["s", "w1", "n", "e1"]);
    expect(b.queue).toHaveLength(4);

    // 队友韩七被攻击时，主角可以 protect 挡刀
    b.queue = ["p2", "p0", "p1", "p3"];
    const pending = await resolveExchange(
      c,
      b,
      { kind: "advance", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "attack", target: "p1", move: "降龙十八掌", stance: "steady" }),
    );
    const protectedRes = step(c, pending, { kind: "respond", choice: "protect", battleId: b.id, revision: pending.revision });
    expect(protectedRes.rounds.at(-1)!.moves[0]).toMatchObject({
      phase: "protect",
      ally: "韩七",
      target: "沈青",
    });

    // 击倒一名敌人（p2 陆云），因为 p3 燕五还站着，战斗绝不能提前结束，且队列剔除 p2
    protectedRes.fighters[2].hp = 1;
    protectedRes.queue = ["p0", "p2", "p3", "p1"];
    const koOne = await resolveExchange(
      c,
      protectedRes,
      { kind: "attack", target: "p2", skill: "小李飞刀", battleId: b.id, revision: protectedRes.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(koOne.fighters[2].hp).toBe(0);
    expect(koOne.result).toBeUndefined();
    expect(koOne.queue).not.toContain("p2");
    expect(koOne.queue).toContain("p3");

    // 再击倒最后一名敌人（p3 燕五），此时才结算左方得胜
    koOne.fighters[3].hp = 1;
    koOne.queue = ["p0", "p3", "p1"];
    const koAll = await resolveExchange(
      c,
      koOne,
      { kind: "attack", target: "p3", skill: "小李飞刀", battleId: b.id, revision: koOne.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(koAll.fighters[3].hp).toBe(0);
    expect(koAll.outcome).toBe("left");
    expect(koAll.result).toContain("得胜");
    expect(koAll.queue).toHaveLength(0);
  });

  it("1v3 地下擂台：三人对手分属不同流派、可自由切换目标并逐个击倒", async () => {
    const c = mk4WayCtx();
    const arena = {
      id: "ar_4way",
      leftName: "沈青",
      rightName: "陆云",
      leftHp: 140,
      leftMaxHp: 140,
      rightHp: 100,
      rightMaxHp: 100,
      rules: "spar" as const,
      status: "ready" as const,
      playerSide: "left" as const,
      rounds: [],
      turn: 0,
      createdAt: Date.now(),
      leaderboard: [],
      leftOdds: 1.5,
      rightOdds: 1.5,
    };
    let b = begin(c, { challengers: ["燕五", "黄药师"] }, arena as any);
    expect(b.fighters).toHaveLength(4);
    expect(new Set(formationSlots(4, b.fighters)).size).toBe(4);
    // 验证三位对手流派各不相同
    const styles = new Set([
      profileFighterCombat("陆云", c.sheets.陆云, []).archetype,
      profileFighterCombat("燕五", c.sheets.燕五, []).archetype,
      profileFighterCombat("黄药师", c.sheets.黄药师, []).archetype,
    ]);
    expect(styles.size).toBe(3);

    // 切换目标直接打第 3 名敌人黄药师（p3）
    b.queue = ["p0", "p1", "p2", "p3"];
    const hitHuang = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p3", skill: "小李飞刀", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(hitHuang.fighters[3].hp).toBeLessThan(hitHuang.fighters[3].max);
    expect(hitHuang.fighters[1].hp).toBe(100);
    expect(hitHuang.result).toBeUndefined();
  });
});
