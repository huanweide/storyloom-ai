/**
 * party.ts —— 「队伍 / 阵营」单一口径（2027-01-02 用户令）
 *
 * 用户原话：「组队就应该有一个显示——队伍——阵营就是跟随的人」。
 *
 * 根因不是缺一个假的「组队」按钮：本项目的真实数据里没有独立的队伍存档字段，
 * 也绝不为它凭空造一套、烧一次 LLM。玩家跟谁一伙、谁跟着他、谁跟他过不去，
 * 早已如实落在两处已下发的数据里：
 *   · presentNames —— 此刻在场的人（scene.present，最近正文出现过）
 *   · relations     —— 好感账 { level, reason }（亲疏绝对值即立场）
 *
 * 这里把这两处收拢成一份「队伍」视图：按关系亲疏把在场者分进三阵营，
 * 亲厚者＝同行跟随、疏远者＝对立、中间者＝立场未明。阈值沿用案头「人事」
 * 的 |level| >= 10，口径统一，不另立标准。纯函数、零 IO、零 LLM，可单测。
 */

/** 阵营判定阈值，与 page.tsx 案头「人事」的 |level| >= 10 一致 */
export const PARTY_THRESHOLD = 10;

export type Camp = "ally" | "neutral" | "hostile";

export interface PartyMember {
  name: string;
  /** 亲疏读数；无记录按 0 */
  level: number;
  /** 这条亲疏的来历，可能为空 */
  reason: string;
  camp: Camp;
}

export interface PartyView {
  /** 全体在场者，按 level 降序、同分保在场顺序 */
  members: PartyMember[];
  allies: PartyMember[];
  neutrals: PartyMember[];
  hostiles: PartyMember[];
  total: number;
}

export interface PartyInput {
  /** 已经过 deriveHerePeople 收敛的在场名单（不含玩家自己、已过人名闸门） */
  hereNames?: string[];
  relations?: Record<string, { level?: number; reason?: string } | null>;
}

export function classifyCamp(level: number): Camp {
  const n = Number.isFinite(level) ? level : 0;
  if (n >= PARTY_THRESHOLD) return "ally";
  if (n <= -PARTY_THRESHOLD) return "hostile";
  return "neutral";
}

function safeLevel(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function safeReason(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function deriveParty(input: PartyInput): PartyView {
  const here = Array.isArray(input.hereNames) ? input.hereNames : [];
  const rel = input.relations || {};

  // 保在场顺序、去重、去空白；level 降序用稳定排序（ES2019+ Array.sort 稳定）
  const seen = new Set<string>();
  const members: PartyMember[] = [];
  for (const raw of here) {
    const name = typeof raw === "string" ? raw.trim() : "";
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const entry = rel[name];
    const level = entry ? safeLevel(entry.level) : 0;
    const reason = entry ? safeReason(entry.reason) : "";
    members.push({ name, level, reason, camp: classifyCamp(level) });
  }
  members.sort((a, b) => b.level - a.level);

  return {
    members,
    allies: members.filter((m) => m.camp === "ally"),
    neutrals: members.filter((m) => m.camp === "neutral"),
    hostiles: members.filter((m) => m.camp === "hostile"),
    total: members.length,
  };
}
