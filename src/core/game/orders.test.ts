import { describe, expect, it } from "vitest";
import { assess, checkResult } from "./order-guard";
import {
  advance,
  craftAndClaim,
  depositTreasury,
  dispatchOrder,
  enqueueCandidate,
  found,
  orderLedgerSummary,
  orderNarrativeLines,
  orderSupplyReport,
  readOrders,
  recallOrder,
  reconcileOrders,
  revokeVoucher,
} from "./orders";
import { mergeExtensions, parseExtensions } from "./session-extensions";

const sheets = { 甲: { realm: "凡人" }, 乙: { realm: "金丹", role: "掌门", location: "堂" } };
const poison = { name: "剧毒散", owner: "甲", quantity: 1, category: "consumable", source: "店", acquiredRound: 1 };
const input = { sheets, me: "甲", place: "堂", items: [poison], words: "毒死乙", target: "乙", round: 4 };

const woodPlan = {
  name: "山社",
  base: "青松谷",
  creed: "收肯动斧头的实干木工",
  style: "重诺踏实，量力出山",
  ambition: "开出翻越黑松岭的商道",
  ranks: ["学工", "师傅", "社长"],
  rankThresholds: [0, 3, 7],
  mission: "开路修栈",
  destination: "黑松岭",
  risk: 2,
  kit: [
    { name: "社牌", slot: "accessory" as const, kind: "token" as const, materials: { 木料: 1 }, labor: 1, work: 1 },
    { name: "开山斧", slot: "held" as const, kind: "weapon" as const, materials: { 精铁: 1 }, labor: 2, work: 1 },
  ],
  recruitPolicy: { minRealm: "凡人", requiredSkill: "木|伐|斧|修", maxMembers: 16 },
  treasury: {
    silver: 60,
    materials: { 木料: 12, 精铁: 12 },
    source: "社众合股自筹",
  },
  members: [
    { name: "甲", realm: "筑基", skill: "掌社统领", motive: "打通山道", role: "leader" as const },
    { name: "乙", realm: "练气", skill: "伐木开山", motive: "攒钱建屋", role: "field" as const },
    { name: "丙", realm: "练气", skill: "斧法破石", motive: "替父偿债", role: "field" as const },
    { name: "丁", realm: "后天", skill: "打磨木楔", motive: "学门手艺", role: "artisan" as const },
    { name: "戊", realm: "后天", skill: "测绘栈道", motive: "绘出舆图", role: "field" as const },
    { name: "己", realm: "后天", skill: "管账采买", motive: "安稳度日", role: "steward" as const },
    { name: "庚", realm: "练气", skill: "值守巡谷", motive: "报答社长", role: "guard" as const },
    { name: "辛", realm: "后天", skill: "看门护院", motive: "护住乡邻", role: "guard" as const },
  ].map(member => ({ ...member, consent: true })),
  candidate: { name: "壬", realm: "凡人", skill: "伐木学徒", motive: "学艺谋生" },
};

const xuanTianPlan = {
  name: "玄天宗",
  base: "黑石崖",
  creed: "只收敢提刀拼命的狠人，拒收畏死书生",
  style: "砍完人就跑，不恋战",
  ambition: "拿下芦花渡私盐航道",
  ranks: ["外刃", "悍刀", "执刃", "堂主", "宗主"],
  rankThresholds: [0, 3, 7, 13, 25],
  mission: "夜袭盐船劫货",
  destination: "芦花渡",
  risk: 3,
  kit: [
    { name: "玄天宗令牌", slot: "accessory" as const, kind: "token" as const, materials: { 铜料: 1 }, labor: 1, work: 1 },
    { name: "开山刀", slot: "held" as const, kind: "weapon" as const, materials: { 玄铁: 1 }, labor: 2, work: 1 },
  ],
  recruitPolicy: { minRealm: "练气", requiredSkill: "刀|斩|杀|武|战", maxMembers: 16 },
  treasury: {
    silver: 40,
    materials: { 铜料: 9, 玄铁: 9 },
    source: "旧寨积蓄与盐利",
  },
  members: [
    { name: "沈狂", realm: "金丹", skill: "裂山刀法", motive: "独霸渡口", role: "leader" as const },
    { name: "赵狠", realm: "筑基", skill: "断魂斩", motive: "攒银赎妹", role: "field" as const },
    { name: "孙豹", realm: "筑基", skill: "伏击刀", motive: "替兄报仇", role: "field" as const },
    { name: "钱鬼", realm: "练气", skill: "夜袭斩", motive: "贪图重赏", role: "field" as const },
    { name: "周铁", realm: "练气", skill: "锻刀淬刃", motive: "铸遍名刀", role: "artisan" as const },
    { name: "吴六", realm: "练气", skill: "操舟截船", motive: "躲避通缉", role: "field" as const },
    { name: "郑七", realm: "练气", skill: "哨探护门", motive: "有肉吃就行", role: "guard" as const },
    { name: "冯八", realm: "练气", skill: "重刀守寨", motive: "效忠沈狂", role: "guard" as const },
  ].map(member => ({ ...member, consent: true })),
  candidate: { name: "酸腐书生", realm: "凡人", skill: "诗词歌赋", motive: "混口热饭" },
};

