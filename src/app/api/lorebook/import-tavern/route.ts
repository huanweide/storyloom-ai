/**
 * 酒馆世界书（SillyTavern World Info）JSON 导入接口（2026-12-19）
 *
 * POST /api/lorebook/import-tavern
 *   body: { projectId, base64? | data? | text?, preview? }
 *   → 解析 {entries:{...}} / {entries:[...]} / 裸数组 的 World Info，
 *     按标题去重落成我们项目的 LorebookEntry（keys / order / depth / enabled 全保留映射）。
 */

import { NextResponse } from "next/server";
import { Buffer } from "node:buffer";
import { prisma } from "@/lib/prisma";
import { parseWorldInfoJson, loreEntriesToDrafts } from "@/core/tavern/tavern-card";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "请求体不是合法 JSON" }, { status: 400 });
    }
    const projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
    if (!projectId) {
      return NextResponse.json({ ok: false, error: "缺少 projectId" }, { status: 400 });
    }

    let parsed: unknown;
    try {
      if (body.data !== undefined && body.data !== null) {
        parsed = body.data;
      } else if (typeof body.base64 === "string" && body.base64.trim()) {
        parsed = JSON.parse(Buffer.from(body.base64, "base64").toString("utf8"));
      } else if (typeof body.text === "string" && body.text.trim()) {
        parsed = JSON.parse(body.text);
      } else {
        return NextResponse.json({ ok: false, error: "缺少世界书内容：base64 / data / text 三选一" }, { status: 400 });
      }
    } catch (e: unknown) {
      return NextResponse.json(
        { ok: false, error: e instanceof Error ? `世界书 JSON 解析失败：${e.message}` : "世界书 JSON 解析失败" },
        { status: 400 },
      );
    }

    const entries = parseWorldInfoJson(parsed);
    const drafts = loreEntriesToDrafts(entries);
    if (drafts.length === 0) {
      return NextResponse.json({ ok: false, error: "没有识别到任何世界书条目（entries 为空）" }, { status: 400 });
    }

    if (body.preview === true) {
      return NextResponse.json({ ok: true, preview: true, count: drafts.length, drafts });
    }

    let created = 0;
    let updated = 0;
    for (const d of drafts) {
      if (!d.content.trim()) continue;
      const same = await prisma.lorebookEntry.findFirst({
        where: { projectId, title: d.title },
        select: { id: true },
      });
      if (same) {
        await prisma.lorebookEntry.update({
          where: { id: same.id },
          data: {
            category: d.category,
            keys: d.keys,
            content: d.content,
            insertionOrder: d.insertionOrder,
            depth: d.depth,
            enabled: d.enabled,
          },
        });
        updated += 1;
      } else {
        await prisma.lorebookEntry.create({
          data: {
            projectId,
            title: d.title,
            category: d.category,
            keys: d.keys,
            content: d.content,
            insertionOrder: d.insertionOrder,
            depth: d.depth,
            enabled: d.enabled,
          },
        });
        created += 1;
      }
    }

    return NextResponse.json({ ok: true, created, updated, total: drafts.length });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "导入失败" },
      { status: 500 },
    );
  }
}