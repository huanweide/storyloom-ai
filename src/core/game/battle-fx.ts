import { ULTIMATE_CHARGE_FULL } from "./battle-ultimate";
import { shortArt, type ArtTone, type ArtVisual } from "./study-loadout";
import type { BattleMove } from "./battle-types";
import type { Collision } from "./battle-duel";

/**
 * 战斗特效纯函数底座（表现层 · 零 IO · 确定性）。
 *
 * 只读已结算的 BattleMove / Seat，不改伤害、判定、战势消耗、技能资格或存档结构。
 * 所有招式族、动作轮廓、流派纹理参数、粒子预算、境界差提示均在此集中管理。
 */

export type WeaponFamily =
  | "fist"
  | "palm"
  | "sword"
  | "blade"
  | "pole"
  | "hidden"
  | "finger"
  | "step"
  | "ranged";

export type TrailShape =
  | "none"
  | "line"
  | "arc"
  | "fan"
  | "wave"
  | "point"
  | "afterimage";

export interface MotionProfile {
  family: WeaponFamily;
  /** 起势预备占 hitAt 的比例（0–0.45） */
  windupAt: number;
  /** 起势后撤像素（正数 = 向后蓄势） */
  windupPx: number;
  /** 命中后越过目标或回抽像素（负数 = 回抽，如长兵） */
  overshootPx: number;
  /** 虚招：先伸出再收回再压入 */
  retract: boolean;
  /** 停顿帧额外加成（ms） */
  holdBonusMs: number;
  trail: TrailShape;
}

export type RealmCue = "even" | "press" | "crush" | "dissipate";

export type ToneContour =
  | "radial"
  | "flame"
  | "wave"
  | "spiral"
  | "drybrush"
  | "narrow"
  | "crystal"
  | "petal";

export type ToneTexture =
  | "steady"
  | "ember"
  | "roll"
  | "slice"
  | "bleed"
  | "delay"
  | "shard"
  | "drift";

export interface ToneProfile {
  tone: ArtTone;
  contour: ToneContour;
  texture: ToneTexture;
  /** 扩散幅度倍率 */
  spread: number;
  /** 消散时长（ms） */
  dissolveMs: number;
  /** 显形延迟（ms）：暗劲 shadow 延迟 120ms */
  delayMs: number;
  /** 主色 */
  primary: string;
  /** 高光/冷光 */
  accent: string;
}

/** 根据招名与投送类型判定兵器/招式族。 */
export function weaponFamily(art: string, delivery?: ArtVisual): WeaponFamily {
  if (delivery === "hidden") return "hidden";
  const name = shortArt(art || "");
  if (/飞镖|飞刀|飞针|银针|毒针|袖箭|袖弩|暗器|暗镖|透骨钉|流星镖|暴雨梨花|追风刺/.test(name)) return "hidden";
  if (/轻功|身法|步法|凌波|踏雪|无相步|水上漂|飞檐|遁法|步$/.test(name)) return "step";
  if (/枪|棍|棒|杖|戟|矛|槊/.test(name)) return "pole";
  if (/刀|斩|爪|抓|撕/.test(name)) return "blade";
  if (/鞭|索|拂尘/.test(name)) return "ranged";
  if (/剑|锋/.test(name)) return "sword";
  if (/指|点穴|一阳指|雨隙指|弹指/.test(name)) return "finger";
  if (/拳|肘|锤|崩/.test(name)) return "fist";
  if (/掌|拍|推/.test(name)) return "palm";
  if (delivery === "ranged") return "ranged";
  if (delivery === "light") return "step";
  return "palm";
}

export type ArtMotif =
  | "cloud"
  | "solar"
  | "blossom"
  | "ripple"
  | "crystal"
  | "inkcut"
  | "gale"
  | "venom"
  | "plain";

/** 招牌功法纹饰：用于高阶普通招与绝技在仙气底座上叠加辨识度。 */
export function artMotif(art: string): ArtMotif {
  const name = shortArt(art || "");
  if (/穿云|云|仙|太极|归元|吐纳/.test(name)) return "cloud";
  if (/烈阳|九阳|降龙|亢龙|昊天|霸|焚/.test(name)) return "solar";
  if (/飞花|桃花|落英|绯|樱|红袖/.test(name)) return "blossom";
  if (/回浪|潮|水|雨隙|叠浪/.test(name)) return "ripple";
  if (/冰心|寒|霜|雪|玄冰/.test(name)) return "crystal";
  if (/断念|缺页|水墨|书|笔/.test(name)) return "inkcut";
  if (/听风|凌波|无相|疾风|竹杖|打狗/.test(name)) return "gale";
  if (/暗|毒|蛇|影|蚀骨|飞镖|小李/.test(name)) return "venom";
  return "plain";
}

