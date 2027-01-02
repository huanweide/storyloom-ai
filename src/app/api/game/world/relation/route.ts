/**
 * 关系状态与实时对话（v3.74.0）
 *
 * GET  /api/game/world/relation?sessionId=…&with=…
 *   → 关系轴（好感 / 信任 / 情动 / 畏惧）、此刻心境、下一步、外界压力、两套走法的门槛、变化日志与最近对话。
 *
 * POST { sessionId, with, action }
 *   action = "chat"      { text }                  → 她按此刻关系与衣装真回一句（LLM），写回对话与来往记忆
 *   action = "persuade"  { note? }                 → 好感和信任都到了才应下；记住这份答应（此后才可进调教）
 *   action = "imprison"  { place? }                → 囚禁线：人留下，畏惧起、情分与信任掉、外面风声计时
 *   action = "release"                             → 放她走，囚禁事实解除
 *   action = "attire"    { cmd }                   → 换装/松褪/穿回的关系回声（脱衣会让她不安或迎合）
 *
 * 状态落在人物卡 relationState；同一游戏本的写入走 stateWriter 队列，不会盖掉别人刚写的字段。
 */

import { NextResponse } from "next/server";
import { sendCaptiveMessage } from "@/core/game/captive-talk-service";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { bodyState, bodyPrompt, visibleBodyPrompt } from "@/core/game/body-state";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { appendEvent } from "@/core/game/world-memory";
import { createRelationReader } from "@/core/game/character-relation";
import { loadScene } from "@/lib/game-scene";
import { occasionFromPresent } from "@/core/game/willingness";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { normalizeTransgressionState, recordTransgression } from "@/core/game/transgression";
import { normalizeBeliefState, seedBeliefs } from "@/core/game/belief-propagation";
import { extractAffiliations, markDungeonReleased, normalizeDungeonState, registerImprisonment } from "@/core/game/dungeon";
import { attireContextLine, attireOfSheetGendered, genderOfSheet } from "@/core/game/attire";
import {
  applyRelationDelta,
  attireRelationDelta,
  buildRelationChatPrompt,
  chatRelationDelta,
  cleanRelationReply,
  deltaWords,
  imprisonRelation,
  persuadeRelation,
  pushChat,
  relationGate,
  relationView,
  releaseRelation,
  seedRelationState,
  stockRelationReply,
  tickPressure,
  type RelationDelta,
  type RelationState,
} from "@/core/game/relation-state";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type AnyRec = Record<string, any>;
type PersuadeResult = {
  accepted: boolean;
  state: RelationState;
  view: ReturnType<typeof relationView>;
  reason: string;
  reply?: string;
  note?: string;
};

function asRecord(raw: unknown): AnyRec {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as AnyRec) : {};
}

async function loadContext(sessionId: string, target: string) {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { id: true, currentRound: true, extensions: true, saga: { select: { id: true, playAsName: true, characterSheets: true, relations: true, sourceSnapshot: true } } },
  });
  if (!session || !session.saga) throw new StateWriteError("找不到这个会话", 404);
  const saga = session.saga as AnyRec;
  const me = String(saga.playAsName || "主角").trim();
  if (!target) throw new StateWriteError("缺少 with（人物名）", 400);
  const sheets = asRecord(saga.characterSheets);
  if (!sheets[target]) throw new StateWriteError(`人物卡里没有「${target}」`, 404);
  const ext = asRecord(session.extensions);
  // 有些库把 Json 存成字符串：解析后再取 links / npcEvents
  let extObj: AnyRec = ext;
  if (typeof (session.extensions as unknown) === "string") {
    try { extObj = JSON.parse(String(session.extensions)); } catch { extObj = {}; }
  }
  const links = Array.isArray(extObj.links) ? extObj.links : [];
  const events = Array.isArray(extObj.npcEvents) ? extObj.npcEvents : [];
  const isSelf = target === me;
  const { ties, state } = createRelationReader({ me, sheets, links, events, sagaRelations: saga.relations })(target);
  const tieLabel = ties.label;
  let sameRoom = false;
  let occasion: string | null = null;
  try {
    const { scene } = await loadScene(sessionId);
    occasion = occasionFromPresent((scene?.present || []) as string[], me, target);
    sameRoom = (scene?.present || []).includes(target);
  } catch { /* 不辨场合 */ }
  return {
    session, saga, me, sagaId: String(saga.id), target, isSelf, tieLabel, occasion,
    sameRoom, round: Number(session.currentRound || 0),
    ties, state,
  };
}

