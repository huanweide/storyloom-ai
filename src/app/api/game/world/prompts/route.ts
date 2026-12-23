/**
 * 提示词工坊（v3.51.0）—— 固化提示词的读取与保存
 *
 * GET  /api/game/world/prompts?sessionId=…        → 三条模板（默认原文 + 当前覆盖 + 生效文本）
 * POST /api/game/world/prompts  { sessionId, id, text }   → 保存某条的覆盖（text 为空或等于默认 → 恢复默认）
 * POST /api/game/world/prompts  { sessionId, resetAll: true } → 全部恢复默认
 *
 * 覆盖存在 GameSession.extensions.promptOverrides（经 mergeExtensions 并发安全写回，跨章携带）。
 * 生效点：画像（shot route）、全身玩法（fullbody route）、赠银（gift route）。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import {
  PROMPT_OVERRIDE_MAX,
  PROMPT_TEMPLATES,
  isPromptId,
  normalizePromptOverrides,
  templateOf,
  type PromptOverrides,
} from "@/core/game/prompt-studio";

export const dynamic = "force-dynamic";

function itemsOf(ovs: PromptOverrides) {
  return PROMPT_TEMPLATES.map((t) => ({
    id: t.id,
    title: t.title,
    where: t.where,
    hint: t.hint,
    placeholders: t.placeholders,
    defaultText: t.defaultText,
    override: ovs[t.id] || "",
    effective: ovs[t.id] || t.defaultText,
    customized: !!ovs[t.id],
  }));
}

export async function GET(req: Request) {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true } });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ovs = normalizePromptOverrides((parseExtensions(session.extensions) as any).promptOverrides);
    return NextResponse.json({ ok: true, items: itemsOf(ovs), maxLen: PROMPT_OVERRIDE_MAX });
  } catch (e: any) {
    console.error("[prompts] GET error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "读取失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true } });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const current = normalizePromptOverrides((parseExtensions(session.extensions) as any).promptOverrides);
    const next: PromptOverrides = { ...current };
    if (body?.resetAll === true) {
      for (const k of Object.keys(next) as Array<keyof PromptOverrides>) delete next[k];
    } else {
      const id = body?.id;
      if (!isPromptId(id)) return NextResponse.json({ ok: false, error: "不认识的提示词条目" }, { status: 400 });
      const text = String(body?.text ?? "").trim().slice(0, PROMPT_OVERRIDE_MAX);
      if (!text || text === templateOf(id).defaultText) delete next[id];
      else next[id] = text;
    }
    const merged = mergeExtensions(session.extensions, { promptOverrides: next });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: merged as any } });
    const saved = normalizePromptOverrides((parseExtensions(merged) as any).promptOverrides);
    return NextResponse.json({ ok: true, items: itemsOf(saved), customized: Object.keys(saved).length });
  } catch (e: any) {
    console.error("[prompts] POST error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "保存失败" }, { status: 500 });
  }
}
