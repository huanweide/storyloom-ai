/**
 * 意愿层次（v3.59.0 · C4 第一刀）
 *
 * 以前「能不能碰她的衣裳」只由关系权限硬锁：不是道侣夫妻、没被制住，面板就整块锁死。
 * 现在改成「她此刻肯不肯」——由三样东西算出来：
 *   1. 情分：名分（夫妻/道侣/结义/师徒/血亲/相识…）+ 关系阶段 + 累计分；
 *   2. 本性：声望簿里的四刻面（淫荡 / 纯净 / 邪恶 / 善良），没回执的从人物卡字眼初判；
 *   3. 场合：人前拘礼（减）、独处无人（加）、不知场合（不加不减）。
 *
 * 三档：抗拒 → 半推半就 → 主动。
 *   抗拒：只保留原本关系给的权限；陌生人不肯，硬伸手会被当面回绝（有角色自己的话，不是冷冰冰的 403）。
 *   半推半就：嘴上不曾答应，手却没真拦——至少能理到外衣这一档（adjust）。
 *   主动：心里愿意，连贴身与体内也肯（full）。
 * 被制住（捆缚/制服）是另一回事：她心里照样可以抗拒，但拦不住——物理权限直接 full。
 *
 * 纯函数，不碰 IO；路由负责把关系/本性/场合采出来喂进来。
 */

import type { TendencySet } from "./tendency";
import { normalizeTendency } from "./tendency";

export type WillingnessLevel = "resist" | "hesitant" | "eager";
export type WillingnessOccasion = "public" | "private" | "unknown";
export type AttireAccess = "look" | "adjust" | "full";

export const WILLINGNESS_LABEL: Record<WillingnessLevel, string> = {
  resist: "抗拒",
  hesitant: "半推半就",
  eager: "主动",
};

export const WILLINGNESS_OCCASION_LABEL: Record<WillingnessOccasion, string> = {
  public: "人前",
  private: "独处",
  unknown: "不辨场合",
};

/** 分值门槛：≥62 主动；≥30 半推半就；更低为抗拒 */
export const WILLINGNESS_EAGER_AT = 62;
export const WILLINGNESS_HESITANT_AT = 30;

export interface WillingnessInput {
  /** 她本人就是主角自己 → 永远主动 */
  isSelf?: boolean;
  /** 已被制住（捆缚 / 制服）——意愿上仍可抗拒，但拦不住 */
  restrained?: boolean;
  /** 名分：spouse / lover / sworn / kin / master / disciple / peer / comrade / ally / acquaintance / rival / enemy */
  bondKind?: string | null;
  /** 关系阶段：enemy / cold / acquaintance / familiar / close / vow */
  stage?: string | null;
  /** 关系累计分（npcEvents 折算） */
  score?: number;
  /** v3.59.1：聊出来的好感（saga.relations[她].level）——正数亲近、负数近来不快；没聊过就不传 */
  affinity?: number;
  /** 本性四刻面 */
  tendency?: Partial<TendencySet> | null;
  occasion?: WillingnessOccasion;
}

export interface WillingnessVerdict {
  level: WillingnessLevel;
  label: string;
  /** 0–100：越高越肯（给 UI 与调试看） */
  value: number;
  /** 玩家看得懂的因果：关系 / 本性 / 场合 */
  reason: string;
  /** 给反应/结算提示词的一行 */
  line: string;
  /** 愿不愿意让你碰贴身与体内（半推半就只肯到整理外衣那一档） */
  allowPrivate: boolean;
  /** 她是否被制住：肯不肯是一回事，拦不拦得住是另一回事 */
  restrained: boolean;
  occasion: WillingnessOccasion;
  /** v3.60.0：真·初识——无名分、无关系阶段、无累计分、没聊出好感（生面孔） */
  firstMeet: boolean;
}

const clampInt = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(n)));