function stateFromSheet(sheet: AnyRec | undefined, ties: { affinity: number; bondKind: string | null; stage: string | null; score: number }): RelationState {
  return seedRelationState({ existing: sheet?.relationState, ...ties });
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    const target = String(url.searchParams.get("with") || url.searchParams.get("target") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const c = await loadContext(sessionId, target);
    const state = c.state;
    const view = relationView(state, { isSelf: c.isSelf, occasion: c.occasion });
    const rawSheets = (c.session.saga?.characterSheets && typeof c.session.saga.characterSheets === "object"
      ? c.session.saga.characterSheets
      : {}) as Record<string, unknown>;
    const targetGender = genderOfSheet(rawSheets[c.target]);
    return NextResponse.json({ ok: true, with: c.target, isSelf: c.isSelf, tieLabel: c.tieLabel, gender: targetGender, state, view });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "读取关系失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = asRecord(await req.json().catch(() => ({})));
    const sessionId = String(body.sessionId || "").trim();
    const target = String(body.with || body.target || "").trim();
    const action = String(body.action || "").trim();
    if (!sessionId || !target) return NextResponse.json({ ok: false, error: "缺少 sessionId / with" }, { status: 400 });
    const c = await loadContext(sessionId, target);
    const curSheet = asRecord(asRecord(c.saga.characterSheets)[target]);
    if (asRecord(c.saga.characterSheets)[c.me]?.battleCaptive || (curSheet.battleCaptive && action!=="chat")) {
      return NextResponse.json({ok:false,error:"此刻无法这样交谈或处置。"},{status:403});
    }
    if (curSheet?.relationState?.dead === true) {
      return NextResponse.json({ ok: false, error: `${target}已经不在人世——这份关系停在最后那一刻。` }, { status: 409 });
    }
    // 判定在写入前再做一次，避免等待同一存档的其他操作期间状态已变。
    const checkSpeech = (sheets:Record<string,unknown>) => {
      const speaker = bodyState(sheets[c.me]);
      if (speaker.unconscious || speaker.speech !== "clear") throw new StateWriteError("你此刻无法正常说话。",403);
      const other = bodyState(sheets[target]);
      if (other.unconscious || other.speech !== "clear") throw new StateWriteError("对方此刻无法答话。",409);
    };
    if (action === "chat" || action === "persuade") checkSpeech(asRecord(c.saga.characterSheets));
    const now = new Date().toISOString();
    let imprisonSnap: { sheets: Record<string, unknown>; affiliations: string[]; newly: boolean } | null = null;
    let releaseSnap: { sheets: Record<string, unknown>; wasImprisoned: boolean } | null = null;
    const baseView = (st: RelationState) => relationView(st, { isSelf: c.isSelf, occasion: c.occasion });

    if (action === "chat") {
      const text = String(body.text || "").trim().slice(0, 160);
      if (!text) return NextResponse.json({ ok: false, error: "写点什么再递给她。" }, { status: 400 });
      if (curSheet.battleCaptive) {
        const result=await sendCaptiveMessage(sessionId,c.me,target,text);
        return NextResponse.json({ok:true,action:"chat",state:result.relation,view:baseView(result.relation),
          reply:result.reply,note:result.notes.join("。"),gate:"captivity"});
      }
      const out = await stateWriter.updateSheets(c.sagaId, async ({ sheets }) => {
        checkSpeech(sheets);
        const sheet = asRecord(sheets[target]);
        const cur = stateFromSheet(sheet,c.ties);
        const gate = relationGate(cur, { isSelf: c.isSelf });
        const repeat = cur.chat.slice(-12).filter((m) => m.role === "you" && m.text.trim() === text.trim()).length;
        const shift = chatRelationDelta(cur, text, { repeat });
        const applied = applyRelationDelta(cur, shift.delta, shift.note, { at: now, kind: "chat" });
        let st = pushChat(applied.next, { at: now, role: "you", text });
        st = tickPressure(st, "chat");
        let reply = "";
        if (!c.isSelf) {
          let raw = "";
          try {
            const attire = attireOfSheetGendered(sheet);
            const pr = buildRelationChatPrompt({
              name: target,
              state: st,
              attireLine: attireContextLine(target, attire),
              lastScene: String(sheet?.relationState?.lastScene || shift.note || ""),
              persona: [sheet?.role, sheet?.background].filter(Boolean).join("；").slice(0, 260),
              text,
            });
            const visible = c.sameRoom && !bodyState(sheet).blind ? visibleBodyPrompt(sheets[c.me],c.me) : "";
            const system = [pr.system,bodyPrompt(sheet,target),visible].filter(Boolean).join("\n");
            raw = await completeText(system, pr.user, { temperature: 0.9, maxTokens: 160 }).catch(() => "");
          } catch { /* 模型没回来走保底 */ }
          reply = cleanRelationReply(raw) || stockRelationReply(st, target, text);
        } else {
          reply = "（镜子里的人冲你眨了眨眼）";
        }
        st = pushChat(st, { at: new Date().toISOString(), role: "her", text: reply });
        st = { ...st, updatedAt: now };
        sheets[target] = { ...sheet, relationState: st, updatedAt: now };
      const sceneOutcome = [deltaWords(applied.changed).join(" "), shift.note].filter(Boolean).join(" · ") || "这句话她听进去了。";
      return {
        sheets,
        result: {
          state: st, view: baseView(st), reply, changed: applied.changed, note: shift.note, gate: gate.path,
          // v3.75.0：一句聊天就是一段推演——前因是你说的话，经过是她的回应，结果是关系落定。
          scene: { title: "聊天 · 提示词", prompt: text, reply, outcome: sceneOutcome },
        },
      };
      });
      // 真来往记忆：正文与传音之后能从 npcEvents 读到这次谈心
      try {
        await stateWriter.updateSession(sessionId, ({ ext, round }) => {
          const nextEvents = appendEvent(ext.npcEvents, {
            line: `${c.me}与${target}低声说话：「${text.slice(0, 48)}」她答：「${String(out.result.reply || "").slice(0, 48)}」`,
            kind: "talk",
            who: [c.me, target],
            knownBy: [c.me, target],
            round,
            weight: out.result.gate === "persuasion" || out.result.gate === "captivity" ? "notable" : "minor",
          });
          return { patch: { npcEvents: nextEvents }, result: null };
        });
      } catch { /* 记忆写不进不挡这次回话 */ }
      return NextResponse.json({ ok: true, action: "chat", ...out.result });
    }

    if (action === "persuade") {
      const note = String(body.note || "").trim().slice(0, 120);
      if (!note) return NextResponse.json({ ok: false, error: "把你想让她应下的话写出来，再说给她听。" }, { status: 400 });
      const out = await stateWriter.updateSheets<PersuadeResult>(c.sagaId, ({ sheets }) => {
        checkSpeech(sheets);
        const sheet = asRecord(sheets[target]);
        const cur = stateFromSheet(sheet, c.ties);
        const res = persuadeRelation(cur, note, now);
        if (!res.accepted) {
          const gate = relationGate(cur, { isSelf: c.isSelf });
          return { result: { accepted: false, state: cur, view: baseView(cur), reason: gate.reason || cur?.persuasionNote || "她还没点头。" } };
        }
        const herLine = `（${target}听完，静了片刻）……好。${note ? `「${note.slice(0, 40)}」——我记着了。` : "说的这些，我记着了。"}`;
        let st = pushChat(res.next, { at: now, role: "her", text: herLine });
        sheets[target] = { ...sheet, relationState: st, updatedAt: now };
        return { sheets, result: { accepted: true, state: st, view: baseView(st), reason: "", reply: herLine, note: res.next.persuasionNote || note } };
      });
      if (out.result.accepted) {
        try {
          await stateWriter.updateSession(sessionId, ({ ext, round }) => {
            const nextEvents = appendEvent(ext.npcEvents, {
              line: `${c.me}把话说开了，说服了${target}；她亲口应下：「${out.result.note}」`,
              kind: "promise", who: [c.me, target], knownBy: [c.me, target], round, weight: "notable",
            });
            return { patch: { npcEvents: nextEvents }, result: null };
          });
        } catch { /* 记忆写不进不挡这次答应 */ }
      }
      return NextResponse.json({ ok: true, action: "persuade", ...out.result });
    }

    if (action === "imprison") {
      const place = String(body.place || "").trim().slice(0, 60);
      const out = await stateWriter.updateSheets(c.sagaId, ({ sheets }) => {
        const sheet = asRecord(sheets[target]);
        const cur = stateFromSheet(sheet, c.ties);
        if (cur.dead) throw new StateWriteError(`${target}已经不在人世，不能再囚禁。`, 409);
        let st = imprisonRelation(cur, place, now);
        imprisonSnap = { sheets: sheets as Record<string, unknown>, affiliations: extractAffiliations(sheet), newly: !cur.imprisoned && st.imprisoned };
        const captive = bodyState(sheet);
        const herLine = captive.unconscious || captive.speech !== "clear" ? "" : "……你要把我关到什么时候？";
        if (herLine) st = pushChat(st, { at: now, role: "her", text: herLine });
        sheets[target] = { ...sheet, relationState: st, updatedAt: now };
        return { sheets, result: { state: st, view: baseView(st), reply: herLine, note: "她被留在了这里。" } };
      });
      const snap = imprisonSnap as { sheets: Record<string, unknown>; affiliations: string[]; newly: boolean } | null;
      try {
        await stateWriter.updateSession(sessionId, ({ ext, round }) => {
          const nextEvents = appendEvent(ext.npcEvents, {
            line: `你亲手把${target}关在了${out.result.state.imprisonPlace || "一处只有你知道的地方"}；她走不掉了。`,
            kind: "betray", who: [c.me, target], knownBy: [c.me, target], round, weight: "notable",
          });
          // v3.82.0：入牢即一笔囚禁越界，登记地牢记录；她被关着，无法向外界转述。
          let patch: Record<string, unknown> = { npcEvents: nextEvents };
          if (snap?.newly) {
            const cons = normalizeConsequenceState(ext.consequences);
            const label = "被强行囚禁，失去自由";
            const rec = recordTransgression(normalizeTransgressionState(cons.transgression), { kind: "captivity", severity: 2, actor: c.me, target, label, at: now, round, affiliations: snap.affiliations, id: `imprison:${target}:r${round}:${cons.transgression.incidents.length}` });
            const seeded = seedBeliefs(normalizeBeliefState(cons.beliefs), { eventId: rec.incident.id, actor: c.me, target, kind: "captivity", severity: 2, label, round }, { sheets: snap.sheets, witnesses: [], relayOrigins: [] });
            patch = { npcEvents: nextEvents, consequences: { ...cons, transgression: rec.next, beliefs: seeded.next, dungeon: registerImprisonment(normalizeDungeonState(cons.dungeon), target, round, now) } };
          }
          return { patch, result: null };
        });
      } catch { /* 记忆写不进不挡这次留人 */ }
      return NextResponse.json({ ok: true, action: "imprison", ...out.result });
    }

    if (action === "release") {
      const out = await stateWriter.updateSheets(c.sagaId, ({ sheets }) => {
        const sheet = asRecord(sheets[target]);
        const cur = stateFromSheet(sheet, c.ties);
        if (cur.dead) throw new StateWriteError(`${target}已经不在人世，放不走的只有记忆。`, 409);
        const st = releaseRelation(cur, now);
        sheets[target] = { ...sheet, relationState: st, updatedAt: now };
        releaseSnap = { sheets: sheets as Record<string, unknown>, wasImprisoned: cur.imprisoned };
        const freed = bodyState(sheet);
        const reply = freed.unconscious || freed.speech !== "clear" ? "" : "……这次，我记下了。";
        return { sheets, result: { state: st, view: baseView(st), reply, note: "你放她走了。" } };
      });
      const relSnap = releaseSnap as { sheets: Record<string, unknown>; wasImprisoned: boolean } | null;
      try {
        await stateWriter.updateSession(sessionId, ({ ext, round }) => {
          const nextEvents = appendEvent(ext.npcEvents, {
            line: `你放${target}走了；她离开时回头看了你一眼。`,
            kind: "talk", who: [c.me, target], knownBy: [c.me, target], round, weight: "notable",
          });
          let patch: Record<string, unknown> = { npcEvents: nextEvents };
          if (relSnap?.wasImprisoned) {
            const cons = normalizeConsequenceState(ext.consequences);
            const seeded = seedBeliefs(normalizeBeliefState(cons.beliefs), { eventId: `release:${target}:r${round}:${cons.beliefs.records.length}`, actor: c.me, target, kind: "captivity", severity: 2, label: "曾被囚禁于暗牢，如今重获自由", round }, { sheets: relSnap.sheets, witnesses: [], relayOrigins: [target] });
            patch = { npcEvents: nextEvents, consequences: { ...cons, beliefs: seeded.next, dungeon: markDungeonReleased(normalizeDungeonState(cons.dungeon), target, now) } };
          }
          return { patch, result: null };
        });
      } catch { /* ignore */ }
      return NextResponse.json({ ok: true, action: "release", ...out.result });
    }

    if (action === "attire") {
      const cmd = asRecord(body.cmd);
      const out = await stateWriter.updateSheets(c.sagaId, ({ sheets }) => {
        const sheet = asRecord(sheets[target]);
        const cur = stateFromSheet(sheet, c.ties);
        const shift = attireRelationDelta(cur, {
          action: String(cmd.action || ""),
          nextState: String(cmd.nextState || cmd.state || ""),
          slot: String(cmd.slot || ""),
        });
        if (!shift.undressing && !(shift.delta && Object.values(shift.delta).some((n) => Number(n) !== 0))) {
          return { result: { state: cur, view: baseView(cur), changed: {} as RelationDelta, note: shift.note, undressing: shift.undressing } };
        }
        const applied = applyRelationDelta(cur, shift.delta, shift.note, { at: now, kind: "attire" });
        const changedAny = Object.keys(applied.changed).length > 0;
        // 松褪衣裳不是每次都涨好感，但她的这一下回声要留在日志/画面里
        const nextState: RelationState = changedAny
          ? { ...applied.next, history: applied.next.history }
          : { ...cur, history: [...cur.history, { at: now, kind: "attire", text: shift.note, deltas: {} }].slice(-8), updatedAt: now };
        const pressured = shift.undressing ? tickPressure(nextState, "attire") : nextState;
        if (changedAny || shift.note || pressured !== nextState) sheets[target] = { ...sheet, relationState: pressured, updatedAt: now };
        return { sheets: changedAny || shift.note || pressured !== nextState ? sheets : undefined, result: { state: pressured, view: baseView(pressured), changed: applied.changed, note: shift.note, undressing: shift.undressing } };
      });
      return NextResponse.json({ ok: true, action: "attire", ...out.result });
    }

    return NextResponse.json({ ok: false, error: "不认识的关系动作。" }, { status: 400 });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[relation] error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "关系写入失败" }, { status: 500 });
  }
}
