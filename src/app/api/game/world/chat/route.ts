import {privateOathVoice} from "@/core/game/oath-opinion";
import {MASK_CHANNEL} from "@/core/game/market-mask";
import { canWhisper, voicePrompt,knowsVoice } from "@/core/game/companions";
import { canStandHere, companionVoice, linkedVoice } from "@/core/game/boon-presence";
/**
 * /api/game/world/chat —— 实时聊天（一说话就回复，回复由模型现写）
 *
 * 用户定调（2026-11-17 深夜，原话）：
 *   「本身就是一个聊天，微信的，你搞那么多没必要，跟谁都是聊天，
 *     而且实时聊天生成，聊天不停止，除非有一方不想回复了。
 *     发了就都要回复，你这里直接没了」
 *
 * 上一版的三个错，逐条改掉：
 *   ① **「谈完就锁窗」**——错。聊天不会因为"这件事说清了"就关门。现在发一句就接着聊；
 *   ② **「发了要等下一轮，还可能不回」**——错。现在发出去当场生成回复（流式吐字）；
 *   ③ **回复是模板拼的**（"你说的我记一半"）——错。现在由模型按人设现写。
 *
 * 只保留一条"可以不回"：模型判定这个人此刻不该回（有危险/有图谋/不想留话柄），
 * 或者调用方带了 `silent: true`。不回也要给一句理由，不许静默吞掉。
 *
 * 这一层不写正文、不改世界状态：聊天就是聊天。
 *
 * P1（2026-11-23）加了「尾巴记录」：同一个调用在台词之后输出
 * `<<DELTA>>{"mood":…,"toward":…,"promise":…,"share":…,"mention":…}`。
 * 三件事必须同时成立，否则就是假分量：
 *   ① **玩家看不见**——流式阶段就切掉（`createDeltaStripper`）；
 *   ② **只改主观态**——心情/好感/约定/经历/听闻，身份修为生死物品一律不在通道里；
 *   ③ **落地即可观测**——应下的事进约定账（会到期核验），讲过的遭遇进经历流（下次能提起）。
 * 解析失败按"没有增量"处理：抽取不许影响聊天。
 */

