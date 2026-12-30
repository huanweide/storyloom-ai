import { describe, it, expect } from "vitest";
import { assignUniquePortraits, resolveUniquePortrait } from "./portrait-uniqueness";
import { isSilhouettePortrait } from "./appearance-profile";

describe("全局立绘唯一占用防撞锁", () => {
  it("两名普通 NPC 占用同一非剪影立绘时，后者自动避撞改用候补或剪影", () => {
    const res = assignUniquePortraits({
      甲: { name: "甲", gender: "男", age: 28, portrait: "/portraits/ancient/spare-emperor.webp" },
      乙: { name: "乙", gender: "男", age: 25, portrait: "/portraits/ancient/spare-emperor.webp" },
    });
    expect(res.portraits["甲"]).toBe("/portraits/ancient/spare-emperor.webp");
    expect(res.portraits["乙"]).not.toBe("/portraits/ancient/spare-emperor.webp");
    expect(res.conflicts.length).toBe(1);
  });

  it("明确标记 twinOf（双胞胎）的角色允许同脸", () => {
    const res = assignUniquePortraits({
      沈星: { name: "沈星", gender: "女", age: 20, portrait: "/portraits/ancient/baiheng.webp" },
      沈月: { name: "沈月", gender: "女", age: 20, twinOf: "沈星", portrait: "/portraits/ancient/baiheng.webp" },
    });
    expect(res.portraits["沈星"]).toBe("/portraits/ancient/baiheng.webp");
    expect(res.portraits["沈月"]).toBe("/portraits/ancient/baiheng.webp");
    expect(res.conflicts.length).toBe(0);
  });

  it("无候补可分配时回退到对应年龄×性别剪影，且剪影不触发冲突", () => {
    const used = new Map<string, string>([
      ["/portraits/ancient/spare-emperor.webp", "旧主"],
      ["/portraits/ancient/spare-taoist.webp", "旧道"],
      ["/portraits/ancient/spare-young-swordsman.webp", "旧剑"],
    ]);
    const picked = resolveUniquePortrait(
      "新路人",
      { name: "新路人", gender: "男", age: 62, portrait: "/portraits/ancient/spare-emperor.webp" },
      used,
      { allowSpares: false }
    );
    expect(isSilhouettePortrait(picked.portrait)).toBe(true);
    expect(picked.portrait).toBe("/portraits/silhouettes/elder-male.svg");
    expect(picked.reassigned).toBe(true);
  });
});