/** 精细度分层：1 普通 / 2 高阶·高熟练普通招 / 3 绝技（普通招永不越过绝技层级）。 */
export function detailTier(force: number, ultimate: boolean): 1 | 2 | 3 {
  if (ultimate) return 3;
  if ((Number(force) || 0) >= 9) return 2;
  return 1;
}

/** 攻击来向（相对于目标的受击侧），用于「落点照亮受击侧」而非糊满整脸。 */
export function attackDirection(dx: number, dy: number): "left" | "right" | "top" | "bottom" {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "left" : "right";
  }
  return dy >= 0 ? "top" : "bottom";
}

const BASE_MOTION: Record<WeaponFamily, Omit<MotionProfile, "family">> = {
  fist:   { windupAt: 0.15, windupPx: 6,  overshootPx: 4,   retract: false, holdBonusMs: 0,  trail: "none" },
  palm:   { windupAt: 0.22, windupPx: 10, overshootPx: 2,   retract: false, holdBonusMs: 12, trail: "wave" },
  sword:  { windupAt: 0.18, windupPx: 8,  overshootPx: 0,   retract: false, holdBonusMs: 6,  trail: "line" },
  blade:  { windupAt: 0.24, windupPx: 12, overshootPx: 5,   retract: false, holdBonusMs: 18, trail: "arc" },
  pole:   { windupAt: 0.20, windupPx: 9,  overshootPx: -12, retract: false, holdBonusMs: 10, trail: "line" },
  hidden: { windupAt: 0.08, windupPx: 3,  overshootPx: 0,   retract: false, holdBonusMs: 0,  trail: "line" },
  finger: { windupAt: 0.16, windupPx: 5,  overshootPx: 0,   retract: false, holdBonusMs: 4,  trail: "point" },
  step:   { windupAt: 0.12, windupPx: 4,  overshootPx: 0,   retract: false, holdBonusMs: 0,  trail: "afterimage" },
  ranged: { windupAt: 0.20, windupPx: 7,  overshootPx: 0,   retract: false, holdBonusMs: 8,  trail: "wave" },
};

/** 结合架势（feint / steady / heavy）生成本招动作轮廓。 */
export function motionProfile(
  move: Pick<BattleMove, "stance" | "phase" | "ultimate">,
  family: WeaponFamily,
): MotionProfile {
  const base = BASE_MOTION[family];
  let windupAt = base.windupAt;
  let windupPx = base.windupPx;
  let overshootPx = base.overshootPx;
  let retract = base.retract;
  let holdBonusMs = base.holdBonusMs;

  if (move.stance === "feint") {
    retract = true;
    windupAt = Math.min(0.28, base.windupAt + 0.04);
    overshootPx = family === "pole" ? -8 : 0;
  } else if (move.stance === "steady") {
    overshootPx = family === "pole" ? base.overshootPx : 0;
  } else if (move.stance === "heavy" || move.ultimate) {
    windupAt = 0.32;
    windupPx = Math.round(base.windupPx * 1.8);
    holdBonusMs += 60;
  }

  if (move.phase === "combo") {
    windupAt = Math.max(0.06, windupAt * 0.55);
    windupPx = Math.max(2, Math.round(windupPx * 0.45));
  } else if (move.phase === "counter") {
    windupAt = Math.max(0.08, windupAt * 0.7);
  }

  return { family, windupAt, windupPx, overshootPx, retract, holdBonusMs, trail: base.trail };
}

/**
 * 演出强度 0..1。
 * 硬约束：damage === 0 时封顶 0.25，绝不演成重创；切磋场封顶 0.8。
 */
export function intensityOf(
  move: Pick<BattleMove, "damage" | "ultimate" | "phase" | "stance" | "effect">,
  venue?: "street" | "spar" | "arena",
): number {
  const dmg = Math.max(0, Number(move.damage) || 0);
  if (dmg === 0) {
    const minor = /招架|格挡|挡刀|破防/.test(move.effect || "") ? 0.22 : move.ultimate ? 0.25 : 0.16;
    return Math.min(0.25, minor);
  }
  let v = 0.32 + Math.min(0.45, dmg / 64);
  if (move.stance === "feint") v -= 0.08;
  if (move.stance === "heavy") v += 0.12;
  if (move.phase === "break") v += 0.16;
  if (move.phase === "counter") v += 0.08;
  if (move.ultimate) v += 0.2;
  v = Math.max(0.15, Math.min(1, v));
  if (venue === "spar") v = Math.min(0.8, v);
  return Number(v.toFixed(3));
}

/**
 * 境界差动作提示（降级实现：只依据已结算的 collision / 伤害占比 / 护体吸收）。
 * 无 collision 数据时返回 "even"，绝不凭空预演胜负。
 */
