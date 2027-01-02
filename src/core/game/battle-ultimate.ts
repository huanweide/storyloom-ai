/**
 * 大招系统 · 核心规则（2027-01-02 · 主线 v2）
 *
 * 像格斗游戏的能量槽：交手攒「战势」，满 2 点才算攒够（ULTIMATE_CHARGE_FULL）。
 * 势满时打出的重击 = 大招：伤害 ×1.6、清空战势、不再接追击。
 * 大招的「名」可以不是招式名，而是角色自己的一句话（宣言）。
 *
 * 演出计划（pauseMs 停顿两秒 → 持续击打 → 收尾顿帧）也在这里定死，
 * 让实战、战录回看、测试读同一套数，不在组件里散落魔法数字。
 * 纯函数、零依赖，不碰 LLM、不碰存档。
 */
import type { ArtTone } from "./study-loadout";

/** 战势满格 = 可放大招（与 battle-exchange 的 momentum 上限 2 对齐） */
export const ULTIMATE_CHARGE_FULL = 2;

/** 大招演出时序：起势停顿两秒 → 持续击打 → 收尾顿帧 */
const ULT_PAUSE_MS = 620;
const ULT_HITS = 5;
const ULT_STEP_MS = 155;
const ULT_HITSTOP_MS = 170;
export const ULTIMATE_TIMING = {
  pauseMs: ULT_PAUSE_MS,
  hits: ULT_HITS,
  stepMs: ULT_STEP_MS,
  hitstopMs: ULT_HITSTOP_MS,
  /** 整段 Cut-in 的时长（起势+五拍+顿帧）：命中演出排在它之后落地，别被大字挡掉 */
  cutinMs: ULT_PAUSE_MS + ULT_HITS * ULT_STEP_MS + ULT_HITSTOP_MS,
  /** 命中落地后舞台连击的拍数（与 Cut-in 共用 stepMs，不另设拍速） */
  comboBeats: 3,
  /** 绝招是效果最强、唯一稳定跨级破局的核心手段 */
  damageScale: 2.15,
} as const;

export interface UltimateBeatSheet {
  /** 起势停顿结束（Cut-in 第一拍）的时刻，自开演计 */
  kickAt: number;
  /** 持续击打每一拍的时刻，共 hits 个 */
  beatAt: number[];
  /** 舞台连击每一拍的偏移（自命中落地计），共 comboBeats 个，拍距与 Cut-in 同一把尺子 */
  comboAt: number[];
  /** 收尾顿帧结束（整段 Cut-in 演完） */
  finishAt: number;
}

/**
 * 拍点表（2027-01-02 四轮）：Cut-in 的五拍与舞台的三拍连击以前各排各的——
 * 组件里一处写死 220ms、一处按 hits*stepMs 算。现在都从这张表读，改拍速只改 stepMs 一处。
 */
export function ultimateBeatSheet(t: {
  pauseMs: number;
  hits: number;
  stepMs: number;
  hitstopMs: number;
  comboBeats?: number;
}): UltimateBeatSheet {
  const hits = Math.max(1, Math.trunc(t.hits) || 1);
  const combo = Math.max(1, Math.trunc(t.comboBeats ?? ULTIMATE_TIMING.comboBeats) || 1);
  const step = Math.max(0, t.stepMs);
  const beatAt = Array.from({ length: hits }, (_, i) => t.pauseMs + (i + 1) * step);
  const comboAt = Array.from({ length: combo }, (_, i) => i * step);
  return {
    kickAt: t.pauseMs,
    beatAt,
    comboAt,
    finishAt: t.pauseMs + hits * step + Math.max(0, t.hitstopMs),
  };
}

export interface UltimatePlan {
  actor: string;
  target?: string;
  /** 招式名（功法名 / 直拳） */
  name: string;
  /** 喊出来的那句（可以是招式名，也可以是「我有一剑可斩天下人」） */
  line: string;
  tone: ArtTone;
  form?: import("./battle-signature").SignatureForm;
  signature?: import("./battle-signature").Signature;
  pauseMs: number;
  hits: number;
  stepMs: number;
  hitstopMs: number;
}

/** 战势够不够放大招。0-1 = 攒势中，2 = 势满 */
export function ultimateReady(momentum: number | undefined | null): boolean {
  return (momentum || 0) >= ULTIMATE_CHARGE_FULL;
}

