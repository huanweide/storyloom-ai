/**
 * 酒馆角色卡导入接口（2026-12-19）
 *
 * POST /api/characters/import-tavern
 *   body: { projectId, fileName?, base64?（PNG 或 JSON 文件，支持 data URL）, data?（已解析的 JSON 对象）, preview?, importLorebook? }
 *   → 解析 SillyTavern 角色卡（PNG 的 chara/ccv3 元数据或 JSON 的 V1/V2/V3），
 *     落成我们项目的 CharacterCard（同名则更新），卡内 character_book 落成 LorebookEntry。
 *   preview: true 时只返回解析与映射结果，不写库。
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncGlobalPrompt } from "@/core/sync-global-prompt";
import {
  parseCharacterCard,
  base64ToBytes,
  toCharacterDraft,
  toLorebookDrafts,
  type TavernCharacterCard,
} from "@/core/tavern/tavern-card";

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

    let card: TavernCharacterCard;
    try {
      if (typeof body.base64 === "string" && body.base64.trim()) {
        card = parseCharacterCard({ bytes: base64ToBytes(body.base64) });
      } else if (body.data !== undefined && body.data !== null) {
        card = parseCharacterCard({ json: body.data });
      } else if (typeof body.text === "string" && body.text.trim()) {
        card = parseCharacterCard({ text: body.text });
      } else {
        return NextResponse.json({ ok: false, error: "缺少文件内容：base64 / data / text 三选一" }, { status: 400 });
      }
    } catch (e: unknown) {
      return NextResponse.json(
        { ok: false, error: e instanceof Error ? e.message : "角色卡解析失败" },
        { status: 400 },
      );
    }

    const draft = toCharacterDraft(card);
    const loreDrafts = body.importLorebook === false ? [] : toLorebookDrafts(card);

    if (body.preview === true) {
      return NextResponse.json({
        ok: true,
        preview: true,
        card: {
          spec: card.spec,
          specVersion: card.specVersion ?? null,
          name: card.name,
          tags: card.tags,
          alternateGreetings: card.alternateGreetings.length,
          lorebookEntries: card.lorebook.length,
          creator: card.creator || null,
        },
        draft,
        loreDrafts,
      });
    }

    // 同名则更新（幂等导入），否则新建
    const existing = await prisma.characterCard.findFirst({
      where: { projectId, name: draft.name },
      select: { id: true },
    });
    const data = {
      projectId,
      name: draft.name,
      aliases: draft.aliases,
      age: draft.age,
      gender: draft.gender,
      role: draft.role,
      appearance: draft.appearance as any,
      personality: draft.personality as any,
      dialogueStyle: draft.dialogueStyle as any,
      background: draft.background,
      abilities: draft.abilities,
      hiddenMotives: draft.hiddenMotives,
      relationships: draft.relationships as any,
      timeline: draft.timeline as any,
      arcProgress: draft.arcProgress,
      currentStatus: draft.currentStatus,
      tags: draft.tags,
    };
    const character = existing
      ? await prisma.characterCard.update({ where: { id: existing.id }, data })
      : await prisma.characterCard.create({ data });

    // 卡内世界书：按标题去重（同名则更新），避免重复导入堆一堆
    let lorebookCreated = 0;
    let lorebookUpdated = 0;
    for (const d of loreDrafts) {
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
        lorebookUpdated += 1;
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
        lorebookCreated += 1;
      }
    }

    syncGlobalPrompt(projectId).catch(() => {});

    return NextResponse.json({
      ok: true,
      card: { spec: card.spec, name: card.name },
      characterId: character.id,
      updated: !!existing,
      lorebookCreated,
      lorebookUpdated,
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "导入失败" },
      { status: 500 },
    );
  }
}