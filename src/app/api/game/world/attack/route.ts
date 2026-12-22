/**
 * 交互界面的「攻击模式」（v3.54.0）
 *
 *  POST /api/game/world/attack  { sessionId, with, partId, methodId?, method? }
 *     → 对 左右手 / 左右脚 / 左右臂 / 左右腿：废掉 / 砍下 / 折断 / 贯穿 / 玩家自定义
 *     → 门槛：被制住（束缚或压制姿态）或实力差距极大（战力 ≥ 2.5 倍），否则 403 落不实
 *     → 伤落在人物卡 sheet.attire.wounds（主叙事、画像描述、界面都看得见）
 *     → 记一条 notable 的 fight 事件；真调 LLM 让她按自己的性子给出写实的当场反应（不是通用反应）
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { findLink } from "@/core/game/world-contacts";
import { playerRelationships } from "@/core/game/bond-stage";
import { normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { attireContextLine, attireOfSheetGendered, genderOfSheet } from "@/core/game/attire";
import {
  applyAttack,
  attackEventLine,
  attackGate,
  bodyPartOf,
  buildAttackPrompt,
  methodOf,
  parseAttackReaction,
  stockAttackReaction,
  type AttackMethod,
} from "@/core/game/body-attack";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type AnyRec = Record<string, any>;

function personaOf(sheet: AnyRec | undefined): string {
  if (!sheet) return "";
  const bits = [sheet.title, sheet.role, sheet.personality, String(sheet.background || "").slice(0, 90)]
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => String(x).trim());
  return Array.from(new Set(bits)).join(" · ");
}

function resolveCustomMethod(raw: unknown): AttackMethod | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as AnyRec;
  const label = String(o.label || "").trim().slice(0, 10);
  if (!label) return null;
  const kind = ["cripple", "sever", "break", "pierce", "other"].includes(String(o.kind)) ? (String(o.kind) as AttackMethod["kind"]) : "other";
  return { id: String(o.id || `custom_${label}`).slice(0, 24), label, kind, desc: String(o.desc || "").trim().slice(0, 80) || `用「${label}」这一手落在对方身上` };
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const target = String(body?.with || body?.target || "").trim();
    const partId = String(body?.partId || body?.part || "").trim();
    if (!sessionId || !target || !partId) return NextResponse.json({ ok: false, error: "缺少 sessionId / with / partId" }, { status: 400 });
    const part = bodyPartOf(partId);
    if (!part) return NextResponse.json({ ok: false, error: "没有这个部位。" }, { status: 400 });
    const method = resolveCustomMethod(body?.method) || methodOf(String(body?.methodId || "").trim());
    if (!method) return NextResponse.json({ ok: false, error: "没有这种攻击手法。" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, currentRound: true, extensions: true, saga: { select: { id: true, characterSheets: true, playAsName: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const me = ((session.saga?.playAsName || "主角") as string).trim();
    const sheets = { ...((session.saga?.characterSheets || {}) as AnyRec) };
    const targetSheet = sheets[target] as AnyRec | undefined;
    if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });
    const isSelf = target === me;
    const round = session.currentRound || 0;
    const ext = parseExtensions(session.extensions);
    const attire = attireOfSheetGendered(targetSheet);

    // 门槛：被制住，或实力差距极大
    const gate = attackGate({ isSelf, targetAttire: attire, attackerSheet: sheets[me] as AnyRec | undefined, targetSheet });
    if (!gate.allowed) {
      return NextResponse.json({ ok: false, error: gate.reason, gate }, { status: 403 });
    }

    const applied = applyAttack(attire, { partId: part.id, method });
    if (!applied.ok) return NextResponse.json({ ok: false, error: applied.error }, { status: 400 });

    // ① 落库伤情
    sheets[target] = { ...targetSheet, attire: applied.attire, updatedAt: new Date().toISOString() };
    await prisma.gameSaga.update({ where: { id: session.saga!.id }, data: { characterSheets: sheets as any } });

    // ② 记一条 notable 的 fight 事件（情分/关系会跟着变）
    const evLine = attackEventLine(me, target, isSelf, applied.wound);
    const nextEvents = appendEvent(ext.npcEvents, {
      line: evLine,
      kind: "fight",
      who: Array.from(new Set([me, target])),
      knownBy: Array.from(new Set([me, target])),
      round,
      weight: "notable",
    });
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { extensions: mergeExtensions(session.extensions, { npcEvents: nextEvents }) as any },
    });

    // ③ 当场反应（真调 LLM；失败/解析不出 → 按手法与部位特化的保底）
    let bondLabel = isSelf ? "你自己" : "相识";
    if (!isSelf) {
      try {
        const link = findLink(ext.links, me, target);
        const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
        const row = rows.find((r) => r.name === target);
        bondLabel = String(link?.bond || row?.stage || "相识");
      } catch { /* 关系只是锦上添花 */ }
    }
    let tendencyLine = "";
    try {
      const entry = reputeOf(normalizeReputeBook(ext.repute), target);
      const isFemale = genderOfSheet(targetSheet) === "female";
      if (entry.fame || entry.corruption || entry.tend) {
        tendencyLine = reputeLine(entry, { isFemale: (n: string) => (n === target ? isFemale : false) });
      }
    } catch { /* 声名行只是锦上添花 */ }

    let reaction = null;
    try {
      const pr = buildAttackPrompt({
        me,
        target,
        isSelf,
        bondLabel,
        actionLine: `${me}${isSelf ? "对自己" : `对${target}`}——${applied.line}`,
        attireLine: attireContextLine(target, applied.attire),
        persona: personaOf(targetSheet),
        tendencyLine,
        round,
        methodDesc: method.desc,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 420, json: true }).catch((e: any) => {
        console.error("[attack] llm failed:", e?.message || e);
        return "";
      });
      reaction = parseAttackReaction(String(raw || ""));
    } catch (e: any) {
      console.error("[attack] reaction error:", e?.message || e);
    }
    if (!reaction) reaction = stockAttackReaction(applied.wound, target, isSelf);

    return NextResponse.json({
      ok: true,
      action: "attack",
      change: evLine,
      wound: applied.wound,
      reaction,
      target: { name: target, attire: applied.attire },
      round,
      gate,
    });
  } catch (e: any) {
    console.error("[attack] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "攻击失败" }, { status: 500 });
  }
}
