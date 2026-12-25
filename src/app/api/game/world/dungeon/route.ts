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
  applyTrainingButton, calcWorkOutput, normalizeTrainingState, punishThresholdOf, TRAINING_BUTTONS,
  RULE_DEFS, WORK_DEFS, type RuleId, type WorkId, type TrainingState,
} from "@/core/game/training-buttons";
import { normalizePlaces, cleanPlaceName, travelTo, registerPlace } from "@/core/game/place-ledger";
import {
  INTERROGATION_METHODS, METHOD_LABEL, applyInterrogation, buildInterrogationPrompt, buildPursuePrompt,
  parseInterrogationReply, parsePursueReply, settleClue,
  type IntelClue, type InterrogationMethod, type InterrogationProfile,
} from "@/core/game/dungeon-interrogation";
import { applyFreeChat, buildDungeonChatPrompt, normalizeCustomRules } from "@/core/game/dungeon-chat";
import { normalizeTrainingGender, trainingPronoun } from "@/core/game/training-gender";
import { saveCapsule } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { getBattle, saveBattle } from "@/core/game/battle-store";
import { BATTLE_PUBLIC } from "@/core/game/battle-ledger";
import type { BattleMove, BattleRecord, BattleRound } from "@/core/game/battle-types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
type AnyRec = Record<string, any>;
function asRecord(v: unknown): AnyRec { return v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {}; }

function readOwnedProps(ext: AnyRec): string[] {
  return Array.isArray(ext.townProps) ? Array.from(new Set(ext.townProps.map((x) => String(x || "").trim()).filter(Boolean))) : [];
}

/** 口供给前端看的版本：剥掉被审者自己的「内情」（reality 只留在服务端给查证推演做依据）。 */
function publicClue(c: IntelClue): IntelClue {
  const copy: AnyRec = { ...c };
  delete copy.reality;
  return copy as IntelClue;
}
function publicTraining(t: TrainingState): TrainingState {
  if (!t.interrogation) return t;
  return { ...t, interrogation: { ...t.interrogation, clues: t.interrogation.clues.map(publicClue) } };
}

/** 从人物卡里抽「这个人的档案」喂给审讯 / 查证推演（字段名容错，没有就空着）。 */
function interrogationProfileOf(sheet: AnyRec, name: string): InterrogationProfile {
  const str = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  const identity = str(sheet.identity || sheet.role || sheet.title || sheet.occupation).slice(0, 80);
  const brief = str(sheet.description || sheet.briefDescription || sheet.bio || sheet.background || sheet.summary || sheet.profile || sheet.persona).slice(0, 400);
  const recent: string[] = [];
  for (const key of ["recentEvents", "personalEvents", "timeline", "memoryDigest"]) {
    const arr = sheet[key];
    if (!Array.isArray(arr)) continue;
    for (const x of arr.slice(-6)) {
      const line = typeof x === "string" ? str(x) : str((x as AnyRec)?.summary || (x as AnyRec)?.text || (x as AnyRec)?.line || (x as AnyRec)?.event || "");
      if (line) recent.push(line.slice(0, 140));
    }
  }
  for (const k of ["biography", "longTermBiography", "longMemory"]) {
    const v = sheet[k];
    if (typeof v === "string" && v.trim()) recent.unshift(v.trim().slice(0, 180));
  }
  return { name, identity, brief, recent: recent.slice(0, 8) };
}

