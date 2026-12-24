/**
 * v3.80.0 跑团桌面的纯逻辑回归：
 * 衣装标签 → 检定修正 ｜ 关系时钟 / 条件清单 ｜ 回合回执 ｜ 掷骰裁定的两拍整形。
 */
import { describe, it, expect } from "vitest";
import { tagsOfGarment, attireTagsOf, attireAdjustments, attireCheckModifier, ATTIRE_TAG_NOTE } from "./attire-tags";
import { clocksFor, clockFill, clockGap, gateChecklist, gateLine, windWords } from "./desk-clocks";
import { buildTurnReceipt, receiptDigest, ageImprisonedPressure, itemOpWords } from "./turn-receipt";
import { rateWords, oddsFill, pendingFromRollResponse, rollResultOf, signed } from "./roll-view";

const AXES = { affection: 50, trust: 40, desire: 30, fear: 10 };

describe("衣装标签（attire-tags）", () => {
  it("锦袍读作端庄 + 华贵；轻纱亵衣读作暴露 + 羞耻", () => {
    expect(tagsOfGarment("云锦长袍")).toEqual(expect.arrayContaining(["端庄", "华贵"]));
    const thin = tagsOfGarment("轻纱亵衣");
    expect(thin).toEqual(expect.arrayContaining(["暴露", "羞耻"]));
  });

  it("不认识的衣裳与空值不乱贴标签", () => {
    expect(tagsOfGarment("")).toEqual([]);
    expect(tagsOfGarment(null)).toEqual([]);
    expect(tagsOfGarment("草鞋")).toEqual([]);
  });

  it("只看穿在身上的：off 的不计；脱下后的不在 garments 里", () => {
    const r = attireTagsOf({
      worn: {
        外袍: { name: "云锦外袍", state: "worn" },
        里衣: { name: "亵衣", state: "off" },
        下裳: { name: "素色长裙", state: "loose" },
      },
    });
    expect(r.garments.map((g) => g.slot)).toEqual(["外袍", "下裳"]);
    expect(r.tags).toEqual(expect.arrayContaining(["端庄", "华贵"]));
    expect(r.tags).not.toContain("羞耻");
  });

  it("修正带理由与数值：华贵 +6、端庄 +4、暴露 -4、羞耻 -3", () => {
    const adj = attireAdjustments(["华贵", "端庄", "暴露", "羞耻"]);
    const val = (kw: string) => adj.find((a) => a.reason.includes(kw))?.value;
    expect(val("华贵")).toBe(6);
    expect(val("端庄")).toBe(4);
    expect(val("太露")).toBe(-4);
    expect(val("单薄")).toBe(-3);
    expect(attireCheckModifier(["华贵", "端庄"])).toBe(10);
    expect(attireCheckModifier(["暴露", "羞耻"])).toBe(-7);
    expect(attireCheckModifier([])).toBe(0);
  });

  it("合计修正封在 ±10；每个标签都有一句人话说明", () => {
    expect(attireAdjustments(["挑衅", "华贵", "端庄", "顺从"]).reduce((s, a) => s + a.value, 0)).toBeGreaterThan(10);
    expect(attireCheckModifier(["挑衅", "华贵", "端庄", "顺从"])).toBe(10);
    for (const t of Object.keys(ATTIRE_TAG_NOTE)) expect(ATTIRE_TAG_NOTE[t as keyof typeof ATTIRE_TAG_NOTE].length).toBeGreaterThan(4);
  });
});

