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
import { appendEvent, normalizeNpcEvents, type NpcEvent } from "./world-memory";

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

// ─────────────────────────────────────────────────────────────────────────────
// 模糊旧闻：接进原系统的 NPC 经历簿（ext.npcEvents → buildMemoryBlock → world/chat prompt）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 八位驻场各自记不真切的旧事：全是碎片、说不清来龙去脉，不写年份、不写真相、不写到底是谁。
 * 每开一局（session）按 session id 从各人池里抽一条；只有本人知道（knownBy 只有本人），
 * 玩家不知道、别的 NPC 也不知道——这就是原系统的信息差。
 * 他们被问起时「有一定知道，但给不给、给几分」全看当时的 LLM 推演；每次开局抽到的不同。
 */
export const BROTHEL_HAZY_MEMORIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  九娘: [
    "听雨楼这块地，先前好像不是做这行的。旧灯牌背面刻过一个字，像“听”又不全像；那年的雪下得很大，别的记不清了。",
    "刚接这楼那年，有人半夜从前门丢下一只旧木匣就走了。匣子里是什么，我记不真了，只记得匣角有一道新磕的痕。",
  ],
  小满: [
    "进楼之前的事我记不太清了，就记得有人塞给我半块桂花糕，还说“进去就别回头”。那人的脸我怎么想也想不起来。",
    "后巷墙根底下有一块松动的砖，我总觉得里头藏过什么东西；掏出来看过没有，又记不真了。",
  ],
  云姑: [
    "早年教坊里有个不肯留名的人，教过我半支曲子，说剩下的半支“等你自己想明白了再来拿”。后来那人去了哪儿，我记不得了。",
    "我箱底压着一本少了封皮的旧谱，头一页的指法像是我的，又像是别人替我先写好的。",
  ],
  白蘅: [
    "有一年花牌好像挂错了名字，我上去唱了一半就被叫停。是谁在底下笑着拍了手？我像记得，又像没有这个人。",
    "我总觉得见过一幅画，画上的人跟我很像，画边题过一行字。我只记得末尾像是个“痴”字，是不是也难说。",
  ],
  钱算子: [
    "旧账里缺过一笔，数目不大，来路却怎么也对不上。我只记得那笔银子上头，好像沾过一点桂花油的旧香。",
    "从前有个常来对账的客人，后来忽然不来了。他最后一回来的样子我记不太真，只记得他把算盘珠子拨得很响。",
  ],
  柳眠: [
    "我原来好像不叫这个名字。入楼登记那一页被水洇过，我的姓糊了。是不是有人故意泼的水，我说不上来。",
    "我攒的银子总像少了一点。每回都当是自己数错了；有没有人来动过，我是真不记得了。",
  ],
  谢折枝: [
    "从前有个客人教我沏过一回茶，说水要“留三分不滚”。那人后来再没来过；他姓什么，我脑子里是空的。",
    "茶席后头那扇屏风，原来好像画着什么东西，后来换掉了。我偶尔还觉得那上头有人影，大概是记岔了。",
  ],
  铁牛: [
    "头一年守夜，后巷好像不止我一个人。我喊了一声，那影子就没了。到底是人还是我看花了眼，说不清。",
    "我左胳膊上这道旧疤，旁人都说是刀砍的。可我怎么觉着像是自己撞在门环上的？年头太久，记混了。",
  ],
});

function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 这一局里某位驻场抽到的那条模糊旧闻（按 sessionSeed 稳定抽取；不同局抽到的不同）。 */
export function hazyMemoryOf(name: string, sessionSeed: string): string {
  const key = String(name || "").trim();
  const pool = BROTHEL_HAZY_MEMORIES[key];
  if (!pool || !pool.length) return "";
  const h = hashText(`${String(sessionSeed || "default")}#${key}`);
  return pool[h % pool.length];
}

/**
 * 把模糊旧闻灌进原系统的 NPC 经历簿（ext.npcEvents）：
 *   · kind: "rumor"（私下听来 / 隐约记得）、weight: "notable"（够格进对话记忆块）、source: "legacy"（旧底子）
 *   · who / knownBy 都只有本人 → 只有他（她）自己在 world/chat 的【他最近经历过的】里读得到
 *   · appendEvent 按内容 id 去重 → 同一局重复调用幂等；不同 sessionSeed 抽到不同片段 → 每次开局不一样
 * 事件 round 固定为 1（开局前就有的旧事），所以同一局里无论第几轮打开听雨楼补的 id 都相同、不会重复。
 */
export function seedBrothelHazyMemories(
  events: NpcEvent[] | null | undefined,
  opts: { sessionSeed: string; round?: number },
): { events: NpcEvent[]; added: number } {
  const cur = normalizeNpcEvents(events);
  let next: NpcEvent[] = cur;
  const before = next.length;
  for (const p of BROTHEL_PEOPLE) {
    const line = hazyMemoryOf(p.name, String(opts?.sessionSeed || ""));
    if (!line) continue;
    next = appendEvent(next, {
      line: `${p.name}隐约记得一些旧事：${line}`,
      kind: "rumor",
      who: [p.name],
      knownBy: [p.name],
      round: 1,
      weight: "notable",
      source: "legacy",
    });
  }
  return { events: next, added: next.length - before };
}
