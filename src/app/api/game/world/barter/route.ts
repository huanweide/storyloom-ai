import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { local, region, type Book } from "@/core/game/field-district";
import { ensureLives } from "@/core/game/field-life";
import type { Context } from "@/core/game/field-story";
import { barterDeal, barterView } from "@/core/game/caravan-trade";

export const runtime = "nodejs";

const token = z.string().trim().min(1).max(90);
const sequence = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const location = z.object({
  sessionId: z.string().trim().min(1).max(120),
  spot: z.enum(["town", "field"]),
  region: z.string().trim().min(1).max(120).optional(),
  sceneRev: sequence.optional(),
}).strict();
const query = location.extend({
  sceneRev: z.string().regex(/^(0|[1-9]\d{0,15})$/).transform(Number).pipe(sequence).optional(),
});
const base = location.extend({ rev: token, person: token });
const action = z.union([
  base.extend({ op: z.enum(["buy", "sell", "give"]), key: token }),
  base.extend({ op: z.literal("say"), text: z.string().trim().min(1).max(160) }),
]);
type Place = z.infer<typeof location>;
type Command = z.infer<typeof action>;
type Tx = Prisma.TransactionClient;

class BarterError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
const conflict = () => new BarterError("人或货已经有变，请重新看看。");
const fail = (e: unknown) => {
  const err = e instanceof BarterError ? e : new BarterError("暂时没能核对这笔交易。", 500);
  return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
};
const validPlace = (p: Place) => p.spot === "town" || (p.region !== undefined && p.sceneRev !== undefined);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

// 只读本章和最新一拍。旧档可以没有游历表或本章记录，读场和城镇买卖都不代游历建档。
async function read(tx: Tx, p: Place) {
  const row = await tx.gameSession.findUnique({
    where: { id: p.sessionId },
    select: {
      id: true, currentRound: true, status: true, updatedAt: true, extensions: true,
      saga: { select: { id: true, playAsName: true, characterSheets: true, updatedAt: true } },
      states: { take: 1, orderBy: { round: "desc" }, select: { id: true, items: true } },
    },
  });
  if (!row?.saga || !row.states.length) throw new BarterError("找不到这一章的现场。", 404);
  if (row.status !== "active") throw new BarterError("这段行程已结束。");
  const tables = await tx.$queryRaw<{name:string}[]>`SELECT name FROM sqlite_master WHERE type='table' AND name='FieldStory'`;
  const [saved] = tables.length
    ? await tx.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${row.id}`
    : [];
  const rev = createHash("sha256").update(JSON.stringify([p.spot, row, saved?.content])).digest("hex").slice(0, 32);
  const book: Book = saved ? JSON.parse(saved.content) : { rev: 0, areas: [] };
  const c: Context = {
    me: row.saga.playAsName?.trim() || "主角",
    round: row.currentRound,
    sheets: structuredClone(row.saga.characterSheets || {}) as Context["sheets"],
    ext: parseExtensions(structuredClone(row.extensions)),
    items: structuredClone(Array.isArray(row.states[0].items) ? row.states[0].items : []) as unknown as Context["items"],
  };
  if ((p.region !== undefined && p.region !== region(c)) ||
      (p.sceneRev !== undefined && p.sceneRev !== book.rev)) throw conflict();
  if (p.spot === "field") {
    const area = local(book, c);
    if (!saved || !area?.fields[area.active]) throw conflict();
  }
  ensureLives(book, c);
  return { rev, book, c, saved, row, saga: row.saga, state: row.states[0], spot: p.spot };
}
type Visit = Awaited<ReturnType<typeof read>>;

// 即使交易内部增加了记录，接口也只给当前能看见的报价和临时选项。
function response(v: Visit, message?: string) {
  const { place, balance, currency, people } = barterView(v.book, v.c, v.spot);
  const offer = ({ key, name, price }: {key:string;name:string;price:number}) => ({ key, name, price });
  const view = { place, balance, currency, rev: v.rev, people: people.map(p => ({
    key: p.key, name: p.name, role: p.role,
    sells: p.sells.map(offer), buys: p.buys.map(offer),
    gifts: p.gifts.map(({ key, name }) => ({ key, name })),
  })) };
  return NextResponse.json({ ok: true, view, message }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success || !validPlace(parsed.data)) return fail(new BarterError("缺少当前场景或版本。", 400));
  try {
    return await prisma.$transaction(async tx => response(await read(tx, parsed.data)));
  } catch (e) { return fail(e); }
}

async function settle(tx: Tx, b: Command, sagaId: string, signal: AbortSignal) {
  const v = await read(tx, b);
  if (signal.aborted || b.rev !== v.rev || v.saga.id !== sagaId) throw conflict();
  const { c, book, saved, row, state } = v;
  let message: string;
  try {
    const command = b.op === "say" ? { op: b.op, person: b.person, text: b.text }
      : { op: b.op, person: b.person, key: b.key };
    message = barterDeal(book, c, b.spot, command);
  } catch {
    throw new BarterError("当事人或货物不符合条件，交易没有达成。", 400);
  }
  // 同行者、背包、时钟和听闻必须一起生效。任何一处核对失败都以抛错回滚。
  if (saved) {
    if (!Number.isSafeInteger(book.rev) || book.rev >= Number.MAX_SAFE_INTEGER) throw conflict();
    book.rev++;
    const content = JSON.stringify(book);
    const updated = await tx.$executeRaw`UPDATE FieldStory SET content=${content} WHERE sessionId=${row.id} AND content=${saved.content}`;
    if (updated !== 1) throw conflict();
  }
  if (JSON.stringify(c.sheets) !== JSON.stringify(v.saga.characterSheets || {})) {
    await tx.gameSaga.update({ where: { id: sagaId }, data: { characterSheets: json(c.sheets) } });
  }
  if (JSON.stringify(c.items) !== JSON.stringify(state.items)) {
    const changed = await tx.gameState.updateMany({
      where: { id: state.id, sessionId: row.id }, data: { items: json(c.items) },
    });
    if (changed.count !== 1) throw conflict();
  }
  const updated = await tx.gameSession.updateMany({
    where: { id: row.id, status: "active", currentRound: row.currentRound, sagaId },
    data: { extensions: json(mergeExtensions(row.extensions, c.ext)) },
  });
  if (updated.count !== 1 || signal.aborted) throw conflict();
  // 交割后重读数据库实际保存的 JSON 和时间戳，返回的版本可直接用于下一笔。
  return response(await read(tx, { sessionId: row.id, spot: b.spot }), message);
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if ((origin && (!URL.canParse(origin) || new URL(origin).host !== (req.headers.get("host") || new URL(req.url).host))) ||
      req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return fail(new BarterError("请求来源不符。", 403));
  }
  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !validPlace(parsed.data)) return fail(new BarterError("这笔交易的指令不完整。", 400));
  const b = parsed.data;
  try {
    return await stateWriter.exclusive("session:" + b.sessionId, async () => {
      const meta = await prisma.gameSession.findUnique({ where: { id: b.sessionId }, select: { sagaId: true } });
      const sagaId = meta?.sagaId;
      if (!sagaId) throw new BarterError("找不到这一章的现场。", 404);
      return stateWriter.exclusive("saga:" + sagaId, () =>
        prisma.$transaction(tx => settle(tx, b, sagaId, req.signal)));
    });
  } catch (e) { return fail(e); }
}
