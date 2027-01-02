import { describe, it, expect } from "vitest";
import { rollPartyOpening, type Camp } from "./party-encounter";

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