describe("06 防护回归（保持不动）", () => {
  it("强者不能被口述、补丁、借来的毒或异地准备杀死", () => {
    const g = assess(input);
    expect(g.blocked.has("乙")).toBe(true);
    expect(checkResult(g, "乙当场暴毙", [])).toBeTruthy();
    expect(checkResult(g, "没能得手", ["乙"])).toBeTruthy();
    expect(checkResult(g, "乙避开毒酒", [])).toBeFalsy();
    for (const patch of [{ place: "别处" }, { items: [{ ...poison, owner: "乙" }] }, { items: [] }]) {
      expect(assess({ ...input, ...patch, prepared: g.next }).blocked.has("乙")).toBe(true);
    }
  });

  it("真实准备、同场和本事允许有条件胜负", () => {
    const skilled = { ...input, sheets: { ...sheets, 甲: { realm: "元婴" } } };
    const prepared = assess({ ...skilled, words: "对乙备毒" }).next;
    expect(prepared).toBeTruthy();
    expect(assess({ ...skilled, prepared, round: 5 }).blocked.has("乙")).toBe(false);
  });

  it("旁人不能替已经满足条件的目标挡判", () => {
    const g = assess({ ...input, words: "击杀乙", sheets: { ...sheets, 甲: { realm: "元婴" }, 丙: { role: "宗主" } } });
    expect(checkResult(g, "乙身亡 丧命", ["乙"])).toBeFalsy();
  });
});

