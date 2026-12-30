import { playerItems } from "@/core/game/field-inventory";
/**
 * 游戏本 · 自定义物品修改器接口（2026-12-19）
 *
 * GET   /api/game/saga/[sagaId]/items?sessionId=...
 *   → { ok, sessionId, round, items, customItems }  最新一回合的背包账
 *
 * POST  /api/game/saga/[sagaId]/items
 *   body: { sessionId?, action: "create" | "update", name, owner?, patch?, item? }
 *   → create：玩家/AI 自造一件新物品（走 item-catalog.createCustomItem），立即进入最新回合的背包账
 *   → update：改名 / 换图标 / 写描述 / 定价 / 改品类 / 改加成（item-catalog.editCustomItem）
 *   → { ok, sessionId, round, items }
 *
 * 口径：物品账的权威数据在 GameState.items（最近一回合）；这里只改最近那一份，
 * 更早回合是历史快照不动。改名后下一轮引擎按新名字继续持有。
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createCustomItem,
  editCustomItem,
  listCustomItems,
  type CustomItemPatch,
} from "@/core/game/item-catalog";
import type { GameItem } from "@/core/game/types";

type Params = { params: Promise<{ sagaId: string }> };

async function resolveLatest(sagaId: string, sessionId?: string | null) {
  const session = sessionId
    ? await prisma.gameSession.findFirst({
        where: { id: sessionId, sagaId },
        select: { id: true },
      })
    : await prisma.gameSession.findFirst({
        where: { sagaId },
        orderBy: { updatedAt: "desc" },
        select: { id: true },
      });
  if (!session) return null;
  const state = await prisma.gameState.findFirst({
    where: { sessionId: session.id },
    orderBy: { round: "desc" },
    select: { id: true, round: true, items: true },
  });
  if (!state) return null;
  return { sessionId: session.id, stateId: state.id, round: state.round, items: (state.items as unknown as GameItem[]) || [] };
}

export async function GET(req: NextRequest, { params }: Params) {
  const { sagaId } = await params;
  const sessionId = req.nextUrl.searchParams.get("sessionId");
  const latest = await resolveLatest(sagaId, sessionId);
  if (!latest) {
    return NextResponse.json({ ok: true, sessionId: sessionId || null, round: 0, items: [], customItems: [] });
  }
  const visible = await playerItems(latest.sessionId, latest.items);
  return NextResponse.json({
    ok: true,
    sessionId: latest.sessionId,
    round: latest.round,
    items: visible,
    customItems: listCustomItems(visible),
  });
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { sagaId } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "请求体不是合法 JSON" }, { status: 400 });
    }
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined;
    const action = body.action === "create" ? "create" : body.action === "update" ? "update" : null;
    if (!action) {
      return NextResponse.json({ ok: false, error: "action 只能是 create / update" }, { status: 400 });
    }
    const latest = await resolveLatest(sagaId, sessionId);
    if (!latest) {
      return NextResponse.json({ ok: false, error: "还没有可修改的回合（先玩一轮）" }, { status: 404 });
    }

    // 校验只用可见范围，写回须从完整底账出发。
    const allowed = await playerItems(latest.sessionId, latest.items);
    let next: GameItem[] = latest.items;
    if (action === "create") {
      const input = body.item && typeof body.item === "object" ? body.item : {};
      const created = createCustomItem({
        name: String(input.name || body.name || ""),
        owner: typeof input.owner === "string" && input.owner ? input.owner : "主角",
        round: latest.round,
        quantity: typeof input.quantity === "number" ? input.quantity : 1,
        icon: typeof input.icon === "string" ? input.icon : undefined,
        description: typeof input.description === "string" ? input.description : undefined,
        price: typeof input.price === "number" ? input.price : undefined,
        category: typeof input.category === "string" ? input.category : undefined,
      });
      const dup = next.findIndex(
        (i) => i.name === created.name && (i.owner || "主角") === (created.owner || "主角"),
      );
      if (dup >= 0 && (next[dup] as GameItem & {sceneKey?:string}).sceneKey) return NextResponse.json({ok:false,error:"物件不可合并"},{status:409});
      if (dup >= 0) {
        next = next.map((i, idx) => (idx === dup ? { ...i, quantity: i.quantity + created.quantity } : i));
      } else {
        next = [...next, created];
      }
    } else {
      const name = String(body.name || "").trim();
      const owner = typeof body.owner === "string" && body.owner ? body.owner : "主角";
      const patch: CustomItemPatch = (body.patch && typeof body.patch === "object" ? body.patch : {}) as CustomItemPatch;
      if (!name) return NextResponse.json({ ok: false, error: "update 需要 name" }, { status: 400 });
      if (!allowed.some((i) => i.name === name && (i.owner || "主角") === owner)) {
        return NextResponse.json({ ok: false, error: "背包里找不到这件物品" }, { status: 404 });
      }
      next = editCustomItem(next, { name, owner }, patch);
    }

    await prisma.gameState.update({
      where: { id: latest.stateId },
      data: { items: next as any },
    });

    const visible = await playerItems(latest.sessionId,next);
    return NextResponse.json({
      ok: true,
      sessionId: latest.sessionId,
      round: latest.round,
      items: visible,
      customItems: listCustomItems(visible),
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "保存失败" },
      { status: 500 },
    );
  }
}