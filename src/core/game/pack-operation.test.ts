import { describe, expect, it } from "vitest";
import { resolvePackOperation } from "./pack-operation";
import { buildActionPrompt } from "./game-prompts";

const op = { kind: "use", item: "水镜" } as const;
const mirror = { name: op.item, quantity: 2, owner: "玩家" };
describe("玩家物品选择使用", () => {
  it.each([
    ["quest", "use", false], ["other", "use", false], ["currency", "use", false],
    ["equipment", "equip", false], ["consumable", "consume", true],
  ])("%s 的实际结算与提示一致", (category, operation, spends) => {
    const result = resolvePackOperation([{ ...mirror, category }], "林渡", op);
    expect(result).toMatchObject({ operation, spends, quantity: 1, owner: "玩家" });
    const prompt = buildActionPrompt({ actionType: "use_item", actionText: "使用水镜", sessionId: "s", worldOp: op }, result);
    expect(prompt.includes("背包已划掉")).toBe(spends);
    expect(prompt.includes("保留原物")).toBe(!spends);
  });
  it("装备可卸，普通物可弃，禁弃与空数量不可绕过", () => {
    expect(resolvePackOperation([{ ...mirror, category: "equipment", equipped: true }], "林渡", op)?.operation).toBe("unequip");
    const discard = { ...op, kind: "discard" } as const;
    expect(resolvePackOperation([mirror], "林渡", discard)?.operation).toBe("discard");
    for (const extra of [{ bound: "不可弃" }, { category: "currency" }, { quantity: 0 }])
      expect(() => resolvePackOperation([{ ...mirror, ...extra }], "林渡", discard)).toThrow();
  });
  it("同名不误动旁人财物", () => {
    const npc = { ...mirror, owner: "宫主" };
    expect(resolvePackOperation([npc, mirror], "林渡", op)?.owner).toBe("玩家");
    expect(() => resolvePackOperation([npc, mirror], "林渡", { ...op, owner: "宫主" })).toThrow();
  });
});

