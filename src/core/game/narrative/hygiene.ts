/**
 * 故事线 · 防烂尾体检 / 无损合并 / 候选升格（纯函数，零 LLM、零 IO）
 *
 * 解决斯瑞截图里的四大痛点：
 *   1. 同人分裂：明线「墨渊」+ 暗线「墨渊那条路」→ 识别并一键合并（迁移全部事件/线索/伏笔）
 *   2. 路人暗线：「路人那条路」「当铺老头那条路」「矮胖少年那条路」→ 标出建议归档
 *   3. 地点伪支线：「云桥」「药泉」「外院」「柳记药铺」「揽月殿」→ 标出建议归档
 *   4. 空线 / 久未推进停滞线：0 事空线建议清理；活跃但停滞 ≥5 章提醒推进或休眠
 */
import { AUTO_MAIN_ID, createLine, nextPosition } from "./storyline";
import type { NarrativeLedger, SagaCommitment, SagaLineEvent, SagaStoryline } from "./types";

export type HygieneIssueKind =
  | "duplicate_npc"
  | "passerby_hidden"
  | "place_noise"
  | "empty_line"
  | "stalled";

export interface HygieneSuggestion {
  id: string;
  kind: HygieneIssueKind;
  lineId: string;
  lineTitle: string;
  /** 建议动作：merge=合并到 targetId，archive=归档(abandoned)，delete=移除空线，dormant=设为休眠 */
  suggestedAction: "merge" | "archive" | "delete" | "dormant";
  targetLineId?: string;
  targetLineTitle?: string;
  reason: string;
}

const PASSERBY_RE = /(?:路人|少年|老头|老者|老翁|老汉|弟子|姑娘|妇人|婆子|小二|掌柜|管事|送药人|脚夫|汉子|侍女|丫鬟|乞丐|衙役|兵丁|小厮|店家|摊主|伙计)/;
// 仅用明确不会误伤人名的建筑/场景后缀（移除容易撞人名的「渊/林/山/风/月」单字）
const PLACE_SUFFIX_RE = /(?:大殿|偏殿|正殿|月殿|药铺|当铺|书铺|杂货铺|药泉|冷泉|温泉|外院|内院|庭院|别院|后院|云桥|石桥|木桥|断桥|长街|西街|东街|小巷|陋巷|坊市|暗牢|石室|静室|神宫|地宫|柴房|丹房|书房)$/;

/** 去掉「那条路 / 这条路」尾缀得到核心名 */
export function coreLineName(title: string): string {
  return String(title || "").trim().replace(/(?:那条路|这条路|暗线|支线)$/g, "").trim();
}

