/**
 * /api/game/ultimate —— 必杀宣言：「由角色本人开口写」（2027-01-02）
 *
 * POST { sagaId, name, occasion?, regenerate?, newArt? }
 *   → { ok, line, art, drafted }
 *
 * 规矩：
 *  - 大模型**以这个角色自己的身份**写一句（第一人称、口语、带火气，不必是招式名）；
 *  - 够格才给写：玩家不限；NPC 须 红标 / 分水岭 / 登堂 之一（ultimateEligibility）；
 *  - 第一次「开局」就定好：阵前舞台首次见到够格的人、卡上还没写 → 自动来这一趟；
 *  - 换到更好的必杀（shouldSwapUltimate）→ 带 newArt 再来一趟，重拟一句；
 *  - 模型没成（没配 Key / 超时 / 输出空）→ 502，界面退回本地兜底句，不阻断战斗。
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { completeText } from "@/core/llm/client";
import { declarationFor } from "@/core/game/battle-ultimate";
import {
  buildUltimateDraftPrompt,
  parseUltimateDraft,
  ultimateEligibility,
  type UltimateOccasion,
} from "@/core/game/ultimate-persona";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sagaId = String(body?.sagaId || "");
    const name = String(body?.name || "");
    const regenerate = !!body?.regenerate;
    const newArt = typeof body?.newArt === "string" && body.newArt.trim() ? body.newArt.trim() : undefined;
    const occasion: UltimateOccasion = ["初始", "初遇", "换招", "重写"].includes(body?.occasion)
      ? (body.occasion as UltimateOccasion)
      : newArt
        ? "换招"
        : "初始";
    if (!sagaId || !name) return NextResponse.json({ ok: false, error: "缺少 sagaId / name" }, { status: 400 });

    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { id: true, characterSheets: true, playAsName: true },
    });
    if (!saga) return NextResponse.json({ ok: false, error: "找不到这个游戏本" }, { status: 404 });
    const sheets = (saga.characterSheets as Record<string, any>) || {};
    const sheet = sheets[name];
    if (!sheet) return NextResponse.json({ ok: false, error: `没有「${name}」的角色卡` }, { status: 404 });

    const isPlayer = saga.playAsName === name;
    if (!isPlayer) {
      const el = ultimateEligibility(sheet);
      if (!el.eligible) {
        return NextResponse.json(
          { ok: false, error: `「${name}」还配不上必杀：需红标、分水岭或登堂之一。` },
          { status: 409 },
        );
      }
    }

    const prof = (sheet.ultimate && typeof sheet.ultimate === "object" ? sheet.ultimate : {}) as Record<string, any>;
    const prevLine = typeof prof.line === "string" ? prof.line : typeof sheet.ultimateLine === "string" ? sheet.ultimateLine : "";
    const prevArt = typeof prof.art === "string" ? prof.art : undefined;
    // 已经由角色自己写过、又不是要换招/重写 → 不再烧模型，直接用
    if (prevLine && !regenerate && !newArt && prof.source === "llm") {
      return NextResponse.json({ ok: true, line: prevLine, ...(prevArt ? { art: prevArt } : {}), drafted: true, cached: true });
    }

    let line = "";
    let source: "llm" | "pool" = "pool";
    try {
      const { system, prompt } = buildUltimateDraftPrompt({
        name,
        sheet,
        occasion,
        previous: prevLine || undefined,
        newArt,
      });
      const raw = await completeText(system, prompt, { temperature: 0.95, maxTokens: 96 });
      line = parseUltimateDraft(raw);
      if (line) source = "llm";
    } catch {
      line = "";
    }
    if (!line) {
      line = declarationFor(name, sheet, prevLine || undefined);
      source = "pool";
    }
    const art = newArt || prevArt;

    const wrote = await stateWriter.updateSheets<{ line: string }>(sagaId, ({ sheets: cur }) => {
      const s0 = (cur[name] && typeof cur[name] === "object" ? cur[name] : sheet) as Record<string, any>;
      cur[name] = {
        ...s0,
        ultimateLine: line,
        ultimate: {
          ...(s0.ultimate && typeof s0.ultimate === "object" ? s0.ultimate : {}),
          ...(art ? { art } : {}),
          line,
          source,
          occasion,
          draftedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      return { sheets: cur, result: { line } };
    });
    return NextResponse.json({ ok: true, line: wrote.result.line || line, ...(art ? { art } : {}), drafted: source === "llm", source });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "未能定下必杀";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
