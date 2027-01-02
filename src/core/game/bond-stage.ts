/**
 * 关系进阶 · 修罗场（v3.39.0）
 *
 * 好感不再只是「好友/不是好友」：它从已有的关系链（links.bond）与来往经历（npcEvents）里算出来，
 * 分六阶——仇敌 / 冷淡 / 相识 / 相熟 / 知交 / 誓约。两个人以上的深交会自然生出修罗场：
 * 不是全员吃醋，只有真的在意主角的那几个人，才会对「她把谁都当自己人」有反应。
 *
 * 纯函数，零依赖，可单测。
 */

import type { ContactLink } from "./world-contacts";
import type { NpcEvent } from "./world-memory";

export type BondStage = "enemy" | "cold" | "acquaintance" | "familiar" | "close" | "vow";

export const BOND_STAGE_ORDER: BondStage[] = ["enemy", "cold", "acquaintance", "familiar", "close", "vow"];

export const BOND_STAGE_LABEL: Record<BondStage, string> = {
  enemy: "仇敌",
  cold: "冷淡",
  acquaintance: "相识",
  familiar: "相熟",
  close: "知交",
  vow: "道侣 / 生死之交",
};

const BOND_BASE: Partial<Record<string, number>> = {
  spouse: 16,
  lover: 12,
  sworn: 12,
  kin: 6,
  master: 5,
  disciple: 5,
  peer: 3,
  friend: 2,
  ally: 4,
  rival: -4,
  enemy: -9,
  acquaintance: 0,
};

function bondBase(bond?: string): number {
  return BOND_BASE[String(bond || "")] ?? 0;
}

/** 两个名字之间的事件加分（只算 notable 与明确的类型）。 */
export function eventBondScore(events: NpcEvent[] | undefined, a: string, b: string): number {
  let score = 0;
  for (const e of events || []) {
    if (!e || !Array.isArray(e.who) || !e.who.includes(a) || !e.who.includes(b)) continue;
    score += bondDelta(e);
  }
  return score;
}

function bondDelta(e: NpcEvent): number {
    switch (e.kind) {
      case "betray": return -7;
      case "fight": return -3;
      case "severe_wound": return -6;
      case "promise_broken": return -4;
      case "help": return 3;
      case "promise_kept": return 3;
      case "gift": return 2;
      case "trade": return 1;
      case "talk": return e.weight === "notable" ? 2 : 1;
      case "meet": return 1;
      default: return 0;
    }
}

export function stageOfScore(score: number): BondStage {
  if (score <= -6) return "enemy";
  if (score < 0) return "cold";
  if (score < 3) return "acquaintance";
  if (score < 7) return "familiar";
  if (score < 12) return "close";
  return "vow";
}

export interface RelationshipRow {
  name: string;
  score: number;
  stage: BondStage;
  bond?: string;
}

/** 主角与每个人的关系阶。 */
export function playerRelationships(input: {
  includeUnlinked?: boolean;
  playerName: string;
  links?: ContactLink[];
  events?: NpcEvent[];
}): RelationshipRow[] {
  const me = String(input.playerName || "").trim();
  if (!me) return [];
  const rows = new Map<string, RelationshipRow>();
  for (const k of input.links || []) {
    if (!k) continue;
    if (k.a !== me && k.b !== me) continue;
    const other = k.a === me ? k.b : k.a;
    if (!other) continue;
    const cur = rows.get(other) || { name: other, score: 0, stage: "acquaintance" as BondStage };
    cur.score += bondBase(k.bond);
    if (k.bond) cur.bond = k.bond;
    rows.set(other, cur);
  }
  // 一次扫描所有相关事件。同一事件里重复的人名只计一次。
  for (const e of input.events || []) {
    if (!Array.isArray(e?.who) || !e.who.includes(me)) continue;
    const delta = bondDelta(e);
    if (!delta) continue;
    for (const other of new Set(e.who)) {
      if (!other || other === me) continue;
      let row = rows.get(other);
      if (!row && input.includeUnlinked) {
        row = {name:other,score:0,stage:"acquaintance"};
        rows.set(other,row);
      }
      if (row) row.score += delta;
    }
  }
  for (const r of rows.values()) r.stage = stageOfScore(r.score);
  return Array.from(rows.values()).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** 修罗场：真正在意主角的人（知交及以上）不止一位时，会有人把不快摆到明面上。 */
export function jealousyOf(rows: RelationshipRow[]): string[] {
  const close = rows.filter((r) => r.stage === "close" || r.stage === "vow");
  if (close.length < 2) return [];
  const vows = close.filter((r) => r.stage === "vow");
  const lines: string[] = [];
  if (vows.length >= 2) {
    lines.push(`${vows.map((r) => r.name).join("、")}都已把你放在心尖上（${vows.map((r) => `${r.name}：${BOND_STAGE_LABEL[r.stage]}`).join("、")}）——你当面偏宠谁、护谁、应了谁，另一个人会看在眼里：吃醋、试探、冷战，甚至先动手。`);
  } else if (vows.length === 1) {
    lines.push(`${vows[0].name}与${close.filter((r) => r.stage !== "vow").map((r) => r.name).join("、")}都在意你（${vows[0].name}已到道侣/生死之交）。你与旁人过分亲近时，${vows[0].name}不会毫无反应。`);
  } else {
    lines.push(`${close.map((r) => r.name).join("、")}都与你交情不浅——你偏帮谁、轻慢谁，会有人不快。`);
  }
  lines.push("但注意：只有这几个人会这样。不是全世界都围着你转——其他人各有各的日子。");
  return lines;
}

export function buildBondStageContext(input: {
  playerName: string;
  links?: ContactLink[];
  events?: NpcEvent[];
}): string {
  const rows = playerRelationships(input).filter((r) => r.stage !== "acquaintance");
  if (!rows.length) return "";
  const lines: string[] = ["## 关系阶与修罗场（从来往里算出来的，不是设定标签）"];
  for (const r of rows.slice(0, 8)) {
    lines.push(`- ${r.name}：${BOND_STAGE_LABEL[r.stage]}（${r.score > 0 ? "+" : ""}${r.score}）`);
  }
  const je = jealousyOf(playerRelationships(input));
  if (je.length) {
    lines.push("", "### 修罗场");
    lines.push(...je);
  }
  return lines.join("\n");
}