export function realmCue(
  move: Pick<BattleMove, "damage" | "effects">,
  targetMaxHp = 100,
): RealmCue {
  const raw = move.effects?.collision as Partial<Collision> | undefined;
  if (!raw || typeof raw.result !== "string") return "even";
  const impulse = Number(raw.impulse) || 0;
  const absorbed = Number(move.effects?.absorbed) || 0;
  const dmg = Math.max(0, Number(move.damage) || 0);
  const ratio = targetMaxHp > 0 ? dmg / targetMaxHp : 0;

  if (raw.result === "brace" && (absorbed >= 6 || (dmg <= 3 && impulse <= 0.25))) {
    return "dissipate";
  }
  if (raw.result === "stagger" && (impulse >= 0.85 || ratio >= 0.25)) {
    return "crush";
  }
  if (raw.result === "stagger" || raw.result === "slide" || impulse >= 0.58) {
    return "press";
  }
  return "even";
}

/**
 * 读取当前角色的战势满值阈值。
 * 若上游工位在 Seat 上补充了 momentumMax，自动沿用；否则回落到 ULTIMATE_CHARGE_FULL。
 */
export function chargeFull(seat?: { momentumMax?: unknown } | null): number {
  const raw = seat && typeof seat === "object" ? (seat as { momentumMax?: unknown }).momentumMax : undefined;
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0 && raw <= 12) return raw;
  return ULTIMATE_CHARGE_FULL;
}

/** 粒子数量硬上限：保证连续多轮流畅，普通稀有招式仍给绝技留出视觉层级。 */
export function particleBudget(force: number, ultimate: boolean, lowFps = false, reduced = false): number {
  if (lowFps || reduced) return 8;
  const detail = Math.min(6, Math.max(0, Math.floor((Number(force) || 0) / 4)));
  if (ultimate) return Math.min(48, 36 + detail);
  if ((Number(force) || 0) >= 11) return Math.min(28, 20 + detail);
  return Math.min(16, 10 + Math.min(6, detail));
}

const TONE_PROFILES: Record<ArtTone, ToneProfile> = {
  sun:    { tone: "sun",    contour: "radial",   texture: "steady", spread: 1.18, dissolveMs: 520, delayMs: 0,   primary: "#f6b446", accent: "#fff3c8" },
  ember:  { tone: "ember",  contour: "flame",    texture: "ember",  spread: 1.05, dissolveMs: 680, delayMs: 0,   primary: "#e85d38", accent: "#ffd4a3" },
  tide:   { tone: "tide",   contour: "wave",     texture: "roll",   spread: 1.24, dissolveMs: 600, delayMs: 0,   primary: "#4ebde8", accent: "#e4fbff" },
  wind:   { tone: "wind",   contour: "spiral",   texture: "slice",  spread: 1.32, dissolveMs: 400, delayMs: 0,   primary: "#74e8cc", accent: "#ebfff8" },
  ink:    { tone: "ink",    contour: "drybrush", texture: "bleed",  spread: 1.12, dissolveMs: 740, delayMs: 0,   primary: "#c9c0b2", accent: "#f4ede0" },
  shadow: { tone: "shadow", contour: "narrow",   texture: "delay",  spread: 0.78, dissolveMs: 560, delayMs: 120, primary: "#9f78e8", accent: "#efe5ff" },
  frost:  { tone: "frost",  contour: "crystal",  texture: "shard",  spread: 1.08, dissolveMs: 620, delayMs: 0,   primary: "#8ee6fa", accent: "#f2fdff" },
  petal:  { tone: "petal",  contour: "petal",    texture: "drift",  spread: 1.20, dissolveMs: 760, delayMs: 0,   primary: "#f085b4", accent: "#ffeaf3" },
};

export function toneProfile(tone: ArtTone): ToneProfile {
  return TONE_PROFILES[tone] || TONE_PROFILES.ink;
}

/**
 * 轻拍（quiet 招 / 自身调息招）的短演出时长；常规有碰撞的招式返回 null。
 */
export function quietBeat(move: Pick<BattleMove, "actor" | "target" | "damage" | "effect">): number | null {
  if (!move.target) return 360;
  if (move.actor === move.target) return 360;
  if ((move.damage || 0) === 0 && !/闪避|落空|未中|招架|格挡|防御|护住|挡刀|破防/.test(move.effect || "")) {
    return 420;
  }
  return null;
}

/** 仅在「数字显示关闭」时剥离跳字中的数值部分，保留结果词（破防/招架/闪身/擦中/反击）。 */
export function maskDamageText(text: string, showNumbers: boolean): string {
  if (showNumbers || !text) return text;
  const stripped = text
    .replace(/[−\-+]\s*\d+/g, "")
    .replace(/\d+\s*击/g, "")
    .replace(/·\s*$/g, "")
    .trim();
  return stripped || "命中";
}

