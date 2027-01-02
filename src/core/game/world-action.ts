/**
 * 世界内行动契约（2026-12-24 · v3.82）
 *
 * 面板不是平行世界：面板动作和正文输入都是「玩家在世界里提交的一条行动声明」。
 * 本文件是两条入口共同的判定层：
 *   - resolveTargetPresence / resolvePresentNames：同一个在场判断（主引擎 scene.present + 人物卡 status.location）。
 *   - canExecuteWorldAction：同一个前提校验（攻击门槛、调教关系门槛、在场……），返回世界内理由。
 * 面板只用它决定「是否置灰、为什么」，路由只在真正执行前再校验一次；真正结算仍在各 Resolver / 路由，
 * 并由各自写入世界事实层（characterSheets.attire/relationState + npcEvents(turnId=null)）。
 */
import { bodyActionBlock } from "./body-state";
import { attireOfSheetGendered, genderOfSheet } from "./attire";
import { attackGate, type AttackGateResult } from "./body-attack";
import {
  relationGate,
  seedRelationState,
  type RelationGate,
  type RelationState,
} from "./relation-state";
import type { GameExtensions } from "./session-extensions";

export type WorldActionVerb =
  | "attack" | "attire" | "undress" | "fullbody" | "pose" | "train" | "restraint"
  | "talk" | "gift" | "move" | "other";

/** 需要「人在眼前」才能做的事：隔着地方不能伸手。 */
export const CLOSE_ACTION_VERBS: ReadonlySet<string> = new Set([
  "attack", "attire", "undress", "fullbody", "pose", "train", "restraint",
]);

export interface PresenceInput {
  me: string;
  target: string;
  sheets: Record<string, any> | null | undefined;
  ext?: Partial<GameExtensions> | null;
  /** 主引擎当前场景成员（loadScene(sessionId).scene.present）；空/缺省则退回人物卡 status.location */
  scenePresent?: unknown;
  scenePlace?: string;
}

export interface PresenceResult {
  present: boolean;
  known: boolean;
  isSelf: boolean;
  place: string;
  currentPlace: string;
  reason: string;
}

function locationOf(sheet: Record<string, any> | undefined | null): string {
  if (!sheet) return "";
  return String(sheet.status?.location || sheet.location || sheet.place || "").trim();
}

/** 同一个在场判断：自己必在；主场景名单优先；名单没有时再按人物卡登记位置排除「在别处」。 */
import { canStandHere } from "./boon-presence";
export function resolveTargetPresence(input: PresenceInput): PresenceResult {
  const me = String(input.me || "").trim();
  const target = String(input.target || "").trim();
  const sheets = input.sheets || {};
  const targetSheet = sheets[target] as Record<string, any> | undefined;
  const currentPlace = String(input.scenePlace || (input.ext as any)?.places?.current || "").trim();
  if (!target) return { present: false, known: false, isSelf: false, place: "", currentPlace, reason: "没有指定对象。" };
  if (target === me) return { present: true, known: true, isSelf: true, place: currentPlace, currentPlace, reason: "就在此处。" };
  if (!targetSheet) return { present: false, known: false, isSelf: false, place: "", currentPlace, reason: `眼前没有「${target}」这个人。` };
  const recorded = locationOf(targetSheet);
  if (targetSheet.companion && !canStandHere(targetSheet,currentPlace)) {
    return {present:false,known:true,isSelf:false,place:recorded,currentPlace,
      reason:targetSheet.companion && !targetSheet.companion.embodied ? "只听得见传音，眼前并无实体。" : "此人不在此地。"};
  }
  const list = Array.isArray(input.scenePresent)
    ? (input.scenePresent as unknown[]).map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  if (list.length) {
    if (list.includes(target)) return { present: true, known: true, isSelf: false, place: recorded || currentPlace, currentPlace, reason: "就在眼前。" };
    // 主场景名单里没有他：若人物卡登记的位置恰好就是当前地（名单只列了被提到的人）也算在场；否则判为不在。
    if (recorded && currentPlace && recorded === currentPlace) {
      return { present: true, known: true, isSelf: false, place: recorded, currentPlace, reason: "就在眼前。" };
    }
    const where = recorded || currentPlace;
    return {
      present: false, known: true, isSelf: false, place: recorded, currentPlace,
      reason: recorded ? `${target}在${where}，不在${currentPlace || "此处"}——不在你身边。` : `${target}此刻不在你身边（不在当前场景）。`,
    };
  }
  // 没有场景名单（开局/正文尚未产出）：只排除人物卡明确写着「在别处」的人，其他放行（判不出，不误杀）。
  if (recorded && currentPlace && recorded !== currentPlace) {
    return { present: false, known: true, isSelf: false, place: recorded, currentPlace, reason: `${target}在${recorded}，不在${currentPlace}——不在你身边。` };
  }
  return { present: true, known: true, isSelf: false, place: recorded || currentPlace, currentPlace, reason: "就在眼前。" };
}

