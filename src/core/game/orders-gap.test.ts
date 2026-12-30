import { describe, expect, it } from "vitest";
import { advance, found, readOrders } from "./orders";

const basePlan = {
  name: "玄天宗",
  base: "黑石崖山寨",
  creed: "只收敢拼命的刀客，不收怕死书生",
  ambition: "夺下渡口私盐道，打响玄天宗恶名",
  ranks: ["杂役刀手", "外堂悍匪", "内堂执刃", "堂主", "宗主"],
  mission: "夜袭渡口劫掠盐船",
  destination: "芦花渡",
  kit: [
    { name: "玄天宗令牌", slot: "accessory" as const },
    { name: "开山刀", slot: "held" as const },
  ],
  members: [
    { name: "沈狂", realm: "金丹", skill: "裂山刀法", motive: "称霸渡口" },
    { name: "赵狠", realm: "筑基", skill: "断魂斩", motive: "攒钱赎身" },
    { name: "孙豹", realm: "筑基", skill: "伏击", motive: "替兄报仇" },
    { name: "钱鬼", realm: "练气", skill: "摸哨", motive: "贪图盐利" },
    { name: "周铁", realm: "练气", skill: "锻刀", motive: "打遍名刃" },
    { name: "吴六", realm: "后天", skill: "操舟", motive: "躲避官府" },
    { name: "郑七", realm: "后天", skill: "哨探", motive: "求口热饭" },
    { name: "冯八", realm: "后天", skill: "守门", motive: "报答沈狂" },
  ].map(member => ({ ...member, consent: true })),
  candidate: { name: "懦弱书生", realm: "凡人", skill: "吟诗", motive: "混口饭吃" },
};

describe("05 组织与组队 · 旧实现缺口锁定（预期先红）", () => {
  it("1. 不符合招人理念的候选人不应被自动无条件录用", () => {
    const planWithPolicy = {
      ...basePlan,
      recruitPolicy: { minRealm: "练气", requiredSkill: "刀" },
    };
    const state = found(JSON.stringify(planWithPolicy), {}, [], 1);
    advance(state, 2);
    expect(state.sheets["懦弱书生"]).toBeUndefined();
    expect((state.orders[0] as any).applications?.length).toBeGreaterThan(0);
    expect((state.orders[0] as any).applications?.[0].decision).toBe("rejected");
  });

  it("2. 成员应禁止千篇一律复制粘贴同一个 motive 和 skill", () => {
    const lazy = {
      ...basePlan,
      members: basePlan.members.map((m) => ({ ...m, motive: "求生", skill: "伐木" })),
    };
    expect(() => found(JSON.stringify(lazy), {}, [], 1)).toThrow();
  });

  it("3. 一人一牌一刀必须有凭证册与账本，且缺料时严禁凭空造物", () => {
    const poor = {
      ...basePlan,
      treasury: { silver: 0, materials: {}, source: "赤贫建派" },
    };
    const state = found(JSON.stringify(poor), {}, [], 1);
    advance(state, 2);
    expect(state.items).toHaveLength(0);
    const o = state.orders[0] as any;
    expect(o.ledger?.length).toBeGreaterThan(0);
    expect(o.shortages?.length).toBeGreaterThan(0);
    expect(Array.isArray(o.vouchers)).toBe(true);
  });

  it("4. 出队不应固定下一拍无条件全员平安归来并直接升一级", () => {
    const state = found(JSON.stringify(basePlan), {}, [], 1);
    for (let r = 2; r <= 20; r++) advance(state, r);
    const o = state.orders[0] as any;
    expect(o.expedition).toBeDefined();
    expect(o.phase).toBe("在外");
    advance(state, 21);
    expect(o.phase).toBe("交锋");
    advance(state, 22);
    expect(o.phase).toBe("归驻");
    expect(Array.isArray(o.ledger)).toBe(true);
    // 单次归队（+2 功）未达晋升阈值（3 功），不应直接直升到第 1 阶
    expect(state.sheets["赵狠"].merit).toBe(2);
    expect(state.sheets["赵狠"].rank).toBe("杂役刀手");
  });

  it("5. 存档读取应保留账本、凭证、招新政策与出勤详单", () => {
    const state = found(JSON.stringify(basePlan), {}, [], 1);
    const restored = readOrders(JSON.parse(JSON.stringify(state.orders)));
    expect((restored[0] as any).ledger).toBeDefined();
    expect((restored[0] as any).vouchers).toBeDefined();
    expect((restored[0] as any).treasury).toBeDefined();
  });
});
