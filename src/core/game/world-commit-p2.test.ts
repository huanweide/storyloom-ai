import { describe, expect, it } from "vitest";
import {
  applyNpcBiasPatches,
  buildNpcBiasBoard,
  buildWorldPatchInstruction,
  extractWorldPatch,
  normalizeNpcBiases,
} from "./world-status";
import {
  applyShopTransferToRegistry,
  isManagerAvailable,
  normalizeShopRegistry,
  resolveActiveManager,
} from "./shop-registry";
import {
  inheritCrossChapterMemory,
  mergeExtensions,
  parseExtensions,
} from "./session-extensions";

describe("P2 统一世界提交协议（偏见 · 死亡双口径 · 店铺易主 · 扩展白名单）", () => {
  it("偏见标签跨换装持续存在，支持化解，并按当事人和在场对象注入提示词", () => {
    const afterAdd = applyNpcBiasPatches(
      [],
      [
        {
          who: "沈老三",
          target: "主角",
          reason: "衣冠不整进店索药",
          tone: "negative",
          strength: 2,
        },
        {
          who: "柳姨",
          target: "主角",
          reason: "暗室一见合眼缘",
          tone: "positive",
          strength: 1,
        },
      ],
      "主角",
      3,
    );
    expect(afterAdd).toHaveLength(2);
    expect(afterAdd[0].who).toBe("沈老三");
    expect(afterAdd[0].tone).toBe("negative");
    expect(afterAdd[0].strength).toBe(2);

    // 换装后只要沈老三在场，板里必须还看得到这条偏见；不在场的柳姨不混入
    const board = buildNpcBiasBoard(afterAdd, "主角", ["沈老三"]);
    expect(board).toContain("沈老三");
    expect(board).toContain("衣冠不整进店索药");
    expect(board).not.toContain("柳姨");

    // 化解后不再注入
    const afterResolve = applyNpcBiasPatches(
      afterAdd,
      [{ who: "沈老三", target: "主角", reason: "衣冠不整进店索药", resolved: true }],
      "主角",
      5,
    );
    expect(afterResolve.find((b) => b.who === "沈老三")?.resolved).toBe(true);
    expect(buildNpcBiasBoard(afterResolve, "主角", ["沈老三"])).toBe("");
    expect(normalizeNpcBiases([{ who: "", reason: "无效" }])).toEqual([]);
  });

  it("掌柜死亡双口径一致：顶层 sheet.dead === true 或 relationState.dead === true 都判为空缺不可用", () => {
    const reg = normalizeShopRegistry(undefined);
    const sheetsTopDead = {
      沈老三: { name: "沈老三", dead: true, relationState: {} },
    };
    const sheetsRelDead = {
      沈老三: { name: "沈老三", relationState: { dead: true } },
    };

    expect(isManagerAvailable(sheetsTopDead, "沈老三")).toBe(false);
    expect(resolveActiveManager(reg.shop, sheetsTopDead)).toMatchObject({
      managerName: "沈老三",
      vacant: true,
      reason: "dead",
    });

    expect(isManagerAvailable(sheetsRelDead, "沈老三")).toBe(false);
    expect(resolveActiveManager(reg.shop, sheetsRelDead)).toMatchObject({
      managerName: "沈老三",
      vacant: true,
      reason: "dead",
    });
  });

  it("店铺易主 / 换掌柜 / 置空：支持按 shopId 或招牌名修改并保留其它铺面", () => {
    const reg = normalizeShopRegistry(undefined);
    const r1 = applyShopTransferToRegistry(
      reg,
      { shopName: "回春堂", newOwner: "主角", newManager: "阿青", reason: "逼其让铺" },
      { 阿青: { name: "阿青" } },
      "主角",
    );
    expect(r1.changed).toBe(true);
    expect(r1.registry.shop.ownerName).toBe("主角");
    expect(r1.registry.shop.managerName).toBe("阿青");
    expect(r1.registry.erotic.managerName).toBe("柳姨");

    const r2 = applyShopTransferToRegistry(
      r1.registry,
      { shopId: "shop", vacant: true, reason: "原掌柜遇害" },
      {},
      "主角",
    );
    expect(r2.changed).toBe(true);
    expect(r2.registry.shop.managerName).toBe("");
  });

  it("session-extensions 必须持久化并跨章继承 shopRegistry 与 npcBiases（修复静默丢弃 bug）", () => {
    const reg = normalizeShopRegistry({
      shop: { shopId: "shop", name: "青叶堂", managerName: "阿青", ownerName: "主角", stockTheme: "herbs", buyPrice: 1800, isPublic: true },
    });
    const biases = applyNpcBiasPatches(
      [],
      [{ who: "周伯", target: "主角", reason: "上次大闹茶摊", tone: "wary", strength: 2 }],
      "主角",
      4,
    );

    const merged = mergeExtensions(
      { causality: [], declaredFacts: [], goals: [] },
      { shopRegistry: reg, npcBiases: biases },
    );
    const parsed = parseExtensions(merged);
    expect(parsed.shopRegistry?.shop?.name).toBe("青叶堂");
    expect(parsed.shopRegistry?.shop?.ownerName).toBe("主角");
    expect(parsed.npcBiases?.[0]?.who).toBe("周伯");

    const inherited = inheritCrossChapterMemory(merged);
    expect(inherited.shopRegistry?.shop?.managerName).toBe("阿青");
    expect(inherited.npcBiases?.[0]?.reason).toBe("上次大闹茶摊");
  });

  it("extractWorldPatch 与协议提示支持 bias / dead / shopTransfer / alertDelta", () => {
    const raw =
      '正文内容。\n<world_patch>{"dead":["沈老三"],"shopTransfer":{"shopId":"shop","newOwner":"主角","vacant":true},"bias":[{"who":"周伯","reason":"目睹当街杀害掌柜","tone":"wary","strength":3}],"alertDelta":2}</world_patch>';
    const { cleanText, patch } = extractWorldPatch(raw);
    expect(cleanText).toBe("正文内容。");
    expect(patch?.dead).toEqual(["沈老三"]);
    expect(patch?.shopTransfer?.shopId).toBe("shop");
    expect(patch?.bias?.[0]?.who).toBe("周伯");
    expect(patch?.alertDelta).toBe(2);

    const instr = buildWorldPatchInstruction();
    expect(instr).toContain("dead");
    expect(instr).toContain("shopTransfer");
    expect(instr).toContain("bias");
    expect(instr).toContain("alertDelta");
  });
});
