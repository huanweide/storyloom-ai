/**
 * artifact-tier 判别测试（maxloop 3.3：旧红新绿）· 2026-12-31 用户令
 *
 * baseline（旧行为）：
 *   - effectOf 同系功法数值全同（名字正则推断），熟练度只有 force +2~6；
 *   - gearBonuses 装备 clamp(45/30/14/12/8) 与品级无关；
 *   - 无品级概念：九阳真经与听息诀在数值体系里的「排面」差异没有表达。
 * candidate：品级倍率放大 + 显式标注优先 + 凡品兜底零回归 + 传说封顶。
 */
import { describe, it, expect } from "vitest";
import {
  ARTIFACT_TIERS, parseTier, inferArtTier, inferGearTier,
  artTierOf, gearTierOf, tierForceCap, TIER_CAP,
  practiceGainMul, venueDamageMul, restRecovery,
} from "./artifact-tier";
import { effectOf, battleStats, gearBonuses } from "./study-loadout";

describe("品级表：8 档齐全，封顶传说", () => {
  it("色彩足够多：8 档各有色值，色彩不重复", () => {
    const colors = ARTIFACT_TIERS.map((t) => t.color);
    expect(ARTIFACT_TIERS).toHaveLength(8);
    expect(new Set(colors).size).toBe(8);
  });
  it("数值梯度单调递增：mult 与 glow 都只升不降", () => {
    for (let i = 1; i < ARTIFACT_TIERS.length; i++) {
      expect(ARTIFACT_TIERS[i].mult).toBeGreaterThan(ARTIFACT_TIERS[i - 1].mult);
      expect(ARTIFACT_TIERS[i].glow).toBeGreaterThanOrEqual(ARTIFACT_TIERS[i - 1].glow);
    }
  });
  it("封顶传说：TIER_CAP=legend；超高品词收到传说不丢失意图", () => {
    expect(TIER_CAP).toBe("legend");
    expect(parseTier("不朽级")?.key).toBe("legend");
    expect(parseTier("史诗")?.key).toBe("legend");
    expect(parseTier("永恒级")?.key).toBe("legend");
    // 不存在 8 档之外的品级
    expect(ARTIFACT_TIERS.some((t) => t.label === "不朽")).toBe(false);
  });
});

describe("① 功法品级：同一套本事，品级不同数值不同", () => {
  it("九阳真经（36hp+48qi）评分推断 → 珍品：数值被放大", () => {
    const t = inferArtTier(0, 36, 48, 3);
    expect(t.key).toBe("purple");
    expect(t.mult).toBe(1.55);
    const card = { powerPanel: { arts: [{ name: "九阳真经", mastery: "化境" }] } };
    const eff = effectOf("九阳真经", card);
    expect(eff.hp).toBe(Math.round(36 * 1.55));   // 56
    expect(eff.qi).toBe(Math.round(48 * 1.55));   // 74
  });
  it("小功法（force 5）→ 良品：数值温和放大", () => {
    expect(inferArtTier(5, 0, 0, 0).key).toBe("green");
    expect(inferArtTier(5, 0, 0, 0).mult).toBe(1.15);
  });
  it("推断封顶极品：想上灵品/金品/传说必须显式标注（防旧卡数值失控）", () => {
    const t = inferArtTier(16, 0, 0, 0);
    expect(t.key).toBe("purple");
    expect(t.glow).toBeLessThanOrEqual(2);
  });
  it("作者显式标注优先：轮回天宫标金品 → force/hp 按金品放大（用户例：血量联动）", () => {
    const card = { powerPanel: { arts: [{ name: "轮回天宫", mastery: "化境", tier: "金品" }] } };
    const eff = effectOf("轮回天宫", card);
    const t = artTierOf("轮回天宫", card, eff);
    expect(t.key).toBe("gold");
    // 血量联动落在 battleStats：带金品轮回天宫的卡，体力高于不带时
    const withArt = battleStats({ name: "甲", realm: "筑基", powerPanel: { arts: [{ name: "轮回天宫", tier: "金品", mastery: "化境" }] } });
    expect(withArt.hp).toBeGreaterThan(100);
  });
  it("未标注的旧功法：按评分自动归档，膨胀温和（force 6 → 良品/上品 ×1.15~1.3）", () => {
    const card = { powerPanel: { arts: [{ name: "无名小功法" }] } };
    const eff = effectOf("无名小功法", card);
    const t = artTierOf("无名小功法", card, eff);
    expect(["green", "blue"]).toContain(t.key);
    expect(eff.force).toBeLessThanOrEqual(9);   // 6×1.3=8，膨胀受控
  });
});

