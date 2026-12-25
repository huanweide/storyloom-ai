/**
 * 听雨楼 · 驻场的「自己的线」——接进原系统的故事线账本（叙事工作台的数据源）。
 *
 * 斯瑞的口径：「其他 NPC 有自己的、可能无限随机剧情线，LLM 驱动，只是显示在任务线工作台；
 * 之后可以在下方自己推演，找相关 NPC 询问」。
 *
 * 原系统早就有「他过日子长出来的暗线」：narrative/storyline.ts 的 noteNpcChapter()
 * 会把 NPC 自己那一章追加进 id = `sl_npc_${name}` 的线（origin:"npc"），主引擎的 NPC 自主回合
 * （game-engine 的 [npc-turn] 章）已经在写；只是它对没有线的 NPC 不自动新建（allowCreate:false）。
 *
 * 这里只做两件小事，不改原规则：
 *   1. ensureBrothelNpcLines：给听雨楼八位驻场各开一条自己的线（id 沿用 `sl_npc_${name}`，
 *      之后引擎的 noteNpcChapter 会自然把他们的章节接进同一条线 → 越走越长）。
 *   2. appendBrothelWorldEvents：世界推演（world/tick）新成真的事里，点到驻场名字的，
 *      记到那个人的线上；世界动，他们的线也跟着长。
 *
 * 线是 side + origin "npc" + visibility "open"（工作台里看得见；不是给玩家派任务）。
 */
import { BROTHEL_CAST_DETAILS, BROTHEL_PEOPLE, zoneDefOf } from "./brothel";
import { noteNpcChapter } from "./narrative/storyline";
import type { NarrativeLedger, SagaLineEvent, SagaStoryline } from "./narrative/types";

/** 听雨楼驻场的线 id —— 与 noteNpcChapter 的 `sl_npc_${name}` 同一口径，不能改前缀。 */
export function brothelLineId(name: string): string {
  return `sl_npc_${String(name || "").trim()}`;
}

export function isBrothelCastMember(name: string): boolean {
  return BROTHEL_PEOPLE.some((p) => p.name === String(name || "").trim());
}

export interface EnsureBrothelLinesResult<T extends NarrativeLedger = NarrativeLedger> {
  ledger: T;
  /** 这次新开线的驻场名（空 = 八条都在，什么都没改） */
  added: string[];
}

export function ensureBrothelNpcLines<T extends NarrativeLedger>(
  ledger: T,
  opts: { round: number },
): EnsureBrothelLinesResult<T> {
  const storylines = Array.isArray(ledger?.storylines) ? ledger.storylines : [];
  const round = Math.max(1, Math.round(Number(opts?.round) || 1));
  const have = new Set(storylines.map((s) => s.id));
  let order = storylines.reduce((m, s) => Math.max(m, Number(s.order) || 0), 0);
  const fresh: SagaStoryline[] = [];
  const added: string[] = [];

  for (const p of BROTHEL_PEOPLE) {
    const id = brothelLineId(p.name);
    if (have.has(id)) continue;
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
      content: `${p.name}（${p.role}）常在${zoneName}。心里想的是：${want}；怕的是：${fear}。旁人只当这是楼里的寻常日子，没人细问过。`,
      position: 1,
      role: "advance",
      round,
      sourceRefs: [{ type: "brothel", ref: `${id}:seed` }],
    };
    fresh.push({
      id,
      type: "side",
      title: `${p.name} · 自己的线`,
      description: `${p.name}（${p.role}）在听雨楼过自己的日子：${want}。这条线会随她/他每一章自己走下去，主角未必知道。`,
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
      visibility: "open",
      origin: "npc",
      priority: "normal",
      arcStage: "seed",
      cast: [p.name],
      lastTouchedStoryTime: `第${round}轮`,
    });
    have.add(id);
    added.push(p.name);
  }

  if (!added.length) return { ledger, added: [] };
  return {
    ledger: {
      ...ledger,
      storylines: [...storylines, ...fresh],
      updatedRound: Math.max(Number(ledger.updatedRound) || 0, round),
    },
    added,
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
  if (!ens.added.length && !appended) return { ledger, appended: 0 };
  return {
    ledger: { ...ledger, ...ens.ledger, storylines, updatedRound: Math.max(Number(ens.ledger.updatedRound) || 0, round) },
    appended,
  };
}
