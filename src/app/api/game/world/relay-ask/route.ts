import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import {
  RELAY_ASK_MARKER,
  RELAY_ASK_MAX_PER_ROUND,
  buildRelayAskPrompt,
  cleanRelayQuestion,
  parseRelayAskAnswer,
  relayAskEventLine,
  stockRelayAskAnswer,
} from "@/core/game/relay-ask";

export const runtime = "nodejs";
export const maxDuration = 90;

function cardText(sheet: any): string {
  if (!sheet || typeof sheet !== "object") return "";
  const personality = Array.isArray(sheet.personality)
    ? sheet.personality.join("、")
    : sheet.personality || "";
  return [sheet.title, sheet.role, personality, sheet.background]
    .filter(Boolean)
    .map((x: any) => String(x).slice(0, 60))
    .join("；")
    .slice(0, 160);
}

/** 玩家主动「托一位相识的人传音向第三人打听」：即使信息裂变默认关，也允许；每轮至多 1 次。 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const sessionId = String(body?.sessionId || "").trim();
    const via = String(body?.via || "").trim();
    const to = String(body?.to || "").trim();
    const question = cleanRelayQuestion(body?.question);
    if (!sessionId || !via || !to) {
      return NextResponse.json({ ok: false, error: "要指定谁托谁、向谁打听。" }, { status: 400 });
    }
    if (via === to) {
      return NextResponse.json({ ok: false, error: "不能托一个人去传音问他自己。" }, { status: 400 });
    }
    if (!question) {
      return NextResponse.json({ ok: false, error: "要打听什么？写一句再托人。" }, { status: 400 });
    }
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        currentRound: true,
        extensions: true,
        saga: { select: { playAsName: true, characterSheets: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });

    const me = session.saga?.playAsName?.trim() || "主角";
    if (via === me || to === me) {
      return NextResponse.json({ ok: false, error: "要托另一位相识的人，去问第三个人。" }, { status: 400 });
    }
    const round = session.currentRound || 0;
    const ext = parseExtensions(session.extensions);
    // 数额限制：每轮至多 1 次玩家托人传音打听（只数本轮的受托传音事件）
    const used = (ext.npcEvents || []).filter(
      (e: any) => e.round === round && String(e.line || "").includes(RELAY_ASK_MARKER),
    ).length;
    if (used >= RELAY_ASK_MAX_PER_ROUND) {
      return NextResponse.json(
        { ok: false, error: `这一轮已经托人传音打听过了（每轮至多 ${RELAY_ASK_MAX_PER_ROUND} 次），下一轮再问。`, remaining: 0 },
        { status: 429 },
      );
    }

    const sheets = ((session.saga as any)?.characterSheets || {}) as Record<string, any>;
    const pr = buildRelayAskPrompt({
      me,
      via,
      viaCard: cardText(sheets[via]),
      to,
      toCard: cardText(sheets[to]),
      question,
    });
    let reply = stockRelayAskAnswer(to);
    try {
      const raw = await completeText(pr.system, pr.user, { temperature: 0.8, maxTokens: 240, json: true });
      const parsed = parseRelayAskAnswer(raw);
      if (parsed) reply = parsed;
    } catch { /* 用保底话术，不吞这次托付 */ }

    const line = relayAskEventLine({ me, via, to, question, answer: reply.answer });
    await stateWriter.updateSession(sessionId, current => {
      if (current.round !== session.currentRound) throw new StateWriteError("回合已变化，请重新查看。",409);
      const usedNow = (current.ext.npcEvents || []).filter(
        (e: {round:number;line:string}) => e.round === round && e.line.includes(RELAY_ASK_MARKER),
      ).length;
      if (usedNow >= RELAY_ASK_MAX_PER_ROUND) throw new StateWriteError("这一轮已经托人传音打听过了。", 429);
      const npcEvents = appendEvent(current.ext.npcEvents, {
        line,
        kind: "talk",
        who: [via, to],
        knownBy: [via, to, me],
        round,
        weight: "notable",
      });
      return {patch:{npcEvents}};
    });
    return NextResponse.json({
      ok: true,
      via,
      to,
      question,
      ask: reply.ask,
      answer: reply.answer,
      remaining: Math.max(0, RELAY_ASK_MAX_PER_ROUND - used - 1),
      round,
    });
  } catch (e: any) {
    if (e instanceof StateWriteError) return NextResponse.json({ok:false,error:e.message},{status:e.status});
    return NextResponse.json({ ok: false, error: e?.message || "传音没递出去" }, { status: 500 });
  }
}
