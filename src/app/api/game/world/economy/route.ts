/**
 * 经济层（v3.49.0 P5）· 钱包 + 物价系数
 *   GET  /api/game/world/economy?sessionId=…
 *   POST { sessionId, action: "setScale" | "adjust" | "reset", scale?, delta?, reason? }
 * 只改 extensions.economy 一个键（mergeExtensions 并发安全）。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import {
  ANCHOR_PRICE,
  STARTING_MONEY,
  applyMoneyChanges,
  formatMoney,
  normalizeEconomy,
  normalizePriceScale,
  type EconomyState,
  type PriceKind,
} from "@/core/game/economy";
import { BOND_STAGE_LABEL, playerRelationships, type BondStage } from "@/core/game/bond-stage";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<PriceKind, string> = {
  food: "吃食", cloth: "布衣", weapon: "兵刃", medicine: "丹药", book: "书册", service: "劳务", custom: "杂项",
};

function anchorsOf(scale: number) {
  return (Object.keys(ANCHOR_PRICE) as PriceKind[]).map((kind) => ({
    kind, label: KIND_LABEL[kind], price: Math.round(ANCHOR_PRICE[kind] * scale),
  }));
}

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { id: true, extensions: true, currentRound: true, sagaId: true, saga: { select: { sourceSnapshot: true, playAsName: true, characterSheets: true } } },
  });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  const worldText = String((session.saga as any)?.sourceSnapshot || "");
  const econ = normalizeEconomy((ext as any).economy, worldText);
  // v3.50.0：赠银对象清单——人物卡里的相识之人 + 关系表里的人（按情分排序）
  const me = String((session.saga as any)?.playAsName || "主角").trim() || "主角";
  const sheetsObj = ((session.saga as any)?.characterSheets || {}) as Record<string, any>;
  let rows: Array<{ name: string; stage?: string; score?: number }> = [];
  try { rows = playerRelationships({ playerName: me, links: (ext as any).links, events: (ext as any).npcEvents }) as any; } catch { /* 关系表读不到就只列人物卡 */ }
  const names = new Set<string>();
  for (const k of Object.keys(sheetsObj)) if (k && k !== me) names.add(k);
  for (const r of rows) if (r?.name && r.name !== me) names.add(r.name);
  const contacts = Array.from(names)
    .map((name) => {
      const row = rows.find((r) => r.name === name);
      const sh = sheetsObj[name] || {};
        return { name, bond: row?.stage ? (BOND_STAGE_LABEL[row.stage as BondStage] || "相识") : "相识", score: Number(row?.score) || 0, title: String(sh.title || sh.role || "").slice(0, 20) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 24);
  return NextResponse.json({
    ok: true,
    round: session.currentRound,
    wallet: econ.wallet,
    walletLine: formatMoney(econ.wallet.amount, econ.wallet.currency),
    priceScale: econ.priceScale,
    anchors: anchorsOf(econ.priceScale),
    startingMoney: STARTING_MONEY,
    shops: Object.values(econ.shops || {}),
    me,
    contacts,
  });
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true, currentRound: true, sagaId: true } });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  let worldText = "";
  if (session.sagaId) {
    const saga = await prisma.gameSaga.findUnique({ where: { id: session.sagaId }, select: { sourceSnapshot: true } });
    worldText = String(saga?.sourceSnapshot || "");
  }
  let econ: EconomyState = normalizeEconomy((ext as any).economy, worldText);
  const action = String(body?.action || "");

  if (action === "setScale") {
    const raw = Number(body?.scale);
    if (!Number.isFinite(raw)) return NextResponse.json({ ok: false, error: "物价系数必须是数字（0.5–2.0）" }, { status: 400 });
    econ = { ...econ, priceScale: normalizePriceScale(raw) };
  } else if (action === "adjust") {
    const delta = Math.trunc(Number(body?.delta) || 0);
    if (!delta) return NextResponse.json({ ok: false, error: "delta 必须是非零整数" }, { status: 400 });
    const res = applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason: String(body?.reason || "手记调整").slice(0, 60) }]);
    if (res.rejected.length) return NextResponse.json({ ok: false, error: res.rejected[0].why }, { status: 400 });
    econ = { ...econ, wallet: res.next };
  } else if (action === "reset") {
    econ = normalizeEconomy(undefined, worldText);
  } else {
    return NextResponse.json({ ok: false, error: "不认识的动作（setScale / adjust / reset）" }, { status: 400 });
  }

  const nextExt = mergeExtensions(session.extensions, { economy: econ });
  await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
  return NextResponse.json({
    ok: true, wallet: econ.wallet, walletLine: formatMoney(econ.wallet.amount, econ.wallet.currency),
    priceScale: econ.priceScale, anchors: anchorsOf(econ.priceScale),
  });
}
