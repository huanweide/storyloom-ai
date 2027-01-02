/**
 * world-status.ts —— 身体状态带出 · 自我认知受限 · 店长 Buff/契约 · 堕落经历账本（v3.90.0）
 *
 * 斯瑞核心原则：
 *   「记住留白，事件本身不写死，而是看 LLM 推演自由发生；
 *     固定的（数据结构、白名单 patch 接口、账本结算、价格核销、真卡店长）全固定好。」
 *
 * 纯函数模块，零 IO、零 LLM 调用。
 */
import {
  ATTIRE_SLOT_IDS,
  ATTIRE_POSES,
  type AttirePose,
  ATTIRE_RESTRAINT_LABEL,
  ATTIRE_MARK_MAX,
  normalizeAttire,
  wearItem,
  removeSlot,
  type AttireRestraint,
  type AttireSlot,
  type AttireState,
} from "./attire";
import { hasMouthGag, isMouthGag, readBodyConditions, type BodyConditions } from "./body-transition";

// ─── 1. 堕落 / 性经历 / 露出账本 ───────────────────────────────
export interface WorldStats {
  /** 0–100 堕落值（随实际经历自由累积） */
  corruption: number;
  /** 性爱人数（只增不减，除非读档） */
  sexPartners: number;
  /** 公开露出次数 */
  exposureCount: number;
  /** 最近一条客观经历短注 */
  lastNote?: string;
}

export function normalizeWorldStats(raw: unknown): WorldStats {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
  return {
    corruption: clamp(Number(o.corruption) || 0, 0, 100),
    sexPartners: Math.max(0, Math.round(Number(o.sexPartners) || 0)),
    exposureCount: Math.max(0, Math.round(Number(o.exposureCount) || 0)),
    ...(typeof o.lastNote === "string" && o.lastNote.trim() ? { lastNote: o.lastNote.trim().slice(0, 80) } : {}),
  };
}

export interface WorldStatsPatch {
  corruptionDelta?: number;
  sexPartnersDelta?: number;
  exposureDelta?: number;
  note?: string;
}

export function applyWorldStatsPatch(prev: unknown, patch?: WorldStatsPatch | null): WorldStats {
  const cur = normalizeWorldStats(prev);
  if (!patch || typeof patch !== "object") return cur;
  const cd = Number.isFinite(Number(patch.corruptionDelta)) ? Math.max(-20, Math.min(30, Math.round(Number(patch.corruptionDelta)))) : 0;
  const pd = Number.isFinite(Number(patch.sexPartnersDelta)) ? Math.max(0, Math.min(5, Math.round(Number(patch.sexPartnersDelta)))) : 0;
  const ed = Number.isFinite(Number(patch.exposureDelta)) ? Math.max(0, Math.min(5, Math.round(Number(patch.exposureDelta)))) : 0;
  const note = typeof patch.note === "string" && patch.note.trim() ? patch.note.trim().slice(0, 80) : cur.lastNote;
  return {
    corruption: Math.max(0, Math.min(100, cur.corruption + cd)),
    sexPartners: Math.max(0, cur.sexPartners + pd),
    exposureCount: Math.max(0, cur.exposureCount + ed),
    ...(note ? { lastNote: note } : {}),
  };
}

// ─── 2. 店铺交易 Buff（折扣 / 下次免费）与契约记录 ────────────────
export interface ShopBuff {
  id: string;
  shopkeeper: string;
  label: string;
  /** -200～100 折扣百分比（正数=降价打折，如 30 表示 7 折；负数=涨价溢价，如 -30 表示涨价 30%） */
  discountPct: number;
  /** true = 下次在该店购买直接 0 灵石并核销 */
  freeNext: boolean;
  /** 可用次数（null/undefined = 不限次直到到期） */
  remainingUses?: number;
  /** 过期回合（包含） */
  expiresRound?: number;
  note?: string;
  createdAt: string;
}

export interface TradeContract {
  id: string;
  withNpc: string;
  terms: string;
  owedBy: "player" | "npc";
  status: "active" | "fulfilled" | "broken";
  round: number;
  createdAt: string;
}

export function normalizeShopBuffs(raw: unknown): ShopBuff[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object" && b.shopkeeper && b.label))
    .map((b) => ({
      id: String(b.id || `sb_${Math.random().toString(36).slice(2, 8)}`),
      shopkeeper: String(b.shopkeeper).trim().slice(0, 24),
      label: String(b.label).trim().slice(0, 40),
      discountPct: Math.max(-200, Math.min(100, Math.round(Number(b.discountPct) || 0))),
      freeNext: Boolean(b.freeNext),
      ...(Number.isFinite(Number(b.remainingUses)) && Number(b.remainingUses) > 0
        ? { remainingUses: Math.round(Number(b.remainingUses)) }
        : {}),
      ...(Number.isFinite(Number(b.expiresRound)) && Number(b.expiresRound) > 0
        ? { expiresRound: Math.round(Number(b.expiresRound)) }
        : {}),
      ...(typeof b.note === "string" && b.note.trim() ? { note: b.note.trim().slice(0, 80) } : {}),
      createdAt: String(b.createdAt || new Date().toISOString()),
    }))
    .slice(-16);
}