describe("跑团桌面 · 时钟与条件（desk-clocks）", () => {
  it("自己不看钟；说服线三钟的满线用关系常量（信任 55 / 情动 60 / 好感 60）", () => {
    expect(clocksFor({ mode: "self", axes: AXES })).toEqual([]);
    const cs = clocksFor({ mode: "persuasion", axes: AXES });
    expect(cs.map((c) => c.id)).toEqual(["trust", "desire", "affection"]);
    expect(cs.find((c) => c.id === "trust")?.line).toBe(55);
    expect(cs.find((c) => c.id === "desire")?.line).toBe(60);
    expect(cs.find((c) => c.id === "affection")?.line).toBe(60);
    expect(cs.find((c) => c.id === "trust")?.value).toBe(40);
  });

  it("畏惧到 30 才摆上桌；已经应下的人只留情分", () => {
    expect(clocksFor({ mode: "persuasion", axes: AXES }).some((c) => c.id === "fear")).toBe(false);
    expect(clocksFor({ mode: "persuasion", axes: { ...AXES, fear: 30 } }).some((c) => c.id === "fear")).toBe(true);
    expect(clocksFor({ mode: "persuasion", persuaded: true, axes: AXES }).map((c) => c.id)).toEqual(["affection", "trust"]);
  });

  it("囚禁线：风声钟排第一，走的是 pressure 字段；不摆好感钟", () => {
    const cs = clocksFor({ mode: "captivity", imprisoned: true, axes: AXES, pressure: 44 });
    expect(cs[0].id).toBe("pressure");
    expect(cs[0].label).toBe("风声");
    expect(cs[0].value).toBe(44);
    expect(cs[0].line).toBe(70);
    expect(cs.map((c) => c.id)).toEqual(["pressure", "fear", "trust", "desire"]);
  });

  it("十格刻度：0 不亮，1 点也亮一格，11 点两格，100 满格", () => {
    expect(clockFill(0)).toBe(0);
    expect(clockFill(1)).toBe(1);
    expect(clockFill(10)).toBe(1);
    expect(clockFill(11)).toBe(2);
    expect(clockFill(100)).toBe(10);
    expect(clockFill(999)).toBe(10);
    expect(clockGap({ value: 44, line: 70 })).toBe(26);
    expect(clockGap({ value: 90, line: 70 })).toBe(0);
  });

  it("条件清单：三项各有数值、还差多少、过线没有", () => {
    const list = gateChecklist({ mode: "persuasion", axes: AXES });
    expect(list).toHaveLength(3);
    const aff = list.find((i) => i.id === "affection")!;
    expect(aff.done).toBe(false);
    expect(aff.gap).toBe(10);
    expect(list.find((i) => i.id === "trust")!.gap).toBe(15);
    expect(list.find((i) => i.id === "consent")!.done).toBe(false);

    const ready = gateChecklist({ mode: "persuasion", persuaded: true, axes: { ...AXES, affection: 70, trust: 60 } });
    expect(ready.every((i) => i.done)).toBe(true);
    expect(gateLine(ready)).toContain("应下");
    expect(gateLine(list)).toContain("还差 10");
    expect(gateLine(list)).toContain("还等她亲口应下");
    expect(gateChecklist({ mode: "captivity", imprisoned: true, axes: AXES })).toEqual([]);
  });

  it("风声的白话：不在手里不走钟，40 起疑，70 快找来", () => {
    expect(windWords(90, false)).toContain("不在你手里");
    expect(windWords(90, true)).toContain("快找来");
    expect(windWords(45, true)).toContain("起疑");
    expect(windWords(10, true)).toContain("暂时");
    expect(windWords(0, true)).toContain("还没人注意到");
  });
});

describe("回合回执（turn-receipt）", () => {
  it("什么都没动就不出回执", () => {
    expect(buildTurnReceipt({ round: 3 })).toBeNull();
    expect(buildTurnReceipt({ round: 3, beat: "   ", relationUpdates: [] })).toBeNull();
  });

  it("判定、拍点、关系 Δ、物品、称号、时钟、时间都收进一张回执", () => {
    const r = buildTurnReceipt({
      round: 4,
      beat: "她把药瓶推回来又收了手",
      outcome: "minor_success",
      outcomeLabel: "小成",
      outcomeNote: "她收了药",
      outcomeHint: "她记你一分情",
      outcomeNext: "趁热打铁",
      relationUpdates: [{ name: "柳如烟", changed: { trust: 2, affection: 1 }, note: "手指缩了一下" }],
      itemDeltas: [
        { operation: "gain", name: "聚气丹", quantity: 1 },
        { operation: "remove", name: "定神符", quantity: 2 },
      ],
      titles: [{ name: "丹铺常客" }, "丹铺常客", "  "],
      clocks: [{ name: "柳如烟", label: "风声", from: 36, to: 44, alarm: true, note: "外面已经有人起疑" }],
      timeLine: "半炷香后 · 酉时",
    })!;
    expect(r).not.toBeNull();
    expect(r.v).toBe(1);
    expect(r.round).toBe(4);
    expect(r.beat).toContain("药瓶");
    expect(r.verdict?.label).toBe("小成");
    expect(r.verdict?.note).toBe("她收了药");
    expect(r.people).toHaveLength(1);
    expect(r.people[0].name).toBe("柳如烟");
    // deltaWords 的读法是「好感 ↑ 信任 ↑」（箭头不写数字）
    expect(r.people[0].words.join(" ")).toContain("好感 ↑");
    expect(r.people[0].words.join(" ")).toContain("信任 ↑");
    expect(r.people[0].note).toBe("手指缩了一下");
    expect(r.items.map((i) => i.name)).toEqual(["聚气丹", "定神符"]);
    expect(r.items[1].qty).toBe(2);
    expect(r.titles).toEqual(["丹铺常客"]);
    expect(r.clocks[0]).toMatchObject({ label: "风声", from: 36, to: 44, alarm: true });
    expect(r.time).toContain("酉时");
    const d = receiptDigest(r);
    expect(d).toContain("小成");
    expect(d).toContain("聚气丹");
    expect(d).toContain("风声 36→44");
  });

  it("时钟上下限夹在 0..100；空名条目丢弃", () => {
    const r = buildTurnReceipt({
      round: 1,
      relationUpdates: [{ name: "", changed: { trust: 1 } }],
      clocks: [{ name: "甲", label: "风声", from: 250, to: -4 }],
      itemDeltas: [{ name: "", quantity: 1 }],
    })!;
    expect(r.people).toEqual([]);
    expect(r.items).toEqual([]);
    expect(r.clocks[0].from).toBe(100);
    expect(r.clocks[0].to).toBe(0);
  });

  it("物品操作的读法", () => {
    expect(itemOpWords("gain")).toBe("得到");
    expect(itemOpWords("remove")).toBe("失去");
    expect(itemOpWords("whatever")).toBe("变动");
  });

  it("主回合的时间推进：被囚者风声 +8/轮；36→44 报起疑，68→76 报快找来；非囚禁不动", () => {
    const sheets: Record<string, any> = {
      柳如烟: { name: "柳如烟", relationState: { axes: { affection: 20, trust: 22, desire: 8, fear: 30 }, imprisoned: true, persuaded: false, pressure: 36 } },
      旁人: { name: "旁人", relationState: { axes: { affection: 20, trust: 22, desire: 8, fear: 6 }, imprisoned: false, persuaded: false, pressure: 36 } },
    };
    const once = ageImprisonedPressure(sheets);
    expect(once.changed).toBe(true);
    expect(once.ticks).toHaveLength(1);
    expect(once.ticks[0]).toMatchObject({ name: "柳如烟", label: "风声", from: 36, to: 44, alarm: true });
    expect(once.ticks[0].note).toContain("起疑");
    expect(once.sheets!.柳如烟.relationState.pressure).toBe(44);
    expect(once.sheets!.旁人).toBe(sheets.旁人);

    const high: Record<string, any> = {
      柳如烟: { relationState: { axes: { affection: 20, trust: 22, desire: 8, fear: 30 }, imprisoned: true, persuaded: false, pressure: 68 } },
    };
    const tick = ageImprisonedPressure(high);
    expect(tick.ticks[0]).toMatchObject({ from: 68, to: 76, alarm: true });
    expect(tick.ticks[0].note).toContain("快找来");

    const calm = ageImprisonedPressure({ 柳如烟: { relationState: { axes: { affection: 20, trust: 22, desire: 8, fear: 30 }, imprisoned: true, persuaded: false, pressure: 10 } } });
    expect(calm.ticks[0].alarm).toBeUndefined();
    expect(calm.ticks[0].to).toBe(18);

    expect(ageImprisonedPressure(null).changed).toBe(false);
    expect(ageImprisonedPressure({}).ticks).toEqual([]);
    const nobody = ageImprisonedPressure({ 甲: { name: "甲" } });
    expect(nobody.changed).toBe(false);
    expect(nobody.sheets).toEqual({ 甲: { name: "甲" } });
  });
});