function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 人设池：按性情挑一句自己会说的话。不是招式名——
 * 玩家/NPC 想要的东西、认的死理，都在这一句里。
 */
export const ULTIMATE_POOLS: { match: RegExp; lines: string[] }[] = [
  {
    match: /剑|锋|侠|傲|孤|狂/,
    lines: [
      "我有一剑，可斩天下人。",
      "这一剑，我从三岁练到今天，只为你一人。",
      "剑在，人就在；剑断，命也断。",
    ],
  },
  {
    match: /刀|烈|悍|勇|莽|战/,
    lines: ["一刀之后，再无回头路。", "我这一刀，从来只问生死，不问输赢。", "把命押上，来。", "我有一刀，够斩尽此间风雪。"],
  },
  {
    match: /毒|蛇|阴|诡|狠|刺|影/,
    lines: ["你还没看见，就已经输了。", "毒不致死，人心才致。", "我已经赢过你三回了，你只是一直不知道。"],
  },
  {
    match: /护|守|铁|盾|寺|僧|卫|慈/,
    lines: ["这一身骨头，还挡得住。", "我护的东西，谁也别想碰。", "站到我身后去。", "我这一拳，只为守住身后的人。"],
  },
  {
    match: /仁|义|正|侠|师|儒|书/,
    lines: ["义之所在，虽千万人吾往矣。", "我这一战，不为胜负，只为道义。", "我这一卷书，写的就是今天。"],
  },
  {
    match: /仙|道|神|灵|天|命|玄/,
    lines: ["天地为炉，我这一息为薪。", "天命在我，今日当验。", "道之所向，无物可挡。"],
  },
];

/** 通用兜底：没有性情线索也不空着 */
export const ULTIMATE_POOL_GENERIC = [
  "这一招，我攒了很久了。",
  "到你接不下的时候了。",
  "退半步是走，退半步是死——你猜我选哪个。",
  "我叫什么不重要，你记住这一下就行。",
];

/**
 * 取这个人的大招宣言。
 * 顺序：角色卡上写死的（ultimateLine / ultimate.line）→ 按性情选池 → 兜底池。
 * 同一个人同一张卡永远得同一句（确定性），战录回看不会变。
 */
export function declarationFor(
  name: string,
  sheet: Record<string, unknown> = {},
  fallback?: string,
): string {
  const written =
    typeof sheet.ultimateLine === "string" && sheet.ultimateLine.trim()
      ? sheet.ultimateLine.trim()
      : sheet.ultimate && typeof sheet.ultimate === "object" && typeof (sheet.ultimate as Record<string, unknown>).line === "string"
        ? String((sheet.ultimate as Record<string, unknown>).line).trim()
        : "";
  if (written) return written.slice(0, 40);
  if (fallback && fallback.trim()) return fallback.trim().slice(0, 40);
  const blob = [String(sheet.personality || ""), String(sheet.role || ""), String(sheet.desire || sheet.goal || "")].join(" ");
  const hit = ULTIMATE_POOLS.find((p) => p.match.test(blob));
  const pool = hit ? hit.lines : ULTIMATE_POOL_GENERIC;
  return pool[hash(name + "|" + blob) % pool.length];
}

/**
 * 由一手已判定的招式造出大招演出计划；不是大招就返回 null。
 * 判定只看招式上的 ultimate 标记（由战斗引擎在势满时落下），
 * 这里不猜、不重复算数值，保证实战与回看同一份。
 */
export function planUltimate(input: {
  move: { ultimate?: boolean; signature?:import("./battle-signature").Signature; declaration?: string; move: string; actor: string; target?: string };
  actorSheet?: Record<string, unknown>;
  tone?: ArtTone;
}): UltimatePlan | null {
  const { move } = input;
  if (!move?.ultimate) return null;
  return {
    actor: move.actor,
    ...(move.target ? { target: move.target } : {}),
    name: move.move,
    line:
      (typeof move.declaration === "string" && move.declaration.trim()) ||
      declarationFor(move.actor, input.actorSheet || {}),
    tone: move.signature?.tone || input.tone || "ink",
    ...(move.signature?{form:move.signature.form,signature:move.signature}:{}),
    pauseMs: ULTIMATE_TIMING.pauseMs,
    hits: ULTIMATE_TIMING.hits,
    stepMs: ULTIMATE_TIMING.stepMs,
    hitstopMs: ULTIMATE_TIMING.hitstopMs,
  };
}