export function normalizeTradeContracts(raw: unknown): TradeContract[] {
  if (!Array.isArray(raw)) return [];
  const all = raw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object" && c.withNpc && c.terms))
    .map((c) => ({
      id: String(c.id || `tc_${Math.random().toString(36).slice(2, 8)}`),
      withNpc: String(c.withNpc).trim().slice(0, 24),
      terms: String(c.terms).trim().slice(0, 120),
      owedBy: (c.owedBy === "npc" ? "npc" : "player") as "npc" | "player",
      status: (c.status === "fulfilled" || c.status === "broken" ? c.status : "active") as TradeContract["status"],
      round: Math.max(1, Math.round(Number(c.round) || 1)),
      createdAt: String(c.createdAt || new Date().toISOString()),
    }));
  if (all.length <= 24) return all;
  // 优先保留未结契约（active / broken），只裁剪最旧的 fulfilled 条目，避免长期游玩把旧约/违约挤丢
  const openIdx: number[] = [];
  const doneIdx: number[] = [];
  all.forEach((c, idx) => (c.status === "fulfilled" ? doneIdx.push(idx) : openIdx.push(idx)));
  const keptOpen = openIdx.slice(-24);
  const remainSlots = Math.max(0, 24 - keptOpen.length);
  const keptDone = remainSlots > 0 ? doneIdx.slice(-remainSlots) : [];
  const keepSet = new Set([...keptOpen, ...keptDone]);
  return all.filter((_, idx) => keepSet.has(idx));
}

export function activeShopBuffs(buffs: ShopBuff[], shopkeeper: string, round: number): ShopBuff[] {
  return buffs.filter((b) => {
    if (b.shopkeeper !== shopkeeper && b.shopkeeper !== "*") return false;
    if (b.expiresRound && round > b.expiresRound) return false;
    if (b.remainingUses !== undefined && b.remainingUses <= 0) return false;
    return true;
  });
}

export function applyShopBuffsToPrice(
  basePrice: number,
  buffs: ShopBuff[],
  shopkeeper: string,
  round: number,
): { finalPrice: number; appliedBuff: ShopBuff | null; freeUsed: boolean } {
  const base = Math.max(0, Math.round(basePrice));
  const pool = activeShopBuffs(buffs, shopkeeper, round);
  if (!pool.length) return { finalPrice: base, appliedBuff: null, freeUsed: false };

  const freeBuff = pool.find((b) => b.freeNext);
  if (freeBuff) return { finalPrice: 0, appliedBuff: freeBuff, freeUsed: true };

  // 支持正数折扣（降价）与负数溢价（涨价）：优先采纳最新生效的显式调价，多条折扣取更优惠者、多条溢价取最高者
  let bestDiscount: ShopBuff | null = null;
  let worstMarkup: ShopBuff | null = null;
  for (const b of pool) {
    if (b.discountPct > 0 && (!bestDiscount || b.discountPct > bestDiscount.discountPct)) bestDiscount = b;
    if (b.discountPct < 0 && (!worstMarkup || b.discountPct < worstMarkup.discountPct)) worstMarkup = b;
  }
  const chosen = worstMarkup && (!bestDiscount || worstMarkup.createdAt >= bestDiscount.createdAt)
    ? worstMarkup
    : (bestDiscount || worstMarkup);
  if (!chosen) return { finalPrice: base, appliedBuff: null, freeUsed: false };
  const finalPrice = Math.max(0, Math.round((base * (100 - chosen.discountPct)) / 100));
  return { finalPrice, appliedBuff: chosen, freeUsed: false };
}

export function consumeShopBuff(buffs: ShopBuff[], appliedBuffId: string | null | undefined): ShopBuff[] {
  if (!appliedBuffId) return buffs;
  const out: ShopBuff[] = [];
  for (const b of buffs) {
    if (b.id !== appliedBuffId) {
      out.push(b);
      continue;
    }
    if (b.freeNext) continue; // 下次免费：一次核销
    if (b.remainingUses !== undefined) {
      const left = b.remainingUses - 1;
      if (left > 0) out.push({ ...b, remainingUses: left });
    } else {
      out.push(b); // 期限内无限次折扣
    }
  }
  return out;
}

// ─── 3. attire 判定 + 自我认知受限提示（纯留白，不写死事件！） ───
export function isNudeAttire(raw: unknown): boolean {
  const a = normalizeAttire(raw);
  const covering: AttireSlot[] = ["outer", "top", "bottom", "intimate", "armor"];
  const hasVisibleCover = covering.some((s) => a.worn[s] && a.worn[s]!.state !== "off");
  const hasUnderwear = Boolean(a.worn.underwear && a.worn.underwear.state !== "off");
  return !hasVisibleCover && !hasUnderwear;
}

export function hasGagRestraint(raw: unknown): boolean {
  const a = normalizeAttire(raw);
  if ((a.restraints || []).includes("gag")) return true;
  return a.insertables.some((i) => i.where === "mouth");
}

export function hasSpreaderRestraint(raw: unknown): boolean {
  const a = normalizeAttire(raw);
  return (a.restraints || []).includes("spreader");
}

// ─── 1b. 实时性欲快照（男女通用，与调教/关系轴联动，高性欲可被周围近处的人察觉） ───
export interface ArousalSnapshot {
  /** 0–100 实时性欲值 */
  value: number;
  label: "平复" | "微燥" | "发热" | "难耐";
  /** >=60 时周围近处的人能察觉到呼吸/神态/生理变化 */
  noticeable: boolean;
  /** 供角色卡与「此身」展示的简短说明 */
  hint: string;
}