/** 扫描账本，产出可预览、可勾选、零破坏的体检建议清单 */
export function auditStorylines(
  ledger: NarrativeLedger,
  opts?: { currentChapterIndex?: number; coreNames?: ReadonlySet<string>; characterNames?: ReadonlySet<string>; placeTitles?: ReadonlySet<string> },
): HygieneSuggestion[] {
  const lines = (ledger?.storylines || []).filter((s) => s.status === "active");
  const curChap = Number.isFinite(opts?.currentChapterIndex) ? Math.max(0, Math.trunc(opts!.currentChapterIndex!)) : 0;
  const out: HygieneSuggestion[] = [];
  const seenIds = new Set<string>();
  const handledLineIds = new Set<string>();

  const push = (it: HygieneSuggestion) => {
    if (seenIds.has(it.id)) return;
    seenIds.add(it.id);
    out.push(it);
  };

  // 1. 同人/同名分裂线（优先找明线作为目标，暗线并进明线）
  const byCore = new Map<string, SagaStoryline[]>();
  for (const s of lines) {
    if (s.id === AUTO_MAIN_ID || s.type === "main") continue;
    const key = coreLineName(s.title);
    if (key.length < 2) continue;
    const arr = byCore.get(key) || [];
    arr.push(s);
    byCore.set(key, arr);
  }
  for (const [key, group] of byCore) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => {
      const visA = a.visibility === "hidden" ? 1 : 0;
      const visB = b.visibility === "hidden" ? 1 : 0;
      if (visA !== visB) return visA - visB;
      return b.events.length - a.events.length;
    });
    const target = sorted[0];
    for (const dup of sorted.slice(1)) {
      handledLineIds.add(dup.id);
      push({
        id: `dup_${dup.id}_${target.id}`,
        kind: "duplicate_npc",
        lineId: dup.id,
        lineTitle: dup.title,
        suggestedAction: "merge",
        targetLineId: target.id,
        targetLineTitle: target.title,
        reason: `与「${target.title}」同指「${key}」，合并后保留全部事件与伏笔`,
      });
    }
  }

  for (const s of lines) {
    if (s.id === AUTO_MAIN_ID || s.type === "main") continue;
    if (handledLineIds.has(s.id)) continue;
    const realCount = (s.events || []).filter((e) => e.kind !== "CLUE").length;
    const clueCount = (s.events || []).filter((e) => e.kind === "CLUE").length;
    const hasCommit = (ledger.commitments || []).some((c) => c.lineId === s.id && c.status !== "fulfilled" && c.status !== "voided");

    // 2. 0 事空线（且无伏笔无钩子）
    if (realCount === 0 && clueCount === 0 && !hasCommit && !s.hook?.trim()) {
      push({
        id: `empty_${s.id}`,
        kind: "empty_line",
        lineId: s.id,
        lineTitle: s.title,
        suggestedAction: "delete",
        reason: "0 条事件、无线索、无未收伏笔，属于空壳线",
      });
      continue;
    }

    // 3. 纯地点伪支线（角色卡里明确存在的真人物，绝不误判为地点！）
    const isKnownChar = opts?.characterNames?.has(s.title) || opts?.coreNames?.has(s.title);
    const isPlace = !isKnownChar && (
      opts?.placeTitles?.has(s.title) ||
      (s.origin === "auto" && PLACE_SUFFIX_RE.test(s.title) && !s.title.includes("那条路"))
    );
    if (isPlace) {
      push({
        id: `place_${s.id}`,
        kind: "place_noise",
        lineId: s.id,
        lineTitle: s.title,
        suggestedAction: "archive",
        reason: "这是地点/场景而非剧情弧，建议归档（历史记录仍保留）",
      });
      continue;
    }

    // 4. 路人暗线
    const core = coreLineName(s.title);
    const isPasserby =
      s.visibility === "hidden" &&
      s.origin === "npc" &&
      PASSERBY_RE.test(core) &&
      !opts?.coreNames?.has(core);
    if (isPasserby) {
      push({
        id: `pass_${s.id}`,
        kind: "passerby_hidden",
        lineId: s.id,
        lineTitle: s.title,
        suggestedAction: "archive",
        reason: `疑似路人/泛称 NPC 暗线（${realCount} 条记录），建议归档回角色卡记忆`,
      });
      continue;
    }

    // 5. 久未推进停滞线（活跃且未休眠，停滞 ≥5 章）
    if (s.priority !== "dormant" && curChap > 0 && s.lastAdvancedChapter !== undefined) {
      const gap = curChap - s.lastAdvancedChapter;
      if (gap >= 5) {
        push({
          id: `stall_${s.id}`,
          kind: "stalled",
          lineId: s.id,
          lineTitle: s.title,
          suggestedAction: "dormant",
          reason: `已停滞 ${gap} 章未推进，可设为休眠或置顶提醒 LLM 回响`,
        });
      }
    }
  }

  return out;
}

