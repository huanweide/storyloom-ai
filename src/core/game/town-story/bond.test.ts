/**
 * D · 两名 NPC 之间缓慢建立信任 —— 判别测试
 *
 * 判据：
 *   ① 单方向、幂等去重、同 tick 多事件、10 年跳时不逐日补算
 *   ② 100 次日常无恋爱；可靠行为提信任但吸引不因有恩自动产生
 *   ③ 背叛降信任升戒心；断联/不愿不骚扰；证据仅留最近 6 条有分量 ID
 */
import { describe, it, expect } from "vitest";
import {
  EVIDENCE_KEEP,
  advanceBond,
  emptyBond,
  nextBondIntent,
  type Beat,
  type Bond,
} from "./bond";

const beat = (over: Partial<Beat> = {}): Beat => ({
  id: "b1",
  tick: 1,
  kind: "answered",
  meaningful: true,
  voluntary: true,
  compatible: true,
  canContact: true,
  addressed: true,
  ...over,
});

const goodChat = (id: string, tick: number, kind: Beat["kind"] = "answered"): Beat =>
  beat({ id, tick, kind });

const frozen = <T>(x: T): T => {
  if (x && typeof x === "object") {
    for (const v of Object.values(x as Record<string, unknown>)) frozen(v);
    Object.freeze(x);
  }
  return x;
};

describe("幂等、有序事件与去重", () => {
  it("同一批证据重播完全幂等，输入深冻结不改动", () => {
    let b: Bond = frozen(emptyBond("蒙面客", "白蘅"));
    const seq = [goodChat("e1", 1), goodChat("e2", 2, "keptPromise")];
    for (const s of seq) b = advanceBond(b, frozen(s));
    const after = b;
    for (const s of seq) b = advanceBond(b, frozen(s));
    expect(b).toEqual(after);
  });

  it("旧于 seenThrough 的事件不补算；同一天不同事件都处理", () => {
    let b = advanceBond(emptyBond("a", "b"), goodChat("e1", 5));
    b = advanceBond(b, goodChat("old", 3));
    expect(b.seenAtTick).toEqual(["e1"]);
    b = advanceBond(b, goodChat("e2", 5, "keptPromise"));
    expect(b.seenAtTick).toEqual(["e1", "e2"]);
    expect(b.trust).toBeGreaterThan(0);
  });

  it("10 年跳时不逐日遍历，数值不因时间流逝增长", () => {
    let b = advanceBond(emptyBond("a", "b"), goodChat("e1", 1));
    const snapshot = { familiarity: b.familiarity, trust: b.trust, attraction: b.attraction };
    b = advanceBond(b, beat({ id: "e2", tick: 1 + 3650 * 24, kind: "routine", meaningful: false }));
    expect({
      familiarity: b.familiarity,
      trust: b.trust,
      attraction: b.attraction,
    }).toEqual(snapshot);
    expect(b.seenThrough).toBe(1 + 3650 * 24);
  });

  it("证据仅保留最近 6 条有分量的去重 ID", () => {
    let b = emptyBond("a", "b");
    for (let i = 1; i <= 10; i += 1) {
      b = advanceBond(b, goodChat(`e${i}`, i, i % 2 ? "keptPromise" : "confided"));
    }
    expect(b.evidence).toHaveLength(EVIDENCE_KEEP);
    expect(b.evidence).toEqual(["e5", "e6", "e7", "e8", "e9", "e10"]);
    b = advanceBond(b, goodChat("e10", 11)); // 重复证据不重复入列
    expect(b.evidence).toHaveLength(EVIDENCE_KEEP);
  });
});

describe("关系演进的方向性与动机", () => {
  it("两方向不对称，A 知道 B 的秘密不推断 B 知道 A 本名", () => {
    let ab = emptyBond("蒙面客", "白蘅");
    const ba = emptyBond("白蘅", "蒙面客");
    ab = advanceBond(ab, goodChat("e1", 1, "confided"));
    expect(ab.trust).toBeGreaterThan(0);
    expect(ba.trust).toBe(0);
    expect(ba.from).toBe("白蘅");
    expect(ba.toward).toBe("蒙面客");
    expect(nextBondIntent(ba, true, 2)).toBe("none");
  });

  it("100 次日常寒暄不会自动恋爱", () => {
    let b = emptyBond("a", "b");
    for (let i = 1; i <= 100; i += 1) {
      b = advanceBond(b, beat({ id: `r${i}`, tick: i, kind: "routine" }));
    }
    expect(b.attraction).toBe(0);
    expect(b.trust).toBe(0);
  });

  it("相识后履约提升信任；有恩不自动产生吸引", () => {
    let b = advanceBond(emptyBond("a", "b"), goodChat("e1", 1, "answered"));
    const before = { trust: b.trust, attraction: b.attraction };
    b = advanceBond(b, goodChat("e2", 2, "protected"));
    expect(b.trust).toBeGreaterThan(before.trust);
    // 仅凭一次恩情，尚未达到多次不同自愿相合交流的吸引门槛
    expect(b.attraction).toBe(0);
  });

  it("多次不同、有意义、双方自愿且相合的交流才可能产生吸引", () => {
    let b = emptyBond("a", "b");
    b = advanceBond(b, goodChat("e1", 1, "answered"));
    b = advanceBond(b, goodChat("e2", 2, "confided"));
    b = advanceBond(b, goodChat("e3", 3, "keptPromise"));
    b = advanceBond(b, goodChat("e4", 4, "answered"));
    expect(b.attraction).toBeGreaterThan(0);
  });

  it("对方不愿、不自愿或不相合时不增长吸引", () => {
    let b = emptyBond("a", "b");
    for (let i = 1; i <= 6; i += 1) {
      b = advanceBond(b, beat({ id: `u${i}`, tick: i, voluntary: false }));
    }
    expect(b.attraction).toBe(0);
    for (let i = 7; i <= 12; i += 1) {
      b = advanceBond(b, beat({ id: `u${i}`, tick: i, compatible: false }));
    }
    expect(b.attraction).toBe(0);
  });

  it("背叛降低信任、提高戒心；断联不继续骚扰", () => {
    let b = emptyBond("a", "b");
    for (const [i, kind] of ["answered", "keptPromise", "confided"].entries()) {
      b = advanceBond(b, goodChat(`e${i + 1}`, i + 1, kind as Beat["kind"]));
    }
    const trustBefore = b.trust;
    b = advanceBond(b, beat({ id: "betray", tick: 4, kind: "betrayed" }));
    expect(b.trust).toBeLessThan(trustBefore);
    expect(b.caution).toBeGreaterThan(0);
    expect(nextBondIntent(b, false, 5)).toBe("none");
    expect(nextBondIntent(b, true, 5)).toBe("withdraw");
  });
});

describe("nextBondIntent · 意愿建议", () => {
  it("无联系证据始终 none；有回应窗口倾向 reply；深度信任才 confide", () => {
    expect(nextBondIntent(emptyBond("a", "b"), true, 100)).toBe("none");
    let b = advanceBond(emptyBond("a", "b"), goodChat("e1", 1, "answered"));
    expect(nextBondIntent(b, true, 2)).toBe("reply");
    expect(nextBondIntent(b, true, 50)).toBe("none"); // 回应过期且熟悉度不足
    for (let i = 2; i <= 16; i += 1) {
      b = advanceBond(b, goodChat(`e${i}`, i, i % 2 ? "keptPromise" : "confided"));
    }
    expect(nextBondIntent(b, true, 100)).toBe("confide");
  });
});
