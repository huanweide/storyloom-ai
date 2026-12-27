/**
 * 详细互动（v3.43.0）——角色卡升级版：双修 / 结缘 / 论道提升 / 索要 / 洞房大婚
 *
 *   GET  /api/game/world/bond?sessionId=…&with=某人   读现状（关系名分、修为、情分、可选名分）
 *   POST { sessionId, with, action, bond? }            结一手并落账
 *
 * 结算数字全在 core/game/detailed-bond.ts 的纯函数里；这里只负责读档、落库、回话：
 *   结缘 / 洞房大婚 → ext.links 的关系种别（lover / master / disciple / sworn / spouse）+ npcEvents
 *   修为到账       → saga.characterSheets[主角].cultivation = { points, realm }
 *   索要所得       → 最新一轮 GameState.items 追加一件（source: 「某某所赠」）
 *   v3.44.0 双修   → ext.repute 的声望 / 堕落 / 双修人物统计
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { findLink, linkKey, setBond, type ContactLink } from "@/core/game/world-contacts";
import { appendEvent } from "@/core/game/world-memory";
import { playerRelationships } from "@/core/game/bond-stage";
import { cultivationRealmOf } from "@/core/game/seclusion";
import { applyDualRepute, describeReputeChanges, femaleResolverFromSheets, normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import {
  DETAIL_ACTIONS,
  bondChoicesFor,
  detailedBondOfKind,
  kindLabel,
  settleDetailedAction,
  type DetailActionId,
  type DetailedBondId,
} from "@/core/game/detailed-bond";

export const dynamic = "force-dynamic";

type AnyRec = Record<string, any>;
const asRec = (v: unknown): AnyRec => (v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {});

import {pointsOfCard} from "@/core/game/practice"
import {refreshPower} from "@/core/game/power-server"
import {settleGrowthCards} from "@/core/game/practice-server"
function pointsOf(sheet:unknown){return pointsOfCard(asRec(sheet))}

function loadSession(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      sagaId: true,
      currentRound: true,
      extensions: true,
      saga: { select: { id: true, playAsName: true, characterSheets: true } },
    },
  });
}

type LoadedSession = NonNullable<Awaited<ReturnType<typeof loadSession>>>;

function loadView(session: LoadedSession, target: string) {
  const ext = parseExtensions(session.extensions);
  const me = (session.saga?.playAsName || "").trim() || "你";
  const sheets = asRec(session.saga?.characterSheets);
  const pSheet = asRec(sheets[me]);
  const tSheet = asRec(sheets[target]);
  const kind = findLink(ext.links, me, target)?.bond || "acquaintance";
  const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
  const row = rows.find((r) => r.name === target);
  const pts = pointsOf(pSheet);
  const info = cultivationRealmOf(pts);
  const tInfo = cultivationRealmOf(pointsOf(tSheet));
  const isFemale = femaleResolverFromSheets(sheets);
  const myRep = reputeOf(ext.repute, me);
  const tRep = reputeOf(ext.repute, target);
  return {
    me,
    round: session.currentRound || 0,
    bond: { kind, detailed: detailedBondOfKind(kind), label: kindLabel(kind) },
    score: row?.score ?? 0,
    stage: row?.stage || null,
    player: {
      name: me,
      title: String(pSheet.title || ""),
      role: String(pSheet.role || ""),
      points: pts,
      realm: info.realm,
      nextAt: info.nextAt,
      nextName: info.nextName,
      progressPct: info.progressPct,
    },
    target: {
      name: target,
      title: String(tSheet.title || ""),
      role: String(tSheet.role || ""),
      gender: String(tSheet.gender || ""),
      points: pointsOf(tSheet),
      realm: tInfo.realm,
      progressPct: tInfo.progressPct,
    },
    choices: bondChoicesFor(kind),
    canDual: kind === "lover" || kind === "spouse",
    canWedding: kind === "spouse",
    // v3.44.0 声望（知名度）/ 堕落（女性淫乱值）/ 双修人物统计
    repute: {
      me: { ...myRep, isFemale: isFemale(me), line: reputeLine(myRep, { isFemale }) },
      target: { ...tRep, isFemale: isFemale(target), line: reputeLine(tRep, { isFemale }) },
    },
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  const target = (url.searchParams.get("with") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  if (!target) return NextResponse.json({ ok: false, error: "缺少 with（要对谁详细互动）" }, { status: 400 });
  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  return NextResponse.json({ ok: true, ...loadView(session, target) });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const sessionId = String(body?.sessionId || "").trim();
  const target = String(body?.with || body?.target || "").trim();
  const action = String(body?.action || "").trim() as DetailActionId;
  const bond = body?.bond ? (String(body.bond) as DetailedBondId) : undefined;
  if (!sessionId || !target) return NextResponse.json({ ok: false, error: "缺少 sessionId 或 with" }, { status: 400 });
  if (!DETAIL_ACTIONS.includes(action)) return NextResponse.json({ ok: false, error: "没有这种详细互动" }, { status: 400 });

  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const before = loadView(session, target);
  if (target === before.me) return NextResponse.json({ ok: false, error: "详细互动要对着另一个人" }, { status: 400 });

  const ext = parseExtensions(session.extensions);
  const round = before.round;
  const me = before.me;
  // 种子：同一回合里每次点都不同，但结算是确定性的纯函数（测试可直接传固定种子回放）
  const seed = `${sessionId}|${me}|${target}|${round}|${action}|${Date.now()}|${Math.random()}`;
  const s = settleDetailedAction({
    action,
    bond,
    me,
    target,
    currentKind: before.bond.kind,
    playerPoints: before.player.points,
    score: before.score,
    seed,
  });

  const patch: Record<string, unknown> = {};
  let events = ext.npcEvents;
  let reputeLines: string[] = [];

  // ① 结缘 / 洞房大婚 → 关系账 + 要紧经历
  if (s.bond) {
    let list: ContactLink[] = [...(ext.links || [])];
    const existing = findLink(list, me, target);
    if (!existing) {
      const a = me <= target ? me : target;
      const b = me <= target ? target : me;
      list.push({
        id: linkKey(me, target), a, b, status: "accepted", requestedBy: me, round, ticket: "信物",
        bond: s.bond.kind, origin: "story",
      });
    } else {
      list = list.map((l) => (l.id === existing.id ? { ...l, status: "accepted" as const } : l));
      list = setBond(list, { a: me, b: target, bond: s.bond.kind });
    }
    patch.links = list;
    events = appendEvent(events, {
      line: s.bond.id === "spouse" ? `${me}与${target}结为夫妻` : `${me}与${target}结缘：${s.bond.label}`,
      kind: "meet",
      who: [me, target],
      knownBy: [me, target],
      round,
      weight: "notable",
    });
    patch.npcEvents = events;
  }
  if (action === "wedding" && s.verdict === "great") {
    events = appendEvent(events, {
      line: `${me}与${target}洞房大婚，结为夫妻`,
      kind: "meet",
      who: [me, target],
      knownBy: [me, target],
      round,
      weight: "notable",
    });
    patch.npcEvents = events;
  }
  if (action === "dual" && (s.verdict === "good" || s.verdict === "great")) {
    events = appendEvent(events, {
      line: `${me}与${target}双修一场（${s.verdict === "great" ? "大成" : "圆满"}）`,
      kind: "talk",
      who: [me, target],
      knownBy: [me, target],
      round,
      weight: "minor",
    });
    patch.npcEvents = events;
    // v3.44.0：双修成功 → 双修人物 +1、女性堕落上升、双修人物统计推高声望
    const rep = applyDualRepute(normalizeReputeBook(ext.repute), {
      a: me,
      b: target,
      round,
      isFemale: femaleResolverFromSheets(asRec(session.saga?.characterSheets)),
    });
    if (rep.changes.length) {
      patch.repute = rep.book;
      reputeLines = describeReputeChanges(rep.changes);
    }
  }

  // ② 修为到账 → 主角人物卡
  if (s.gains.cultivation && s.after && session.sagaId) {
    const key=String(body.requestId||seed).slice(0,160)
    const award=await settleGrowthCards(session.sagaId,me,target,s.gains.cultivation,action==="dual","bond/"+sessionId+"/"+key)
    if(!award)return NextResponse.json({error:"本次互动已经结算"},{status:409})
    const {growth,lines}=award
    s.gains.cultivation=growth.gain
    s.after=growth
    if(action==="dual"&&lines.length)void refreshPower(session.sagaId,sessionId,[me,target]).catch(()=>console.warn("[power] 保留旧档"))
    {
      s.lines=s.lines.filter(line=>!line.startsWith("修为 +")&&!line.includes(" · 修为 ")&&!line.startsWith("破境"))
      s.lines.push(...lines)
    }
  }

  // ③ 索要所得 → 最新一轮的背包
  let giftSaved = false;
  if (s.gains.item) {
    const gs = await prisma.gameState.findFirst({ where: { sessionId }, orderBy: { round: "desc" }, select: { id: true, items: true } });
    if (gs) {
      const items = Array.isArray(gs.items) ? [...(gs.items as AnyRec[])] : [];
      items.push({ name: s.gains.item.name, quantity: s.gains.item.quantity, category: "other", source: `${target}所赠`, acquiredRound: round });
      await prisma.gameState.update({ where: { id: gs.id }, data: { items: items as any } });
      giftSaved = true;
    }
  }


  if (Object.keys(patch).length) {
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergeExtensions(session.extensions, patch) as any } });
  }

  const fresh = await loadSession(sessionId);
  const state = loadView(fresh || session, target);
  // v3.43.0 回执里的「情分 +N」以界面上真实变化为准（名分底分 + 事件分都进 state.score），不虚报
  const actualDelta = state.score - before.score;
  const settlement = {
    ...s,
    lines: s.lines.flatMap((l) => {
      if (!/^情分 [+-]?\d+$/.test(l)) return [l];
      return actualDelta === 0 ? [] : [`情分 ${actualDelta > 0 ? "+" : ""}${actualDelta}`];
    }).concat(reputeLines),
  };
  return NextResponse.json({ ok: true, settlement, state, saved: { bond: !!s.bond, cultivation: !!s.gains.cultivation, gift: giftSaved } });
}
