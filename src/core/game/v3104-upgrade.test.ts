import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  adjustCurrencyItem,
  buildUnifiedInventory,
  migrateLegacyEconomyToItems,
  readCurrencyAmount,
  seedNpcStartingCurrency,
} from "./unified-inventory";
import {
  CLOTH_SHOP_CATALOG,
  advanceInTransitOrders,
  estimateSaleChance,
  evaluateNpcPitch,
  generateSupplierBatch,
  normalizeBlackMarketShop,
  quoteImportPrice,
  recommendClothGoods,
  settleConsignmentRound,
} from "./black-market-shop";
import { buildVerbMenu } from "./verb-core";
import type { GameItem } from "./types";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("v3104 四大模块核心升级回归", () => {
  it("货币动态物品化：老存档无损迁移、NPC 按身份启动金、防透支且幂等", () => {
    const oldItems: GameItem[] = [
      { name: "月白锦袍", quantity: 1, category: "equipment", source: "初始", acquiredRound: 0, owner: "林远" },
    ];
    const mig = migrateLegacyEconomyToItems({
      items: oldItems,
      meName: "林远",
      currencyName: "灵石",
      legacyWalletAmount: 850,
      sheets: {
        林远: { realm: "筑基" },
        苏婉: { role: "世家千金", realm: "金丹" },
        张三: { role: "小二" },
      },
      round: 2,
      seedMissingNpc: true,
    });
    expect(mig.migrated).toBe(true);
    expect(readCurrencyAmount(mig.items, "林远", "灵石")).toBe(850);
    expect(readCurrencyAmount(mig.items, "苏婉", "灵石")).toBe(seedNpcStartingCurrency({ role: "世家千金", realm: "金丹" }));
    expect(readCurrencyAmount(mig.items, "张三", "灵石")).toBe(120);

    // 幂等再迁一次不翻倍
    const mig2 = migrateLegacyEconomyToItems({
      items: mig.items,
      meName: "林远",
      currencyName: "灵石",
      legacyWalletAmount: 9999,
      round: 3,
      seedMissingNpc: true,
    });
    expect(mig2.migrated).toBe(false);
    expect(readCurrencyAmount(mig2.items, "林远", "灵石")).toBe(850);

    // 增减防透支
    const bad = adjustCurrencyItem(mig.items, "林远", "灵石", -900, 2);
    expect(bad.ok).toBe(false);
    expect(bad.balance).toBe(850);

    const ok = adjustCurrencyItem(mig.items, "林远", "灵石", -250, 2);
    expect(ok.ok).toBe(true);
    expect(ok.balance).toBe(600);
  });

  it("统一物品栏：衣物/器具/货品/消耗/货币五分类与穿戴状态联动", () => {
    const items: GameItem[] = [
      { name: "灵石", quantity: 500, category: "currency", source: "账本", acquiredRound: 1, owner: "林远" },
      { name: "绯丝抹胸", quantity: 1, category: "other", source: "衣铺", acquiredRound: 1, owner: "林远" },
      { name: "假阳具", quantity: 1, category: "other", source: "黑市", acquiredRound: 1, owner: "林远" },
      { name: "聚气丹", quantity: 3, category: "consumable", source: "药铺", acquiredRound: 1, owner: "林远" },
      { name: "旧铜镜", quantity: 1, category: "other", source: "拾遗", acquiredRound: 1, owner: "林远" },
    ];
    const all = buildUnifiedInventory({
      items,
      owner: "林远",
      currencyName: "灵石",
      attire: { worn: { intimate: { slot: "intimate", name: "绯丝抹胸", state: "worn" } }, off: {}, insertables: [{ name: "假阳具", where: "front", at: 1 }] },
    });
    expect(all.find((i) => i.name === "灵石")?.category).toBe("currency");
    expect(all.find((i) => i.name === "绯丝抹胸")?.worn).toBe(true);
    expect(all.find((i) => i.name === "假阳具")?.category).toBe("tool");
    expect(all.find((i) => i.name === "聚气丹")?.category).toBe("consumable");
    expect(all.find((i) => i.name === "旧铜镜")?.category).toBe("goods");
  });

  it("衣柜严禁偷渡暗牢、无重复攻击面板，且支持确认换装推演", () => {
    const attireSrc = read("src/components/game/saga/AttirePanel.tsx");
    expect(attireSrc).not.toContain('aria-label="暗牢入口"');
    expect(attireSrc).not.toContain("前往暗牢");
    expect(attireSrc).not.toContain("onOpenDungeon");
    expect(attireSrc).not.toContain('aria-label="攻击模式"');
    expect(attireSrc).toContain('data-testid="attire-commit-btn"');
    expect(attireSrc).toContain("ImageLightbox");
  });

  it("互动页重构：移除钱囊、攻击合并进恶意联动人偶、默认平面人偶、删多余部位告示、stage 1 三 Tab 非空", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).not.toContain("MoneyPanel");
    expect(hub).not.toContain("onOpenDungeon={");
    expect(hub).not.toContain("小穴、屁眼都在");
    expect(hub).not.toContain("没有「小穴」这个概念");
    expect(hub).toContain("useState(false)"); // body3d 默认平面
    expect(hub).toContain('data-testid="hub-attack-btn"');
    expect(hub).toContain('data-testid="malice-attack-panel"');

    // 初见 NPC 交流 / 行动(来往) / 极端(恶意) 均有选项
    const menu = buildVerbMenu({
      actor: { name: "林远", power: 40 },
      target: { id: "苏婉", name: "苏婉", kind: "npc", alive: true, present: true, trust: 0, power: 40 },
      stage: 1,
      dark: true,
    });
    const names = menu.groups.map((g) => g.name);
    expect(names).toContain("交流");
    expect(names).toContain("行动");
    expect(menu.groups.find((g) => g.name === "行动")!.verbs.length).toBeGreaterThanOrEqual(2);
  });

  it("黑市开店经营循环：防通胀公式、延迟到货、理性兜售、货架自动结算", () => {
    const rich = quoteImportPrice({ baseCost: 100, rarity: "fine", playerCash: 20000, formula: "conservative" });
    const poor = quoteImportPrice({ baseCost: 100, rarity: "fine", playerCash: 200, formula: "conservative" });
    expect(rich.quotedCost).toBeGreaterThan(poor.quotedCost);

    const batch = generateSupplierBatch({ intent: "女装轻纱与玉雕器具", round: 1, playerCash: 500, seed: 42 });
    expect(batch.length).toBe(4);
    expect(batch[0].delayRounds).toBeGreaterThanOrEqual(1);

    let shop = normalizeBlackMarketShop({
      inTransit: [{ orderId: "o1", item: { ...batch[0], delayRounds: 2 }, orderedRound: 1, arriveRound: 3, paidAmount: batch[0].quotedCost }],
      shelf: [{ id: "s1", name: batch[0].name, category: "clothing", rarity: "fine", askPrice: 120, marketValue: 130, qty: 1, listedRound: 1, appeal: 85 }],
    });
    const early = advanceInTransitOrders({ shop, items: [], owner: "林远", currentRound: 2 });
    expect(early.arrived.length).toBe(0);
    const arrived = advanceInTransitOrders({ shop, items: [], owner: "林远", currentRound: 3 });
    expect(arrived.arrived.length).toBe(1);
    expect(arrived.items[0].name).toBe(batch[0].name);

    expect(estimateSaleChance(80, 100, 20).tier).toBe("easy");
    expect(estimateSaleChance(260, 100, 10).tier).toBe("hard");

    const refused = evaluateNpcPitch({ itemName: "假阳具", category: "tool", askPrice: 900, marketValue: 100, npcPersona: "清冷修道女弟子", trust: 0 });
    expect(refused.decision).toBe("refuse");
    const bought = evaluateNpcPitch({ itemName: "烟霞裙", category: "clothing", askPrice: 95, marketValue: 120, npcPersona: "爱美世家千金", trust: 40, pitchText: "江南孤品，最衬姑娘气质" });
    expect(bought.decision).toBe("buy");

    const settled = settleConsignmentRound({ shop, currentRound: 2, rollFn: () => 0.1 });
    expect(settled.revenue).toBe(120);
    expect(settled.receipts.length).toBe(1);
  });

  it("城镇全品类衣铺覆盖五类 + 偏好推荐 + 3D 后庭暖肤重映射", () => {
    const cats = new Set(CLOTH_SHOP_CATALOG.map((g) => g.subCategory));
    expect(cats.has("男装")).toBe(true);
    expect(cats.has("女装")).toBe(true);
    expect(cats.has("内衣/内裤")).toBe(true);
    expect(cats.has("饰品")).toBe(true);
    expect(cats.has("器具")).toBe(true);
    expect(recommendClothGoods("内衣").some((g) => g.subCategory === "内衣/内裤")).toBe(true);

    const animeLook = read("src/components/game/saga/doll-anime-look.ts");
    expect(animeLook).toContain("remapAnusVertexColors");
    expect(animeLook).toContain("AnusRosetteSkin");
  });

  it("换装落定直接跳过骰子关闭抽屉发起推演 + 全局默认自动滚底", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain('data-testid="auto-scroll-toggle"');
    expect(page).toContain('storyloom_auto_scroll');
    expect(page).toContain('opts?.commitOutfit');
    expect(page).toContain('runAction("custom", t, undefined, undefined, undefined, true)');

    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain('commitOutfit: true');

    const attire = read("src/components/game/saga/AttirePanel.tsx");
    expect(attire).toContain('async function commitOutfitToStory');
    expect(attire).toContain('accepted === false');
  });
});
