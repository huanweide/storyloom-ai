/**
 * 衣裳绘图接口（2026-12-24 · 优先按目标角色的角色卡本人照片图生图）
 *
 *  GET  /api/game/world/attire/garment-image?sagaId=…&name=…&with=…  → 返回衣裳图
 *  POST /api/game/world/attire/garment-image  { sessionId, name, with?, slot?, kind?, note?, lore?, force?, promptOverride? }
 */
import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { prisma } from "@/lib/prisma";
import { findGarmentFile, generateGarmentImageFile } from "@/core/game/garment-image";
import { normalizeCustomWardrobe } from "@/core/game/wardrobe";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const SAGA_RE = /^[A-Za-z0-9_-]{6,64}$/;
const EXT_TYPE: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sagaId = String(url.searchParams.get("sagaId") || "").trim();
    const name = String(url.searchParams.get("name") || "").trim();
    const personName = String(url.searchParams.get("with") || "").trim();
    if (!sagaId || !SAGA_RE.test(sagaId) || !name) {
      return NextResponse.json({ ok: false, error: "缺少 sagaId 或 name" }, { status: 400 });
    }
    const hit = await findGarmentFile(sagaId, name, personName || undefined);
    if (!hit) return NextResponse.json({ ok: false, error: "还没有这张衣服图" }, { status: 404 });
    const buf = await readFile(hit.file);
    return new Response(new Uint8Array(buf), {
      headers: { "Content-Type": EXT_TYPE[hit.ext] || "image/png", "Cache-Control": "public, max-age=3600" },
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读图失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const sessionId = String(body?.sessionId || "").trim();
    const name = String(body?.name || "").trim().slice(0, 24);
    if (!sessionId || !name) {
      return NextResponse.json({ ok: false, error: "缺少 sessionId 或 name" }, { status: 400 });
    }
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, saga: { select: { id: true, playAsName: true, characterSheets: true } } },
    });
    if (!session?.saga) {
      return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    }
    const me = String(session.saga.playAsName || "主角").trim();
    const personName = String(body?.with || body?.personName || me).trim();
    const sheets = (session.saga.characterSheets || {}) as Record<string, any>;
    const customList = normalizeCustomWardrobe(sheets[me]?.customWardrobe);
    const customHit = customList.find((x) => x.name === name);

    const out = await generateGarmentImageFile({
      sagaId: session.saga.id,
      name,
      personName,
      personSheet: (sheets[personName] || null) as Record<string, any> | null,
      slot: String(body?.slot || customHit?.slot || ""),
      kind: String(body?.kind || customHit?.kind || ""),
      note: String(body?.note || customHit?.note || ""),
      lore: String(body?.lore || customHit?.lore || ""),
      promptOverride: typeof body?.promptOverride === "string" ? body.promptOverride : undefined,
      force: body?.force === true,
      ownerName: me,
    });
    if (!out.ok) return NextResponse.json(out, { status: 400 });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "生图失败" }, { status: 500 });
  }
}
