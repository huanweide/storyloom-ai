/**
 * 统一物品 / 衣物 / 商品外观图接口（2026-12-25 统一后端）
 *
 * GET  /api/game/saga/[sagaId]/items/image?cardId=…&v=…
 *   → 兼容旧世界卡 cardId 哈希；
 * GET  /api/game/saga/[sagaId]/items/image?name=…&with=…&category=…
 *   → 复用 garment-image.ts 同一套目录与哈希缓存（衣柜、统一物品栏、商城共用）。
 *
 * POST /api/game/saga/[sagaId]/items/image
 *   → 支持 { cardId, prompt?, roll? }（旧模式）或 { name, category?, note?, with?, force?, promptOverride? }（统一模式）。
 */
import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { avatarFileHash } from "@/core/game/avatar";
import { generateItemImage } from "@/core/game/avatar-service";
import { findGarmentFile, generateGarmentImageFile } from "@/core/game/garment-image";

type Params = { params: Promise<{ sagaId: string }> };

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const EXT_TYPE: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

function avatarsDir(sagaId: string): string {
  return path.join(process.cwd(), "data", "avatars", sagaId);
}

export async function GET(req: Request, { params }: Params) {
  const { sagaId } = await params;
  const sp = new URL(req.url).searchParams;
  const cardId = (sp.get("cardId") || "").trim();
  const name = (sp.get("name") || "").trim();
  const personName = (sp.get("with") || "").trim();

  // 统一按名称查找（与衣柜共享同一缓存目录与哈希策略）
  if (name) {
    const hit = await findGarmentFile(sagaId, name, personName || undefined);
    if (hit) {
      const buf = await readFile(hit.file);
      return new Response(new Uint8Array(buf), {
        headers: { "Content-Type": EXT_TYPE[hit.ext] || "image/png", "Cache-Control": "public, max-age=3600" },
      });
    }
    if (!cardId) return NextResponse.json({ error: "这件物品还没有图" }, { status: 404 });
  }

  if (!cardId) return NextResponse.json({ error: "缺少物品 id 或 name" }, { status: 400 });

  const dir = avatarsDir(sagaId);
  const hash = `item-${avatarFileHash(cardId)}`;
  for (const [ext, type] of [
    ["png", "image/png"],
    ["jpeg", "image/jpeg"],
    ["webp", "image/webp"],
  ] as const) {
    try {
      const buf = await readFile(path.join(dir, `${hash}.${ext}`));
      return new Response(new Uint8Array(buf), {
        headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" },
      });
    } catch {
      /* 下一个扩展名 */
    }
  }
  return NextResponse.json({ error: "这件物品还没有图" }, { status: 404 });
}

export async function POST(req: Request, { params }: Params) {
  const { sagaId } = await params;
  try {
    const body = await req.json().catch(() => ({}));
    const cardId = typeof body.cardId === "string" ? body.cardId.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";

    // 统一名称生图（与衣柜、商店共用同一后端与哈希缓存）
    if (name && !cardId) {
      const personName = typeof body.with === "string" ? body.with.trim() : "";
      let personSheet: Record<string, any> | null = null;
      if (personName) {
        const saga = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { characterSheets: true } });
        const sheets = (saga?.characterSheets || {}) as Record<string, any>;
        personSheet = sheets[personName] || null;
      }
      const res = await generateGarmentImageFile({
        sagaId,
        name,
        personName: personName || undefined,
        personSheet,
        slot: typeof body.slot === "string" ? body.slot : undefined,
        kind: typeof body.category === "string" ? body.category : typeof body.kind === "string" ? body.kind : undefined,
        note: typeof body.note === "string" ? body.note : undefined,
        promptOverride: typeof body.promptOverride === "string" ? body.promptOverride : typeof body.prompt === "string" ? body.prompt : undefined,
        force: body.force === true,
      });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error || "生成失败" }, { status: 400 });
      return NextResponse.json({ ok: true, url: res.url, cached: res.cached, prompt: res.prompt, referenceUsed: res.referenceUsed });
    }

    if (!cardId) return NextResponse.json({ error: "缺少物品 id 或 name" }, { status: 400 });

    const result = await generateItemImage({
      sagaId,
      cardId,
      promptOverride: typeof body.prompt === "string" ? body.prompt : undefined,
      roll: typeof body.roll === "number" ? body.roll : undefined,
    });
    if (!result.ok) return NextResponse.json({ error: result.error || "生成失败" }, { status: 502 });
    return NextResponse.json({ ok: true, avatarVersion: result.avatarVersion, prompt: result.prompt });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "物品图生成失败" }, { status: 500 });
  }
}
