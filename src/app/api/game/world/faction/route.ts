/**
 * 势力 · 认知卡与投帖（v3.41.0）
 *   GET  /api/game/world/faction?sessionId=…            → 所有势力的「角色卡」：已知与未知、你的身份、真实功绩
 *   POST { sessionId, action:"scout", name }             → 在故事里打听一个势力（一拍一次，由模型给出 1–2 条新见闻）
 *   POST { sessionId, action:"apply", name, note }       → 投帖自荐：由对方（执事/掌门）裁断——当场收 / 给差事考核 / 不收
 *
 * 没有「点一下加入」、没有「点一下记功」：加入要对方点头（语义裁断，accepted 才写进 ext.factions），
 * 功绩从真实的 NpcEvent / socialLog / 兑现的约定里算（deriveFactionContribution），位阶随真实功绩升。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { completeText } from "@/core/llm/game-client";
import {
  buildFactionCardView, buildFactionScoutPrompt, parseFactionFactsAnswer,
  buildFactionApplyPrompt, parseFactionApplyAnswer,
  addFactionFacts, patchFactionLore, pushFactionApplication, normalizeFactionLore,
  standingOf, type FactionCardView,
} from "@/core/game/faction-lore";
import { deriveFactionsFromSheets, normalizeMyFactions, type FactionInfo } from "@/core/game/world-factions";
import { factionWorldDossier, fuseFactionInfos } from "@/core/game/faction-world";
import { normalizeAcquaintances, mergeAcquaintanceEdges, deriveAcquaintanceEdges, acquaintancesOf } from "@/core/game/world-acquaintance";
import { appendEvent, normalizeNpcEvents } from "@/core/game/world-memory";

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
      id: true, extensions: true, currentRound: true,
      saga: { select: { playAsName: true, characterSheets: true, sourceSnapshot: true } },
    },
  });
}

function sheetsOf(saga: AnyRec | null | undefined): Record<string, AnyRec> {
  const s = saga?.characterSheets;
  return s && typeof s === "object" && !Array.isArray(s) ? (s as Record<string, AnyRec>) : {};
}

function factionInfosOf(sheets: Record<string, AnyRec>, ext: ReturnType<typeof parseExtensions>, snapshot?: unknown): FactionInfo[] {
  // v3.42.0：世界卡（设定层面）与人物卡（此刻）融合——世界卡写着的主事人与门里人补回来，人物卡补当下的人
  const derived = fuseFactionInfos(deriveFactionsFromSheets(sheets), snapshot);
  const byName = new Map<string, FactionInfo>();
  for (const f of derived) byName.set(f.name, f);
  for (const m of ext.factions || []) {
    if (!byName.has(m.name)) byName.set(m.name, { name: m.name, members: [], leaders: [] });
  }
  for (const l of ext.factionLore || []) {
    if (!byName.has(l.name)) byName.set(l.name, { name: l.name, members: [], leaders: [] });
  }
  return Array.from(byName.values());
}

function knownNamesOf(session: AnyRec, ext: ReturnType<typeof parseExtensions>, playerName: string): string[] {
  try {
    const present = ext.places && Array.isArray((ext.places as any).present) ? (ext.places as any).present : [];
    const edges = mergeAcquaintanceEdges(
      normalizeAcquaintances(ext.acquaintances),
      deriveAcquaintanceEdges({
        playerName, round: session.currentRound || 0,
        present: Array.isArray((ext.places as any)?.present) ? (ext.places as any).present : undefined,
        threads: ext.threads, events: ext.npcEvents, socialLog: ext.socialLog, links: ext.links,
        setup: (session.saga as AnyRec | null)?.sourceSnapshot,
      })
    );
    const list = acquaintancesOf(edges, playerName);
    return Array.from(new Set([...list, playerName]));
  } catch {
    return [playerName];
  }
}

function viewsOf(session: AnyRec, ext: ReturnType<typeof parseExtensions>, playerName: string): FactionCardView[] {
  const sheets = sheetsOf(session.saga);
  const known = knownNamesOf(session, ext, playerName);
  const snapshot = (session.saga as AnyRec | null)?.sourceSnapshot;
  return factionInfosOf(sheets, ext, snapshot).map((info) =>
    buildFactionCardView({
      info, lore: ext.factionLore, mine: ext.factions, playerName,
      knownNames: known, events: ext.npcEvents, socialLog: ext.socialLog, promises: ext.promises,
      world: factionWorldDossier(info.name, snapshot),
      sheets,
    })
  );
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await load(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const playerName = session.saga?.playAsName || "";
    return NextResponse.json({
      ok: true, playerName, round: session.currentRound || 0,
      factions: viewsOf(session, ext, playerName),
      note: "这些都是别人门里的事：你只知道你听过的、见过的。想多知道一些，要么在故事里跟门中人打交道，要么托人打听。",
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
    const action = String(body?.action || "").trim();
    const name = String(body?.name || "").trim();
    if (!sessionId || !name) return NextResponse.json({ ok: false, error: "缺少 sessionId / name" }, { status: 400 });
    const session = await load(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const playerName = session.saga?.playAsName || "";
    if (!playerName) return NextResponse.json({ ok: false, error: "上帝视角 / 未扮演任何角色，不能投帖或打听——先切回沉浸或指定一个角色" }, { status: 400 });
    const round = session.currentRound || 0;
    const sheets = sheetsOf(session.saga);
    const mine = normalizeMyFactions(ext.factions);
    const lore = normalizeFactionLore(ext.factionLore);
    const snapshot = (session.saga as AnyRec | null)?.sourceSnapshot;
    const infos = factionInfosOf(sheets, ext, snapshot);
    const info = infos.find((f) => f.name === name);
    if (!info) return NextResponse.json({ ok: false, error: `没听过「${name}」这股势力——故事里没走到、没听人提起过的地方，谈不上投帖或打听。` }, { status: 404 });
    const loreOne = lore.find((l) => l.name === name);
    const standing = standingOf(name, mine, lore);
    const view = buildFactionCardView({
      info, lore, mine, playerName, knownNames: knownNamesOf(session, ext, playerName),
      events: ext.npcEvents, socialLog: ext.socialLog, promises: ext.promises,
      world: factionWorldDossier(name, snapshot),
      sheets,
    });

    // ── 打听 ────────────────────────────────────────────────────────────
    if (action === "scout") {
      if (loreOne?.lastScoutRound === round && round > 0) {
        return NextResponse.json({ ok: false, error: "这一拍已经打听过了——故事往前走一拍，才能再听到新消息。" }, { status: 429 });
      }
      const pr = buildFactionScoutPrompt({
        playerName, standing, round,
        faction: {
          name, leader: view.leader,
          members: info.members,
          selfImage: loreOne?.selfImage, outsiderView: loreOne?.outsiderView, creed: loreOne?.creed,
          facts: (loreOne?.facts || []).map((f) => f.text),
        },
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 260 }).catch(() => "");
      const got = parseFactionFactsAnswer(raw);
      let nextLore = lore;
      if (got.length) {
        const insider = standing === "member";
        // 第一条自述补全「门内自述」/「外人眼里」，第二条补「宗旨门规」
        const first = got[0];
        if (insider && first.kind === "self" && !loreOne?.selfImage) {
          nextLore = patchFactionLore(nextLore, name, { selfImage: first.text.slice(0, 120) }, round);
          if (got[1]) nextLore = patchFactionLore(nextLore, name, { creed: got[1].text.slice(0, 120) }, round);
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        } else if (!insider && first.kind !== "self" && first.kind !== "event" && !loreOne?.outsiderView) {
          nextLore = patchFactionLore(nextLore, name, { outsiderView: first.text.slice(0, 120) }, round);
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        } else {
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        }
      }
      nextLore = patchFactionLore(nextLore, name, { lastScoutRound: round }, round);
      const nextExt = mergeExtensions(session.extensions, { factionLore: nextLore });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      const parsedExt = parseExtensions(nextExt);
      const nextView = viewsOf(session, parsedExt, playerName).find((v) => v.name === name) || null;
      return NextResponse.json({ ok: true, facts: got, view: nextView });
    }

    // ── 投帖自荐（语义裁断） ───────────────────────────────────────────────
    if (action === "apply") {
      if (standing === "member") return NextResponse.json({ ok: false, error: `你已经是「${name}」的人了。` }, { status: 400 });
      const lastApp = loreOne?.applications?.[loreOne.applications.length - 1];
      if (lastApp && lastApp.round === round && round > 0) {
        return NextResponse.json({ ok: false, error: "这一拍已经投过帖了——对方的答复已经给了，先过完这一拍。" }, { status: 429 });
      }
      const note = String(body?.note || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const recentRows = await prisma.gameState.findMany({ where: { sessionId }, orderBy: { round: "desc" }, take: 2, select: { narrative: true } }).catch(() => []);
      const recentNarrative = recentRows.map((r) => String((r as AnyRec).narrative || "")).reverse().join("\n").slice(-700);
      const mySheet: AnyRec = sheets[playerName] || {};
      const relRows: Array<{ name: string; relation: string }> = [];
      for (const k of ext.links || []) {
        if (k.a !== playerName && k.b !== playerName) continue;
        const other = k.a === playerName ? k.b : k.a;
        if (!info.members.includes(other)) continue;
        relRows.push({ name: other, relation: `${k.bond || "相识"}（${k.status || ""}）` });
      }
      const pr = buildFactionApplyPrompt({
        playerName, round, note, recentNarrative,
        faction: {
          name, leader: view.leader, members: info.members,
          selfImage: loreOne?.selfImage, outsiderView: loreOne?.outsiderView, creed: loreOne?.creed,
          facts: (loreOne?.facts || []).map((f) => f.text),
        },
        playerSheet: {
          title: mySheet.title, role: mySheet.role,
          background: mySheet.background || mySheet.brief || "",
          abilities: mySheet.abilities, cultivation: mySheet.cultivation,
        },
        relations: relRows,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.7, maxTokens: 320 }).catch(() => "");
      const decision = parseFactionApplyAnswer(raw);
      if (!decision) return NextResponse.json({ ok: false, error: "对方没有给出明确的答复（模型回复无法解析）——请再投一次帖。" }, { status: 502 });

      const app = {
        round, decision: decision.decision,
        ...(decision.rank ? { rank: decision.rank } : {}),
        reason: decision.reason,
        ...(decision.task ? { task: decision.task } : {}),
        ...(note ? { note } : {}),
      };
      let nextLore = pushFactionApplication(lore, name, app);
      let nextMine = mine;
      let nextNpcEvents = normalizeNpcEvents(ext.npcEvents);
      if (decision.decision === "accepted") {
        const rank = decision.rank || "外门弟子";
        if (!nextMine.some((m) => m.name === name)) {
          nextMine = [...nextMine, { name, contribution: 0, rank, joinedRound: round }];
        }
        nextNpcEvents = appendEvent(nextNpcEvents, {
          line: `${playerName}向${name}投帖自荐，被收下了——授${rank}。`,
          kind: "meet", who: [playerName, ...(view.leader ? [view.leader] : [])], knownBy: [playerName, ...(view.leader ? [view.leader] : [])],
          round, weight: "notable", seed: hashStr(`${session.id}-fac-apply-${name}-${round}`),
        });
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖入门，被授${rank}。`, kind: "deed" }], round);
      } else if (decision.decision === "trial") {
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖未成，被给了差事：${decision.task || "先办成一件事"}。`, kind: "deed" }], round);
      } else {
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖被拒：${decision.reason}`, kind: "deed" }], round);
      }
      const patch: AnyRec = { factionLore: nextLore, npcEvents: nextNpcEvents };
      if (decision.decision === "accepted") patch.factions = nextMine;
      const nextExt = mergeExtensions(session.extensions, patch);
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      const parsedExt = parseExtensions(nextExt);
      const nextView = viewsOf(session, parsedExt, playerName).find((v) => v.name === name) || null;
      return NextResponse.json({ ok: true, decision, application: app, view: nextView });
    }

    return NextResponse.json({ ok: false, error: "不认识的操作" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 240) }, { status: 500 });
  }
}
