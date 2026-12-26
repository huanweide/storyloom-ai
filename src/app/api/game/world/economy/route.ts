/**
 * 钱囊（v3.66.0 · 左转）· 只读账本
 *   GET /api/game/world/economy?sessionId=…
 *
 * 玩家能做的只有挣钱、花钱、当、偷、开店（各自的动作接口）；这里只给他看：
 * 余额、认得的人（赠银对象）。
 * v3.66.0 起不再提供任何「上帝之手」：
 *   - 没有 POST：不能改物价系数、不能凭空加钱、不能重置钱囊；
 *   - GET 不再吐出物价系数、锚价表、起始盘缠等幕后设定。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { formatMoney, normalizeEconomy } from "@/core/game/economy";
import { migrateLegacyEconomyToItems, readCurrencyAmount } from "@/core/game/unified-inventory";
import { BOND_STAGE_LABEL, playerRelationships, type BondStage } from "@/core/game/bond-stage";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      extensions: true,
      currentRound: true,
      sagaId: true,
      saga: { select: { sourceSnapshot: true, playAsName: true, characterSheets: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  const worldText = String((session.saga as any)?.sourceSnapshot || "");
  const econ = normalizeEconomy((ext as any).economy, worldText);
  // v3.50.0：赠银对象清单——人物卡里的相识之人 + 关系表里的人（按情分排序）
  const me = String((session.saga as any)?.playAsName || "主角").trim() || "主角";
  const sheetsObj = ((session.saga as any)?.characterSheets || {}) as Record<string, any>;
  // 货币动态物品化：优先以最新背包里的主币物品为准（老存档自动只读镜像迁移）
  const latestState = (session as any).states?.[0];
  const rawItems = Array.isArray(latestState?.items) ? latestState.items : [];
  const curName = econ.wallet.currency || "灵石";
  const mig = migrateLegacyEconomyToItems({
    items: rawItems,
    meName: me,
    currencyName: curName,
    legacyWalletAmount: econ.wallet.amount,
    sheets: sheetsObj,
    round: session.currentRound || 0,
  });
  const unifiedAmount = latestState ? readCurrencyAmount(mig.items, me, curName) : econ.wallet.amount;
  const walletView = { currency: curName, amount: unifiedAmount };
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
    wallet: walletView,
    walletLine: formatMoney(walletView.amount, walletView.currency),
    me,
    contacts,
  });
}
