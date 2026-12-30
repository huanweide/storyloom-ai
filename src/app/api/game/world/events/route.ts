/**
 * /api/game/world/events —— 世界月度离线自演 · 守关活角色卡 · 真实目击传播招祸（包 3）
 *
 * GET  ?sessionId=...
 *   返回玩家已知的奇遇/秘境事件、已解锁地点、招祸与包 4 截杀挂钩摘要（未打听绝不泄密）。
 * POST { sessionId, action }
 *   - advance_month:  按当前时钟离线快演 1–2 件奇遇，过期僵持自动结算余波
 *   - discover:       { eventId } 打听解锁该事件并写入情报簿 + places.known
 *   - guardian_act:   { eventId, approach: "persuade"|"dismiss"|"recruit"|"fight", offer? }
 *   - claim_treasure: { eventId, witnesses?: string[] } 登记真实目击者并推进传播链
 *   - sell_treasure:  { eventId, buyer: "normal_shop"|"wealthy_collector"|"auction_house"|"sect_elder" }
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeClock } from "@/core/game/world-clock";
import { noteIntel, readIntel } from "@/core/game/world-intelligence";
import { normalizePartyMembers } from "@/core/game/town-gameplay";
import {
  advanceWorldAutoEvents,
  advanceWorldAutoEventsWithModel,
  evaluateTreasureSale,
  guardianToCharacterSheet,
  normalizeWorldAutoState,
  propagateTreasureIntel,
  recordTreasureClaim,
  resolveGuardianApproach,
  worldAutoEventToWorldEvent,
  type GuardianApproach,
  type TreasureBuyerKind,
} from "@/core/game/world-auto-events";
import { completeText } from "@/core/llm/game-client";
import { appendEvents, normalizeWorldEvents } from "@/core/game/world-events";
import { noteRumor, normalizeRumors } from "@/core/game/world-rumor";
import { deriveWorldTone, materializeTreasureItem } from "@/core/game/world-substance";
import type { GameItem } from "@/core/game/types";

export const dynamic = "force-dynamic";

function existingPortraitMap(sheets: Record<string, unknown>): Map<string, string> {
  const used = new Map<string, string>();
  for (const [name, raw] of Object.entries(sheets)) {
    if (!raw || typeof raw !== "object") continue;
    const p = String((raw as Record<string, unknown>).portrait || "").trim();
    if (p) used.set(p, name);
  }
  return used;
}

async function load(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      sagaId: true,
      currentRound: true,
      extensions: true,
      saga: { select: { playAsName: true, title: true, sourceSnapshot: true, characterSheets: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
}

import {observedEvent} from "@/core/game/battle-visibility";
export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const row = await load(sessionId);
  if (!row) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
  const ext = parseExtensions(row.extensions);
  const clock = normalizeClock(ext.clock);
  const state = normalizeWorldAutoState(ext.worldAutoEvents);
  const propagated = state.events.map((ev) => propagateTreasureIntel(ev, { clock, witnessFactions: {} }));
  const visible = propagated.filter((ev) => ev.knownByPlayer);

  return NextResponse.json({
    ok: true,
    events: visible.map(observedEvent),
    hiddenCount: propagated.length - visible.length,
    troubleHooks:[],
    lastSimulatedMonth: state.lastSimulatedMonth,
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const sessionId = String(body.sessionId || "").trim();
  const action = String(body.action || "").trim();
  if (!sessionId || !action) return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });
  const row = await load(sessionId);
  if (!row) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
  const ext = parseExtensions(row.extensions);
  const playerName = row.saga?.playAsName || "主角";
  const sheets = (row.saga?.characterSheets && typeof row.saga.characterSheets === "object"
    ? row.saga.characterSheets
    : {}) as Record<string, unknown>;
  const clock = normalizeClock(ext.clock);
  const state = normalizeWorldAutoState(ext.worldAutoEvents);

  if (action === "advance_month") {
    const cast={sheets,hero:playerName,seed:row.sagaId||sessionId,place:ext.places?.current,repute:ext.repute};
    const factions = (ext.factionLore || []).map((f) => f.name).filter(Boolean);
    const toneInfo = deriveWorldTone({
      title: row.saga?.title || "",
      sourceSnapshot: row.saga?.sourceSnapshot,
      factions,
    });
    const res = body.useModel === true
      ? await advanceWorldAutoEventsWithModel(state, {
          clock,
          title: row.saga?.title || "",
          toneInfo,
          cast,
          existingPortraits: existingPortraitMap(sheets),
          factions: factions.length ? factions : ["青岚宗", "黑风楼", "万宝阁"],
          region: ext.places?.current || "落石镇",
          ask: (prompt) =>
            completeText(
              "你是古风/武侠/修仙世界大事策划，仅输出一个合法 JSON 对象，不加代码块，严禁照抄知名小说原著人名。",
              prompt,
              { json: true, maxTokens: 1200, temperature: 0.8 },
            ),
        })
      : advanceWorldAutoEvents(state, {
          clock,
          cast,
          existingPortraits: existingPortraitMap(sheets),
          factions: factions.length ? factions : ["青岚宗", "黑风楼", "万宝阁"],
          region: ext.places?.current || "落石镇",
          tone: toneInfo.tone,
        });
    let nextWorldEvents = normalizeWorldEvents(ext.worldEvents);
    for (const s of res.settled) {
      if (s.knownByPlayer) {
        nextWorldEvents = appendEvents(nextWorldEvents, [
          worldAutoEventToWorldEvent(s, { round: row.currentRound || 1, knownBy: [playerName, ...s.factions] }),
        ]);
      }
    }
    const nextExt = mergeExtensions(row.extensions, {
      worldAutoEvents: res.state,
      ...(res.settled.some((s) => s.knownByPlayer) ? { worldEvents: nextWorldEvents } : {}),
    });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    return NextResponse.json({
      ok: true,
      spawnedCount: res.spawned.length,
      settledCount: res.settled.length,
      events: res.state.events.filter((e) => e.knownByPlayer).map(observedEvent),
    });
  }

  const eventId = String(body.eventId || "").trim();
  const idx = state.events.findIndex((e) => e.id === eventId);
  if (idx < 0) return NextResponse.json({ ok: false, error: "未见此事" }, { status: 404 });
  const target = state.events[idx];

  if (action === "discover") {
    const nextEvent = { ...target, knownByPlayer: true };
    const events = state.events.map((e, i) => (i === idx ? nextEvent : e));
    const prevPlaces = ext.places || { current: "落石镇", known: [], visits: {} };
    const known = prevPlaces.known.includes(target.place)
      ? prevPlaces.known
      : [...prevPlaces.known, target.place];
    const nextIntel = noteIntel(readIntel(ext.worldIntel), {
      claim: `${target.title}：${target.rumorLine}`,
      source: "打听所得",
      destination: target.place,
      value: 35,
    });
    const nextWorldEvents = appendEvents(normalizeWorldEvents(ext.worldEvents), [
      worldAutoEventToWorldEvent(nextEvent, { round: row.currentRound || 1, knownBy: [playerName] }),
    ]);
    const nextRumors = noteRumor(normalizeRumors(ext.itemRumors), {
      item: target.treasure.name,
      what: `传闻在${target.place}现世`,
      from: "打听所得",
      round: row.currentRound || 1,
      credence: "mid",
    }).list;
    const nextExt = mergeExtensions(row.extensions, {
      worldAutoEvents: { ...state, events },
      places: { ...prevPlaces, known },
      worldIntel: nextIntel,
      worldEvents: nextWorldEvents,
      itemRumors: nextRumors,
    });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    return NextResponse.json({ ok: true, event: observedEvent(nextEvent), unlockedPlace: target.place });
  }

  if (action === "guardian_act") {
    const approach = String(body.approach || "fight") as GuardianApproach;
    if (!["fight", "persuade", "dismiss", "recruit"].includes(approach)) {
      return NextResponse.json({ ok: false, error: "无效方式" }, { status: 400 });
    }
    const res = resolveGuardianApproach(target, approach, {
      playerName,
      hasLeverage: Boolean(body.hasLeverage),
      reputation: Number(body.reputation) || 0,
      offer: typeof body.offer === "string" ? body.offer : undefined,
    });
    const events = state.events.map((e, i) => (i === idx ? res.event : e));
    const patch: Record<string, unknown> = { worldAutoEvents: { ...state, events } };
    if (res.event.guardian && row.sagaId && (res.recruitedName || res.outcome === "combat" || res.outcome === "passed")) {
      const g = res.event.guardian;
      const { sheet: gSheet, item: gItem } = guardianToCharacterSheet(g, target.place, row.currentRound || 1);
      if (!sheets[g.name]) {
        const nextSheets = { ...sheets, [g.name]: gSheet };
        await prisma.gameSaga.update({ where: { id: row.sagaId }, data: { characterSheets: nextSheets as any } });
      }
      if (gItem && row.states?.[0]) {
        const curItems = Array.isArray(row.states[0].items) ? ([...(row.states[0].items as unknown[])] as GameItem[]) : [];
        if (!curItems.some((it) => it?.fieldItemId === gItem.fieldItemId)) {
          curItems.push(gItem);
          await prisma.gameState.update({ where: { id: row.states[0].id }, data: { items: curItems as any } });
        }
      }
    }
    if (res.recruitedName) {
      const party = normalizePartyMembers(ext.partyMembers);
      if (!party.includes(res.recruitedName)) patch.partyMembers = [...party, res.recruitedName];
    }
    const nextExt = mergeExtensions(row.extensions, patch);
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    return NextResponse.json({ ok: res.ok, outcome: res.outcome, line: res.line, event: observedEvent(res.event), recruitedName: res.recruitedName });
  }

  if (action === "claim_treasure") {
    const witnesses = Array.isArray(body.witnesses)
      ? body.witnesses.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    if(witnesses.some(n=>{
      const s=sheets[n] as Record<string,any>|undefined;
      return !s||n===playerName||s.dead||s.relationState?.dead||s.alive===false||
        !target.place||ext.places?.current!==target.place||(s.location||s.place||s.currentPlace||s.townVenue)!==target.place;
    }))return NextResponse.json({ok:false,error:"无此目击者"},{status:400});
    const claimed = recordTreasureClaim(target, { holder: playerName, witnesses, clock });
    const events = state.events.map((e, i) => (i === idx ? claimed : e));
    const nextExtPatch: Record<string, unknown> = { worldAutoEvents: { ...state, events } };
    if (witnesses.length > 0) {
      nextExtPatch.worldEvents = appendEvents(normalizeWorldEvents(ext.worldEvents), [{
        id: `we-claim-${claimed.id}`,
        tick: 0,
        round: row.currentRound || 1,
        scope: "local",
        place: claimed.place,
        text: `${playerName}在${claimed.place}取得了「${claimed.treasure.name}」`,
        importance: "notable",
        knownBy: [playerName, ...witnesses],
        source: "world_auto:claim",
      }]);
    }
    const nextExt = mergeExtensions(row.extensions, nextExtPatch);
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    // 真实把宝物发进最新背包（按 fieldItemId 幂等，绝不重复刷宝）
    if (row.states?.[0]) {
      const curItems = Array.isArray(row.states[0].items) ? ([...(row.states[0].items as unknown[])] as GameItem[]) : [];
      const treasureItem = materializeTreasureItem(claimed.treasure, playerName, row.currentRound || 1);
      if (!curItems.some((it) => it?.fieldItemId === treasureItem.fieldItemId)) {
        curItems.push(treasureItem);
        await prisma.gameState.update({ where: { id: row.states[0].id }, data: { items: curItems as any } });
      }
    }
    return NextResponse.json({ ok: true, event: observedEvent(claimed), witnesses: [] });
  }

  if (action === "sell_treasure") {
    const buyer = String(body.buyer || "normal_shop") as TreasureBuyerKind;
    const verdict = evaluateTreasureSale(target.treasure, buyer);
    return NextResponse.json({ ok: true, ...verdict });
  }

  return NextResponse.json({ ok: false, error: "未知动作" }, { status: 400 });
}
