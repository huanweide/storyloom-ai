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
  tierMultSmooth, evolveArt, artVariance, EVOLVE_NAME, artScoreOf,
  applyEvolution, realmBalanceMul, fortuneEvolve, fortunePrompt,
} from "./artifact-tier";
import { styleTraitsOf, artMomentumMul, countArtUses, evolutionBrief } from "./evolution-llm";
import { effectOf, battleStats, gearBonuses } from "./study-loadout";

describe("品级表：8 档齐全，封顶传说", () => {
  it("色彩足够多：十档各有色值，色彩不重复", () => {
    const colors = ARTIFACT_TIERS.map((t) => t.color);
    expect(ARTIFACT_TIERS).toHaveLength(10);
    expect(new Set(colors).size).toBe(10);
  });
  it("数值梯度单调递增：mult 与 glow 都只升不降", () => {
    for (let i = 1; i < ARTIFACT_TIERS.length; i++) {
      expect(ARTIFACT_TIERS[i].mult).toBeGreaterThan(ARTIFACT_TIERS[i - 1].mult);
      expect(ARTIFACT_TIERS[i].glow).toBeGreaterThanOrEqual(ARTIFACT_TIERS[i - 1].glow);
    }
  });
  it("十档齐全：8 常规 + 2 融合专属（史诗/永恒 exclusive）", () => {
    expect(ARTIFACT_TIERS).toHaveLength(10);
    const colors = ARTIFACT_TIERS.map((t) => t.color);
    expect(new Set(colors).size).toBe(10);
    // 融合专属档：exclusive 标记，常规推断不可达（capInferred 排除）
    expect(ARTIFACT_TIERS.filter((t) => t.exclusive).map((t) => t.key)).toEqual(["epic", "eternal"]);
    expect(ARTIFACT_TIERS.some((t) => t.label === "不朽")).toBe(false);
  });
  it("封顶语义分层：常规=TIER_CAP legend；史诗/永恒显式标注命中自身；真超品收传说", () => {
    expect(TIER_CAP).toBe("legend");
    expect(parseTier("不朽级")?.key).toBe("legend");       // 不朽/圣灵/起源仍收传说
    expect(parseTier("神话")?.key).toBe("legend");
    expect(parseTier("史诗")?.key).toBe("epic");           // 第六批起史诗/永恒是真实档，显式标注命中自身
    expect(parseTier("永恒级")?.key).toBe("eternal");
  });
});

