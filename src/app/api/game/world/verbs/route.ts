/**
 * 通用交互（v3.62.0）· 角色卡内置的「对象→动词→后果」
 *   GET  /api/game/world/verbs?sessionId=…&target=青鸾   取该对象的渐进式动词菜单
 *   POST { sessionId, target, verb, itemName?, money?, words? }   服务端掷骰、结算并写回 extensions.verbs
 *
 * v3.66.0：骰子只在服务端掷；请求体里夹带的 roll 一律无视。
 * v3.67.0：交互变成后端 LLM 驱动的瞬时回应——
 *   - 点一下动作，服务端当场结算并请模型以她的身份回一句台词 + 动作（瞬时结果卡就地出现，不露内部推演稿）；
 *   - 「赠送」覆盖原赠银：可以送物件、垫灵石，或两样一起，递过去时能带一句话；收下才扣钱扣物、记 notable 的 gift 事件；
 *   - 模型失败时退回确定性文案或保底，不吞玩家的钱物，也不空回执。
 */
import { bodyState, bodyPrompt, visibleBodyPrompt, blockedByState, type BodyState } from "@/core/game/body-state";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { deliverGift, listGifts } from "@/core/game/gift-transfer";
import { observedIdentity } from "@/core/game/night-identity";
import { sensitivity } from "@/core/game/tidings-discretion";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { applyMoneyChanges, formatMoney, normalizeEconomy } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { findLink } from "@/core/game/world-contacts";
import { resolveTies } from "@/core/game/interaction-context";
import { normalizePromptOverrides } from "@/core/game/prompt-studio";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { classifyVerbTransgression, recordTransgression } from "@/core/game/transgression";
import { seedBeliefs } from "@/core/game/belief-propagation";
import { extractAffiliations } from "@/core/game/dungeon";
import {
  buildPresentPrompt, giftAmountWarn, giftTier, parseGiftAmount, parseGiftReaction, stockPresentReaction, warmthLine,
  type GiftReaction, type GiftTier,
} from "@/core/game/gift";
import { buildVerbReactionPrompt, parseVerbReaction, type VerbReaction } from "@/core/game/verb-react";
import { recentReactionOf } from "@/core/game/semantic-react";
import { applyRelationDelta, giftRelationDelta, relationView, seedRelationState } from "@/core/game/relation-state";
import { verbRelationShift } from "@/core/game/verb-relation";
import { pickD100 } from "@/core/game/roll-arbiter";
import { loadScene } from "@/lib/game-scene";
import { visitView } from "@/core/game/town-visit";
import {
  buildVerbMenu, resolveVerb, normalizeVerbState, applyVerbOutcome, isPrivate, VERB_STAGES, VERB_DEFS,
  depthFromFacts, trustBaseFromFacts, verbEventFor,
  type VerbContext, type VerbId, type VerbState, type TargetInfo, type VerbOutcome,
} from "@/core/game/verb-core";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function num(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function powerOf(realm: unknown): number {
  const r = String(realm || "");
  const table: Array<[RegExp, number]> = [
    [/大乘|渡劫/, 210], [/炼虚|合体/, 180], [/化神|元婴后期/, 150], [/元婴/, 120],
    [/结丹|金丹/, 90], [/筑基/, 60], [/练气|炼气/, 30],
  ];
  for (const [re, p] of table) if (re.test(r)) return p;
  return 50;
}

function personaOf(sheet: any): string {
  if (!sheet) return "";
  const bits = [sheet.title, sheet.role, sheet.personality, String(sheet.background || "").slice(0, 110)]
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => String(x).trim());
  return Array.from(new Set(bits)).join(" · ").slice(0, 260);
}

/** 世界快照 characters[] → 按名字索引（关系栏里的「阮白的护卫」之类原话要读它）。 */
function snapshotPeople(raw: unknown): Record<string, any> {
  try {
    const snap = typeof raw === "string" ? JSON.parse(raw) : raw;
    const chars = (snap as any)?.characters;
    if (!Array.isArray(chars)) return {};
    const out: Record<string, any> = {};
    for (const c of chars) if (c && typeof c === "object" && c.name) out[String(c.name)] = c;
    return out;
  } catch { return {}; }
}

