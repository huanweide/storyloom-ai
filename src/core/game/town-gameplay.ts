/**
 * town-gameplay.ts —— 城镇活态玩法底座（v3.92.0）
 *
 * 1. 动态物价：随轮次与城中关注度浮动，支持低买高卖倒卖
 * 2. 行囊物品真效果：药品回血消伤、茶饮上战斗增益、安神香稳心境
 * 3. 队友组队：邀约同行 / 散伙，写进状态栏与主线正文
 * 4. 竞技场派人约束：只允许本人、队友或名下在押者上台
 */

export interface PartyBuff {
  id: string;
  label: string;
  /** 竞技场/战斗气血上限加成 */
  hpBonus?: number;
  /** 伤害加成 */
  dmgBonus?: number;
  /** 持续场次或剩余可用次数 */
  uses: number;
}

export interface BagItemDef {
  id: string;
  name: string;
  category: "medicine" | "tea" | "weapon" | "silk" | "gift" | "misc";
  basePrice: number;
  note: string;
  useEffect?: {
    kind: "heal" | "tea_hp" | "tea_dmg" | "calm";
    label: string;
    value: number;
  };
}

export const DYNAMIC_GOODS: ReadonlyArray<BagItemDef> = Object.freeze([
  { id: "qi_pill", name: "聚气丹", category: "medicine", basePrice: 30, note: "调息补气", useEffect: { kind: "heal", label: "气血回复25", value: 25 } },
  { id: "heal_powder", name: "回春散", category: "medicine", basePrice: 18, note: "止血生肌", useEffect: { kind: "heal", label: "气血回复18", value: 18 } },
  { id: "bone_salve", name: "续骨膏", category: "medicine", basePrice: 115, note: "接骨疗重伤", useEffect: { kind: "heal", label: "气血回复55", value: 55 } },
  { id: "calm_incense", name: "凝神香", category: "medicine", basePrice: 80, note: "宁神稳心", useEffect: { kind: "calm", label: "心境平复", value: 15 } },
  { id: "clear_tea", name: "明目清茶", category: "tea", basePrice: 36, note: "战前饮下健体", useEffect: { kind: "tea_hp", label: "下场气血上限+25", value: 25 } },
  { id: "ember_tea", name: "赤焰烈茶", category: "tea", basePrice: 52, note: "激起气血锋芒", useEffect: { kind: "tea_dmg", label: "下场招式威力+6", value: 6 } },
  { id: "iron_sword", name: "青钢长剑", category: "weapon", basePrice: 160, note: "利落兵刃" },
  { id: "bow_short", name: "猎户短弓", category: "weapon", basePrice: 120, note: "轻巧远射" },
  { id: "cloud_silk", name: "云纹锦", category: "silk", basePrice: 95, note: "上好料子" },
  { id: "jade_pin", name: "白玉簪", category: "gift", basePrice: 110, note: "宜赠佳人" },
  { id: "old_compass", name: "旧罗盘", category: "misc", basePrice: 68, note: "古旧物件" },
]);

/** 按轮次、城中关注度与物品编号计算确定性动态市价系数（0.72 ～ 1.48） */
export function calcPriceMultiplier(itemId: string, round: number, attention: number): number {
  let h = 0;
  for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) % 97;
  const wave = Math.sin((round * 0.9 + h * 0.13)) * 0.22;
  const heat = Math.min(0.28, Math.max(0, attention) * 0.015);
  return Number(Math.max(0.72, Math.min(1.48, 1 + wave + heat)).toFixed(2));
}

export function dynamicPricesFor(item: BagItemDef, round: number, attention: number): {
  buyPrice: number;
  sellPrice: number;
  trend: "up" | "down" | "flat";
  multiplier: number;
} {
  const mul = calcPriceMultiplier(item.id, round, attention);
  const buyPrice = Math.max(8, Math.round(item.basePrice * mul));
  // 倒卖收价随市价同步涨跌，高涨期低买高卖可盈利
  const sellPrice = Math.max(5, Math.round(item.basePrice * mul * 0.78));
  const trend = mul >= 1.1 ? "up" : mul <= 0.9 ? "down" : "flat";
  return { buyPrice, sellPrice, trend, multiplier: mul };
}

export function normalizePartyMembers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 4);
}

export function normalizePartyBuffs(raw: unknown): PartyBuff[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object" && b.label))
    .map((b) => ({
      id: String(b.id || `pb_${Math.random().toString(36).slice(2, 7)}`),
      label: String(b.label).slice(0, 30),
      ...(Number.isFinite(Number(b.hpBonus)) ? { hpBonus: Math.round(Number(b.hpBonus)) } : {}),
      ...(Number.isFinite(Number(b.dmgBonus)) ? { dmgBonus: Math.round(Number(b.dmgBonus)) } : {}),
      uses: Math.max(1, Math.round(Number(b.uses) || 1)),
    }))
    .slice(-8);
}

export function consumeCombatBuffs(buffs: PartyBuff[]): {
  hpBonus: number;
  dmgBonus: number;
  remaining: PartyBuff[];
} {
  let hpBonus = 0;
  let dmgBonus = 0;
  const remaining: PartyBuff[] = [];
  for (const b of buffs) {
    if (b.hpBonus) hpBonus += b.hpBonus;
    if (b.dmgBonus) dmgBonus += b.dmgBonus;
    if (b.uses > 1) remaining.push({ ...b, uses: b.uses - 1 });
  }
  return { hpBonus, dmgBonus, remaining };
}

/** 竞技场派人硬约束：只能派你的同行队友或名下在押者 */
export function eligibleArenaTeam(
  me: string,
  sheets: Record<string, any>,
  partyMembers: string[],
): Array<{ name: string; tag: "队友" | "在押" }> {
  const seen = new Set<string>([me]);
  const out: Array<{ name: string; tag: "队友" | "在押" }> = [];
  for (const name of partyMembers) {
    const s = sheets[name];
    if (!name || seen.has(name) || s?.relationState?.dead) continue;
    seen.add(name);
    out.push({ name, tag: "队友" });
  }
  for (const [name, s] of Object.entries(sheets)) {
    if (!name || seen.has(name) || s?.relationState?.dead) continue;
    if (s?.relationState?.imprisoned) {
      seen.add(name);
      out.push({ name, tag: "在押" });
    }
  }
  return out;
}

/** 注入主线正文的同行队伍与增益 */
export function buildPartyBoard(partyMembers: string[], buffs: PartyBuff[]): string {
  const lines: string[] = [];
  if (partyMembers.length) {
    lines.push(`同行队友：${partyMembers.join("、")}。除非正文写出散伙、离队或出事，这些人正随你同行，可一起行动、遇事搭手。`);
  }
  if (buffs.length) {
    lines.push(`身上增益：${buffs.map((b) => b.label).join("、")}。`);
  }
  return lines.join("\n");
}
