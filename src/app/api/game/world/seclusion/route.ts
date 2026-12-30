/**
 * 闭关 · 跳转岁月（v3.41.0 重做）
 *   GET  /api/game/world/seclusion?sessionId=…
 *        → 年龄/寿元、修为境界、能不能真的备齐三样（护法/禁制阵法/辟谷丹药，逐个去查真人真物）、威胁名单、上次记录
 *   POST { sessionId, years?, months?, totalMonths?, focus?, guards?, wards?, pills? }
 *        → 可闭 1 个月 – 300 年；按月结算。
 *
 * v3.41.0 修的三件事（斯瑞："我直接闭关11年结果真的11年，而且外界也不知道11年过去了，我也没成长"）：
 *  ① 真成长：修为点写进人物卡（cultivation.points / realm），并前置进 background（〔修为：…〕），正文提示词能看见；
 *     破境时返回 breakthrough，界面上写「破境：筑基」。年龄 ageYears 与寿元 lifespanYears 一起写回。
 *  ② 真岁月：clock.day 直接跳到 newDay；所有人物卡里能读到的年龄一并变老；图谋、心愿期限随之推进。
 *  ③ 外界真有变化：请「史官」按经过的时间推演 0–3 件真正的大事（宗主更替/战争/气运/秘境现世），
 *     写进 worldEvents（importance:"major"，source:"chronicle:seclusion"）——出关后正文的「世界事实」会按信息差带出来；
 *     涉及势力的，更新其认知卡（首领更替、大事记）；发现新秘境的，登记进已知地点。
 *  另：三样准备不再由前端勾了就信——护法要「在场且关系够近（知交/道侣/生死之交/亲随）」，
 *     阵法要身上有阵盘阵旗/自己懂，辟谷丹药要背包里真有（闭关时吃掉一份）。没有就不能勾。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions, type SeclusionRecord } from "@/core/game/session-extensions";
import { advancePlots, plotsTargeting } from "@/core/game/world-plots";
import {
  resolveSeclusion, lifespanOfSheet, cultivationRealmOf, formatDuration,
  SECLUSION_MAX_YEARS, SECLUSION_MAX_MONTHS, totalMonthsOf, type SeclusionThreat,
} from "@/core/game/seclusion";
import {
  addCombatInsight,
  advanceArtMastery,
  attemptManualComprehension,
  attemptVoidEnlightenment,
  canUseMonthlyCultivation,
  extractManualItems,
  markMonthlyCultivationUsed,
  normalizeCultivationState,
  syncArtsToCharacterSheet,
} from "@/core/game/seclusion-cultivation";
import { normalizeClock } from "@/core/game/world-clock";
import { buildChroniclePrompt, parseChronicleAnswer, chronicleToWorldEvent, mergeChronicleEvents } from "@/core/game/world-chronicle";
import { normalizeWorldEvents } from "@/core/game/world-events";
import { appendEvent, normalizeNpcEvents } from "@/core/game/world-memory";
import { deriveFactionsFromSheets, normalizeMyFactions } from "@/core/game/world-factions";
import { addFactionFacts, patchFactionLore, normalizeFactionLore } from "@/core/game/faction-lore";
import { playerRelationships } from "@/core/game/bond-stage";
import { completeText } from "@/core/llm/game-client";
import { formatCalendarDay } from "@/core/game/world-clock";

export const dynamic = "force-dynamic";

type AnyRec = Record<string, any>;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

async function load(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, sagaId: true, extensions: true, currentRound: true,
      saga: { select: { playAsName: true, characterSheets: true, sourceSnapshot: true } },
    },
  });
}

function sheetsOf(saga: AnyRec | null | undefined): Record<string, AnyRec> {
  const s = saga?.characterSheets;
  return s && typeof s === "object" && !Array.isArray(s) ? (s as Record<string, AnyRec>) : {};
}

function itemsOf(raw: unknown): AnyRec[] {
  let v: any = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (Array.isArray(v)) return v.filter((x) => x && typeof x === "object");
  if (v && typeof v === "object" && Array.isArray((v as any).items)) return (v as any).items.filter((x: any) => x && typeof x === "object");
  return [];
}

function isPlayersItem(it: AnyRec, playerName: string): boolean {
  const o = String(it?.owner ?? it?.holder ?? "").trim();
  if (!o) return true;
  return o === playerName || o === "主角" || o === "你" || o === "player" || o === "玩家";
}

function presentNamesOfScene(sceneRes: any): string[] {
  const p = sceneRes?.scene?.present;
  return Array.isArray(p) ? p.map((x: any) => String(typeof x === "string" ? x : x?.name || "").trim()).filter(Boolean) : [];
}

function threatsOf(ext: ReturnType<typeof parseExtensions>, playerName: string): SeclusionThreat[] {
  const out: SeclusionThreat[] = [];
  for (const p of plotsTargeting(ext.plots, playerName)) {
    out.push({ label: `${p.owner}${p.allies.length ? `与${p.allies.join("、")}` : ""}的图谋「${p.goal}」`, weight: p.progress >= 60 ? 2 : 1 });
  }
  for (const k of ext.links || []) {
    if (k.bond !== "enemy" && k.bond !== "rival") continue;
    if (k.a !== playerName && k.b !== playerName) continue;
    const other = k.a === playerName ? k.b : k.a;
    out.push({ label: other, weight: k.bond === "enemy" ? 2 : 1 });
  }
  return out;
}

interface Inspection {
  session: NonNullable<Awaited<ReturnType<typeof load>>>;
  ext: ReturnType<typeof parseExtensions>;
  playerName: string;
  sheets: Record<string, AnyRec>;
  ageYears: number;
  lifespanYears: number;
  day: number;
  items: AnyRec[];
  stateId: string | null;
  avail: {
    guards: { ok: boolean; names: string[]; reason: string };
    wards: { ok: boolean; source: string; reason: string };
    pills: { ok: boolean; items: Array<{ name: string; quantity: number }>; reason: string };
  };
}

const WARD_RE = /阵|禁制|结界|符阵|阵盘|阵旗|护山/;
const PILL_RE = /辟谷|丹|丸|灵果|仙果|露|干粮|口粮/;

async function inspect(sessionId: string): Promise<Inspection | null> {
  const session = await load(sessionId);
  if (!session) return null;
  const ext = parseExtensions(session.extensions);
  const playerName = session.saga?.playAsName || "";
  const sheets = sheetsOf(session.saga);
  const { ageYears, lifespanYears } = lifespanOfSheet(sheets[playerName]);
  const day = ext.clock?.day ?? 1;
  let state: AnyRec | null = null;
  try {
    state = await prisma.gameState.findFirst({ where: { sessionId }, orderBy: { round: "desc" }, select: { id: true, items: true, narrative: true } });
  } catch { state = null; }
  const items = itemsOf((state as AnyRec | null)?.items);
  let present: string[] = [];
  try {
    const mod: any = await import("@/lib/game-scene");
    const sceneRes = await mod.loadScene(sessionId);
    present = presentNamesOfScene(sceneRes);
  } catch { present = []; }

  // 护法：在场、不是自己、关系够近（道侣/生死之交/知交/亲随师徒）
  const rows = playerRelationships({ playerName, links: ext.links, events: ext.npcEvents });
  const guardNames = rows.filter((r) => {
    if ((r as any).stage === "close" || (r as any).stage === "vow") return true;
    const bond = String((r as any).bond || "");
    return ["lover", "sworn", "kin", "master", "disciple", "ally"].includes(bond);
  }).map((r) => r.name);
  const presentGuards = present.filter((n) => n !== playerName && guardNames.includes(n));
  const guards = {
    ok: presentGuards.length > 0,
    names: presentGuards,
    reason: presentGuards.length ? `在场且肯为你守关：${presentGuards.join("、")}` : "身边没有肯为你守关的人——护法须在场，且是你信得过、也信得过你的人（知交/道侣/生死之交/亲随）。",
  };

  // 禁制阵法：身上真有阵盘/阵旗/禁制符之类，或人物设定里写明自己懂阵法禁制
  const mySheet = sheets[playerName] || {};
  const sheetText = [mySheet.title, mySheet.role, mySheet.background, mySheet.abilities].map((x) => (typeof x === "string" ? x : JSON.stringify(x || ""))).join(" ");
  const wardItem = items.find((it) => isPlayersItem(it, playerName) && WARD_RE.test(String(it?.name || "")) && (Number(it?.quantity) || 0) > 0);
  const knowsWard = WARD_RE.test(sheetText) && !/不会|不懂|不谙/.test(sheetText);
  const wards = {
    ok: !!wardItem || knowsWard,
    source: wardItem ? `随身之物：${wardItem.name}` : knowsWard ? "自身所学：阵道禁制" : "",
    reason: wardItem || knowsWard ? "" : "你手上没有阵盘、阵旗或禁制符，人物卡里也没写你懂阵道禁制——洞府守不住。",
  };

  // 辟谷丹药：背包里真有（辟谷丹/灵果/丹药/干粮），闭关时吃掉一份
  const pillItems = items.filter((it) => isPlayersItem(it, playerName) && PILL_RE.test(String(it?.name || "")) && (Number(it?.quantity) || 0) > 0);
  const pills = {
    ok: pillItems.length > 0,
    items: pillItems.map((it) => ({ name: String(it.name || ""), quantity: Number(it.quantity) || 1 })),
    reason: pillItems.length ? `随身带得：${pillItems.map((it) => `${it.name}×${Number(it.quantity) || 1}`).join("、")}` : "背包里没有辟谷丹、灵果一类能顶很久的东西——凡胎扛不住那么多年不食。",
  };

  return { session, ext, playerName, sheets, ageYears, lifespanYears, day, items, stateId: (state as AnyRec | null)?.id || null, avail: { guards, wards, pills } };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const ins = await inspect(sessionId);
    if (!ins) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ps: AnyRec = ins.sheets[ins.playerName] || {};
    const points = Number(ps?.cultivation?.points) || Number(ps?.cultivationPoints) || 0;
    const realmInfo = cultivationRealmOf(points);
    const remainingYears = Math.max(0, ins.lifespanYears - ins.ageYears);
    const cultState = normalizeCultivationState(ins.ext.cultivationState);
    const clock = normalizeClock(ins.ext.clock);
    const monthlyLock = canUseMonthlyCultivation(cultState, clock);
    const manuals = extractManualItems(ins.items, ins.playerName);
    return NextResponse.json({
      ok: true, playerName: ins.playerName, ageYears: ins.ageYears, lifespanYears: ins.lifespanYears,
      remainingYears, remainingMonths: Math.round(remainingYears * 12),
      day: ins.day, maxYears: SECLUSION_MAX_YEARS, maxMonths: SECLUSION_MAX_MONTHS,
      threats: threatsOf(ins.ext, ins.playerName),
      availability: ins.avail,
      cultivation: { points, ...realmInfo },
      monthlyLock,
      manuals,
      arts: cultState.arts,
      insights: cultState.insights,
      combatCount: cultState.combatCount,
      manualCooldowns: cultState.manualCooldowns,
      last: ins.ext.seclusion || null,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    let body: AnyRec;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
    const sessionId = String(body?.sessionId || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const ins = await inspect(sessionId);
    if (!ins) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const { session, ext, playerName, sheets, ageYears, lifespanYears, day, avail } = ins;
    if (!playerName) return NextResponse.json({ ok: false, error: "上帝视角 / 未扮演任何角色，无法闭关——先切回沉浸或指定一个角色" }, { status: 400 });

    const action = String(body?.action || "seclude").trim();
    const clock = normalizeClock(ext.clock);
    const cultState = normalizeCultivationState(ext.cultivationState);

    // 记录实战 / 游历感悟（不占用月度静修硬锁）
    if (action === "record_combat") {
      const nextCult = addCombatInsight(
        cultState,
        Math.max(1, Math.min(20, Math.trunc(Number(body?.insights) || 3))),
        String(body?.note || "实战心得").slice(0, 32),
        Math.max(0, Math.min(5, Math.trunc(Number(body?.combats) || 1))),
      );
      const nextExt = mergeExtensions(session.extensions, { cultivationState: nextCult });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      return NextResponse.json({ ok: true, insights: nextCult.insights, combatCount: nextCult.combatCount });
    }

    // 秘籍参悟 / 虚空悟道 / 本事升阶 / 闭关 —— 全项共用「每月最多 1 次」硬锁
    const lock = canUseMonthlyCultivation(cultState, clock);
    if (!lock.ok) {
      return NextResponse.json({ ok: false, error: lock.reason, monthlyLock: lock }, { status: 409 });
    }

    if (action === "comprehend") {
      const manuals = extractManualItems(ins.items, playerName);
      const manualName = String(body?.manualName || "").trim();
      const hit = manuals.find((m) => m.name === manualName);
      if (!hit) return NextResponse.json({ ok: false, error: "行囊里没有这卷秘籍。" }, { status: 400 });
      const res = attemptManualComprehension(cultState, { manualName: hit.name, desc: hit.description, clock });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.reason }, { status: 409 });
      const nextExt = mergeExtensions(session.extensions, { cultivationState: res.state });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      if (res.succeeded && session.sagaId) {
        const nextSheets = { ...sheets, [playerName]: syncArtsToCharacterSheet(sheets[playerName], res.state.arts) };
        await prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } });
      }
      return NextResponse.json({
        ok: true,
        action: "comprehend",
        succeeded: res.succeeded,
        art: res.art,
        cooldownMonths: res.cooldownMonths,
        reason: res.reason || (res.art ? `悟得「${res.art.name} · ${res.art.mastery}」` : "参悟完毕"),
        monthlyLock: canUseMonthlyCultivation(res.state, clock),
        arts: res.state.arts,
        insights: res.state.insights,
        manualCooldowns: res.state.manualCooldowns,
      });
    }

    if (action === "void_enlighten") {
      const res = attemptVoidEnlightenment(cultState, { clock });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.reason }, { status: 409 });
      const nextExt = mergeExtensions(session.extensions, { cultivationState: res.state });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      if (res.succeeded && session.sagaId) {
        const nextSheets = { ...sheets, [playerName]: syncArtsToCharacterSheet(sheets[playerName], res.state.arts) };
        await prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } });
      }
      return NextResponse.json({
        ok: true,
        action: "void_enlighten",
        succeeded: res.succeeded,
        art: res.art,
        reason: res.reason || (res.art ? `虚空悟得「${res.art.name} · ${res.art.mastery}」` : "枯坐无所得"),
        monthlyLock: canUseMonthlyCultivation(res.state, clock),
        arts: res.state.arts,
        insights: res.state.insights,
      });
    }

    if (action === "upgrade_art") {
      const artName = String(body?.artName || "").trim();
      const res = advanceArtMastery(cultState, { artName, clock });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.reason }, { status: 400 });
      const nextExt = mergeExtensions(session.extensions, { cultivationState: res.state });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      if (session.sagaId) {
        const nextSheets = { ...sheets, [playerName]: syncArtsToCharacterSheet(sheets[playerName], res.state.arts) };
        await prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } });
      }
      return NextResponse.json({
        ok: true,
        action: "upgrade_art",
        artName,
        previousMastery: res.previousMastery,
        newMastery: res.newMastery,
        reason: `「${artName}」精进至${res.newMastery}`,
        monthlyLock: canUseMonthlyCultivation(res.state, clock),
        arts: res.state.arts,
      });
    }

    // 准备三样：前端求了，也要真备得齐；没有就明说，不硬上
    if (body?.guards === true && !avail.guards.ok) return NextResponse.json({ ok: false, error: `没有可用的护法：${avail.guards.reason}` }, { status: 400 });
    if (body?.wards === true && !avail.wards.ok) return NextResponse.json({ ok: false, error: `没有可用的禁制阵法：${avail.wards.reason}` }, { status: 400 });
    if (body?.pills === true && !avail.pills.ok) return NextResponse.json({ ok: false, error: `没有可用的辟谷丹药：${avail.pills.reason}` }, { status: 400 });
    const prep = { guards: body?.guards === true && avail.guards.ok, wards: body?.wards === true && avail.wards.ok, pills: body?.pills === true && avail.pills.ok };

    const totalMonths = totalMonthsOf(body?.years, body?.months, body?.totalMonths);
    const focus = String(body?.focus || "").slice(0, 40);
    const seed = hashStr(session.id);
    const threats = threatsOf(ext, playerName);
    const outcome = resolveSeclusion({ totalMonths, ageYears, lifespanYears, prep, threats, focus, seed, day });
    const newClock = { ...(ext.clock || { day: 1, period: 0 }), day: outcome.newDay };
    const round = session.currentRound || 0;

    // ── ① 成长：修为点、境界、年龄写进人物卡 ─────────────────────────
    const nextSheets: Record<string, AnyRec> = { ...sheets };
    const ps: AnyRec = { ...(sheets[playerName] || {}) };
    const prevPoints = Number(ps?.cultivation?.points) || Number(ps?.cultivationPoints) || 0;
    const gain = Math.max(0, outcome.cultivationGain);
    const newPoints = prevPoints + gain;
    const realmInfo = cultivationRealmOf(newPoints);
    const prevRealm = cultivationRealmOf(prevPoints).realm;
    const breakthrough = realmInfo.realm !== prevRealm ? realmInfo.realm : "";
    ps.ageYears = outcome.ageAfter;
    ps.lifespanYears = lifespanYears;
    ps.cultivation = { points: newPoints, realm: realmInfo.realm };
    const prefix = `〔修为：${realmInfo.realm} · 功力 ${newPoints}${realmInfo.nextAt ? `/${realmInfo.nextAt}` : ""}〕`;
    const oldBg = String(ps.background || ps.brief || "").replace(/^〔修为：[^〕]*〕\s*/, "");
    ps.background = `${prefix}${oldBg}`;
    const expLine = outcome.kind === "died"
      ? `闭关 ${formatDuration(outcome.monthsElapsed)}：寿元耗尽，坐化于洞府（龄 ${outcome.ageAfter} 岁）。`
      : `闭关 ${formatDuration(outcome.monthsElapsed)}${outcome.kind === "interrupted" ? `（被${outcome.interruptedBy}打断）` : ""}：${realmInfo.realm}${breakthrough ? `（破境：${prevRealm}→${breakthrough}）` : ""}，功力 +${gain}。`;
    ps.experiences = Array.isArray(ps.experiences) ? [...ps.experiences.slice(-39), expLine] : [expLine];
    if (outcome.kind === "died") ps.alive = false;
    nextSheets[playerName] = ps;

    // 外界也跟着老：能读到的年龄一起往前推
    const yearsPassed = Math.floor(outcome.monthsElapsed / 12);
    if (yearsPassed > 0) {
      for (const [name, sh] of Object.entries(nextSheets)) {
        if (name === playerName || !sh || typeof sh !== "object") continue;
        const s: AnyRec = { ...sh };
        if (typeof s.ageYears === "number" && Number.isFinite(s.ageYears)) s.ageYears = Math.round(s.ageYears + yearsPassed);
        else if (typeof s.age === "number" && Number.isFinite(s.age)) s.age = Math.round(s.age + yearsPassed);
        else if (typeof s.age === "string" && /^\s*\d+\s*岁?\s*$/.test(s.age)) s.age = `${(parseInt(s.age, 10) || 0) + yearsPassed}岁`;
        nextSheets[name] = s;
      }
    }

    // 辟谷丹药：真正吃掉一份
    let nextItems = ins.items;
    if (prep.pills && avail.pills.items.length) {
      const targetName = avail.pills.items[0].name;
      nextItems = ins.items.map((it) => {
        if (String(it?.name || "") !== targetName || !isPlayersItem(it, playerName)) return it;
        const q = (Number(it.quantity) || 1) - 1;
        return { ...it, quantity: q };
      }).filter((it) => (Number(it.quantity) || 0) > 0 || !PILL_RE.test(String(it?.name || "")));
    }

    // ── ② 外界真有变化：史官按经过的时间写 0–3 件真正的大事 ─────────────
    const factions = deriveFactionsFromSheets(nextSheets as any);
    const factionNames = factions.map((f) => f.name);
    const snap: AnyRec = (session.saga as AnyRec | null)?.sourceSnapshot && typeof (session.saga as AnyRec).sourceSnapshot === "object" ? ((session.saga as AnyRec).sourceSnapshot as AnyRec) : {};
    const existingEvents = normalizeWorldEvents(ext.worldEvents);
    const recentMajor = existingEvents.filter((e) => e.importance === "major").slice(-8).map((e) => e.text);
    const elapsedLabel = `${formatDuration(outcome.monthsElapsed)}（第 ${round} 拍 → 出关之日为${formatCalendarDay(outcome.newDay)}）`;
    let drafts: ReturnType<typeof parseChronicleAnswer> = [];
    try {
      const pr = buildChroniclePrompt({
        bookName: String(snap.bookName || "此方世界"),
        worldview: String(snap.synopsis || "").slice(0, 900),
        factions: factions.map((f) => ({ name: f.name, leader: f.leaders[0], members: f.members.slice(0, 8) })),
        situation: `主角${playerName}${outcome.kind === "died" ? "在洞府中坐化" : outcome.kind === "interrupted" ? "闭关中途被破关打断" : "闭关出关"}；出关时天下已过了 ${formatDuration(outcome.monthsElapsed)}。`,
        elapsedLabel,
        recent: recentMajor,
        max: 3,
        expectChange: outcome.monthsElapsed >= 12,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 420 }).catch(() => "");
      drafts = parseChronicleAnswer(raw, factionNames);
    } catch { drafts = []; }
    const incoming = drafts.map((d) => chronicleToWorldEvent(d, { round: round + 1, tick: (ext.sim?.tick || 0) + Math.max(1, Math.ceil(outcome.monthsElapsed / 12)), day: outcome.newDay, source: "seclusion" }));
    const nextWorldEvents = incoming.length ? mergeChronicleEvents(existingEvents, incoming) : existingEvents;

    // 势力认知：首领更替 / 大事记 写进势力卡
    let nextLore = normalizeFactionLore(ext.factionLore);
    let nextPlaces = ext.places;
    for (const d of drafts) {
      const fact = { text: `${d.title}：${d.detail}`.slice(0, 140), kind: "event" as const };
      if (d.faction) {
        nextLore = addFactionFacts(nextLore, d.faction, [fact], round + 1);
        if (d.kind === "leader" && d.newLeader) nextLore = patchFactionLore(nextLore, d.faction, { leader: d.newLeader }, round + 1);
      }
      const newPlace = d.newPlace || (d.kind === "realm" ? d.place : "");
      if (newPlace && nextPlaces) {
        const known = Array.isArray((nextPlaces as any).known) ? (nextPlaces as any).known : [];
        if (!known.includes(newPlace)) nextPlaces = { ...(nextPlaces as any), known: [...known, newPlace] } as any;
      }
    }

    // 主角自己的经历里也记一笔（witness，notable）
    let nextNpcEvents = normalizeNpcEvents(ext.npcEvents);
    for (const d of drafts) {
      nextNpcEvents = appendEvent(nextNpcEvents, {
        line: `出关闻讯：${d.title}——${d.detail}`.slice(0, 120),
        kind: "witness",
        who: [playerName],
        knownBy: [playerName],
        round: round + 1,
        weight: "notable",
        seed: hashStr(`${session.id}-secl-${d.kind}-${d.title}`),
      });
    }

    const record: SeclusionRecord = {
      at: new Date().toISOString(), years: yearsPassed, kind: outcome.kind,
      reason: outcome.reason, diary: outcome.diary, newDay: outcome.newDay,
    };
    const nextPlots = advancePlots(ext.plots, Math.min(12, Math.max(1, Math.ceil(outcome.monthsElapsed / 6))));
    const nextCultState = markMonthlyCultivationUsed(cultState, newClock);
    const nextExt = mergeExtensions(session.extensions, {
      clock: newClock, plots: nextPlots, seclusion: record,
      cultivationState: nextCultState,
      worldEvents: nextWorldEvents,
      npcEvents: nextNpcEvents,
      factionLore: nextLore,
      ...(nextPlaces ? { places: nextPlaces } : {}),
    });

    // 落库：会话扩展 + 人物卡 + 背包
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    if (session.sagaId) await prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } });
    if (prep.pills && ins.stateId) await prisma.gameState.update({ where: { id: ins.stateId }, data: { items: nextItems as any } });

    return NextResponse.json({
      ok: true,
      outcome: {
        ...outcome,
        realm: realmInfo.realm, previousRealm: prevRealm, breakthrough,
        points: newPoints, nextAt: realmInfo.nextAt, progressPct: realmInfo.progressPct,
        // 给界面直接用的旧字段
        gainPct: outcome.gainPct,
      },
      chronicle: drafts,
      day: outcome.newDay,
      ageYears: outcome.ageAfter,
      lifespanYears,
      cultivation: { points: newPoints, ...realmInfo },
      prepUsed: prep,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 240) }, { status: 500 });
  }
}
