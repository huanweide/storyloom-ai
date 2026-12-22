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
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizePromptOverrides } from "@/core/game/prompt-studio";
import { appendEvent } from "@/core/game/world-memory";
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

    const attire = attireOfSheetGendered(targetSheet);
    // v3.59.0 · 意愿层次：不再用 403 硬锁。自己的身子随便；别人的意愿由 情分 × 本性 × 场合 算出来，
    // 被制住（身上已捆着）是「拦不住」，不是「肯了」。没肯到 full 这一档 → 她当面回绝（refused），状态不变。
    let bondLabel = "你自己";
    let perm: "look" | "adjust" | "full" = "full";
    let will: WillingnessVerdict;
    let effPerm: "look" | "adjust" | "full" = "full";
    const occasion: WillingnessOccasion = "unknown";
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
        const { scene } = await loadScene(sessionId);
        occ = occasionFromPresent((scene?.present || []) as string[], me, target);
      } catch { /* 拿不到在场名单 → 不辨场合 */ }
      let tendency: ReturnType<typeof tendencyOfEntry> | undefined;
      try {
        const book = seedTendencyBook(normalizeReputeBook(ext.repute), sheets);
        tendency = tendencyOfEntry(reputeOf(book, target));
      } catch { /* 本性拿不到按中性 */ }
      will = willingnessFor({
        isSelf: false, restrained: bound, bondKind: ties.bondKind, stage: ties.stage,
        score: ties.score, affinity: ties.affinity, tendency, occasion: occ,
      });
      effPerm = effectiveAttirePermission(perm, will);
      if (effPerm !== "full") {
        // 她不肯（或只肯到整理外衣那一档）——全身这一手没有得逞：给一句她自己的回绝，不落任何改动、不记事件
        const attemptLine = `${me}想把${target}${def.label}`;
        let reaction: AttireReaction | null = null;
        try {
          const pr = buildAttireRefusalPrompt({
            me, target, bondLabel, willingnessLine: withWillingnessTarget(will, target), attemptLine,
            attireLine: attireContextLine(target, attire), round,
            ...knowledgeFields,
          });
          const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 220, json: true }).catch((e: any) => {
            console.error("[fullbody/refuse] llm failed:", e?.message || e);
            return "";
          });
          reaction = parseAttireReaction(String(raw || ""));
        } catch (e: any) { console.error("[fullbody/refuse] error:", e?.message || e); }
        if (!reaction) reaction = stockAttireReaction("look", target, attemptLine, will.level, !!knowledgeFields.stranger);
        return NextResponse.json({
          ok: true, refused: true, refusedBy: will.level, action: def.id, change: "",
          note: `${target}此刻不肯——${will.reason}。先处好情分，或先制服她。`,
          reaction, willingness: willingnessSnapshot(will), round,
        });
      }
    } else {
      will = willingnessFor({ isSelf: true, occasion });
      effPerm = "full";
    }

    const applied = applyFullbody(attire, actId, text);
    if (!applied.ok) return NextResponse.json({ ok: false, error: applied.error }, { status: 400 });

    // ① 落库 attire（连带 pose/restraints/marks）
    sheets[target] = { ...targetSheet, attire: applied.attire, updatedAt: new Date().toISOString() };
    await prisma.gameSaga.update({ where: { id: session.saga!.id }, data: { characterSheets: sheets as any } });

    // ② 记一条 notable 事件
    const evLine = fullbodyEventLine(def, me, target, isSelf, text);
    const nextEvents = appendEvent(ext.npcEvents, {
      line: evLine,
      kind: "meet",
      who: Array.from(new Set([me, target])),
      knownBy: Array.from(new Set([me, target])),
      round,
      weight: "notable",
    });
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { extensions: mergeExtensions(session.extensions, { npcEvents: nextEvents }) as any },
    });

    // ③ 反应：真调 LLM；失败/解析不出 → 保底（绝不死寂）
    let tendencyLine = "";
    try {
      const entry = reputeOf(normalizeReputeBook(ext.repute), target);
      const isFemale = genderOfSheet(targetSheet) === "female";
      if (entry.fame || entry.corruption || entry.tend) {
        tendencyLine = reputeLine(entry, { isFemale: (n: string) => (n === target ? isFemale : false) });
      }
    } catch { /* 声名行只是锦上添花 */ }

    let reaction = null;
    try {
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
        ...(isSelf ? {} : { willingnessLine: withWillingnessTarget(will, target), actingLine: willingnessActing(will.level, target), stranger: knowledgeFields.stranger }),
        ...(isSelf ? {} : { playerLine: knowledgeFields.playerLine, relationNote: knowledgeFields.relationNote, historyLine: knowledgeFields.historyLine }),
        round,
        hint: fullbodyReactionHint(def),
        systemOverride: normalizePromptOverrides((ext as any).promptOverrides).fullbody_reaction,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 280, json: true }).catch((e: any) => {
        console.error("[fullbody] llm failed:", e?.message || e);
        return "";
      });
      reaction = parseAttireReaction(String(raw || ""));
    } catch (e: any) {
      console.error("[fullbody] reaction error:", e?.message || e);
    }
    if (!reaction) reaction = stockFullbodyReaction(def, target, isSelf, applied.toggled === "off" || def.release === true, isSelf ? undefined : will.level);

    return NextResponse.json({
      ok: true,
      action: def.id,
      change: evLine,
      reaction,
      target: { name: target, attire: applied.attire },
      round,
      willingness: willingnessSnapshot(will),
    });
  } catch (e: any) {
    console.error("[fullbody] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "全身玩法失败" }, { status: 500 });
  }
}