function attachTraining<T extends { name: string; axes: { fear: number; affection: number; trust: number } }>(p: T, sheets: AnyRec) {
  const s = asRecord(sheets[p.name]);
  const training = publicTraining(normalizeTrainingState(s.trainingState, p.axes));
  return {
    ...p,
    // v3.92：把人物卡真实性别带到前端（Doll3D 与调教门槛共用，不再默认全员女体）
    gender: normalizeTrainingGender(s?.gender, "female"),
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
            return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
          }
          const baseRs = asRecord(curSheet.relationState);
          const curTraining = normalizeTrainingState(curSheet.trainingState, baseRs.axes);
          // v3.92：真实性别与自调标记——自调绝不内射自己 / 不进入受孕分支；男体锁女性专属项目
          const actorSheet = asRecord((sheets as AnyRec)[c.me]);
          const actorGender = normalizeTrainingGender(actorSheet?.gender, "female");
          const targetGender = normalizeTrainingGender(curSheet?.gender, "female");
          // v3.93：施加者（玩家/女施主）自己的高潮值、体力、生命值也存在本人人物卡的 trainingState 里
          const actorTraining = normalizeTrainingState(actorSheet.trainingState, asRecord(actorSheet.relationState).axes);
          const preAttire = normalizeAttire(curSheet.attire || attireOfSheetGendered(curSheet));
          const curBead = (preAttire.insertables || []).find((i) => i.where === "rear" && /珠|bead/i.test(String(i.name || "")));
          const currentBeadDepth = curBead ? Math.max(1, Math.min(5, Math.round(Number(curBead.depth) || 1))) : 0;
          const curWorldStats = asRecord(curSheet.worldStats);
          const curCorruption = Math.max(0, Math.min(100, Math.round(Number(curWorldStats.corruption) || 0)));
          const res = applyTrainingButton({
            state: curTraining,
            buttonId,
            actor: c.me,
            target: name,
            round,
            ownedItems: ownedProps,
            nowIso: now,
            actorGender,
            targetGender,
            isSelf,
            actorState: isSelf ? curTraining : actorTraining,
            currentBeadDepth,
            corruption: curCorruption,
            // v3.103：节奏层（不传时数值行为原样；游戏内统一启用）
            paceMode: true,
          });
          if (!res.ok) return { result: res };
          let nextAttire = preAttire;
          if (res.markLabel) {
            const marks = [...(nextAttire.marks || []), { label: res.markLabel, at: Date.now() }].slice(-12);
            nextAttire = { ...nextAttire, marks };
          }
          // v3.90.0 / v3.96.0：确定性塞入/取出与拉珠多节 depth 同步到同一张 attire.insertables
          if (Array.isArray(res.insertablePatch) && res.insertablePatch.length > 0) {
            const at = Date.now();
            let insertables = [...(nextAttire.insertables || [])];
            for (const p of res.insertablePatch as Array<{ name: string; where: "rear" | "front" | "mouth"; depth?: number }>) {
              insertables = insertables.filter((i) => !(i.where === p.where && i.name === p.name));
              insertables.push({ name: p.name, where: p.where, at, ...(p.depth != null ? { depth: p.depth } : {}) });
            }
            nextAttire = { ...nextAttire, insertables: insertables.slice(-6) };
          }
          if (res.removeInsertableItem) {
            const rm = res.removeInsertableItem;
            nextAttire = { ...nextAttire, insertables: (nextAttire.insertables || []).filter((i) => !(i.where === rm.where && i.name === rm.name)) };
          }
          if (res.removeInsertables) {
            nextAttire = { ...nextAttire, insertables: [] };
          }
          const nextWorldStats = res.corruptionDelta
            ? { ...curWorldStats, corruption: Math.max(0, Math.min(100, curCorruption + res.corruptionDelta)) }
            : curSheet.worldStats;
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
          const nextSheets: AnyRec = {
            ...(sheets as AnyRec),
            [name]: { ...curSheet, name, trainingState: res.state, attire: nextAttire, relationState: nextRs, ...(nextWorldStats ? { worldStats: nextWorldStats } : {}), updatedAt: now },
          };
          if (!isSelf && res.actorState && (sheets as AnyRec)[c.me]) {
            nextSheets[c.me] = { ...actorSheet, name: c.me, trainingState: res.actorState, updatedAt: now };
          }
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
}, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });

        // 战录升级（v3.92）：暗牢调教也进战录——一场 = 一名对象 × 当前故事轮次，
        // 每次确定性按钮结算追加一轮（零 LLM）。私密事 exposure=secret，只当事人知道；
        // publicEvent（示众）才写成人人皆知。胶囊与认知已由上面的 saveCapsule/appendEvent 落过，
        // 这里标 factsSettledAt 防止其它入口重复落事实。
        try {
          const battleId = `dun_${name}_${round}`;
          const prev = await getBattle(c.sagaId, battleId);
          const btnLabel = TRAINING_BUTTONS.find((b) => b.id === buttonId)?.label || buttonId;
          const move: BattleMove = {
            actor: c.me,
            target: name,
            side: "left",
            move: btnLabel,
            moveType: "other",
            text: String(res.fixedReply || res.capsuleLine || btnLabel).slice(0, 500),
            ...(res.climax ? { tier: "critical_success" as const } : res.fainted ? { tier: "critical_fail" as const } : {}),
            effects: {
              ...(res.deltas && typeof res.deltas === "object" ? { deltas: res.deltas } : {}),
              climax: Boolean(res.climax),
              pulse: res.pulse || "none",
              ...(res.markLabel ? { mark: res.markLabel } : {}),
              ...(res.ruleBreach ? { ruleBreach: res.ruleBreach } : {}),
              ...(res.fainted ? { fainted: true } : {}),
            },
          };
          const brow: BattleRound = {
            index: (prev?.rounds?.length || 0) + 1,
            moves: [move],
            narration: String(res.capsuleLine || res.fixedReply || btnLabel).slice(0, 2200),
            ...(res.ruleBreach ? { events: [String(res.ruleBreach)] } : {}),
            atRound: round,
            label: btnLabel,
            atMs: Date.now(),
          };
          const atMs = Date.now();
          const rec: BattleRecord = prev
            ? { ...prev, rounds: [...prev.rounds, brow], updatedAt: atMs }
            : {
                id: battleId,
                sagaId: c.sagaId,
                title: isSelf ? `暗牢调教 · ${name} 自调` : `暗牢调教 · ${c.me} 对 ${name}`,
                mode: "battle",
                venue: "dungeon",
                exposure: res.publicEvent ? "public" : "secret",
                knownBy: res.publicEvent ? [BATTLE_PUBLIC] : [c.me, name].filter(Boolean),
                left: [c.me],
                right: [name],
                hp: {},
                maxHp: {},
                rounds: [brow],
                status: "finished",
                result: res.publicEvent ? "暗牢里当众示众的一场调教" : "暗牢里的一段调教",
                triggerRound: round,
                sessionId,
                factsSettledAt: atMs,
                createdAt: atMs,
                updatedAt: atMs,
              };
          if (prev && res.publicEvent) {
            rec.exposure = "public";
            rec.knownBy = [BATTLE_PUBLIC];
          }
          await saveBattle(c.sagaId, rec);
        } catch { /* 战录落盘失败不影响调教结算 */ }

        let nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: res.capsuleLine,
          kind: res.publicEvent ? "witness" : (isSelf ? "pose" : "deed"),
          who: Array.from(new Set([c.me, name])).filter(Boolean),
          knownBy: Array.from(new Set([c.me, name])).filter(Boolean),
          round,
          weight: "notable",
          turnId: null,
          source: "panel",
          action: buttonId,
          target: name,
          outcome: res.capsuleLine,
        });
        if (res.publicEvent) {
          nextEvents = appendEvent(nextEvents, {
            line: res.publicEvent,
            kind: "rumor",
            who: [c.me, name],
            knownBy: [c.me, name],
            round,
            weight: "notable",
            turnId: null,
            source: "panel",
            action: buttonId,
            target: name,
            outcome: res.publicEvent,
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
            // v3.92：确定性结算的生理字段原样回给状态栏 / 即时反馈（此前只入库未回传，前端永远看不到）
            fainted: Boolean(res.fainted),
            creampie: Boolean(res.creampie),
            ...(res.pregnancyNotice ? { pregnancyNotice: res.pregnancyNotice } : {}),
            // v3.93：施加者自己的高潮/射精值、体力与昏倒同步回传（前端展示双方状态条）
            actorClimax: Boolean(res.actorClimax),
            actorFainted: Boolean(res.actorFainted),
            actorDeltas: Array.isArray(res.actorDeltas) ? res.actorDeltas : [],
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

    // ── v3.103：审讯 · 问话（LLM 扮演被审者；问什么、招什么、真假与埋伏全部由模型推演，不设情报模板）──
    if (action === "interrogate") {
      if (isSelf) return NextResponse.json({ ok: false, error: "不能审讯自己——选一个被关押的人。" }, { status: 400 });
      const method = String(body.method || "press").trim() as InterrogationMethod;
      if (!INTERROGATION_METHODS.some((m) => m.id === method)) return NextResponse.json({ ok: false, error: "不认识的审讯手段。" }, { status: 400 });
      const question = String(body.question || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const fresh = await stateWriter.updateSheets<{ sheet: AnyRec }>(c.sagaId, ({ sheets }) => ({
        result: { sheet: asRecord((sheets as AnyRec)[name] || c.sheets[name]) },
      }));
      const sheet0 = fresh.result.sheet;
      if (!sheet0?.relationState?.imprisoned) return NextResponse.json({ ok: false, error: `${name}不在暗牢里——得先在正文里把 TA 掳走或诱骗进来关押。` }, { status: 400 });
      const curTraining0 = normalizeTrainingState(sheet0.trainingState, asRecord(sheet0.relationState).axes);
      const targetGender0 = normalizeTrainingGender(sheet0.gender, "female");
      if (curTraining0.fainted) return NextResponse.json({ ok: false, error: "对方已经昏过去了——先让其醒来（洗浴/休整）再问。" }, { status: 400 });
      if (method === "torture" && curTraining0.health <= 30) return NextResponse.json({ ok: false, error: "再拷打下去人要没命了——先让人缓过来（洗浴/休整/安抚）再问。" }, { status: 400 });
      const prompt = buildInterrogationPrompt({
        actor: c.me, target: name, targetGender: targetGender0, round: c.round, method, question,
        state: curTraining0, profile: interrogationProfileOf(sheet0, name),
      });
      let raw = "";
      try {
        raw = await completeText(prompt.system, prompt.user, { temperature: 0.82, maxTokens: 520, json: true });
      } catch (e) {
        return NextResponse.json({ ok: false, error: `推演没有回上来（${e instanceof Error ? e.message.slice(0, 70) : "模型调用失败"}）——再问一次。` }, { status: 502 });
      }
      const utterance = parseInterrogationReply(raw);
      if (!utterance) return NextResponse.json({ ok: false, error: "推演回执读不出来（模型没有按约定给出 JSON）——再问一次。" }, { status: 502 });
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
        const now = new Date().toISOString();
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const sheet = asRecord((sheets as AnyRec)[name]);
          if (!sheet?.relationState?.imprisoned) return { result: { ok: false, error: `${name}不在暗牢里。` } };
          const baseRs = asRecord(sheet.relationState);
          const curTraining = normalizeTrainingState(sheet.trainingState, baseRs.axes);
          const res = applyInterrogation({ state: curTraining, target: name, round, method, utterance, at: now });
          if (!res.ok) return { result: res };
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
              { at: now, kind: `interrogate:${method}`, text: res.capsuleLine, deltas: {} },
            ].slice(-8),
            updatedAt: now,
          };
          const nextSheets: AnyRec = { ...(sheets as AnyRec), [name]: { ...sheet, name, trainingState: res.state, relationState: nextRs, updatedAt: now } };
          return { sheets: nextSheets, result: { ...res, sheets: nextSheets, reply: utterance.reply } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };
        saveCapsule({
          sagaId: c.sagaId, sessionId, venue: "dungeon", round, actor: c.me, target: name,
          action: `interrogate:${method}`,
          detail: `问：「${question || "（默问）"}」→ ${String(utterance.reply).slice(0, 300)}`,
          summary: res.capsuleLine, visibility: "secret", knownBy: [c.me, name],
        }, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });
        const clueLine = res.clue ? `｜口供「${res.clue.topic}」${res.clue.claim}` : "";
        const nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: `${c.me}审问${name}（${METHOD_LABEL[method]}）：${String(utterance.reply).slice(0, 140)}${clueLine}`.slice(0, 280),
          kind: "deed", who: [c.me, name], knownBy: [c.me], round, weight: "notable", turnId: null,
          source: "panel", action: `dungeon:interrogate:${method}`, target: name, outcome: res.capsuleLine,
        });
        return {
          patch: { npcEvents: nextEvents },
          result: {
            ok: true, reply: utterance.reply, speaks: res.speaks, deltas: res.deltas, pulse: res.pulse,
            capsuleLine: res.capsuleLine, method, methodLabel: METHOD_LABEL[method],
            clue: res.clue ? publicClue(res.clue) : null,
          },
        };
      });
      const result = out.result || { ok: false, error: "审讯未成" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.103：按口供去查证（LLM 裁定真伪与收益；物品进主线背包、钱进钱囊、地点进地图、中伏伤身全部真实落账）──
    if (action === "pursue_intel") {
      const clueId = String(body.clueId || "").trim();
      if (!clueId) return NextResponse.json({ ok: false, error: "缺少要查证的口供。" }, { status: 400 });
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round, items, stateId }) => {
        const read = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const sheet = asRecord((sheets as AnyRec)[name]);
          const st = normalizeTrainingState(sheet?.trainingState, asRecord(sheet?.relationState).axes);
          return { result: { sheet, clues: st.interrogation?.clues || [] } };
        });
        const sheet = asRecord(read.result.sheet);
        const clues = (Array.isArray(read.result.clues) ? read.result.clues : []) as IntelClue[];
        const clue = clues.find((x) => x.id === clueId);
        if (!clue) return { result: { ok: false, error: "没有这条口供。" } };
        if (clue.verdict !== "unverified") return { result: { ok: false, error: "这条口供已经查证过了。" } };
        const econ = normalizeEconomy((ext as AnyRec).economy);
        const places = normalizePlaces((ext as AnyRec).places);
        const prompt = buildPursuePrompt({
          actor: c.me, target: name, clue, round, profile: interrogationProfileOf(sheet, name),
          world: {
            place: places.current || "地牢",
            knownPlaces: places.known,
            items: (Array.isArray(items) ? items : []).slice(0, 20).map((i: AnyRec) => `${i?.name || "?"}×${Number(i?.quantity) || 1}`),
            townProps: readOwnedProps(ext as AnyRec),
            wallet: `${econ.wallet.amount} ${econ.wallet.currency}`,
          },
        });
        let raw = "";
        try {
          raw = await completeText(prompt.system, prompt.user, { temperature: 0.65, maxTokens: 760, json: true });
        } catch (e) {
          return { result: { ok: false, error: `推演没有回上来（${e instanceof Error ? e.message.slice(0, 70) : "模型调用失败"}）——再试一次。` } };
        }
        const outcome = parsePursueReply(raw);
        if (!outcome) return { result: { ok: false, error: "推演回执读不出来（模型没有按约定给出 JSON）——再试一次。" } };

        // 真实出行：必须离开当前所在（不能在地牢里原地查证）。模型给的目的地无效时依次回退到口供牵涉地、当前所在之外。
        const here = places.current || "地牢";
        let destination = cleanPlaceName(outcome.place);
        if (!destination || destination === here) {
          const alt = cleanPlaceName(clue.about);
          destination = alt && alt !== here ? alt : `${here}之外`;
        }
        const walked = travelTo(places, destination, round);

        // 物品先算好（只在 confirmed 时给）：写进主线当前回合的真实背包 items
        const baseItems: AnyRec[] = Array.isArray(items) ? items.map((i) => ({ ...(i as AnyRec) })) : [];
        const nextItems: AnyRec[] = [...baseItems];
        const gainedItems: Array<{ name: string; quantity: number }> = [];
        if (outcome.verdict === "confirmed") {
          for (const nm of outcome.gains.items) {
            const idx = nextItems.findIndex((i) => i && (!i.owner || i.owner === c.me) && String(i.name) === nm);
            if (idx >= 0) {
              nextItems[idx] = { ...nextItems[idx], quantity: (Number(nextItems[idx].quantity) || 1) + 1 };
            } else {
              nextItems.push({
                name: nm, quantity: 1, category: "other",
                source: `地牢口供「${clue.topic}」查证所得`, acquiredRound: round, owner: c.me,
                custom: true, from: name, fromRound: round,
              });
            }
            gainedItems.push({ name: nm, quantity: 1 });
          }
        }
        const gotItems = gainedItems.length > 0;
        const now = new Date().toISOString();
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const cur = asRecord((sheets as AnyRec)[name]);
          const curSt = normalizeTrainingState(cur.trainingState, asRecord(cur.relationState).axes);
          const settled = settleClue(curSt, clueId, outcome);
          if (!settled.ok) return { result: settled };
          const nextSheets: AnyRec = { ...(sheets as AnyRec), [name]: { ...cur, name, trainingState: settled.state, updatedAt: now } };
          const actorDamage: string[] = [];
          if (outcome.verdict !== "confirmed") {
            const actorSheet = asRecord((nextSheets as AnyRec)[c.me]);
            if (actorSheet && Object.keys(actorSheet).length > 0) {
              const aSt = normalizeTrainingState(actorSheet.trainingState, asRecord(actorSheet.relationState).axes);
              const dh = outcome.verdict === "trap" ? 10 : 4;
              const ds = outcome.verdict === "trap" ? 10 : 6;
              aSt.health = Math.max(0, aSt.health - dh);
              aSt.stamina = Math.max(0, aSt.stamina - ds);
              nextSheets[c.me] = { ...actorSheet, name: c.me, trainingState: aSt, updatedAt: now };
              actorDamage.push(`你的生命值-${dh}`, `你的体力-${ds}`);
            }
          }
          return { sheets: nextSheets, result: { ...settled, sheets: nextSheets, actorDamage } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };

        // 真实过账：钱进钱囊 / 新地点进地图（只有 confirmed 才有）
        let nextEcon = econ;
        let grantedPlaces: string[] = [];
        if (outcome.verdict === "confirmed") {
          if (outcome.gains.money > 0) nextEcon = { ...econ, wallet: { ...econ.wallet, amount: Math.max(0, Math.round(econ.wallet.amount + outcome.gains.money)) } };
          grantedPlaces = outcome.gains.places.map((p) => cleanPlaceName(p)).filter(Boolean).filter((p) => !places.known.includes(p) && p !== walked.to);
        }
        // 位置自动切换：无论属实、落空还是中伏，人都已经真实动身抵达目的地（places.current 随之改变，visits 累加）
        let nextPlaces = walked.next;
        for (const g of grantedPlaces) nextPlaces = registerPlace(nextPlaces, g);
        const nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: `查证口供「${clue.topic}」（从${name}嘴里问出）：离开「${walked.from || here}」前往「${walked.to}」，${outcome.verdict === "confirmed" ? "属实" : outcome.verdict === "trap" ? "是饵，中了埋伏" : "落空"}｜${outcome.narration.slice(0, 130)}`.slice(0, 290),
          kind: "deed", who: [c.me, name], knownBy: [c.me], round, weight: "notable", turnId: null,
          source: "panel", action: "dungeon:pursue_intel", target: name, outcome: outcome.verdict,
        });
        saveCapsule({
          sagaId: c.sagaId, sessionId, venue: "dungeon", round, actor: c.me, target: name,
          action: "pursue_intel",
          detail: `口供「${clue.topic}」${clue.claim} → ${outcome.narration.slice(0, 260)}`,
          summary: `查证${name}的口供「${clue.topic}」：前往「${walked.to}」，${outcome.verdict === "confirmed" ? "属实兑现" : outcome.verdict === "trap" ? "中了埋伏" : "落空"}${gotItems ? `，得 ${gainedItems.map((g) => g.name).join("、")}` : ""}${outcome.verdict === "confirmed" && outcome.gains.money ? `，进账 ${outcome.gains.money}` : ""}`.slice(0, 110),
          visibility: "secret", knownBy: [c.me, name],
        }, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });
        const patch: Record<string, unknown> = { npcEvents: nextEvents, places: nextPlaces };
        if (outcome.verdict === "confirmed") patch.economy = nextEcon;
        return {
          patch,
          ...(gotItems && stateId ? { stateWrites: [{ id: stateId, items: nextItems }] } : {}),
          result: {
            ok: true, reply: outcome.narration, verdict: outcome.verdict,
            place: walked.to, placeFrom: walked.from || here, placeMoved: walked.moved, placeIsNew: walked.isNew,
            gains: { items: gainedItems.map((g) => g.name), money: outcome.verdict === "confirmed" ? outcome.gains.money : 0, places: grantedPlaces },
            // 只有真实写进 GameState 背包的才算「入包」；没有当前回合状态行时不虚报
            itemsGained: stateId ? gainedItems : [], actorDamage: res.actorDamage || [],
            deltas: [...(res.actorDamage || [])], pulse: outcome.verdict === "confirmed" ? "none" : "hit",
            clue: res.clue ? publicClue(res.clue) : null,
          },
        };
      });
      const result = out.result || { ok: false, error: "查证未成" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.91：自由聊天推演（LLM 说人话，数值/上限由确定性分析器结算）──
    if (action === "chat" || action === "free_chat") {
      const text = String(body.text || "").trim().slice(0, 160);
      if (!text) return NextResponse.json({ ok: false, error: "先对她说点什么。" }, { status: 400 });
      const curSheet0 = asRecord(c.sheets[name]);
      if (!isSelf && !curSheet0?.relationState?.imprisoned) return NextResponse.json({ ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` }, { status: 400 });
      const curTraining0 = normalizeTrainingState(curSheet0.trainingState, asRecord(curSheet0.relationState).axes);
      const actorSheet0 = asRecord((c.sheets as AnyRec)[c.me]);
      const actorGender0 = normalizeTrainingGender(actorSheet0?.gender, "female");
      const targetGender0 = normalizeTrainingGender(curSheet0?.gender, "female");
      if (curTraining0.fainted) {
        const who0 = trainingPronoun(targetGender0);
        return NextResponse.json({ ok: false, error: isSelf ? "你已经昏倒，听不进话——先洗浴休整醒来。" : `${who0}已昏倒，听不进话——先洗浴休整让${who0}醒来。` }, { status: 400 });
      }
      let replyOverride = "";
      try {
        const p = buildDungeonChatPrompt({ actor: c.me, target: name, text, state: curTraining0, round: c.round, targetGender: targetGender0, isSelf });
        const raw = await completeText(p.system, p.user, { temperature: 0.85, maxTokens: 140 }).catch(() => "");
        replyOverride = cleanDungeonReaction(raw, "");
      } catch { replyOverride = ""; }
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
        const now = new Date().toISOString();
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const sheet = asRecord((sheets as AnyRec)[name]);
          if (!isSelf && !sheet?.relationState?.imprisoned) {
            return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
          }
          const baseRs = asRecord(sheet.relationState);
          const curTraining = normalizeTrainingState(sheet.trainingState, baseRs.axes);
          const res = applyFreeChat({
            state: curTraining, text, actor: c.me, target: name, round, nowIso: now,
            actorGender: actorGender0, targetGender: targetGender0, isSelf,
            ...(replyOverride ? { replyOverride } : {}),
          });
          if (!res.ok) return { result: res };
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
              { at: now, kind: "chat:free", text: res.capsuleLine, deltas: {} },
            ].slice(-8),
            updatedAt: now,
          };
          const nextSheets = {
            ...(sheets as AnyRec),
            [name]: { ...sheet, name, trainingState: res.state, relationState: nextRs, updatedAt: now },
          };
          return { sheets: nextSheets, result: { ...res, sheets: nextSheets } };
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
          action: "chat",
          detail: `${text} → ${String(res.fixedReply || "").slice(0, 220)}${res.ruleBreach ? ` | ${res.ruleBreach}` : ""}`,
summary: res.capsuleLine,
visibility: "secret",
knownBy: [c.me, name],
}, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });
        const nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: res.capsuleLine,
          kind: isSelf ? "pose" : "deed",
          who: Array.from(new Set([c.me, name])).filter(Boolean),
          knownBy: Array.from(new Set([c.me, name])).filter(Boolean),
          round,
          weight: "minor",
          turnId: null,
          source: "panel",
          action: "dungeon:chat",
          target: name,
          outcome: res.capsuleLine,
        });
        return {
          patch: { npcEvents: nextEvents },
          result: {
            ok: true,
            reply: res.fixedReply,
            deltas: res.deltas,
            climax: res.climax,
            pulse: res.pulse,
            ruleBreach: res.ruleBreach,
            fainted: res.fainted,
            pregnancyNotice: res.pregnancyNotice,
            capsuleLine: res.capsuleLine,
            budgetLeft: res.budgetLeft,
            spent: res.spent,
            chatLog: res.state.chatLog,
          },
        };
      });
      const result = out.result || { ok: false, error: "聊天未成" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.91：玩家自定义规矩（与固定规矩一起计入规则数平衡，并喂给聊天推演）──
    if (action === "set_custom_rules") {
      const rawIn = Array.isArray(body.customRules) ? body.customRules : [];
      if (rawIn.length > 8) return NextResponse.json({ ok: false, error: "自定义规矩最多 8 条。" }, { status: 400 });
      const customRules = normalizeCustomRules(rawIn);
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        if (!isSelf && !curSheet?.relationState?.imprisoned) {
          return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
        }
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const nextSt = { ...curSt, customRules };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, customRules, notice: customRules.length ? `已记下 ${customRules.length} 条自定义规矩。` : "自定义规矩已清空。" },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── v3.91：一键宽衣/穿衣（直接改同一份 attire，3D 粉偶的衣层随 worn/off 变化）──
    if (action === "set_dress") {
      const mode = body.mode === "nude" ? "nude" : "clothed";
      const CLOTH_SLOTS = ["armor", "outer", "top", "bottom", "intimate", "underwear", "hosiery", "shoes", "accessory"];
      const FALLBACK: Record<string, string> = { outer: "外袍", top: "月白束袖上衣", bottom: "同色下裙", shoes: "绣鞋" };
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        if (!isSelf && !curSheet?.relationState?.imprisoned) {
          return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
        }
        const curAttire = normalizeAttire(curSheet.attire || attireOfSheetGendered(curSheet));
        const worn = asRecord(curAttire.worn);
        const off = asRecord(curAttire.off);
        if (mode === "nude") {
          for (const slot of CLOTH_SLOTS) {
            const w = asRecord(worn[slot]);
            if (w.name) {
              off[slot] = String(w.name);
              worn[slot] = { ...w, state: "off" };
            }
          }
          if (!off.accessory) off.accessory = "发饰";
        } else {
          for (const slot of CLOTH_SLOTS) {
            const nm = String(off[slot] || "").trim();
            if (nm && nm !== "发饰") {
              worn[slot] = { slot, name: nm, state: "worn" };
            }
            delete off[slot];
          }
          const active = (slot: string) => {
            const w = asRecord(worn[slot]);
            return Boolean(w.name) && w.state !== "off";
          };
          if (!active("armor") && !active("outer")) worn.outer = { slot: "outer", name: FALLBACK.outer, state: "worn" };
          if (!active("top") && !active("intimate")) worn.top = { slot: "top", name: FALLBACK.top, state: "worn" };
          if (!active("bottom") && !active("underwear")) worn.bottom = { slot: "bottom", name: FALLBACK.bottom, state: "worn" };
          if (!active("shoes")) worn.shoes = { slot: "shoes", name: FALLBACK.shoes, state: "worn" };
        }
        const nextAttire = { ...curAttire, worn, off } as typeof curAttire;
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, attire: nextAttire } },
          result: { ok: true, attire: nextAttire, dressed: mode === "clothed", notice: mode === "nude" ? "衣衫尽褪，只剩赤裸。" : "衣衫重新穿好。" },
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
      const npcEvents = res.eventLine
        ? appendEvent((ext as AnyRec).npcEvents, {
            line: res.eventLine,
            kind: eventKind,
            who: [c.me, name],
            knownBy: [c.me, name],
            round,
            weight: "notable",
            turnId: null,
            source: "panel",
            action,
            target: name,
            outcome: res.eventLine,
          })
        : (ext as AnyRec).npcEvents;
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
