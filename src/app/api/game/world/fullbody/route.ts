/**
 * 全身玩法（v3.48.0）
 *
 *  POST /api/game/world/fullbody  { sessionId, with, act, text? }
 *     → 摆弄姿态 / 绳缚拘束（成对开关）/ 全身调教
 *     → 状态落在人物卡 sheet.attire 的 pose / restraints / marks 上（与衣装同一份，主叙事/传音/画像都看得见）
 *     → 记一条 notable 事件；真调 LLM 让对方（或主角自己的身体）给出第一人称反应（npcSay/npcBody/mood/scene）
 *     → 返回 { ok, change, action, reaction, target:{ name, attire } }
 *
 * 意愿（v3.59.0）：自己随便；别人按 情分 × 本性 × 场合 算意愿层次（抗拒/半推半就/主动），
 *   被制住（身上捆着）是「拦不住」不是「肯了」。没肯到 full 这一档 → 她当面回绝（200 + refused + reaction），状态不变。
 */
import { availableTools, toolConflict, type WardrobeTool } from "@/core/game/wardrobe-tools";
import { updateWornSheets } from "@/core/game/wardrobe-writer";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizePromptOverrides } from "@/core/game/prompt-studio";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { classifyFullbodyTransgression, recordTransgression } from "@/core/game/transgression";
import { seedBeliefs } from "@/core/game/belief-propagation";
import { extractAffiliations } from "@/core/game/dungeon";
import { appendEvent } from "@/core/game/world-memory";
import { bodyActionBlock,bodyState } from "@/core/game/body-state";
import { StateWriteError,stateWriter,type SheetsCtx } from "@/core/game/state-write";
import { canExecuteWorldAction } from "@/core/game/world-action";
import { continueReactionSegments } from "@/core/game/reaction-continuity";
import { findLink } from "@/core/game/world-contacts";
import { playerRelationships } from "@/core/game/bond-stage";
import { buildNpcKnowledge, resolveTies } from "@/core/game/interaction-context";
import { normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { seedTendencyBook, tendencyOfEntry } from "@/core/game/tendency";
import {
  effectiveAttirePermission,
  occasionFromPresent,
  willingnessFor,
  willingnessActing,
  willingnessSnapshot,
  withWillingnessTarget,
  type WillingnessOccasion,
  type WillingnessVerdict,
} from "@/core/game/willingness";
import { loadScene } from "@/lib/game-scene";
import {
  attireContextLine,
  attireContinuitySnapshot,
  attireOfSheetGendered,
  attirePermissionFor,
  buildAttireRefusalPrompt,
  genderOfSheet,
  parseAttireReaction,
  stockAttireReaction,
  type AttireReaction,
} from "@/core/game/attire";
import {
  applyFullbody,
  buildFullbodyPrompt,
  fullbodyActionOf,
  fullbodyEventLine,
  fullbodyReactionHint,
  stockFullbodyReaction,
} from "@/core/game/fullbody";
import {
  applyRelationDelta,
  deedRelationDelta,
  relationActingLine,
  relationGate,
  relationView,
  seedRelationState,
  tickPressure,
  type RelationState,
} from "@/core/game/relation-state";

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

/** v3.59.1：世界快照里的人物（按名取）——补人物卡的来历与关系栏原话 */
function snapshotPeople(raw: unknown): Record<string, AnyRec> {
  try {
    const snap = typeof raw === "string" ? JSON.parse(raw) : raw;
    const chars = (snap as AnyRec)?.characters;
    if (!Array.isArray(chars)) return {};
    const out: Record<string, AnyRec> = {};
    for (const c of chars) if (c && typeof c === "object" && (c as AnyRec).name) out[String((c as AnyRec).name)] = c as AnyRec;
    return out;
  } catch { return {}; }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const target = String(body?.with || body?.target || "").trim();
    const actId = String(body?.act || "").trim();
    const text = String(body?.text || "").trim().slice(0, 12);
    if (!sessionId || !target || !actId) return NextResponse.json({ ok: false, error: "缺少 sessionId / with / act" }, { status: 400 });
    const def = fullbodyActionOf(actId);
    if (!def) return NextResponse.json({ ok: false, error: "没有这种全身动作。" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, currentRound: true, extensions: true, saga: { select: { id: true, characterSheets: true, playAsName: true, relations: true, sourceSnapshot: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const me = ((session.saga?.playAsName || "主角") as string).trim();
    const sheets = { ...((session.saga?.characterSheets || {}) as AnyRec) };
    const targetSheet = sheets[target] as AnyRec | undefined;
    if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });
    const isSelf = target === me;
    const round = session.currentRound || 0;
    const ext = parseExtensions(session.extensions);
    // v3.82 世界内前提：先看主引擎当前场景成员；不在场直接不可发起（面板置灰同一句理由）。
    let scenePresent: string[] | undefined;
    let scenePlace: string | undefined;
    try {
      const loaded = await loadScene(sessionId);
      scenePresent = Array.isArray(loaded.scene?.present) ? loaded.scene.present : undefined;
      scenePlace = loaded.scene?.place || undefined;
    } catch { /* 判不出场景 → 退回人物卡位置 */ }
    const pre = canExecuteWorldAction(
      { verb: "fullbody", target, group: def.group },
      { me, sheets, ext, round, scenePresent, scenePlace },
    );
    const actionType = def.group==="pose" ? (isSelf ? "custom" : "hand") : actId==="gaze" ? "look" : "hand";
    const blocked=(actor:unknown)=>bodyActionBlock(actor,{actionType,actionText:def.group==="pose" && isSelf ? def.label : ""})
      || (isSelf && def.group==="pose" && bodyState(actor).mobility==="fixed" ? "身体受限，暂时无法变换姿势。" : null);
    const physical=blocked(sheets[me]);
    if(physical)return NextResponse.json({ok:false,code:"BODY_BLOCKED",error:physical},{status:409});
    if (pre.code === "ABSENT" || pre.code === "MISSING_TARGET") {
      return NextResponse.json({ ok: false, code: pre.code, error: pre.reason, precondition: pre }, { status: pre.code === "ABSENT" ? 409 : 404 });
    }

    if (!isSelf && def.group==="bind" && (!scenePresent?.includes(target) || targetSheet.dead || targetSheet.alive===false)) {
      return NextResponse.json({ok:false,code:"ABSENT",error:"对方不在跟前"},{status:409});
    }
    const attire = attireOfSheetGendered(targetSheet);
    // v3.59.0 · 意愿层次：不再用 403 硬锁。自己的身子随便；别人的意愿由 情分 × 本性 × 场合 算出来，
    // 被制住（身上已捆着）是「拦不住」，不是「肯了」。没肯到 full 这一档 → 她当面回绝（refused），状态不变。
    let bondLabel = "你自己";
    let perm: "look" | "adjust" | "full" = "full";
    let will: WillingnessVerdict;
    let effPerm: "look" | "adjust" | "full" = "full";
    const occasion: WillingnessOccasion = "unknown";
    let relationState: RelationState | null = null;
    let relationBlocked = false;
    let relationRefusalLine = "";
    // v3.59.1：收拢「你与她的关系」+「她该知道的事」（身份 / 对方是谁 / 关系 / 旧事）
    const snapPeople = snapshotPeople((session.saga as AnyRec)?.sourceSnapshot);
    let knowledgeFields: { personaLine?: string; playerLine?: string; relationNote?: string; historyLine?: string; stranger?: boolean } = {};
    if (!isSelf) {
      const link = findLink(ext.links, me, target);
      const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
      const row = rows.find((r) => r.name === target);
      const ties = resolveTies({
        me, target,
        link: link as AnyRec | null | undefined,
        row: row as AnyRec | undefined,
        events: ext.npcEvents as never,
        targetSheet: targetSheet as AnyRec,
        targetSnapshot: snapPeople[target] || null,
        sagaRelations: ((session.saga as AnyRec)?.relations || null) as AnyRec | null,
      });
      bondLabel = ties.label;
      const knowledge = buildNpcKnowledge({
        me, target,
        meSheet: sheets[me] as AnyRec | undefined,
        targetSheet: targetSheet as AnyRec,
        meSnapshot: snapPeople[me] || null,
        targetSnapshot: snapPeople[target] || null,
        ties,
        events: ext.npcEvents as never,
      });
      knowledgeFields = { personaLine: knowledge.personaLine, playerLine: knowledge.playerLine, relationNote: knowledge.relationNote, historyLine: knowledge.historyLine, stranger: knowledge.stranger };
      const bound = Array.isArray((attire as AnyRec).restraints) && ((attire as AnyRec).restraints as unknown[]).length > 0;
      perm = attirePermissionFor({ isSelf: false, restrained: bound, bondKind: ties.bondKind, stage: ties.stage, score: ties.score });
      let occ: WillingnessOccasion = occasion;
      try {
        if (scenePresent) occ = occasionFromPresent(scenePresent, me, target);
      } catch { /* 拿不到在场名单 → 不辨场合 */ }
      let tendency: ReturnType<typeof tendencyOfEntry> | undefined;
      try {
        const book = seedTendencyBook(normalizeReputeBook(ext.repute), sheets);
        tendency = tendencyOfEntry(reputeOf(book, target));
      } catch { /* 本性拿不到按中性 */ }
      // v3.74.0 · 关系门槛：调教（deed）要么她已经被说服并记住，要么人在囚禁里；其余姿态/束缚仍看意愿。
      relationState = seedRelationState({
        existing: targetSheet.relationState, affinity: ties.affinity, score: ties.score, stage: ties.stage,
        bondKind: ties.bondKind, tendency,
      });
      const gate = relationGate(relationState);
      relationBlocked = def.group === "deed" && !gate.allowed;
      relationRefusalLine = gate.reason;
      will = willingnessFor({
        isSelf: false, restrained: bound, bondKind: ties.bondKind, stage: ties.stage,
        score: ties.score, affinity: ties.affinity, tendency, occasion: occ,
      });
      effPerm = effectiveAttirePermission(perm, will);
      // v3.74.0：走通任一条关系线的调教以关系门为准，不再被旧「半推半就 / 已被制住」意愿二次拦下。
      const deedByRelation = def.group === "deed" && gate.allowed;
      if (relationBlocked || (!deedByRelation && effPerm !== "full")) {
        // 她不肯（意愿不够，或调教的关系门槛还没到）——全身这一手没有得逞：给一句她自己的回绝，不落任何改动、不记事件
        const attemptLine = `${me}想把${target}${def.label}`;
        const refusalWillLine = relationBlocked ? `${target}此刻不肯：${relationRefusalLine}` : withWillingnessTarget(will, target);
        let reaction: AttireReaction | null = null;
        try {
          const pr = buildAttireRefusalPrompt({
            me, target, bondLabel, willingnessLine: refusalWillLine, attemptLine,
            attireLine: attireContextLine(target, attire), round,
            ...knowledgeFields,
          });
          const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 220, json: true }).catch((e: any) => {
            console.error("[fullbody/refuse] llm failed:", e?.message || e);
            return "";
          });
          reaction = parseAttireReaction(String(raw || ""));
        } catch (e: any) { console.error("[fullbody/refuse] error:", e?.message || e); }
        if (!reaction) reaction = stockAttireReaction("look", target, attemptLine, relationBlocked ? "resist" : will.level, !!knowledgeFields.stranger);
        return NextResponse.json({
          ok: true, refused: true, refusedBy: relationBlocked ? "relation" : will.level, action: def.id, change: "",
          note: relationBlocked ? `${target}此刻还不肯——${relationRefusalLine}` : `${target}此刻不肯——${will.reason}。先处好情分，或先制服她。`,
          reaction, willingness: willingnessSnapshot(will), round,
          ...(relationState ? { relation: relationView(relationState, { occasion: occ }) } : {}),
        });
      }
    } else {
      will = willingnessFor({ isSelf: true, occasion });
      effPerm = "full";
      relationState = seedRelationState({ existing: targetSheet.relationState });
    }

    const applied = applyFullbody(attire, actId, text);
    if (!applied.ok) return NextResponse.json({ ok: false, error: applied.error }, { status: 400 });

    // ① 落库 attire（连带 pose/restraints/marks）+ v3.74.0 关系回声（调教走说服/囚禁哪条线，数值都落在人物卡）
    let nextRelation = relationState;
    let relationEcho: { note: string; changed: Record<string, number> } | null = null;
    if (relationState && !isSelf) {
      const shift = deedRelationDelta(relationState, def.group, def.id);
      const appliedDelta = applyRelationDelta(relationState, shift.delta, shift.note, { kind: "fullbody" });
      nextRelation = def.group === "deed" ? tickPressure(appliedDelta.next, "deed") : appliedDelta.next;
      relationEcho = { note: shift.note, changed: appliedDelta.changed as Record<string, number> };
    }
    // v3.82：只合并目标人物这一格（stateWriter 队列里重读最新，不整份覆盖）。关系轴仍在结算时按最新值写入。
    sheets[target] = {
      ...targetSheet, attire: applied.attire, updatedAt: new Date().toISOString(),
      ...(nextRelation ? { relationState: nextRelation } : {}),
    };
    let tools:WardrobeTool[]|undefined;
    const mergeChange=(ctx:SheetsCtx)=>{
      const cur=ctx.sheets[target] as AnyRec|undefined;
      const conflict=blocked(ctx.sheets[me]);
      if(conflict || !cur || JSON.stringify(cur.attire)!==JSON.stringify(targetSheet.attire))
        throw new StateWriteError(conflict || "姿势或穿戴已变化，请重新选择。",409);
      const nextSheets = { ...ctx.sheets };
      nextSheets[target] = {
        ...cur,
        attire: applied.attire,
        ...(nextRelation ? { relationState: nextRelation } : {}),
        updatedAt: new Date().toISOString(),
      };
      return { sheets: nextSheets };
    };
    if (def.group==="bind" || def.release || def.alsoRestraint) {
      await updateWornSheets(sessionId,session.saga!.id,me,ctx=>{
        const next=mergeChange(ctx);
        const reason=toolConflict(attire,applied.attire,availableTools(ctx.items,me,ctx.sheets));
        if (reason) throw new StateWriteError(reason,409);
        tools=availableTools(ctx.items,me,next.sheets);
        return next;
      });
    } else {
      await stateWriter.updateSheets(session.saga!.id,mergeChange);
    }
    const evLine = fullbodyEventLine(def, me, target, isSelf, text);
    // v3.82.0 P0：只有非自愿（被囚或挣不开仍被得逞）的加缚/调教才记越界；自愿的道侣/说服线不记。
    const gatePath = nextRelation ? relationGate(nextRelation).path : null;
    const coerced = !isSelf && (nextRelation?.imprisoned === true || (will.level === "resist" && gatePath !== "persuasion"));
    const tgSignal = classifyFullbodyTransgression({ id: def.id, group: def.group, label: def.label }, { coerced });

    // ③ 反应：真调 LLM；失败/解析不出 → 保底（绝不死寂）
    let tendencyLine = "";
    try {
      const entry = reputeOf(normalizeReputeBook(ext.repute), target);
      const isFemale = genderOfSheet(targetSheet) === "female";
      if (entry.fame || entry.corruption || entry.tend) {
        tendencyLine = reputeLine(entry, { isFemale: (n: string) => (n === target ? isFemale : false) });
      }
    } catch { /* 声名行只是锦上添花 */ }

    let reaction: AttireReaction | null = null;
    try {
      const relationLine = !isSelf && nextRelation ? relationActingLine(nextRelation, target) : "";
      const relationOverridesWill = !isSelf && !!nextRelation && relationGate(nextRelation).allowed;
      const oldActingLine = isSelf || relationOverridesWill ? "" : willingnessActing(will.level, target);
      const pr = buildFullbodyPrompt({
        me,
        target,
        isSelf,
        bondLabel,
        actionLabel: def.label,
        actionLine: `${isSelf ? `${target}（自己）` : `${me} 对 ${target}`}：${applied.line}`,
        attireLine: attireContextLine(target, applied.attire),
        persona: personaOf(targetSheet),
        tendencyLine,
        ...(isSelf ? {} : { willingnessLine: relationOverridesWill ? "" : withWillingnessTarget(will, target), actingLine: `${oldActingLine} ${relationLine}`.trim(), stranger: knowledgeFields.stranger }),
        ...(isSelf ? {} : { playerLine: knowledgeFields.playerLine, relationNote: knowledgeFields.relationNote, historyLine: knowledgeFields.historyLine }),
        round,
        hint: fullbodyReactionHint(def),
        systemOverride: normalizePromptOverrides((ext as any).promptOverrides).fullbody_reaction,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 700, json: true }).catch((e: any) => {
        console.error("[fullbody] llm failed:", e?.message || e);
        return "";
      });
      reaction = parseAttireReaction(String(raw || ""));
    } catch (e: any) {
      console.error("[fullbody] reaction error:", e?.message || e);
    }
    if (!reaction) {
      const fallbackWill = isSelf ? undefined
        : nextRelation && relationGate(nextRelation).path === "captivity" ? "resist"
          : nextRelation && relationGate(nextRelation).path === "persuasion" ? undefined
            : will.level;
      const relPath = !isSelf && nextRelation ? relationGate(nextRelation).path : "";
      if (relPath === "captivity" && nextRelation) {
        const scared = nextRelation.axes.fear >= 65;
        reaction = {
          npcSay: scared ? `（${target}缩了一下，咬着唇没敢挣）……别、别这样……` : `（${target}偏过脸，手攥紧了，忍着没迎合）……你非要这样吗。`,
          npcBody: scared ? "她的身子绷得很紧，呼吸发颤，眼里全是防备。" : "她咬着唇受着，肩背发僵，没有往你手边靠。",
          mood: scared ? "惊惧" : "强忍",
        };
      } else {
        reaction = stockFullbodyReaction(def, target, isSelf, applied.toggled === "off" || def.release === true, fallbackWill);
      }
    }
    if (reaction?.more) reaction = await continueReactionSegments(reaction, { temperature: 0.85 });

    // ② 统一世界事件：当场反应一起写进事件；turnId=null 等下一主回合注入并消费。
    const eventSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    const eventKind = def.group === "deed" ? "deed" as const : def.group === "pose" ? "pose" as const : "restraint" as const;
    const eventOut = await stateWriter.updateSession<string>(sessionId, ({ ext: rawExt, round: latestRound }) => {
      const parsedExt = parseExtensions(rawExt);
      const nextEvents = appendEvent(parsedExt.npcEvents, {
        line: evLine,
        kind: eventKind,
        who: Array.from(new Set([me, target])),
        knownBy: Array.from(new Set([me, target])),
        round: latestRound || round,
        weight: "notable",
        seed: eventSeed,
        turnId: null,
        source: "panel",
        action: "fullbody",
        target,
        outcome: String(def.id || ""),
        reaction,
        effects: {
          wounds: Array.isArray((applied.attire as AnyRec).wounds) ? (applied.attire as AnyRec).wounds.map((w: AnyRec) => `${w.method}${w.partLabel}`) : [],
          ...attireContinuitySnapshot(applied.attire),
          ...(relationEcho && Object.keys(relationEcho.changed).length ? { relationChanged: relationEcho.changed, relationNote: relationEcho.note } : {}),
          attire: def.group || "fullbody",
        },
        at: Date.now(),
      });
      const added = nextEvents[nextEvents.length - 1];
      let patch: Record<string, unknown> = { npcEvents: nextEvents };
      if (tgSignal) {
        const atIso = new Date().toISOString(); const eventRound = latestRound || round;
        const oldCons = normalizeConsequenceState(parsedExt.consequences);
        const rec = recordTransgression(oldCons.transgression, { kind: tgSignal.kind, severity: tgSignal.severity, actor: me, target, label: tgSignal.label, at: atIso, round: eventRound, affiliations: extractAffiliations(targetSheet), id: "fullbody:" + eventSeed });
        const witnesses = (Array.isArray(scenePresent) ? scenePresent : []).filter((n) => n && n !== me && n !== target);
        const origins = nextRelation?.imprisoned ? witnesses : Array.from(new Set([target, ...witnesses]));
        const seeded = seedBeliefs(oldCons.beliefs, { eventId: rec.incident.id, actor: me, target, kind: tgSignal.kind, severity: tgSignal.severity, label: tgSignal.label, round: eventRound }, { sheets, witnesses, relayOrigins: origins });
        patch = { npcEvents: nextEvents, consequences: { transgression: rec.next, beliefs: seeded.next, dungeon: oldCons.dungeon } };
      }
      return { patch, result: added?.id || "" };
    });
    const eventId = eventOut.result;

    return NextResponse.json({
      ok: true,
      action: def.id,
      change: evLine,
      reaction,
      target: { name: target, attire: applied.attire },
      round,
      eventId,
      pending: true,
      willingness: willingnessSnapshot(will),
      ...(tools ? {tools} : {}),
      ...(nextRelation && !isSelf ? { relation: relationView(nextRelation, { occasion }) } : {}),
      ...(relationEcho ? { relationNote: relationEcho.note, relationChanged: relationEcho.changed } : {}),
    });
  } catch (e: any) {
    if (e instanceof StateWriteError) return NextResponse.json({ok:false,error:e.message},{status:e.status});
    console.error("[fullbody] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "全身玩法失败" }, { status: 500 });
  }
}
