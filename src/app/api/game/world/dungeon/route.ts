/**
 * 地牢 API（v3.82.0 → v3.89.0 确定性调教层 + 规则/工作/烙印）
 *  GET  /api/game/world/dungeon?sessionId=…
 *  POST /api/game/world/dungeon { sessionId, with, act, ... }
 *       支持原有 DungeonAct + v3.89 确定性调教：
 *         act: "train" + buttonId   → 1ms 确定性结算，零 LLM 等待，返回 pulse 驱动 3D 高潮/受击动画
 *         act: "toggle_rule" + ruleId → 开关持续规则条款
 *         act: "set_work" + work      → 分配石室工作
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
import { normalizeAttire, attireOfSheetGendered } from "@/core/game/attire";
import {
  applyDungeonAction, buildDungeonReactionPrompt, buildSelfDungeonView, cleanDungeonReaction,
  DUNGEON_ACTION_DEFS, isDungeonAct, listPrisoners, type DungeonRecord,
} from "@/core/game/dungeon";
import {
  applyTrainingButton, calcWorkOutput, normalizeTrainingState, punishThresholdOf,
  RULE_DEFS, WORK_DEFS, type RuleId, type WorkId,
} from "@/core/game/training-buttons";
import { saveCapsule } from "@/core/game/capsule-memory";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
type AnyRec = Record<string, any>;
function asRecord(v: unknown): AnyRec { return v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {}; }

function readOwnedProps(ext: AnyRec): string[] {
  return Array.isArray(ext.townProps) ? Array.from(new Set(ext.townProps.map((x) => String(x || "").trim()).filter(Boolean))) : [];
}

function attachTraining<T extends { name: string; axes: { fear: number; affection: number; trust: number } }>(p: T, sheets: AnyRec) {
  const s = asRecord(sheets[p.name]);
  const training = normalizeTrainingState(s.trainingState, p.axes);
  return {
    ...p,
    training,
    punishThreshold: punishThresholdOf(training),
    output: calcWorkOutput(training),
  };
}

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
    const selfRaw = buildSelfDungeonView(c.me, c.sheets[c.me], cons.dungeon);
    const prisonersRaw = listPrisoners(cons.dungeon, c.sheets);
    return NextResponse.json({
      ok: true,
      me: c.me,
      self: selfRaw ? attachTraining(selfRaw, c.sheets) : null,
      round: c.round,
      prisoners: prisonersRaw.map((p) => attachTraining(p, c.sheets)),
      attitude: deriveWorldAttitude(cons.transgression),
      actions: DUNGEON_ACTION_DEFS,
      enforcement: cons.encounters,
      raidInfo: ENCOUNTER_INFO,
      upkeep: cons.upkeep,
      wallet: normalizeEconomy((c.ext as AnyRec).economy).wallet,
      ownedProps: readOwnedProps(c.ext),
    });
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

    const c = await loadCtx(sessionId);
    const isSelf = name === c.me;

    // ── v3.89：确定性调教按钮（1ms 结算，零 LLM）──
    if (action === "train") {
      const buttonId = String(body.buttonId || "").trim();
      if (!buttonId) return NextResponse.json({ ok: false, error: "缺少 buttonId" }, { status: 400 });
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
        const now = new Date().toISOString();
        const cons = normalizeConsequenceState((ext as AnyRec).consequences);
        const ownedProps = readOwnedProps(ext as AnyRec);
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const curSheet = asRecord((sheets as AnyRec)[name]);
          if (!isSelf && !curSheet?.relationState?.imprisoned) {
            return { result: { ok: false, error: `${name}不在暗牢里——得先在正文里战胜她掳走，或将她诱骗进来关押。` } };
          }
          const baseRs = asRecord(curSheet.relationState);
          const curTraining = normalizeTrainingState(curSheet.trainingState, baseRs.axes);
          const res = applyTrainingButton({
            state: curTraining,
            buttonId,
            actor: c.me,
            target: name,
            round,
            ownedItems: ownedProps,
            nowIso: now,
          });
          if (!res.ok) return { result: res };
          let nextAttire = normalizeAttire(curSheet.attire || attireOfSheetGendered(curSheet));
          if (res.markLabel) {
            const marks = [...(nextAttire.marks || []), { label: res.markLabel, at: Date.now() }].slice(-12);
            nextAttire = { ...nextAttire, marks };
          }
          // v3.90.0：确定性塞入/取出同步到同一张 attire.insertables（此身状态栏、主正文、推演共享）
          if (Array.isArray(res.insertablePatch) && res.insertablePatch.length > 0) {
            const at = Date.now();
            let insertables = [...(nextAttire.insertables || [])];
            for (const p of res.insertablePatch) {
              insertables = insertables.filter((i) => !(i.where === p.where && i.name === p.name));
              insertables.push({ name: p.name, where: p.where, at });
            }
            nextAttire = { ...nextAttire, insertables: insertables.slice(-6) };
          }
          if (res.removeInsertables) {
            nextAttire = { ...nextAttire, insertables: [] };
          }
          // 同步关系轴（fear/desire/affection/trust）供全游戏共读
          const prevAxes = asRecord(baseRs.axes);
          const nextRs = {
            ...baseRs,
            axes: {
              affection: Number(prevAxes.affection) || 0,
              trust: Math.max(0, Math.min(100, res.state.taming)),
              desire: Number(prevAxes.desire) || 0,
              fear: res.state.fear,
            },
            history: [
              ...(Array.isArray(baseRs.history) ? baseRs.history : []),
              { at: now, kind: `train:${buttonId}`, text: res.capsuleLine, deltas: {} },
            ].slice(-8),
            updatedAt: now,
          };
          const nextSheets = {
            ...(sheets as AnyRec),
            [name]: { ...curSheet, name, trainingState: res.state, attire: nextAttire, relationState: nextRs, updatedAt: now },
          };
          return { sheets: nextSheets, result: { ...res, sheets: nextSheets, attire: nextAttire } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };
        saveCapsule({
          sagaId: c.sagaId,
          sessionId,
          venue: "dungeon",
          round,
          actor: c.me,
          target: name,
          action: buttonId,
          detail: `${res.fixedReply}${res.ruleBreach ? ` | ${res.ruleBreach}` : ""}`,
          summary: res.capsuleLine,
          visibility: res.publicEvent ? "public" : "secret",
          knownBy: [c.me, name],
        });
        let nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: res.capsuleLine,
          kind: res.publicEvent ? "witness" : (isSelf ? "pose" : "deed"),
          who: Array.from(new Set([c.me, name])).filter(Boolean),
          knownBy: Array.from(new Set([c.me, name])).filter(Boolean),
          round,
          weight: "notable",
        });
        if (res.publicEvent) {
          nextEvents = appendEvent(nextEvents, {
            line: res.publicEvent,
            kind: "rumor",
            who: [c.me, name],
            knownBy: [c.me, name],
            round,
            weight: "notable",
          });
        }
        const selfRaw = buildSelfDungeonView(c.me, res.sheets[c.me], cons.dungeon);
        const prisonersRaw = listPrisoners(cons.dungeon, res.sheets);
        return {
          patch: { npcEvents: nextEvents },
          result: {
            ok: true,
            me: c.me,
            self: selfRaw ? attachTraining(selfRaw, res.sheets) : null,
            prisoners: prisonersRaw.map((p) => attachTraining(p, res.sheets)),
            reply: res.fixedReply,
            deltas: res.deltas,
            climax: res.climax,
            pulse: res.pulse,
            ruleBreach: res.ruleBreach,
            publicEvent: res.publicEvent,
            capsuleLine: res.capsuleLine,
            ownedProps,
          },
        };
      });
      const result = out.result || { ok: false, error: "调教失败" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.89：开关持续规则条款 ──
    if (action === "toggle_rule") {
      const ruleId = String(body.ruleId || "").trim() as RuleId;
      if (!RULE_DEFS.some((r) => r.id === ruleId)) return NextResponse.json({ ok: false, error: "未知规则" }, { status: 400 });
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const has = curSt.rules.includes(ruleId);
        const nextRules = has ? curSt.rules.filter((x) => x !== ruleId) : [...curSt.rules, ruleId];
        const nextSt = { ...curSt, rules: nextRules };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, ruleId, enabled: !has },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── v3.89：分配石室工作 ──
    if (action === "set_work") {
      const work = String(body.work || "").trim() as WorkId;
      if (!WORK_DEFS.some((w) => w.id === work)) return NextResponse.json({ ok: false, error: "未知工作" }, { status: 400 });
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const nextSt = { ...curSt, work };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, output: calcWorkOutput(nextSt) },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── 原有 DungeonAct 兼容（pose / restraint / whip / release / kill ...）──
    if (!isDungeonAct(action)) return NextResponse.json({ ok: false, error: "不认识的处置。" }, { status: 400 });
    const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
      const cons = normalizeConsequenceState((ext as AnyRec).consequences);
      const now = new Date().toISOString();
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const res = applyDungeonAction(cons, sheets as Record<string, unknown>, {
          actor: c.me,
          name,
          act: action,
          round,
          at: now,
          text: String(body.text || ""),
          confirm: body.confirm === true,
          ...(typeof body.pose === "string" ? { pose: body.pose } : {}),
          ...(typeof body.restraint === "string" ? { restraint: body.restraint } : {}),
        });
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
      const eventKind = ["bind", "dual", "whip", "wax", "spank", "humiliate", "kill"].includes(action) ? "betray" : "talk";
      const npcEvents = res.eventLine ? appendEvent((ext as AnyRec).npcEvents, { line: res.eventLine, kind: eventKind, who: [c.me, name], knownBy: [c.me, name], round, weight: "notable" }) : (ext as AnyRec).npcEvents;
      const patch: Record<string, unknown> = { consequences };
      if (res.eventLine) patch.npcEvents = npcEvents;
      const selfRaw = buildSelfDungeonView(c.me, res.sheets[c.me], dungeon);
      const prisonersRaw = listPrisoners(dungeon, res.sheets);
      const publicResult = {
        ok: true, me: c.me,
        self: selfRaw ? attachTraining(selfRaw, res.sheets) : null,
        action, name, reply, note: res.note, deltaWords: res.deltaWords, changed: res.changed,
        disposition: res.disposition, attire: res.attire || null, incident: res.incident || null,
        released: !!res.released, dead: !!res.dead,
        prisoners: prisonersRaw.map((p) => attachTraining(p, res.sheets)),
        attitude: deriveWorldAttitude(consequences.transgression),
        round, enforcement: consequences.encounters, raidInfo: ENCOUNTER_INFO,
        upkeep: consequences.upkeep, wallet: normalizeEconomy((ext as AnyRec).economy).wallet,
        ownedProps: readOwnedProps(ext as AnyRec),
      };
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
