/**
 * unified-grudge.ts —— 听雨楼恩怨簿 × 因果账 × 幕后台统一账本（包 3）
 *
 * 消除「听雨楼静室恩怨簿」与「纪事·心事 因果账/幕后台」的双账分裂：
 *   - 单一真源派生成统一条目列表（sourceKind: "karma" | "hatred" | "plot"）；
 *   - 严格遵守冰山铁律：未露风声、玩家不知情的暗谋绝不泄密。
 */

import { deriveKarmaLedger, KARMA_KIND_LABEL, KARMA_STATUS_LABEL, type KarmaInput } from "./karma-ledger";
import type { NpcPlot } from "./world-plots";

export interface HatredRowInput {
  name: string;
  hatred: number;
  reasons?: Array<{ round: number; delta: number; reason: string }>;
}

export interface UnifiedGrudgeEntry {
  id: string;
  sourceKind: "karma" | "hatred" | "plot";
  categoryLabel: string;
  statusLabel: string;
  counterparty: string;
  title: string;
  detail: string;
  round: number;
  severity: 1 | 2 | 3;
}

export function buildUnifiedGrudgeLedger(input: {
  playerName: string;
  promises?: KarmaInput["promises"];
  events?: KarmaInput["events"];
  socialLog?: KarmaInput["socialLog"];
  links?: KarmaInput["links"];
  hatredRows?: readonly HatredRowInput[];
  plots?: readonly NpcPlot[];
}): UnifiedGrudgeEntry[] {
  const out: UnifiedGrudgeEntry[] = [];
  const seen = new Set<string>();

  // 1) 因果账（约定 / 人情 / 欠债 / 仇怨 / 背叛）
  const karma = deriveKarmaLedger({
    promises: input.promises,
    events: input.events,
    socialLog: input.socialLog,
    links: input.links,
  });
  for (const e of karma) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const counterparty = e.from === input.playerName ? e.to : e.from;
    out.push({
      id: e.id,
      sourceKind: "karma",
      categoryLabel: KARMA_KIND_LABEL[e.kind] || e.kind,
      statusLabel: KARMA_STATUS_LABEL[e.status] || e.status,
      counterparty,
      title: `${e.from} → ${e.to}：${e.what}`,
      detail: e.what,
      round: e.round,
      severity: e.weight,
    });
  }

  // 2) 听雨楼恩怨仇恨
  for (const row of input.hatredRows || []) {
    if (!row || !row.name || row.hatred <= 0) continue;
    const id = `hatred:${row.name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const latest = row.reasons?.at(-1);
    out.push({
      id,
      sourceKind: "hatred",
      categoryLabel: "旧怨",
      statusLabel: row.hatred >= 70 ? "伺机报复" : row.hatred >= 35 ? "积怨难消" : "心有芥蒂",
      counterparty: row.name,
      title: `${row.name} · ${latest?.reason || "心存嫌隙"}`,
      detail: latest?.reason || "积怨未解",
      round: latest?.round || 0,
      severity: row.hatred >= 70 ? 3 : row.hatred >= 35 ? 2 : 1,
    });
  }

  // 3) 幕后台暗流 —— 冰山铁律：仅收已有风声（note 非空且已逼近/快收网）的条目，绝不泄密暗夜阴谋
  for (const p of input.plots || []) {
    if (!p || p.status === "done" || p.status === "abandoned") continue;
    const exposed = p.status === "closing_in" && Boolean(p.note?.trim());
    if (!exposed) continue;
    const id = `plot:${p.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      sourceKind: "plot",
      categoryLabel: "暗流",
      statusLabel: "风声已露",
      counterparty: p.owner,
      title: `${p.owner}：${p.goal}`,
      detail: p.note || p.goal,
      round: p.lastRound,
      severity: 3,
    });
  }

  return out.sort((a, b) => b.severity - a.severity || b.round - a.round).slice(0, 80);
}
