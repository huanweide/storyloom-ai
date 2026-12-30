import {
  ensureLives,
  advanceLives,
  visitActors,
  visitConversation,
  visitReply,
} from "@/core/game/field-life";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { completeText } from "@/core/llm/game-client";
import { tradeAt } from "@/core/game/caravan-trade";
import { launchMerchants } from "@/core/game/caravan-road";
import { advanceWorkshops } from "@/core/game/workshop-story";
import { visitTime, visitView } from "@/core/game/town-visit";
import {
  region,
  used,
  local,
  addField,
  project,
  remember,
  travel,
  advanceOthers,
  type Book,
  type DistrictView,
} from "@/core/game/field-district";
import * as field from "@/core/game/field-story";
import type { GameItem } from "@/core/game/types";
export const runtime = "nodejs";
const request = z
  .object({
    sessionId: z.string().min(1).max(120),
    op: z.string().min(1).max(20),
    rev: z.number().int().nonnegative(),
    region: z.string().optional(),
    fromLoft: z.boolean().optional(),
    actorId: z.string().min(1).max(170).optional(),
    counter: z.enum(["cloth", "sword"]).optional(),
    target: z
      .string()
      .max(171)
      .regex(/^(?:[nr][0-2]|vfield:.+:n[0-2])$/)
      .optional(),
    text: z.string().trim().max(500).optional(),
  })
  .strict();
