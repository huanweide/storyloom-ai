/**
 * /api/game/world/scene —— 语义推演切景（v3.105.0）
 *
 * POST { sessionId, text } →
 *   { ok, switched, intent: { venue, name, glyph, bgUrl, matched, confidence, leaving } | null,
 *     stage, presentNames }
 *
 * 只读判定：从文本里认出「要去/正在哪一处」，给出舞台外观（背景图/匾额）与此刻该处在场名单。
 * 不写库、不改数值：真正发生什么仍由主推演（/api/game/action）与各世界接口落定。
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { detectSceneSwitch, scenePresentNames, sceneStageOf, type ScenePerson } from "@/core/game/scene-switch";
import { detectCustodyEntry } from "@/core/game/custody";

type Rec = Record<string, any>;
const asRec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});

export async function POST(req: Request) {
  try {
    const body = asRec(await req.json().catch(() => ({})));
    const sessionId = String(body.sessionId || "").trim();
    const text = String(body.text || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    if (!text) return NextResponse.json({ ok: true, switched: false, intent: null, stage: null, presentNames: [] });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, extensions: true, saga: { select: { playAsName: true, characterSheets: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });

    let ext: Rec = asRec(session.extensions);
    if (typeof session.extensions === "string") {
      try { ext = asRec(JSON.parse(session.extensions)); } catch { ext = {}; }
    }
    const sheets = asRec(asRec(session.saga).characterSheets);
    const party = new Set(Array.isArray(ext.partyMembers) ? ext.partyMembers.map((n: unknown) => String(n)) : []);
    const me = String(asRec(session.saga).playAsName || "").trim();

    const people: ScenePerson[] = Object.entries(sheets).map(([name, raw]) => {
      const sheet = asRec(raw);
      const rs = asRec(sheet.relationState);
      return {
        name,
        townVenue: typeof sheet.townVenue === "string" ? sheet.townVenue : undefined,
        imprisoned: rs.imprisoned === true,
        party: party.has(name),
      };
    });

    // 当前场景线索：places.current（可能为空，仅用于「离开某处」回主街的判断）
    const places = asRec(ext.places);
    const curPlace = String(places.current || "");
    const currentVenue = /听雨楼|青楼/.test(curPlace) ? "brothel"
      : /暗牢|地牢|牢/.test(curPlace) ? "dungeon"
      : /庭院|小院/.test(curPlace) ? "courtyard"
      : /擂台|竞技场/.test(curPlace) ? "arena"
      : /黑市/.test(curPlace) ? "blackmarket"
      : /幽阁/.test(curPlace) ? "erotic-shop"
      : /商业街|行商/.test(curPlace) ? "merchant-street"
      : curPlace ? "market" : null;

    const intent = detectSceneSwitch(text, { currentVenue });
    // 同一句里的「入押方式」：打晕/迷晕/骗入/心服口服/买入/自卖/抵债（认不出为 null）
    const entry = detectCustodyEntry(text);
    if (!intent) {
      return NextResponse.json({ ok: true, switched: false, intent: null, stage: null, presentNames: [], entry });
    }
    const presentNames = scenePresentNames(intent.venue, people).filter((n) => n !== me);
    return NextResponse.json({
      ok: true,
      switched: true,
      intent,
      stage: sceneStageOf(intent.venue),
      presentNames,
      entry,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "场景判定失败" }, { status: 500 });
  }
}
