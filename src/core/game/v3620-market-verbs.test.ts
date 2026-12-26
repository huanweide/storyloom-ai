import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import {
  MARKET_PRESETS, createMarketState, startMarket, tickMarket, clampH, quoteFor, quoteAll, pawnTicket,
  itemBaseValue, breakthroughPrice, wageIndex, monthlyWage, rollItemQuality, buildingNotice, buildMarketBoard,
  detectWealthSurge, normalizeMarketState, EVENT_RULES, OPENING_PURSE, H_MIN, H_MAX, gradeMult,
} from "./market-ledger";
import {
  buildVerbMenu, resolveVerb, stageFromAttempts, stageName, stealCaughtChance, threatSucceeds,
  normalizeVerbState, applyVerbOutcome, VERB_DEFS, isPrivate, type VerbContext, type VerbState,
} from "./verb-core";

const started = (preset: "bountiful" | "normal" | "tight" = "normal") => startMarket(createMarketState(preset), preset);
const ctxOf = (over: Partial<VerbContext> = {}, target: Partial<VerbContext["target"]> = {}): VerbContext => ({
  actor: { name: "阮白", power: 30 },
  target: { id: "青鸾", name: "青鸾", kind: "npc", alive: true, present: true, trust: 0, power: 60, tell: "她袖口沾着药渍", ...target },
  stage: 2,
  hasGift: true,
  ...over,
});

