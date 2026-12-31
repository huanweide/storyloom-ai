import type { BattleStance } from "./battle-formation";

export type CombatArchetype =
  | "assassin"
  | "grandmaster"
  | "tactician"
  | "venom"
  | "guardian"
  | "brawler";

export interface FighterCombatProfile {
  archetype: CombatArchetype;
  styleLabel: string;
  tacticHint: string;
  temperature: number;
  preferStance: (foeGuard: boolean, foeExposed: boolean, roundIdx: number) => BattleStance;
}

const SILICONFLOW_ARENA_MODELS = [
  "deepseek-ai/DeepSeek-V4.1-Flash",
  "Qwen/Qwen2.5-72B-Instruct",
  "THUDM/GLM-4-9B-0414",
  "deepseek-ai/DeepSeek-V3.2",
];

function stableHash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function listStrings(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
}

export function profileFighterCombat(
  name: string,
  sheet: Record<string, any> = {},
  items: Record<string, any>[] = [],
): FighterCombatProfile {
  const heldNames = items
    .filter((i) => i && i.equipped && i.quantity > 0 && typeof i.name === "string")
    .map((i) => i.name);
  const blob = [
    name,
    String(sheet.role || ""),
    String(sheet.personality || ""),
    ...listStrings(sheet.abilities),
    ...listStrings(sheet.moves),
    ...listStrings(sheet.weapons),
    ...heldNames,
  ].join(" ");

  if (/毒|蛇|蛤蟆|阴|狠|诡|蛊|暗算/.test(blob)) {
    return {
      archetype: "venom",
      styleLabel: "阴诡毒锋",
      tacticHint: "你行事阴狠诡谲，专找对手破绽与松懈处下手，善用虚招惑敌、暗劲催毒，话锋冷峭带刺。",
      temperature: 0.8,
      preferStance: (foeGuard, foeExposed, idx) =>
        foeGuard ? "feint" : foeExposed ? "heavy" : idx % 2 === 0 ? "feint" : "steady",
    };
  }
  if (/飞刀|刺客|暗器|快剑|无锋|匕首|隐匿|刺杀|袖箭/.test(blob)) {
    return {
      archetype: "assassin",
      styleLabel: "疾刃快刺",
      tacticHint: "你出手极快、招式简练直取要害，不喜冗长周旋；对手守稳便用虚招探隙，一旦露怯立刻痛击。",
      temperature: 0.72,
      preferStance: (foeGuard, foeExposed, idx) =>
        foeGuard ? "feint" : foeExposed ? "heavy" : idx % 3 === 1 ? "feint" : "steady",
    };
  }
  if (/护卫|侍卫|亲兵|铁布衫|金钟罩|盾|护主/.test(blob)) {
    return {
      archetype: "guardian",
      styleLabel: "坚盾护卫",
      tacticHint: "你沉稳务实、讲究后发制人，优先稳住门户护住同伴，寻准时机反震压制，言辞简短笃定。",
      temperature: 0.55,
      preferStance: (foeGuard, foeExposed) =>
        foeExposed ? "heavy" : foeGuard ? "steady" : "steady",
    };
  }
  if (/药师|奇门|箫|阵|谋|智|符|丹|儒|书生|仙|炼气|筑基|金丹/.test(blob)) {
    return {
      archetype: "tactician",
      styleLabel: "奇门巧变",
      tacticHint: "你心思玲珑、讲究算计与变化，善以虚实转换打乱对手节奏，举止雅致而暗藏机锋。",
      temperature: 0.68,
      preferStance: (foeGuard, foeExposed, idx) =>
        foeGuard ? "feint" : foeExposed ? "heavy" : idx % 3 === 0 ? "feint" : "steady",
    };
  }
  if (/降龙|宗师|大宗师|神君|掌门|霸|重锤|亢龙|太极|九阳|前辈|帮主/.test(blob)) {
    return {
      archetype: "grandmaster",
      styleLabel: "宗师沉劲",
      tacticHint: "你底蕴深厚、气度雄浑，擅长堂堂正正以刚猛厚劲压制对手，偶尔指点对方破绽，话里带着前辈风骨。",
      temperature: 0.62,
      preferStance: (foeGuard, foeExposed, idx) =>
        foeGuard ? "feint" : foeExposed || idx % 2 === 0 ? "heavy" : "steady",
    };
  }
  return {
    archetype: "brawler",
    styleLabel: "江湖游侠",
    tacticHint: "你凭一身江湖经验见招拆招，攻守兼备，该退便退、该拼便拼，言谈直爽有烟火气。",
    temperature: 0.74,
    preferStance: (foeGuard, foeExposed, idx) =>
      foeGuard ? "feint" : foeExposed ? "heavy" : idx % 3 === 2 ? "heavy" : "steady",
  };
}

export interface BattleModelConfig {
  baseURL?: string;
  architectModel?: string;
  writerModel?: string;
  reviewerModel?: string;
  summarizeModel?: string;
}

function buildModelPool(config: BattleModelConfig): string[] {
  const configured = [
    config.architectModel,
    config.writerModel,
    config.reviewerModel,
    config.summarizeModel,
  ].filter((m): m is string => typeof m === "string" && m.trim().length > 0);
  const pool = [...new Set(configured)];
  if (/siliconflow\.cn/i.test(config.baseURL || "") && pool.length < 2) {
    for (const candidate of SILICONFLOW_ARENA_MODELS) {
      if (!pool.includes(candidate)) pool.push(candidate);
    }
  }
  return pool;
}

export function pickBattleModel(
  actorName: string,
  archetype: CombatArchetype,
  config: BattleModelConfig,
): string | undefined {
  if (process.env.STORYLOOM_BATTLE_MULTI_MODEL === "0") {
    return config.architectModel;
  }
  const pool = buildModelPool(config);
  if (!pool.length) return config.architectModel;
  const idx = stableHash(`${actorName}:${archetype}`) % pool.length;
  return pool[idx];
}

export function chooseOppositeModel(
  actorName: string,
  opponentNames: string[],
  archetype: CombatArchetype,
  config: BattleModelConfig,
): string | undefined {
  if (process.env.STORYLOOM_BATTLE_MULTI_MODEL === "0") {
    return config.architectModel;
  }
  const pool = buildModelPool(config);
  if (pool.length < 2) return pool[0] ?? config.architectModel;
  const mineIdx = stableHash(`${actorName}:${archetype}`) % pool.length;
  if (!opponentNames.length) return pool[mineIdx];
  const opp = opponentNames[0];
  const oppIdx = stableHash(`${opp}:${archetype}`) % pool.length;
  const nameOrder = actorName.localeCompare(opp, "zh-Hans-CN");
  if (mineIdx === oppIdx && nameOrder > 0) {
    return pool[(mineIdx + 1) % pool.length];
  }
  // 即使不同 archetype 也尽量错开相邻对手
  const oppAltHashes = new Set(
    (["assassin", "grandmaster", "tactician", "venom", "guardian", "brawler"] as const)
      .filter((a) => opp.includes(actorName) ? false : stableHash(`${opp}:${a}`) % pool.length === mineIdx)
      .length > 0
      ? [stableHash(opp) % pool.length]
      : [],
  );
  if (nameOrder > 0 && oppAltHashes.has(mineIdx)) {
    return pool[(mineIdx + 1) % pool.length];
  }
  return pool[mineIdx];
}