export function deriveArousalSnapshot(sheet: unknown): ArousalSnapshot {
  const o = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, any>;
  const tr = o.trainingState && typeof o.trainingState === "object" ? o.trainingState : null;
  const rel = o.relationState && typeof o.relationState === "object" ? o.relationState : null;
  const gaugeRaw = tr ? Number(tr.climaxGauge) : NaN;
  // v3.96.0：真实存档的 desire 在 relationState.axes.desire（顶层没有）——旧写法恒取到 0，
  // 主角「此刻性欲」因此从没进过正文 prompt。两处都认，取到真有值的那一份。
  const desireRaw = rel ? Number((rel as any).desire ?? (rel as any).axes?.desire) : NaN;
  const raw = Number.isFinite(gaugeRaw) && gaugeRaw > 0
    ? gaugeRaw
    : Number.isFinite(desireRaw) && desireRaw > 0
      ? Math.round(desireRaw * 0.55)
      : Number.isFinite(gaugeRaw)
        ? gaugeRaw
        : 0;
  const value = Math.max(0, Math.min(100, Math.round(raw)));
  if (value >= 80) return { value, label: "难耐", noticeable: true, hint: "呼吸粗重、眼神发颤，近处的人一眼能看出" };
  if (value >= 60) return { value, label: "发热", noticeable: true, hint: "面颊微红、气息略乱，贴近的人会察觉" };
  if (value >= 30) return { value, label: "微燥", noticeable: false, hint: "隐约心浮气躁，暂只有自己知道" };
  return { value, label: "平复", noticeable: false, hint: "神思清明" };
}

/**
 * 供 LLM 使用的「此刻身体状态与自我认知」提示：
 *   只客观交代物理受限与处境事实，具体她怎么走、别人怎么反应、会不会被发现/抓走/解除，
 *   100% 留白给 LLM 按人设、关系轴、境界与环境自由推演！
 */
export function buildSelfAwarenessContext(
  name: string,
  rawAttire: unknown,
  rawStats?: unknown,
  rawArousal?: ArousalSnapshot | number | null,
  gender?: string,
): string {
  const a = normalizeAttire(rawAttire);
  const st = normalizeWorldStats(rawStats);
  const notes: string[] = [];
  const arousalVal = typeof rawArousal === "number"
    ? Math.max(0, Math.min(100, Math.round(rawArousal)))
    : rawArousal && typeof rawArousal === "object"
      ? Math.max(0, Math.min(100, Math.round(Number(rawArousal.value) || 0)))
      : 0;
  const isMale = String(gender || "").toLowerCase() === "male" || String(gender || "").includes("男");

  if (isNudeAttire(a)) {
    notes.push("全身未着遮体衣物（真的全裸）——本人清楚自己一丝不挂，身处公开场合会本能顾忌视线、倾向贴墙/躲阴影/低声催促，或按自身心态暗自体验羞耻与露出刺激；在场旁人一眼就能看见。");
  } else {
    const outerOff = !a.worn.outer || a.worn.outer.state === "off";
    const underOff = !a.worn.underwear || a.worn.underwear.state === "off";
    if (outerOff && (!a.worn.top || a.worn.top.state === "off")) {
      notes.push("外袍与上衫均未穿，上半身衣不蔽体。");
    }
    if (underOff && (!a.worn.bottom || a.worn.bottom.state === "off")) {
      notes.push("下身无遮挡。");
    } else if (underOff) {
      notes.push("未穿内裤（真空），裙摆/动作稍大便可能走光，本人对此心知肚明。");
    }
  }

  if (hasGagRestraint(a)) {
    notes.push("口中堵着口球/异物，**无法清晰吐字**，说话只能发出呜咽含糊声（除非有人先取下）。");
  }
  if (hasSpreaderRestraint(a)) {
    notes.push("双腿架着分腿器，**无法并腿正常行走**，每挪一步都极别扭吃力，甚或只能扶墙/爬行挪动。");
  }
  if ((a.restraints || []).includes("blindfold")) {
    notes.push("双眼被蒙住，只能靠听觉与触觉辨认周围人。");
  }
  if ((a.restraints || []).includes("collar") || (a.restraints || []).includes("leash")) {
    notes.push("颈上戴着项圈/牵绳，外人一眼会联想到某种从属或调教关系。");
  }
  const restLabels = (a.restraints || []).filter((r) => !["gag", "spreader", "blindfold", "collar", "leash"].includes(r)).map((r) => ATTIRE_RESTRAINT_LABEL[r]);
  if (restLabels.length) {
    notes.push(`身上仍有束缚：${restLabels.join("、")}。`);
  }
  if (a.insertables.length) {
    const desc = a.insertables.map((i) => {
      const depth = Number((i as { depth?: number }).depth);
      return Number.isFinite(depth) && depth > 0 && /珠|bead/i.test(i.name)
        ? `${i.name}（体内 ${depth}/5 节）`
        : i.name;
    }).join("、");
    notes.push(`体内带着异物（${desc}），行动坐卧间本人始终能感觉到。`);
  }
  if (arousalVal >= 80) {
    notes.push(isMale
      ? `性欲极高（${arousalVal}/100 · 难耐）：下身已明显挺起、呼吸粗重，周围近处的人一眼就能察觉。`
      : `性欲极高（${arousalVal}/100 · 难耐）：呼吸急促、眼尾潮红、腿根发软微湿，周围近处的人一眼就能察觉。`);
  } else if (arousalVal >= 60) {
    notes.push(isMale
      ? `性欲偏高（${arousalVal}/100 · 发热）：气息略乱、下身已有反应，贴近的人可能会察觉。`
      : `性欲偏高（${arousalVal}/100 · 发热）：面颊泛红、呼吸略乱，贴近的人可能会察觉。`);
  }

  const statLine = `累计状态：堕落值 ${st.corruption}/100 · 性爱人数 ${st.sexPartners} · 公开露出 ${st.exposureCount} 次` + (arousalVal > 0 ? ` · 性欲 ${arousalVal}/100` : "") + (st.lastNote ? `（最近：${st.lastNote}）` : "");
  if (!notes.length && st.corruption === 0 && st.sexPartners === 0 && st.exposureCount === 0 && arousalVal < 60) return "";
  return [
    `【${name}此刻自我认知与身体限制】`,
    ...notes.map((n) => `- ${n}`),
    `- ${statLine}`,
    "（留白法则：若情境里真的发生了他人披衣、解绑、摘口球、交易降价/免费/立约、外出遇人或更进一步的事件，请自由自然地写出来，绝不套固定模板；并在末尾按需附带 <world_patch> JSON 真正落库。）",
  ].join("\n");
}

