import { MANOR_CAST, MANOR_HOOKS, MANOR_OPENING } from "./manor-cast";
import type { LineRevisionPatch } from "./narrative/orchestrate";
import { nextPosition } from "./narrative/storyline";
import { NARRATIVE_CAPS, type NarrativeLedger, type SagaLineEvent, type SagaStoryline } from "./narrative/types";

export const MANOR_LINE_ID = "sl_npc_manor_tickets";

/** 工作台“AI 丰满本线”传空指令。只补未发生的可能性，不替玩家执行显隐或收束。 */
export function guardManorRevision(lineId: string, instruction: string, patch: LineRevisionPatch): LineRevisionPatch {
  if (lineId !== MANOR_LINE_ID || instruction.trim()) return patch;
  return { summary: patch.summary, beats: patch.beats };
}

export function manorRevisionInstruction(line: SagaStoryline, instruction: string): string {
  if (line.id !== MANOR_LINE_ID || instruction.trim() || line.visibility !== "hidden") return instruction;
  return [
    "围绕内宅私情秘闻（沈照棠与侍卫陆青偷情、家主裴砚庭蒙在鼓里），仅返回 summary 和 3–5 个候选 beats。保持既有暗线与史实，结局留白。",
    "时间以已有节点为准。每个候选都从一个不同的‘如果’开始，聚焦偷窥实证、勒索封口、霸占威胁、告知苦主等强张力走向。",
    "以下是各自最初的心愿，后来的见闻优先。未证实前别写成所有人都知道的事实。",
    ...MANOR_CAST.map((c) => `${c.name}：${c.goal}`),
  ].join("\n");
}

/** 仅在裴府已触发后写入服务端完整账本。玩家视图仍经 playerSafeLedger 过滤。 */
export function seedManorStory(ledger: NarrativeLedger, round: number, clues: string[] = []): NarrativeLedger {
  const lines = ledger.storylines;
  const existing = lines.find((line) => line.id === MANOR_LINE_ID);
  if (existing && existing.status !== "active") return ledger;
  if (!existing && lines.length >= NARRATIVE_CAPS.storylines) return ledger;

  const line: SagaStoryline = existing ?? {
    id: MANOR_LINE_ID,
    parentId: lines.find((s) => s.type === "main" && s.status === "active")?.id ?? null,
    title: "墙内私情 · 裴府秘闻",
    type: "side",
    visibility: "hidden",
    origin: "npc",
    status: "active",
    arcStage: "seed",
    priority: "normal",
    order: Math.max(0, ...lines.map((s) => s.order)) + 1,
    cast: MANOR_CAST.map((c) => c.name),
    description: MANOR_CAST.map((c) => `${c.name}（${c.role}，${c.age}岁）：${c.secret}`).join("\n"),
    hook: MANOR_HOOKS[0],
    sevenElements: {},
    events: [{
      id: "ev_manor_gate", kind: "EVENT", tag: "裴府门前", title: "偏窗传出女人压抑的喘息，值守侍卫陆青不在门房",
      content: MANOR_OPENING, position: 1, round, sourceRefs: [{ type: "manor", ref: "gate" }],
    }],
    createdRound: round,
    updatedRound: round,
  };

  // 编审只读非 CLUE 节点的标题。记录“听到这条消息”，避免把传言写成事实。
  const seen = new Set(line.events.map((e) => e.content));
  const added: SagaLineEvent[] = [];
  let position = nextPosition(line.events);
  for (const raw of clues.slice(-NARRATIVE_CAPS.eventsPerLine)) {
    const content = raw.trim().slice(0, 300);
    if (!content || seen.has(content)) continue;
    seen.add(content);
    const id = `ev_manor_${round}_${position}`;
    added.push({
      id, kind: "EVENT", tag: "裴府见闻", title: `得知：${content.slice(0, 117)}`, content,
      position: position++, round, sourceRefs: [{ type: "manor", ref: id }],
    });
  }
  if (existing && !added.length) return ledger;
  const updated = {
    ...line,
    events: [...line.events, ...added].slice(-NARRATIVE_CAPS.eventsPerLine),
    updatedRound: Math.max(line.updatedRound, round),
  };
  return {
    ...ledger,
    storylines: existing ? lines.map((s) => s === existing ? updated : s) : [...lines, updated],
    updatedRound: Math.max(ledger.updatedRound, round),
  };
}
