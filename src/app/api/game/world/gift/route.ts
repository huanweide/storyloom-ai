/**
 * 赠银 · 钱的回声（v3.50.0）
 *
 *  POST /api/game/world/gift  { sessionId, to, amount, note? }
 *     → 玩家把钱递到一个具体的人手里（可附一句话，语义由对方来理解）
 *     → LLM 扮演对方，按身份 / 性格 / 本性倾向 / 关系 / 衣着处境，当场决定收或不收
 *     → 收下才扣钱（applyMoneyChanges，绝不允许透支）；记一条 notable 的 gift 事件（情分 +2）
 *     → 推回来不扣钱，只记一条 minor 的 talk 事件（被拒也留下痕迹）
 *     → 返回 { ok, accepted, amount, wallet, reaction:{npcSay,npcBody,mood,accepted,warmth}, warmthLine, msg }
 *
 * 钱囊在 extensions.economy.wallet（与 economy / shop 路由同一账本）；事件走 mergeExtensions 并发安全落库。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { findLink } from "@/core/game/world-contacts";
import { playerRelationships } from "@/core/game/bond-stage";
import { normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { attireContextLine, attireOfSheetGendered, genderOfSheet } from "@/core/game/attire";
import { applyMoneyChanges, formatMoney, normalizeEconomy, type EconomyState } from "@/core/game/economy";
import { normalizePromptOverrides } from "@/core/game/prompt-studio";
import {
  buildGiftPrompt,
  giftAmountWarn,
  giftEventLine,
  giftTier,
  parseGiftAmount,
  parseGiftReaction,
  stockGiftReaction,
  warmthLine,
} from "@/core/game/gift";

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

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const target = String(body?.to || body?.with || "").trim().slice(0, 30);
    if (!sessionId || !target) return NextResponse.json({ ok: false, error: "缺少 sessionId / to" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        currentRound: true,
        extensions: true,
        saga: { select: { id: true, characterSheets: true, playAsName: true, sourceSnapshot: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const me = String(session.saga?.playAsName || "主角").trim() || "主角";
    if (target === me) return NextResponse.json({ ok: false, error: "给自己钱不算什么——递给别人，才有回声。" }, { status: 400 });
    const sheets = { ...((session.saga?.characterSheets || {}) as AnyRec) };
    const targetSheet = sheets[target] as AnyRec | undefined;
    if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });

    const ext = parseExtensions(session.extensions);
    const econ: EconomyState = normalizeEconomy((ext as any).economy, String(session.saga?.sourceSnapshot || ""));
    const amount = parseGiftAmount(body?.amount);
    if (!amount) return NextResponse.json({ ok: false, error: "数目得是正整数（至少 1）。" }, { status: 400 });
    const warn = giftAmountWarn(amount, econ.wallet.amount);
    if (amount > econ.wallet.amount) {
      return NextResponse.json({ ok: false, error: warn || `钱不够：你只有 ${econ.wallet.amount}。` }, { status: 400 });
    }
    const currency = econ.wallet.currency || "灵石";
    const note = String(body?.note || "").trim().slice(0, 40);
    const tier = giftTier(amount, econ.priceScale);
    const round = session.currentRound || 0;

    // 关系 + 性情 + 衣着：让这一笔落在真实的她身上
    let bondLabel = "相识";
    try {
      const link = findLink(ext.links, me, target);
      const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
      const row = rows.find((r) => r.name === target);
      bondLabel = String(link?.bond || row?.stage || "相识");
    } catch { /* 关系读不到就按相识 */ }
    let tendencyLine = "";
    try {
      const entry = reputeOf(normalizeReputeBook(ext.repute), target);
      const isFemale = genderOfSheet(targetSheet) === "female";
      if (entry.fame || entry.corruption || entry.tend) {
        tendencyLine = reputeLine(entry, { isFemale: (n: string) => n === target && isFemale });
      }
    } catch { /* 锦上添花 */ }
    let attireTarget = "";
    try { attireTarget = attireContextLine(target, attireOfSheetGendered(targetSheet)); } catch { /* 衣着缺省 */ }
    let attireMe = "";
    try {
      const meSheet = sheets[me] as AnyRec | undefined;
      if (meSheet) attireMe = attireContextLine(me, attireOfSheetGendered(meSheet));
    } catch { /* 衣着缺省 */ }

    // 反应：真调 LLM；失败或解析不出 → 保底（绝不吞钱、绝不空回执）
    let reaction = null;
    const promptOvs = normalizePromptOverrides((ext as any).promptOverrides);
    const pr = buildGiftPrompt({
      me, target, amount, currency, tier, note,
      persona: personaOf(targetSheet),
      tendencyLine,
      bondLabel,
      attireTarget,
      attireMe,
      round,
      systemOverride: promptOvs.gift_reaction,
    });
    try {
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 260, json: true }).catch((e: any) => {
        console.error("[gift] llm failed:", e?.message || e);
        return "";
      });
      reaction = parseGiftReaction(String(raw || ""));
    } catch (e: any) {
      console.error("[gift] reaction error:", e?.message || e);
    }
    if (!reaction) reaction = stockGiftReaction(tier, target);

    // 落账：收下了才扣钱 + 记一条 notable 的 gift 事件；被推回来不扣钱，留一条 minor 被拒记录
    const accepted = reaction.accepted;
    let nextWallet = econ.wallet;
    const evLine = giftEventLine(me, target, amount, currency, accepted, note);
    let nextEvents = ext.npcEvents;
    if (accepted) {
      const paid = applyMoneyChanges(econ.wallet, [{ who: "主角", delta: -amount, reason: `赠银 ${target}` }]);
      if (paid.rejected.length) return NextResponse.json({ ok: false, error: paid.rejected[0].why }, { status: 400 });
      nextWallet = paid.next;
      nextEvents = appendEvent(ext.npcEvents, {
        line: evLine, kind: "gift", who: [me, target], knownBy: [me, target], round, weight: "notable",
      });
    } else {
      nextEvents = appendEvent(ext.npcEvents, {
        line: evLine, kind: "talk", who: [me, target], knownBy: [me, target], round, weight: "minor",
      });
    }
    const nextEcon: EconomyState = { ...econ, wallet: nextWallet };
    const nextExt = mergeExtensions(session.extensions, { economy: nextEcon, npcEvents: nextEvents });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });

    return NextResponse.json({
      ok: true,
      to: target,
      amount,
      currency,
      tier: { id: tier.id, label: tier.label },
      accepted,
      reaction,
    warmthLine: warmthLine(reaction.warmth, reaction.accepted),
      wallet: nextWallet,
      walletLine: formatMoney(nextWallet.amount, nextWallet.currency),
      event: evLine,
      msg: accepted ? `${target}收下了 ${amount} ${currency}（${tier.label}）。` : `${target}没收这 ${amount} ${currency}。`,
    });
  } catch (e: any) {
    console.error("[gift] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "赠银失败" }, { status: 500 });
  }
}