/** 戴口球时把输入加工为「原意 + 物理呜咽声」，传给 LLM 而不是直接静默吞掉 */
export function formatSpeechWithGag(rawText: string, rawAttire: unknown): { text: string; gagged: boolean; muffle: string } {
  const clean = String(rawText || "").trim();
  if (!hasGagRestraint(rawAttire)) return { text: clean, gagged: false, muffle: "" };
  const muffle = clean.length <= 6 ? "唔……嗯！" : "唔唔……呜、嗯唔……！";
  return {
    text: `（口球堵嘴，只能发出含糊呜咽：「${muffle}」；本人真正想表达的意思/行动：${clean}）`,
    gagged: true,
    muffle,
  };
}

// ─── 4. LLM 结构化状态回写协议 <world_patch> ─────────────────────
export interface NpcBiasEntry {
  id: string;
  /** 持有偏见的 NPC / 店主名 */
  who: string;
  /** 偏见针对的对象（默认主角） */
  target: string;
  /** 一句简短缘由（客观事实） */
  reason: string;
  /** negative=反感/歧视，wary=戒备，positive=好感/照拂 */
  tone: "negative" | "wary" | "positive";
  /** 1 轻 / 2 中 / 3 重 */
  strength: 1 | 2 | 3;
  round: number;
  resolved?: boolean;
  updatedAt: string;
}

export interface NpcBiasPatch {
  who: string;
  target?: string;
  reason: string;
  tone?: "negative" | "wary" | "positive";
  strength?: number;
  resolved?: boolean;
}

export interface ShopTransferPatch {
  shopId?: "shop" | "erotic" | "black";
  shopName?: string;
  newOwner?: string;
  newManager?: string;
  vacant?: boolean;
  reason?: string;
}

const BIAS_CAP = 48;

export function normalizeNpcBiases(raw: unknown): NpcBiasEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Map<string, NpcBiasEntry>();
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const who = String(o.who || "").trim().slice(0, 24);
    const reason = String(o.reason || "").trim().slice(0, 80);
    if (!who || !reason) continue;
    const target = String(o.target || "").trim().slice(0, 24) || "主角";
    const toneRaw = String(o.tone || "negative");
    const tone: NpcBiasEntry["tone"] =
      toneRaw === "positive" || toneRaw === "wary" ? toneRaw : "negative";
    const strengthNum = Math.round(Number(o.strength) || 1);
    const strength: 1 | 2 | 3 = strengthNum >= 3 ? 3 : strengthNum <= 1 ? 1 : 2;
    const key = `${who}::${target}::${reason}`;
    seen.set(key, {
      id: String(o.id || `bias_${who}_${target}`).slice(0, 64),
      who,
      target,
      reason,
      tone,
      strength,
      round: Math.max(0, Math.round(Number(o.round) || 0)),
      ...(o.resolved === true ? { resolved: true } : {}),
      updatedAt: String(o.updatedAt || new Date().toISOString()),
    });
  }
  const all = Array.from(seen.values());
  if (all.length <= BIAS_CAP) return all;
  const active = all.filter((b) => !b.resolved);
  const done = all.filter((b) => b.resolved);
  const keepActive = active.slice(-BIAS_CAP);
  const room = Math.max(0, BIAS_CAP - keepActive.length);
  return [...keepActive, ...(room > 0 ? done.slice(-room) : [])];
}

export function applyNpcBiasPatches(
  prev: unknown,
  patches: NpcBiasPatch[] | null | undefined,
  defaultTarget: string,
  round: number,
): NpcBiasEntry[] {
  const list = normalizeNpcBiases(prev);
  if (!Array.isArray(patches) || !patches.length) return list;
  const nowIso = new Date().toISOString();
  const map = new Map<string, NpcBiasEntry>();
  for (const b of list) map.set(`${b.who}::${b.target}::${b.reason}`, b);

  for (const p of patches) {
    if (!p || typeof p !== "object") continue;
    const who = String(p.who || "").trim().slice(0, 24);
    const reason = String(p.reason || "").trim().slice(0, 80);
    if (!who || !reason) continue;
    const target = String(p.target || defaultTarget || "主角").trim().slice(0, 24);
    const key = `${who}::${target}::${reason}`;
    const existing = map.get(key);
    if (p.resolved === true) {
      if (existing) {
        map.set(key, { ...existing, resolved: true, updatedAt: nowIso });
      }
      continue;
    }
    const toneRaw = String(p.tone || existing?.tone || "negative");
    const tone: NpcBiasEntry["tone"] =
      toneRaw === "positive" || toneRaw === "wary" ? toneRaw : "negative";
    const sNum = Math.round(Number(p.strength ?? existing?.strength ?? 1));
    const strength: 1 | 2 | 3 = sNum >= 3 ? 3 : sNum <= 1 ? 1 : 2;
    map.set(key, {
      id: existing?.id || `bias_${Math.max(1, round)}_${map.size + 1}`,
      who,
      target,
      reason,
      tone,
      strength,
      round: existing?.round || Math.max(1, Math.round(round)),
      updatedAt: nowIso,
    });
  }
  return normalizeNpcBiases(Array.from(map.values()));
}