/** 名分给的分与说法 */
function bondPart(kind: string): { points: number; clause: string } {
  switch (kind) {
    case "spouse": return { points: 45, clause: "夫妻名分" };
    case "lover": return { points: 45, clause: "两情相悦" };
    case "sworn": return { points: 24, clause: "结义之情" };
    case "master": return { points: 16, clause: "师徒名分" };
    case "disciple": return { points: 16, clause: "师徒名分" };
    case "guard": return { points: 14, clause: "贴身护卫，护你周全" };
    case "friend": return { points: 12, clause: "挚友相待" };
    case "servant": return { points: 8, clause: "主仆之谊" };
    case "kin": return { points: 10, clause: "骨肉至亲" };
    case "ally": return { points: 10, clause: "同盟之谊" };
    case "comrade": return { points: 10, clause: "同袍之谊" };
    case "peer": return { points: 8, clause: "同门之谊" };
    case "acquaintance": return { points: 2, clause: "" };
    case "rival": return { points: -10, clause: "素来争强" };
    case "enemy": return { points: -25, clause: "积怨已深" };
    default: return { points: 0, clause: "" };
  }
}

/** 关系阶段给的分与说法 */
function stagePart(stage: string): { points: number; clause: string } {
  switch (stage) {
    case "vow": return { points: 20, clause: "誓约情深" };
    case "close": return { points: 15, clause: "情分已深" };
    case "familiar": return { points: 8, clause: "彼此熟稔" };
    case "cold": return { points: -8, clause: "近来生分" };
    case "enemy": return { points: -15, clause: "心存敌意" };
    default: return { points: 0, clause: "" };
  }
}

export function willingnessFor(input: WillingnessInput): WillingnessVerdict {
  const occasion: WillingnessOccasion =
    input.occasion === "private" || input.occasion === "public" ? input.occasion : "unknown";
  const restrained = !!input.restrained;

  if (input.isSelf) {
    return {
      level: "eager",
      label: WILLINGNESS_LABEL.eager,
      value: 100,
      reason: "自己对自己，无需旁人点头",
      line: "这是她自己——想怎么摆弄都由她，不必问谁肯不肯。",
      allowPrivate: true,
      restrained: false,
      occasion,
      firstMeet: false,
    };
  }

  const kind = String(input.bondKind || "").trim();
  const stage = String(input.stage || "").trim();
  const scoreRaw = Number(input.score);
  const score = Number.isFinite(scoreRaw) ? Math.max(-100, Math.min(100, scoreRaw)) : 0;
  const tend = normalizeTendency(input.tendency || {});
  const clauses: string[] = [];

  // 底：对着一个不算熟的人，先有三分戒备
  let v = 20;

  const bp = bondPart(kind);
  v += bp.points;
  if (bp.clause) clauses.push(bp.clause);

  const sp = stagePart(stage);
  v += sp.points;
  if (sp.clause) clauses.push(sp.clause);

  // 情分：累计分（npcEvents 折算）
  if (score >= 60) { v += 22; clauses.push("情分极厚"); }
  else if (score >= 40) { v += 15; clauses.push("情分不浅"); }
  else if (score >= 20) { v += 8; clauses.push("有些情分"); }
  else if (score < 0) { v -= 14; clauses.push("前嫌未消"); }

  // v3.59.1：聊出来的好感（saga.relations）——近来投缘加分，话不投机减分
  const affRaw = Number(input.affinity);
  if (Number.isFinite(affRaw)) {
    if (affRaw >= 4) { v += 6; clauses.push("近来投缘"); }
    else if (affRaw >= 1) { v += 2; }
    else if (affRaw <= -4) { v -= 8; clauses.push("近来话说得不投机"); }
    else if (affRaw <= -1) { v -= 3; clauses.push("近来话说得不投机"); }
  }

  // 本性：淫荡肯、纯净拒；邪恶的人不太在乎礼教，善良的人心软
  if (tend.lust >= 10) {
    v += Math.min(28, Math.round(tend.lust * 0.45));
    if (tend.lust >= 20) clauses.push("本性多情");
  }
  if (tend.pure >= 10) {
    v -= Math.min(30, Math.round(tend.pure * 0.5));
    if (tend.pure >= 20) clauses.push("天性守礼");
  }
  if (tend.evil >= 20) v += Math.min(10, Math.round(tend.evil * 0.12));
  if (tend.kind >= 20) v += Math.min(8, Math.round(tend.kind * 0.1));

  // 场合：人前拘礼，独处松快
  if (occasion === "private") { v += 12; clauses.push("四下无人"); }
  else if (occasion === "public") { v -= 12; clauses.push("众目睽睽"); }

  const value = clampInt(v, 0, 100);
  const level: WillingnessLevel =
    value >= WILLINGNESS_EAGER_AT ? "eager" : value >= WILLINGNESS_HESITANT_AT ? "hesitant" : "resist";

  // v3.60.0：什么来路都没有的人，是「素未谋面」——不再笼统写成「交情尚浅」
  const firstMeet = !kind && !stage && score === 0 && !(Number.isFinite(affRaw) && affRaw !== 0);
  const reason = clauses.length ? clauses.join("，") : firstMeet ? "素未谋面，她先存了三分戒备" : "交情尚浅，她心有戒备";
  const label = WILLINGNESS_LABEL[level];
  const allowPrivate = restrained || level === "eager";

  let line: string;
  if (level === "eager") {
    line = `${inputNameHint()}此刻是主动的（${reason}）——她不光不躲，还会自己迎上来、搭手配合，神色里带着默许甚至期待。`;
  } else if (level === "hesitant") {
    line = `${inputNameHint()}此刻半推半就（${reason}）——嘴上还带着推拒与羞恼，手却没真的拦，只肯让你理到外衣这一档；贴身与体内还碰不得${restrained ? "（但她已被制住，拦不住）" : ""}。`;
  } else {
    line = `${inputNameHint()}此刻心里是抗拒的（${reason}）——她不肯配合，会躲、会恼、会斥责${restrained ? "；她虽已被制住动弹不得，那是拦不住，不是肯了——反应里要有不甘与抗拒，绝不许写成欣然顺从" : "；硬伸手只会被当面回绝"}。`;
  }

  return { level, label, value, reason, line, allowPrivate, restrained, occasion, firstMeet };
}

