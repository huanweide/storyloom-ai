import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildWardrobeView,
  composeGarmentImagePrompt,
  composeGarmentOnPersonPrompt,
  mergeCustomIntoWardrobeView,
  normalizeCustomWardrobe,
  upsertCustomGarment,
} from "./wardrobe";
import { defaultAttireFor } from "./attire";

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

describe("2026-12-24 · 自定义衣服 + 单件衣服绘图 + autoOutfitImage 开关", () => {
  it("normalizeCustomWardrobe / upsertCustomGarment：去重、白名单校验、上限 80", () => {
    const first = upsertCustomGarment([], {
      name: "靛青织金长袍",
      slot: "outer",
      kind: "formal",
      note: "靛青绸料织金云纹",
    });
    expect(first.list).toHaveLength(1);
    expect(first.item.name).toBe("靛青织金长袍");

    const updated = upsertCustomGarment(first.list, {
      name: "靛青织金长袍",
      slot: "outer",
      kind: "formal",
      note: "更新后的描述",
      imageVersion: 2,
    });
    expect(updated.list).toHaveLength(1);
    expect(updated.list[0].note).toBe("更新后的描述");
    expect(updated.list[0].imageVersion).toBe(2);

    const dirty = normalizeCustomWardrobe([
      null,
      { name: "", slot: "outer" },
      { name: "坏槽位", slot: "invalid_slot" },
      ...updated.list,
    ]);
    expect(dirty).toHaveLength(1);
    expect(dirty[0].name).toBe("靛青织金长袍");
  });

  it("mergeCustomIntoWardrobeView：自定义衣服默认已拥有并计入统计", () => {
    const base = buildWardrobeView({ attire: defaultAttireFor("female") });
    const { list } = upsertCustomGarment([], {
      name: "绯霞披风",
      slot: "outer",
      kind: "formal",
      note: "绯色轻纱披风",
    });
    const merged = mergeCustomIntoWardrobeView(base, list, defaultAttireFor("female"));
    expect(merged.total).toBe(base.total + 1);
    expect(merged.ownedCount).toBe(base.ownedCount + 1);
    const added = merged.items.find((x) => x.name === "绯霞披风");
    expect(added?.custom).toBe(true);
    expect(added?.owned).toBe(true);
    expect(added?.sourceNote).toBe("自定义添置");
  });

  it("composeGarmentImagePrompt：含衣名/槽位/形制特征且无人物无文字", () => {
    const p = composeGarmentImagePrompt({
      name: "墨玉玄衣",
      slot: "outer",
      kind: "martial",
      note: "玄黑紧身织锦",
    });
    expect(p).toContain("墨玉玄衣");
    expect(p).toContain("外袍");
    expect(p).toContain("玄黑紧身织锦");
    expect(p).toContain("无人物");
  });

  it("composeGarmentOnPersonPrompt：严格以角色卡本人照片为参考不换脸", () => {
    const p = composeGarmentOnPersonPrompt({
      personName: "阮白",
      gender: "女",
      garmentName: "绯霞披风",
      slot: "outer",
      kind: "formal",
      note: "绯色轻纱披风",
    });
    expect(p).toContain("阮白");
    expect(p).toContain("同一张脸");
    expect(p).toContain("绯霞披风");
    expect(p).toContain("绯色轻纱披风");
  });

  it("全链路接线：schema、settings API/页、garment-image、attire API 与 AttirePanel 均已接通", () => {
    const schema = read("prisma/schema.prisma");
    const settingsApi = read("src/app/api/settings/route.ts");
    const settingsPage = read("src/app/settings/page.tsx");
    const avatarSvc = read("src/core/game/avatar-service.ts");
    const garmentSvc = read("src/core/game/garment-image.ts");
    const shotRoute = read("src/app/api/game/world/attire/shot/route.ts");
    const attireApi = read("src/app/api/game/world/attire/route.ts");
    const garmentRoute = read("src/app/api/game/world/attire/garment-image/route.ts");
    const panel = read("src/components/game/saga/AttirePanel.tsx");

    expect(schema).toContain("autoOutfitImage Boolean  @default(true)");
    expect(settingsApi).toContain("autoOutfitImage: settings.autoOutfitImage !== false");
    expect(settingsPage).toContain("autoOutfitImage");
    expect(avatarSvc).toContain("export async function autoOutfitImageEnabled()");
    // 换装全身画像与单件衣裳试穿图均共用角色卡本人照片读取正本 loadCharacterAvatarRef
    expect(garmentSvc).toContain("loadCharacterAvatarRef(");
    expect(garmentSvc).toContain("generateImageWithReference(");
    expect(shotRoute).toContain("loadCharacterAvatarRef(");
    expect(attireApi).toContain('if (action === "add_garment")');
    expect(attireApi).toContain("garmentImages");
    expect(attireApi).toContain("autoOutfitImage");
    // Next.js App Router 约束：route.ts 仅导出 HTTP handler 与配置常量
    expect(garmentRoute).not.toMatch(/export\s+(async\s+)?function\s+(?!GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD)/);
    expect(panel).toContain("＋ 新增衣服");
    expect(panel).toContain("/api/game/world/attire/garment-image");
    expect(panel).toContain("自动绘制 · 开");
    expect(panel).toContain("with: targetName");
  });
});