const BIAS_TONE_LABEL: Record<NpcBiasEntry["tone"], string> = {
  negative: "反感/偏见",
  wary: "戒备/忌惮",
  positive: "好感/照拂",
};

/** 只把「在场人物针对当前目标」且未化解的偏见注入提示词，避免串台 */
export function buildNpcBiasBoard(
  raw: unknown,
  targetName: string,
  presentNames: string[],
): string {
  const biases = normalizeNpcBiases(raw);
  if (!biases.length || !targetName) return "";
  const presentSet = new Set(presentNames.map((n) => String(n || "").trim()).filter(Boolean));
  const hits = biases.filter(
    (b) => !b.resolved && b.target === targetName && presentSet.has(b.who),
  );
  if (!hits.length) return "";
  const lines = [
    "【在场人物对你的既有偏见与印象（即使换装或换话题也仍记得，直到真正化解）】",
    ...hits.slice(-12).map((b) => `- ${b.who}（${BIAS_TONE_LABEL[b.tone]} · 强度${b.strength}/3）：${b.reason}`),
  ];
  return lines.join("\n");
}

export interface AttirePatch {
  pose?: AttirePose;
  wear?: Array<{ slot: string; name: string }>;
  remove?: string[];
  addRestraint?: string[];
  removeRestraint?: string[];
  clearAllRestraints?: boolean;
  addMark?: string[];
}

export interface WorldOutcomePatch {
  conditions?: BodyConditions;
  cast?: unknown;
  voices?: unknown;
  profiles?: unknown;
  npcGear?: unknown;
  attire?: AttirePatch;
  /** v3.94：剧情里明确交给主角、主角得到的物品（如被取下的口球、赠予的外衣） */
  items?: WorldItemGrant[];
  buff?: {
    shopkeeper?: string;
    label: string;
    discountPct?: number;
    freeNext?: boolean;
    remainingUses?: number;
    expiresInRounds?: number;
    note?: string;
  };
  contract?: {
    withNpc?: string;
    terms: string;
    owedBy?: "player" | "npc";
  };
  stats?: WorldStatsPatch;
  /** P2：带当事人作用域的持久偏见/印象（跨换装保留，可化解） */
  bias?: NpcBiasPatch[];
  /** P2：剧情中确认已死亡的人物名列表（只认明确身死，保留角色卡不删除） */
  dead?: string[];
  /** P2：店铺易主 / 掌柜变更 / 置空 */
  shopTransfer?: ShopTransferPatch;
  /** P2：当街冲突/抢劫/越界引起的地区关注度增量（1–3） */
  alertDelta?: number;
}

export interface WorldItemGrant {
  name: string;
  quantity: number;
  category: string;
  source: string;
  description?: string;
  custom: true;
}

/** 把 LLM 或兜底给出的物品列表洗成可写入 GameState.items 的安全结构 */
export function normalizeWorldItemGrants(raw: unknown): WorldItemGrant[] {
  const arr = Array.isArray(raw) ? raw : [];
  const merged = new Map<string, WorldItemGrant>();
  for (const x of arr) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const name = String(o.name ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
    if (!name) continue;
    const qtyRaw = Math.trunc(Number(o.quantity));
    const quantity = Math.max(1, Math.min(10, Number.isFinite(qtyRaw) ? qtyRaw : 1));
    const category = String(o.category ?? "other").trim().slice(0, 16) || "other";
    const source = String(o.source ?? "剧情获得").trim().slice(0, 60) || "剧情获得";
    const desc = String(o.description ?? "").trim().slice(0, 120);
    const prev = merged.get(name);
    if (prev) {
      prev.quantity = Math.min(99, prev.quantity + quantity);
    } else {
      merged.set(name, {
        name,
        quantity,
        category,
        source,
        ...(desc ? { description: desc } : {}),
        custom: true,
      });
    }
  }
  return Array.from(merged.values()).slice(0, 8);
}

const FALLBACK_GARMENTS = [
  "粗布短褂", "织金外袍", "旧外袍", "外袍", "外衣", "外衫", "大氅", "斗篷",
  "披风", "短褂", "布衫", "布衣", "衣衫", "衣裳", "袍子", "外褂",
];

/**
 * 城镇对话的保守叙述兜底（v3.94）：LLM 忘带/截断 `<world_patch>` 时，
 * 只对极明确的「把主角口球取下」「给主角披/穿上外衣」写法落账，不猜暧昧动作。
 * 返回 null 表示没有可确定性确认的事件。
 */
