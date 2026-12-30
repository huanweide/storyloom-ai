/**
 * 角色参与资格与戏内提示统一策略（前后端单一真相源）
 *
 * 约定：
 * 1. 本游戏为虚构成年故事线，未填年龄的常规角色默认视为成年，不再要求前端勾选 confirmedAdults。
 * 2. 仍严格拦截明确未成年（<18 / minor / isMinor / 未成年子嗣）、死亡、昏迷或显式拒绝（consent: false）。
 * 3. 前端组件、API 路由与核心纯函数一律调用本模块，避免各处分散手写资格判断和出戏报错文案。
 */

export const ADULT_AGE_THRESHOLD = 18;
export const UNAVAILABLE_INTERACTION_MSG = "当前状态不可执行此操作";

export type ParticipantLike = {
  age?: unknown;
  ageYears?: unknown;
  minor?: boolean;
  isMinor?: boolean;
  dead?: boolean;
  alive?: boolean;
  imprisoned?: boolean;
  away?: boolean;
  unavailable?: boolean;
  fainted?: boolean;
  canStage?: boolean;
  canParticipate?: boolean;
  consent?: boolean;
  family?: {
    childId?: string;
    stage?: string;
    age?: unknown;
  };
  relationState?: {
    dead?: boolean;
    imprisoned?: boolean;
    consent?: boolean;
  };
  trainingState?: {
    fainted?: boolean;
  };
  /** 前端 DungeonPanel DTO 使用 training.fainted */
  training?: {
    fainted?: boolean;
  };
};

export type ParticipateOptions = {
  /** 地牢等玩法允许在押对象参与 */
  allowImprisoned?: boolean;
  /** 严格校验已填写的年龄格式（拦截 NaN / Infinity / "18a" 等脏值） */
  strictAgeFormat?: boolean;
  /** 默认 true：要求存活 */
  requireAlive?: boolean;
};

const CN_DIGIT: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function isEmptyAge(raw: unknown): boolean {
  return raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "");
}

function rawAgeOf(person: ParticipantLike): unknown {
  if (!isEmptyAge(person.family?.age)) return person.family?.age;
  if (!isEmptyAge(person.ageYears)) return person.ageYears;
  return person.age;
}

/**
 * 解析显式填写的年龄；空值或无法识别的描述返回 null。
 */
export function parseExplicitAge(raw: unknown): number | null {
  if (isEmptyAge(raw)) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : null;
  }
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, "").trim();
  if (!text) return null;
  if (/未|未满|不足|不到|年仅|约|大约|外观|看起来|貌似|月|天|小时/.test(text)) return null;
  const arabic = text.match(/^([0-9]{1,4})(?:周)?(?:岁|歲)?$/);
  if (arabic) return Math.max(0, Number(arabic[1]));
  if (/^[一二两三四五六七八九]$/.test(text)) return CN_DIGIT[text];
  if (/^十[一二三四五六七八九]?$/.test(text)) {
    return text === "十" ? 10 : 10 + (CN_DIGIT[text.slice(1)] || 0);
  }
  if (text === "二十") return 20;
  if (text === "三十") return 30;
  return null;
}

/**
 * 仅在明确标记或显式填写年龄 < 18 时返回 true；未填年龄返回 false。
 */
export function isExplicitMinor(person: ParticipantLike | null | undefined): boolean {
  if (!person) return false;
  if (person.minor === true || person.isMinor === true) return true;
  if (person.family?.childId && person.family.stage !== "adult") return true;
  const raw = rawAgeOf(person);
  if (isEmptyAge(raw)) return false;
  const age = parseExplicitAge(raw);
  return age !== null && age < ADULT_AGE_THRESHOLD;
}

/**
 * 校验年龄字段是否满足“未填”或“明确成年”。
 * strictFormat=true 时，已填写的值必须是合法整数（如 20、"20"、"20岁"）且 >= 18。
 */
export function isExplicitAdultOrUnset(raw: unknown, strictFormat = false): boolean {
  if (isEmptyAge(raw)) return true;
  if (strictFormat) {
    if (typeof raw === "number") {
      return Number.isSafeInteger(raw) && raw >= ADULT_AGE_THRESHOLD;
    }
    if (typeof raw === "string") {
      const m = raw.trim().match(/^([0-9]+)(?:岁|歲)?$/);
      if (!m) return false;
      const n = Number(m[1]);
      return Number.isSafeInteger(n) && n >= ADULT_AGE_THRESHOLD;
    }
    return false;
  }
  const age = parseExplicitAge(raw);
  return age === null || age >= ADULT_AGE_THRESHOLD;
}

/**
 * 单角色参与资格校验（无需 confirmedAdults 勾选标志）。
 */
export function canParticipate(
  person: ParticipantLike | null | undefined,
  opts: ParticipateOptions = {},
): boolean {
  if (!person || isExplicitMinor(person)) return false;
  if (opts.strictAgeFormat && !isExplicitAdultOrUnset(rawAgeOf(person), true)) return false;
  const requireAlive = opts.requireAlive !== false;
  if (requireAlive && (person.dead === true || person.relationState?.dead === true || person.alive === false)) {
    return false;
  }
  if (!opts.allowImprisoned && (person.imprisoned === true || person.relationState?.imprisoned === true)) {
    return false;
  }
  if (
    person.fainted === true ||
    person.trainingState?.fainted === true ||
    person.training?.fainted === true ||
    person.canParticipate === false ||
    person.consent === false ||
    person.relationState?.consent === false
  ) {
    return false;
  }
  return true;
}

/**
 * 双人参与资格校验（支持 self 自互动）。
 */
export function canParticipatePair(
  actor: ParticipantLike | null | undefined,
  target: ParticipantLike | null | undefined,
  opts: ParticipateOptions & { self?: boolean } = {},
): boolean {
  return (
    canParticipate(actor, opts) &&
    (opts.self === true || canParticipate(target, opts))
  );
}