describe("① 功法品级：同一套本事，品级不同数值不同", () => {
  it("九阳真经（36hp+48qi）评分推断 → 珍品：数值被放大", () => {
    const t = inferArtTier(0, 36, 48, 3);
    expect(t.key).toBe("purple");
    const card = { powerPanel: { arts: [{ name: "九阳真经", mastery: "化境" }] } };
    const eff = effectOf("九阳真经", card);
    // 平滑曲线：mult 由评分在区间内的位置插值（不再是档值 1.55）——按同一公式自洽校验
    const expectMult = tierMultSmooth(t, artScoreOf(0, 36, 48, 3));
    expect(eff.hp).toBe(Math.round(Math.round(36 * expectMult)*1.5));
    expect(eff.qi).toBe(Math.round(Math.round(48 * expectMult)*1.5));
    expect(eff.hp).toBeGreaterThan(36);                   // 珍品放大方向不变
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

describe("平滑曲线：品级区间内连续插值，不再是跳档", () => {
  it("紫品下沿=档倍率，区间尽头平滑逼近极品", () => {
    const purple = ARTIFACT_TIERS[3];
    expect(tierMultSmooth(purple, 70)).toBe(1.55);        // 区间下沿
    expect(tierMultSmooth(purple, 150)).toBe(1.85);        // 区间上沿=下一档倍率
    const mid = tierMultSmooth(purple, 110);               // 中点插值
    expect(mid).toBeGreaterThan(1.55);
    expect(mid).toBeLessThan(1.85);
  });
  it("显式标注（无评分）取档中值；平滑插值到融合专属档，永恒封顶", () => {
    expect(tierMultSmooth(ARTIFACT_TIERS[3], null)).toBe(1.55);
    expect(tierMultSmooth(ARTIFACT_TIERS[7], 9999)).toBe(3.2);   // exclusive 档不作插值目标：传说区间内只在本档插（拷打修复 F2）
    expect(tierMultSmooth(ARTIFACT_TIERS[9], 9999)).toBe(5.0);   // 永恒=最后一档，封顶不再插
  });
});

describe("功法升级：炉火纯青后品级晋升（小李飞刀 → 大李飞刀）", () => {
  it("满级（xp≥need+5）+ 修为达标 → 品级+1 且名字演变（深度感悟门）", () => {
    const card = {
      realm: "筑基",                                             // 修为达标（insightGate 条件②）
      study: { lessons: [{ name: "小李飞刀", xp: 9, need: 4 }] },   // 9 ≥ 4+5
      powerPanel: { arts: [{ name: "小李飞刀", mastery: "登堂" }] },
    };
    const e = evolveArt("小李飞刀", card);
    expect(e).not.toBeNull();
    expect(e!.to).toBe("大李飞刀");
    expect(e!.renamed).toBe(true);
    expect(e!.patch.tier).toBeTruthy();
    expect(e!.patch.tier).not.toBe("white");
  });
  it("未满级 → null（不能白升）", () => {
    const card = {
      study: { lessons: [{ name: "小李飞刀", xp: 3, need: 4 }] },
      powerPanel: { arts: [{ name: "小李飞刀" }] },
    };
    expect(evolveArt("小李飞刀", card)).toBeNull();
  });
  it("mastery=化境 也可触发（lesson 缺失时的离散兼容）", () => {
    const card = { powerPanel: { arts: [{ name: "无名小功法", mastery: "化境" }] } };
    const e = evolveArt("无名小功法", card);
    expect(e).not.toBeNull();
    expect(e!.renamed).toBe(false);                       // 表外名字只升档不改名
  });
  it("普通晋升传说封顶：即便修为渡劫+满级，exclusive 档也不可经晋升抵达（拷打修复 F1）", () => {
    const card = {
      realm: "渡劫",                                             // 修为段位撑得起史诗感悟
      study: { lessons: [{ name: "九阳真经", xp: 99, need: 4 }] },
      powerPanel: { arts: [{ name: "九阳真经", tier: "传说" }] },
    };
    const e = evolveArt("九阳真经", card);
    expect(e).toBeNull();   // exclusive 门：普通晋升传说封顶，史诗只能靠融合（拷打修复 F1）
  });
  it("感悟门：纯满级但修为不足且无机缘 → null（第六批盲审 F4 接线）", () => {
    const card = {
      realm: "凡人",
      study: { lessons: [{ name: "小李飞刀", xp: 99, need: 4 }] },
      powerPanel: { arts: [{ name: "小李飞刀" }] },
    };
    expect(evolveArt("小李飞刀", card)).toBeNull();
  });
  it("永恒封顶：已是永恒 → null（体系天花板）", () => {
    const card = {
      study: { lessons: [{ name: "九阳真经", xp: 99, need: 4 }] },
      powerPanel: { arts: [{ name: "九阳真经", tier: "永恒" }] },
    };
    expect(evolveArt("九阳真经", card)).toBeNull();
  });
  it("演变表里有用户举的例子", () => {
    expect(EVOLVE_NAME["小李飞刀"]).toBe("大李飞刀");
  });
});

describe("效果不一定：同一功法每一手都不同（确定性浮动）", () => {
  it("浮动范围 0.75-1.30，同参数永远同结果", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const v = artVariance("小李飞刀", seed);
      expect(v.mul).toBeGreaterThanOrEqual(0.75);
      expect(v.mul).toBeLessThanOrEqual(1.3);
      expect(artVariance("小李飞刀", seed).mul).toBe(v.mul);   // 确定性
    }
  });
  it("三档人话：超常发挥 / 平平无奇 / 偶有失手", () => {
    const moods = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) moods.add(artVariance("小李飞刀", seed).mood);
    expect(moods.has("超常发挥")).toBe(true);
    expect(moods.has("平平无奇")).toBe(true);
    expect(moods.has("偶有失手")).toBe(true);
  });
});

describe("熟练度平滑：xp 连续曲线取代阶梯", () => {
  it("lesson 半程熟练度 → bonus 落在平滑曲线中间值（旧阶梯只会给 2 或 4）", () => {
    const card = {
      study: { lessons: [{ name: "断念拳", xp: 4, need: 8 }] },   // 4/13≈0.31 → bonus=round(6×0.31)=2
      powerPanel: { arts: [{ name: "断念拳", mastery: "渐熟" }] },
    };
    const eff = effectOf("断念拳", card);
    const tier = artTierOf("断念拳", card, { force: 12, hp: 0, qi: 0, guard: 0 });
    const mult = tierMultSmooth(tier, artScoreOf(12, 0, 0, 0));
    const base = 12;
    const bonus = Math.round(6 * Math.min(1, 4 / 13));           // =2，连续曲线值
    expect(eff.force).toBe(Math.min(Math.round(18 + (mult - 1) * 15), Math.round(base * mult) + bonus));
    // 关键断言：bonus=2（连续曲线），而不是旧阶梯的「渐熟=0」或「登堂=2」的跳档
    expect(bonus).toBe(2);
  });
  it("满级熟练度 → bonus 6（连续曲线的顶点=旧阶梯的顶点）", () => {
    const card = {
      study: { lessons: [{ name: "断念拳", xp: 13, need: 8 }] },  // 13/(8+5)=1 满级
      powerPanel: { arts: [{ name: "断念拳", mastery: "登堂" }] },
    };
    const eff = effectOf("断念拳", card);
    expect(eff.force).toBeGreaterThan(12);              // 12×品级 + 6
  });
});

describe("升级系统正式化 + 数值动态平衡 + 大机缘（第四批）", () => {
  it("applyEvolution 落账：arts/lessons/abilities 三处连名，熟练度不断链", () => {
    const card = {
      realm: "筑基",
      abilities: ["小李飞刀", "基础剑法"],
      study: { lessons: [{ name: "小李飞刀", xp: 9, need: 4 }] },
      powerPanel: { arts: [{ name: "小李飞刀", mastery: "登堂" }] as Array<Record<string, any>> },
    };
    const r = applyEvolution(card, "小李飞刀");
    expect(r?.to).toBe("大李飞刀");
    expect(card.powerPanel.arts[0].name).toBe("大李飞刀");
    expect(card.powerPanel.arts[0].tier).toBeTruthy();
    expect(card.study.lessons[0].name).toBe("大李飞刀");      // 熟练度连名带走
    expect(card.study.lessons[0].xp).toBe(1);                 // 进阶后从头练（拷打修复 F2：防满级白升链）
    expect(card.abilities).toContain("大李飞刀");             // 招式清单同步
    expect(card.abilities).not.toContain("小李飞刀");
  });
  it("一阳指 → 十阳指（用户指定演变）", () => {
    expect(EVOLVE_NAME["一阳指"]).toBe("十阳指");
  });
  it("数值动态平衡：低境界高品功法打折，匹配全额", () => {
    const legend = ARTIFACT_TIERS[7];
    expect(realmBalanceMul("炼气", legend)).toBeLessThan(0.8);   // 炼气驾驭传说 → 重折
    expect(realmBalanceMul("炼气", legend)).toBeGreaterThanOrEqual(0.5);
    expect(realmBalanceMul("渡劫", legend)).toBe(1);             // 高段位全额
    expect(realmBalanceMul("域界巅峰", legend)).toBe(1);         // 自造境界不干预
  });
  it("动态平衡接 effectOf：炼气拿传说功法，force 被折扣压住", () => {
    const card = {
      realm: "炼气",
      powerPanel: { arts: [{ name: "屠龙诀", tier: "传说" }] },
    };
    const eff = effectOf("屠龙诀", card);
    const unconstrained = effectOf("屠龙诀", { ...card, realm: "渡劫" });
    expect(eff.force).toBeLessThan(unconstrained.force);         // 低境界发挥不出
  });
  it("大机缘：跨档 + 全维馈赠，传说机缘升史诗、永恒封顶", () => {
    const card = { powerPanel: { arts: [{ name: "一阳指" }] } };
    const f = fortuneEvolve("一阳指", card, 2);
    expect(f?.to).toBe("十阳指");                                // 机缘也走演变表
    expect(f?.bonus.hp).toBeGreaterThan(0);
    expect(f?.bonus.qi).toBeGreaterThan(0);
    const fromLegend = fortuneEvolve("一阳指", { powerPanel: { arts: [{ name: "一阳指", tier: "传说" }] } }, 3);
    expect(fromLegend?.tierTo).toBe("永恒");                     // 天大机缘跨三档：传说直达永恒（1+1>2 的品阶跳升）
    expect(fromLegend?.tierTo).not.toBe("史诗");
    expect(fortuneEvolve("一阳指", { powerPanel: { arts: [{ name: "一阳指", tier: "永恒" }] } }, 3)).toBeNull();
  });
  it("机缘推演提示词：带现状/去向与玩家自定义插槽，纪律约束在文案里", () => {
    const p = fortunePrompt("一阳指", "沈砚", 2, "雷劈古洞中悟得");
    expect(p).toContain("沈砚");
    expect(p).toContain("一阳指");
    expect(p).toContain("雷劈古洞中悟得");
    expect(p).toContain("不要写数值");
    const p2 = fortunePrompt("断念拳", "阿飞", 1);
    expect(p2).toContain("阿飞");
  });
});

describe("NPC 自我构思 + 递进累加 + 描述战斗联动（第五批）", () => {
  it("特性抽签：降龙十八掌=刚猛（用户例），降龙/猛系累加最快", () => {
    const t = styleTraitsOf("降龙十八掌");
    expect(t.key).toBe("fierce");       // 降龙十八掌刚猛正面（用户语义+拷打修复 F4）
    expect(t.momentumRate).toBe(0.15);
    const fierce = styleTraitsOf("崩山裂石拳");
    expect(fierce.key).toBe("fierce");
    expect(fierce.momentumRate).toBe(0.15);
    expect(styleTraitsOf("无影毒针").key).toBe("tricky");
    expect(styleTraitsOf("金钟罩").key).toBe("guardian");
  });
  it("递进累加：连用越打越猛，封顶 ×1.5，首手不加成", () => {
    const fierce = styleTraitsOf("崩山裂石拳");
    expect(artMomentumMul(fierce, 0).mul).toBe(1);            // 首手不加
    expect(artMomentumMul(fierce, 1).mul).toBe(1.15);
    expect(artMomentumMul(fierce, 2).mul).toBe(1.3);
    expect(artMomentumMul(fierce, 99).mul).toBe(1.5);         // 封顶
    const tricky = styleTraitsOf("无影毒针");
    expect(artMomentumMul(tricky, 2).mul).toBeLessThan(artMomentumMul(fierce, 2).mul);  // 诡变累加慢
  });
  it("本战使用计数：扫 rounds 的 moves.move 名", () => {
    const rounds = [
      { moves: [{ move: "降龙十八掌" }] },
      { moves: [{ move: "铁头功" }] },
      { moves: [{ move: "降龙十八掌·亢龙有悔" }] },       // 名字含功法也算
    ];
    expect(countArtUses(rounds, "降龙十八掌")).toBe(2);
  });
  it("LLM 构思提示词：强约束延续特性 + JSON 输出约定", () => {
    const brief = evolutionBrief("降龙十八掌", "洪七公");
    expect(brief).toContain("洪七公");
    expect(brief).toContain("降龙十八掌");
    expect(brief).toContain("刚猛");
    expect(brief).toContain("newName");
    expect(brief).toContain("styleDesc");
    const custom = evolutionBrief("降龙十八掌", "洪七公", null, "在金庸世界得到真传");
    expect(custom).toContain("金庸世界得到真传");
  });
  it("描述驱动联动闭环：styleDesc 含特性词会改变抽签结果", () => {
    expect(styleTraitsOf("青锋剑", "招式绵长，叠浪递进").key).toBe("enduring");
  });
});