export function inferTownNarrativePatch(
  rawText: string,
  rawAttire: unknown,
): Pick<WorldOutcomePatch, "attire" | "items"> | null {
  const text = String(rawText || "");
  if (!text.trim()) return null;
  const prev = normalizeAttire(rawAttire);
  const clauses = text.split(/[。！？!?\n；;]/).map((c) => c.trim()).filter(Boolean);
  const neg = /(没有|没把|未|不曾|并未|不愿|不肯|不要|不用|别|休想|拒绝|不给|不帮|并非)/;
  const removeGag = inferNarrativeAttirePatch(text, prev)?.removeRestraint?.includes("gag");
  let outerName = "";
  for (const c of clauses) {
    if (neg.test(c)) continue;

    if (!outerName) {
      const garment = FALLBACK_GARMENTS.find((g) => c.includes(g));
      if (garment) {
        const putOn = new RegExp(
          `(?:(?:给|替|帮|为)[^。！？]{0,10}?(?:披|罩|裹|盖|穿|套|搭)|(?:把|将)[^。！？]{0,18}?${garment}[^。！？]{0,14}?(?:披|罩|裹|盖|穿|套|搭)|${garment}[^。！？]{0,8}?(?:披|罩|裹|盖|穿|套|搭)(?:在|到|上|于))`,
        );
        if (putOn.test(c)) outerName = garment;
      }
    }
  }
  const attire: AttirePatch = {};
  const items: WorldItemGrant[] = [];
  if (removeGag) {
    attire.removeRestraint = ["gag"];
    items.push(...normalizeWorldItemGrants([{
      name: "口球",
      quantity: 1,
      category: "other",
      source: "被取下后交还",
      description: "刚从嘴里取下的口球。",
    }]));
  }
  if (outerName) {
    attire.wear = [{ slot: "outer", name: outerName }];
  }
  if (!Object.keys(attire).length) return null;
  return { attire, ...(items.length ? { items } : {}) };
}

/**
 * v3.95.0 · 此刻状态实时跟随正文——叙述兜底（只解除，不擅自穿、不猜暧昧动作）。
 *
 * 真机实证：开篇/推演里模型常把「口球早已取下，分腿器也卸了」直接写进正文却漏交 <world_patch>，
 * 于是右侧「此身」的此刻状态一直挂着早已不存在的那几样。这里只认**明确的物件 + 明确的解除动词**
 * （同一分句里同时出现），否定句 / 假设未然句 / 指别人「自己的」物件一律不认；没提到的束缚不动。
 */
const RESTRAINT_RELEASE_WORDS: Array<[AttireRestraint, RegExp]> = [
  ["gag", /(口球|口塞|口含着|口里含着|口含物|口枷)/],
  ["blindfold", /(眼罩|眼帕|蒙眼布|蒙眼|遮眼布|遮住眼|蒙住眼|黑布.{0,3}眼)/],
  ["collar", /(项圈|颈圈|项环|颈环|脖圈)/],
  ["leash", /(牵绳|牵引绳|狗链|颈链)/],
  ["spreader", /(分腿器|分腿架|分腿凳|开腿器)/],
  ["suspension", /(悬吊|吊绳|吊缚|吊架|被吊起|吊在半空)/],
  ["rope", /(龟甲缚|绳缚|绳索|麻绳|绑绳|绳结|捆绳|缚绳)/],
  ["bound", /(五花大绑|绑缚|捆住|绑住|捆缚|被绑)/],
  ["wrist", /(手铐|手枷|缚手|腕缚|腕绳|手腕.{0,4}绳|绑着手腕|缚着双手|双手被缚)/],
  ["ankle", /(脚镣|脚铐|踝缚|脚腕.{0,4}绳|绑着脚踝|脚链|脚腕.{0,2}链)/],
];
const RESTRAINT_RELEASE_VERB =
  /(取了下来|摘了下来|解了下来|取下|摘下|解下|解开|拿掉|扯下|卸下|卸了|卸掉|除去|除掉|去掉|脱掉|脱了|拔出|取出|取走|收回|松开|放下来|解了|摘了|摘掉|拿下来|拆下|拆掉|褪下|褪去|脱去|落地|滑落|脱落|掉下来|掉落)/;
const RESTRAINT_RELEASE_NEG =
  /(没有|没能|没把|没被|没将|没取|没摘|没解|没卸|没松|还没|仍没|并未|未曾|未把|未取|未摘|未解|未卸|不愿|不肯|不要|不用|别想|别再|别把|别给|别动|休想|拒绝|禁止|不准|不许|不能|莫想|无须|无需|免得|避免|不取下|不摘下|不解开|不卸下|不松开)/;
/** 别人解开「自己的」东西，不是主角身上的束缚被解除 */
const RESTRAINT_RELEASE_NOT_HERS =
  /自己的?.{0,3}(口球|口塞|口含着|口含物|眼罩|眼帕|蒙眼布|项圈|颈圈|项环|牵绳|分腿器|绳|链|枷|镣|铐|布|带)/;
const RESTRAINT_RELEASE_IRREALIS =
  /(要是|如果|假如|倘若|万一|若是|若把|若将|若她|若他|若你|打算|准备把|准备将|想要把|想把|要不要|是否|回头|待会儿|等下|一会儿|劝|哄|求|逼|命令|吩咐|叮嘱|嘱咐|让她|让他|叫他|叫她|要他|要她|请她|请他|允许|准许|同意)/;

/** 粗筛：这段文字是否值得进一次解除束缚的对账（含解除动词 + 任一束缚词） */
export function hasRestraintReleaseCue(text: string): boolean {
  const src = String(text || "");
  return RESTRAINT_RELEASE_VERB.test(src) && RESTRAINT_RELEASE_WORDS.some(([, re]) => re.test(src));
}