/** 无损合并 source → target：事件去重按时间轴重排、cast/hook/beats 合并、绑定伏笔迁移 */
export function mergeStorylines(
  storylines: SagaStoryline[],
  commitments: SagaCommitment[],
  sourceId: string,
  targetId: string,
  round: number,
): { storylines: SagaStoryline[]; commitments: SagaCommitment[]; merged: boolean } {
  if (!sourceId || !targetId || sourceId === targetId) {
    return { storylines, commitments, merged: false };
  }
  const src = storylines.find((s) => s.id === sourceId);
  const dst = storylines.find((s) => s.id === targetId);
  if (!src || !dst) return { storylines, commitments, merged: false };

  const seenEv = new Set(dst.events.map((e) => `${e.round}|${e.title}|${e.content.slice(0, 30)}`));
  const combined: SagaLineEvent[] = [...dst.events];
  let pos = nextPosition(combined);
  for (const ev of src.events) {
    const key = `${ev.round}|${ev.title}|${ev.content.slice(0, 30)}`;
    if (seenEv.has(key)) continue;
    seenEv.add(key);
    combined.push({ ...ev, position: pos++ });
  }
  combined.sort((a, b) => a.round - b.round || a.position - b.position);
  const normalizedEvents = combined.map((e, i) => ({ ...e, position: i + 1 }));
  const mergedCast = Array.from(new Set([...(dst.cast || []), ...(src.cast || [])])).slice(0, 8);
  const mergedBeats = [...(dst.beats || []), ...(src.beats || [])].slice(0, 6);
  const nextDst: SagaStoryline = {
    ...dst,
    events: normalizedEvents,
    ...(mergedCast.length ? { cast: mergedCast } : {}),
    ...(mergedBeats.length ? { beats: mergedBeats } : {}),
    ...(!dst.hook && src.hook ? { hook: src.hook } : {}),
    updatedRound: Math.max(dst.updatedRound, src.updatedRound, round),
  };
  const nextLines = storylines
    .filter((s) => s.id !== sourceId)
    .map((s) => (s.id === targetId ? nextDst : s));
  const nextCommits = commitments.map((c) => (c.lineId === sourceId ? { ...c, lineId: targetId } : c));
  return { storylines: nextLines, commitments: nextCommits, merged: true };
}

export interface HygieneOp {
  action: "merge" | "archive" | "delete" | "dormant";
  lineId: string;
  targetLineId?: string;
}

/** 批量应用玩家勾选后的体检操作（绝不静默删数据，只按传入 ops 执行） */
export function applyHygieneOps(
  ledger: NarrativeLedger,
  ops: HygieneOp[],
  round: number,
): { ledger: NarrativeLedger; applied: number } {
  let storylines = [...(ledger.storylines || [])];
  let commitments = [...(ledger.commitments || [])];
  let applied = 0;

  for (const op of ops || []) {
    if (!op?.lineId || op.lineId === AUTO_MAIN_ID) continue;
    if (op.action === "merge" && op.targetLineId) {
      const m = mergeStorylines(storylines, commitments, op.lineId, op.targetLineId, round);
      if (m.merged) {
        storylines = m.storylines;
        commitments = m.commitments;
        applied += 1;
      }
    } else if (op.action === "archive") {
      if (storylines.some((s) => s.id === op.lineId)) {
        storylines = storylines.map((s) => (s.id === op.lineId ? { ...s, status: "abandoned" as const, updatedRound: round } : s));
        applied += 1;
      }
    } else if (op.action === "dormant") {
      if (storylines.some((s) => s.id === op.lineId)) {
        storylines = storylines.map((s) => (s.id === op.lineId ? { ...s, priority: "dormant" as const, updatedRound: round } : s));
        applied += 1;
      }
    } else if (op.action === "delete") {
      const before = storylines.length;
      storylines = storylines.filter((s) => s.id !== op.lineId);
      if (storylines.length < before) {
        commitments = commitments.map((c) => (c.lineId === op.lineId ? { ...c, lineId: undefined } : c));
        applied += 1;
      }
    }
  }

  return {
    ledger: { ...ledger, storylines, commitments, updatedRound: Math.max(ledger.updatedRound, round) },
    applied,
  };
}

/** 把一条待审候选线正式升格为故事线（或并入已有线） */
export function promoteCandidate(
  ledger: NarrativeLedger,
  candidateId: string,
  round: number,
  opts?: { visibility?: "open" | "hidden" },
): { ledger: NarrativeLedger; created: SagaStoryline | null } {
  const list = ledger.candidates || [];
  const cand = list.find((c) => c.id === candidateId);
  if (!cand) return { ledger, created: null };
  const res = createLine(
    ledger.storylines || [],
    {
      title: cand.title,
      type: "side",
      description: cand.reason,
      parentId: AUTO_MAIN_ID,
      visibility: opts?.visibility || cand.visibility || "open",
      origin: "player",
      cast: cand.cast,
    },
    round,
  );
  const created = res.line ? { ...res.line, hook: cand.reason.slice(0, 120), arcStage: "seed" as const } : null;
  const storylines = created ? res.storylines.map((s) => (s.id === created.id ? created : s)) : res.storylines;
  return {
    ledger: {
      ...ledger,
      storylines,
      candidates: list.filter((c) => c.id !== candidateId),
      updatedRound: Math.max(ledger.updatedRound, round),
    },
    created,
  };
}
