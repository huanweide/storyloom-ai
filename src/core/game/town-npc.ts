/**
 * town-npc.ts —— 城镇全员真人 NPC 角色卡底座（v3.88.0）
 *
 * 斯瑞硬规矩：
 *   「城镇商业街、奴隶、商人都是真人 NPC，有角色卡，无例外；
 *     城镇里任何有角色卡的 NPC 也能进场地同台。」
 *
 * 提供：
 *   1. ensureTownNpcSheet() —— 若 characterSheets 中尚无此人，按种子幂等建立真实角色卡；
 *   2. 城镇五场地默认常驻真人 NPC（黑市面具掌柜、待售奴隶、竞技场主事、守擂斗士）——
 *      若世界里已有同名或同角色真卡，直接复用绝不覆盖！
 */
import { seedRelationState } from "./relation-state";
import { generateNpcAttire, generateNpcCapabilities, memoryPolicyFor } from "./npc-profile-seed";
import { applyFixedAppearanceBaseline } from "./npc-appearance-baseline";

export interface TownNpcSeed {
  name: string;
  age?: number;
  title: string;
  role: string;
  gender: "female" | "male";
  bio: string;
  townVenue: "shop" | "blackmarket" | "erotic" | "arena" | "market";
  /** 可选：待售奴隶/黑市角色标价 */
  slavePrice?: number;
  /** 可选：竞技场等级 */
  arenaRank?: string;
  /** 可选：初始性格/议价风格 */
  style?: string;
  /** 可选：初始关系轴提示 */
  initialAxes?: { affection?: number; trust?: number; desire?: number; fear?: number };
}

export const DEFAULT_TOWN_NPCS: ReadonlyArray<TownNpcSeed> = Object.freeze([
  {
    name: "沈老三",
    age: 57,
    title: "回春堂掌柜",
    role: "药铺商人 · 精明公道",
    gender: "male",
    bio: "守着西街三间老药铺十余年，眼毒心细，认熟客也认货色，议价不爱虚头巴脑。",
    townVenue: "shop",
    style: "公道精明",
    initialAxes: { affection: 15, trust: 25, desire: 0, fear: 10 },
  },
  {
    name: "陆青砚",
    age: 39,
    title: "青砚剑斋掌柜",
    role: "兵刃铺东家 · 识铁重诺",
    gender: "male",
    bio: "曾在边关铁匠营打过八年兵刃，收手后在行商街开了间青砚剑斋。只看钢口与银钱，不卷宗门恩怨，给足银两也肯随人走上一程护镖。",
    townVenue: "shop",
    style: "沉稳干脆",
    initialAxes: { affection: 12, trust: 22, desire: 0, fear: 8 },
  },
  {
    name: "周伯",
    age: 65,
    title: "周伯茶摊",
    role: "街口茶摊老翁 · 晓百事",
    gender: "male",
    bio: "在集市转角支着两口粗陶茶锅，卖清茶也卖烈茶，南来北往的脚夫与散修常在他摊前歇脚，嘴碎但心实。",
    townVenue: "shop",
    style: "热心健谈",
    initialAxes: { affection: 20, trust: 24, desire: 0, fear: 8 },
  },
  {
    name: "陆九爷",
    age: 53,
    title: "黑门牙人",
    role: "黑市掌柜 · 禁忌交易与牙人",
    gender: "male",
    bio: "坐镇黑门后十余年的老牙人，手上一把乌木算盘，不问来路只看成色。专做禁制、毒散与活人买卖。",
    townVenue: "blackmarket",
    style: "压价狠、口风紧",
    initialAxes: { affection: 5, trust: 15, desire: 0, fear: 25 },
  },
  {
    name: "柳姨",
    age: 36,
    title: "幽阁掌柜",
    role: "黑市情趣铺女店长 · 笑里藏锋",
    gender: "female",
    bio: "开在黑门拐角红纱灯下的「幽阁情趣铺」当家，常年摇一柄檀香扇，见惯达官贵人与堕落修士。专卖口球、分腿器、玉塞、薄纱与暗室试戴；谈生意认钱也认筹码，愿拿体面、秘密或人情换便利的，她都接得住。",
    townVenue: "erotic",
    style: "慵懒精明、好色识货",
    initialAxes: { affection: 20, trust: 16, desire: 28, fear: 12 },
  },
  {
    name: "苏婉",
    age: 24,
    title: "待售文婢",
    role: "落难世家女 · 识字自尊高",
    gender: "female",
    bio: "原是小城书香门第的女儿，家道中落后被债主转卖至黑市。识字懂账、性子倔强，眼神始终不肯低下去。",
    townVenue: "blackmarket",
    slavePrice: 950,
    style: "外柔内倔",
    initialAxes: { affection: 10, trust: 8, desire: 5, fear: 42 },
  },
  {
    name: "阿蛮",
    age: 22,
    title: "待售力奴",
    role: "边荒流民 · 气力大",
    gender: "female",
    bio: "自幼在边荒讨生活，说话直来直去，对温暖与吃饱极其敏感，容易被恩威并施留住。",
    townVenue: "blackmarket",
    slavePrice: 620,
    style: "直率警惕",
    initialAxes: { affection: 18, trust: 15, desire: 10, fear: 38 },
  },
  {
    name: "铁疤",
    age: 42,
    title: "斗场执事",
    role: "地下竞技场司仪",
    gender: "male",
    bio: "退役角斗手，脸上横着一道旧剑疤。负责安排赛程、验明身手与结算彩头，谁上场他只认规矩和筹码。",
    townVenue: "arena",
    arenaRank: "C",
    style: "粗豪守规",
    initialAxes: { affection: 12, trust: 20, desire: 0, fear: 20 },
  },
  {
    name: "厉行云",
    age: 27,
    title: "流浪剑客",
    role: "地下竞技场 D 级擂主",
    gender: "male",
    bio: "缺口重刀不离手，在地下拳场连胜七场攒盘缠，招式凶狠但讲江湖分寸。",
    townVenue: "arena",
    arenaRank: "D",
    style: "冷冽干脆",
    initialAxes: { affection: 5, trust: 10, desire: 0, fear: 12 },
  },
]);

