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
  ATTIRE_RESTRAINT_LABEL,
  ATTIRE_MARK_MAX,
  normalizeAttire,
  wearItem,
  removeSlot,
  type AttireRestraint,
  type AttireSlot,
  type AttireState,
} from "./attire";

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
  /** 0–100 折扣百分比（例如 30 表示 7 折） */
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
      discountPct: Math.max(0, Math.min(100, Math.round(Number(b.discountPct) || 0))),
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
  return raw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object" && c.withNpc && c.terms))
    .map((c) => ({
      id: String(c.id || `tc_${Math.random().toString(36).slice(2, 8)}`),
      withNpc: String(c.withNpc).trim().slice(0, 24),
      terms: String(c.terms).trim().slice(0, 120),
      owedBy: (c.owedBy === "npc" ? "npc" : "player") as "npc" | "player",
      status: (c.status === "fulfilled" || c.status === "broken" ? c.status : "active") as TradeContract["status"],
      round: Math.max(1, Math.round(Number(c.round) || 1)),
      createdAt: String(c.createdAt || new Date().toISOString()),
    }))
    .slice(-24);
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

  let best: ShopBuff | null = null;
  for (const b of pool) {
    if (b.discountPct > 0 && (!best || b.discountPct > best.discountPct)) best = b;
  }
  if (!best) return { finalPrice: base, appliedBuff: null, freeUsed: false };
  const finalPrice = Math.max(0, Math.round((base * (100 - best.discountPct)) / 100));
  return { finalPrice, appliedBuff: best, freeUsed: false };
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

/**
 * 供 LLM 使用的「此刻身体状态与自我认知」提示：
 *   只客观交代物理受限与处境事实，具体她怎么走、别人怎么反应、会不会被发现/抓走/解除，
 *   100% 留白给 LLM 按人设、关系轴、境界与环境自由推演！
 */
export function buildSelfAwarenessContext(name: string, rawAttire: unknown, rawStats?: unknown): string {
  const a = normalizeAttire(rawAttire);
  const st = normalizeWorldStats(rawStats);
  const notes: string[] = [];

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
    notes.push(`体内带着异物（${a.insertables.map((i) => i.name).join("、")}），行动坐卧间本人始终能感觉到。`);
  }

  const statLine = `累计状态：堕落值 ${st.corruption}/100 · 性爱人数 ${st.sexPartners} · 公开露出 ${st.exposureCount} 次` + (st.lastNote ? `（最近：${st.lastNote}）` : "");
  if (!notes.length && st.corruption === 0 && st.sexPartners === 0 && st.exposureCount === 0) return "";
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
export interface AttirePatch {
  wear?: Array<{ slot: string; name: string }>;
  remove?: string[];
  addRestraint?: string[];
  removeRestraint?: string[];
  clearAllRestraints?: boolean;
  addMark?: string[];
}

export interface WorldOutcomePatch {
  attire?: AttirePatch;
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
}

const VALID_SLOTS = new Set<string>(ATTIRE_SLOT_IDS);
const VALID_RESTRAINTS = new Set<string>(Object.keys(ATTIRE_RESTRAINT_LABEL));

export function applyAttirePatch(raw: unknown, patch?: AttirePatch | null): AttireState {
  let next = normalizeAttire(raw);
  if (!patch || typeof patch !== "object") return next;
  if (patch.clearAllRestraints) {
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
    return { cleanText, patch: parsed as WorldOutcomePatch };
  } catch {
    return { cleanText, patch: null };
  }
}

export function buildWorldPatchInstruction(): string {
  return [
    "【可选状态回写协议（只有剧情里**真的发生了**对应事实才输出，没发生就完全省略）】",
    "若回应里确实发生了：①穿脱衣物/解开或戴上束缚/留下痕迹 ②店长真答应降价/下次免费 ③双方真立下交易/欠账/承诺 ④堕落/性经历/公开露出变化，请在回应**最末尾**另起一行附：",
    '<world_patch>{"attire":{"wear":[{"slot":"outer","name":"旧外袍"}],"removeRestraint":["gag","spreader"],"clearAllRestraints":false,"addMark":["红痕"]},"buff":{"label":"全店7折","discountPct":30,"freeNext":false,"expiresInRounds":3},"contract":{"terms":"答应欠对方一个人情","owedBy":"player"},"stats":{"corruptionDelta":2,"sexPartnersDelta":0,"exposureDelta":1,"note":"一句简述"}}</world_patch>',
    "只保留真正用到的键，字段值严格按 JSON。玩家界面会自动隐藏该标签。",
  ].join("\n");
}
