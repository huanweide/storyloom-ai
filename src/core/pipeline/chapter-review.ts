/**
 * chapter-review.ts —— 证据化审稿（W13 · 2026-12-19，借鉴 InkOS 的 evidence-bound review）
 *
 * 审校模型给的问题必须挂一句原文引文（ReviewIssue.location 就是引用片段）。这里逐条核对：
 *   · verified：引文去掉引号/空白/标点后，能在本章正文里找到 → 这条意见站得住；
 *   · missing ：审校根本没给引文（或太短不足四字）→ 不据此修订；
 *   · stale   ：给了引文但正文里找不到 → 引文可能已随修订消失（过期发现），不据此修订。
 * 只做核对与标注，不改正文；passed 以「有没有核实过的 error」为准。
 */

import type { ChapterObservation, ObservationIssue, ObservationSeverity } from "./chapter-records";

export type EvidenceState = "verified" | "missing" | "stale";

export interface RawReviewIssue {
  type?: unknown;
  severity?: unknown;
  message?: unknown;
  description?: unknown;
  quote?: unknown;
  location?: unknown;
  suggestion?: unknown;
}

const QUOTE_WRAP = /^[「『"“”'‘’《》\s]+|[」』"“”'‘’《》\s]+$/g;

/** 去掉引号、空白与标点（中英），只留字词用于比对；避免模型引文里标点/换行不同就判对不上 */
export function normalizeEvidenceText(s: unknown): string {
  return String(s ?? "")
    .replace(/[\u201c\u201d\u2018\u2019「」『』"'《》]/g, "")
    .replace(/[\s，。！？；：、,.!?;:—…\-—·（）()【】\[\]]+/g, "")
    .toLowerCase();
}

/** 核对一句引文是否真的在正文里（返回 verified / missing / stale） */
export function verifyEvidenceQuote(quote: unknown, chapterText: string): { state: EvidenceState; quote: string } {
  const raw = typeof quote === "string" ? quote.trim() : "";
  // 模型常把引文包进引号，或在头尾加省略号——先剥掉再比对
  const cleaned = raw
    .replace(QUOTE_WRAP, "")
    .replace(/^(……|\.\.\.|…)+|(……|\.\.\.|…)+$/g, "")
    .trim();
  const q = normalizeEvidenceText(cleaned);
  if (!q || q.length < 4) return { state: "missing", quote: raw };
  const hay = normalizeEvidenceText(chapterText);
  return { state: hay.includes(q) ? "verified" : "stale", quote: raw };
}

function mapSeverity(raw: unknown): ObservationSeverity {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "critical" || s === "error" || s === "fatal") return "error";
  if (s === "major" || s === "warn" || s === "warning") return "warn";
  if (s === "minor" || s === "info") return "info";
  return "warn";
}

export function buildEvidenceBoundObservation(input: {
  chapterText: string;
  issues?: RawReviewIssue[];
  passed?: boolean;
}): ChapterObservation {
  const chapterText = String(input.chapterText ?? "");
  const issues: ObservationIssue[] = [];
  const seen = new Set<string>();
  const stats = { verified: 0, missing: 0, stale: 0 };

  for (const raw of input.issues || []) {
    const message = String(raw?.message ?? raw?.description ?? "").trim();
    if (!message) continue;
    const type = String(raw?.type ?? "logic").trim() || "logic";
    const severity = mapSeverity(raw?.severity);
    const quote = typeof raw?.quote === "string" ? raw.quote : typeof raw?.location === "string" ? raw.location : "";
    const check = verifyEvidenceQuote(quote, chapterText);
    const key = `${type}|${severity}|${message}|${check.quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    stats[check.state] += 1;
    const suggestion = typeof raw?.suggestion === "string" ? raw.suggestion.trim().slice(0, 300) : "";
    issues.push({
      type,
      severity,
      message,
      ...(check.quote ? { quote: check.quote.slice(0, 400) } : {}),
      evidenceVerified: check.state === "verified",
      evidenceState: check.state,
      ...(suggestion ? { suggestion } : {}),
    });
  }

  const verifiedError = issues.some((i) => i.severity === "error" && i.evidenceVerified !== false);
  const passed = input.passed === true ? true : !verifiedError;
  return { passed, issues, evidenceStats: stats };
}

/** 给界面/日志看的一句摘要：审了多少条、核实几条、几条过期 */
export function evidenceStatsLine(obs: Pick<ChapterObservation, "evidenceStats" | "issues">): string {
  const s = obs.evidenceStats ?? { verified: 0, missing: 0, stale: 0 };
  if (obs.issues.length === 0) return "审校没有提出问题";
  return `审校提出 ${obs.issues.length} 条：引文核实 ${s.verified} 条，无引文 ${s.missing} 条，引文已过期 ${s.stale} 条`;
}
