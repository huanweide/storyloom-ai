/**
 * 互动小传（v3.59.1）：「她动手 / 回绝之前，心里知道些什么」
 *
 * 斯瑞：「会根据你身份交情背景来，然后我也不是陌生人，检查她收到的信息，优化效果。」
 *
 * 以前衣装 / 全身动作只把「你与她的关系」一个词（还常常是「未识」）和意愿行喂给模型：
 *   - 关系只认 links；她与玩家的来往（npcEvents）、人物卡关系栏里写明的「阮白的护卫」、
 *     世界快照里的来历与「被她的善良打动成了她的护卫和闺蜜」、聊天攒下的好感，全都没用上；
 *   - 模型不知道她是谁、对方（玩家）是谁，只能凭空写，于是写出「我与你素不相识」。
 *
 * 这里把散落各处的东西收拢成纯函数：
 *   resolveTies(...)      → 身份（名分推断）× 交情（来往折算 / 关系阶段 / 聊出来的好感）
 *   buildNpcKnowledge()   → 四行「她该知道的事」（小传 / 对方身份 / 关系 / 旧事），喂给提示词。
 *
 * 纯函数，不碰 IO；路由与主叙事负责把人物卡、快照、关系日志采出来喂进来。
 */

import { eventBondScore, stageOfScore } from "./bond-stage";
import type { NpcEvent } from "./world-memory";

type AnyRec = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

const clip = (s: string, max: number): string => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

/** 名分 → 读得懂的称呼（与 willingness / attire 的 BOND_TEXT 同口径，另加护卫 / 挚友 / 主仆） */
export const RELATION_LABEL: Record<string, string> = {
  spouse: "夫妻", lover: "道侣", sworn: "结义", kin: "血亲", master: "师徒", disciple: "师徒",
  peer: "同门", ally: "同盟", comrade: "同袍", acquaintance: "相识", rival: "对手", enemy: "仇敌",
  guard: "贴身护卫", friend: "挚友", servant: "主仆",
  familiar: "熟稔", close: "亲近", vow: "誓约", cold: "生分",
};

/**
 * 人物卡关系栏里的一句话 → 名分。
 * 只在明确写「她与谁是什么关系」的口径里用（如「阮白的护卫」「她的闺蜜」「仇敌」）。
 */
export function inferBondKind(raw: string): string | null {
  const t = String(raw || "");
  if (!t) return null;
  if (/仇敌|死敌|宿仇|仇人/.test(t)) return "enemy";
  if (/对手|劲敌|宿敌/.test(t)) return "rival";
  if (/道侣|爱人|情人|双修伴侣/.test(t)) return "lover";
  if (/夫妻|夫君|相公|妻子|娘子|夫人|侍妾|妾室/.test(t)) return "spouse";
  if (/结义|义结金兰|义兄|义姐|义妹|义弟/.test(t)) return "sworn";
  if (/护卫|护法|保镖|贴身侍卫|影卫/.test(t)) return "guard";
  if (/师父|师尊|恩师/.test(t)) return "master";
  if (/徒弟|弟子|门徒/.test(t)) return "disciple";
  if (/血亲|亲妹|亲姐|亲生|骨肉|胞妹/.test(t)) return "kin";
  if (/闺蜜|挚友|好友|知己|密友|至交|朋友/.test(t)) return "friend";
  if (/同门|师兄|师姐|师弟|师妹/.test(t)) return "peer";
  if (/侍女|侍从|丫鬟|婢女|仆从|随从|属下|下属|侍卫/.test(t)) return "servant";
  if (/同盟|盟友/.test(t)) return "ally";
  if (/同袍|战友/.test(t)) return "comrade";
  if (/相识|认识|点头之交/.test(t)) return "acquaintance";
  return null;
}

