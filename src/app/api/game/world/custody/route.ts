/**
 * /api/game/world/custody —— 关押 / 看守 / 维持生命 / 逃跑（v3.105.0）
 *
 * 与暗牢共用唯一「在押」事实：人物卡 relationState.imprisoned（imprisonRelation / releaseRelation）。
 * 这里只附一本生活账 extensions.custody[name]：
 *   - 怎么进来的：打晕 knockout / 迷晕 drugged / 骗入 tricked / 心服口服 willing / 买入 bought / 自卖 sold / 抵债 debt
 *   - 关法：locked 锁住 / guarded 有人看守 / willing 自愿留下（心服口服者不设囚、也不用打晕）
 *   - 维持生命：每轮饱食掉 12，饿到 0 掉身体底子；喂一顿能补
 *   - 雇人看守：人数 → 强度 + 每轮工钱
 *   - 逃跑：成功率 = 她本人状态（体力/伤/束缚/畏惧/信任/情动/前科）× 重要背景（势力/修为/出身）× 看守强度
 *
 * 写库一律 stateWriter：同会话排队 + mergeExtensions，不吞别的面板并发写入。
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import {
  attemptEscape,
  createCustody,
  custodyView,
  feedCustody,
  hireGuards,
  normalizeCustodyMap,
  tickCustody,
  type CustodyEntry,
  type CustodyState,
  type EscapeSubject,
} from "@/core/game/custody";
import { imprisonRelation, releaseRelation, seedRelationState } from "@/core/game/relation-state";

type Rec = Record<string, any>;
const asRec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const clampNum = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));

const ENTRIES: CustodyEntry[] = ["knockout", "drugged", "tricked", "willing", "bought", "sold", "debt"];

function readCustody(ext: Rec): Record<string, CustodyState> {
  return normalizeCustodyMap(ext.custody);
}

/** 从人物卡抽逃跑判定要用的「她本人状态 + 重要背景」。 */
function subjectFromSheet(sheet: Rec): EscapeSubject {
  const st = asRec(sheet.status);
  const rs = asRec(sheet.relationState);
  const ax = asRec(rs.axes);
  const hpRaw = Number(st.hp);
  const injury = String(st.injury || "").trim();
  return {
    ...(Number.isFinite(hpRaw) && st.hp !== undefined ? { hp: clampNum(hpRaw, 0, 100) } : {}),
    axes: {
      affection: clampNum(ax.affection, 0, 100),
      trust: clampNum(ax.trust, 0, 100),
      desire: clampNum(ax.desire, 0, 100),
      fear: clampNum(ax.fear, 0, 100),
    },
    faction: String(sheet.faction || "").trim(),
    realm: String(sheet.realm || "").trim(),
    role: String(sheet.role || sheet.title || "").trim(),
    background: String(sheet.background || "").trim(),
    injured: Boolean(injury && !/^(无|无伤|完好|健康)$/.test(injury)),
  };
}

async function loadSession(sessionId: string) {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, sagaId: true, currentRound: true, extensions: true,
      saga: { select: { id: true, playAsName: true, characterSheets: true } },
    },
  });
  return session;
}

