import { describe, it, expect } from "vitest";
import {
  ageImprisonedPressure,
  buildTurnReceipt,
  itemOpWords,
  receiptDigest,
  type TurnReceipt,
} from "./turn-receipt";

const AX = { affection: 20, trust: 22, desire: 8, fear: 6 };

describe("turn-receipt · 组装", () => {
  it("什么都没动 → null，不占位", () => {
    expect(buildTurnReceipt({ round: 3 })).toBeNull();
    expect(buildTurnReceipt({ round: 3, beat: "   ", relationUpdates: [{ name: "" }], itemDeltas: [{ name: "" }] })).toBeNull();
  });
  it("一拍的判定 / 拍点 / 人心 / 得失 / 称号 / 钟 / 时辰都进回执", () => {
    const r = buildTurnReceipt({
      round: 5,
      beat: "  把聚气丹递过去，\n 看她接不接 ",
      outcome: "partial",
      outcomeLabel: "勉强成功",
      outcomeNote: "她接了药，但没有说话",
      outcomeHint: "她在看你背后有没有人",
      outcomeNext: "改日再问",
      relationUpdates: [{ name: "柳如烟", changed: { trust: 2 }, note: "手指在袖口捏了一下" }],
      itemDeltas: [{ operation: "gain", name: "聚气丹", quantity: 1 }, { operation: "lose", name: "旧符" }],
      titles: [{ name: "丹铺熟客" }, "丹铺熟客", { name: "" }],
      clocks: [{ name: "柳如烟", label: "风声", from: 36, to: 44, alarm: true, note: "外面起疑" }],
      timeLine: "酉时·坊市",
    })!;
    expect(r.v).toBe(1);
    expect(r.round).toBe(5);
    expect(r.beat).toBe("把聚气丹递过去， 看她接不接");
    expect(r.verdict).toEqual({ outcome: "partial", label: "勉强成功", note: "她接了药，但没有说话", hint: "她在看你背后有没有人", next: "改日再问" });
    expect(r.people).toHaveLength(1);
    expect(r.people[0].name).toBe("柳如烟");
    expect(Array.isArray(r.people[0].words)).toBe(true);
    expect(r.people[0].note).toBe("手指在袖口捏了一下");
    expect(r.items).toEqual([{ op: "gain", name: "聚气丹", qty: 1 }, { op: "lose", name: "旧符", qty: 1 }]);
    expect(r.titles).toEqual(["丹铺熟客"]);
    expect(r.clocks).toEqual([{ name: "柳如烟", label: "风声", from: 36, to: 44, alarm: true, note: "外面起疑" }]);
    expect(r.time).toBe("酉时·坊市");
  });
  it("边界：拍点截到 120、钟值夹 0..100、数量至少 1、空 label 记「钟」", () => {
    const r = buildTurnReceipt({
      round: 0,
      beat: "字".repeat(300),
      itemDeltas: [{ operation: "gain", name: "聚气丹", quantity: -5 }],
      clocks: [{ name: "甲", label: "", from: 250, to: -7 }],
    })!;
    expect(r.round).toBe(1);
    expect(r.beat!.length).toBe(120);
    expect(r.items[0].qty).toBe(1);
    expect(r.clocks[0].label).toBe("钟");
    expect(r.clocks[0].from).toBe(100);
    expect(r.clocks[0].to).toBe(0);
    expect(r.clocks[0].alarm).toBeUndefined();
  });
});

describe("turn-receipt · 折叠摘要与操作词", () => {
  const r: TurnReceipt = {
    v: 1,
    round: 2,
    beat: "她接过药瓶",
    verdict: { outcome: "success", label: "成功" },
    people: [{ name: "柳如烟", words: ["戒心松了一线"] }],
    items: [{ op: "gain", name: "聚气丹", qty: 1 }, { op: "gain", name: "回春符", qty: 2 }],
    titles: [],
    clocks: [{ name: "柳如烟", label: "信任", from: 22, to: 30 }],
    time: "未时",
  };
  it("摘要说得清：判定、谁动了、得到什么、哪条钟走了", () => {
    const d = receiptDigest(r);
    expect(d).toContain("判定 · 成功");
    expect(d).toContain("柳如烟 戒心松了一线");
    expect(d).toContain("得到 聚气丹 等 2 项");
    expect(d).toContain("信任 22→30");
  });
  it("没判定没人物时退回拍点；空回执给空串", () => {
    expect(receiptDigest({ v: 1, round: 1, beat: "只落了一个拍点", people: [], items: [], titles: [], clocks: [] })).toBe("只落了一个拍点");
    expect(receiptDigest(null)).toBe("");
  });
  it("物品操作词", () => {
    expect(itemOpWords("gain")).toBe("得到");
    expect(itemOpWords("lose")).toBe("失去");
    expect(itemOpWords("use")).toBe("用去");
    expect(itemOpWords("break")).toBe("损坏");
    expect(itemOpWords("zap")).toBe("变动");
  });
});

describe("turn-receipt · 囚禁线风声随回合走", () => {
  const mk = (pressure: number, imprisoned = true) => ({
    柳如烟: { relationState: { axes: AX, imprisoned, pressure } },
    路人: { relationState: { axes: AX, imprisoned: false, pressure: 36 } },
  });
  it("被囚者 +8 / 轮；没被囚的不动；同一份对象不改原值", () => {
    const sheets = mk(36);
    const out = ageImprisonedPressure(sheets);
    expect(out.changed).toBe(true);
    expect(out.ticks).toHaveLength(1);
    expect(out.ticks[0]).toMatchObject({ name: "柳如烟", label: "风声", from: 36, to: 44, alarm: true });
    expect(out.ticks[0].note).toContain("起疑");
    const after = out.sheets as typeof sheets;
    expect(after.柳如烟.relationState.pressure).toBe(44);
    expect(after.路人.relationState.pressure).toBe(36);
    expect(sheets.柳如烟.relationState.pressure).toBe(36);
  });
  it("越过 70：告警并报「快找来了」", () => {
    const out = ageImprisonedPressure(mk(66));
    expect(out.ticks[0]).toMatchObject({ from: 66, to: 74, alarm: true });
    expect(out.ticks[0].note).toContain("快找来了");
  });
  it("没越线只记数不报警；没有可动的人原样返回、不换壳", () => {
    const calm = ageImprisonedPressure(mk(10));
    expect(calm.ticks[0]).toMatchObject({ from: 10, to: 18 });
    expect(calm.ticks[0].alarm).toBeUndefined();
    const none = { 甲: { name: "甲" }, 乙: null };
    const out = ageImprisonedPressure(none);
    expect(out.changed).toBe(false);
    expect(out.ticks).toEqual([]);
    expect(out.sheets).toBe(none);
    expect(ageImprisonedPressure(null).ticks).toEqual([]);
  });
});
