import { describe, it, expect } from "vitest";
import { classifyNpcTier, generateNpcAttire, generateNpcCapabilities, hydrateNpcProfile, isHighRealmNpc } from "./npc-profile-seed";

describe("npc-profile-seed · 分级建卡与自主生衣（v3.94）", () => {
  it("男神君墨渊：核心级别 + 玄天神宫帝袍 + 神君兵刃本事 + 高初始声望", () => {
    const sheet = { name: "墨渊", gender: "男", role: "男主", faction: "玄天神宫", realm: "神君境" };
    expect(classifyNpcTier(sheet)).toBe("core");
    expect(isHighRealmNpc(sheet)).toBe(true);
    const att = generateNpcAttire(sheet);
    expect(att.worn.outer?.name).toBe("玄金云纹帝袍");
    expect(att.worn.intimate).toBeUndefined();
    expect(att.worn.shoes?.name).toBe("玄金踏云履");
    const caps = generateNpcCapabilities(sheet);
    expect(caps.weapons.length).toBeGreaterThan(0);
    expect(caps.abilities.length).toBeGreaterThan(0);
    expect(caps.initialRepute.fame).toBeGreaterThanOrEqual(85);
  });

  it("普通路人 NPC：轻量记录，不胡编神兵与高声望", () => {
    const sheet = { name: "老王", gender: "男", role: "茶铺帮工" };
    expect(classifyNpcTier(sheet)).toBe("regular");
    const hy = hydrateNpcProfile(sheet);
    expect(hy.sheet.attire.worn.outer?.name).toBeTruthy();
    expect(hy.sheet.weapons).toBeUndefined();
    expect(hy.sheet.abilities).toBeUndefined();
    expect(hy.initialRepute.fame).toBeLessThan(10);
    expect(hy.memoryPolicy.tier).toBe("regular");
  });

  it("多章反复出现的路人自动升为核心人物", () => {
    expect(classifyNpcTier({ name: "阿青", gender: "女", role: "医女", chapterCount: 2 })).toBe("core");
  });

  it("幂等补缺：已有 attire / weapons 绝不被覆盖", () => {
    const existing = {
      name: "墨渊",
      gender: "男",
      faction: "玄天神宫",
      realm: "神君境",
      attire: { worn: { outer: { slot: "outer", name: "自定义长袍", state: "worn" } }, off: {}, insertables: [] },
      weapons: ["自定义佩剑"],
    };
    const hy = hydrateNpcProfile(existing);
    expect(hy.sheet.attire.worn.outer?.name).toBe("自定义长袍");
    expect(hy.sheet.weapons).toEqual(["自定义佩剑"]);
  });
});
