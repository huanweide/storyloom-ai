import { describe, expect, it } from "vitest";
import {
  advance,
  canNegotiateJoinAt,
  discoverOrderSite,
  found,
  hasFactionClue,
  hearOrderRumor,
  orderNarrativeLines,
  orderPublicView,
  planOrderSite,
} from "./orders";

const homelessPlan = {
  name: "幽影门",
  creed: "来去无踪，只收懂潜行与暗器之人",
  style: "先匿后动，不轻示山门",
  ambition: "在北境隐秘落脚并建立情报网",
  ranks: ["暗哨", "执影", "堂主", "门主"],
  rankThresholds: [0, 3, 7, 14],
  mission: "探查商路落脚处",
  destination: "北岭",
  risk: 3,
  kit: [
    { name: "影纹腰牌", slot: "accessory" as const, kind: "token" as const, materials: { 黑铁: 1 }, labor: 1, work: 1 },
  ],
  recruitPolicy: { minRealm: "练气", requiredSkill: "潜|影|暗|刃|探", maxMembers: 16 },
  treasury: {
    silver: 60,
    materials: { 木料: 6, 石料: 6, 黑铁: 10 },
    source: "旧部潜蓄",
  },
  plannedSite: {
    name: "雾隐崖",
    kind: "main" as const,
    purpose: "隐秘总舵",
    costSilver: 15,
    costMaterials: { 木料: 2, 石料: 2 },
    buildRounds: 2,
  },
  members: [
    { name: "林夜", realm: "金丹", skill: "无影步", motive: "重立旧门", role: "leader" as const },
    { name: "苏砚", realm: "筑基", skill: "暗器千丝", motive: "追查灭门案", role: "steward" as const },
    { name: "顾舟", realm: "练气", skill: "潜行侦察", motive: "寻兄下落", role: "field" as const },
    { name: "韩默", realm: "练气", skill: "易容打探", motive: "躲避仇家", role: "field" as const },
    { name: "秦川", realm: "练气", skill: "机关锁钥", motive: "精进巧艺", role: "artisan" as const },
    { name: "陆羽", realm: "练气", skill: "暗哨预警", motive: "报恩林夜", role: "guard" as const },
    { name: "温简", realm: "练气", skill: "守门巡夜", motive: "安身立命", role: "guard" as const },
    { name: "杜霜", realm: "练气", skill: "飞刃截路", motive: "求银治病", role: "field" as const },
  ].map(member => ({ ...member, consent: true })),
  candidate: { name: "白影", realm: "练气", skill: "潜行窃听", motive: "求庇护" },
};