// 菜单和实际执行共用映射。退出交互不要求角色能起身。
const requirements: Record<VerbId,string[]> = {
  look:["look"], talk:["speech"], ask:["speech"], gift:["hand"], touch:["hand"],
  invite:["speech","move"], take:["hand"], steal:["hand"], threaten:["speech","combat"],
  detain:["hand","move"], crossline:["hand","move"], leave:[],
};
function verbBlock(actor:BodyState, verb:VerbId, words="") {
  for (const actionType of requirements[verb]) {
    const reason=blockedByState(actor,{actionType});
    if(reason)return reason;
  }
  return words && verb!=="leave" ? blockedByState(actor,{actionType:"speech"}) : null;
}
function checkAtSettlement(sheets:Record<string,any>,me:string,verb:VerbId,words:string) {
  const reason=verbBlock(bodyState(sheets[me]),verb,words);
  if(reason) throw new StateWriteError(reason,409);
}

type Loaded = {
  actor: BodyState;
  session: any;
  ext: Record<string, any>;
  verbState: VerbState;
  me: string;
  target: string;
  ctx: VerbContext;
  giftItems: string[];
  baseTrust: number;
  latestStateId: string | null;
  latestItems: any[];
  /** v3.63：从已有的 links / npcEvents / relations / 人物卡关系栏收拢出的关系事实 */
  link: any;
  targetSheet: any;
  targetSnapshot: any;
  sagaRelations: any;
  events: any[];
  relationLabel: string;
  /** v3.78.0：旧账读出的关系事实，给首次建立 relationState 时做底；已有存档以存档为准 */
  ties: { affinity: number; score: number; stage: string | null; bondKind: string | null };
};