describe("掷骰两拍（roll-view）", () => {
  it("成功率白话与 roll-arbiter.rateLabel 同阈值", () => {
    expect(rateWords(90)).toBe("手到擒来");
    expect(rateWords(70)).toBe("颇有把握");
    expect(rateWords(55)).toBe("五五之数偏乐观");
    expect(rateWords(40)).toBe("五五之数偏凶险");
    expect(rateWords(25)).toBe("希望渺茫");
    expect(rateWords(5)).toBe("几乎不可能");
    expect(oddsFill(140)).toBe(100);
    expect(oddsFill(-3)).toBe(0);
  });

  it("响应 → 待确认裁定：跳过/失败/缺字段都返回 null", () => {
    expect(pendingFromRollResponse(null)).toBeNull();
    expect(pendingFromRollResponse({ ok: true, skipped: true })).toBeNull();
    expect(pendingFromRollResponse({ ok: false, error: "x" })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, d100: 30 })).toBeNull();
    const p = pendingFromRollResponse({
      ok: true, d100: 33, tier: "success", label: "成功", successRate: 52,
      reasons: ["她心里有你", "衣装华贵，先声夺人"], note: "有戏", eventGist: "向她讨一剂药",
      stages: ["先开口"], stakes: "成则得药", rerollsLeft: 2, rerollMax: 3,
      adjustments: [{ reason: "衣装华贵，先声夺人", value: 6 }], attireTags: ["华贵"], extra: "ignored",
    })!;
    expect(p).not.toBeNull();
    expect(p.d100).toBe(33);
    expect(p.successRate).toBe(52);
    expect(p.reasons).toHaveLength(2);
    expect(p.attireTags).toEqual(["华贵"]);
    expect((p as any).extra).toBeUndefined();
  });

  it("确认后整形成骰卡认识的结果对象：骰点与成功率原样带过去，不重抽", () => {
    const p = pendingFromRollResponse({ ok: true, d100: 71, tier: "fail", label: "失败", successRate: 52, reasons: ["难"], rerollsLeft: 1, rerollMax: 3, eventGist: "讨药" })!;
    const r = rollResultOf(p);
    expect(r.d100).toBe(71);
    expect(r.label).toBe("失败");
    expect(r.successRate).toBe(52);
    expect(r.reasons).toEqual(["难"]);
    expect(r.rerollsLeft).toBe(1);
    expect(r.rerollMax).toBe(3);
    expect("tier" in r).toBe(false);
    expect(signed(6)).toBe("+6");
    expect(signed(-4)).toBe("-4");
    expect(signed(0)).toBe("0");
  });
});
