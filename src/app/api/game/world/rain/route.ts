import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { worldView, worldStep, inference } from "@/core/game/rain-world";
import { rainView, type RainState } from "@/core/game/rain-house";
import { drawVisitor } from "@/core/game/rain-visitors";
import { streetAlive } from "@/core/game/town-residents";
import { hatredOf } from "@/core/game/world-hatred";
import { mergeIntelligenceFeed } from "@/core/game/world-intelligence";
import { buildUnifiedGrudgeLedger } from "@/core/game/unified-grudge";
import { normalizeWorldAutoState } from "@/core/game/world-auto-events";
import { createHash } from "node:crypto";

type Row = Record<string, any>;
const select = {
  id: true,
  currentRound: true,
  extensions: true,
  sagaId: true,
  saga: { select: { playAsName: true, characterSheets: true, relations: true } },
} as const;
const revision = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
class Conflict extends Error {}
async function load(id: string) {
  const row = await prisma.gameSession.findUnique({ where: { id }, select });
  if (!row?.sagaId || !row.saga) throw Error("找不到本章");
  const s: RainState = {
    session: id,
    round: row.currentRound,
    me: row.saga.playAsName?.trim() || "主角",
    ext: parseExtensions(row.extensions),
    sheets: (row.saga.characterSheets || {}) as Row,
    relations: (row.saga.relations || {}) as Row,
  };
  return { s, rev: revision(row), sagaId: row.sagaId };
}
function send(s: RainState, rev: string, message = "") {
  const data = worldView(s);
  const picks = [...data.performers.map((x) => x.name), ...data.live.guests.map((x) => x.name), data.seat?.name].filter(
    (x): x is string => !!x,
  );
  const portraits = Object.fromEntries(
    picks.map((name) => [
      name,
      s.sheets[name]?.avatarVersion
        ? "custom"
        : /^\/weaver\/ward\/city\/(female|male)-[0-5]\.webp$/.test(s.sheets[name]?.portrait)
          ? s.sheets[name].portrait
          : "",
    ]),
  );
  const intelFeed = mergeIntelligenceFeed({
    playerName: s.me,
    worldIntel: s.ext.worldIntel,
    tidings: s.ext.tidings,
    itemRumors: s.ext.itemRumors,
    autoEvents: normalizeWorldAutoState(s.ext.worldAutoEvents).events,
  });
  const grudgeLedger = buildUnifiedGrudgeLedger({
    playerName: s.me,
    promises: s.ext.promises,
    events: s.ext.npcEvents,
    socialLog: s.ext.socialLog,
    links: s.ext.links,
    hatredRows: data.people,
    plots: s.ext.plots,
  });
  return NextResponse.json(
    { ...data, intelFeed, grudgeLedger, portraits, rev, message },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function GET(req: Request) {
  try {
    const { s, rev } = await load(new URL(req.url).searchParams.get("sessionId") || "");
    return send(s, rev);
  } catch {
    return NextResponse.json({ error: "无法读取本章记录" }, { status: 404 });
  }
}
async function narrate(s: RainState, b: Row) {
  const task = inference(s, b);
  if (!task) return {};
  let visitor: Row | undefined;
  let generate: ((ai: Row) => Row) | undefined;
  if (b.op === "host") {
    const v = rainView(s);
    if (!v.member || v.seat || !s.ext.brothel?.entered) throw Error("请先挂牌并散席");
    const known = Object.values(s.sheets).filter(
      (x) =>
        x?.rain?.visits &&
        streetAlive(x) &&
        Number(x.age) >= 18 &&
        x.name !== s.me &&
        x.streetSlot !== -2 &&
        !s.ext.partyMembers?.includes(x.name) &&
        hatredOf(x) < 65,
    );
    if (known.length && Math.random() < 0.22) return { visitor: known[Math.floor(Math.random() * known.length)] };
    const rolls = Array.from({ length: 48 }, () => Math.random());
    generate = (ai) => {
      let i = 0;
      return drawVisitor(
        { ...s.sheets, [s.me]: true },
        v.charm,
        ["粗使", "清倌", "红倌", "头牌", "花魁", "掌事", "楼主"].indexOf(v.rank),
        () => rolls[i++],
        ai,
      );
    };
    visitor = generate({});
    Object.assign(task.context, {
      facts: {
        name: visitor.name,
        gender: visitor.gender,
        age: visitor.age,
        realm: visitor.realm,
        wealth: visitor.rain.wealth,
        eccentric: visitor.rain.eccentric,
        preference: visitor.rain.preference,
      },
    });
  }
  try {
    const raw = await completeText(task.system, JSON.stringify(task.context), {
      json: true,
      maxTokens: 500,
      temperature: 0.83,
    });
    const ai = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (!ai || Array.isArray(ai) || typeof ai !== "object") throw Error();
    if (generate) return { visitor: generate(ai) };
    const result: Row = {};
    for (const key of [
      "clue",
      "about",
      "destination",
      "reply",
      "result",
      "topic",
      "verdict",
      "reason",
      "nextWant",
      "requested",
    ])
      if (typeof ai[key] === "string") result[key] = ai[key].slice(0, 420);
    if (typeof ai.delta === "number") result.delta = ai.delta;
    for (const key of ["consent", "forgive", "fulfilled"]) if (typeof ai[key] === "boolean") result[key] = ai[key];
    return result;
  } catch {
    if (visitor) return { visitor, fallback: true };
    if (["talk", "move", "attend", "cadence", "hall_note"].includes(b.op) || b.op === "invite")
      return { fallback: true };
    throw Error("模型暂时未能裁定，这次操作未结算。");
  }
}
export async function POST(req: Request) {
  let writing = false;
  try {
    const body = await req.json();
    const b = {
      op: String(body.op || ""),
      lead: String(body.lead || "").slice(0, 16),
      tempo: String(body.tempo || "").slice(0, 12),
      id: String(body.id || "").slice(0, 90),
      choice: String(body.choice || "").slice(0, 32),
      name: String(body.name || "").slice(0, 50),
      place: String(body.place || "").slice(0, 40),
      text: String(body.text || "")
        .trim()
        .slice(0, 300),
      party: Array.isArray(body.party) ? body.party.slice(0, 5) : [],
    };
    const id = String(body.sessionId || "");
    const { s, rev, sagaId } = await load(id);
    if (rev !== body.rev) throw new Conflict();
    const ai: Row = await narrate(s, b);
    const msg = worldStep(s, b, ai);
    const message = msg + (ai.fallback ? " · 模型未响应，采用本地规则" : "");
    writing = true;
    const next = await stateWriter.exclusive("session:" + id, () =>
      stateWriter.exclusive("saga:" + sagaId, () =>
        prisma.$transaction(async (tx) => {
          const now = await tx.gameSession.findUnique({ where: { id }, select });
          if (!now || revision(now) !== rev) throw new Conflict();
          const extensions = mergeExtensions(now.extensions, s.ext);
          if (revision(now.saga?.characterSheets) !== revision(s.sheets))
            await tx.gameSaga.update({
              where: { id: sagaId },
              data: { characterSheets: s.sheets },
              select: { id: true },
            });
          return tx.gameSession.update({ where: { id }, data: { extensions: extensions as Row }, select });
        }),
      ),
    );
    return send({ ...s, ext: parseExtensions(next.extensions) }, revision(next), message);
  } catch (e) {
    const conflict = e instanceof Conflict;
    return NextResponse.json(
      {
        error: conflict
          ? "世界已变化，请刷新后再试"
          : writing
            ? "暂未写入，请刷新核对"
            : e instanceof Error
              ? e.message
              : "操作未完成",
      },
      { status: conflict ? 409 : writing ? 500 : 400 },
    );
  }
}