export async function GET(req: Request) {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await loadSession(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = asRec(typeof session.extensions === "string" ? JSON.parse(session.extensions) : session.extensions);
    const custodyMap = readCustody(ext);
    const sheets = asRec(asRec(session.saga).characterSheets);
    const names = new Set<string>([...Object.keys(custodyMap), ...Object.keys(sheets)]);
    const items = [];
    for (const name of names) {
      const sheet = asRec(sheets[name]);
      const imprisoned = asRec(sheet.relationState).imprisoned === true;
      const state = custodyMap[name];
      if (!imprisoned && !state) continue;
      const subject = subjectFromSheet(sheet);
      items.push({
        name,
        imprisoned,
        custody: state || null,
        view: state ? custodyView(state, subject) : null,
      });
    }
    return NextResponse.json({ ok: true, round: session.currentRound || 0, items });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "读取关押账失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = asRec(await req.json().catch(() => ({})));
    const sessionId = String(body.sessionId || "").trim();
    const action = String(body.action || "").trim();
    const name = String(body.name || "").trim();
    if (!sessionId || !action) return NextResponse.json({ ok: false, error: "缺少 sessionId / action" }, { status: 400 });
    if (action !== "tick" && !name) return NextResponse.json({ ok: false, error: "缺少 name（人物名）" }, { status: 400 });

    const session = await loadSession(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const sagaId = session.sagaId || session.saga?.id || "";
    const sheets = asRec(asRec(session.saga).characterSheets);
    const now = new Date().toISOString();
    const round = session.currentRound || 0;

    // 把「在押事实」写到人物卡（与 relation 路由同源：imprisonRelation / releaseRelation）
    const writeImprison = async (who: string, place: string, next: boolean) => {
      if (!sagaId || !sheets[who]) return;
      await stateWriter.updateSheets(sagaId, ({ sheets: live }) => {
        const sheet = asRec(live[who]);
        if (!Object.keys(sheet).length) return {};
        const cur = seedRelationState({ existing: sheet.relationState });
        const relationState = next ? imprisonRelation(cur, place || "暗牢", now) : releaseRelation(cur, now);
        live[who] = { ...sheet, relationState };
        return { sheets: live, result: true };
      });
    };

    if (action === "intake") {
      const entry = (ENTRIES.includes(body.entry as CustodyEntry) ? body.entry : "knockout") as CustodyEntry;
      const place = String(body.place || (entry === "willing" ? "brothel" : "dungeon")).trim().slice(0, 40) || "dungeon";
      const guards = clampNum(body.guards, 0, 8);
      const fresh = createCustody({ entry, place, round, guards, mode: body.mode });
      const out = await stateWriter.updateSession<CustodyState>(sessionId, ({ ext }) => {
        const map = readCustody(asRec(ext));
        map[name] = fresh;
        return { patch: { custody: map }, result: fresh };
      });
      // 心服口服（willing）= 自愿留下，不设「囚」；其余各路才落囚禁事实
      if (entry !== "willing") await writeImprison(name, place, true);
      const sheet = asRec(sheets[name]);
      return NextResponse.json({
        ok: true, action: "intake", name, state: out.result,
        view: custodyView(out.result, subjectFromSheet(sheet)),
      });
    }

    if (action === "feed" || action === "hire" || action === "tick" || action === "escape" || action === "release") {
      const out = await stateWriter.updateSession<any>(sessionId, ({ ext, round: r }) => {
        const map = readCustody(asRec(ext));
        if (action === "tick") {
          const targets = name ? [name] : Object.keys(map);
          const fed = body.fed === true;
          const notes: string[] = [];
          for (const who of targets) {
            const cur = map[who];
            if (!cur || cur.escaped) continue;
            const t = tickCustody(cur, { fed });
            map[who] = t.state;
            if (t.note) notes.push(`${who}：${t.note}`);
          }
          return { patch: { custody: map }, result: { notes, states: map } };
        }
        const cur = map[name];
        if (!cur) return { result: { missing: true } };
        if (action === "feed") {
          const next = feedCustody(cur, body.kind === "light" ? "light" : "full");
          map[name] = next;
          return { patch: { custody: map }, result: { state: next } };
        }
        if (action === "hire") {
          const next = hireGuards(cur, clampNum(body.count, 0, 8), body.wagePerRound);
          map[name] = next;
          return { patch: { custody: map }, result: { state: next } };
        }
        if (action === "release") {
          delete map[name];
          return { patch: { custody: map }, result: { released: true } };
        }
        // escape
        const sheet = asRec(sheets[name]);
        const subject = subjectFromSheet(sheet);
        const roll = body.roll !== undefined && Number.isFinite(Number(body.roll))
          ? Number(body.roll)
          : Math.floor(Math.random() * 100);
        const outcome = attemptEscape(cur, subject, roll, r || round);
        map[name] = outcome.state;
        return { patch: { custody: map }, result: { outcome, subject } };
      });

      if (action === "release") {
        if ((out.result as any)?.missing) return NextResponse.json({ ok: false, error: `${name} 没有关押记录` }, { status: 404 });
        await writeImprison(name, "", false);
        return NextResponse.json({ ok: true, action: "release", name, released: true });
      }
      if (action === "escape") {
        const res = out.result as any;
        if (res?.missing) return NextResponse.json({ ok: false, error: `${name} 没有关押记录` }, { status: 404 });
        if (res.outcome.success) await writeImprison(name, "", false);
        const sheet = asRec(sheets[name]);
        return NextResponse.json({
          ok: true, action: "escape", name,
          success: res.outcome.success, chance: res.outcome.chance, roll: res.outcome.roll, note: res.outcome.note,
          state: res.outcome.state,
          view: custodyView(res.outcome.state, res.subject),
        });
      }
      const res = out.result as any;
      if (res?.missing) return NextResponse.json({ ok: false, error: `${name} 没有关押记录` }, { status: 404 });
      if (action === "tick") return NextResponse.json({ ok: true, action: "tick", notes: res.notes });
      const sheet = asRec(sheets[name]);
      return NextResponse.json({ ok: true, action, name, state: res.state, view: custodyView(res.state, subjectFromSheet(sheet)) });
    }

    return NextResponse.json({ ok: false, error: `未知 action：${action}` }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "关押操作失败" }, { status: 500 });
  }
}