/** 幂等建卡：已有就原样保留（绝不覆盖玩家已产生的记忆/衣服/关系） */
export function ensureTownNpcSheet(
  sheets: Record<string, any>,
  seed: TownNpcSeed,
  nowIso = new Date().toISOString(),
): { sheets: Record<string, any>; created: boolean } {
  const name = String(seed.name || "").trim();
  if (!name) return { sheets, created: false };
  const existing = sheets[name];
  if (existing && typeof existing === "object") {
    // 仅为系统生成的原住民补写缺失年龄，同名自建角色保留原档。
    const fillAge = existing.isTownNpc === true && seed.age && (existing.age == null || existing.age === "");
    if (!existing.townVenue || fillAge) {
      return {
        sheets: {
          ...sheets,
          [name]: {
            ...existing,
            townVenue: existing.townVenue || seed.townVenue,
            ...(fillAge ? {age:seed.age} : {}),
            ...(seed.slavePrice && !existing.slavePrice ? { slavePrice: seed.slavePrice } : {}),
            ...(seed.arenaRank && !existing.arenaRank ? { arenaRank: seed.arenaRank } : {}),
          },
        },
        created: false,
      };
    }
    return { sheets, created: false };
  }

  const rs = seedRelationState({
    existing: seed.initialAxes ? { axes: seed.initialAxes } : undefined,
  });
  const seedInput = {
    name,
    gender: seed.gender,
    role: seed.role,
    title: seed.title,
    bio: seed.bio,
    isTownNpc: true,
    townVenue: seed.townVenue,
  };
  const caps = generateNpcCapabilities(seedInput);
  const card = applyFixedAppearanceBaseline(name, {
        name,
        ...(seed.age ? {age:seed.age} : {}),
        title: seed.title,
        role: seed.role,
        gender: seed.gender,
        bio: seed.bio,
        style: seed.style || "",
        townVenue: seed.townVenue,
        isTownNpc: true,
        ...(seed.slavePrice ? { slavePrice: seed.slavePrice, forSale: true } : {}),
        ...(seed.arenaRank ? { arenaRank: seed.arenaRank } : {}),
        ...(caps.weapons.length ? { weapons: caps.weapons } : {}),
        ...(caps.abilities.length ? { abilities: caps.abilities } : {}),
        memoryPolicy: memoryPolicyFor("core"),
        relationState: rs,
        attire: generateNpcAttire(seedInput),
        createdAt: nowIso,
        updatedAt: nowIso,
  });
  return {
    sheets: {
      ...sheets,
      [name]: card,
    },
    created: true,
  };
}

/** 批量确保城镇默认常驻角色卡都已落盘 */
export function ensureAllTownNpcs(
  sheets: Record<string, any>,
  nowIso = new Date().toISOString(),
): { sheets: Record<string, any>; createdNames: string[] } {
  let next = sheets && typeof sheets === "object" ? sheets : {};
  const createdNames: string[] = [];
  for (const seed of DEFAULT_TOWN_NPCS) {
    const r = ensureTownNpcSheet(next, seed, nowIso);
    next = r.sheets;
    if (r.created) createdNames.push(seed.name);
  }
  return { sheets: next, createdNames };
}