describe("05 组织与组队 · 核心机制", () => {
  it("拒绝空模型、冒名、重复、空壳与既有势力冲突", () => {
    for (const p of [
      "",
      "{}",
      JSON.stringify({ ...woodPlan, members: woodPlan.members.slice(0, 2) }),
      JSON.stringify({ ...woodPlan, candidate: woodPlan.members[0] }),
    ]) {
      expect(() => found(p, {}, [], 1)).toThrow();
    }
    expect(() => found(JSON.stringify(woodPlan), sheets, [], 1)).toThrow();
    expect(() => found(JSON.stringify(woodPlan), {}, [], 1, ["山社"])).toThrow();
  });

  it("不同组织可不配装，且保留多样性", () => {
    const school = {
      ...woodPlan,
      name: "青灯义塾",
      creed: "收肯静心读书的教席",
      mission: "巡乡授书",
      kit: [],
    };
    const state = found(JSON.stringify(school), {}, [], 1);
    advance(state, 2);
    expect(state.items).toEqual([]);
    expect(state.orders[0].vouchers).toEqual([]);
  });

  it("工期、招新、多拍出勤、战果、长期晋升与读档一致", () => {
    const state = found(JSON.stringify(woodPlan), {}, [], 1);
    for (let r = 2; r <= 19; r++) advance(state, r);
    expect(state.items).toHaveLength(18);
    expect(new Set(state.items.map((i) => i.craft?.id)).size).toBe(18);
    expect(state.items.every((i) => i.equipped && i.owner === i.craft?.maker)).toBe(true);

    const summary = orderLedgerSummary(state.orders[0], state.items, state.sheets);
    expect(summary.balanced).toBe(true);
    expect(summary.issuedCount).toBe(18);
    expect(summary.physicalCount).toBe(18);
    expect(summary.wornCount).toBe(18);
    expect(summary.spentSilver).toBe(9 * 3); // 每人木料工钱1+精铁工钱2

    // 第20拍出发 → 第21拍交锋 → 第22拍结算归驻（不再固定下一拍直接回撤记功）
    advance(state, 20);
    expect(state.orders[0].phase).toBe("在外");
    advance(state, 21);
    expect(state.orders[0].phase).toBe("交锋");
    advance(state, 22);
    expect(state.orders[0].phase).toBe("归驻");
    expect(state.sheets["乙"].location).toBe("青松谷");
    expect(state.sheets["乙"].merit).toBe(2);
    expect(state.sheets["乙"].rank).toBe("学工"); // 未达门槛 3，不跳级

    // 再出勤一次并胜利，功绩 4 >= 3 才晋升「师傅」
    const d2 = dispatchOrder(
      state,
      { orderName: "山社", actorName: "甲", selectedMembers: ["乙", "丙"], mission: "再修石桥", destination: "黑松岭", duration: 2, risk: 2 },
      23
    );
    expect(d2.ok).toBe(true);
    advance(state, 24);
    expect(state.orders[0].phase).toBe("交锋");
    advance(state, 25, { forcedOutcome: "victory" });
    expect(state.sheets["乙"].merit).toBe(4);
    expect(state.sheets["乙"].rank).toBe("师傅");

    // 读档往返不丢失账本、凭证与历史
    const roundTripped = parseExtensions(mergeExtensions({}, { orders: state.orders })).orders!;
    expect(roundTripped[0].ledger.length).toBe(state.orders[0].ledger.length);
    expect(roundTripped[0].vouchers.length).toBe(18);
    expect(roundTripped[0].history.length).toBe(2);
    expect(readOrders([{}])).toEqual([]);
  });

  it("玄天宗：一人一牌一刀、拒绝不适格新人、失牌转手不授职权、挂失重造耗料与幂等防重", () => {
    const state = found(JSON.stringify(xuanTianPlan), {}, [], 1);
    const o = state.orders[0];

    // 1. 不符合招人理念的酸腐书生被拒，绝不自动入册
    advance(state, 2);
    expect(state.sheets["酸腐书生"]).toBeUndefined();
    expect(o.rejectedNames).toContain("酸腐书生");

    // 2. 动态补充合格新人，下一拍会被录用
    const enq = enqueueCandidate(o, { name: "刀疤九", realm: "练气", skill: "快刀", motive: "求银买药" }, state.sheets, 2);
    expect(enq.ok).toBe(true);
    advance(state, 3);
    expect(state.sheets["刀疤九"]).toBeDefined();
    expect(state.sheets["刀疤九"].rank).toBe("外刃");

    // 3. 同一成员重复请求打造（幂等性）绝不双造双扣
    const beforeSilver = o.treasury.silver;
    const beforeCopper = o.treasury.materials["铜料"] || 0;
    const c1 = craftAndClaim(state, o.id, "刀疤九", "accessory", 3, { requestId: "req-knife-9-token" });
    const c2 = craftAndClaim(state, o.id, "刀疤九", "accessory", 3, { requestId: "req-knife-9-token" });
    expect(c1.ok).toBe(true);
    expect(c2.ok && c2.idempotent).toBe(true);
    expect(o.treasury.silver).toBe(beforeSilver - 1);
    expect(o.treasury.materials["铜料"]).toBe(beforeCopper - 1);
    expect(state.items.filter((i) => i.owner === "刀疤九" && i.name === "玄天宗令牌")).toHaveLength(1);

    // 4. 令牌落入外客手中：核账标记 transferred，外客绝不获得宗门身份，原主卸下且无法出队
    const tokenItem = state.items.find((i) => i.craft?.id === c1.voucher!.craftId)!;
    tokenItem.owner = "路人甲";
    const rec = reconcileOrders(state, 4);
    expect(rec.changed).toBe(true);
    expect(c1.voucher!.status).toBe("transferred");
    expect(c1.voucher!.actualOwner).toBe("路人甲");
    expect(state.sheets["路人甲"]).toBeUndefined();
    expect(state.sheets["刀疤九"].attire?.worn?.accessory).toBeUndefined();

    // 5. 挂失撤销旧凭证不自动补发；缺料时严禁凭空重造
    const rev = revokeVoucher(state, o.id, c1.voucher!.id, "沈狂", 4, "被夺失窃");
    expect(rev.ok).toBe(true);
    expect(c1.voucher!.status).toBe("revoked");
    o.treasury.materials["铜料"] = 0;
    const failRemake = craftAndClaim(state, o.id, "刀疤九", "accessory", 4);
    expect(failRemake.ok).toBe(false);
    expect(failRemake.shortage?.reason).toContain("缺铜料");

    // 6. 商路供需报告能看到精确缺口；门外视角不泄露首领野心
    const supply = orderSupplyReport(o);
    expect(supply.materialDemand["铜料"]).toBeGreaterThanOrEqual(1);
    const outsiderLines = orderNarrativeLines(state.orders, {
      place: "黑石崖",
      words: "玄天宗",
      playerName: "过客",
      myFactions: [],
      sheets: state.sheets,
      items: state.items,
    });
    expect(outsiderLines.join("\n")).not.toContain("拿下芦花渡私盐航道");
    const insiderLines = orderNarrativeLines(state.orders, {
      place: "黑石崖",
      words: "玄天宗",
      playerName: "赵狠",
      myFactions: [{ name: "玄天宗", contribution: 0, rank: "外刃", joinedRound: 1 }],
      sheets: state.sheets,
      items: state.items,
    });
    expect(insiderLines.join("\n")).toContain("缺料");

    // 7. 补料后重造成功（编号递增不冲突）
    depositTreasury(o, { materials: { 铜料: 1 }, silver: 2, source: "行商购入", actor: "沈狂", round: 5 });
    const okRemake = craftAndClaim(state, o.id, "刀疤九", "accessory", 5);
    expect(okRemake.ok).toBe(true);
    expect(okRemake.item!.craft!.id).toContain("#2");
  });

  it("自由选队、护卫保底、提前撤回不记大功、失利扣功负伤、死者不出队", () => {
    const state = found(JSON.stringify(xuanTianPlan), {}, [], 1);
    const o = state.orders[0];
    // 给全员补齐配装（去掉候选人避免干扰）
    o.candidates = [];
    for (const m of o.members) {
      for (const k of o.kit) {
        craftAndClaim(state, o.id, m.name, k.slot, 2);
      }
    }
    // 死者不出队
    state.sheets["钱鬼"].dead = true;
    expect(
      dispatchOrder(state, { orderName: "玄天宗", actorName: "沈狂", selectedMembers: ["钱鬼"], mission: "劫船", destination: "芦花渡" }, 3).ok
    ).toBe(false);

    // 自由选队：只带赵狠与孙豹去“砍完就跑”
    const d = dispatchOrder(
      state,
      { orderName: "玄天宗", actorName: "沈狂", selectedMembers: ["赵狠", "孙豹"], mission: "砍完就跑", destination: "芦花渡", duration: 3, risk: 4 },
      3
    );
    expect(d.ok).toBe(true);
    expect(o.team).toEqual(["赵狠", "孙豹"]);
    expect(state.sheets["赵狠"].location).toBe("芦花渡");
    expect(state.sheets["郑七"].location).toBe("黑石崖"); // 留守不动

    // 提前撤回：保全性命、不记功、耐久损耗一次
    const recall = recallOrder(state, "玄天宗", "沈狂", 4, "官兵来援先撤");
    expect(recall.ok).toBe(true);
    expect(o.phase).toBe("归驻");
    expect(state.sheets["赵狠"].location).toBe("黑石崖");
    expect(state.sheets["赵狠"].merit).toBe(0);
    const blade = state.items.find((i) => i.owner === "赵狠" && i.name === "开山刀")!;
    expect(blade.craft!.durability).toBeLessThan(100);

    // 失利战果：记过且队末负伤
    const d2 = dispatchOrder(
      state,
      { orderName: "玄天宗", actorName: "沈狂", selectedMembers: ["赵狠", "孙豹"], mission: "硬闯官仓", destination: "县衙", duration: 2, risk: 9 },
      5
    );
    expect(d2.ok).toBe(true);
    advance(state, 6);
    advance(state, 7, { forcedOutcome: "defeat" });
    expect(o.phase).toBe("归驻");
    expect(state.sheets["孙豹"].injured).toBe(true);
    expect(o.history.at(-1)?.outcome).toBe("defeat");
  });
});
