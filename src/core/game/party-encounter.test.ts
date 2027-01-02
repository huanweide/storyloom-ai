import { describe, it, expect } from "vitest";
import { rollPartyOpening, rollPartyOpeningBurst, PARTY_BURST_SIZE, PARTY_OPENING_POOL_SIZE, type Camp } from "./party-encounter";

/**
 * 组队由头（2027-01-02 用户令）守卫：
 *  (a) 点击须出现 ? / ! 随机事件作为开头，不能凭空弹「确定组队」；
 *  (b) 只给一个开头，后续是聊起来，故 opener 必为把球递回对方的问句；
 *  (c) 每个开头有客观理由（line 非空、含人名），不替玩家表态「我想和你一起去…」；
 *  (d) 纯函数确定性：同 name+camp+salt 稳定，换 salt 可轮换，零 IO 零 LLM。
 */

describe("party-encounter · 组队由头", () => {
  const camps: Camp[] = ["ally", "neutral", "hostile"];

  it("每个阵营、每个变体都返回 ? 或 ! 徽记、非空事由与递球问句", () => {
    for (const camp of camps) {
      for (let salt = 0; salt < 6; salt++) {
        const o = rollPartyOpening({ name: "沈砚", camp, salt });
        expect(["?", "!"]).toContain(o.sigil);
        expect(o.title.length).toBeGreaterThan(0);
        expect(o.line).toContain("沈砚");
        expect(o.opener).toMatch(/[？?]$/);
        expect(o.camp).toBe(camp);
        expect(o.name).toBe("沈砚");
        expect(o.line).not.toMatch(/我想和你一起|要不要组队|确定/);
        expect(o.opener).not.toMatch(/我想和你一起|要不要组队|确定/);
      }
    }
  });

  it("确定性：同输入同输出；换 salt 至少覆盖两种不同开头", () => {
    const a = rollPartyOpening({ name: "沈砚", camp: "ally", salt: 3 });
    const b = rollPartyOpening({ name: "沈砚", camp: "ally", salt: 3 });
    expect(a).toEqual(b);
    const titles = new Set(
      [0, 1, 2, 3, 4, 5].map((salt) => rollPartyOpening({ name: "沈砚", camp: "ally", salt }).title)
    );
    expect(titles.size).toBeGreaterThanOrEqual(2);
  });

  it("不同阵营的池不串味（对立不会出现同行措辞）", () => {
    for (let salt = 0; salt < 6; salt++) {
      const o = rollPartyOpening({ name: "陆冲", camp: "hostile", salt });
      expect(o.line + o.opener).not.toMatch(/同行|并肩|旧账未了/);
    }
  });

  it("空名兜底不产生「undefined」字样", () => {
    const o = rollPartyOpening({ name: "", camp: "neutral", salt: 0 });
    expect(JSON.stringify(o)).not.toContain("undefined");
  });
});

describe("party-encounter · 井喷式由头簇（2027-01-02 二轮）", () => {
  const camps: Camp[] = ["ally", "neutral", "hostile"];

  it("默认涌 3 张：互不重复、同属一人一营、每张都带 ?/! 与递球问句", () => {
    for (const camp of camps) {
      const list = rollPartyOpeningBurst({ name: "沈砚", camp, salt: 1 });
      expect(list).toHaveLength(PARTY_BURST_SIZE);
      expect(new Set(list.map((o) => o.variant)).size).toBe(list.length);
      for (const o of list) {
        expect(["?", "!"]).toContain(o.sigil);
        expect(o.name).toBe("沈砚");
        expect(o.camp).toBe(camp);
        expect(o.line).toContain("沈砚");
        expect(o.opener).toMatch(/[？?]$/);
      }
    }
  });

  it("确定性：同输入同结果；换 salt 至少一次能把整簇换掉", () => {
    const a = rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 2 });
    const b = rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 2 });
    expect(a).toEqual(b);
    const sig = (list: ReturnType<typeof rollPartyOpeningBurst>) => list.map((o) => o.variant).join(",");
    const sigs = new Set([0, 1, 2, 3, 4, 5].map((salt) => sig(rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt }))));
    expect(sigs.size).toBeGreaterThanOrEqual(2);
  });

  it("簇大小有界：count=1 只给主由头；count 超大不超过池子；不传 count 为 3", () => {
    expect(rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 0, count: 1 })).toHaveLength(1);
    expect(rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 0, count: 99 })).toHaveLength(PARTY_OPENING_POOL_SIZE);
    expect(rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 0 })).toHaveLength(PARTY_BURST_SIZE);
  });

  it("首张（主由头）与单张 rollPartyOpening 同一张，老调用不吃亏", () => {
    for (const camp of camps) {
      const one = rollPartyOpening({ name: "沈砚", camp, salt: 4 });
      const burst = rollPartyOpeningBurst({ name: "沈砚", camp, salt: 4 });
      expect(burst[0]).toEqual(one);
    }
  });
});
