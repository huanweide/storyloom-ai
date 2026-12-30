/**
 * 交互界面的「攻击模式」（v3.54.0 · v3.82 世界内行动统一入口）
 *
 *  POST /api/game/world/attack  { sessionId, with, partId, methodId?, method? }
 *     → 前提与正文共享：人在眼前 + 被制住或实力差距极大（canExecuteWorldAction / attackGate），失败给世界内理由。
 *     → 结算：applyAttack → 写 attire.wounds；非自己则按伤势严重度写 relationState（fear↑ trust↓ affection↓ desire↓）。
 *     → 统一世界事件：ext.npcEvents 追加一条 turnId=null 的 severe_wound/fight（带当场反应、关系变化），下次主回合注入并消费。
 *     → 写入全部走 stateWriter：字段级合并，不再整份覆盖 characterSheets / extensions。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { stateWriter } from "@/core/game/state-write";
import { findLink } from "@/core/game/world-contacts";
import { playerRelationships } from "@/core/game/bond-stage";
import { normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { attireContextLine, attireOfSheetGendered, genderOfSheet } from "@/core/game/attire";
import { applyRelationDelta, relationView, seedRelationState } from "@/core/game/relation-state";
import { canExecuteWorldAction, pronounOfSheet } from "@/core/game/world-action";
import { loadScene } from "@/lib/game-scene";
import {
  applyAttack,
  attackEventKind,
  attackEventLine,
  attackGate,
  attackRelationDelta,
  bodyPartOf,
  buildAttackPrompt,
  methodOf,
  parseAttackReaction,
  stockAttackReaction,
  type AttackMethod,
} from "@/core/game/body-attack";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type AnyRec = Record<string, any>;

function personaOf(sheet: AnyRec | undefined): string {
  if (!sheet) return "";
  const bits = [sheet.title, sheet.role, sheet.personality, String(sheet.background || "").slice(0, 90)]
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => String(x).trim());
  return Array.from(new Set(bits)).join(" · ");
}

function resolveCustomMethod(raw: unknown): AttackMethod | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as AnyRec;
  const label = String(o.label || "").trim().slice(0, 10);
  if (!label) return null;
  const kind = ["cripple", "sever", "break", "pierce", "other"].includes(String(o.kind)) ? (String(o.kind) as AttackMethod["kind"]) : "other";
  return { id: String(o.id || `custom_${label}`).slice(0, 24), label, kind, desc: String(o.desc || "").trim().slice(0, 80) || `用「${label}」这一手落在对方身上` };
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const target = String(body?.with || body?.target || "").trim();
    const partId = String(body?.partId || body?.part || "").trim();
    if (!sessionId || !target || !partId) return NextResponse.json({ ok: false, error: "缺少 sessionId / with / partId" }, { status: 400 });
    const part = bodyPartOf(partId);
    if (!part) return NextResponse.json({ ok: false, error: "没有这个部位。" }, { status: 400 });
    const method = resolveCustomMethod(body?.method) || methodOf(String(body?.methodId || "").trim());
    if (!method) return NextResponse.json({ ok: false, error: "没有这种攻击手法。" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, currentRound: true, extensions: true, saga: { select: { id: true, characterSheets: true, playAsName: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const me = ((session.saga?.playAsName || "主角") as string).trim();
    const sheets = { ...((session.saga?.characterSheets || {}) as AnyRec) };
    const targetSheet = sheets[target] as AnyRec | undefined;
    if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });
    const isSelf = target === me;
    const round = session.currentRound || 0;
    const ext = parseExtensions(session.extensions);

    // 共享前提：主引擎当前场景成员（loadScene） + 人物卡登记位置；攻击门槛用同一个 attackGate。
    let scenePresent: string[] | undefined;
    let scenePlace: string | undefined;
    try {
      const loaded = await loadScene(sessionId);
      scenePresent = Array.isArray(loaded.scene?.present) ? loaded.scene.present : undefined;
      scenePlace = loaded.scene?.place || undefined;
    } catch { /* 判不出场景时退回人物卡位置 */ }
    const pre = canExecuteWorldAction(
      { verb: "attack", target },
      { me, sheets, ext, round, scenePresent, scenePlace },
    );
    if (!pre.allowed) {
      return NextResponse.json(
        { ok: false, code: pre.code, error: pre.reason, gate: pre.attack, precondition: pre },
        { status: pre.code === "ABSENT" ? 409 : 403 },
      );
    }
    const gate = attackGate({ isSelf, targetAttire: attireOfSheetGendered(targetSheet), attackerSheet: sheets[me] as AnyRec | undefined, targetSheet });

    // 结算 + 世界事实写入走 stateWriter：在队列内重读最新人物卡，只合并目标人物（不再整份 sheets 覆盖）。
    const nowIso = new Date().toISOString();
    const writeOut = await stateWriter.updateSheets<{
      applied: ReturnType<typeof applyAttack>;
      relationChanged: Record<string, number>;
      relationNote: string;
      nextRelation: ReturnType<typeof applyRelationDelta>["next"] | null;
    }>(session.saga!.id, (ctx) => {
      const curSheet = ctx.sheets[target] as AnyRec | undefined;
      if (!curSheet) return { result: { applied: { ok: false, error: "人物卡已不存在" }, relationChanged: {}, relationNote: "", nextRelation: null } };
      const curAttire = attireOfSheetGendered(curSheet);
      const applied = applyAttack(curAttire, { partId: part.id, method });
      if (!applied.ok) return { result: { applied, relationChanged: {}, relationNote: "", nextRelation: null } };
      const nextSheets = { ...ctx.sheets };
      let nextRelation = null as ReturnType<typeof applyRelationDelta>["next"] | null;
      let relationChanged: Record<string, number> = {};
      let relationNote = "";
      if (!isSelf) {
        // v3.82 关系轴懒初始化：第一次被砍也建轴；四轴变化由伤势严重度决定。
        const seeded = seedRelationState({ existing: curSheet.relationState });
        const shift = attackRelationDelta(applied.wound);
        const step = applyRelationDelta(seeded, shift.delta, shift.note, { at: nowIso, kind: "attack" });
        nextRelation = step.next;
        relationChanged = step.changed as Record<string, number>;
        relationNote = shift.note;
      }
      nextSheets[target] = {
        ...curSheet,
        attire: applied.attire,
        ...(nextRelation ? { relationState: nextRelation } : {}),
        updatedAt: nowIso,
      };
      return { sheets: nextSheets, result: { applied, relationChanged, relationNote, nextRelation } };
    });
    const written = writeOut.result;
    const applied = written.applied;
    if (!applied.ok) return NextResponse.json({ ok: false, error: applied.error }, { status: 400 });

    // 当场反应：先落人物卡 → 按最新伤势+性别代词生成；失败用保底。
    let bondLabel = isSelf ? "你自己" : "相识";
    if (!isSelf) {
      try {
        const link = findLink(ext.links, me, target);
        const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
        const row = rows.find((r) => r.name === target);
        bondLabel = String(link?.bond || row?.stage || "相识");
      } catch { /* 关系只是锦上添花 */ }
    }
    let tendencyLine = "";
    try {
      const entry = reputeOf(normalizeReputeBook(ext.repute), target);
      const isFemale = genderOfSheet(targetSheet) === "female";
      if (entry.fame || entry.corruption || entry.tend) {
        tendencyLine = reputeLine(entry, { isFemale: (n: string) => (n === target ? isFemale : false) });
      }
    } catch { /* 声名行只是锦上添花 */ }
    const pronoun = pronounOfSheet(targetSheet);
    const woundsNow = Array.isArray((applied.attire as AnyRec).wounds) ? (applied.attire as AnyRec).wounds : [];
    const evLine = attackEventLine(me, target, isSelf, applied.wound);

    let reaction = null;
    try {
      const pr = buildAttackPrompt({
        me,
        target,
        isSelf,
        bondLabel,
        actionLine: `${me}${isSelf ? "对自己" : `对${target}`}——${applied.line}`,
        attireLine: attireContextLine(target, applied.attire),
        persona: personaOf(targetSheet),
        tendencyLine,
        round,
        methodDesc: method.desc,
        pronoun,
        currentWounds: woundsNow,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 420, json: true }).catch((e: any) => {
        console.error("[attack] llm failed:", e?.message || e);
        return "";
      });
      reaction = parseAttackReaction(String(raw || ""));
    } catch (e: any) {
      console.error("[attack] reaction error:", e?.message || e);
    }
    if (!reaction) reaction = stockAttackReaction(applied.wound, target, isSelf, { pronoun });

    // 统一事件日志：turnId=null 待下一主回合消费；带结构化载荷与当场反应，刷新不丢。
    const eventSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    const eventOut = await stateWriter.updateSession<string>(sessionId, ({ ext: rawExt, round: latestRound }) => {
      const parsed = parseExtensions(rawExt);
      const nextEvents = appendEvent(parsed.npcEvents, {
        line: evLine,
        kind: attackEventKind(applied.wound),
        who: Array.from(new Set([me, target])),
        knownBy: Array.from(new Set([me, target])),
        round: latestRound || round,
        weight: "notable",
        seed: eventSeed,
        turnId: null,
        source: "panel",
        action: "attack",
        target,
        outcome: String(applied.wound.kind || "attack"),
        reaction,
        effects: {
          wounds: woundsNow.map((w: AnyRec) => `${w.method}${w.partLabel}`),
          ...(Object.keys(written.relationChanged).length ? { relationChanged: written.relationChanged, relationNote: written.relationNote } : {}),
          attire: "wounds",
        },
        at: Date.now(),
      });
      const added = nextEvents[nextEvents.length - 1];
      return { patch: { npcEvents: nextEvents }, result: added?.id || "" };
    });
    const eventId = eventOut.result;

    const freshRel = written.nextRelation ? relationView(written.nextRelation, {}) : null;
    return NextResponse.json({
      ok: true,
      action: "attack",
      change: evLine,
      wound: applied.wound,
      reaction,
      target: { name: target, attire: applied.attire },
      round,
      gate,
      pronoun,
      relation: freshRel,
      relationNote: written.relationNote,
      relationChanged: written.relationChanged,
      eventId,
      pending: true,
    });
  } catch (e: any) {
    console.error("[attack] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "攻击失败" }, { status: 500 });
  }
}