/** 从正文保守推断「主角身上已被明确解除的束缚」；没有可确认的就返回 null */
export function inferNarrativeAttirePatch(text: string, rawAttire: unknown, protagonistName = ""): AttirePatch | null {
  const src = String(text || "");
  if (!src.trim()) return null;
  const prev = normalizeAttire(rawAttire);
  const cur = new Set<string>(prev.restraints || []);
  if (hasMouthGag(prev)) cur.add("gag");
  if (!cur.size) return null;
  const drop = new Set<string>();
  const prose = src.replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)|‘[^’]*(?:’|$)/g, "。");
  const named = protagonistName.trim();
  const clauses = prose.split(/[。！!\n；;]/).filter(sentence =>
    !/[？?]|要是|如果|假如|倘若|回想|想起|梦见|想象|念头|打算/.test(sentence)
  ).flatMap(sentence => sentence.split(/[，,]|(?:却|但|然而)/)).map(c=>c.trim()).filter(Boolean);
  const rebind = /戴上|戴回|重新戴|戴着|套上|套回|堵上|绑好|又绑|绑回|系好|系上|蒙上|重新蒙|扣上|铐上|吊起|塞回|塞上/;
  let last:AttireRestraint | undefined;
  const modifier = /^(?:终于|又|顺手|伸手|自己|慢慢|轻轻|早已|已经|亲手|将|把|的|口里|那枚|脸上|嘴里|身上|颈上|手上|脚上|被|也|刚刚|才|已)*$/;
  for (const c of clauses) {
    if (last && /^(?:又|再|重新|随后|接着)+(?:戴|系|套|绑|塞|扣)(?:了)?回(?:去|来)$/.test(c)) drop.delete(last);
    last = undefined;
    if (RESTRAINT_RELEASE_NEG.test(c) || RESTRAINT_RELEASE_IRREALIS.test(c)) continue;
    const ownAction = /^[你我]/.test(c) || (named && c.startsWith(named));
    if (!ownAction && RESTRAINT_RELEASE_NOT_HERS.test(c)) continue;
    if (/想要|试图|正要|准备|提议|试着|不曾|未能|还未|并没|没法|差点|险些|打算|刚要|不能|无法|别去|莫要|若能|也许|假设|快要/.test(c)) continue;
    const verb = RESTRAINT_RELEASE_VERB.exec(c);
    for (const [key,re] of RESTRAINT_RELEASE_WORDS) {
      if (!cur.has(key)) continue;
      const item = re.exec(c);
      if (!item) continue;
      if (rebind.test(c.slice(item.index + item[0].length)) || rebind.test(c.slice(0,item.index))) {
        drop.delete(key);
        continue;
      }
      if (!verb) continue;
      const before = c.slice(0,Math.min(verb.index,item.index));
      const firstPerson = /^[你我她他俺咱]/.test(before) && modifier.test(before.slice(1));
      const direct = named && before.startsWith(named) && modifier.test(before.slice(named.length));
      const helped = (named && ["替","帮","给","为"].some(v=>before.endsWith(v+named)))
        || /[替帮给为]你$/.test(before) || (!named && /[替帮给为]她$/.test(before));
      const subject = firstPerson || direct || helped;
      if (verb.index < item.index) {
        const object = c.slice(verb.index + verb[0].length,item.index).replace(/^了/,"");
        const belongs = !!named && object.startsWith(named);
        if (!subject && !belongs && !object.startsWith("你")) continue;
        const description = belongs ? object.slice(named.length) : object;
        if (!/^(?:了|自己|你|的|一枚|那枚|那条|那副|一条|一副|口里|嘴里|脸上|颈上|手上|脚上|身上|了下来)*$/.test(description)) continue;
      } else {
        if (before && !subject) continue;
        const middle = c.slice(item.index + item[0].length,verb.index);
        if (!/^(?:早已|早就|已经|也|被|给|刚|才|终于|已|便|就|让人|从口中|从脸上|从眼前|的结)*$/.test(middle)) continue;
      }
      drop.add(key);
      last = key;
    }
  }
  if (!drop.size) return null;
  return { removeRestraint: Array.from(drop) };
}

const VALID_SLOTS = new Set<string>(ATTIRE_SLOT_IDS);
const VALID_RESTRAINTS = new Set<string>(Object.keys(ATTIRE_RESTRAINT_LABEL));

export function applyAttirePatch(raw: unknown, patch?: AttirePatch | null): AttireState {
  let next = normalizeAttire(raw);
  if (!patch || typeof patch !== "object") return next;
  if (patch.pose && ATTIRE_POSES.includes(patch.pose)) next.pose = patch.pose;
  if ((patch.clearAllRestraints === true || Array.isArray(patch.removeRestraint) && patch.removeRestraint.includes("gag")) && hasMouthGag(next)) {
    next.insertables = next.insertables.filter(i=>!isMouthGag(i));
  }
  if (patch.clearAllRestraints === true) {
    next = { ...next, restraints: [] };
  }
  if (Array.isArray(patch.removeRestraint)) {
    const drop = new Set(patch.removeRestraint.map((r) => String(r)));
    next = { ...next, restraints: (next.restraints || []).filter((r) => !drop.has(String(r))) };
  }
  if (Array.isArray(patch.addRestraint)) {
    const curSet = new Set<AttireRestraint>(next.restraints || []);
    for (const r of patch.addRestraint) {
      const k = String(r);
      if (VALID_RESTRAINTS.has(k)) curSet.add(k as AttireRestraint);
    }
    next = { ...next, restraints: Array.from(curSet) };
  }
  if (Array.isArray(patch.remove)) {
    for (const s of patch.remove) {
      if (VALID_SLOTS.has(String(s))) next = removeSlot(next, String(s) as AttireSlot);
    }
  }
  if (Array.isArray(patch.wear)) {
    for (const item of patch.wear) {
      if (item && VALID_SLOTS.has(String(item.slot)) && String(item.name || "").trim()) {
        next = wearItem(next, String(item.slot) as AttireSlot, String(item.name).trim().slice(0, 24));
      }
    }
  }
  if (Array.isArray(patch.addMark)) {
    const marks = [...(next.marks || [])];
    for (const m of patch.addMark) {
      const label = String(m || "").trim().slice(0, 20);
      if (label) marks.push({ label, at: Date.now() });
    }
    next = { ...next, marks: marks.slice(-ATTIRE_MARK_MAX) };
  }
  return next;
}

