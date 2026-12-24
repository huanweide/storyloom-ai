import { describe, it, expect } from "vitest";
import { oddsFill, pendingFromRollResponse, rateWords, rollResultOf, signed } from "./roll-view";

describe("roll-view · 措辞与刻度", () => {
  it("难度白话与裁决官同阈值", () => {
    expect(rateWords(100)).toBe("手到擒来");
    expect(rateWords(85)).toBe("手到擒来");
    expect(rateWords(84)).toBe("颇有把握");
    expect(rateWords(70)).toBe("颇有把握");
    expect(rateWords(69)).toBe("五五之数偏乐观");
    expect(rateWords(55)).toBe("五五之数偏乐观");
    expect(rateWords(54)).toBe("五五之数偏凶险");
    expect(rateWords(40)).toBe("五五之数偏凶险");
    expect(rateWords(39)).toBe("希望渺茫");
    expect(rateWords(25)).toBe("希望渺茫");
    expect(rateWords(24)).toBe("几乎不可能");
    expect(rateWords(0)).toBe("几乎不可能");
  });
  it("把握条：夹在 0..100，坏值当 0", () => {
    expect(oddsFill(56.4)).toBe(56);
    expect(oddsFill(-5)).toBe(0);
    expect(oddsFill(140)).toBe(100);
    expect(oddsFill("abc" as never)).toBe(0);
  });
  it("带符号的修正", () => {
    expect(signed(6)).toBe("+6");
    expect(signed(-4)).toBe("-4");
    expect(signed(0)).toBe("0");
    expect(signed(Number.NaN)).toBe("0");
  });
});

describe("roll-view · 服务端响应 → 待确认裁定", () => {
  it("skipped / infeasible / 非 ok / 字段不全 → null（走老路，不摆裁定卡）", () => {
    expect(pendingFromRollResponse(null)).toBeNull();
    expect(pendingFromRollResponse({ ok: false })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, skipped: true, eventGist: "必成" })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, reason: "人不在场" })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, d100: 33 })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, successRate: 50 })).toBeNull();
    expect(pendingFromRollResponse({ ok: true, successRate: "nan", d100: 33 })).toBeNull();
  });
  it("完整响应 → 裁定卡数据：四舍五入、理由最多 8 条、可选字段保留", () => {
    const p = pendingFromRollResponse({
      ok: true,
      d100: 33,
      tier: "success",
      label: "成功",
      successRate: 56.6,
      reasons: Array.from({ length: 12 }, (_, i) => `理由${i}`),
      note: "裁定官的话",
      eventGist: "把话说开",
      stages: ["开口", "她听完"],
      stakes: "说岔了会冷场",
      rerollsLeft: 2,
      rerollMax: 3,
      adjustments: [{ reason: "衣装华贵，先声夺人", value: 6 }],
      attireTags: ["华贵"],
    })!;
    expect(p.d100).toBe(33);
    expect(p.tier).toBe("success");
    expect(p.label).toBe("成功");
    expect(p.successRate).toBe(57);
    expect(p.reasons).toHaveLength(8);
    expect(p.note).toBe("裁定官的话");
    expect(p.eventGist).toBe("把话说开");
    expect(p.stages).toEqual(["开口", "她听完"]);
    expect(p.stakes).toBe("说岔了会冷场");
    expect(p.rerollsLeft).toBe(2);
    expect(p.rerollMax).toBe(3);
    expect(p.adjustments?.[0].value).toBe(6);
    expect(p.attireTags).toEqual(["华贵"]);
  });
  it("极简响应也能出裁定（无可选字段不报错）", () => {
    const p = pendingFromRollResponse({ ok: true, d100: 7, successRate: 30 })!;
    expect(p.d100).toBe(7);
    expect(p.reasons).toEqual([]);
    expect(p.label).toBe("");
    expect(p.note).toBeUndefined();
  });
});

describe("roll-view · 确认后整形成老骰卡认识的结果", () => {
  it("字段一一对应，骰点不重抽", () => {
    const p = pendingFromRollResponse({
      ok: true, d100: 88, tier: "fail", label: "失败", successRate: 40, reasons: ["她不信你"],
      note: "话说过头了", eventGist: "逼她表态", stages: ["开口"], stakes: "她会翻脸",
      rerollsLeft: 1, rerollMax: 3, adjustments: [], attireTags: [],
    })!;
    const r = rollResultOf(p);
    expect(r).toEqual({
      d100: 88, label: "失败", successRate: 40, reasons: ["她不信你"],
      rerollsLeft: 1, rerollMax: 3, note: "话说过头了", eventGist: "逼她表态",
      stages: ["开口"], stakes: "她会翻脸",
    });
  });
  it("没有可选字段时不硬塞 undefined 键", () => {
    const r = rollResultOf({ d100: 1, tier: "critical_success", label: "大成功", successRate: 10, reasons: [] });
    expect(Object.keys(r).sort()).toEqual(["d100", "label", "reasons", "successRate"]);
  });
});