async function loadCtx(sessionId: string, targetNameRaw: string): Promise<{ ok: true; data: Loaded } | { ok: false; error: string; status: number }> {
  const target = String(targetNameRaw || "").trim();
  if (!target) return { ok: false, error: "缺少 target（对谁/对什么交互）", status: 400 };
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, extensions: true, currentRound: true, sagaId: true,
      saga: { select: { characterSheets: true, playAsName: true, relations: true, sourceSnapshot: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
  if (!session) return { ok: false, error: "找不到这个会话", status: 404 };
  const ext = parseExtensions(session.extensions) as Record<string, any>;
  const sheets = ((session.saga as any)?.characterSheets || {}) as Record<string, any>;
  const me = String((session.saga as any)?.playAsName || "主角").trim() || "主角";
  const sheet = sheets[target] || {};
  const mySheet = sheets[me] || {};
  const actor = bodyState(mySheet);
  const verbState = normalizeVerbState(ext.verbs);
  const latestItems = Array.isArray((session.states?.[0] as any)?.items) ? ((session.states?.[0] as any).items as any[]) : [];
  const econ = normalizeEconomy(ext.economy, "");
  const giftItems = listGifts(latestItems, me, econ.wallet.currency);
  const priv = verbState.privateWith && verbState.privateWith === target;
  const sagaRelations = (session.saga as any)?.relations || null;
  const events: any[] = Array.isArray(ext.npcEvents) ? ext.npcEvents : [];
  const link = findLink(Array.isArray(ext.links) ? ext.links : undefined, me, target) || null;
  const targetSnapshot = snapshotPeople((session.saga as any)?.sourceSnapshot)?.[target] || null;
  const ties = resolveTies({ me, target, link: link as any, events, targetSheet: sheet, targetSnapshot, sagaRelations });
  const storedTrust = Math.round(num(verbState.trust[target], 0));
  const baseTrust = trustBaseFromFacts({ bondKind: ties.bondKind, bondStage: ties.stage, affinity: ties.affinity });
  const depth = depthFromFacts({
    bondKind: ties.bondKind, bondStage: ties.stage, affinity: ties.affinity, eventScore: ties.eventScore,
    trustStored: storedTrust, me, target, events,
  });
  // 在不在场以当前场景为准；若正身处城镇且此人就在当前地点，也算当面在场。
  let isPresent = true;
  try {
    const { scene } = await loadScene(sessionId);
    if (Array.isArray(scene?.present)) isPresent = (scene.present as string[]).includes(target);
  } catch { /* 场景读不到时不改旧行为 */ }
  if (!isPresent && ext.townVisit) {
    try {
      const tv = visitView(ext, me, sheets, latestItems);
      if (Array.isArray(tv?.people) && tv.people.includes(target)) isPresent = true;
    } catch { /* 城镇状态不可用时维持原判断 */ }
  }
  const detail=String(sheet.appearance || sheet.personality || "").trim().replace(/\s+/g," ");
  const targetInfo: TargetInfo = {
    id: target, name: target, kind: "npc",
    alive: !(Array.isArray(ext.deaths) && ext.deaths.includes(target)),
    present: isPresent,
    alone: !!priv,
    privatePlace: false,
    trust: Math.max(-100, Math.min(100, baseTrust + storedTrust)),
    fear: 0,
    power: powerOf(sheet.realm),
    hasItems: true,
    money: Math.max(0, Math.trunc(num(sheet.spiritStones ?? sheet.money, 0))),
    tell: actor.blind || actor.unconscious || !detail || sensitivity(detail) ? "对方没多说。" : detail.slice(0,64),
    adult: true,
  };
  const ctx: VerbContext = {
    actor: { name: me, power: powerOf(mySheet.realm) || 40 },
    target: targetInfo,
    stage: depth.stage,
    dark: true,
    privateWith: verbState.privateWith ?? null,
    // 行囊里有物件，或钱囊里有钱，都算「拿得出礼」
    hasGift: giftItems.length > 0 || econ.wallet.amount > 0,
    attempts: verbState.attempts,
  };
  return {
    ok: true,
    data: {
      session, ext, verbState, me, target, ctx, giftItems, baseTrust, actor,
      latestStateId: (session.states?.[0] as any)?.id || null,
      latestItems,
      link, targetSheet: sheet, targetSnapshot, sagaRelations, events,
      relationLabel: ties.label || "未识",
      ties: {
        affinity: Number.isFinite(Number(ties.affinity)) ? Number(ties.affinity) : 0,
        score: Number.isFinite(Number(ties.score)) ? Number(ties.score) : 0,
        stage: ties.stage ?? null,
        bondKind: ties.bondKind ?? null,
      },
    },
  };
}

function packet(data: Loaded, verbState: VerbState, extra: Record<string, unknown> = {}) {
  const eventsNow = data.events || [];
  // 每次出包都按最新事实重算关系：POST 刚写进 npcEvents 的那件事，下一张菜单立刻认。
  const tiesNow = resolveTies({
    me: data.me, target: data.target, link: data.link, events: eventsNow,
    targetSheet: data.targetSheet, targetSnapshot: data.targetSnapshot, sagaRelations: data.sagaRelations,
  });
  const storedTrust = Math.round(num(verbState.trust[data.target], 0));
  const baseTrust = trustBaseFromFacts({ bondKind: tiesNow.bondKind, bondStage: tiesNow.stage, affinity: tiesNow.affinity });
  const trustNow = Math.max(-100, Math.min(100, baseTrust + storedTrust));
  const depth = depthFromFacts({
    bondKind: tiesNow.bondKind, bondStage: tiesNow.stage, affinity: tiesNow.affinity, eventScore: tiesNow.eventScore,
    trustStored: storedTrust, me: data.me, target: data.target, events: eventsNow,
  });
  const nextCtx: VerbContext = {
    ...data.ctx, stage: depth.stage, dark: true, privateWith: verbState.privateWith ?? null, attempts: verbState.attempts,
    target: { ...data.ctx.target, trust: trustNow, alone: verbState.privateWith === data.target },
  };
  const econNow = normalizeEconomy(data.ext.economy, "");
  const wallet = { currency: econNow.wallet.currency || "灵石", amount: econNow.wallet.amount };
  const menu=buildVerbMenu(nextCtx);
  for(const group of menu.groups) for(const option of group.verbs){
    const reason=verbBlock(data.actor,option.id);
    if(!reason) continue;
    if(option.enabled && group.name==="极端") menu.greyCount++;
    option.enabled=false;
    option.reason=reason;
  }
  return {
    ok: true,
    me: data.me,
    target: { id: data.target, name: data.target, power: data.ctx.target.power, trust: trustNow, tell: data.ctx.target.tell, relation: tiesNow.label, present: data.ctx.target.present !== false },
    stage: depth.stage,
    stageName: (VERB_STAGES[depth.stage - 1] || VERB_STAGES[0]).name,
    stageDesc: (VERB_STAGES[depth.stage - 1] || VERB_STAGES[0]).desc,
    /** 这一档是从哪些事实上读出来的（名分 / 来往 / 好感） */
    stageWhy: depth.why,
    relationLabel: tiesNow.label,
    attempts: verbState.attempts,
    privateWith: verbState.privateWith ?? null,
    isPrivate: isPrivate(nextCtx),
    giftItems: data.giftItems,
    giftRev: verbState.giftRev ?? 0,
    wallet,
    menu,
    recentFacts: verbState.facts.slice(-6).map((f) => f.summary),
    ...extra,
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  const target = (url.searchParams.get("target") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const loaded = await loadCtx(sessionId, target);
  if (!loaded.ok) return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  return NextResponse.json(packet(loaded.data, loaded.data.verbState));
}

/** 赠送（原赠银并入）：物件与灵石可单选或一起，外带一句话。收下才扣钱扣物、记 gift；被拒分文不取。 */
async function presentGift(sessionId: string, data: Loaded, body: any, words: string): Promise<Response> {
  const { me, target, ctx } = data;
  const t = ctx.target;
  if (t.alive === false || t.present === false) {
    const outcome: VerbOutcome = {
      verb: "gift", status: "refused", line: t.alive === false ? "她已经不在了。" : "她不在这处，够不着。",
      trustDelta: 0, fearDelta: 0, moneyDelta: 0, countsAttempt: false, facts: [],
    };
    return NextResponse.json(packet(data, data.verbState, { outcome }));
  }
  const econ = normalizeEconomy(data.ext.economy, "");
  const amount = parseGiftAmount(body?.money ?? body?.amount ?? 0);
  const itemName = typeof body?.itemName === "string" ? body.itemName.trim().slice(0, 60) : "";
  if (!amount && !itemName) return NextResponse.json({ ok: false, error: "挑一件要送的物件，或添些灵石。" }, { status: 400 });
  if (!itemName && amount <= 0) return NextResponse.json({ ok: false, error: "数目得是正整数。" }, { status: 400 });

  // 候选 3：一份礼从「核对钱物 → 问对方收不收 → 收下才扣」全在同一个门里；
  // 核对与落定都看队列里重读的最新状态，物件、钱财、往来事件同一次提交，要么都成、要么都不成。
  try {
    const wrote = await stateWriter.updateSession(sessionId, async (fresh) => {
      const extNow = fresh.ext;
      const econNow = normalizeEconomy(extNow.economy, "");
      const rev=normalizeVerbState(extNow.verbs).giftRev ?? 0;
      if(body.giftRev!==rev || !Number.isSafeInteger(rev+1))
        throw new StateWriteError("已递过一回，请再挑一份。",409);
      const itemsNow = Array.isArray(fresh.items) ? fresh.items : [];
      if (itemName && !listGifts(itemsNow, me, econNow.wallet.currency).includes(itemName)) throw new StateWriteError("行囊里没有这件东西。", 400);
      const warn = giftAmountWarn(amount, econNow.wallet.amount);
      if (amount > econNow.wallet.amount) throw new StateWriteError(warn || `钱不够：你只有 ${econNow.wallet.amount}。`, 400);

      const currency = econNow.wallet.currency || "灵石";
      const round = fresh.round || data.session.currentRound || 0;
      const tier: GiftTier = amount > 0
        ? giftTier(amount, econNow.priceScale)
        : { id: "favor", label: "一份心意", hint: `一件「${itemName}」，不算买卖，是一份心意` };
      const promptOvs = normalizePromptOverrides(extNow.promptOverrides);
      const masked=!!extNow.justice?.masked;
      const sender=observedIdentity(me,masked);
      const pr = buildPresentPrompt({
        me:sender, target, amount, itemName, currency, note: words,
        persona: personaOf(data.targetSheet),
        bondLabel: masked?"未识":data.relationLabel,
        round,
        systemOverride: promptOvs.gift_reaction,
      });
      let reaction: GiftReaction | null = null;
      try {
        const context = [pr.system,bodyPrompt(data.targetSheet,target),visibleBodyPrompt(data.session.saga?.characterSheets?.[me],sender)].filter(Boolean).join("\n");
        const raw = await completeText(context, pr.user, { temperature: 0.9, maxTokens: 280, json: true }).catch((e: any) => {
          console.error("[verbs/gift] llm failed:", e?.message || e);
          return "";
        });
        reaction = parseGiftReaction(String(raw || ""));
      } catch (e: any) {
        console.error("[verbs/gift] reaction error:", e?.message || e);
      }
      if (!reaction) reaction = stockPresentReaction(tier, target, itemName || undefined);

      const accepted = reaction.accepted === true;
      const what: string[] = [];
      if (itemName) what.push(`「${itemName}」`);
      if (amount > 0) what.push(`${amount} ${currency}`);
      const giftDesc = what.join("和") || "一份心意";
      const evLine = `${sender}向${target}递出${giftDesc}${words ? `，附一句「${words}」` : ""}，${accepted ? `${target}收下了。` : "被推了回来。"}`;

      const patch: Record<string, unknown> = {};
      const baseEvents: any[] = Array.isArray(extNow.npcEvents) ? extNow.npcEvents : [];
      let nextEvents: any[] = baseEvents;

      if (accepted) {
        nextEvents = appendEvent(baseEvents, {
          line: evLine, kind: "gift", who: [sender, target], knownBy: masked?[target]:[me,target], round, weight: "notable",
        }) as any[];
      } else {
        nextEvents = appendEvent(baseEvents, {
          line: evLine, kind: "talk", who: [sender, target], knownBy: masked?[target]:[me,target], round, weight: "minor",
        }) as any[];
      }

      const outcome: VerbOutcome = {
        verb: "gift",
        status: accepted ? "done" : "refused",
        line: accepted ? `你把${giftDesc}递给${target}。她收下了。` : `${target}没有收你的${giftDesc}。`,
        trustDelta: accepted ? Math.max(-6, Math.min(8, Math.round(reaction.warmth))) : Math.min(0, Math.round(reaction.warmth)),
        fearDelta: 0,
        moneyDelta: 0,
        ...(accepted && itemName ? { itemMoved: itemName } : {}),
        countsAttempt: true,
        intent: accepted
          ? `${me}把${giftDesc}递给${target}${words ? `，说：「${words}」` : ""}。${target}收下了：${reaction.npcBody}${reaction.npcSay ? `“${reaction.npcSay}”` : ""}`
          : `${me}把${giftDesc}递给${target}${words ? `，说：「${words}」` : ""}，${target}没有收：${reaction.npcBody}${reaction.npcSay ? `“${reaction.npcSay}”` : ""}`,
        facts: [{
          kind: "verb", actor: me, verb: "gift", targetId: target, targetName: target,
          summary: accepted ? `赠送${giftDesc}${words ? `，附言「${words}」` : ""}` : `赠送${giftDesc}被婉拒`,
          day: round,
        }],
      };
      const nextState = masked ? normalizeVerbState(extNow.verbs) : applyVerbOutcome(normalizeVerbState(extNow.verbs), target, outcome);
      nextState.giftRev=rev+1;
      patch.verbs = nextState;
      if (nextEvents !== baseEvents) patch.npcEvents = nextEvents;
      const reactionOut = {
        npcSay: reaction.npcSay,
        npcBody: reaction.npcBody,
        mood: reaction.mood,
        accepted,
        warmth: reaction.warmth,
        warmthLine: warmthLine(reaction.warmth, accepted),
      };
      const r = {outcome,nextState,nextEvents,wallet:econNow.wallet,builtItems:null as any[] | null,reactionOut,relationEcho:null as any};
      if(!accepted) return {patch,result:r};
      const sagaId=String(data.session?.sagaId || ""), stateId=fresh.stateId;
      if(!sagaId || !stateId) throw new StateWriteError("这份礼暂时递不出去。",409);
      return {patch,result:r,withSheets:{sagaId,settle(sheets:Record<string,any>) {
        checkAtSettlement(sheets,me,"gift",words);
        // 收礼人、钱袋、物件、关系与记忆共用一次提交，不在扣款后另补人物卡。
        if(extNow.townVisit && !visitView(extNow,me,sheets,itemsNow).people.includes(target))
          throw new StateWriteError("对方已经离开。",409);
        const c={me,ext:extNow,items:itemsNow,sheets,round};
        try { deliverGift(c,target,itemName,amount); }
        catch(error){throw new StateWriteError(error instanceof Error?error.message:"礼物有变。",409);}
        r.wallet=normalizeEconomy(c.ext.economy,"").wallet;
        r.builtItems=c.items;
        const raw=sheets[target];
        if(!masked) {
          const cur = seedRelationState({ ...data.ties, existing: raw.relationState, tendency: raw.tendency });
          const shift = giftRelationDelta(cur, true, r.reactionOut.warmth);
          const applied = applyRelationDelta(cur, shift.delta, shift.note, { kind: "gift" });
          if(Object.keys(applied.changed).length) {
            sheets[target]={ ...raw, relationState: applied.next, updatedAt: new Date().toISOString() };
            r.relationEcho={view:relationView(applied.next),changed:applied.changed,note:shift.note};
          }
        }
        return {patch:amount ? {economy:c.ext.economy} : {},stateWrites:[{id:stateId,items:c.items}],saveSheets:true};
      }}};
    });

    const r = wrote.result;
    data.ext = wrote.ext;
    data.events = r.nextEvents;
    data.verbState = r.nextState;
    if (r.builtItems) { data.latestItems = r.builtItems; data.giftItems = listGifts(r.builtItems, me, r.wallet.currency); }
    const relationEcho = r.relationEcho;
    return NextResponse.json(packet(data, r.nextState, {
      outcome: { ...r.outcome, reaction: r.reactionOut },
      walletLine: formatMoney(r.wallet.amount, r.wallet.currency),
      ...(relationEcho ? { relation: relationEcho } : {}),
    }));
  } catch (e: any) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message, refresh:e.status===409 }, { status: e.status });
    console.error("[verbs/gift] commit failed:", e?.message || e);
    return NextResponse.json({ ok: false, error: "这一份礼没递成，钱和物件都还在你手里。" }, { status: 500 });
  }
}

/** 需要她当场回话的动词；观察/离开/拿取等没她的事，不白花模型调用。 */
const REACTIVE_VERBS = new Set<VerbId>(["talk", "ask", "touch", "invite", "steal", "threaten", "detain", "crossline"]);

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const verb = String(body?.verb || "") as VerbId;
  if (!VERB_DEFS.some((d) => d.id === verb)) return NextResponse.json({ ok: false, error: "不认识的动词" }, { status: 400 });
  // 旧动词只有单边的进账，不能再从这里结算行窃。
  if(verb==="steal")return NextResponse.json({ok:false,error:"请重新查看此人的随身物。"}, {status:409});
  const loaded = await loadCtx(sessionId, String(body?.target || ""));
  if (!loaded.ok) return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  const data = loaded.data;
  if(verb==="ask" && data.ext.townVisit) return NextResponse.json({ok:false,error:"请当面打听。"}, {status:409});
  const wordsRaw = typeof body?.words === "string" ? body.words : typeof body?.note === "string" ? body.note : "";
  const words = wordsRaw.replace(/\s+/g, " ").trim().slice(0, 200);
  const blocked=verbBlock(data.actor,verb,words);
  if(blocked) return NextResponse.json({ok:false,error:blocked},{status:409});

  // 赠送走自己的整条：先由 LLM 决定收不收，收下才入账。
  if (verb === "gift") return presentGift(sessionId, data, body, words);

  // 候选 1：判定、等回话、落定都在同一个会话队列里完成；排队时别人先写的，这一笔重读最新后再改自己那点。
  try {
    const wrote = await stateWriter.updateSession(sessionId, async (fresh) => {
      const extNow = fresh.ext;
      const verbState = normalizeVerbState(extNow.verbs);
      const econNow = normalizeEconomy(extNow.economy, "");
      const ctxNow: VerbContext = { ...data.ctx, hasGift: fresh.items.length > 0 || econNow.wallet.amount > 0 };
      const round = fresh.round || data.session.currentRound || 0;
      // v3.66.0 左转：掷骰归服务端。请求里夹带的点数不再参与任何计算。
      // v3.80.0 并轨：与主线事件检定同一颗 d100（pickD100），中点映射到 resolveVerb 的 [0,1) 概率区间；
      // 一次抽样决定成败，概率口径与桌面检定一致（d100 ≤ 成功率 即过）。
      const d100 = pickD100();
      const roll = (d100 - 1 + 0.5) / 100;
      const outcome: VerbOutcome = resolveVerb({
        verb,
        ctx: ctxNow,
        roll,
        itemName: typeof body?.itemName === "string" ? body.itemName.slice(0, 60) : undefined,
        day: round,
      });
      // 递交给主叙事的 intent 是玩家在正文里看到的那句行动，只写人话；规则说明与推演口吻不进正文。
      if (verb === "leave" && data.actor.mobility!=="free") outcome.line="这段来往暂告一段落。";
      if (verb === "talk") outcome.intent = words ? `对${data.target}说：「${words}」` : `与${data.target}搭话。`;
      if (verb === "ask" && words) outcome.intent = `向${data.target}打听：「${words}」`;

      // 后端 LLM 瞬时回话：成功/被拒/被识破都按规则层已经定下的结果演，不让模型翻成败。
      let reaction: VerbReaction | null = null;
      if (REACTIVE_VERBS.has(verb) && (outcome.countsAttempt || outcome.status === "caught")) {
        try {
          // v3.99.0：她的即时回话也要接住最近一次反应模式的余波（只读状态描述，不读分数）
          const recentReaction = recentReactionOf(extNow.npcEvents as any, data.target);
          const pr = buildVerbReactionPrompt({
            verb, actor: data.me, target: data.target,
            persona: personaOf(data.targetSheet),
            relation: data.relationLabel,
            words, outcome,
            recentState: recentReaction?.stateNote || "",
            round,
          });
          const context = [pr.system,bodyPrompt(data.targetSheet,data.target),visibleBodyPrompt(data.session.saga?.characterSheets?.[data.me],data.me)].filter(Boolean).join("\n");
          const raw = await completeText(context, pr.user, { temperature: 0.85, maxTokens: 260, json: true }).catch((e: any) => {
            console.error("[verbs] llm failed:", e?.message || e);
            return "";
          });
          reaction = parseVerbReaction(String(raw || ""));
        } catch (e: any) {
          console.error("[verbs] reaction error:", e?.message || e);
        }
      }

      const nextState = applyVerbOutcome(verbState, data.target, outcome);
      const patch: Record<string, unknown> = { verbs: nextState };
      // v3.63：把真发生过的来往写进已有的 npcEvents（主叙事 / bondBoard / 意愿系统本来就会读它），
      // 不另建一套朋友圈账本；appendEvent 自己按 id 去重。
      const baseEvents: any[] = Array.isArray(extNow.npcEvents) ? extNow.npcEvents : [];
      let nextEvents: any[] = baseEvents;
      const draft = verbEventFor({ outcome, actor: data.me, target: data.target, targetName: data.target, events: baseEvents });
      if (draft) {
        const grown = appendEvent(baseEvents as any, { ...draft, round, seed: 31 }) as any[];
        if (grown.length !== baseEvents.length || grown !== baseEvents) nextEvents = grown;
      }
      if (nextEvents !== baseEvents) patch.npcEvents = nextEvents;
      // v3.82.0 P0：得逞的威胁/羁留进越界账，并沿关系网埋下延迟转述。
      const tgVerb = classifyVerbTransgression(verb, outcome);
      if (tgVerb) {
        const oldCons = normalizeConsequenceState(extNow.consequences);
        const rec = recordTransgression(oldCons.transgression, { kind: tgVerb.kind, severity: tgVerb.severity, actor: data.me, target: data.target, label: tgVerb.label, at: new Date().toISOString(), round, affiliations: extractAffiliations(data.targetSheet), id: `verb:${verb}:${round}:${oldCons.transgression.incidents.length}` });
        const witnesses = Array.isArray(outcome.facts) ? Array.from(new Set(outcome.facts.flatMap((f: any) => Array.isArray(f.witnesses) ? f.witnesses : []).filter((n: any) => typeof n === "string" && n && n !== data.me && n !== data.target))) : [];
        const imprisoned = (data.targetSheet as any)?.relationState?.imprisoned === true;
        const seeded = seedBeliefs(oldCons.beliefs, { eventId: rec.incident.id, actor: data.me, target: data.target, kind: tgVerb.kind, severity: tgVerb.severity, label: tgVerb.label, round }, { sheets: { [data.target]: data.targetSheet }, witnesses: witnesses as string[], relayOrigins: imprisoned ? (witnesses as string[]) : [data.target, ...(witnesses as string[])] });
        patch.consequences = { transgression: rec.next, beliefs: seeded.next, dungeon: oldCons.dungeon };
      }
      // 候选 5：普通动词的正向进账也走账本 applyMoneyChanges（查上限、拒非法金额、留得下由头），路由不再自己动钱包数值。
      if (outcome.moneyDelta > 0) {
        const paid = applyMoneyChanges(econNow.wallet, [{ who: "主角", delta: outcome.moneyDelta, reason: `来往所得 · ${data.target}` }]);
        if (paid.rejected.length) {
          console.error("[verbs] ledger rejected:", paid.rejected[0]?.why);
          outcome.moneyDelta = 0;
          outcome.line = `${outcome.line}（这笔进账没能记上：${paid.rejected[0]?.why || "账本拒收"}）`;
        } else {
          patch.economy = { ...econNow, wallet: paid.next };
        }
      }
      const sagaId=String(data.session.sagaId||"");
      return { patch, result: { nextState, nextEvents, outcome, reaction },
        ...(sagaId && verb!=="leave" ? {withSheets:{sagaId,settle(sheets:Record<string,any>){
          checkAtSettlement(sheets,data.me,verb,words);
          return {};
        }}} : {}),
      };
    });

    const r = wrote.result;
    data.ext = wrote.ext;
    data.events = r.nextEvents;
    data.verbState = r.nextState;
    // v3.78.0：普通动词（交谈/打听/触碰/邀请/偷窃/威胁/羁留/越界）的确定性后果，
    // 也写进妆阁同一条关系轴；不再只动 extensions.verbs.trust 那本旧账。
    let relationEcho: any = null;
    const shift = verbRelationShift(r.outcome.verb, r.outcome);
    if (Object.keys(shift.delta).length > 0) {
      try {
        const sagaId = String(data.session?.sagaId || "");
        if (sagaId) {
          const relWrote = await stateWriter.updateSheets(sagaId, ({ sheets }) => {
            const raw: any = sheets[data.target];
            if (!raw || typeof raw !== "object") return { result: null };
            const cur = seedRelationState({
              ...data.ties,
              existing: raw.relationState,
              tendency: raw.tendency,
            });
            const applied = applyRelationDelta(cur, shift.delta, shift.note, { kind: "verb" });
            if (!Object.keys(applied.changed).length) return { result: null };
            sheets[data.target] = { ...raw, relationState: applied.next, updatedAt: new Date().toISOString() };
            return { sheets, result: { view: relationView(applied.next), changed: applied.changed, note: shift.note } as any };
          });
          relationEcho = relWrote.result;
        }
      } catch (e: any) {
        // 关系轴落账失败不吞掉已经结算的动词后果；下一轮可重试，旧账 verbs 仍保留。
        console.error("[verbs] relation sync skipped:", e?.message || e);
      }
    }
    return NextResponse.json(packet(data, r.nextState, {
      outcome: { ...r.outcome, reaction: r.reaction },
      ...(relationEcho ? { relation: relationEcho } : {}),
    }));
  } catch (e: any) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[verbs] commit failed:", e?.message || e);
    return NextResponse.json({ ok: false, error: "这一步没走通，再试一次。" }, { status: 500 });
  }
}
