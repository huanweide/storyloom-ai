/**
 * 角色性别 · 依档案自动核对并写回（v3.69.0，v3.70.0 候选 4 收口）
 *
 * POST /api/game/saga/[sagaId]/characters/gender  body: { name }
 *
 * 规则（全部收在 gender-check.ts 的 judgeCharacterGender 一条判断里）：
 *   1. 玩家/模型已经写过 男/女/其他 → 原样返回，不再问模型，更不改写；
 *   2. 没写 → 底稿与角色列表同一张（已建档 > 项目角色卡 > 前传快照）；
 *   3. 摘句必须真能在底稿原文里找到；高/中置信、带原文依据的 男/女 才写回；
 *   4. 落账走 stateWriter.updateSheets：同一游戏本的角色卡写入排同一队，
 *      轮到自己时重读最新角色簿，只贴性别一个字段，不覆盖别处刚写的字段。
 */
import {lockedFor,observerSessions,observedJson} from "@/core/game/battle-observer";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getApprovedCharacters } from "@/lib/approved-cards";
import { looksLikePersonName, shouldAdmitCard } from "@/core/game/character-admission";
import { normalizeGender } from "@/core/game/character-gender";
import { askCharacterGenderRaw } from "@/core/game/gender-infer";
import { judgeCharacterGender } from "@/core/game/gender-check";
import { stateWriter, StateWriteError } from "@/core/game/state-write";

type Params = { params: Promise<{ sagaId: string }> };
export const maxDuration = 120;

export async function POST(req: Request, { params }: Params) {
  try {
    const { sagaId } = await params;
    const body = await req.json().catch(() => ({}));
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ ok: false, error: "缺少角色名" }, { status: 400 });

    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { sourceSnapshot: true, projectId: true, playAsName: true, characterSheets: true,sessions:observerSessions },
    });
    if (!saga) return NextResponse.json({ ok: false, error: "游戏本不存在" }, { status: 404 });
    const locked=lockedFor(sagaId,saga);
    if(locked.has(name))return NextResponse.json({error:"此人身份未明"},{status:404});

    // 与角色列表 GET 同一候选顺序：项目角色卡优先，其次前传快照；过人物准入的才回补成初始壳。
    const saved: Record<string, any> =
      saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets)
        ? (saga.characterSheets as Record<string, any>)
        : {};
    const fallbacks: Array<Record<string, any>> = [];
    if (saga.projectId) {
      try {
        const chars = await getApprovedCharacters(prisma, saga.projectId, { take: 30 });
        for (const c of chars as any[]) {
          if (!c?.name) continue;
          fallbacks.push({ name: c.name, role: c.role || "", background: String(c.background || "").slice(0, 120) });
        }
      } catch { /* 候选拿不到不影响已建档角色 */ }
    }
    let snapshot: any = {};
    try { snapshot = saga.sourceSnapshot ? JSON.parse(saga.sourceSnapshot) : {}; } catch { /* ignore */ }
    if (Array.isArray(snapshot.characters)) {
      const playerBg = String(saved[saga.playAsName || ""]?.background || "").slice(0, 80);
      for (const c of snapshot.characters) {
        if (!c?.name || !looksLikePersonName(String(c.name))) continue;
        if (playerBg && c.name !== saga.playAsName && String(c.background || "").slice(0, 80) === playerBg) continue;
        if (!fallbacks.some((x) => x.name === c.name)) {
          fallbacks.push({ name: c.name, role: c.role || "", background: String(c.background || "").slice(0, 120) });
        }
      }
    }
    const admitted = fallbacks.filter((c) => saved[c.name] || shouldAdmitCard(c.name, { hasBrief: !!String(c.background || "").trim() }));

    const wrote = await stateWriter.updateSheets<Record<string, unknown>>(sagaId, async ({ sheets }) => {
      // 候选 4：取底稿 → 问一次 → 查摘句是否出自原文 → 够格才落账，全由这一条判断给出
      const verdict = await judgeCharacterGender({ saved: sheets, name, fallbacks: admitted, ask: askCharacterGenderRaw });
      if (!verdict.ok) {
        return { result: { ok: false, error: verdict.reason || "no_sheet" } };
      }
      if (verdict.explicit) {
        return { result: { ok: true, gender: verdict.gender, inferred: false, already: true, sheet: verdict.sheet } };
      }
      if (!verdict.inferred || !verdict.gender) {
        return {
          result: {
            ok: true, gender: "", inferred: false, confidence: verdict.confidence,
            reason: verdict.reason || "undetermined", sheet: null, retryable: !!verdict.retryable,
          },
        };
      }
      // 轮到自己时 sheets 已是队列里重读的最新角色簿；若玩家/别处已先写清，以已写好的为准，不回退。
      const curSheet = sheets[name] && typeof sheets[name] === "object" ? sheets[name] : (verdict.sheet || { name });
      const already = normalizeGender(curSheet.gender);
      if (already) {
        return { result: { ok: true, gender: already, inferred: false, already: true, sheet: curSheet } };
      }
      const merged = { ...curSheet, name, gender: verdict.gender, updatedAt: new Date().toISOString() };
      sheets[name] = merged;
      return {
        sheets,
        result: {
          ok: true, gender: verdict.gender, inferred: true, confidence: verdict.confidence,
          evidence: verdict.evidence, sheet: merged, retryable: false,
        },
      };
    });

    return NextResponse.json(observedJson(wrote.result,locked));
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[game gender] 自动核对失败:", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "核对失败" }, { status: 500 });
  }
}
