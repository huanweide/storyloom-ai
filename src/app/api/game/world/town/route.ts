/**
 * /api/game/world/town —— 城镇沙盒统一接口（v3.88.0）
 *
 * GET  ?sessionId=...
 *   - 幂等调用 ensureAllTownNpcs() 确保商业街/黑市/奴隶/竞技场全员拥有真实 characterSheets 角色卡；
 *   - 返回当前所在位置、在场 NPC、多段赶路状态 journey、钱囊、风声、各场地真卡名册（含头像索引）、
 *     以及最近封装胶囊记忆（不占主正文字数）。
 *
 * POST { sessionId, venue, target, text, actionKind? }
 *   - 在当前城镇背景位置与目标真卡 NPC 就地进行「封装推演」：
 *     1) checkVenueCoherence() 检查是否需要离场过渡（如正与神君对话却进暗牢自调教）；
 *     2) 调 LLM 生成 2–4 句场内即时回应（无 LLM 也有保底）；
 *     3) distillCapsuleLine() 蒸馏 ≤80 字客观经历胶囊，落盘 data/capsules/<sagaId>.json + ext.npcEvents；
 *     4) **绝不跳去正文页、绝不占主正文字数上限**。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeEconomy } from "@/core/game/economy";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { deriveWorldAttitude } from "@/core/game/transgression";
import { listPrisoners } from "@/core/game/dungeon";
import { ensureAllTownNpcs, DEFAULT_TOWN_NPCS } from "@/core/game/town-npc";
import { normalizeJourney, checkVenueCoherence } from "@/core/game/scene-coherence";
import { capsuleToNpcEvent, distillCapsuleLine, loadCapsules, saveCapsule, type CapsuleVenue, type CapsuleVisibility } from "@/core/game/capsule-memory";
import { seedRelationState } from "@/core/game/relation-state";
import { stateWriter } from "@/core/game/state-write";
import { attireOfSheetGendered } from "@/core/game/attire";
import {
  applyAttirePatch,
  applyWorldStatsPatch,
  buildSelfAwarenessContext,
  buildWorldPatchInstruction,
  extractWorldPatch,
  formatSpeechWithGag,
  hasGagRestraint,
  hasSpreaderRestraint,
  isNudeAttire,
  normalizeShopBuffs,
  normalizeTradeContracts,
  normalizeWorldStats,
} from "@/core/game/world-status";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

const VENUES: CapsuleVenue[] = ["town", "market", "shop", "blackmarket", "arena", "dungeon"];

function toVenue(v: unknown): CapsuleVenue {
  const s = String(v || "town");
  if (s === "erotic" || s === "erotic-shop") return "blackmarket";
  return (VENUES.includes(s as CapsuleVenue) ? s : "town") as CapsuleVenue;
}

function summarizeSheet(name: string, sheet: Rec, sagaId: string, isSelf: boolean) {
  const rs = seedRelationState({ existing: sheet?.relationState });
  return {
    name,
    isSelf,
    title: String(sheet?.title || (isSelf ? "本人" : "城中人")),
    role: String(sheet?.role || ""),
    gender: sheet?.gender === "male" ? "male" : "female",
    bio: String(sheet?.bio || "").slice(0, 120),
    townVenue: sheet?.townVenue ? String(sheet.townVenue) : undefined,
    isTownNpc: Boolean(sheet?.isTownNpc),
    forSale: Boolean(sheet?.forSale),
    slavePrice: Number(sheet?.slavePrice) || undefined,
    arenaRank: sheet?.arenaRank ? String(sheet.arenaRank) : undefined,
    imprisoned: Boolean(rs.imprisoned),
    dead: Boolean(rs.dead),
    axes: rs.axes,
    avatarUrl: `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`,
  };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true, sourceSnapshot: true } },
      },
    });
    if (!session || !session.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "").trim() || "主角";
    const rawSheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object"
      ? session.saga.characterSheets
      : {}) as Record<string, Rec>;

    // 全员真人 NPC 幂等建卡：首次打开城镇即补齐，绝不覆盖已有卡
    const ensured = ensureAllTownNpcs(rawSheets);
    if (ensured.createdNames.length > 0 && sagaId) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
        const res = ensureAllTownNpcs(latest as Record<string, Rec>);
        return res.createdNames.length > 0 ? { sheets: res.sheets, result: res.createdNames } : { result: [] };
      }).catch(() => {});
    }
    const sheets = ensured.sheets;

    const ext = parseExtensions(session.extensions) as Rec;
    const econ = normalizeEconomy(ext.economy, typeof session.saga.sourceSnapshot === "string" ? session.saga.sourceSnapshot : "");
    const cons = normalizeConsequenceState(ext.consequences);
    const att = deriveWorldAttitude(cons.transgression);
    const prisoners = listPrisoners(cons.dungeon, sheets);
    const journey = normalizeJourney(ext.journey);
    const currentPlace = String(ext.places?.current || "").trim();
    const presentNames = Array.isArray(ext.places?.present)
      ? ext.places.present.map((x: unknown) => String(x || "").trim()).filter((n: string) => n && n !== me)
      : [];

    const allCards = Object.entries(sheets)
      .filter(([name, s]) => name && s && typeof s === "object")
      .map(([name, s]) => summarizeSheet(name, s as Rec, sagaId, name === me));

    // 确保主角卡也有头像索引
    if (!allCards.some((c) => c.name === me)) {
      allCards.unshift(summarizeSheet(me, {}, sagaId, true));
    }

    const capsules = loadCapsules(sagaId, { sessionId, limit: 20 });
    const meSheet = sheets[me] || {};
    const meAttire = attireOfSheetGendered(meSheet);
    const meStats = normalizeWorldStats(meSheet.worldStats);
    const shopBuffs = normalizeShopBuffs(ext.shopBuffs);
    const tradeContracts = normalizeTradeContracts(ext.tradeContracts);
    const meTags: string[] = [];
    if (isNudeAttire(meAttire)) meTags.push("全裸");
    if (hasSpreaderRestraint(meAttire)) meTags.push("分腿器");
    if (hasGagRestraint(meAttire)) meTags.push("口球");
    if ((meAttire.restraints || []).includes("blindfold")) meTags.push("蒙眼");
    if ((meAttire.restraints || []).includes("collar")) meTags.push("项圈");
    if ((meAttire.restraints || []).includes("leash")) meTags.push("牵绳");

    return NextResponse.json({
      ok: true,
      sagaId,
      me,
      round: Math.max(1, Number(session.currentRound) || 1),
      currentPlace,
      presentNames,
      journey,
      wallet: { amount: econ.wallet.amount, currency: econ.wallet.currency },
      attitude: {
        enforcementAttention: att.enforcementAttention,
        levelLabel: att.levelLabel,
        fearSpread: att.fearSpread,
      },
      prisonerCount: prisoners.length,
      prisonerNames: prisoners.map((p) => p.name),
      cards: allCards,
      venueDefaults: DEFAULT_TOWN_NPCS.map((n) => ({ name: n.name, townVenue: n.townVenue })),
      capsules,
      meStatus: { tags: meTags, stats: meStats, nude: isNudeAttire(meAttire), gagged: hasGagRestraint(meAttire), spreader: hasSpreaderRestraint(meAttire) },
      shopBuffs,
      tradeContracts,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取城镇失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const venue = toVenue(body.venue);
    if (!sessionId || !text) return NextResponse.json({ ok: false, error: "请输入你想说的话或行动" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true } },
      },
    });
    if (!session || !session.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "").trim() || "主角";
    const round = Math.max(1, Number(session.currentRound) || 1);
    const sheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object"
      ? session.saga.characterSheets
      : {}) as Record<string, Rec>;
    const target = String(body.target || "").trim() || me;
    const targetSheet = sheets[target] || {};
    const ext = parseExtensions(session.extensions) as Rec;
    const currentPlace = String(ext.places?.current || "").trim();
    const presentNames = Object.keys(sheets).filter((n) => n !== me && n !== target).slice(0, 4);
    const actionKind = (body.actionKind || (venue === "dungeon" ? (target === me ? "self_private" : "other_dungeon") : venue === "arena" ? "fight" : (venue === "shop" || venue === "blackmarket") ? "trade" : "talk")) as any;

    const coherence = checkVenueCoherence({
      venue: venue === "market" ? "market" : venue,
      actionKind,
      currentPlace,
      presentNpcs: presentNames,
      targetName: target,
    });

    const isSelf = target === me;
    const rawVenue = String(body.venue || "town");
    const roleDesc = String(targetSheet.role || targetSheet.title || "");
    const bioDesc = String(targetSheet.bio || "");
    const rs = seedRelationState({ existing: targetSheet.relationState });
    const meSheet = sheets[me] || {};
    const meAttire = attireOfSheetGendered(meSheet);
    const meStats = normalizeWorldStats(meSheet.worldStats);
    const selfCtx = buildSelfAwarenessContext(me, meAttire, meStats);
    const speech = formatSpeechWithGag(text, meAttire);
    const buffsNow = normalizeShopBuffs(ext.shopBuffs);
    const contractsNow = normalizeTradeContracts(ext.tradeContracts);
    const relContracts = contractsNow.filter((c) => c.withNpc === target && c.status === "active");
    const relBuffs = buffsNow.filter((b) => (b.shopkeeper === target || b.shopkeeper === "*") && (!b.expiresRound || round <= b.expiresRound));
    const realmLine = meSheet.realm || meSheet.level ? `主角境界/身份：${meSheet.realm || meSheet.level}` : "";

    let rawReply = "";
    try {
      rawReply = await completeText(
        `你正在为互动小说的城镇沙盒生成一段 2–4 句的即时现场自由推演（不推进主线正文，绝不写任何括号规则自检）。\n` +
          `场地：${rawVenue}；主角：${me}；当前面对：${target}${isSelf ? "（本人独处）" : `（${roleDesc}）`}。\n` +
          (bioDesc ? `对象小传：${bioDesc}。\n` : "") +
          (realmLine ? `${realmLine}。\n` : "") +
          (isSelf ? "" : `关系轴：好感${rs.axes.affection}/信任${rs.axes.trust}/情动${rs.axes.desire}/畏惧${rs.axes.fear}。\n`) +
          (relBuffs.length ? `已生效交易优惠：${relBuffs.map((b) => b.label).join("、")}。\n` : "") +
          (relContracts.length ? `双方记着的契约/承诺：${relContracts.map((c) => c.terms).join("；")}。\n` : "") +
          (selfCtx ? `\n${selfCtx}\n` : "") +
          (coherence.requiresLeave ? `\n前提衔接：${coherence.transitionLine}\n` : "") +
          `\n【自由推演法则】留白至上！店长/旁人可以根据你的真实衣着、口球、分腿器、境界与谈话内容自由反应——接受讲价、被威压吓住、要求交换条件（如触碰/人情/承诺）、给你披衣服、解开束缚、或拒绝赶人；若你选择带状态外出，也会按处境自由遇人（路人/执法/故人/好色者或安然躲过），绝不套死模板。\n` +
          buildWorldPatchInstruction(),
        `${me}此刻的行动/原话：${speech.text}`,
        { temperature: 0.85, maxTokens: 320 },
      );
      rawReply = String(rawReply || "").trim();
    } catch {
      rawReply = "";
    }
    const { cleanText, patch } = extractWorldPatch(rawReply);
    let reply = cleanText;
    if (!reply) {
      if (speech.gagged) {
        reply = isSelf
          ? `嘴里堵着口球，你只能发出「${speech.muffle}」的低哑声息。`
          : `${target}扫见你唇间的口球，唇角微动：「${speech.muffle}？口里堵着东西呢，是想指给我看，还是先让我给你取了？」`;
      } else {
        reply = isSelf
          ? `你独自停在石室阴影里，照着心念完成「${text.slice(0, 28)}」——四周静悄悄的，没有惊动外人。`
          : `${target}听了你的话，目光在你身上停了片刻，按眼下的身份与分寸应了一句。这段经过已封存在此地，没有打乱主线。`;
      }
    }

    // 真实回写 <world_patch>：attire 穿脱/解绑 + stats 堕落/性经历/露出 + shopBuffs + tradeContracts
    let appliedNotes: string[] = [];
    if (patch?.attire || patch?.stats) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latestSheets }) => {
        const latestAll = { ...(latestSheets as Record<string, Rec>) };
        const latestMe = latestAll[me] || {};
        let changed = false;
        const nextMe: Rec = { ...latestMe };
        if (patch.attire) {
          nextMe.attire = applyAttirePatch(latestMe.attire, patch.attire);
          changed = true;
          if (patch.attire.clearAllRestraints) appliedNotes.push("束缚已全部解除");
          else if (patch.attire.removeRestraint?.length) appliedNotes.push(`解除${patch.attire.removeRestraint.length}项束缚`);
          if (patch.attire.wear?.length) appliedNotes.push(`穿上「${patch.attire.wear.map((w) => w.name).join("、")}」`);
          if (patch.attire.addMark?.length) appliedNotes.push(`留痕「${patch.attire.addMark.join("、")}」`);
        }
        if (patch.stats) {
          const nextStats = applyWorldStatsPatch(latestMe.worldStats, patch.stats);
          nextMe.worldStats = nextStats;
          changed = true;
          if (patch.stats.corruptionDelta) appliedNotes.push(`堕落 ${patch.stats.corruptionDelta > 0 ? "+" : ""}${patch.stats.corruptionDelta}`);
          if (patch.stats.sexPartnersDelta) appliedNotes.push(`性爱人数 +${patch.stats.sexPartnersDelta}`);
          if (patch.stats.exposureDelta) appliedNotes.push(`公开露出 +${patch.stats.exposureDelta}`);
        }
        if (!changed) return { result: false };
        nextMe.updatedAt = new Date().toISOString();
        return { sheets: { ...latestAll, [me]: nextMe }, result: true };
      }).catch(() => {});
    }

    const visibility: CapsuleVisibility =
      venue === "arena" ? "public" : (venue === "dungeon" || venue === "blackmarket") ? "secret" : "witnessed";
    const summary = distillCapsuleLine({
      venue,
      actor: me,
      target,
      action: text.slice(0, 28),
      outcome: reply.replace(/[。！\n].*$/, "").slice(0, 28),
    });

    const capsule = saveCapsule({
      sagaId,
      sessionId,
      venue,
      round,
      actor: me,
      target,
      action: text,
      detail: `${me}：${text}\n${target}：${reply}`,
      summary,
      visibility,
      knownBy: visibility === "public" ? [me, target, ...presentNames] : [me, target],
    });

    // 把精简经历胶囊 + 交易 Buff + 契约写进 session extensions
    await stateWriter.updateSession(sessionId, ({ ext: latestExt }) => {
      const le = latestExt as Rec;
      const evKind = venue === "arena" ? "fight" : (venue === "shop" || venue === "blackmarket") ? "trade" : venue === "dungeon" ? (isSelf ? "pose" : "deed") : "talk";
      const known = visibility === "public" ? [me, target, ...presentNames] : [me, target];
      const nextEvents = appendEvent(le.npcEvents, {
        line: summary,
        kind: evKind,
        who: Array.from(new Set([me, target])).filter(Boolean),
        knownBy: Array.from(new Set(known)).filter(Boolean),
        round,
        weight: "notable",
      });
      const extPatch: Rec = { npcEvents: nextEvents };
      if (patch?.buff && patch.buff.label) {
        const curBuffs = normalizeShopBuffs(le.shopBuffs);
        const nb = {
          id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          shopkeeper: String(patch.buff.shopkeeper || target).trim(),
          label: String(patch.buff.label).trim().slice(0, 40),
          discountPct: Math.max(0, Math.min(100, Math.round(Number(patch.buff.discountPct) || 0))),
          freeNext: Boolean(patch.buff.freeNext),
          ...(Number.isFinite(Number(patch.buff.remainingUses)) && Number(patch.buff.remainingUses) > 0 ? { remainingUses: Math.round(Number(patch.buff.remainingUses)) } : {}),
          ...(Number.isFinite(Number(patch.buff.expiresInRounds)) && Number(patch.buff.expiresInRounds) > 0 ? { expiresRound: round + Math.round(Number(patch.buff.expiresInRounds)) } : {}),
          ...(patch.buff.note ? { note: String(patch.buff.note).slice(0, 80) } : {}),
          createdAt: capsule.at,
        };
        extPatch.shopBuffs = [...curBuffs, nb].slice(-16);
        appliedNotes.push(`获得优惠「${nb.label}」`);
      }
      if (patch?.contract && patch.contract.terms) {
        const curCons = normalizeTradeContracts(le.tradeContracts);
        const nc = {
          id: `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          withNpc: String(patch.contract.withNpc || target).trim(),
          terms: String(patch.contract.terms).trim().slice(0, 120),
          owedBy: patch.contract.owedBy === "npc" ? "npc" as const : "player" as const,
          status: "active" as const,
          round,
          createdAt: capsule.at,
        };
        extPatch.tradeContracts = [...curCons, nc].slice(-24);
        appliedNotes.push(`立下契约「${nc.terms.slice(0, 18)}」`);
      }
      return { patch: extPatch, result: true };
    });

    // 同步一句话记忆进对方真卡的 relationState.history
    if (!isSelf && sheets[target]) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latestSheets }) => {
        const curSheet = (latestSheets as Record<string, Rec>)[target];
        if (!curSheet) return { result: false };
        const latestRs = seedRelationState({ existing: curSheet.relationState });
        const nextRs = {
          ...latestRs,
          history: [...(latestRs.history || []), { at: capsule.at, kind: `capsule:${venue}`, text: summary, deltas: {} }].slice(-8),
          updatedAt: capsule.at,
        };
        return {
          sheets: { ...(latestSheets as Record<string, Rec>), [target]: { ...curSheet, relationState: nextRs, updatedAt: capsule.at } },
          result: true,
        };
      }).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      reply,
      capsule,
      coherence,
      gagged: speech.gagged,
      appliedNotes,
      patch: patch || null,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "场内推演失败" }, { status: 500 });
  }
}