describe("② 装备品级：数值倍率 + 上限随 glow 放宽 + 传说封顶", () => {
  it("显式 item.tier=传说：atk 上限从 14 放宽到 14×(1+4×0.6)≈48，高数值真进得来", () => {
    const card = {
      name: "甲", realm: "金丹",
      items: [{ name: "屠龙刀", equipped: true, tier: "传说", effect: { atk: 40, def: 10 } }],
    };
    const g = gearBonuses(card);
    expect(g.atk).toBeGreaterThan(16);          // 旧 clamp(14) 会吃掉品级差距
    expect(g.atk).toBeLessThanOrEqual(80);
  });
  it("未标注的强武器：评分归档珍品，膨胀受控（单件 31 → 聚合上限 27）", () => {
    const card = {
      name: "乙",
      items: [{ name: "铁剑", equipped: true, effect: { atk: 20, def: 20 } }],
    };
    const g = gearBonuses(card);
    expect(g.atk).toBe(27);                     // 单件 20×1.55=31，被聚合上限 round(16×1.7)=27 收住
    expect(g.maxGlow).toBe(2);                  // 珍品光晕
  });
  it("gearTierOf：atk 主轴评分推断（普通武器=良品，强武器封顶极品）", () => {
    expect(gearTierOf({ tier: "", effect: { atk: 3 } }).key).toBe("green");
    expect(gearTierOf({ effect: { atk: 8, def: 8, hp: 40 } }).glow).toBeLessThanOrEqual(2);
  });
  it("tierForceCap：凡品 18 不变，传说 42（熟练度不再是唯一天花板）", () => {
    expect(tierForceCap(ARTIFACT_TIERS[0])).toBe(18);
    expect(tierForceCap(ARTIFACT_TIERS[7])).toBe(42);
  });
});

describe("③ 气血联动：境界之外的第二条血量来源", () => {
  it("被动功法品级抬气血：极品护体功法 hp 高于凡品同款", () => {
    const high = battleStats({ name: "丙", realm: "筑基", powerPanel: { arts: [{ name: "九阳真经" }] } });
    const low = battleStats({ name: "丙", realm: "筑基" });
    expect(high.hp).toBeGreaterThan(low.hp);    // 36×1.55=67 血进来
  });
});

describe("可玩度联动三件：修炼效率 / 战场修正 / 战后调息", () => {
  it("修炼效率随品级递增：凡品一日一日，传说一日顶两日二", () => {
    expect(practiceGainMul(ARTIFACT_TIERS[0])).toBe(1.0);
    expect(practiceGainMul(ARTIFACT_TIERS[6])).toBe(1.9);
    expect(practiceGainMul(ARTIFACT_TIERS[7])).toBe(2.2);
  });
  it("战场修正：切磋点到为止 ×0.8，地牢刀刀见血 ×1.15，街头/擂台常态", () => {
    expect(venueDamageMul("spar")).toBe(0.8);
    expect(venueDamageMul("dungeon")).toBe(1.15);
    expect(venueDamageMul("street")).toBe(1.0);
    expect(venueDamageMul("arena")).toBe(1.0);
    expect(venueDamageMul(undefined)).toBe(1.0);
  });
  it("战后调息：境界越高回得越多；自造境界回落基线", () => {
    const high = restRecovery("渡劫");
    const low = restRecovery("练气");
    expect(high.rate).toBeGreaterThan(low.rate);
    expect(low.rate).toBeGreaterThanOrEqual(0.18);
    expect(restRecovery("域界巅峰").rate).toBe(0.18);   // parseRealm 认不出 → rank 1 基线
    expect(restRecovery("渡劫").label).toContain("调息");
  });
  it("功法品级加成调息：身边有金品功法，恢复率再抬一档", () => {
    const withGold = restRecovery("练气", { powerPanel: { arts: [{ name: "轮回天宫", tier: "金品" }] } });
    const bare = restRecovery("练气");
    expect(withGold.rate).toBeGreaterThan(bare.rate);
    expect(withGold.rate).toBeLessThanOrEqual(0.6);
  });
});