/** 让 line 里的主语由调用方补名字：这里只给占位，调用方用 withWillingnessTarget 替换 */
function inputNameHint(): string {
  return "她";
}

/** 把意愿行里的主语换成具体的人名（提示词里直接读得懂） */
export function withWillingnessTarget(verdict: WillingnessVerdict, target: string): string {
  return verdict.line.replace(/^她/, target || "她");
}

/**
 * 实际能动手的档位：
 *  - 被制住 / 主动 → full（贴身与体内都碰得）；
 *  - 半推半就 → 至少 adjust（外衣这一档），原本关系给的更高档保留；
 *  - 抗拒 → 只保留原本关系给的档位（道侣夫妻该有的还是有的）。
 */
export function effectiveAttirePermission(base: AttireAccess, verdict: Pick<WillingnessVerdict, "level" | "restrained">): AttireAccess {
  const rank: Record<AttireAccess, number> = { look: 0, adjust: 1, full: 2 };
  let derived: AttireAccess;
  if (verdict.restrained || verdict.level === "eager") derived = "full";
  else if (verdict.level === "hesitant") derived = "adjust";
  else derived = "look";
  return rank[derived] > rank[base] ? derived : base;
}

/**
 * v3.60.0 · 此刻怎么演：给反应 / 结算 / 全身提示词的收口一句——三档各有各的演法。
 * 「主动」不是站桩任你摆弄：她会自己迎上来、搭手配合、把想要写在脸上；
 * 「半推半就」口硬心软；「抗拒」会躲会恼——模型不必再猜。
 */