/** 关系栏（字符串数组 / 对象数组 / 单个字符串）里点名了「你」的那些原话 */
export function relationMentions(v: unknown, me: string): string[] {
  const who = String(me || "").trim();
  if (!who || v === null || v === undefined) return [];
  const out: string[] = [];
  const entries: unknown[] = Array.isArray(v) ? v : [v];
  for (const e of entries) {
    if (typeof e === "string") {
      const s = e.trim();
      if (s.includes(who)) out.push(s);
      continue;
    }
    if (e && typeof e === "object") {
      const o = e as AnyRec;
      const other = text(o.name) || text(o.target) || text(o.to) || text(o.person);
      const label = text(o.relation) || text(o.label) || text(o.desc) || text(o.description) || text(o.value);
      if (other === who && label) {
        out.push(label.includes(who) ? `${other}：${label}` : `${other}的${label}`);
        continue;
      }
      const flat = Object.values(o)
        .flatMap((x) => (typeof x === "string" ? [x] : Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []))
        .join("；");
      if (flat.includes(who)) out.push(flat.trim());
    }
  }
  return Array.from(new Set(out.filter(Boolean)));
}

export interface TiesInput {
  me: string;
  target: string;
  /** 关系链里的一条（ext.links） */
  link?: AnyRec | null;
  /** playerRelationships 里的一行（有 link 才出现） */
  row?: { stage?: string | null; score?: number } | null;
  /** 来往日志（ext.npcEvents） */
  events?: NpcEvent[] | null;
  /** 她的人物卡（characterSheets[target]） */
  targetSheet?: AnyRec | null;
  /** 世界快照里她的那一张（sourceSnapshot.characters 里同名） */
  targetSnapshot?: AnyRec | null;
  /** saga.relations（聊出来的好感，{ 人名: { level, reason } }） */
  sagaRelations?: AnyRec | null;
}

export interface ResolvedTies {
  /** 名分：link.bond 优先，没有就从人物卡关系栏推断 */
  bondKind: string | null;
  bondSource: "link" | "sheet" | "none";
  /** 关系阶段：有 link 行就用行里的；没有 link 但有来往，就从来往折算 */
  stage: string | null;
  score: number;
  /** 玩家×她的来往折算（eventBondScore） */
  eventScore: number;
  /** 聊出来的好感（saga.relations[她].level）——没聊过就是 0 */
  affinity: number;
  affinityReason: string;
  /** 人物卡 / 世界快照的关系栏里点名玩家的原话 */
  notes: string[];
  /** 读得懂的关系口径：夫妻 / 贴身护卫 / 挚友 / 相识 … */
  label: string;
}

/**
 * 把「你与她的关系」从各处收拢：名分（link 或人物卡关系栏）×
 * 交情（有 link 行走原口径；没 link 但有过往，按来往折算，不再当陌生人）× 聊出来的好感。
 */
export function resolveTies(input: TiesInput): ResolvedTies {
  const me = String(input.me || "").trim();
  const target = String(input.target || "").trim();
  const linkBond = text(input.link?.bond);
  const notes = Array.from(new Set([
    ...relationMentions(input.targetSheet?.relations, me),
    ...relationMentions(input.targetSnapshot?.relations, me),
  ]));
  const inferred = notes.length ? inferBondKind(notes.join("；")) : null;
  const bondKind = linkBond || inferred || null;
  const bondSource: ResolvedTies["bondSource"] = linkBond ? "link" : inferred ? "sheet" : "none";

  const eventScore = eventBondScore((input.events || []) as NpcEvent[], me, target);
  let score = 0;
  let stage: string | null = null;
  const rowScore = Number(input.row?.score);
  if (input.row && (text(input.row.stage) || Number.isFinite(rowScore))) {
    score = Number.isFinite(rowScore) ? rowScore : 0;
    stage = text(input.row.stage) || null;
  } else if (eventScore !== 0) {
    score = eventScore;
    stage = stageOfScore(eventScore);
  }

  let affinity = 0;
  let affinityReason = "";
  const relRaw = input.sagaRelations && typeof input.sagaRelations === "object" ? (input.sagaRelations as AnyRec)[target] : null;
  if (relRaw && typeof relRaw === "object") {
    const lv = Number((relRaw as AnyRec).level);
    if (Number.isFinite(lv)) affinity = lv;
    affinityReason = text((relRaw as AnyRec).reason);
  }

  const label = (bondKind && RELATION_LABEL[bondKind]) || (stage && RELATION_LABEL[stage]) || "未识";
  return { bondKind, bondSource, stage, score, eventScore, affinity, affinityReason, notes, label };
}