/** 从 LLM 响应里剥离并解析 `<world_patch>{...}</world_patch>`，绝不把标签泄露到玩家界面 */
export function extractWorldPatch(rawOutput: string): { cleanText: string; patch: WorldOutcomePatch | null } {
  const src = String(rawOutput || "");
  const re = /<world_patch>\s*([\s\S]*?)\s*<\/world_patch>/i;
  const m = src.match(re);
  if (!m) return { cleanText: src.trim(), patch: null };
  const cleanText = src.replace(re, "").trim();
  try {
    const parsed = JSON.parse(m[1]);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { cleanText, patch: null };
    }
    const conditions = readBodyConditions(parsed.conditions);
    if (conditions) parsed.conditions = conditions;
    else delete parsed.conditions;
    if (parsed.attire && typeof parsed.attire==="object" && !Array.isArray(parsed.attire)) {
      if (!ATTIRE_POSES.includes(parsed.attire.pose)) delete parsed.attire.pose;
      if (parsed.attire.clearAllRestraints !== true) delete parsed.attire.clearAllRestraints;
    } else delete parsed.attire;
    return { cleanText, patch: parsed as WorldOutcomePatch };
  } catch {
    return { cleanText, patch: null };
  }
}

export function buildWorldPatchInstruction(): string {
  return [
    "【可选状态回写协议（只有剧情里**真的发生了**对应事实才输出，没发生就完全省略）】",
    "若回应里确实发生了：①穿脱衣物/解开或戴上束缚/姿势改变/留下痕迹/主角昏迷、中毒、定身或恢复 ②店长真答应降价/下次免费 ③双方真立下交易/欠账/承诺 ④堕落/性经历/公开露出变化 ⑤主角实际得到/拿到物品 ⑥某人产生或化解了明确偏见/戒备 ⑦某人明确身死 ⑧铺面易主/换掌柜/掌柜空缺 ⑨当街斗殴/抢劫/行凶引发周边警戒，请在回应**最末尾**另起一行附：",
    '<world_patch>{"conditions":{"poisoned":true},"attire":{"pose":"sit","wear":[{"slot":"outer","name":"旧外袍"}],"removeRestraint":["gag"],"addRestraint":["blindfold"],"clearAllRestraints":false,"addMark":["红痕"]},"items":[{"name":"物件名","quantity":1,"category":"other","source":"获得来源","description":"简述"}],"buff":{"label":"全店7折","discountPct":30,"freeNext":false,"expiresInRounds":3},"contract":{"terms":"承诺内容","owedBy":"player"},"stats":{"corruptionDelta":0,"sexPartnersDelta":0,"exposureDelta":0,"note":"一句简述"},"bias":[{"who":"对方名","reason":"偏见缘由","tone":"negative","strength":2,"resolved":false}],"dead":["确认身死者姓名"],"shopTransfer":{"shopId":"shop","shopName":"铺名","newOwner":"新东家","newManager":"新掌柜","vacant":false,"reason":"缘由"},"alertDelta":0}</world_patch>',
    "只回写主角本轮已发生的变化。conditions 只可写 unconscious（昏迷）、poisoned（中毒）、immobilized（定身），发生填 true，明确苏醒、解毒或解除定身填 false。未变省略，不能因意图、疑问、回忆或旁人的状态改动主角。",
    "attire.pose 按最终姿势填 stand 站立、kneel 跪姿、prostrate 跪伏、bend 弯腰、sit 坐姿、lie 躺卧、spread 双腿分开、legsUp 抬腿、armsBack 双臂反剪。悬吊用 suspension，不推定为站立或落地。",
    "attire.addRestraint 和 removeRestraint 按最终结果逐项写。rope 绳缚、bound 捆绑、wrist 缚腕、ankle 缚踝、blindfold 眼罩、collar 项圈、leash 牵绳、suspension 悬吊、spreader 分腿器、gag 口球。姿势变化不能自动解除束缚。",
    "严格照剧情写：①口球/口塞等束缚被取下 → `removeRestraint:[\"gag\"]`；若取下的物品交给主角 → 同个 patch 必带 `items`。②别人把外袍等衣物披到主角身上 → `wear`；只是递过去没穿上不算。③`buff.discountPct` 支持正数（打折降价，如 `30` = 7折）和**负数（溢价涨价，如 `-30` = 涨价30%）**，请务必写清 `shopkeeper`。④`contract` 记录双方明确立下的契约/欠账（写清 `withNpc` 与 `terms`）。⑤`dead` 仅填剧情中**明确死亡**者，重伤昏迷不填。⑥`bias` 记录可跨场景持续的印象/偏见，真正和解后才填 `resolved:true`。⑦`shopTransfer` 仅在确实易主/换人/空铺时填（`shopId` 可选 `shop`/`erotic`/`black`）。⑧没发生就省略整个 `world_patch`。⑨在青楼里若主角真的闹事（砸物、动手打人、强抢楼里的人、公然坏了楼里的规矩）：`bias` 给九娘或护院铁牛写 `tone:\"negative\"`、`strength` 至少 2，并视情节写 `alertDelta` 1–3——回执落地时主角会被逐出青楼、禁入八轮，地区关注度也随之上升；只是口角、没守小规矩则按普通 bias 写，未必被逐。",
    "只保留真正用到的键，字段值严格按 JSON。玩家界面会自动隐藏该标签。",
  ].join("\n");
}
