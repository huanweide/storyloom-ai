import { describe, expect, it } from "vitest";
import {
  buildPartyBoard,
  consumeCombatBuffs,
  DYNAMIC_GOODS,
  dynamicPricesFor,
  eligibleArenaTeam,
} from "./town-gameplay";

describe("v3.92 town-gameplay", () => {
  it("动态物价随局势浮动，可买可用可倒卖", () => {
    const item = DYNAMIC_GOODS.find((g) => g.id === "clear_tea")!;
    const p1 = dynamicPricesFor(item, 1, 0);
    const p2 = dynamicPricesFor(item, 4, 15);
    expect(p1.buyPrice).toBeGreaterThan(0);
    expect(p2.buyPrice).not.toBe(p1.buyPrice);
    expect(p2.sellPrice).toBeLessThan(p2.buyPrice);
  });

  it("茶饮战斗增益消耗一次后清空", () => {
    const res = consumeCombatBuffs([
      { id: "1", label: "明目清茶", hpBonus: 25, uses: 1 },
      { id: "2", label: "赤焰烈茶", dmgBonus: 6, uses: 2 },
    ]);
    expect(res.hpBonus).toBe(25);
    expect(res.dmgBonus).toBe(6);
    expect(res.remaining).toHaveLength(1);
    expect(res.remaining[0].uses).toBe(1);
  });

  it("竞技场派人严格限定为队友或在押者", () => {
    const sheets = {
      阮白: { name: "阮白" },
      顾砚: { name: "顾砚", relationState: { dead: false } },
      苏婉: { name: "苏婉", relationState: { imprisoned: true } },
      路人甲: { name: "路人甲" },
      死人: { name: "死人", relationState: { imprisoned: true, dead: true } },
    };
    const team = eligibleArenaTeam("阮白", sheets, ["顾砚"]);
    expect(team.map((t) => `${t.name}:${t.tag}`)).toEqual(["顾砚:队友", "苏婉:在押"]);
    expect(buildPartyBoard(["顾砚"], [{ id: "1", label: "明目清茶", hpBonus: 25, uses: 1 }])).toContain("顾砚");
  });
});