export interface NpcKnowledgeInput {
  me: string;
  target: string;
  /** 玩家的人物卡 */
  meSheet?: AnyRec | null;
  /** 她的人物卡 */
  targetSheet?: AnyRec | null;
  /** 世界快照里玩家的那一张 */
  meSnapshot?: AnyRec | null;
  /** 世界快照里她的那一张 */
  targetSnapshot?: AnyRec | null;
  ties: ResolvedTies;
  events?: NpcEvent[] | null;
}

export interface NpcKnowledge {
  /** 她是怎样一个人：身份、来历、性子、相貌（人物卡 + 世界快照） */
  personaLine: string;
  /** 对方（玩家）是谁：性别、身份、背景、来历 */
  playerLine: string;
  /** 关系栏原话 + 聊出来的好感（接在【你与某某】后面） */
  relationNote: string;
  /** 你们之间的旧事（最近的来往）+ 她心里记着的（人物卡记忆尾段） */
  historyLine: string;
  /** v3.60.0：真·生面孔——没有名分 / 关系栏没提过你 / 没来往 / 没聊出好感。初识反应按「素未谋面」写 */
  stranger: boolean;
}

/** 认人规则：熟人「先认人、不是素不相识」；生面孔「初次照面、素未谋面」——提示词第 0 条二选一（v3.60.0） */
export function recognitionRule(me: string, stranger?: boolean): string {
  if (stranger) {
    return `0. 初次照面：你与${me}素未谋面——你不认得对方是谁，也不知其来历。按你的身份与性子来：先惊、先恼、先戒备——护住衣襟或身子后退、冷声斥问「你是谁」「放肆」、挣扎或唤人；不许自来熟，不许叫出对方的名字当作熟人，不许写成欣然顺从或亲昵迎合。`;
  }
  return `0. 先认人：下面写明了你是谁、${me}是谁、你们是什么关系、有过什么旧事。你对${me}不是素不相识——你认得对方是谁。态度与口吻按你们真实的身份、交情与背景来：亲近的人可以嗔怪、别扭、半推半就或默许（回绝时则是压低声音的嗔怪、别扭的推拒、守着礼教却为难）；真有旧怨或生分才冷淡斥责。不许装作认不得对方，不许写「素不相识」「你算什么人」这类与身份交情不符的话。`;
}

/** 回绝时的一句「按性子来」：生面孔不叫名字、不装熟（v3.60.0） */
export function refusalTemperRule(stranger?: boolean): string {
  if (stranger) {
    return "2. 按你的性子来：冷淡的人一记眼刀、守礼的人后退斥责、胆怯的人惊慌护住衣襟；你不认得眼前这个生人，话里带着戒备与追问（「你是谁」「谁准你碰我」），千万别叫对方的名字或亲近的称呼。";
  }
  return "2. 按你的性子来：冷淡的人一记眼刀、守礼的人后退斥责、胆怯的人惊慌护住衣襟；但你的语气要认得对方是谁、记着你们的交情与旧事（称呼对方的名字或有过的称呼，不要用对陌生人的口气）。";
}

