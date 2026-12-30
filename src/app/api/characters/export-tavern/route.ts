import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { encodeCardPng } from "@/core/tavern/tavern-card";
import { storyloomToTavernCard } from "@/core/tavern/export-tavern";

/**
 * POST /api/characters/export-tavern —— 把我们的角色卡 + 项目世界书导出成酒馆 V2/V3 角色卡 PNG
 * body: { characterId? , name?, projectId?, format?: "json" | "binary" }
 * 返回：{ ok, name, filename, base64, bytes, lorebookCount } 或二进制 PNG（format="binary"）
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as any;
    const characterId = typeof body?.characterId === "string" ? body.characterId.trim() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
    if (!characterId && !name) {
      return NextResponse.json({ error: "需要 characterId 或 name" }, { status: 400 });
    }
    const row = characterId
      ? await prisma.characterCard.findUnique({ where: { id: characterId } })
      : await prisma.characterCard.findFirst({
          where: { name, ...(projectId ? { projectId } : {}) },
          orderBy: { createdAt: "desc" },
        });
    if (!row) return NextResponse.json({ error: "没有找到这个角色" }, { status: 404 });

    const loreEntries = await prisma.lorebookEntry.findMany({
      where: { projectId: row.projectId },
      orderBy: { insertionOrder: "asc" },
    });
    // 只导出启用中的世界书条目（禁用的不随卡走）
    const enabledLore = loreEntries.filter((e: any) => e.enabled !== false);
    const card = storyloomToTavernCard(row as any, enabledLore as any);
    const png = encodeCardPng(card);
    const buf = Buffer.from(png);

    if (body?.format === "binary") {
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${row.name}.png`)}`,
          "X-Storyloom-Card-Bytes": String(buf.length),
        },
      });
    }
    return NextResponse.json({
      ok: true,
      name: row.name,
      filename: `${row.name}.png`,
      base64: buf.toString("base64"),
      bytes: buf.length,
      lorebookCount: card.lorebook.length,
    });
  } catch (e) {
    return jsonError(e);
  }
}
