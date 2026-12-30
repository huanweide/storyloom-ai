import { expect, it } from "vitest";
import { strikeTraits, tickTraits, adjustHit, traitsOf, type TraitFighter } from "./combat-traits";
function fighter(id: string): TraitFighter {
  return { id, hp: 50, max: 100, qi: 12, maxQi: 40 };
}
const blade = [
  { kind: "毒伤", power: 3 },
  { kind: "虚弱", power: 2 },
] as const;
it("命中后按中招者行动结算，重复刷新不翻倍，虚弱期过后复原", () => {
  const a = fighter("a"),
    b = fighter("b");
  strikeTraits(a, b, blade, [], 0);
  expect(b.conditions).toBeUndefined();
  strikeTraits(a, b, blade, [], 10);
  strikeTraits(a, b, blade, [], 10);
  expect(b.conditions).toHaveLength(2);
  expect(adjustHit(20, b, [], [])).toBeLessThan(20);
  tickTraits(b, []);
  expect(b.hp).toBe(47);
  const next = JSON.parse(JSON.stringify(b));
  tickTraits(next, []);
  expect(adjustHit(20, next, [], [])).toBe(20);
  tickTraits(next, []);
  tickTraits(next, []);
  expect(next.hp).toBe(41);
});
it("只算实穿、完好、归属吻合的物件；心法常驻，招式只随本招发动", () => {
  const gear = {
    name: "软剑",
    quantity: 1,
    owner: "甲",
    equipped: true,
    craft: { id: "a", slot: "held", durability: 90 },
    battleTraits: blade,
  };
  const card = {
    attire: { worn: { held: { itemId: "a" } } },
    sectArts: { 内息诀: [{ kind: "回气", power: 2 }], 炎掌: [{ kind: "灼伤", power: 1 }] },
  };
  expect(traitsOf(card, [gear], "甲", ["内息诀"], "炎掌")).toHaveLength(4);
  for (const patch of [
    { owner: "乙" },
    { damaged: true },
    { equipped: false },
    { durability: 0 },
    { craft: { ...gear.craft, id: "b" } },
  ])
    expect(traitsOf(card, [{ ...gear, ...patch }], "甲", ["内息诀"])).toEqual([{ kind: "回气", power: 2 }]);
  const a = fighter("a"),
    b = fighter("b");
  strikeTraits(a, b, blade, [{ kind: "抗毒", power: 3 }], 10);
  expect(b.conditions?.some((x) => x.kind === "毒伤")).toBeFalsy();
  tickTraits(b, [
    { kind: "回气", power: 2 },
    { kind: "生息", power: 1 },
  ]);
  expect(b.qi).toBeGreaterThan(12);
  expect(b.hp).toBeGreaterThan(50);
});