/** 身份小传：名号 / 阵营 / 境界 / 性子 / 来历 / 相貌，人物卡优先、世界快照补充（不重复） */
export function personaBrief(sheet?: AnyRec | null, snapshot?: AnyRec | null, max = 360): string {
  const s = sheet || {};
  const sn = snapshot || {};
  const bits: string[] = [];
  const push = (x: unknown, cap = 200) => {
    const t = clip(text(x), cap);
    if (t && !bits.some((b) => b.includes(t) || t.includes(b))) bits.push(t);
  };
  push(s.title, 40);
  push(s.faction, 40);
  push(s.realm, 30);
  push(s.personality, 120);
  push(s.background, 120);
  push(sn.background, 160);
  push(s.appearance, 120);
  return clip(bits.join("；"), max);
}

/** 对方（玩家）是谁：性别 + 人物卡身份来历 + 世界快照里的来历 */
export function playerBrief(me: string, meSheet?: AnyRec | null, meSnapshot?: AnyRec | null, max = 260): string {
  const s = meSheet || {};
  const sn = meSnapshot || {};
  const bits: string[] = [];
  const push = (x: unknown, cap = 160) => {
    const t = clip(text(x), cap);
    if (t && !bits.includes(t)) bits.push(t);
  };
  push(s.title, 40);
  push(s.faction, 40);
  const g = text(s.gender);
  const genderBit = g ? (g === "female" || g === "女" ? "女" : g === "male" || g === "男" ? "男" : g) : "";
  if (genderBit) bits.push(genderBit);
  push(s.background, 120);
  push(sn.background, 130);
  const line = bits.join("；");
  return clip(line ? `${me}：${line}` : "", max);
}

/**
 * 她「该知道的事」四行：她是谁 / 对方是谁 / 你们的关系备注 / 你们之间的旧事。
 * 提示词直接把这些行放进 user，再在 system 里要求「先认人、不许把熟人说成素不相识」。
 */
export function buildNpcKnowledge(input: NpcKnowledgeInput): NpcKnowledge {
  const me = String(input.me || "").trim();
  const target = String(input.target || "").trim();
  const personaLine = personaBrief(input.targetSheet, input.targetSnapshot);
  const playerLine = playerBrief(me, input.meSheet, input.meSnapshot);

  const evs = (input.events || []).filter(
    (e) => e && Array.isArray(e.who) && e.who.includes(me) && e.who.includes(target),
  );
  // v3.60.0：生面孔 = 名分栏没你、没来往、没聊出好感、没有关系阶段——只有这时才按「初识」演
  const stranger =
    input.ties.bondSource === "none" && !input.ties.bondKind && input.ties.notes.length === 0 &&
    !input.ties.stage && input.ties.score === 0 && input.ties.affinity === 0 && evs.length === 0;

  const relBits: string[] = [];
  if (input.ties.notes.length) relBits.push(`人物卡上写着：${input.ties.notes.join("；")}`);
  if (input.ties.affinity !== 0) {
    const tone = input.ties.affinity > 0 ? "近来对你颇有好感" : "近来对你有些不快";
    relBits.push(`${tone}${input.ties.affinityReason ? `（${input.ties.affinityReason}）` : ""}`);
  }
  const relationNote = stranger
    ? "你们素未谋面——你不认得对方是谁，也不知其来历"
    : relBits.join("。").replace(/。+$/, "");

  const seen = new Set<string>();
  const lines: string[] = [];
  for (const e of evs.slice(-6).reverse()) {
    const l = clip(String((e as NpcEvent).line || ""), 96);
    if (!l || seen.has(l)) continue;
    seen.add(l);
    lines.push(`- ${l}`);
    if (lines.length >= 4) break;
  }
  const mem = clip(text(input.targetSheet?.memory), 100000);
  const memTail = mem.length > 170 ? `…${mem.slice(-170)}` : mem;
  const historyParts: string[] = [];
  if (lines.length) historyParts.push(`【你们之间的旧事（最近的来往）】\n${lines.reverse().join("\n")}`);
  if (memTail) historyParts.push(`【她心里记着的（她的记忆）】${memTail}`);
  const historyLine = historyParts.join("\n");

  return { personaLine, playerLine, relationNote, historyLine, stranger };
}
