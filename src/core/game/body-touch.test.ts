/**
 * 身体触摸系统测试（用户 2026-12-19：剪影男女各一套、部位可自定义语义、
 * 触摸有反应、摧毁要先禁锢、砍下得到一只腿、自定义互动如击打）。
 */
import { describe, it, expect } from "vitest";
import {
  createBodyModel,
  findPart,
  findPartByAlias,
  renamePart,
  DEFAULT_INTERACTIONS,
  upsertInteraction,
  removeInteraction,
  applyBodyInteraction,
} from "./body-touch";

describe("body model · 男女两套剪影部位", () => {
  it("男女各一套，部位齐全（15 处）", () => {
    for (const g of ["male", "female"] as const) {
      const m = createBodyModel(g);
      expect(m.gender).toBe(g);
      expect(m.parts).toHaveLength(15);
      expect(m.parts.every((p) => p.intact)).toBe(true);
    }
  });

  it("男女私处默认名称不同（古风雅称），玉臀都有", () => {
    expect(findPart(createBodyModel("male"), "genital")?.label).toBe("玉茎");
    expect(findPart(createBodyModel("female"), "genital")?.label).toBe("玉门");
    expect(findPart(createBodyModel("female"), "buttocks")?.label).toBe("玉臀");
  });

  it("可自定义名称与语义：改成「腚」后按新语义也能找到", () => {
    let m = createBodyModel("female");
    m = renamePart(m, "buttocks", { label: "腚", aliases: ["屁股", "臀部", "后臀", "腚"] });
    expect(findPart(m, "buttocks")?.label).toBe("腚");
    expect(findPartByAlias(m, "后臀")?.id).toBe("buttocks");
    expect(findPartByAlias(m, "玉门")?.id).toBe("genital");
  });

  it("renamePart 不改原模型（纯函数）", () => {
    const a = createBodyModel("male");
    const b = renamePart(a, "head", { label: "脑袋" });
    expect(findPart(a, "head")?.label).toBe("头");
    expect(findPart(b, "head")?.label).toBe("脑袋");
  });
});

describe("interactions · 默认三条 + 自定义", () => {
  it("默认：触摸 / 击打 / 摧毁；摧毁需要先禁锢", () => {
    expect(DEFAULT_INTERACTIONS.map((i) => i.label)).toEqual(["触摸", "击打", "摧毁"]);
    expect(DEFAULT_INTERACTIONS.find((i) => i.kind === "destroy")?.requiresRestrain).toBe(true);
    expect(DEFAULT_INTERACTIONS.find((i) => i.kind === "touch")?.requiresRestrain).toBe(false);
  });

  it("可新增自定义互动（如「用力揉捏」），可删，默认三条删不掉", () => {
    let list = upsertInteraction(DEFAULT_INTERACTIONS, { label: "揉捏", kind: "custom" });
    expect(list.some((i) => i.label === "揉捏")).toBe(true);
    list = removeInteraction(list, "custom:揉捏");
    expect(list.some((i) => i.label === "揉捏")).toBe(false);
    expect(removeInteraction(DEFAULT_INTERACTIONS, "touch")).toHaveLength(3);
  });
});

describe("applyBodyInteraction · 结算", () => {
  const model = createBodyModel("female");
  const ctx = { restrained: false, npcName: "苏绾" };

  it("触摸：永远可做，给出 NPC 反应", () => {
    const r = applyBodyInteraction(model, "leftLeg", DEFAULT_INTERACTIONS[0], ctx);
    expect(r.ok).toBe(true);
    expect(r.reaction).toContain("苏绾");
    expect(r.event).toContain("左腿");
    expect(r.model.parts.every((p) => p.intact)).toBe(true);
  });

  it("摧毁：没禁锢 → 拒绝，原因说明「得先禁锢」，部位完好", () => {
    const destroy = DEFAULT_INTERACTIONS[2];
    const r = applyBodyInteraction(model, "leftLeg", destroy, ctx);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("禁锢");
    expect(findPart(r.model, "leftLeg")?.intact).toBe(true);
    expect(r.loot).toBeUndefined();
  });

  it("摧毁：已禁锢 → 成功，部位缺失、得到一只腿、关系 -20", () => {
    const destroy = DEFAULT_INTERACTIONS[2];
    const r = applyBodyInteraction(model, "leftLeg", destroy, { ...ctx, restrained: true });
    expect(r.ok).toBe(true);
    expect(findPart(r.model, "leftLeg")?.intact).toBe(false);
    expect(r.loot?.name).toContain("苏绾");
    expect(r.loot?.name).toContain("左腿");
    expect(r.relationDelta).toBe(-20);
    expect(r.reaction).toContain("咆哮");
    expect(model.parts.every((p) => p.intact)).toBe(true); // 原模型不动
  });

  it("已缺失的部位：再碰拒绝并说明", () => {
    const destroy = DEFAULT_INTERACTIONS[2];
    const once = applyBodyInteraction(model, "leftLeg", destroy, { ...ctx, restrained: true });
    const twice = applyBodyInteraction(once.model, "leftLeg", destroy, { ...ctx, restrained: true });
    expect(twice.ok).toBe(false);
    expect(twice.reason).toContain("左腿");
  });

  it("击打：恶声相向，关系 -2", () => {
    const strike = DEFAULT_INTERACTIONS[1];
    const r = applyBodyInteraction(model, "head", strike, ctx);
    expect(r.ok).toBe(true);
    expect(r.relationDelta).toBe(-2);
    expect(r.reaction).toContain("苏绾");
  });

  it("自定义互动（击打→揉捏）按模板替换部位名", () => {
    const custom = upsertInteraction([], { label: "轻挠", kind: "custom", template: "轻挠{part}" })[0];
    const r = applyBodyInteraction(model, "buttocks", custom, ctx);
    expect(r.ok).toBe(true);
    expect(r.event).toContain("玉臀");
    expect(r.reaction).toContain("轻挠玉臀");
  });

  it("按自定义语义也能定位部位（传入别名）", () => {
    const r = applyBodyInteraction(model, "小穴", DEFAULT_INTERACTIONS[0], ctx);
    expect(r.ok).toBe(true);
    expect(r.event).toContain("玉门");
  });
});
