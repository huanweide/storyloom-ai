/**
 * 听雨楼 · 驻场的「自己的线」——接进原系统的故事线账本（叙事工作台的数据源）。
 *
 * 原系统里「一个人自己的线」真正怎么长（本次按源码对齐）：
 *   1. 角色卡要有 `live: true`（或世界 `allLive` 全开）—— shouldLive() 才让他过日子；
 *   2. 角色卡要有 `pursuit`（他手上在办的一件事）—— focusList 只收 `s.pursuit` 存在的人；
 *   3. 每轮引擎 advancePursuit 零模型推进；够格的人被 pickFocusCandidates 挑中，
 *      writeNpcChapter 用 LLM 写他这一章 → noteNpcChapter 追加进 `sl_npc_${name}` 的线。
 *   （brothel.ts 的 brothelSheetsSeed / ensureBrothelCast 已负责第 1、2 步。）
 *
 * 这里只做两件事：
 *   · ensureBrothelNpcLines：给八位驻场各开一条「自己的线」的起点（id 沿用 `sl_npc_${name}`，
 *     这样引擎的 noteNpcChapter 会自然把他们的章节接进同一条线）；
 *   · appendBrothelWorldEvents：世界推演（world/tick）新成真、点到驻场名字的事，记进那个人的线。
 *
 * 口径：这类线是**暗线**（visibility:"hidden"，origin:"npc"，type:"side"）——
 * 只出现在故事线工作台的「暗线 · 仅上帝视角可见」分组里，不写进玩家故事书、不提前剧透。
 * 起点节点只写「某人在某处当差、日子照旧」，不把心事当已发生的事；走向交给推演。
 */
import { BROTHEL_CAST_DETAILS, BROTHEL_PEOPLE, zoneDefOf } from "./brothel";
import { noteNpcChapter } from "./narrative/storyline";
import type { NarrativeLedger, SagaLineEvent, SagaStoryline } from "./narrative/types";

/** 听雨楼驻场的线 id —— 与 noteNpcChapter 的 `sl_npc_${name}` 同一口径，不能改前缀。 */
export function brothelLineId(name: string): string {
  return `sl_npc_${String(name || "").trim()}`;
}

/** 与 noteNpcChapter 新建暗线时的命名一致。 */
export function brothelLineTitle(name: string): string {
  return `${String(name || "").trim()}的变局`;
}

export function isBrothelCastMember(name: string): boolean {
  return BROTHEL_PEOPLE.some((p) => p.name === String(name || "").trim());
}

export interface EnsureBrothelLinesResult<T extends NarrativeLedger = NarrativeLedger> {
  ledger: T;
  /** 这次新开线的驻场名 */
  added: string[];
  /** 既有线中本次被纠偏（改回暗线 / 标题对齐）的驻场名 */
  updated: string[];
}

export function ensureBrothelNpcLines<T extends NarrativeLedger>(
  ledger: T,
  opts: { round: number },
): EnsureBrothelLinesResult<T> {
  const storylines: SagaStoryline[] = Array.isArray(ledger?.storylines) ? [...ledger.storylines] : [];
  const round = Math.max(1, Math.round(Number(opts?.round) || 1));
  let order = storylines.reduce((m, s) => Math.max(m, Number(s.order) || 0), 0);
  const added: string[] = [];
  const updated: string[] = [];

  for (const p of BROTHEL_PEOPLE) {
    const id = brothelLineId(p.name);
    const idx = storylines.findIndex((s) => s.id === id);
    if (idx >= 0) {
      // 老存档：上一版开的线可能是「明线 / 旧标题」。只纠偏带听雨楼种子节点的线，不动别人的线。
      const cur = storylines[idx];
      const isBrothelSeed = Array.isArray(cur.events) && cur.events.some((e) => String(e?.id || "").startsWith("ev_brothel_"));
      if (isBrothelSeed && (cur.visibility !== "hidden" || cur.title !== brothelLineTitle(p.name))) {
        storylines[idx] = { ...cur, visibility: "hidden", title: brothelLineTitle(p.name) };
        updated.push(p.name);
      }
      continue;
    }
    const det = BROTHEL_CAST_DETAILS[p.name];
    const zoneName = zoneDefOf(p.room).name;
    const want = det?.core?.want || p.motif;
    const fear = det?.core?.fear || "有些旧事不愿再被人翻出来";
    const toward = det?.core?.toward || "";
    const seedEvent: SagaLineEvent = {
      id: `ev_brothel_${round}_${p.name}_seed`,
      kind: "EVENT",
      tag: "听雨楼",
      title: `${p.name}在听雨楼`,
      content: `${p.name}（${p.role}）常在${zoneName}当差，${det?.mood || "照常"}。${p.motif}。这一段日子看着寻常，可心里那点没说出口的想头，没谁问过。`,
      position: 1,
      role: "advance",
      round,
      sourceRefs: [{ type: "brothel", ref: `${id}:seed` }],
    };
    storylines.push({
      id,
      type: "side",
      title: brothelLineTitle(p.name),
      description: `${p.name}（${p.role}）在听雨楼过自己的日子，${p.motif}。${toward ? `待人接物：${toward}。` : ""}这条线只在她/他自己的日子里往前走，主角未必知道。`,
      hook: want,
      status: "active",
      order: ++order,
      sevenElements: {
        desire: want,
        fear,
        ...(toward ? { toward } : {}),
      },
      events: [seedEvent],
      createdRound: round,
      updatedRound: round,
      // 暗线：只给故事线工作台的「暗线 · 仅上帝视角可见」分组看，不进玩家故事书
      visibility: "hidden",
      origin: "npc",
      priority: "normal",
      arcStage: "seed",
      cast: [p.name],
      lastTouchedStoryTime: `第${round}轮`,
    });
    added.push(p.name);
  }

  if (!added.length && !updated.length) return { ledger, added: [], updated: [] };
  return {
    ledger: {
      ...ledger,
      storylines,
      updatedRound: Math.max(Number(ledger.updatedRound) || 0, round),
    },
    added,
    updated,
  };
}

/**
 * 世界推演（world/tick）新成真的事，点到哪位驻场的名字，就记进他/她自己的线。
 * 没点到名字的新事不硬塞（不是每件事都跟楼里人有关）。
 */
export function appendBrothelWorldEvents<T extends NarrativeLedger>(
  ledger: T,
  freshEvents: Array<{ id?: string; text?: string; place?: string; tick?: number }> | null | undefined,
  opts: { round: number },
): { ledger: T; appended: number } {
  const round = Math.max(1, Math.round(Number(opts?.round) || 1));
  const ens = ensureBrothelNpcLines(ledger, { round });
  let storylines = ens.ledger.storylines;
  let appended = 0;
  for (const e of freshEvents || []) {
    const text = String(e?.text || "").trim();
    if (!text) continue;
    const who = BROTHEL_PEOPLE.find((p) => text.includes(p.name));
    if (!who) continue;
    const where = String(e?.place || "").trim();
    const r = noteNpcChapter(
      storylines,
      {
        name: who.name,
        title: `世界推演 · ${text.slice(0, 18)}`,
        text: where ? `【${where}】${text}` : text,
        round,
        allowCreate: false,
      },
      round,
    );
    if (r.added) {
      storylines = r.storylines;
      appended += 1;
    }
  }
  if (!ens.added.length && !ens.updated.length && !appended) return { ledger, appended: 0 };
  return {
    ledger: { ...ens.ledger, storylines, updatedRound: Math.max(Number(ens.ledger.updatedRound) || 0, round) },
    appended,
  };
}