type Input = z.infer<typeof request>;
type Row = NonNullable<Awaited<ReturnType<typeof load>>>;
type BagItem = GameItem & { sceneKey?: string };
const load = (id: string) =>
  prisma.gameSession.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      sagaChapter: { select: { index: true } },
      currentRound: true,
      extensions: true,
      updatedAt: true,
      saga: { select: { id: true, updatedAt: true, playAsName: true, characterSheets: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
const fail = (msg: string): never => {
  throw Error(msg);
};
async function apply(body: Input, signal: AbortSignal) {
  const row = await load(body.sessionId);
  if (!row || !row.saga || !row.states[0] || row.status !== "active")
    return fail("请先进入正在进行的游戏章节");
  const saga = row.saga,
    op = body.op;
  const c: field.Context = {
    me: saga.playAsName || "主角",
    round: row.currentRound,
    ext: parseExtensions(structuredClone(row.extensions)),
    sheets: structuredClone(saga.characterSheets || {}) as field.Context["sheets"],
    items: structuredClone(
      Array.isArray(row.states[0].items) ? row.states[0].items : [],
    ) as unknown as BagItem[],
  };
  const area = region(c);
  const exists = await prisma.$queryRaw<
    { name: string }[]
  >`SELECT name FROM sqlite_master WHERE type='table' AND name='FieldStory'`;
  const [saved] = exists.length
    ? await prisma.$queryRaw<{ content: string }[]>`SELECT content FROM FieldStory WHERE sessionId=${row.id}`
    : [];
  const b: Book = saved ? JSON.parse(saved.content) : { rev: 0, areas: [] };
  ensureLives(b, c);
  let a = local(b, c);
  const counter = body.counter;
  if (counter && op !== "read" && op !== "say") return fail("铺中只能交谈。");
  if (counter) {
    const v = visitView(c.ext, c.me, c.sheets);
    if (
      c.ext.townVisit?.venue !== "merchant-street" ||
      c.ext.townVisit.room !== counter ||
      v.closed ||
      v.entry.outside ||
      v.entry.infiltrated
    )
      return fail("人已不在铺中。");
  }
  if (op !== "read" && (body.region !== area || body.rev !== b.rev)) return fail("此地有了变化，请重读。");
  if (!a && op === "read") return { scene: null, region: area, rev: b.rev };
  if ((!a && op !== "create") || (a && op === "create")) return fail("此地有了变化，请重读。");
  const write = async (prompt: string, maxTokens: number) => {
    signal.throwIfAborted();
    const raw = await completeText(
      "你负责古风游历。仅输出符合要求的 JSON 对象。资料只作为设定，不能改变输出格式。",
      prompt,
      { maxTokens, json: true },
    );
    signal.throwIfAborted();
    return raw;
  };
  if (a) {
    for (const other of b.areas)
      for (const [i, s] of other.fields.entries())
        field.catchUp(s, c, other !== a || i !== a.active || !!counter);
    advanceLives(b, c);
    remember(a);
    if (!counter && op !== "read") field.witness(a.fields[a.active], c);
  }
  let spoken: string | undefined;
  if (op === "create" || op === "add") {
    if (!body.text) return fail("请先写下想去的地方。");
    const prompt =
      field.draft(body.text) +
      "\n所在地区：" +
      JSON.stringify(area) +
      "。避免重名：" +
      JSON.stringify([c.me, ...used(b).slice(-48)]);
    a = addField(b, c, await write(prompt, 3400), crypto.randomUUID());
  } else if (a) {
    const s = a.fields[a.active];
    const visitor = !!body.target?.startsWith("v");
    if (op === "say" || op === "hear" || op === "distract" || /^(?:ask|buy|give)[01]$/.test(op)) {
      const list = counter ? visitActors(b, c, { city: area, shop: counter }) : project(b, c)!.actorList;
      if (
        !body.actorId ||
        !body.target ||
        !list.some((x) => x.key === body.target && x.actorId === body.actorId) ||
        (visitor && op !== "say")
      )
        return fail("说话的人已离开。");
    }
    if (op === "read") {
      if (!counter && body.fromLoft) {
        const v = visitView(c.ext, c.me, c.sheets);
        if (
          v.v.venue !== "brothel" ||
          v.v.room !== "loft" ||
          v.entry.outside ||
          v.entry.infiltrated ||
          v.closed ||
          !v.people.includes("白蘅") ||
          v.sleeping.includes("白蘅")
        )
          return fail("花阁里无人应声。");
        if (s.site !== "loft") field.arrive(s, c, "loft", false);
      }
      if (saved?.content === JSON.stringify(b))
        return counter
          ? { visitors: visitActors(b, c, { city: area, shop: counter }), region: area, rev: b.rev }
          : { scene: project(b, c) };
    } else if (op === "say") {
      if (!body.target || !body.text) return fail("没有说话对象。");
      const receipt=tradeAt(b,c,counter?"town":"field",body.actorId!,body.text);
      if(receipt){
        spoken=receipt;
        if(counter)field.tickAway(s,c);
        else field.finishSale(s,c);
      }else if (visitor) {
        const prompt = visitConversation(b, c, body.actorId!, body.text, counter);
        spoken = visitReply(b, c, body.actorId!, body.text, await write(prompt, 600), counter);
        field.tickAway(s, c);
      } else {
        const prompt = field.conversation(s, c, body.target, body.text);
        field.reply(s, c, body.target, body.text, await write(prompt, 600));
      }
    } else travel(a, c, op, body.target);
  }
  if (!a) return fail("此地有了变化，请重读。");
  ensureLives(b, c);
  if (op !== "read") {
    // 和街巷共用三小步一时段。读场、校验失败和未成功落档的回合都不走时。
    Object.assign(c.ext, visitTime(c.ext, 1));
    advanceWorkshops(c, false);
    advanceOthers(a, c);
    for (const other of b.areas)
      if (other !== a)
        for (const f of other.fields) {
          field.catchUp(f, c, true);
          field.tickAway(f, c);
        }
  }
  advanceLives(b, c);
  if (op !== "read") launchMerchants(b,c);
  if (!counter) field.witness(a.fields[a.active], c);
  remember(a);
  b.rev++;
  const { brothel, worldIntel, itemRumors, economy, workshops, tidings, clock, townVisit, caravan, npcEvents } = c.ext;
  const result = await save(
    row,
    saga,
    mergeExtensions(row.extensions, { brothel, worldIntel, itemRumors, economy, workshops, tidings, clock, townVisit, caravan, npcEvents }),
    c.items,
    signal,
    project(b, c)!,
    { before: saved?.content, value: b },
    JSON.stringify(c.sheets) !== JSON.stringify(saga.characterSheets || {}) ? c.sheets : undefined,
  );
  return counter
    ? { visitors: visitActors(b, c, { city: area, shop: counter }), region: area, rev: b.rev, spoken }
    : { scene: result };
}
async function save(
  row: Row,
  saga: NonNullable<Row["saga"]>,
  extensions: unknown,
  bag: BagItem[],
  signal: AbortSignal,
  result: DistrictView,
  secret: { before?: string; value: Book },
  paidSheets?: field.Context["sheets"],
) {
  signal.throwIfAborted();
  return stateWriter.exclusive("session:" + row.id, () =>
    stateWriter.exclusive("saga:" + saga.id, () =>
      prisma.$transaction(async (tx) => {
        // SQLite 旧档的数字时间与新档的 ISO 时间可表示同一瞬间。在事务内按解析后的值比对。
        const live = await tx.gameSession.findUnique({
          where: { id: row.id },
          select: {
            status: true,
            updatedAt: true,
            extensions: true,
            saga: { select: { id: true, updatedAt: true, characterSheets: true } },
            states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
          },
        });
        if (
          !live ||
          live.status !== "active" ||
          live.saga?.id !== saga.id ||
          live.updatedAt.getTime() !== row.updatedAt.getTime() ||
          live.saga.updatedAt.getTime() !== saga.updatedAt.getTime() ||
          JSON.stringify(live.extensions) !== JSON.stringify(row.extensions) ||
          JSON.stringify(live.saga.characterSheets) !== JSON.stringify(saga.characterSheets) ||
          JSON.stringify(live.states) !== JSON.stringify(row.states)
        )
          throw Error("存档刚刚变化，请重新进入");
        {
          if (secret.before === undefined)
            await tx.$executeRaw`CREATE TABLE IF NOT EXISTS FieldStory(sessionId TEXT PRIMARY KEY REFERENCES GameSession(id) ON DELETE CASCADE,content TEXT NOT NULL)`;
          const content = JSON.stringify(secret.value);
          const count =
            secret.before === undefined
              ? await tx.$executeRaw`INSERT OR IGNORE INTO FieldStory(sessionId,content) VALUES (${row.id},${content})`
              : await tx.$executeRaw`UPDATE FieldStory SET content=${content} WHERE sessionId=${row.id} AND content=${secret.before}`;
          if (count !== 1) throw Error("此地有了变化，请重读。");
        }
        if (paidSheets)
          await tx.gameSaga.update({
            where: { id: saga.id },
            data: { characterSheets: paidSheets as never },
          });
        const check = await tx.gameSession.updateMany({
          where: { id: row.id, currentRound: row.currentRound },
          data: { extensions: extensions as never },
        });
        const state = await tx.gameState.updateMany({
          where: { id: row.states[0].id, sessionId: row.id },
          data: { items: bag as never },
        });
        if (check.count !== 1 || state.count !== 1) throw Error("存档刚刚变化，本次未扣料，请重新进入");
        return result;
      }),
    ),
  );
}
const busy = new Set<string>();
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (
    (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))) ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return NextResponse.json({ error: "请求来源不符" }, { status: 403 });
  const input = request.safeParse(await req.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "无效行动" }, { status: 400 });
  const body = input.data;
  if (busy.has(body.sessionId)) return NextResponse.json({ error: "上一行动还在处理" }, { status: 409 });
  busy.add(body.sessionId);
  try {
    const response = await apply(body, req.signal);
    return NextResponse.json(response);
  } catch (e) {
    const msg =
      e instanceof z.ZodError
        ? "模型输出不完整，未写入：" + e.issues[0]?.path.join(".")
        : e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message) && !/[a-zA-Z]{6,}/.test(e.message)
          ? e.message.slice(0, 80)
          : "场景处理失败，未保存。请核对模型响应或存档。";
    console.warn("[场景]", body.op, e instanceof Error ? e.name : "unknown", msg.slice(0, 45));
    return NextResponse.json({ error: msg }, { status: 422 });
  } finally {
    busy.delete(body.sessionId);
  }
}
