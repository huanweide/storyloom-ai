import { describe, expect, it } from "vitest";
import {
  applyAttirePatch,
  applyShopBuffsToPrice,
  applyWorldStatsPatch,
  buildSelfAwarenessContext,
  consumeShopBuff,
  extractWorldPatch,
  formatSpeechWithGag,
  hasGagRestraint,
  hasSpreaderRestraint,
  isNudeAttire,
} from "./world-status";
import { defaultAttire, removeSlot } from "./attire";

describe("v3.90 world-status", () => {
  it("全裸 / 口球 / 分腿器自我认知与台词受限", () => {
    let a = defaultAttire();
    for (const s of ["outer", "top", "bottom", "intimate", "underwear"] as const) a = removeSlot(a, s);
    a = { ...a, restraints: ["gag", "spreader"] };

    expect(isNudeAttire(a)).toBe(true);
    expect(hasGagRestraint(a)).toBe(true);
    expect(hasSpreaderRestraint(a)).toBe(true);

    const ctx = buildSelfAwarenessContext("阮白", a, { corruption: 12, sexPartners: 1, exposureCount: 2 });
    expect(ctx).toContain("全裸");
    expect(ctx).toContain("无法清晰吐字");
    expect(ctx).toContain("分腿器");
    expect(ctx).toContain("堕落值 12/100");
    expect(ctx).toContain("性爱人数 1");

    const sp = formatSpeechWithGag("帮我便宜两成", a);
    expect(sp.gagged).toBe(true);
    expect(sp.text).toContain("呜咽");
    expect(sp.text).toContain("帮我便宜两成");
  });

  it("extractWorldPatch 与 applyAttirePatch 正向穿脱/解除束缚并隐藏标签", () => {
    const raw = `柳姨递来一件旧外袍替你披上，又解开了口球。\n<world_patch>{"attire":{"wear":[{"slot":"outer","name":"旧外袍"}],"removeRestraint":["gag"]},"buff":{"label":"下次免费","freeNext":true},"stats":{"corruptionDelta":4,"sexPartnersDelta":1,"exposureDelta":1,"note":"暗巷过夜"}}</world_patch>`;
    const { cleanText, patch } = extractWorldPatch(raw);
    expect(cleanText).not.toContain("<world_patch>");
    expect(patch?.attire?.wear?.[0].name).toBe("旧外袍");

    const bound = { ...removeSlot(defaultAttire(), "outer"), restraints: ["gag" as const] };
    const nextAttire = applyAttirePatch(bound, patch?.attire);
    expect(nextAttire.worn.outer?.name).toBe("旧外袍");
    expect(nextAttire.restraints || []).not.toContain("gag");

    const nextStats = applyWorldStatsPatch({ corruption: 10, sexPartners: 0, exposureCount: 0 }, patch?.stats);
    expect(nextStats).toEqual({ corruption: 14, sexPartners: 1, exposureCount: 1, lastNote: "暗巷过夜" });
  });

  it("店铺 Buff 真实改价与「下次购买免费」单次核销", () => {
    const buffs = [
      { id: "b1", shopkeeper: "柳姨", label: "全店7折", discountPct: 30, freeNext: false, expiresRound: 12, createdAt: "" },
      { id: "b2", shopkeeper: "柳姨", label: "下次购买免费", discountPct: 100, freeNext: true, createdAt: "" },
    ];
    const r1 = applyShopBuffsToPrice(100, buffs, "柳姨", 9);
    expect(r1.finalPrice).toBe(0);
    expect(r1.freeUsed).toBe(true);

    const afterFree = consumeShopBuff(buffs, r1.appliedBuff?.id);
    const r2 = applyShopBuffsToPrice(100, afterFree, "柳姨", 9);
    expect(r2.finalPrice).toBe(70);

    const expired = applyShopBuffsToPrice(100, afterFree, "柳姨", 15);
    expect(expired.finalPrice).toBe(100);
  });
});