describe("05 势力多据点、未知据点、下回合迁入把守、开会议事与在场入门", () => {
  it("1. 允许先有势力卡而无已建据点；未知据点绝不泄密给玩家或非知情正文", () => {
    const state = found(JSON.stringify(homelessPlan), {}, [], 1);
    const o = state.orders[0];
    expect(o.sites).toEqual([]);
    const outsiderView = orderPublicView(o, {
      inside: false,
      local: false,
      playerName: "过客",
      sheets: state.sheets,
      items: state.items,
    });
    expect(outsiderView.base).toBe("");
    expect(JSON.stringify(outsiderView)).not.toContain("雾隐崖");
    const lines = orderNarrativeLines(state.orders, {
      place: "京城",
      words: "幽影门",
      playerName: "过客",
      myFactions: [],
      sheets: state.sheets,
      items: state.items,
    });
    expect(lines.join("\n")).not.toContain("雾隐崖");
  });

  it("2. 后台择机真实耗料建据点 → 完工当回合不迁入 → 下回合角色卡统一迁入、认知位置并留下把守（玩家仍不知）", () => {
    const state = found(JSON.stringify(homelessPlan), {}, [], 1);
    const o = state.orders[0];

    // 第2拍：耗银15、木料2、石料2，真实开工建造「雾隐崖」
    advance(state, 2);
    expect(o.sites.length).toBe(1);
    expect(o.sites[0].name).toBe("雾隐崖");
    expect(o.sites[0].status).toBe("building");
    expect(o.treasury.silver).toBe(45);
    expect(o.treasury.materials["木料"]).toBe(4);
    expect(o.treasury.materials["石料"]).toBe(4);

    // 第3拍：仍在施工
    advance(state, 3);
    expect(o.sites[0].status).toBe("building");

    // 第4拍：完工标记 active + pendingRally=true，但本回合尚未迁入！
    advance(state, 4);
    expect(o.sites[0].status).toBe("active");
    expect(o.sites[0].completedRound).toBe(4);
    expect(o.sites[0].pendingRally).toBe(true);
    expect(state.sheets["林夜"].location).not.toBe("雾隐崖");

    // 第5拍（下回合）：角色卡统一迁入宗门、认知到据点位置、留下护卫把守！
    advance(state, 5);
    expect(o.sites[0].pendingRally).toBe(false);
    expect(state.sheets["林夜"].location).toBe("雾隐崖");
    expect(state.sheets["苏砚"].location).toBe("雾隐崖");
    expect(state.sheets["林夜"].knownSites.some((k: any) => k.siteName === "雾隐崖")).toBe(true);
    expect(o.sites[0].knownBy).toContain("林夜");
    expect(o.sites[0].guards.length).toBeGreaterThanOrEqual(2);
    expect(o.sites[0].guards).toContain("陆羽");
    expect(o.sites[0].guards).toContain("温简");
    expect(state.sheets["陆羽"].guardingSite).toBe(o.sites[0].id);
    // 玩家尚未听说，绝不能泄露！
    expect(o.sites[0].discoveredBy).not.toContain("玩家甲");
    const hiddenView = orderPublicView(o, {
      inside: false,
      local: false,
      playerName: "玩家甲",
      sheets: state.sheets,
      items: state.items,
    });
    expect(JSON.stringify(hiddenView)).not.toContain("雾隐崖");
  });

  it("3. 一个门派支持多个据点，并会定期回来办公开会商议事件（把守者不动）", () => {
    const state = found(JSON.stringify(homelessPlan), {}, [], 1);
    const o = state.orders[0];
    for (let r = 2; r <= 6; r++) advance(state, r);
    expect(o.sites[0].status).toBe("active");

    // 立项第二个分舵据点
    const b = planOrderSite(
      o,
      { name: "芦苇暗桩", kind: "branch", purpose: "渡口联络点", costSilver: 10, costMaterials: { 木料: 2, 石料: 2 }, buildRounds: 2 },
      6
    );
    expect(b.ok).toBe(true);
    for (let r = 7; r <= 12; r++) advance(state, r);
    expect(o.sites.filter((s) => s.status === "active").length).toBe(2);
    // 会议记录已产生，且总舵把守者未被拉空
    expect(o.meetings.length).toBeGreaterThanOrEqual(1);
    expect(o.meetings[0].topic.length).toBeGreaterThan(0);
    expect(o.meetings[0].decision.length).toBeGreaterThan(0);
    expect(state.sheets["陆羽"].location).toBe("雾隐崖");
    expect(state.sheets["温简"].location).toBe("雾隐崖");
  });

  it("4. 取消远程帖子：必须先发现真实据点并亲赴现场有门人在场，才可当面商议入门", () => {
    const state = found(JSON.stringify(homelessPlan), {}, [], 1);
    const o = state.orders[0];
    for (let r = 2; r <= 5; r++) advance(state, r);

    // 未发现据点、不在现场、或在旅途中，全部拒绝！
    expect(canNegotiateJoinAt(o, "京城", false, state.sheets, "玩家甲").ok).toBe(false);
    expect(canNegotiateJoinAt(o, "雾隐崖", true, state.sheets, "玩家甲").ok).toBe(false);
    // 尚未听说发现该据点，哪怕误撞地名也不能绕过知情
    expect(canNegotiateJoinAt(o, "雾隐崖", false, state.sheets, "玩家甲").ok).toBe(false);

    // 真实发现线索 → 登记 discoveredBy 与 places.landmarks
    const places: any = { current: "雾隐崖", known: [], visits: {}, landmarks: [] };
    const disc = discoverOrderSite(o, "雾隐崖", "玩家甲", 5, "客栈听门人酒后说起", places);
    expect(disc.ok).toBe(true);
    expect(o.sites[0].discoveredBy).toContain("玩家甲");
    expect(places.landmarks).toContain("雾隐崖");

    // 此时玩家亲临真实据点且门人在场，允许当面商议入门！
    const okHere = canNegotiateJoinAt(o, "雾隐崖", false, state.sheets, "玩家甲");
    expect(okHere.ok).toBe(true);
    expect(okHere.hosts.length).toBeGreaterThan(0);
  });

  it("5. 无线索打听毫无用处，严禁白送规模、门人或秘密据点（拒绝得来全不费工夫）", () => {
    const state = found(JSON.stringify(homelessPlan), {}, [], 1);
    const o = state.orders[0];
    for (let r = 2; r <= 5; r++) advance(state, r);

    // 没有任何线索时：连打听 10 次也毫无所得，不泄露任何规模/真人/据点
    expect(hasFactionClue({ order: o, factionName: "幽影门", playerName: "路人乙", knownNames: [], events: [], facts: [], playerPlace: "京城" })).toBe(false);
    for (let i = 0; i < 10; i++) {
      const res = hearOrderRumor(o, "路人乙", state.sheets, { hasClue: false });
      expect(res.kind).toBe("none");
      expect(res.text).toBe("");
    }
    const v0 = orderPublicView(o, {
      inside: false,
      local: false,
      playerName: "路人乙",
      sheets: state.sheets,
      items: state.items,
      knownNames: [],
    });
    expect(v0.memberCount).toBeNull();
    expect(v0.sizeRumor).toBe("未详");
    expect(v0.knownPeople).toEqual([]);
    expect(v0.sitesKnown).toEqual([]);

    // 即使有真实外部线索（例如真的认识过某一位门人），仍不白送其余未闻成员与隐藏据点
    expect(hasFactionClue({ order: o, factionName: "幽影门", playerName: "路人乙", knownNames: ["林夜"], events: [], facts: [] })).toBe(true);
    const rWithClue = hearOrderRumor(o, "路人乙", state.sheets, { hasClue: true });
    expect(rWithClue.kind).toBe("none");
    const vWithOne = orderPublicView(o, {
      inside: false,
      local: false,
      playerName: "路人乙",
      sheets: state.sheets,
      items: state.items,
      knownNames: ["林夜"],
    });
    expect(vWithOne.knownPeople).toHaveLength(1);
    expect(vWithOne.knownPeople[0].name).toBe("林夜");
    expect(vWithOne.sitesKnown).toEqual([]);
    expect(vWithOne.sizeRumor).toBe("未详");
  });
});
