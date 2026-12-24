/**
 * 地牢 API（v3.82.0 · P0 · C7）
 *  GET  /api/game/world/dungeon?sessionId=…            → 在押者、状态标签、搜索钟、世界态度
 *  POST /api/game/world/dungeon { sessionId, with, action, text?, confirm? } → 确定性结算 + LLM 只演结果
 *  唯一事实仍是 sheet.relationState；附属账在 extensions.consequences。走 stateWriter，不整本覆盖。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { deriveWorldAttitude } from "@/core/game/transgression";
import { ENCOUNTER_INFO } from "@/core/game/encounter";
import { normalizeEconomy } from "@/core/game/economy";
import { applyDungeonAction, buildDungeonReactionPrompt, cleanDungeonReaction, DUNGEON_ACTION_DEFS, isDungeonAct, listPrisoners, type DungeonRecord } from "@/core/game/dungeon";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
type AnyRec = Record<string, any>;
function asRecord(v: unknown): AnyRec { return v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {}; }

async function loadCtx(sessionId: string) {
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, currentRound: true, extensions: true, sagaId: true, saga: { select: { id: true, playAsName: true, characterSheets: true } } } });
  if (!session || !session.saga) throw new StateWriteError("找不到这个会话", 404);
  const saga = session.saga as AnyRec;
  return { sagaId: String(session.sagaId || saga.id), me: String(saga.playAsName || "主角").trim(), round: Math.max(0, Math.round(Number(session.currentRound) || 0)), ext: parseExtensions(session.extensions) as AnyRec, sheets: asRecord(saga.characterSheets) };
}

export async function GET(req: Request) {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const c = await loadCtx(sessionId);
    const cons = normalizeConsequenceState(c.ext.consequences);
    return NextResponse.json({ ok: true, round: c.round, prisoners: listPrisoners(cons.dungeon, c.sheets), attitude: deriveWorldAttitude(cons.transgression), actions: DUNGEON_ACTION_DEFS, enforcement: cons.encounters, raidInfo: ENCOUNTER_INFO, upkeep: cons.upkeep, wallet: normalizeEconomy((c.ext as AnyRec).economy).wallet });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "读取地牢失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = asRecord(await req.json().catch(() => ({})));
    const sessionId = String(body.sessionId || "").trim();
    const name = String(body.with || body.name || body.target || "").trim();
    const action = String(body.action || body.act || "").trim();
    if (!sessionId || !name) return NextResponse.json({ ok: false, error: "缺少 sessionId / with" }, { status: 400 });
    if (!isDungeonAct(action)) return NextResponse.json({ ok: false, error: "不认识的处置。" }, { status: 400 });
    const c = await loadCtx(sessionId);
    const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
      const cons = normalizeConsequenceState((ext as AnyRec).consequences);
      const now = new Date().toISOString();
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const res = applyDungeonAction(cons, sheets as Record<string, unknown>, { actor: c.me, name, act: action, round, at: now, text: String(body.text || ""), confirm: body.confirm === true });
        return res.ok ? { sheets: res.sheets as typeof sheets, result: res } : { result: res };
      });
      const res = written.result;
      if (!res.ok || !res.relation) return { result: res };
      let reply = "";
      try {
        const prompt = buildDungeonReactionPrompt({ actor: c.me, name, act: action, relation: res.relation, lastLine: res.stockLine });
        const raw = await completeText(prompt.system, prompt.user, { temperature: 0.9, maxTokens: 180 }).catch(() => "");
        reply = cleanDungeonReaction(raw, res.stockLine);
      } catch { reply = res.stockLine; }
      if (!reply) reply = res.stockLine;
      let dungeon = res.consequences.dungeon;
      dungeon = { records: dungeon.records.map((r: DungeonRecord) => r.name === name && r.lastAct === action ? { ...r, lastLine: reply.slice(0, 240) } : r) };
      const consequences = { ...res.consequences, dungeon };
      const eventKind = ["bind", "dual", "humiliate", "kill"].includes(action) ? "betray" : "talk";
      const npcEvents = res.eventLine ? appendEvent((ext as AnyRec).npcEvents, { line: res.eventLine, kind: eventKind, who: [c.me, name], knownBy: [c.me, name], round, weight: "notable" }) : (ext as AnyRec).npcEvents;
      const patch: Record<string, unknown> = { consequences };
      if (res.eventLine) patch.npcEvents = npcEvents;
      const publicResult = { ok: true, action, name, reply, note: res.note, deltaWords: res.deltaWords, changed: res.changed, disposition: res.disposition, incident: res.incident || null, released: !!res.released, dead: !!res.dead, prisoners: listPrisoners(dungeon, res.sheets), attitude: deriveWorldAttitude(consequences.transgression), round, enforcement: consequences.encounters, raidInfo: ENCOUNTER_INFO, upkeep: consequences.upkeep, wallet: normalizeEconomy((ext as AnyRec).economy).wallet };
      return { patch, result: publicResult };
    });
    const result = out.result || { ok: false, error: "地牢处置失败" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[dungeon] error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "地牢处置失败" }, { status: 500 });
  }
}