export function willingnessActing(level: WillingnessLevel, target: string): string {
  const who = target || "她";
  if (level === "eager") {
    return `此刻${who}是主动的：她不是任人摆弄的木偶——会自己迎上来、搭手配合、顺着你的动作贴近，神色里带着默许、期待甚至撩意，言语上也会应和或反过来逗你；写成她心甘情愿、乐在其中，不要写成勉强、抗拒或只是被动承受；神态、语气与心境标签也要是迎着的（含情、纵容、期待、默许皆可），不许标成「半推半就」「不情不愿」「勉强」。`;
  }
  if (level === "hesitant") {
    return `此刻${who}是半推半就的：嘴上还会推拒、嗔怪或扭开脸，身子却没真躲开——口硬心软、半依半就；别写成欣然主动，也别写成翻脸斥退。`;
  }
  return `此刻${who}心里是抗拒的：她会躲、会恼、会斥责，动作与话里带着不情愿；不许写成欣然顺从或主动迎合。`;
}

/**
 * 场合从在场名单推：除了你和她还有别人 → 人前；在场只有你和她 → 独处；
 * 她根本不在场 / 名单拿不到 → 不辨场合。
 */
export function occasionFromPresent(present: string[] | null | undefined, me: string, target: string): WillingnessOccasion {
  const list = (Array.isArray(present) ? present : []).map((s) => String(s || "").trim()).filter(Boolean);
  if (!list.length) return "unknown";
  // 她本人不在场（名单里没她）→ 她那边的场合无从判断，别拿你身边的别人当她面前的人
  if (!list.includes(target)) return "unknown";
  const others = list.filter((n) => n !== me && n !== target);
  if (others.length > 0) return "public";
  return "private";
}

/** 给前端的精简快照（不含长提示词也带着，方便排障） */
export interface WillingnessSnapshot {
  level: WillingnessLevel;
  label: string;
  value: number;
  reason: string;
  line: string;
  allowPrivate: boolean;
  restrained: boolean;
  occasion: WillingnessOccasion;
  firstMeet: boolean;
}

export function willingnessSnapshot(v: WillingnessVerdict): WillingnessSnapshot {
  return {
    level: v.level,
    label: v.label,
    value: v.value,
    reason: v.reason,
    line: v.line,
    allowPrivate: v.allowPrivate,
    restrained: v.restrained,
    occasion: v.occasion,
    firstMeet: v.firstMeet,
  };
}

// ─── 主叙事用：此刻在场各人的心意一块 ─────────────────────────────────────────

export interface WillingnessBoardPerson {
  name: string;
  link?: { bond?: string | null } | null;
  /** v3.59.1：由人物卡关系栏推断的名分（link.bond 没有时用） */
  bondKind?: string | null;
  stage?: string | null;
  score?: number;
  /** v3.59.1：聊出来的好感（saga.relations[她].level） */
  affinity?: number;
  tendency?: Partial<TendencySet> | null;
  /** 身上正捆着（绳缚/枷等） */
  restrained?: boolean;
}

/**
 * 给正文模型看的「此刻她们的心意」：同一个人在不同场合（人前 / 独处）、
 * 对不同关系的人，意愿本就不一样。这里只写意愿层次与因果，不写分值。
 * 正文写她们的神色、动作与回应时要照这一层来——抗拒的不会配合，半推半就的口硬手软，主动的会迎上来。
 */
export function buildWillingnessBoard(input: { me: string; present: string[]; people: WillingnessBoardPerson[] }): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const p of input.people) {
    const name = String(p.name || "").trim();
    if (!name || name === input.me || seen.has(name)) continue;
    seen.add(name);
    const occasion = occasionFromPresent(input.present, input.me, name);
    const v = willingnessFor({
      isSelf: false,
      restrained: !!p.restrained,
      bondKind: p.link?.bond ?? p.bondKind ?? null,
      stage: p.stage ?? null,
      score: Number(p.score || 0),
      affinity: p.affinity,
      tendency: p.tendency,
      occasion,
    });
    lines.push(`- ${withWillingnessTarget(v, name)}`);
  }
  if (!lines.length) return "";
  return [
    "## 此刻她们的心意（意愿层次：抗拒 / 半推半就 / 主动）",
    "写她们的回应、神色与动作时照这一层来：抗拒的不会配合、半推半就的口硬手软、主动的会迎上来；不许把抗拒写成欣然顺从。",
    ...lines,
  ].join("\n");
}
