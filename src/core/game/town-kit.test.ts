import { describe, expect, it } from "vitest";
import { TOWN_KIT, kitItem, kitView, sneakBonusOf } from "./town-kit";
import { nightRoll } from "./town-night";

describe("城镇随身道具目录", () => {
  it("五类目标道具都在目录里且带用途与产地", () => {
    for (const n of ["夜行囊", "撬锁工具", "夜路图", "面具", "存票"]) {
      const k = kitItem(n);
      expect(k, n).toBeTruthy();
      expect(k!.use.length).toBeGreaterThan(4);
      expect(k!.where.length).toBeGreaterThan(2);
    }
    expect(TOWN_KIT.length).toBeGreaterThanOrEqual(5);
  });

  it("潜入加值按道具折算，夜行囊不重复计入", () => {
    const a = sneakBonusOf({ 撬锁工具: 1, 夜路图: 1, 夜行囊: 2 });
    expect(a.bonus).toBe(3);
    expect(a.used).toEqual(["撬锁工具", "夜路图"]);
    expect(sneakBonusOf({}).bonus).toBe(0);
  });

  it("行囊视图只列持有物，标出违禁与潜入加值", () => {
    const v = kitView({ 撬锁工具: 1, 面具: 1, 存票: 2 });
    expect(v.rows).toHaveLength(3);
    expect(v.contraband.map((x) => x.name)).toEqual(["撬锁工具", "面具"]);
    expect(v.sneak.bonus).toBe(2);
    expect(kitView({}).rows).toHaveLength(0);
  });

  it("撬锁工具与夜路图真正提高潜入判定", () => {
    const x = {
      outside: true,
      gate: true,
      skill: 3,
      luck: 1,
      dc: 16,
      n: { kit: 1 },
    } as any;
    const base = nightRoll(x, false, 0.5, {});
    const geared = nightRoll(x, false, 0.5, { 撬锁工具: 1, 夜路图: 1 });
    expect(geared.total).toBe(base.total + 3);
    expect(geared.line).toContain("道具 3");
  });
});