export type UltimateLayout =
  | "eye-slash"
  | "sky-seal"
  | "twin-split"
  | "vortex-burst"
  | "shadow-lock";

export type UltimateEmblem =
  | "taiji-cloud"
  | "solar-wheel"
  | "sword-array"
  | "blossom-vortex"
  | "frost-hex"
  | "shadow-seal";

export type UltimateChoreo =
  | "blade-cleave"
  | "sword-rain"
  | "palm-press"
  | "fist-shatter"
  | "needle-lock"
  | "tide-dragon";

export interface UltimateIdentity {
  layout: UltimateLayout;
  emblem: UltimateEmblem;
  choreo: UltimateChoreo;
  angleDeg: -14 | -7 | 0 | 7 | 14;
  accentHex: string;
  sealBg: string;
  seed: number;
}

function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ULTIMATE_ANGLES = [-14, -7, 0, 7, 14] as const;
const ACCENT_BY_TONE: Record<ArtTone, string[]> = {
  sun:    ["#ffe28a", "#ffb84d", "#fff0b3"],
  ember:  ["#ff9966", "#ff5e3a", "#ffd1a8"],
  tide:   ["#7ce8ff", "#49c2f0", "#c9f7ff"],
  wind:   ["#8cffd9", "#4fe0b5", "#d4fff0"],
  ink:    ["#efe4cf", "#c7b9a1", "#fff7e6"],
  shadow: ["#d1a8ff", "#9b6df0", "#ebd6ff"],
  frost:  ["#b5f5ff", "#66ccf5", "#ebfcff"],
  petal:  ["#ffb0d4", "#f576ad", "#ffe3f0"],
};
const SEAL_PALETTE: Record<ArtTone, string> = {
  sun: "#8e4013",
  ember: "#8f2119",
  tide: "#0e4d69",
  wind: "#0e5446",
  ink: "#3a3530",
  shadow: "#442266",
  frost: "#1e4170",
  petal: "#87234d",
};

/**
 * 个人奥义 DNA（100% 确定性，基于 角色名|招名 + 兵器族 + 流派）。
 * 让不同角色、不同功法开大时在构图、阵纹、五拍演武、斜角与印色上一眼区分。
 */
export function ultimateIdentity(input: {
  actor: string;
  title: string;
  tone: ArtTone;
  family: WeaponFamily;
  form?: string;
}): UltimateIdentity {
  const seed = fnv1a(`${input.actor}|${input.title}|${input.family}`);

  const layoutPools: Record<WeaponFamily, UltimateLayout[]> = {
    sword:  ["eye-slash", "twin-split"],
    blade:  ["twin-split", "eye-slash"],
    palm:   ["vortex-burst", "sky-seal"],
    fist:   ["vortex-burst", "twin-split"],
    finger: ["shadow-lock"],
    hidden: ["shadow-lock"],
    pole:   ["sky-seal", "twin-split"],
    step:   ["eye-slash", "vortex-burst"],
    ranged: ["sky-seal", "vortex-burst"],
  };
  const layouts = layoutPools[input.family] || ["eye-slash", "sky-seal"];
  const layout = layouts[seed % layouts.length];

  let emblem: UltimateEmblem;
  if (input.tone === "frost") emblem = "frost-hex";
  else if (input.tone === "petal") emblem = "blossom-vortex";
  else if (input.tone === "shadow") emblem = "shadow-seal";
  else if (input.tone === "sun" || input.tone === "ember") emblem = "solar-wheel";
  else if (input.family === "sword" || input.family === "blade") emblem = "sword-array";
  else emblem = seed % 2 === 0 ? "taiji-cloud" : "sword-array";

  let choreo: UltimateChoreo;
  if (input.family === "blade") choreo = "blade-cleave";
  else if (input.family === "sword") choreo = "sword-rain";
  else if (input.family === "palm") choreo = "palm-press";
  else if (input.family === "fist") choreo = "fist-shatter";
  else if (input.family === "finger" || input.family === "hidden" || input.family === "pole") choreo = "needle-lock";
  else choreo = "tide-dragon";

  const angleDeg = ULTIMATE_ANGLES[(seed >>> 3) % ULTIMATE_ANGLES.length];
  const accents = ACCENT_BY_TONE[input.tone] || ACCENT_BY_TONE.ink;
  const accentHex = accents[(seed >>> 5) % accents.length];
  const sealBg =
    input.form === "追影"
      ? "#452366"
      : input.form === "回澜"
        ? "#075451"
        : input.form === "透劲"
          ? "#834216"
          : input.form === "摧锋"
            ? "#8c2718"
            : SEAL_PALETTE[input.tone] || "#7d3520";

  return { layout, emblem, choreo, angleDeg, accentHex, sealBg, seed };
}
