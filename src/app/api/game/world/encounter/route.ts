import { influencePrompt } from "@/core/game/cast-trend";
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
import { beginFieldLeg, collectFieldPlaces, returnToField, setFieldLocation } from "@/core/game/field-travel";
import { knownDestinations } from "@/core/game/travel-knowledge";
import { recordSiteVisit } from "@/core/game/place-ledger";
import { observedEvent } from "@/core/game/battle-visibility";
import { normalizeWorldAutoState, type WorldAutoEvent } from "@/core/game/world-auto-events";
import {
  region,
  used,
  local,
  addField,
  installField,
  project,
  remember,
  travel,
  advanceOthers,
  type Book,
  type DistrictView,
} from "@/core/game/field-district";
import * as field from "@/core/game/field-story";
import { applyEpisode, intervene, recordMentions, settleStories, syncAutoEventAtPlace, useFieldItem, waitingGround, type LifeLog } from "@/core/game/field-wait";
import { deriveWorldTone } from "@/core/game/world-substance";
import { lifePrompt, lifeSystem, generateEpisode, extractMotifFromPrompt, type LifeRequest } from "@/core/game/field-generation";
import { advanceFieldStories, mention } from "@/core/game/field-stories";
import { readNarrative, envelopeSeeds, writeEnvelope } from "@/core/game/narrative/ledger";
import type { RelationMap } from "@/core/game/relation-ledger";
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
      .regex(/^(?:life:[a-f0-9-]{36}|r[0-2]|(?:vfield:.+:)?n(?:0|[1-9]\d*))$/)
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
      saga: { select: { id: true, updatedAt: true, playAsName: true, title:true, sourceSnapshot: true, characterSheets: true, causality:true, relations:true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true, narrative:true } },
    },
  });
