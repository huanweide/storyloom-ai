import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readWorld as read } from "@/core/game/commission-state";
import { townWriter } from "@/core/llm/town-gemini";
import { completeText } from "@/core/llm/game-client";
import { mergeExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";


import { BoardError, candidates, keepOrRemove, listenPrompt, parseLetters, postLetters, windowOf } from "@/core/game/commission-sources";
import { actOnJob, boardView, observers, present } from "@/core/game/commission-actions";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const json = NextResponse.json;
function fail(e: unknown) {
  if (e instanceof BoardError) return json({ ok: false, error: e.message }, { status: 409 });
  console.error("[commissions]", e instanceof Error ? e.name : "unknown");
  return json({ ok: false, error: "榜房未能落账，请稍后重试。" }, { status: 500 });
}
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const { w } = await read(prisma, params.get("sessionId") || "");
    if (params.has("observers")) return json({ ok: true, names: observers(w) });
    return json({ ok: true, view: boardView(w), model: townWriter(true)?.architectModel || "当前游戏模型" });
  } catch (e) { return fail(e); }
}

const listening = new Set<string>();
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const id = String(body?.sessionId || "").trim(), action = body?.action;
  const refresh = action === "refresh";
  const generate = refresh || action === "listen";
  if (!id || !["listen", "refresh", "keep", "unkeep", "remove", "take", "deliver", "leave", "show"].includes(action))
    return json({ ok: false, error: "缺少会话或动作无效。" }, { status: 400 });
  if (generate && listening.has(id)) return json({ ok: false, error: "正在收信，请稍候。" }, { status: 409 });
  if (generate) listening.add(id);
  try {
    const before = await read(prisma, id);
    if (!before.active) throw new BoardError("只可在进行中的章节办事。");
    let drafts: unknown[] = [];
    // 写信耗时最长，不能把网络请求放到数据库事务里。回信后重读，重新核对人、物、时辰。
    if (generate) {
      if (refresh && body.revision !== before.w.book.sequence) throw new BoardError("榜单已换，请重读后再试。");
      if (!refresh && before.w.book.lastListen === windowOf(before.w)) throw new BoardError("此刻已听过，下一轮或时辰变化后再来。");
      const input = candidates(before.w, refresh);
      if (input.limit < 1) throw new BoardError("榜位已满，请先办结委托。");
      const text = await completeText(listenPrompt, JSON.stringify(input), { config: townWriter(true) ?? undefined, role: "commission", temperature: .85, maxTokens: 4096, json: true })
        .catch(() => { throw new BoardError("暂时收不到模型回信。原榜未变，可稍后重试。"); });
      drafts = parseLetters(text);
    }
    const result = await stateWriter.exclusive("session:" + id, () =>
      stateWriter.exclusive("saga:" + before.sagaId, () => prisma.$transaction(async tx => {
        const { w, sagaId, raw, active } = await read(tx, id);
        if (!active || w.me !== before.w.me || windowOf(w) !== windowOf(before.w) || w.stateId !== before.w.stateId)
          throw new BoardError("场景已经变化，请重新揭榜。");
        let message: string;
        if (generate) {
          if (w.book.sequence !== before.w.book.sequence || JSON.stringify(w.book.jobs) !== JSON.stringify(before.w.book.jobs))
            throw new BoardError("收信期间榜单有变，请重读。");
          const count = postLetters(w, drafts, refresh);
          message = count ? "收到 " + count + " 封新委托。" : "这会儿无人递帖。";
        } else if (["keep", "unkeep", "remove"].includes(action)) {
          message = keepOrRemove(w, String(body.id || ""), action);
        } else if (action === "show") message = present(w, String(body.item || ""), String(body.to || ""));
        else message = actOnJob(w, String(body.id || ""), action);
        const { economy, promises, factions, npcEvents } = w.ext;
        const extensions = mergeExtensions(raw, { commissions: w.book, economy, promises, factions, npcEvents,
          ...(action === "take" && w.ext.places ? { places: w.ext.places } : {}) });
        await tx.gameSession.update({ where: { id }, data: { extensions: extensions as never } });
        if (action === "deliver")
          await tx.gameState.update({ where: { id: w.stateId }, data: { items: w.items as never } });
        if (generate || ["show", "deliver", "leave"].includes(action))
          await tx.gameSaga.update({ where: { id: sagaId }, data: { characterSheets: w.sheets, relations: w.relations as never } });
        return { ok: true, message, view: boardView(w) };
      })));
    return json(result);
  } catch (e) { return fail(e); }
  finally { if (generate) listening.delete(id); }
}