import { disclose, readIntel } from "@/core/game/world-intelligence";
import { beginTidingsChat, finishTidingsChat } from "@/core/game/tidings-chat";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { cleanCaptiveHistory,cleanCaptiveSpeech,displayCaptiveThread } from "@/core/game/captive-speech";
import { captiveRecall } from "@/core/game/captive";
import { sendCaptiveMessage } from "@/core/game/captive-talk-service";
import { bumpSagaRelations } from "@/core/game/character-relation";
import { hatredPrompt } from "@/core/game/world-hatred";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { classifyError } from "@/lib/api-error";
import { parseExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { normalizeThreads, repairDmPeers, openThread, pushOutgoing, appendNpcReply, advanceThreads, speakingAvailability, type RemoteThread } from "@/core/game/world-inbox";
import { pickGroupResponders, groupMemosByNpc, memoFromDelta, mergeMemos, type ChatMemo } from "@/core/game/world-chat";
import { personalRecall } from "@/core/game/offscreen-memory";
import { characterAddresses } from "@/core/game/character-address";
import { appendEvent, buildMemoryBlock } from "@/core/game/world-memory";
import { pactContext } from "@/core/game/pact-ledger";
import { applyNpcMessages } from "@/core/game/world-relay";
import { normalizeWorldSettings } from "@/core/game/npc-line";
import { expireOffers, normalizeOffers, offersWith, type PendingOffer } from "@/core/game/world-offer";
import { normalizeRumors, type ItemRumor } from "@/core/game/world-rumor";
import type { GameItem } from "@/core/game/types";
import { buildChatVoiceBlock, deriveCoreFallback } from "@/core/game/role-voice";
import {
  normalizeBrothelState as normalizeBrothelTalkState,
  peopleInRoom as brothelPeopleInRoom,
} from "@/core/game/brothel";
import { bodyState, bodyPrompt, visibleBodyPrompt } from "@/core/game/body-state";
import { attireOfSheetGendered, buildAttireContext, gagBlocksChat, gagOf } from "@/core/game/attire";
import { canChat, type ContactLink } from "@/core/game/world-contacts";
import { BOND_LABEL, detectBond, friendList } from "@/core/game/world-social";
import { selectKnownEvents, normalizeWorldEvents } from "@/core/game/world-events";
import {
  activeHeat, activeMood, applyChatDelta, buildDeltaExtractPrompt, buildDeltaInstruction, createDeltaStripper,
  normalizeMoods, parseChatDelta, parseDeltaObject,
  type MoodState,
} from "@/core/game/chat-delta";
import {
  checkPromises, describePromise, normalizePromises, promisesWith, renderPromisesForPrompt,
  type ChatPromise,
} from "@/core/game/world-promise";
import {
  cardsFromHeard, normalizeHeard, renderHeardForPrompt,
  type HeardEntry,
} from "@/core/game/world-heard";
import { createLLMClient, getEffectiveConfig, completeText } from "@/core/llm/game-client";
import { loadScene } from "@/lib/game-scene";
// v3.38.0 相识账（认识只认来往与证据）+ 传音 · 个人短期记忆（谈长了才落成事件）
import {
  deriveAcquaintanceEdges, isAcquainted, mergeAcquaintanceEdges, normalizeAcquaintances,
} from "@/core/game/world-acquaintance";
import {
  advanceChatMemory, normalizeChatMemory, renderChatMemoryForPrompt, type ChatMemoryItem,
} from "@/core/game/world-chat-memory";
import { biographyToPromptText } from "@/core/game/biography";
import { normalizeConsequenceState, type ConsequenceState } from "@/core/game/consequence-state";
import { recordPromiseBreach } from "@/core/game/contract-ledger";
import { formatLookForSelfPrompt } from "@/core/game/appearance-profile";
import { applyFixedAppearanceBaseline } from "@/core/game/npc-appearance-baseline";
import { buildNpcSchedulePrompt, queryNpcDetachState } from "@/core/game/npc-schedule";
import { normalizeClock } from "@/core/game/world-clock";

function stableSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

interface Body {
  sessionId?: string;
  /** 跟谁说话 */
  with?: string;
  text?: string;
  /** 群聊时给群名（默认沿用会话里的名字） */
  group?: string;
  /** 强制不回（玩家自己触发"他这会儿不方便"），仍会给理由 */
  silent?: boolean;
}

interface Sheet {
  battleCaptive?: {holder:string;id:string};
  role?: string;
  title?: string;
  age?: string;
  appearance?: string;
  personality?: string;
  speech?: string;
  /** 三行人格锚（2026-11-23）：决定"他是不是他本人" */
  core?: { want?: string; fear?: string; toward?: string };
  /** 长期记忆：他自己的第一人称自述 */
  memory?: string;
  background?: string;
  abilities?: string[];
  status?: { mood?: string; location?: string; relationNote?: string };
  relationNote?: string;
}

/** 人设 → 统一 VoicePersona（说话方式 speech 走统一提示词，不再各写一套） */
function asPersona(name: string, sheet: Sheet | undefined) {
  return sheet
    ? { name, role: sheet.role, title: sheet.title, age: sheet.age,
        personality: sheet.personality, speech: sheet.speech, background: sheet.background,
        abilities: sheet.abilities, mood: sheet.status?.mood,
        core: sheet.core }
    : undefined;
}

export async function POST(req: NextRequest) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "请求体不是 JSON" }), { status: 400 });
  }

  const sessionId = (body.sessionId || "").trim();
  const peer = (body.with || "").trim();
  const text = (body.text || "").trim();
  if (!sessionId) return json({ ok: false, error: "缺少 sessionId" }, 400);
  if (!peer) return json({ ok: false, error: "要指定跟谁说话" }, 400);
  if (!text) return json({ ok: false, error: "说点什么再发" }, 400);

  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, sagaId: true, projectId: true, currentRound: true, extensions: true,
      saga: { select: { playAsName: true, characterSheets: true, relations: true, sourceSnapshot: true, worldSettings: true } },
    },
  });
  if (!session) return json({ ok: false, error: "找不到这个会话" }, 404);

  // v3.45.0 v2：口塞会封锁传音/说话（hard/sealed 直接拦截，soft 由叙事层降级）
  const selfName0 = session.saga?.playAsName?.trim() || "你";
  const meSheet0 = ((session.saga?.characterSheets || {}) as Record<string, any>)[selfName0] as Record<string, any> | undefined;
  const selfGag = gagOf(attireOfSheetGendered(meSheet0));
  const selfBody = bodyState(meSheet0);
  const chatBlockReason = selfBody.unconscious ? "你尚未醒来。" : gagBlocksChat(selfGag);
  if (chatBlockReason) return json({ ok: false, error: chatBlockReason }, 403);
  if (selfBody.speech === "blocked" || (selfBody.speech === "muffled" && !/^[唔呜嗯啊哼…？！。，!?\s]+$/.test(text))) {
    return json({ok:false,error:"此刻说不出完整的话。"},403);
  }

  const ext = parseExtensions(session.extensions);
  const infoFissionOn = normalizeWorldSettings((session.saga as any)?.worldSettings).infoFission;
  const customVoice = ext.voicePrompt || "";
  const links = (ext.links || []) as ContactLink[];
  const threads = repairDmPeers(normalizeThreads(ext.threads), session.saga?.playAsName?.trim() || "你");
  const me = session.saga?.playAsName?.trim() || "你";
  const sheets = (session.saga?.characterSheets && typeof session.saga.characterSheets === "object")
    ? (session.saga.characterSheets as Record<string, Sheet>)
    : {};
  const round = session.currentRound || 0;
  if (meSheet0?.battleCaptive) return json({ok:false,error:"此刻无法向外传音。"},403);
  if (sheets[peer]?.battleCaptive && !threads.some(t=>t.kind==="group"&&t.with===peer)) {
    try {
      const {reply,notes,thread,fallback,promises}=await sendCaptiveMessage(sessionId,me,peer,text);
      const frames=[
        {type:"token",from:peer,content:reply},
        {type:"done",persisted:true,fallback,thread:{...thread,messages:thread.messages.slice(-12)},
          delta:{notes,rejected:[],newCards:[],got:[],offers:[],promises:promises.map(p=>({...p,line:describePromise(p)}))}}
      ];
      return new Response(frames.map(f=>"data: "+JSON.stringify(f)+"\n\n").join(""),{
        headers:{"Content-Type":"text/event-stream","Cache-Control":"no-cache"}
      });
    } catch(error) {
      if(error instanceof StateWriteError)return json({ok:false,error:error.message},error.status);
      return json({ok:false,error:"传音未能送达。"},409);
    }
  }
  const seed = stableSeed(session.id);
  const place = ext.places?.current || "";
  // P1 三层状态：心情（会过期）/ 约定（会到期）/ 听闻录（谁提过谁）
  const moodList = normalizeMoods(ext.moods as MoodState[] | undefined);
  const promiseList = normalizePromises(ext.promises as ChatPromise[] | undefined);
  const heardList = normalizeHeard(ext.heard as HeardEntry[] | undefined);

  // 通道 + 最近正文并行取（2026-11-26：聊天此前完全不读正文，NPC 记不住刚发生的事，
  // "跟正文不是一个人"的根因）。两件事互不依赖，一起发省一轮往返。
  const [sceneRes, recentRows] = await Promise.all([
    loadScene(sessionId).catch(() => ({ scene: { present: [] as string[] } } as any)),
    prisma.gameState.findMany({
      where: { sessionId },
      orderBy: { round: "desc" },
      take: 3,
      select: { round: true, narrative: true, items: true },
    }).catch(() => [] as Array<{ round: number; narrative: string }>),
  ]);
  /**
   * 相识账（v3.38.0）：旧实现把 characterSheets 全部名字 + 他处已知 + 地图上的人
   * 都当成「相识」——全天下都认识主角、都能给主角传音。现在只认证据：
   * 开局快照写明的背景关系、这一拍在跟前（scene.present）、真说过话的传音线程、
   * 同过事的当事人、打过交道的名帖/流水，以及存档里的底账。听闻/名册/别处名单不算。
   */
  /**
   * 听雨楼在楼（v3.105.1）：主角此刻在楼内某一区，这一区的驻场人就在跟前——
   * 同处一室即算「见过」，也就能当面说话（不再是没见过、传不了音）。
   * 只认 brothel.entered 时所在区的驻场人；离楼后不再算。
   */
  function peopleHere(present: string[], snapshot: Pick<GameExtensions, "brothel">) {
    const names = new Set(present.map((n) => String(n || "").trim()).filter(Boolean));
    const brothelHere = normalizeBrothelTalkState(snapshot.brothel);
    if (brothelHere?.entered) {
      for (const bp of brothelPeopleInRoom(brothelHere.room)) {
        if (bp.name) names.add(bp.name);
      }
    }
    return [...names];
  }
  const presentNames = peopleHere(sceneRes?.scene?.present || [], ext);
  const spirit=(sheets[peer] as Record<string,any>)?.companion;
  if(spirit && (!knowsVoice(sheets[peer],me) || !(canWhisper(sheets[peer],me) || spirit.shownTo?.includes(me) || (spirit.embodied && presentNames.includes(peer))))) {
    return json({ok:false,error:"此刻无法直接传音。"},403);
  }
  const coLocated = presentNames.includes(peer) && canStandHere(sheets[peer],sceneRes?.scene?.place || "");
  const requestAcqEdges = mergeAcquaintanceEdges(
    normalizeAcquaintances(ext.acquaintances),
    deriveAcquaintanceEdges({
      playerName: me,
      round,
      present: presentNames,
      threads,
      events: ext.npcEvents,
      socialLog: ext.socialLog,
      links: ext.links,
      setup: session.saga?.sourceSnapshot,
    })
  );
  /**
   * 他"亲眼所见"的最近正文：玩家刚经历的事，他也在场就该记得。
   * 只取最近 3 轮、截到 1100 字——聊天是即时对话，不是把整章塞进去。
   */
  const recentNarrative = (recentRows || [])
    .slice()
    .reverse()
    .map((r: any) => String(r.narrative || ""))
    .filter((line: string) => line && line.includes(peer))
    .join("\n")
    .slice(-1100);
  // 先认出这是私聊还是群（群名 = 线程的 with，以 kind 判，不靠名字猜）
  const groupThread = threads.find((t) => t.kind === "group" && t.with === peer);
  const isGroup = !!groupThread;

  /**
   * 不在身边 → 寄信（2026-11-26 用户："不在身边就只能邮寄信件，需要判定是否收到，
   * 需要一定回合后才能回复，默认邮寄信件"）。
   * 此前是直接 409「递不出去」，等于把"人不在"变成"功能坏了"。
   * 现在：信照样收下、落进往来账（status=awaiting），回复要等后续回合由往来推进生成。
   * 群聊不适用——群是玩家亲手开的阵盘，成员开群时已逐个验过传音。
   */
  let needLetter = false;
  let letterReason = "";
  if (isGroup) {
    // 群的门：玩家必须在群里。群是玩家亲手开的阵盘，成员已于开群时逐个验过传音。
    if (!(groupThread!.members || []).includes(me)) {
      return json({ ok: false, error: `你不在「${peer}」这个群里` }, 403);
    }
  }
  // 非群聊的通道判定放在下面（要读上一封信的回合，判断"这封能不能收到回信"）。

  // 先落玩家这句（刷新也不丢），再流式生成回复
  const ownDm = (t: RemoteThread) => t.kind === "dm" && t.with === peer
    && t.members.includes(me) && t.members.includes(peer) && t.members.length === 2;
  const existing = isGroup
    ? groupThread
    : (threads.find((t) => ownDm(t) && t.status !== "closed") || threads.find(ownDm));
  const base = existing || openThread({
    kind: "dm", with: peer, from: me, members: [me, peer],
    topic: text.slice(0, 14), intent: "chat", round, seed: seed + stableSeed(me),
  });
  /**
   * 不在身边时的往返节奏（2026-11-26）：
   *   · 距上一封信不足 2 回合 → 这封继续走驿站（不生成回复）
   *   · 已隔 2 回合以上 → 上一封已经送到，这一封可以"收到他的回信"（正常生成）
   * 否则远距离聊天会变成永远单向——玩家发十封，一封都不回。
   */
  let letterArrives = false;
  if (!isGroup && !spirit) {
    // v3.38.0 传音认识论：只认「真见过、真来往」的人——名册上有名字、听人提起、他处列出，都不算相识。
    // 认识即可传音（不必先递帖/互加）；他回不回、理不理，由模型按他的性子与立场决定。
    if (!isAcquainted(requestAcqEdges, me, peer)) {
      return json(
        {
          ok: false,
          error: `你与${peer}并不相识——没见过、没共处过、也没有往来的人，传不了音。先在故事里真的遇见他吧。`,
        },
        403
      );
    }
  }

  let withMine = pushOutgoing(base, { text, round, from: me, seed, by: "player" });
  let nextThreads = existing
    ? threads.map((t) => (t.id === existing.id ? withMine : t))
    : [...threads, withMine].slice(-40);
  // 寄信：这封信先躺着（awaiting），等回合推进时他才会收到并回
  if (needLetter) {
    nextThreads = nextThreads.map((t) => (t.id === withMine.id ? { ...t, status: "awaiting" as const } : t));
  }

  /**
   * 落库（并发安全）。`mutate` 在**最新快照**上执行，用来追加经历/心情/约定/听闻。
   *
   * 写前重读的理由（2026-11-21 系统解剖的真 bug）：等模型的 5–30 秒里，
   * 正文推进可能已经写下 worldEvents / sim / attempts。用请求进来那份 ext 整份写回会静默吞掉。
   */
  let tidingsTurn: ReturnType<typeof beginTidingsChat>;
  let spokenReply = "";
  const persist = async (
    list: typeof nextThreads,
    mutate?: (latest: {
      events: NonNullable<GameExtensions["npcEvents"]>;
      moods: MoodState[];
      promises: ChatPromise[];
      heard: HeardEntry[];
      chatMemos: ChatMemo[];
      offers: PendingOffer[];
      itemRumors: ItemRumor[];
      socialLog: NonNullable<GameExtensions["socialLog"]>;
      acquaintances: NonNullable<GameExtensions["acquaintances"]>;
      chatMemory: ChatMemoryItem[];
      consequences: ConsequenceState;
    }) => Partial<GameExtensions>,
    toward?: Record<string, number>,
  ) => {
    // 模型等待不占锁。每次发话、收话分别在会话队列重读，再由 stateWriter 用 mergeExtensions 合并。
    await stateWriter.updateSession(sessionId, async ({ ext: latest, round: now }) => {
      const fresh = repairDmPeers(normalizeThreads(latest.threads), me);
      const prior = fresh.find(t => t.id === withMine.id);
      if (prior && (isGroup ? prior.kind !== "group" || !prior.members.includes(me) : !ownDm(prior))) {
        throw new Error("当前会话成员已变化。");
      }
      let current = prior || withMine;
      if (!mutate) {
        if (prior) current = pushOutgoing(prior, { text, round, from: me, seed, by: "player" });
        withMine = current;
      } else {
        // 即使另一段对话已经写回，也只追加本次新生成的几句。
        const answered = list.find(t => t.id === withMine.id);
        const replies = answered?.messages.slice(withMine.messages.length) || [];
        for (const from of new Set(replies.map(m => m.from))) {
          current = appendNpcReply(current, {
            from, round, seed: seed + from.length, texts: replies.filter(m => m.from === from).map(m => m.text),
          });
        }
      }
      nextThreads = prior ? fresh.map(t => t.id === current.id ? current : t) : [...fresh, current].slice(-40);
      const patch: Partial<GameExtensions> = mutate
        ? mutate({
          events: latest.npcEvents || [],
          moods: normalizeMoods(latest.moods as MoodState[] | undefined),
          promises: normalizePromises(latest.promises as ChatPromise[] | undefined),
          heard: normalizeHeard(latest.heard as HeardEntry[] | undefined),
          chatMemos: latest.chatMemos || [],
          offers: normalizeOffers(latest.offers),
          itemRumors: normalizeRumors(latest.itemRumors),
          socialLog: latest.socialLog || [],
          acquaintances: latest.acquaintances || [],
          chatMemory: normalizeChatMemory(latest.chatMemory),
          consequences: normalizeConsequenceState((latest as any).consequences),
          })
        : {};
      if (!mutate) {
        // 玩家一发出就记账，沉默、断流和中途关窗不会丢掉这句话。
        const memory=advanceChatMemory({memory:latest.chatMemory,events:latest.npcEvents,threads:[current],round:now,seed});
        patch.chatMemory=memory.memory;
        patch.npcEvents=memory.events;
      }
      const changes = { patch: { threads: nextThreads, ...patch } };
      if (!session.sagaId) return changes;
      // 离席只中止当面传话。群聊、远程回复也能结算真实好感。
      const canSpeak = !isGroup && !needLetter && selfGag === "none" && coLocated && now === round && !bodyState(sheets[peer]).unconscious
        && (latest.places?.current || "") === place && (!mutate || !!(tidingsTurn?.key && spokenReply));
      const sceneNow = canSpeak ? (mutate ? await loadScene(sessionId).catch(() => null) : sceneRes) : null;
      const here = sceneNow ? peopleHere(sceneNow.scene.present, latest) : [];
      const withRelations = !!toward && Object.values(toward).some(Boolean);
      if (!here.includes(peer) && !withRelations) return changes;
      let nextRelations: unknown;
      return { ...changes, withSheets: {
        sagaId: session.sagaId,
        ...(withRelations && { updateRelations: () => nextRelations }),
        settle(freshSheets: Record<string, any>, relations?: unknown) {
          let saveSheets = false;
          if (withRelations && toward) {
            const result = bumpSagaRelations({
              me, sheets: freshSheets, links: latest.links, events: latest.npcEvents, sagaRelations: relations,
            }, toward);
            for (const { name } of result.applied) freshSheets[name] = result.sheets[name];
            nextRelations = result.next;
            saveSheets = result.changed;
          }
          if (!here.includes(peer)) return { saveSheets };
          const state = { ext: latest, me, sheets: freshSheets, round: now };
          const messages: Partial<GameExtensions> = {};
          if (!mutate) {
            const line = withMine.messages.at(-1)?.text || "";
            tidingsTurn = beginTidingsChat(state, peer, here, line);
            if (tidingsTurn && latest.tidings) messages.tidings = latest.tidings;
            // 旧情报只记曾向谁透露。新线索一律由真实转述入簿。
            if (latest.worldIntel) messages.worldIntel = disclose(readIntel(latest.worldIntel), line, peer);
          } else if (tidingsTurn && finishTidingsChat(state, tidingsTurn, spokenReply)) {
            messages.tidings = latest.tidings;
            messages.worldIntel = latest.worldIntel;
          }
          return { patch: messages, saveSheets };
        },
      } };
    });
  };
  await persist(nextThreads);

  /**
   * 寄信到此为止：不再往下走模型生成。
   * 用一个 SSE 事件告诉前端"信寄出去了、大约几回合到"，
   * 前端据此显示一条驿站提示，而不是干等一段永远不会来的流。
   */
  if (needLetter) {
    const arriveRound = round + 2;
    const payload = `data: ${JSON.stringify({
      type: "letter",
      arriveRound,
      reason: letterReason,
      notice: `信已寄出。约第 ${arriveRound} 回合送到他手上。`,
    })}\n\n`;
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(payload));
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" } }
    );
  }

  // ── 生成回复 ────────────────────────────────────────────────────────────
  const relRaw = (session.saga?.relations && typeof session.saga.relations === "object")
    ? (session.saga.relations as Record<string, { level?: number; reason?: string }>)
    : {};
  // 群聊挑最多 2 人回（被@优先，否则确定性轮转）；只要在群里且非本人即可接话，不再被未互加 links 阻断
  const responders = (isGroup
    ? pickGroupResponders({
        candidates: (base.members || []).filter((n) => n && n !== me),
        me, text, seed,
      })
    : [peer]).filter(name => {
      const state = bodyState(sheets[name]);
      return !sheets[name]?.battleCaptive && !state.unconscious && state.speech === "clear";
    });

  // 对每个回话者的系统提示（信息差按人算——群里各知道各的）
  function spokenText(line: string) {
    return tidingsTurn && tidingsTurn.voice !== me && me !== "你"
      ? line.replaceAll(me, tidingsTurn.voice) : line;
  }
  const knownNames = characterAddresses(sheets as Record<string, any>);
  function systemFor(speaker: string): string {
    const ownHistory = personalRecall(ext.offscreenScenes, speaker, knownNames);
    const level = Number(relRaw[speaker]?.level ?? 0);
    const bond = detectBond(sheets[speaker]?.relationNote || sheets[speaker]?.status?.relationNote || relRaw[speaker]?.reason);
    const link = links.find((l) => (l.a === me && l.b === speaker) || (l.a === speaker && l.b === me));
    let factsBlock = "";
    try {
      const events = normalizeWorldEvents(ext.worldEvents);
      const known = selectKnownEvents(
        events,
        { name: speaker, place: sheets[speaker]?.status?.location || "", acquaintances: [] },
        { atRound: round, maxItems: 6, budgetChars: 600 }
      );
      if (known.length) factsBlock = known.map((k) => `· ${k.event.text}`).join("\n");
    } catch {
      factsBlock = "";
    }
    const setting = isGroup
      ? `在群聊「${peer}」里`
      : coLocated
        ? "当面说话"
        : letterArrives
          // 远距离：他刚拆开两回合前寄到的信，这封是回信
          ? "他隔了两回合才收到你寄来的信，现在正在写回信（信件往来，不是即时传音）"
          : "即时消息（传音）";
    const others = isGroup ? `群里还有：${(base.members || []).filter((n) => n !== speaker && n !== me).join("、") || "没别人"}。` : "";
    // 三行人格锚：玩家写了就用玩家的；没写就用规则兜底（零成本，且 fear 一律留空不编）
    const rawPersona = asPersona(speaker, sheets[speaker]);
    const hasHandwrittenCore = !!(
      rawPersona?.core &&
      (rawPersona.core.want || rawPersona.core.fear || rawPersona.core.toward)
    );
    const withCore = rawPersona && !hasHandwrittenCore
      ? { ...rawPersona, core: deriveCoreFallback({ name: speaker, role: sheets[speaker]?.role, relation: level }) }
      : rawPersona;
    // 心情：引擎态优先于人物卡手写的那句（手写是设定，引擎态是"刚才聊出来的"）
    const moodNow = activeMood(moodList, speaker, round);
    const heatNow = activeHeat(moodList, speaker, round);
    const persona = withCore && moodNow ? { ...withCore, mood: moodNow } : withCore;
    // v3.37.0：不熟、或有旧怨的人也能给你传音——回不回、给不给好脸色，由你自己定。
    const attitudePrompt = heatNow <= 0 && !link
      ? "你与对方未必熟络，甚至可能心里有旧怨：不必有问必答、不必给好脸色——可以冷淡敷衍、可以压根不理（在尾巴里写 silent 并给一句简短理由），也可以记恨、出言不逊或存着日后算账的心思。别替自己找'先认识一下'之类的台阶。"
      : "";
    const angerPrompt = heatNow > 0
      ? `你此刻气极了（怒气 ${heatNow}/10）${heatNow >= 8 ? "——回复惜字如金，不超过两句，或直接输出 <<DELTA>>{\"mood\":\"冷漠\",\"toward\":-3,\"silent\":true} 冷处理不回。" : "——语气带着火气，别轻易陪笑。"}`
      : "";
    // 三层记忆（2026-11-23）：长期记忆全带 + 经历流三档筛（≤400 字）。
    // 这是"是他本人"和"token 可控"的统一解——不是全塞，是按这段对话筛。
    const memBlock = buildMemoryBlock({
      events: ext.npcEvents?.map(e=>e.kind==="talk"?{...e,line:cleanCaptiveHistory(e.line)}:e),
      longTerm: biographyToPromptText((sheets[speaker] as { biography?: unknown } | undefined)?.biography, 3) || sheets[speaker]?.memory,
      name: speaker,
      viewer: me,
      present: isGroup ? (base.members || []) : [me, peer],
      round,
    });
    // P1：还没了的事 + 他跟你提过的人。两块都短，但是"他记得"的证据。
    const rawPromiseBlock = renderPromisesForPrompt({
      promises: promiseList, speaker, viewer: me, round, limit: 3,
    });
    const pactBlock = pactContext(ext.pacts, speaker).slice(-600);
    const promiseBlock = rawPromiseBlock
      ? `${rawPromiseBlock}\n（提示：以上只是你们之前聊过或应下的事，并非必须照办的死命令——请结合眼下局势与你的人设语感，自行决定还提不提、照不照办、改口还是干脆觉得早没必要提；若明确取消或改口，可用 resolve_promise 更新。）`
      : "";
    const heardBlock = renderHeardForPrompt({ heard: heardList, speaker, limit: 4 });
    /**
     * 「你和他谈过什么」（2026-11-26 修静默失效）：chatMemos 一直在写，
     * 但从未进过任何提示词——他上一次答应你的事、你们谈成/谈崩过什么，全忘了。
     * 只带这个人自己的、最近 4 条，短且准。
     */
    const memoBlock = (() => {
      const mine = groupMemosByNpc(ext.chatMemos || [])[speaker] || [];
      if (!mine.length) return "";
      return `你和他之前谈过这些（你自己记得，可以主动提起，但别背书）：\n${
        mine.slice(0, 4).map((m) => `· 第${m.round}轮：${m.fact}`).join("\n")
      }`;
    })();
    /**
     * 传音 · 个人短期记忆（v3.38.0）：他最近在传音里自己说过、听过的话。
     * 只是零碎的只言片语，不算已经发生的大事；谈长了才落进「经历」（见 world-chat-memory）。
     */
    const shortMemoryBlock = renderChatMemoryForPrompt(ext.chatMemory, speaker, {
      with: isGroup ? peer : me,
      limit: 6,
    });
    // v3.47.0：衣着要进对话推演——至少说话人自己此刻穿没穿要当真；当面/群聊时在场的人也要带进去
    // 发言者只知道自己的完整身体状态。群聊、异地和蒙眼均不能透视别人的衣物。
    const speakerSheet = sheets[speaker];
    const own = bodyState(speakerSheet);
    const attireBlock = buildAttireContext({present:[{ name:speaker, attire:attireOfSheetGendered(speakerSheet) }]});
    const observed = !isGroup && coLocated && !own.blind && !own.unconscious
      ? visibleBodyPrompt(meSheet0,me) : "";
    const speakerSheetRaw = applyFixedAppearanceBaseline(speaker, (sheets[speaker] || {}) as Record<string, any>);
    const lookBlock = formatLookForSelfPrompt(speakerSheetRaw);
    const schedulePrompt = (() => {
      try {
        const trialRaw = (ext as Record<string, any>).justice?.litigation?.trial;
        const onDutyNames: string[] = [];
        const watchPatrol = (ext as Record<string, any>).townVisit?.watch?.patrol;
        if (Array.isArray(watchPatrol)) onDutyNames.push(...watchPatrol);
        const detach = queryNpcDetachState({
          name: speaker,
          scene: place.includes("公堂") ? "court" : place.includes("听雨楼") ? "rain" : "town",
          clock: normalizeClock(ext.clock),
          trial: trialRaw && typeof trialRaw === "object" ? {
            status: trialRaw.status,
            judge: trialRaw.judge,
            plaintiff: trialRaw.plaintiff?.name,
            defendant: trialRaw.defendant?.name,
            witnesses: Array.isArray(trialRaw.witnesses) ? trialRaw.witnesses.map((w: any) => w?.name).filter(Boolean) : [],
          } : null,
          onDutyNames,
        });
        return buildNpcSchedulePrompt(speaker, detach);
      } catch {
        return "";
      }
    })();
    const prompt = [
      `你在扮演「${speaker}」，正在跟${me}用${setting}的方式聊天。${others}`,
      voicePrompt(sheets,speaker),
      MASK_CHANNEL,privateOathVoice(sheets,speaker,me),
      captiveRecall(sheets[speaker]),
      ...(spirit && !linkedVoice(sheets[speaker],me)?["对方只知道你与宿主的公开联系。不可泄露宿主私语，投影只可说话，不能触物。"]:[]),
      ...(linkedVoice(sheets[speaker],me) ? [companionVoice(sheets[speaker],me),
        "传音可以提醒、商议和回顾。奖励只在主线实际交付，勿在聊天中宣告到账。"] : []),
      ...(lookBlock ? [`【你的容貌服饰与背景（必须保持一致）】\n${lookBlock}`] : []),
      ...(schedulePrompt ? [schedulePrompt] : []),
      ...(attireBlock && !linkedVoice(sheets[speaker],me) ? [attireBlock] : []),
      // v3.45.0 v2：自己(玩家主角)嘴里有口塞时，说话被降级——模型要把「我方来话」处理为闷响
      bodyPrompt(speakerSheet,speaker),
      observed,
      ...(selfBody.speech === "muffled" ? ["收到的只是含混声音，不能凭空听出具体语句或推知原因。"] : []),
      hatredPrompt(sheets[speaker]||{}),
      buildChatVoiceBlock({ persona, customVoicePrompt: customVoice }),
      `你们的关系：${bond ? BOND_LABEL[bond] : "相识"}${level ? `，好感 ${level}` : ""}${
        link?.status === "accepted" ? "，已经互通传音" : ""
      }`,
      "直接回对方刚说的话。熟人照平常的称呼，短问可以短答。只提自己确实知道的细节，之前允过的事要记得，做不到就直说。别复述问题、报幕、总结局势、解释心情或生硬地反问。不用凑字数，不编新消息。",
      ...(memBlock ? [memBlock] : []),
      // 最近正文（2026-11-26）：他刚和你一起经历过的事。没有这块，他会问"什么账房"
      // 这种刚在正文里演过的东西——聊天需要承接现场见闻。
      ...(!isGroup && coLocated && !tidingsTurn && recentNarrative
        ? [`你们最近一起经历的事（正文，你是当事人之一；引用时按你自己的见闻说，不要复述全文）：\n${recentNarrative}`]
        : []),
      ...(factsBlock ? [`你知道这些事（可以引用，不必全说）：\n${factsBlock}`] : []),
      ...(promiseBlock ? [promiseBlock] : []),
      ...(pactBlock ? [pactBlock] : []),
      ...(heardBlock ? [heardBlock] : []),
      ...(memoBlock ? [memoBlock] : []),
      ...(shortMemoryBlock ? [shortMemoryBlock] : []),
      ...(ownHistory.length ? [
        "只有你记得的私事。只作你本人应答的底色。旁人不知道，想过不等于做过。不主动复述或向群里交底；对方追问也可否认、躲闪或反问。",
        ...ownHistory,
      ] : []),
      ...(tidingsTurn && speaker === peer ? [tidingsTurn.prompt] : []),
    ...(angerPrompt ? [angerPrompt] : []),
    ...(attitudePrompt ? [attitudePrompt] : []),
      // 尾巴记录：位置放最后，权重最高，且它永远不进玩家视野（流式就被切掉）
      buildDeltaInstruction(),
    ].join("\n");
    return spokenText(prompt);
  }

  /**
   * 历史：玩家的话带自己的名字，别人的话带说话人名字——
   * 群里有多人，不带名字模型分不清谁是谁；私聊沿用旧口径（assistant 无前缀，防止模型学着加）。
   *
   * 最后一句玩家消息尾部挂一句"触发器"（2026-11-23 真机踩到）：
   * 只在 system 里写尾巴格式，模型有一半概率不照做（实测整段 DELTA 没吐）。
   * 位置决定服从率——把触发句贴在**最后一条 user 消息尾部**，命中率明显上来；
   * 它只进模型上下文，不进气泡、不落库（存档里玩家那句仍是原话）。
   */
  function historyFor(messages: typeof withMine.messages) {
    const list = (isGroup ? messages : messages.filter(m => m.from === me || m.from === peer))
      .slice(tidingsTurn && tidingsTurn.voice !== me ? -1 : -12);
    return list.map((m, i) => {
      const last = i === list.length - 1;
      if (m.by === "player") {
        const trigger = last && !isGroup
          ? "\n\n（台词说完另起一段，只写一行机器记录：<<DELTA>>{\"mood\":\"…\",\"toward\":1}；mood 与 toward 必写，其余三项没有就省）"
          : last
            ? "\n\n（说完另起一段，只写一行 <<DELTA>>{\"mood\":\"…\",\"toward\":1}；mood 与 toward 必写）"
            : "";
        return { role: "user" as const, content: spokenText(`${m.from}：${m.text}${trigger}`) };
      }
      if (isGroup) return { role: "assistant" as const, content: `${m.from}：${m.text}` };
      // 私聊：对方的话不带前缀（真机踩过：带了模型就在回复里也加「林舟：」）
      return { role: "assistant" as const, content: m.by==="npc"?cleanCaptiveSpeech(m.text):m.text };
    });
  }

  let clientClosed = false;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        if (clientClosed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          clientClosed = true;
        }
      };
      const ac = new AbortController();

      let anyFallback = false;
      let repliedThread = withMine;
      /** 每个回话者抽出来的尾巴（等全部说完再统一落地：两个人同时改同一份账会互相覆盖） */
      const deltas: Array<{
        speaker: string;
        delta: Record<string, unknown> | null;
        via: "tail" | "fallback" | "none";
        error?: string;
      }> = [];
      /** 降级补抽取的调用次数上限（四道 token 闸门之一：一次往来最多 2 次） */
      let extraCalls = 0;
      const MAX_EXTRA_CALLS = 2;

      // 每个回话者各写一段（私聊 1 人、群聊最多 2 人），逐字流式吐给前端
      if (!responders.length) {
        send({ type:"silent", from:peer, reason:"暂时没有回应。" });
        send({ type:"done", fallback:false, persisted:true, thread:{
          id:withMine.id,with:withMine.with,kind:withMine.kind,messages:displayCaptiveThread(withMine).messages.slice(-12),status:withMine.status,
        }});
        if (!clientClosed) controller.close();
        return;
      }
      for (const speaker of responders) {
        if (ac.signal.aborted) break;
        let reply = "";
        let fallback = false;
        // 尾巴剥离器：`<<DELTA>>` 之后一个字符都不许进气泡（玩家不能看见 JSON）
        const stripper = createDeltaStripper();
        try {
          const llmConfig = await getEffectiveConfig();
          const client = createLLMClient(llmConfig);
          const speakerHeat = activeHeat(moodList, speaker, round);
          const it = client.chatStream({
            model: llmConfig.writerModel,
            messages: [{ role: "system", content: systemFor(speaker) }, ...historyFor(repliedThread.messages)],
            temperature: 0.9,
            // 尾巴记录要多花几十个 token（私聊 600→760）；高怒气 >=8 时收紧到 320
            maxTokens: isGroup || speakerHeat >= 8 ? 320 : 760,
            signal: ac.signal,
          });
          for await (const chunk of it) {
            if (ac.signal.aborted) break;
            if (chunk.content) {
              reply += chunk.content;
              const safe = stripper.push(chunk.content);
              if (safe && !tidingsTurn) send({ type: "token", content: safe, from: speaker });
            }
          }
        } catch (err) {
          fallback = true;
          const errMsg = err instanceof Error ? err.message : String(err || "");
          if (errMsg) send({ type: "warn", content: "传音受阻，对方一时没能回全。" });
        }
        const tail = stripper.flush();
        if (tail && !tidingsTurn) send({ type: "token", content: tail, from: speaker });

        // 拆分：台词给玩家，增量留给引擎（解析失败就当没有增量，台词照常落库）
        const parsed = parseChatDelta(reply);
        let deltaObj = parsed.delta;
        let via: "tail" | "fallback" | "none" = deltaObj ? "tail" : "none";
        let deltaErr = parsed.error;

        // 降级补齐（P1-1）：模型不吐尾巴时单独问一次判断。
        // 真机实测：写长人设的中小模型有一半概率把台词当全部任务，只在系统提示里要求不够。
        // 闸门：只在缺失时调、只问判断（160 token、温度 0.2）、一次往来最多 2 次。
        if (!linkedVoice(sheets[speaker],me) && !tidingsTurn && !deltaObj && !ac.signal.aborted && extraCalls < MAX_EXTRA_CALLS
          && parsed.text.replace(/\s/g, "").length >= 6) {
          extraCalls += 1;
          try {
            const core = sheets[speaker]?.core;
            const pr = buildDeltaExtractPrompt({
              speaker,
              viewer: me,
              round,
              place,
              playerLine: text,
              replyLine: parsed.text,
              core: core && (core.want || core.fear || core.toward) ? core : undefined,
            });
            const raw = await completeText(pr.system, pr.user, { temperature: 0.2, maxTokens: 160, json: true });
            const got = parseDeltaObject(raw);
            if (got.delta) {
              deltaObj = got.delta;
              via = "fallback";
              deltaErr = undefined;
            } else {
              deltaErr = got.error;
            }
          } catch (err) {
            deltaErr = deltaErr || "补抽取失败";
            void err;
          }
        }

        // 现场信息只沿传闻网走。不能经模型尾注另造宝物、传给旁人或把拒答写成经历。
        if (tidingsTurn && deltaObj) {
          deltaObj = Object.fromEntries(Object.entries(deltaObj).filter(([k, v]) =>
            (k === "toward" || k === "anger") && typeof v === "number" || k === "silent"));
          if (deltaObj.silent) deltaObj.silent = true;
        }
        deltas.push({
          speaker,
          delta: deltaObj,
          via,
          ...(deltaErr ? { error: deltaErr } : {}),
        });

        const isSilent = !!(deltaObj && deltaObj.silent !== undefined && deltaObj.silent !== false && deltaObj.silent !== 0 && deltaObj.silent !== "");
        if (isSilent) {
          const silentReason = typeof deltaObj?.silent === "string" && deltaObj.silent.trim()
            ? deltaObj.silent.trim().slice(0, 60)
            : "他冷着脸，没有回复";
          send({ type: "silent", from: speaker, reason: tidingsTurn ? "他没有接话。" : silentReason });
          continue;
        }

        let texts = (tidingsTurn && fallback ? "" : parsed.text)
          .split(/\n+/)
          .map((l) => l
            // 剥行首「一个短名字 + 冒号」：气泡上已有名字，句子里不该再有。
            .replace(/^\s*[「『"'＇]*\s*[^\s：:，。！？]{1,10}\s*[：:]\s*/u, "")
            .replace(/^[「『"'＇\s]+|[」』"'＇\s]+$/g, "")
            .trim())
          .filter((l) => l && !/^[（(].*[）)]$/.test(l))
          .slice(0, isGroup ? 2 : 8);

        // 模型没写出东西：退回模板，但**必须有回复**
        if (!texts.length) {
          fallback = true;
          texts = isGroup ? ["……"] : ["……", "你等会儿再说。"];
        }
        anyFallback = anyFallback || fallback;

        // 在上一个回话者之后继续追加（群聊里第二个人能看见第一个人说了什么）
        repliedThread = appendNpcReply(repliedThread, { texts, round, seed: seed + speaker.length, from: speaker });
        if (tidingsTurn && speaker === peer) {
          const visible = repliedThread.messages.slice(withMine.messages.length).map(m => m.text).join("\n");
          if (!fallback) spokenReply = visible;
          send({ type: "token", content: visible, from: speaker });
        }
        nextThreads = nextThreads.map((t) => (t.id === repliedThread.id ? repliedThread : t));
      }

      let persisted = true;
      /** 给玩家看的一两句（"他应下：…"）：这是"聊完有东西不一样"的即时证据 */
      const notes: string[] = [];
      const rejected: Array<{ item: string; reason: string }> = [];
      const towardBy: Record<string, number> = Object.create(null);
      let promisesAfter: ChatPromise[] = promiseList;
      let heardAfter: HeardEntry[] = heardList;
      let offersAfter: PendingOffer[] = normalizeOffers(ext.offers);
      let writtenMemo = "";
      const currentItems: GameItem[] = Array.isArray((recentRows?.[0] as any)?.items)
        ? ((recentRows[0] as any).items as GameItem[])
        : [];
      const newCards: string[] = [];
      try {
        // 经历流（2026-11-23）：他跟你谈过话，这件事要留在两个人的记忆里。
        // 群聊写一条（成员都算在场），私聊写一条（双方）。
        // "谈出了什么"由 P1 的尾巴抽取负责升级（约定 / 遭遇 / 提到的人），这里不猜。
        const talkedWith = [me, ...responders];
        await persist(nextThreads, (latest) => {
          let events = latest.events;
          let moods = latest.moods;
          let promises = latest.promises;
          let heard = latest.heard;
          let chatMemos = latest.chatMemos;
          let offers = expireOffers(latest.offers, round);
          let itemRumors = latest.itemRumors;
          let consequences = latest.consequences;
          const brokenBeforeChat = new Set(promises.filter((p) => p.status === "broken").map((p) => p.id));

          // ① 尾巴增量落地：白名单 + 假分量丢弃（身份/修为/生死/物品都不走这条路）
          for (const d of deltas) {
            const r = applyChatDelta({
              delta: d.delta,
              speaker: d.speaker,
              viewer: me,
              round,
              place,
              seed,
              promises,
              moods,
              heard,
              events,
              offers,
              items: currentItems,
              itemRumors,
            });
            events = r.events;
            moods = r.moods;
            promises = r.promises;
            heard = r.heard;
            offers = r.offers;
            itemRumors = r.itemRumors;
            const m = memoFromDelta({
              speaker: d.speaker,
              viewer: me,
              round,
              threadId: repliedThread.id,
              delta: d.delta,
              toward: r.toward,
            });
            if (m) {
              chatMemos = mergeMemos(chatMemos, [m]);
              writtenMemo = m.fact;
            }
            if (r.toward) towardBy[d.speaker] = (towardBy[d.speaker] || 0) + r.toward;
            // 私聊回执不能绕过事件核验向第三人发信。
            notes.push(...r.notes);
            rejected.push(...r.rejected);
          }

          // ② 约定核验：先看兑现证据（动词流水 / 地点），再看到期与失信。
          // 顺序反了会出现"他第 12 轮真在渡口等到了你，第 15 轮照样判他失信"。
          const checked = checkPromises({
            promises,
            round,
            place,
            player: me,
            socialLog: latest.socialLog || [],
            seed,
          });
          promises = checked.promises;
          // v3.83.0：闲聊里被核验为失信的玩家约定，同样入契约账并只先让当事人知道；重复核验不重复计数。
          for (const p of promises.filter((x) => x.status === "broken" && !brokenBeforeChat.has(x.id) && x.by === me)) {
            const breach = recordPromiseBreach(consequences, { actor: me, promise: p, sheets, round, at: new Date().toISOString() });
            if (breach.added) {
              consequences = breach.consequences;
              notes.push(`你应下的「${p.what}」没有做到，已被记下一笔契约违约。${p.to}知道了这件事。`);
            }
          }
          for (const f of checked.fresh) {
            events = appendEvent(events, { ...f, seed });
            notes.push(f.line);
          }
          for (const t of checked.toward) {
            // 失信掉的是"应下那个人"的好感：他应下的记在他名下，你应下的记在他对你的看法上
            towardBy[t.name] = (towardBy[t.name] || 0) + t.delta;
          }

          // ③ 谈过话本体（minor：只是说了话，谈出什么由上面两项决定）
          events = appendEvent(events, {
            line: isGroup
              ? `${me}在传音群「${peer}」里跟${talkedWith.filter((n) => n !== me).join("、")}说了话`
              : `${me}与${peer}${coLocated ? "当面" : "以传音"}谈了几句`,
            kind: "talk",
            who: Array.from(new Set(talkedWith.filter(Boolean))),
            knownBy: Array.from(new Set(talkedWith.filter(Boolean))),
            round,
            weight: "minor",
            seed,
          });

          // ④ v3.38.0 传音 · 个人短期记忆：这一轮谈的每一句按分量记进双方各自的短期记忆；
          //    同一条线未落账的权重合计够了（谈长了）才落成 notable 经历——那才是长期记忆的原料。
          const memStep = advanceChatMemory({
            memory: latest.chatMemory,
            events,
            threads: nextThreads,
            round,
            seed,
          });
          events = memStep.events;
          for (const line of memStep.fresh) notes.push(line);

          // ⑤ v3.38.0 相识账：谈过话，彼此就算打过交道
          const talkedPersons = Array.from(new Set(talkedWith.filter((n) => n && n !== me)));
          const talkEdges = (isGroup ? talkedPersons : [peer]).map((n) => ({
            a: me, b: n, round, from: "talk" as const,
          }));
          const acqNext = mergeAcquaintanceEdges(latest.acquaintances, requestAcqEdges, talkEdges);

          promisesAfter = promises;
          heardAfter = heard;
          offersAfter = offers;
          return {
            npcEvents: events, moods, promises, heard, chatMemos, offers, itemRumors, consequences,
            acquaintances: acqNext, chatMemory: memStep.memory,
          };
        }, towardBy);

        // 听闻 → 人物卡（2026-11-23 用户改口径：没有英雄名册，都是角色卡）。
        // 到门槛（两个人提过 + 有人说过他是谁）就自动进名录；泛称永远不建卡。
        // 只是给人一张身份卡，性格与记忆仍等他本人出场时再补——"卡是活的"。
        if (session.sagaId) {
          const created = await ensureHeardCards(session.sagaId, heardAfter);
          for (const name of created) {
            newCards.push(name);
            notes.push(`名录里多了个人：${name}`);
          }
        }

      } catch {
        // 落库失败：前端已经看到回复，不能回滚；但必须告诉它「这句没存上」。
        persisted = false;
        send({ type: "warn", content: "回复已经显示，但没能存进存档——刷新前请留意" });
      }

      send({
        type: "done",
        fallback: anyFallback,
        persisted,
        // 即时可见的那几档：他说了什么、应下了什么、情绪变了（前端显示成一行小字）
        delta: {
          notes: notes.slice(0, 6),
          rejected: rejected.slice(0, 4),
          newCards: newCards.slice(0, 3),
          // 诊断：模型到底吐没吐尾巴（"没变化"和"模型不听话"必须能分清）
          got: deltas.map((d) => ({
            who: d.speaker,
            via: d.via,
            keys: d.delta ? Object.keys(d.delta) : [],
            ...(d.error ? { error: d.error } : {}),
          })),
          promises: promisesWith(promisesAfter, me, peer, 6).map((p) => ({
            id: p.id, by: p.by, what: p.what, dueRound: p.dueRound, status: p.status,
            line: describePromise(p),
          })),
          offers: offersWith(offersAfter, peer, 6).filter((o) => o.status === "pending"),
          ...(writtenMemo ? { memo: writtenMemo } : {}),
        },
        thread: {
          id: repliedThread.id,
          with: repliedThread.with,
          kind: repliedThread.kind,
          messages: displayCaptiveThread(repliedThread).messages.slice(-12),
          status: repliedThread.status,
          resolved: repliedThread.resolved,
        },
      });
      if (!clientClosed) {
        try {
          controller.close();
        } catch {
          clientClosed = true;
        }
      }
    },
    cancel() {
      /* 前端切人或关窗不打断后台 LLM 推演与落库 */
      clientClosed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

/**
 * 听闻录里够格的人 → 人物卡（唯一的人的表面就是人物卡，不另立名册）。
 *
 * 判据全在 `cardsFromHeard`（纯函数）：到门槛 + 有人说过他是谁 + 不是泛称 + 还没卡。
 * 这里只做读写；**只补空卡，不覆盖已有卡**——玩家手写过的人，不能被一句传闻改写。
 *
 * 卡上只写"别人说的身份 + 谁提过"，性格、三行锚、记忆一律留空——
 * 等他本人出场时再由玩家/引擎补。这是"角色卡相互补充"的落点。
 */
async function ensureHeardCards(sagaId: string, heard: HeardEntry[]): Promise<string[]> {
  const { result } = await stateWriter.updateSheets<string[]>(sagaId, ({ sheets }) => {
    const cards = cardsFromHeard(heard, Object.keys(sheets));
    if (!cards.length) return { result: [] };
    for (const c of cards) {
      sheets[c.name] = {
        name: c.name,
        ...(c.role ? { role: c.role } : {}),
        ...(c.background ? { background: c.background } : {}),
        updatedAt: new Date().toISOString(),
      };
    }
    return { sheets, result: cards.map(c => c.name) };
  });
  return result;
}

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