class ForbiddenRouteError extends Error {
  status = 403 as const;
}
const fail = (msg: string): never => {
  throw Error(msg);
};
function roadView(c: field.Context, book: Book) {
  const { to, remainingLegs, interruption, waypoint } = c.ext.journey!;
  return { scene: null, rev: book.rev, region: region(c), journey: { to, remainingLegs, interruption, waypoint } };
}
function canWait(c: field.Context) {
  const battle = c.ext.battleMemory?.current;
  return !c.ext.journey && !c.ext.brothel?.entered && (!battle || !!battle.result);
}
function destinations(c: field.Context) {
  return {
    canWait: canWait(c),
    unlockedDestinations: [...knownDestinations(c.ext, c.me, c.snapshot).values()],
    autoEvents: knownAutoEventsOf(c),
  };
}
function knownAutoEventsOf(c: field.Context): WorldAutoEvent[] {
  return normalizeWorldAutoState(c.ext.worldAutoEvents).events.filter((ev) => ev.knownByPlayer).map(observedEvent);
}
async function apply(body: Input, signal: AbortSignal) {
  const row = await load(body.sessionId);
  if (!row || !row.saga || !row.states[0] || row.status !== "active")
    return fail("请先进入正在进行的游戏章节");
  const saga = row.saga,
    op = body.op;
  const c: field.Context = {
    me: saga.playAsName || "主角",
    snapshot: saga.sourceSnapshot,
    round: row.currentRound,
    ext: parseExtensions(structuredClone(row.extensions)),
    sheets: structuredClone(saga.characterSheets || {}) as field.Context["sheets"],
    items: structuredClone(
      Array.isArray(row.states[0].items) ? row.states[0].items : [],
    ) as unknown as BagItem[],
  };
  const life: LifeLog = {
    ledger: readNarrative(saga.causality),
    relations: structuredClone(saga.relations || {}) as unknown as RelationMap,
    prose: [],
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
  const beforePlaces = JSON.stringify(c.ext.places);
  collectFieldPlaces(b, c);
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
  if (c.ext.battleMemory?.current && !c.ext.battleMemory.current.result && !counter) {
    if (op !== "read") return fail("尚在交锋中。");
    return {scene:a?project(b,c):null,region:area,rev:b.rev,...destinations(c)};
  }
  if (c.ext.journey && !counter && op === "read") return roadView(c, b);
  if (c.ext.journey && op !== "continue") return fail("尚在途中。");
  if (!c.ext.journey && op === "continue") return fail("行程有变，请重读。");
  if (!a && op === "read") return { scene: null, region: area, rev: b.rev, ...destinations(c) };
  const current = c.ext.places?.current;
  if (a && !counter && !c.ext.journey && !c.ext.brothel?.entered && current && c.ext.places?.fieldRegions?.[current] === area) {
    const active = a.fields[a.active];
    if (active.w.places[Number(active.site.slice(1))]?.name !== current) {
      if (op !== "read") return fail("地点已改变，请重读。");
      returnToField(b, c, current, false);
    }
  }
  const waiting = op === "wait" || op === "investigate";
  if (waiting && !canWait(c)) {
    return fail("此刻无法在野外停留。");
  }
  if (op !== "continue" && op !== "wait" && ((!a && op !== "create") || (a && op === "create"))) return fail("此地有了变化，请重读。");
  const beforeLife = JSON.stringify(c.ext.fieldStories);
  if (a && !counter && c.ext.fieldStories) settleStories(c,a.fields[a.active],life);
  if (!counter && current) syncAutoEventAtPlace(c, current, life);
  const talking = op === "say" && body.target?.startsWith("life:");
  if (waiting || talking) {
    if (!canWait(c)) return fail("请先结束当前行动。");
    const old = a?.fields[a.active];
    if (old && !/^p[012]$/.test(old.site)) return fail("不在野外。");
    const place = old?.w.places[Number(old.site.slice(1))].name || current || area;
    const target = talking ? project(b,c)?.actorList.find(person=>person.key===body.target && person.actorId===body.actorId) : undefined;
    if (talking && (!target || !body.text)) return fail("本人已经离开。");
    const clue = op === "investigate" && project(b,c)?.followUp;
    if (op === "investigate" && !clue) return fail("此处没有待查线索。");
    Object.assign(c.ext,visitTime(c.ext,op === "wait" ? 3 : 1));
    advanceFieldStories(c);
    const request:LifeRequest={place,region:area,operation:op,chapter:row.sagaChapter?.index||1,action:op==="wait"?"等待":clue||"交谈",
      legacyClue:!!old && "waiting" in old,
      target:target?.name,text:talking?body.text:undefined,scene:old};
    const toneInfo=deriveWorldTone({
      title:saga.title,
      sourceSnapshot:saga.sourceSnapshot,
      worldCards:life.ledger.worldCards,
      factions:(c.ext.orders||[]).map(o=>o.name),
    });
    const prompt=lifePrompt(c,request,{title:saga.title,sourceSnapshot:saga.sourceSnapshot,
      ledger:life.ledger,recent:row.states[0].narrative||""})+
      influencePrompt({sheets:c.sheets,hero:c.me,seed:saga.id,repute:c.ext.repute,place,
        recent:row.states[0].narrative?.slice(-360)},place+"/"+c.round,c.ext.worldAutoEvents?.events);
    signal.throwIfAborted();
    const episode=await generateEpisode(prompt,c.me,async input=>{
      signal.throwIfAborted();
      return completeText(lifeSystem,input,{json:true,maxTokens:3600});
    },toneInfo);
    signal.throwIfAborted();
    if(!a) a=installField(b,c,waitingGround(place,area,episode.ground));
    if(!c.ext.places?.current) setFieldLocation(c,place);
    const scene=a.fields[a.active];
    if (op==="investigate") delete (scene as field.Field & {waiting?:unknown}).waiting;
    if (talking && body.text) scene.log.push({site:scene.site,line:body.text,who:c.me,to:target!.name});
    settleStories(c,scene,life);
    applyEpisode(c,scene,request,episode,life,new Set(used(b)),extractMotifFromPrompt(prompt));
  }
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
    if (!counter && op !== "read" && op !== "continue") field.witness(a.fields[a.active], c);
  }
  let spoken: string | undefined;
  if (op === "create" || op === "add" || op === "continue") {
    const name = op === "continue" ? c.ext.journey!.to : body.text ?? "";
    const destination = knownDestinations(c.ext, c.me, c.snapshot).get(name);
    if (!destination) throw new ForbiddenRouteError("无此去路，须先打听");
    if (op !== "continue" && a?.fields.some(f => f.w.places.some(p => p.name === name))) {
      return fail("此地已有去路。");
    }
    const arrived = beginFieldLeg(c, row.id, name, op === "continue" ? body.text || "" : "前往" + name);
    a = undefined;
    if (arrived) {
      a = returnToField(b, c, name);
      if (!a) {
        // 2026-12-31 二轮：这处地方若在地图账里有内部层级，现场三处地点就照那三层长（山门/看台/擂台）
        const sites = (c.ext.places?.sites?.[name] || []).map((s) => ({
          name: s.name,
          ...(s.intro ? { intro: s.intro } : {}),
          ...(s.gate ? { gate: s.gate } : {}),
          ...(s.purpose ? { purpose: s.purpose } : {}),
          tier: s.tier,
        }));
        const prompt = field.draft(name, sites) + "\n所在地区：" + JSON.stringify(region(c)) +
          "。避免重名：" + JSON.stringify([c.me, ...used(b).slice(-48)]);
        a = addField(b, c, await write(prompt, 3400), crypto.randomUUID(), name, sites);
      }
    }
  } else if (a && !waiting && !talking) {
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
      if (saved?.content === JSON.stringify(b) && beforeLife === JSON.stringify(c.ext.fieldStories) && beforePlaces === JSON.stringify(c.ext.places))
        return counter
          ? { visitors: visitActors(b, c, { city: area, shop: counter }), region: area, rev: b.rev }
          : { scene: project(b, c), ...destinations(c) };
    } else if (op==="tend" || op==="recover") {
      intervene(c,s,life,op);
    } else if (op==="use_item") {
      if (!body.text) return fail("未选定物品。");
      useFieldItem(c,s,life,body.text);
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
        const raw=await write(prompt+"\n若口述另一位旧人，可附mentions数组，每项{name,from,quote,relation,skill?,item?}。from是你的姓名。quote逐字摘自reply，须含姓名和提及的本领与物件。",850);
        const reply=JSON.parse(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1));
        const speaker=project(b,c)?.actorList.find(a=>a.actorId===body.actorId)?.name;
        field.reply(s,c,body.target,body.text,raw);
        const mentions=z.array(mention).max(6).safeParse(reply.mentions);
        if (speaker && mentions.success) recordMentions(c,"field:"+s.id,String(reply.reply),[speaker],mentions.data);
      }
    } else {
      travel(a, c, op, body.target);
      if (/^s\d+p[012]$/.test(op)) {
        const active = a.fields[a.active];
        const here = active.w.places[Number(active.site.slice(1))];
        setFieldLocation(c, here.name);
        // 走进内里某一层 → 记一笔「踏足过这一层」（地图上那一层会亮）
        if (here.name !== active.w.title && c.ext.places) {
          c.ext.places = recordSiteVisit(c.ext.places, active.w.title, here.name, c.round);
        }
      }
    }
  }
  if (!a && !c.ext.journey) return fail("此地有了变化，请重读。");
  ensureLives(b, c);
  if (op !== "read") {
    // 和街巷共用三小步一时段。读场、校验失败和未成功落档的回合都不走时。
    if (!waiting && !talking) Object.assign(c.ext, visitTime(c.ext, c.ext.journey || op === "continue" ? 3 : 1));
    advanceWorkshops(c, false);
    if (a) advanceOthers(a, c);
    for (const other of b.areas)
      if (other !== a)
        for (const f of other.fields) {
          field.catchUp(f, c, true);
          field.tickAway(f, c);
        }
  }
  if (a && c.ext.fieldStories && !counter) settleStories(c,a.fields[a.active],life);
  advanceLives(b, c);
  if (op !== "read") launchMerchants(b,c);
  if (a) {
    if (!counter) field.witness(a.fields[a.active], c);
    remember(a);
    collectFieldPlaces(b, c);
  }
  b.rev++;
  const { brothel, worldIntel, worldEvents, worldAutoEvents, itemRumors, economy, workshops, tidings, clock, townVisit, caravan, npcEvents } = c.ext;
  const extensions = mergeExtensions(row.extensions, {
    brothel, worldIntel, worldEvents, worldAutoEvents, itemRumors, economy, workshops, tidings, clock, townVisit, caravan, npcEvents,
    places: c.ext.places, journey: c.ext.journey, fieldStories:c.ext.fieldStories, heard:c.ext.heard,
    acquaintances:c.ext.acquaintances, partyMembers:c.ext.partyMembers,
  });
  if (!c.ext.journey) delete extensions.journey;
  const result = await save(
    row,
    saga,
    extensions,
    c.items,
    signal,
    a ? project(b, c) : null,
    { before: saved?.content, value: b }, life,
    JSON.stringify(c.sheets) !== JSON.stringify(saga.characterSheets || {}) ? c.sheets : undefined,
  );
  if (c.ext.journey) return roadView(c, b);
  return counter
    ? { visitors: visitActors(b, c, { city: area, shop: counter }), region: area, rev: b.rev, spoken }
    : { scene: result, ...destinations(c) };
}
async function save(
  row: Row,
  saga: NonNullable<Row["saga"]>,
  extensions: unknown,
  bag: BagItem[],
  signal: AbortSignal,
  result: DistrictView | null,
  secret: { before?: string; value: Book },
  life:LifeLog,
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
            saga: { select: { id: true, updatedAt: true, characterSheets: true, causality:true, relations:true } },
            states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true, narrative:true } },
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
          JSON.stringify(live.saga.causality) !== JSON.stringify(saga.causality) ||
          JSON.stringify(live.saga.relations) !== JSON.stringify(saga.relations) ||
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
        if (paidSheets || life.prose.length)
          await tx.gameSaga.update({
            where: { id: saga.id },
            data: {
              ...(paidSheets ? {characterSheets:paidSheets as never} : {}),
              ...(life.prose.length ? {causality:writeEnvelope(saga.causality,envelopeSeeds(saga.causality),life.ledger) as never,relations:life.relations as never} : {}),
            },
          });
        const check = await tx.gameSession.updateMany({
          where: { id: row.id, currentRound: row.currentRound },
          data: { extensions: extensions as never },
        });
        const state = await tx.gameState.updateMany({
          where: { id: row.states[0].id, sessionId: row.id },
          data: { items: bag as never, ...(life.prose.length ? {
            narrative:[row.states[0].narrative,...life.prose].filter(Boolean).join("\n\n"),
          } : {}) },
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
    if (e instanceof ForbiddenRouteError) {
      return NextResponse.json({ error: e.message }, { status: 403 });
    }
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