describe("市道 · 定价铁律", () => {
  it("品级每阶约四倍，底价 B=round(A×G×T)，同阶品相差不超过上下限", () => {
    expect(gradeMult("mortal")).toBe(0.25);
    expect(gradeMult("immortal") / gradeMult("peak")).toBe(4);
    expect(itemBaseValue("herb", "low", 1)).toBe(8);
    expect(itemBaseValue("weapon", "high", 1)).toBe(200 * 16);
    expect(itemBaseValue("pill", "mid", 1.2)).toBe(Math.round(12 * 4 * 1.2));
    expect(itemBaseValue("robe", "low", 0.2)).toBe(Math.round(160 * 0.6));
    expect(itemBaseValue("robe", "low", 9)).toBe(Math.round(160 * 2.4));
  });

  it("买进向上取整、卖出向下取整；同价渠道顺序 retail ≥ wholesale ≥ recycle ≥ pawnDead ≥ pawnAlive ≥ fence", () => {
    expect(quoteFor(8, 1, "retail")).toBe(8);
    expect(quoteFor(9, 0.9, "retail")).toBe(9);
    expect(quoteFor(10, 1, "retail")).toBe(10);
    expect(quoteFor(9, 0.9, "recycle")).toBe(4);
    expect(quoteFor(10, 1, "recycle")).toBe(5);
    for (const base of [1, 3, 8, 9, 12, 45, 120, 200, 3200]) {
      for (const h of [H_MIN, 0.9, 1, 1.15, H_MAX]) {
        const q = Object.fromEntries(quoteAll(base, h).map((r) => [r.channel, r.price])) as Record<string, number>;
        expect(q.retail).toBeGreaterThanOrEqual(q.wholesale);
        expect(q.wholesale).toBeGreaterThanOrEqual(q.recycle);
        expect(q.recycle).toBeGreaterThanOrEqual(q.pawnDead);
        expect(q.pawnDead).toBeGreaterThanOrEqual(q.pawnAlive);
        expect(q.pawnAlive).toBeGreaterThanOrEqual(q.fence);
        expect(q.retail).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("铺风只影响玩家店铺；活当当票三旬可赎、赎金多一成利", () => {
    const fair = quoteFor(100, 1, "retail", 1);
    const sharp = quoteFor(100, 1, "retail", 1.08);
    const thrift = quoteFor(100, 1, "retail", 0.95);
    expect(sharp).toBeGreaterThan(fair);
    expect(thrift).toBeLessThan(fair);
    const t = pawnTicket(100, 1);
    expect(t.loan).toBe(35);
    expect(t.fee).toBe(4);
    expect(t.redeem).toBe(39);
  });

  it("破境物另走稀缺阶梯：筑基丹 1200×H 向上取整", () => {
    expect(breakthroughPrice(1200, 1)).toBe(1200);
    expect(breakthroughPrice(8000, 1.15)).toBe(9200);
    expect(breakthroughPrice(40000, 0.85)).toBe(34000);
  });
});

describe("市道 · 开局锁卷与明面行情", () => {
  it("开局三档年景可选；开市后换年景无效", () => {
    const s0 = createMarketState("normal");
    expect(s0.started).toBe(false);
    const s1 = startMarket(s0, "bountiful");
    expect(s1.started).toBe(true);
    expect(s1.H).toBe(MARKET_PRESETS.bountiful.H);
    const s2 = startMarket(s1, "tight");
    expect(s2).toBe(s1);
    expect(s2.H).toBe(0.9);
    expect(s2.preset).toBe("bountiful");
    expect(startMarket(s0, "tight").H).toBe(1.15);
  });

  it("行情只按公开事件表每旬变一次，并夹在 0.85–1.30", () => {
    const s = started();
    const r = tickMarket(s, { day: 10, wallet: 100, events: ["大灾"] });
    expect(r.HAfter).toBeCloseTo(1.1, 5);
    expect(r.state.lastTickDay).toBe(10);
    expect(r.notes.join("")).toContain("大灾");
    expect(clampH(9)).toBe(H_MAX);
    expect(clampH(-9)).toBe(H_MIN);
    const big = tickMarket(s, { day: 10, wallet: 100, events: ["大灾", "兵祸", "大灾", "兵祸"] });
    expect(big.HAfter).toBe(H_MAX);
    const low = tickMarket(started("tight"), { day: 10, wallet: 100, events: ["大熟", "大熟", "小丰", "小丰"] });
    expect(low.HAfter).toBe(H_MIN);
    expect(Object.keys(EVENT_RULES)).toEqual(expect.arrayContaining(["大熟", "小灾", "兵祸"]));
  });

  it("不到一旬不重开市；认不出的世道字眼忽略", () => {
    const s = started();
    const a = tickMarket(s, { day: 10, wallet: 100, events: ["大灾"] });
    const b = tickMarket(a.state, { day: 12, wallet: 100, events: ["大熟", "天降红包"] as any });
    expect(b.HAfter).toBeCloseTo(1.1, 5);
    expect(b.state.lastTickDay).toBe(10);
  });

  it("未开市时 tick 不动行情；告示写明买价/卖价/渠道/工钱/行情三事", () => {
    const s0 = createMarketState();
    const r = tickMarket(s0, { day: 1, wallet: 500 });
    expect(r.changed).toBe(false);
    expect(r.HAfter).toBe(1);
    const notice = buildingNotice("normal").join("\n");
    expect(notice).toContain(`盘缠 ${OPENING_PURSE} 灵石`);
    expect(notice).toContain("向上取整");
    expect(notice).toContain("向下取整");
    expect(notice).toContain("当铺活当");
    expect(notice).toContain("黑市销赃");
    expect(notice).toContain("工钱");
    expect(notice).toContain("谁也不能花钱改行情");
    expect(buildMarketBoard(s0, 120)).toContain("尚未开市");
  });
});

describe("市道 · 暗处财富检测（不公开阈值，只通过行情/成色/工钱生效）", () => {
  it("正常攒钱不升温；三日内暴涨越过限度就升温一档，同时抬行情、品相、工钱", () => {
    const s = started("bountiful");
    const a = tickMarket(s, { day: 1, wallet: 120 });
    expect(a.state.anchorWealth).toBe(120);
    expect(a.state.level).toBe(0);
    const calm = tickMarket(a.state, { day: 2, wallet: 150 });
    expect(calm.bloomed).toBe(false);
    expect(calm.state.level).toBe(0);
    const hot = tickMarket(calm.state, { day: 3, wallet: 700 });
    expect(hot.bloomed).toBe(true);
    expect(hot.state.level).toBe(1);
    expect(hot.HAfter).toBeCloseTo(0.95, 5);
    expect(hot.HAfter).toBeGreaterThan(hot.HBefore);
    expect(hot.notes.join("")).not.toContain("检测");
    expect(hot.notes.join("")).toContain("工钱");
    // 相同价格档，更热的市面给更好的新货品相
    expect(rollItemQuality({ level: 1 }, 0.5)).toBeGreaterThan(rollItemQuality({ level: 0 }, 0.5));
    // 全区域工钱一起涨
    expect(monthlyWage(200, { H: 0.95, level: 1 })).toBeGreaterThan(monthlyWage(200, { H: 0.9, level: 0 }));
    expect(wageIndex({ H: 0.95, level: 1 })).toBeGreaterThan(wageIndex({ H: 0.9, level: 0 }));
  });

  it("检测纯函数：窗口外不算、增益不够不算、硬线也算", () => {
    expect(detectWealthSurge(100, 1, 2, 520).surged).toBe(true);
    expect(detectWealthSurge(100, 1, 2, 480).surged).toBe(false); // 增益不足 400
    expect(detectWealthSurge(100, 1, 20, 2000).surged).toBe(true); // 倍数到硬线且增益足
    expect(detectWealthSurge(null, null, 1, 999).surged).toBe(false);
  });

  it("玩家余额与名下物流通价合计都计入财富；升温后重置锚点，不靠一次暴富反复升温", () => {
    const r0 = started();
    const a = tickMarket(r0, { day: 1, wallet: 100, holdingsValue: 0 });
    const hot = tickMarket(a.state, { day: 2, wallet: 200, holdingsValue: 500 });
    expect(hot.bloomed).toBe(true);
    const again = tickMarket(hot.state, { day: 2, wallet: 200, holdingsValue: 500 });
    expect(again.bloomed).toBe(false);
    expect(again.state.level).toBe(1);
  });

  it("市面温度最多三档；到顶后行情仍不越 1.30 上限，也绝不动玩家余额", () => {
    let s = tickMarket(started("tight"), { day: 1, wallet: 100 }).state;
    let wallet = 100;
    for (let i = 0; i < 6; i++) {
      s = tickMarket(s, { day: 2 + i, wallet }).state;
      wallet *= 3;
      const r = tickMarket(s, { day: 2 + i, wallet });
      s = r.state;
    }
    expect(s.level).toBe(3);
    expect(s.H).toBeLessThanOrEqual(H_MAX);
    expect(wallet).toBeGreaterThan(100);
    expect(rollItemQuality({ level: 3 }, 0.5)).toBeCloseTo(1.69, 5);
    expect(rollItemQuality({ level: 3 }, 9)).toBeLessThanOrEqual(2.4);
  });

  it("归一函数吃垃圾不崩；老档没有 market 就是未开市", () => {
    const n = normalizeMarketState({ preset: "???", H: 99, level: 99, lastEvents: ["大熟", "不存在"] });
    expect(n.preset).toBe("normal");
    expect(n.H).toBe(H_MAX);
    expect(n.level).toBe(3);
    expect(n.lastEvents).toEqual(["大熟"]);
    expect(normalizeMarketState(null).started).toBe(false);
  });
});

describe("市道 · 给提示词的事实板", () => {
  it("已开市的事实板带行情、工钱、品相，并写死不得改价", () => {
    const s = tickMarket(started("bountiful"), { day: 1, wallet: 120 }).state;
    const b = buildMarketBoard(s, 120);
    expect(b).toContain("×0.90");
    expect(b).toContain("钱囊：120");
    expect(b).toContain("工钱指数");
    expect(b).toContain("不得改数");
    expect(b).toContain("不得承诺赊账");
  });
});

describe("通用交互 · 渐进式动词菜单", () => {
  it("阶段由交互次数推进：三次一档，最高四档", () => {
    expect(stageFromAttempts(0)).toBe(1);
    expect(stageFromAttempts(2)).toBe(1);
    expect(stageFromAttempts(3)).toBe(2);
    expect(stageFromAttempts(6)).toBe(3);
    expect(stageFromAttempts(9)).toBe(4);
    expect(stageFromAttempts(999)).toBe(4);
    expect(stageName(1)).toBe("初见");
    expect(stageName(4)).toBe("熟络");
  });

  it("初见就能看、说、打听、赠予、触碰、邀请、走；极端四件锁到阶段 2 以后，未到阶段完全不出现", () => {
    // 2026-12-26：v3.106 起日常往来（打听/赠予/触碰/邀请）的 minStage 降回 1，初见即开放；
    // 偷窃/威胁/羁留/越界仍是 minStage 3，阶段 2 也见不到。
    const one = buildVerbMenu(ctxOf({ stage: 1 }));
    expect(one.groups.flatMap((g) => g.verbs).map((v) => v.id)).toEqual(["look", "talk", "ask", "gift", "touch", "invite", "leave"]);
    const two = buildVerbMenu(ctxOf({ stage: 2 }));
    const ids2 = two.groups.flatMap((g) => g.verbs).map((v) => v.id);
    expect(ids2).toEqual(["look", "talk", "ask", "gift", "touch", "invite", "leave"]);
    const three = buildVerbMenu(ctxOf({ stage: 3 }));
    const ids3 = three.groups.flatMap((g) => g.verbs).map((v) => v.id);
    expect(ids3).toEqual(["look", "talk", "ask", "gift", "touch", "invite", "steal", "threaten", "detain", "crossline", "leave"]);
    expect(ids3.filter((id) => !ids2.includes(id))).toEqual(["steal", "threaten", "detain", "crossline"]);
    expect(three.groups.map((g) => g.name)).toEqual(["交流", "行动", "极端", "离开"]);
    expect(VERB_DEFS.length).toBeGreaterThanOrEqual(12);
  });

  it("渐进阶段3：越界/羁留灰显可见并写明还差什么；条件满足后解禁", () => {
    const s3 = buildVerbMenu(ctxOf({ stage: 3 }, { trust: 40, alone: false }));
    const deep = s3.groups.find((g) => g.name === "极端")!.verbs;
    const detain = deep.find((v) => v.id === "detain")!;
    expect(detain.enabled).toBe(false);
    expect(detain.reason).toContain("旁人");
    expect(s3.greyCount).toBeGreaterThanOrEqual(2);
    const okay = buildVerbMenu(ctxOf({ stage: 3, privateWith: "青鸾" }, { trust: 30 }));
    const deep2 = okay.groups.find((g) => g.name === "极端")!.verbs;
    expect(deep2.find((v) => v.id === "detain")!.enabled).toBe(true);
    expect(deep2.find((v) => v.id === "crossline")!.enabled).toBe(true);
    const lowTrust = buildVerbMenu(ctxOf({ stage: 3, privateWith: "青鸾" }, { trust: 10 }));
    expect(lowTrust.groups.flatMap((g) => g.verbs).find((v) => v.id === "crossline")!.reason).toContain("信你");
  });

  it("物体与地点各用各的动词；空行囊/拿不走/身上没东西时灰显", () => {
    const item = buildVerbMenu(ctxOf({ stage: 4 }, { id: "丹瓶", name: "丹瓶", kind: "item", takeable: false }));
    expect(item.groups.flatMap((g) => g.verbs).map((v) => `${v.id}:${v.enabled}`)).toEqual(["look:true", "take:false", "leave:true"]);
    const place = buildVerbMenu(ctxOf({ stage: 1 }, { id: "坊市", name: "坊市", kind: "place" }));
    expect(place.groups.flatMap((g) => g.verbs).map((v) => v.id)).toEqual(["look", "leave"]);
    const noGift = buildVerbMenu(ctxOf({ stage: 2, hasGift: false }));
    expect(noGift.groups.flatMap((g) => g.verbs).find((v) => v.id === "gift")!.enabled).toBe(false);
    const empty = buildVerbMenu(ctxOf({ stage: 3 }, { money: 0, hasItems: false }));
    expect(empty.groups.flatMap((g) => g.verbs).find((v) => v.id === "steal")!.reason).toContain("没什么可摸");
    expect(isPrivate(ctxOf({ privateWith: "青鸾" }))).toBe(true);
  });
});

describe("通用交互 · 确定性后果结算", () => {
  it("观察与交谈给出线索；赠予真的改信任、动物品", () => {
    const c = ctxOf();
    const look = resolveVerb({ verb: "look", ctx: c, day: 5 });
    expect(look.status).toBe("done");
    expect(look.line).toContain("药渍");
    const talk = resolveVerb({ verb: "talk", ctx: c });
    expect(talk.status).toBe("continued");
    expect(talk.trustDelta).toBe(1);
    expect(talk.intent).toContain("青鸾");
    const gift = resolveVerb({ verb: "gift", ctx: c, itemName: "回春丹" });
    expect(gift.status).toBe("done");
    expect(gift.trustDelta).toBe(6);
    expect(gift.itemMoved).toBe("回春丹");
    expect(gift.facts[0].summary).toContain("回春丹");
  });

  it("触碰：人前被躲开；独处但交情浅被挡；独处且够信任才容许", () => {
    const pub = resolveVerb({ verb: "touch", ctx: ctxOf() });
    expect(pub.status).toBe("refused");
    expect(pub.trustDelta).toBe(-2);
    const shy = resolveVerb({ verb: "touch", ctx: ctxOf({ privateWith: "青鸾" }, { trust: 5 }) });
    expect(shy.status).toBe("refused");
    expect(shy.trustDelta).toBe(-1);
    const okay = resolveVerb({ verb: "touch", ctx: ctxOf({ privateWith: "青鸾" }, { trust: 20 }) });
    expect(okay.status).toBe("done");
    expect(okay.trustDelta).toBe(3);
  });

  it("邀请：交情浅被婉拒；到线才肯换清静处；已死的人请不动", () => {
    expect(resolveVerb({ verb: "invite", ctx: ctxOf({ stage: 3 }, { trust: 11 }) }).status).toBe("refused");
    const ok = resolveVerb({ verb: "invite", ctx: ctxOf({ stage: 3 }, { trust: 12 }) });
    expect(ok.status).toBe("done");
    expect(ok.privateWith).toBe("青鸾");
    expect(resolveVerb({ verb: "invite", ctx: ctxOf({ stage: 3 }, { alive: false }) }).line).toContain("不在");
  });

  it("偷窃：修为不如对方九成失手；修为更高才有一线顺手；失手当场结仇", () => {
    expect(stealCaughtChance(30, 60)).toBe(0.9);
    expect(stealCaughtChance(90, 60)).toBeLessThan(0.35);
    const weak = ctxOf({ stage: 3, actor: { name: "阮白", power: 30 } }, { trust: 5, money: 20 });
    const caught = resolveVerb({ verb: "steal", ctx: weak, roll: 0.5 });
    expect(caught.status).toBe("caught");
    expect(caught.trustDelta).toBe(-20);
    expect(caught.moneyDelta).toBe(0);
    const lucky = resolveVerb({ verb: "steal", ctx: weak, roll: 0.95 });
    expect(lucky.status).toBe("done");
    const skilled = ctxOf({ stage: 3, actor: { name: "阮白", power: 100 } }, { money: 40, power: 60 });
    const got = resolveVerb({ verb: "steal", ctx: skilled, roll: 0.5 });
    expect(got.status).toBe("done");
    expect(got.moneyDelta).toBe(40);
    expect(got.line).toContain("40 灵石");
  });

  it("威胁：修为至少压过对方一成；压不住反结怨", () => {
    expect(threatSucceeds(60, 60)).toBe(false);
    expect(threatSucceeds(66, 60)).toBe(true);
    const weak = resolveVerb({ verb: "threaten", ctx: ctxOf({ stage: 3, actor: { name: "阮白", power: 30 } }) });
    expect(weak.status).toBe("refused");
    expect(weak.trustDelta).toBe(-8);
    const strong = resolveVerb({ verb: "threaten", ctx: ctxOf({ stage: 3, actor: { name: "阮白", power: 90 } }) });
    expect(strong.status).toBe("done");
    expect(strong.fearDelta).toBe(10);
    expect(strong.trustDelta).toBe(-4);
  });

  it("羁留与越界：灰显时被拒；独处且足够信任才打开叙事（她愿意，不写成强迫）", () => {
    const grey = resolveVerb({ verb: "detain", ctx: ctxOf({ stage: 3 }) });
    expect(grey.status).toBe("refused");
    const deep = ctxOf({ stage: 3, privateWith: "青鸾" }, { trust: 30 });
    const detain = resolveVerb({ verb: "detain", ctx: deep });
    expect(detain.status).toBe("opened");
    expect(detain.intent).toContain("拦住青鸾");
    expect(detain.intent).not.toMatch(/不许写成|按她的性子/);
    const cross = resolveVerb({ verb: "crossline", ctx: deep });
    expect(cross.status).toBe("opened");
    expect(cross.intent).toContain("靠近青鸾");
    expect(cross.line).toContain("她自己的选择");
  });

  it("拿取物件与离开：离开断开独处、不计数", () => {
    const take = resolveVerb({ verb: "take", ctx: ctxOf({ stage: 1 }, { id: "瓶", name: "丹瓶", kind: "item" }), itemName: "丹瓶" });
    expect(take.status).toBe("done");
    expect(take.itemMoved).toBe("丹瓶");
    const leave = resolveVerb({ verb: "leave", ctx: ctxOf({ privateWith: "青鸾" }) });
    expect(leave.status).toBe("done");
    expect(leave.privateWith).toBeNull();
    expect(leave.countsAttempt).toBe(false);
  });

  it("写回状态：三次有效尝试升一档；信任累计；独处状态跟结果走；事实留给世界读", () => {
    let st: VerbState = normalizeVerbState(null);
    expect(st).toEqual({ stage: 1, attempts: 0, trust: {}, facts: [], privateWith: null });
    const c = ctxOf({ stage: 1 });
    for (let i = 0; i < 3; i++) st = applyVerbOutcome(st, "青鸾", resolveVerb({ verb: "look", ctx: c }));
    expect(st.attempts).toBe(3);
    expect(st.stage).toBe(2);
    expect(st.facts.length).toBe(3);
    const g = applyVerbOutcome(st, "青鸾", resolveVerb({ verb: "gift", ctx: ctxOf({ stage: 2 }), itemName: "丹药" }));
    expect(g.trust["青鸾"]).toBe(6);
    const inv = applyVerbOutcome(g, "青鸾", resolveVerb({ verb: "invite", ctx: ctxOf({ stage: 3 }, { trust: 12 }) }));
    expect(inv.privateWith).toBe("青鸾");
    const out = applyVerbOutcome(inv, "青鸾", resolveVerb({ verb: "leave", ctx: ctxOf({ stage: 3, privateWith: "青鸾" }) }));
    expect(out.privateWith).toBeNull();
    expect(normalizeVerbState({ trust: { a: 999 }, attempts: -5, facts: "x" }).trust.a).toBe(100);
  });
});

describe("v3.62.0 · v3.62 接线与存档往返", () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

  it("市道与通用交互的状态经过 mergeExtensions 往返不丢", () => {
    const merged = mergeExtensions({ economy: { wallet: { amount: 464, currency: "灵石" } } }, {
      market: startMarket(createMarketState("tight"), "tight"),
      verbs: normalizeVerbState({ attempts: 3, trust: { 顾砚: 18 }, privateWith: "顾砚", facts: [{ kind: "verb", actor: "阮白", verb: "look", targetId: "顾砚", targetName: "顾砚", summary: "观察" }] }),
    });
    const back = parseExtensions(merged);
    expect(back.market?.started).toBe(true);
    expect(back.market?.H).toBe(1.15);
    expect(back.market?.preset).toBe("tight");
    expect(back.verbs?.stage).toBe(2);
    expect(back.verbs?.trust["顾砚"]).toBe(18);
    expect(back.verbs?.privateWith).toBe("顾砚");
    expect(back.economy?.wallet.amount).toBe(464);
  });

  it("市道路由（v3.66 左转）：只读街面、幕后代开代推、没有任何改行情的 POST", () => {
    const s = read("src/app/api/game/world/market/route.ts");
    expect(s).toContain("autoOpenMarket(bits.market, sessionId)");
    expect(s).toContain("tickMarket(market, {");
    expect(s).toContain("marketStreetScene(market, {");
    expect(s).toContain("mergeExtensions(session.extensions, { market })");
    expect(s).toContain("wallet: econ.wallet.amount");
    expect(s).not.toContain("export async function POST");
    expect(s).not.toContain('action === "start"');
    expect(s).not.toContain("presetLabel");
    expect(s).not.toContain("wallet.amount =");
  });

  it("交互路由（v3.70.0 起走 stateWriter）：渐进菜单、确定性结算、写回 verbs、赠予减行囊", () => {
    const s = read("src/app/api/game/world/verbs/route.ts");
    expect(s).toContain("buildVerbMenu(nextCtx)");
    expect(s).toContain("resolveVerb({");
    // v3.70.0 候选1：队列里重读最新会话再结算，不再用开局读到的 data.verbState
    expect(s).toContain("applyVerbOutcome(verbState, data.target, outcome)");
    expect(s).not.toContain("applyVerbOutcome(data.verbState");
    expect(s).toContain("{ verbs: nextState }");
    expect(s).toContain("verb === \"gift\"");
    expect(s).toContain("stateWriter.updateSession(");
    expect(s).not.toContain("prisma.gameState.update");
    expect(s).not.toContain("prisma.gameSession.update");
    expect(s).not.toContain("mergeExtensions");
  });

  it("互动面板：内嵌在角色卡旁（不传送、不再盖住半屏）；开市已拆去右侧书口的独立坊市入口，结果卡仍在", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(s).not.toContain("createPortal(");
    expect(s).not.toContain("就这样开市");
    const mk = read("src/components/game/saga/MarketPanel.tsx");
    expect(mk).toContain("今日赶集");
    expect(mk).toContain("街边招工短笺");
    expect(mk).not.toContain("就这样开市");
    expect(s).toContain("mv-panel");
    expect(s).toContain("mv-inline");
    expect(s).toContain("顺着这一步往下");
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("MarketVerbPanel");
    expect(hub).toContain("<MarketVerbPanel");
    expect(hub).not.toContain("mv-open-btn");
    expect(hub).not.toContain("marketOpen");
  });
});
