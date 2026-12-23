/**
 * 当面交互 · 拉锯（v3.45.0 P1）
 *
 *   GET  /api/game/world/face?sessionId=…&with=某人   读这场当面的近况（视图 + 进行中的那场谈话）
 *   POST { sessionId, with, op: "beat" | "withdraw", say?, act?, item?, move?, bond?, itemTier? }
 *
 * 流程：玩家给一拍（台词 + 可选的动手 + 可选的物）→ 请模型以「对方」的身份推演回执（buildFaceBeatPrompt）
 *      → parseFaceAnswer → 夹取松动度 → 不到门槛不许应 → 应了才结算（大成功/成功/失败/大失败）
 *      → 真落账：物品进背包、修为进人物卡、名分进关系账、声望/双修人物进 repute、npcEvents。
 * 纯函数在 core/game/face-talk.ts。整场对话存 ext.faceTalk（不进传音、不占正文轮次）。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { mergeExtensions, parseExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { findLink, linkKey, setBond, type ContactLink } from "@/core/game/world-contacts";
import { appendEvent } from "@/core/game/world-memory";
import { playerRelationships } from "@/core/game/bond-stage";
import { cultivationRealmOf } from "@/core/game/seclusion";
import { applyDualRepute, describeReputeChanges, femaleResolverFromSheets, normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { attireContextLine, attireOfSheetGendered } from "@/core/game/attire";
import {
  DETAILED_BOND_KIND,
  bondChoicesFor,
  detailedBondOfKind,
  kindLabel,
  settleDetailedAction,
  type DetailedBondId,
} from "@/core/game/detailed-bond";
import {
  FACE_MAX_BEATS,
  FACE_MOVES,
  buildFaceBeatPrompt,
  clampSoften,
  clampSoftenDelta,
  faceMoveOf,
  faceTalkDigest,
  gateFor,
  initialSoften,
  normalizeFaceTalk,
  parseFaceAnswer,
  softenTier,
  softenTierIndex,
  upsertFaceTalk,
  verdictFor,
  verdictLabelOf,
  type FaceBeatRecord,
  type FaceItemTier,
  type FaceInteraction,
  type FaceMoveId,
  type FaceSettle,
} from "@/core/game/face-talk";

export const dynamic = "force-dynamic";

type AnyRec = Record<string, any>;
const asRec = (v: unknown): AnyRec => (v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {});

function pointsOf(sheet: unknown): number {
  const s = asRec(sheet);
  const c = s.cultivation;
  if (typeof c === "number") return Number.isFinite(c) && c > 0 ? Math.floor(c) : 0;
  const n = Number(asRec(c).points);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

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
  const alreadyIntimate = (myRep.dualPartners || []).some((p) => p.name === target);
  return {
    ext,
    me,
    alreadyIntimate,
    view: {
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
        background: String(tSheet.background || ""),
        status: String(tSheet.currentStatus || ""),
      },
      choices: bondChoicesFor(kind),
      canDual: kind === "lover" || kind === "spouse",
      canWedding: kind === "spouse",
      repute: {
        me: { ...myRep, isFemale: isFemale(me), line: reputeLine(myRep, { isFemale }) },
        target: { ...tRep, isFemale: isFemale(target), line: reputeLine(tRep, { isFemale }) },
      },
    },
  };
}

/** 给前端/GET/POST 统一的状态包 */
function buildState(session: LoadedSession, target: string) {
  const { ext, me, alreadyIntimate, view } = loadView(session, target);
  const talks = normalizeFaceTalk(ext.faceTalk);
  const talk = talks.filter((t) => t.target === target).slice(-1)[0] || null;
  const baseSoften = initialSoften({ bondKind: view.bond.kind, stage: view.stage, alreadyIntimate });
  const soften = talk ? talk.soften : baseSoften;
  return {
    ok: true,
    ...view,
    soft: { value: soften, tier: softenTier(soften), idx: softenTierIndex(soften), pct: soften },
    moves: FACE_MOVES,
    talk,
    open: !!talk && talk.status === "open",
    digest: faceTalkDigest(talks, me, 2),
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  const target = (url.searchParams.get("with") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  if (!target) return NextResponse.json({ ok: false, error: "缺少 with（要对谁当面谈）" }, { status: 400 });
  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const { view } = loadView(session, target);
  if (target === view.me) return NextResponse.json({ ok: false, error: "当面谈要对着另一个人" }, { status: 400 });
  return NextResponse.json(buildState(session, target));
}

const ITEM_TIERS: FaceItemTier[] = ["cheap", "ordinary", "precious", "rare"];

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const sessionId = String(body?.sessionId || "").trim();
  const target = String(body?.with || body?.target || "").trim();
  const op = String(body?.op || "beat").trim();
  if (!sessionId || !target) return NextResponse.json({ ok: false, error: "缺少 sessionId 或 with" }, { status: 400 });

  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const { ext, me, alreadyIntimate, view } = loadView(session, target);
  if (target === view.me) return NextResponse.json({ ok: false, error: "当面谈要对着另一个人" }, { status: 400 });

  const round = view.round;
  const now = Date.now();
  const talks = normalizeFaceTalk(ext.faceTalk);
  let talk: FaceInteraction | undefined = talks.filter((t) => t.target === target).slice(-1)[0];
  const patch: Partial<GameExtensions> = {};

  // ── 收手：不算成败，只记「未果」────────────────────────────────────────
  if (op === "withdraw") {
    if (!talk || talk.status !== "open") return NextResponse.json({ ok: false, error: "眼下没有正在谈的一场。" }, { status: 400 });
    talk.status = "withdrew";
    talk.at = now;
    talk.settle = {
      verdict: "fail",
      verdictLabel: verdictLabelOf("fail"),
      headline: "你收了手",
      lines: ["话已出口，他记住了。"],
      narrative: "这一场没谈出结果——你收了手。",
    };
    patch.faceTalk = upsertFaceTalk(talks, talk);
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergeExtensions(session.extensions, patch) as any } });
    const fresh = await loadSession(sessionId);
    return NextResponse.json({ ok: true, settle: talk.settle, state: buildState(fresh || session, target) });
  }

  if (op !== "beat") return NextResponse.json({ ok: false, error: "没有这种操作" }, { status: 400 });

  // ── 一拍 ───────────────────────────────────────────────────────────────
  const say = String(body?.say || "").trim().slice(0, 160);
  if (!say) return NextResponse.json({ ok: false, error: "总得先说一句什么。" }, { status: 400 });
  const act = String(body?.act || "").trim().slice(0, 80);
  const item = String(body?.item || "").trim().slice(0, 40);
  const moveId = (faceMoveOf(String(body?.move || "talk"))?.id || "talk") as FaceMoveId;
  const moveMeta = faceMoveOf(moveId)!;
  const itemTier: FaceItemTier | undefined = ITEM_TIERS.includes(String(body?.itemTier) as FaceItemTier) ? (body.itemTier as FaceItemTier) : undefined;

  let bondWanted: DetailedBondId | undefined;
  if (moveId === "bond") {
    const raw = String(body?.bond || "").trim() as DetailedBondId;
    const choices = bondChoicesFor(view.bond.kind);
    if (!raw) return NextResponse.json({ ok: false, error: "要结什么缘？先选一个名分。" }, { status: 400 });
    if (!choices.some((c) => c.id === raw)) return NextResponse.json({ ok: false, error: "眼下的名分结不到这一步。" }, { status: 400 });
    bondWanted = raw;
  }
  if (moveId === "wedding" && view.bond.kind !== "spouse") {
    return NextResponse.json({ ok: false, error: "只有夫妻才能洞房大婚。" }, { status: 400 });
  }

  if (!talk || talk.status !== "open") {
    talk = {
      id: `face-${now}-${Math.random().toString(36).slice(2, 7)}`,
      target,
      round,
      startedAt: now,
      status: "open",
      soften: initialSoften({ bondKind: view.bond.kind, stage: view.stage, alreadyIntimate }),
      beats: [],
      at: now,
    };
  }

  const gate = gateFor(moveId, { itemTier });
  const pr = buildFaceBeatPrompt({
    me,
    target,
    targetTitle: view.target.title,
    targetRole: view.target.role,
    targetGender: view.target.gender,
    targetBackground: view.target.background,
    targetStatus: view.target.status,
    bondLabel: view.bond.label,
    stage: view.stage,
    score: view.score,
    soften: talk.soften,
    say,
    act: act || undefined,
    item: item || undefined,
    move: moveId,
    moveLabel: moveMeta.label,
    gate,
    round,
    history: talk.beats,
    // v3.47.0：任何推演都得知道双方穿没穿衣服
    ...(() => {
      try {
        const allSheets = asRec(session.saga?.characterSheets);
        return {
          attireMe: attireContextLine(me, attireOfSheetGendered(allSheets[me])),
          attireTarget: attireContextLine(target, attireOfSheetGendered(allSheets[target])),
        };
      } catch { return {}; }
    })(),
  });

  const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 560, json: true }).catch(() => "");
  const ans = parseFaceAnswer(raw);
  if (!ans) return NextResponse.json({ ok: false, error: "对方没有给出能听懂的回应（模型回复无法解析）——再试一次。" }, { status: 502 });

  const delta = clampSoftenDelta(ans.softenDelta);
  const softenAfter = clampSoften(talk.soften + delta);
  const crit = ans.verdict === "critfail";
  // 只有「求一件事」的招数才结账；交谈/挑逗/赠送这类小动作，接住了也只是这一拍接住了
  const settleMove = moveId === "ask" || moveId === "dual" || moveId === "bond" || moveId === "wedding" || moveId === "trade" || moveId === "discuss";
  // 模型若已在回执里实打实列出给出之物（grants 非空），也认作应了——避免「嘴上给了、手上给了，却忘了置 agree」口径不一
  const agree = settleMove && (ans.agree || ans.grants.length > 0) && !crit && softenAfter >= gate;
  const verdict = verdictFor({ agree, softenAfter, gate, crit });
  const beat: FaceBeatRecord = {
    n: talk.beats.length + 1,
    say,
    ...(act ? { act } : {}),
    ...(item ? { item } : {}),
    move: moveId,
    actOutcome: ans.actOutcome,
    npcSay: ans.npcSay,
    npcBody: ans.npcBody,
    softenDelta: delta,
    softenAfter,
    ...(ans.mood ? { mood: ans.mood } : {}),
    agree,
    at: now,
  };
  talk.beats.push(beat);
  talk.soften = softenAfter;
  talk.suggests = ans.suggests;
  talk.at = now;

  let events = ext.npcEvents;
  let nextSheets: AnyRec | null = null;
  let settle: FaceSettle | null = null;

  if (agree) {
    const lines: string[] = [];
    if (verdict === "great") lines.push("她比你所求的还应得多——大成功。");
    let reputeLines: string[] = [];
    const seed = `${talk.id}|${beat.n}|${now}`;

    // 注意：礼品类小动作（gift/talk/flort）在 settleMove 之外，不会进这条结账分支
    if (moveId === "ask" || moveId === "trade") {
      const itemsGot: Array<{ name: string; quantity: number }> = [];
      if (moveId === "ask" && ans.grants.length) {
        const gs = await prisma.gameState.findFirst({ where: { sessionId }, orderBy: { round: "desc" }, select: { id: true, items: true } });
        if (gs) {
          const cur = Array.isArray(gs.items) ? [...(gs.items as AnyRec[])] : [];
          for (const g of ans.grants) {
            cur.push({ name: g.name, quantity: g.quantity, category: "other", source: `${target}当面所给`, acquiredRound: round });
            itemsGot.push({ name: g.name, quantity: g.quantity });
            lines.push(`得到：${g.name}×${g.quantity}`);
          }
          await prisma.gameState.update({ where: { id: gs.id }, data: { items: cur as any } });
        }
      }
      if (!lines.length) lines.push(`${target}应下了。`);
      settle = {
        verdict,
        verdictLabel: verdictLabelOf(verdict),
        headline: verdict === "great" ? `${target}应了——还给得更多` : `${target}应了`,
        lines,
        narrative: ans.npcSay,
        ...(itemsGot.length ? { items: itemsGot } : {}),
      };
    } else if (moveId === "dual" || moveId === "discuss" || moveId === "wedding") {
      // 修为：沿用 detailed-bond 的确定性算法（此刻谈成了，按「可双修」的档算）
      const ds = settleDetailedAction({
        action: moveId === "discuss" ? "discuss" : moveId === "wedding" ? "wedding" : "dual",
        me,
        target,
        currentKind: moveId === "dual" ? "lover" : view.bond.kind,
        playerPoints: view.player.points,
        score: view.score,
        seed,
      });
      const gain = ds.gains.cultivation || 0;
      if (gain > 0 && ds.after) {
        const sheets = asRec(session.saga?.characterSheets);
        const pSheet = asRec(sheets[me]);
        const oldCult = typeof pSheet.cultivation === "string" ? {} : asRec(pSheet.cultivation);
        nextSheets = { ...sheets, [me]: { ...pSheet, cultivation: { ...oldCult, points: ds.after.points, realm: ds.after.realm } } };
        lines.push(`修为 +${gain}`);
        if (ds.after.breakthrough) lines.push(`破境：${ds.before?.realm || view.player.realm} → ${ds.after.realm}`);
        settle = {
          verdict,
          verdictLabel: verdictLabelOf(verdict),
          headline: moveId === "discuss" ? "论道有得" : moveId === "wedding" ? "洞房花烛 · 礼成" : "双修一场",
          lines,
          narrative: ans.npcSay,
          cultivation: {
            gain,
            points: ds.after.points,
            realm: ds.after.realm,
            nextAt: ds.after.nextAt ?? null,
            nextName: ds.after.nextName ?? null,
            progressPct: ds.after.progressPct ?? 0,
            breakthrough: !!ds.after.breakthrough,
          },
        };
        if (moveId === "dual" || moveId === "wedding") {
          events = appendEvent(events, {
            line: `${me}与${target}${moveId === "wedding" ? "洞房大婚" : "当面双修成了"}（${verdict === "great" ? "大成" : "圆满"}）`,
            kind: moveId === "wedding" ? "meet" : "talk",
            who: [me, target],
            knownBy: [me, target],
            round,
            weight: moveId === "wedding" ? "notable" : "minor",
          });
          patch.npcEvents = events;
          const rep = applyDualRepute(normalizeReputeBook(ext.repute), {
            a: me,
            b: target,
            round,
            isFemale: femaleResolverFromSheets(asRec(session.saga?.characterSheets)),
          });
          if (rep.changes.length) {
            patch.repute = rep.book;
            reputeLines = describeReputeChanges(rep.changes);
            lines.push(...reputeLines);
          }
        }
      } else {
        settle = { verdict, verdictLabel: verdictLabelOf(verdict), headline: moveId === "discuss" ? "论道有得" : "应了", lines: ["她应了。"], narrative: ans.npcSay };
      }
    } else if (moveId === "bond" && bondWanted) {
      const opt = bondChoicesFor(view.bond.kind).find((c) => c.id === bondWanted)!;
      const kindToSet = DETAILED_BOND_KIND[bondWanted];
      let list: ContactLink[] = [...(ext.links || [])];
      const existing = findLink(list, me, target);
      if (!existing) {
        const a = me <= target ? me : target;
        const b = me <= target ? target : me;
        list.push({ id: linkKey(me, target), a, b, status: "accepted", requestedBy: me, round, ticket: "信物", bond: kindToSet, origin: "story" });
      } else {
        list = list.map((l) => (l.id === existing.id ? { ...l, status: "accepted" as const } : l));
        list = setBond(list, { a: me, b: target, bond: kindToSet });
      }
      patch.links = list;
      events = appendEvent(events, {
        line: bondWanted === "spouse" ? `${me}与${target}结为夫妻` : `${me}与${target}结缘：${opt.label}`,
        kind: "meet",
        who: [me, target],
        knownBy: [me, target],
        round,
        weight: "notable",
      });
      patch.npcEvents = events;
      settle = {
        verdict,
        verdictLabel: verdictLabelOf(verdict),
        headline: `你们结缘 · ${opt.label}`,
        lines: [`名分已定：${opt.label}`, ...(bondWanted === "spouse" ? ["从此可以洞房大婚了。"] : [])],
        narrative: ans.npcSay,
        bondLabel: opt.label,
      };
    } else {
      settle = { verdict, verdictLabel: verdictLabelOf(verdict), headline: verdict === "great" ? `${target}应了——还多给了些` : `${target}应了`, lines: [`${target}应下了。`], narrative: ans.npcSay };
    }

    events = appendEvent(events, {
      line: `${me}当面向${target}${moveMeta.label}，${target}应了。`,
      kind: "meet",
      who: [me, target],
      knownBy: [me, target],
      round,
      weight: "notable",
    });
    patch.npcEvents = events;
    talk.status = "agreed";
    talk.settle = settle;
    talk.suggests = [];
  } else if (crit) {
    events = appendEvent(events, {
      line: `${me}当面向${target}${moveMeta.label}，谈崩了——${target}翻了脸。`,
      kind: "meet",
      who: [me, target],
      knownBy: [me, target],
      round,
      weight: "notable",
    });
    patch.npcEvents = events;
    talk.status = "refused";
    talk.settle = {
      verdict: "critfail",
      verdictLabel: "大失败",
      headline: `${target}翻了脸`,
      lines: ["这一场谈崩了。", "她记住你刚才说了什么、做了什么。"],
      narrative: ans.npcSay,
    };
    talk.suggests = [];
  } else if (talk.beats.length >= FACE_MAX_BEATS) {
    talk.status = "withdrew";
    talk.settle = {
      verdict: "fail",
      verdictLabel: verdictLabelOf("fail"),
      headline: "谈到此处，仍未成",
      lines: [`磨了${talk.beats.length}拍，${target}仍未松口。`],
      narrative: ans.npcSay,
    };
    talk.suggests = [];
  }

  if (nextSheets && session.sagaId) {
    await prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } });
  }
  patch.faceTalk = upsertFaceTalk(talks, talk);
  await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergeExtensions(session.extensions, patch) as any } });

  const fresh = await loadSession(sessionId);
  const state = buildState(fresh || session, target);
  return NextResponse.json({ ok: true, beat, settle: talk.status === "open" ? null : talk.settle || null, state });
}