/** 给定候选名单筛出此刻真正在场的人（主引擎与面板共用）。 */
export function resolvePresentNames(input: {
  me: string;
  candidateNames?: Iterable<string>;
  sheets: Record<string, any> | null | undefined;
  ext?: Partial<GameExtensions> | null;
  scenePresent?: unknown;
  scenePlace?: string;
}): string[] {
  const me = String(input.me || "").trim();
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (n: string) => {
    const s = String(n || "").trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  if (me) add(me);
  const candidates = input.candidateNames ? Array.from(input.candidateNames) : Object.keys(input.sheets || {});
  for (const n of candidates) {
    if (seen.has(n)) continue;
    const r = resolveTargetPresence({ me, target: n, sheets: input.sheets, ext: input.ext, scenePresent: input.scenePresent, scenePlace: input.scenePlace });
    if (r.present) add(n);
  }
  return out;
}

export type WorldActionCode = "OK" | "MISSING_TARGET" | "ABSENT" | "ATTACK_GATE" | "RELATION_GATE" | "BODY_BLOCKED";

export interface WorldActionDeclaration {
  verb: WorldActionVerb;
  target: string;
  /** 全身动作分组（deed/pose/bind），只有 deed/train 走调教关系门槛 */
  group?: string;
  /** 供路由透传的附加参数，不参与判定 */
  meta?: Record<string, unknown>;
}

export interface WorldActionContext {
  me: string;
  sheets: Record<string, any>;
  ext?: Partial<GameExtensions> | null;
  round?: number;
  scenePresent?: unknown;
  scenePlace?: string;
  /** 由调用方准备好（已按 ties/tendency seed）的关系状态；不传则从人物卡 existing 取默认 seed */
  relationState?: RelationState;
}

export interface WorldActionCheck {
  allowed: boolean;
  code: WorldActionCode;
  reason: string;
  verb: WorldActionVerb;
  target: string;
  presence: PresenceResult;
  attack?: AttackGateResult;
  relation?: RelationGate;
}

/**
 * 面板与正文共享的前提校验。
 * 只判「能不能开始」：在场 → 攻击门槛（被制住/实力差）→ 调教关系门（信任/好感/说服或囚禁）。
 * 意愿层次（抗拒/半推半就/主动）继续由 willingness 结算成「她当面回绝」而不是 403；但「不在场」直接不许发起。
 */
export function canExecuteWorldAction(decl: WorldActionDeclaration, ctx: WorldActionContext): WorldActionCheck {
  const target = String(decl.target || "").trim();
  const sheets = ctx.sheets || {};
  const sheet = sheets[target] as Record<string, any> | undefined;
  const presence = resolveTargetPresence({ me: ctx.me, target, sheets, ext: ctx.ext, scenePresent: ctx.scenePresent, scenePlace: ctx.scenePlace });
  const base = { verb: decl.verb, target, presence };
  if (!target || !sheet) return { ...base, allowed: false, code: "MISSING_TARGET", reason: presence.reason || `没有「${target}」这个人。` };
  const he = pronounOfSheet(sheet);

  if (CLOSE_ACTION_VERBS.has(decl.verb) && !presence.isSelf && !presence.present) {
    return { ...base, allowed: false, code: "ABSENT", reason: presence.reason };
  }

  const need = decl.verb==="talk" ? "speech" : decl.verb==="move" ? "move"
    : decl.verb==="pose" || (decl.verb==="fullbody" && decl.group==="pose") ? "custom"
    : decl.verb==="other" ? "custom" : "hand";
  const reason = bodyActionBlock(sheets[ctx.me],{actionType:need}) ||
    (decl.verb==="attack" ? bodyActionBlock(sheets[ctx.me],{actionType:"combat"}) : null);
  if(reason)return {...base,allowed:false,code:"BODY_BLOCKED",reason};

  if (decl.verb === "attack") {
    const gate = attackGate({
      isSelf: presence.isSelf,
      targetAttire: attireOfSheetGendered(sheet),
      attackerSheet: sheets[ctx.me] as Record<string, any> | undefined,
      targetSheet: sheet,
    });
    return {
      ...base,
      allowed: gate.allowed,
      code: gate.allowed ? "OK" : "ATTACK_GATE",
      reason: String(gate.reason || "").replace(/她/g, he),
      attack: gate,
    };
  }

  const isDeed = decl.verb === "train" || ((decl.verb === "fullbody" || decl.verb === "pose" || decl.verb === "restraint") && decl.group === "deed");
  if (isDeed && !presence.isSelf) {
    const state = ctx.relationState || seedRelationState({ existing: sheet.relationState });
    const gate = relationGate(state);
    const gateReason = String(gate.reason || "").replace(/她/g, he);
    return {
      ...base,
      allowed: gate.allowed,
      code: gate.allowed ? "OK" : "RELATION_GATE",
      reason: gate.allowed ? gateReason : `${he}不会让你这样做——${gateReason}`,
      relation: gate,
    };
  }

  return { ...base, allowed: true, code: "OK", reason: "可以开始。" };
}

/** 人物卡性别 → 第三人称代词（修「男主写成她/裙摆」）。 */
export function pronounOfSheet(sheet: Record<string, any> | undefined | null, fallback = "她"): "他" | "她" | "TA" {
  const direct = genderOfSheet(sheet);
  const g = direct !== "unknown" ? direct : String(sheet?.status?.gender || sheet?.basic?.gender || sheet?.profile?.gender || "").toLowerCase();
  if (g === "male" || g === "男") return "他";
  if (g === "female" || g === "女") return "她";
  return fallback === "他" ? "他" : fallback === "她" ? "她" : "TA";
}
