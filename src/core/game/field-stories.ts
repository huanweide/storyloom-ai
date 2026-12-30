import { z } from "zod";
import { clockIndex, normalizeClock } from "./world-clock";
import { markDead } from "./character-admission";
import { appendEvent } from "./world-memory";
import { estimateTravel } from "./travel";
import { buildPlaceTree } from "./place-tree";
import { requiredJourneyLegs } from "./scene-coherence";
import type { GameExtensions } from "./session-extensions";
import type { GameItem } from "./types";
import type { BattleRecord } from "./battle-types";

export const words = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>\u0000-\u0008]+$/);
export const personName = words(20).refine(n => !(n in Object.prototype) && !/[\n|]/.test(n));
export const mention = z.object({
  name: personName, from: personName, quote: words(240), relation: words(80).optional(),
  skill: words(64).optional(), item: words(48).optional(),
});
const lead = mention.extend({ heardBy: z.array(personName), at: z.number(), story: z.string() });
const order = z.object({
  who: personName, to: words(24), purpose: words(140), due: z.number(), from: words(24),
  story: z.string(), start: z.number(),
});
const thread = z.object({
  id: words(80), title: words(64), hook: z.string(), focus: personName,
  place: words(40), cast: z.array(personName), updated: z.number(),
  allies: z.array(personName), enemies: z.array(personName),
  mortal: z.array(personName).optional(),
  follow: z.string(), ongoing: z.boolean(), history: z.array(z.string()), closed: z.boolean(),
});
const stories = z.object({
  leads: z.array(lead), threads: z.array(thread), orders: z.array(order),
  people: z.array(z.object({ name: personName, id: words(64), goal: z.string().max(140), memories: z.array(z.string()) })),
  receipts: z.array(z.object({
    ref: words(100), story: words(80), line: words(320), who: z.array(personName), helped: z.array(personName),
  })),
  critical: z.array(z.object({name:personName, due:z.number(), story:words(80), place:words(40)})),
  motifs: z.array(words(80)).max(24).optional(),
});
export type FieldStories = z.infer<typeof stories>;
export type Thread = FieldStories["threads"][number];
export type Cards = Record<string, Record<string, any>>;
export type LifeWorld = { ext: GameExtensions; sheets: Cards; me: string; items: GameItem[]; round: number };
export function readFieldStories(value: unknown) {
  return stories.safeParse(value).data;
}
export function storiesOf(ext: GameExtensions): FieldStories {
  return ext.fieldStories ??= { leads: [], threads: [], people: [], orders: [], receipts: [], critical: [] };
}
export function alive(card: Cards[string] | undefined) {
  return !!card && !card.dead && card.alive !== false && !card.relationState?.dead;
}
export const locationOf = (card?: Cards[string]) => String(card?.status?.location || card?.location || card?.place || "");
export function present(w: LifeWorld, name: string, place: string) {
  const card = w.sheets[name];
  return alive(card) && !card.relationState?.imprisoned && locationOf(card) === place &&
    !w.ext.fieldStories?.orders.some(o => o.who === name);
}
export function rememberPerson(state: FieldStories, name: string, line: string) {
  const person = state.people.find(p => p.name === name);
  if (person && person.memories.at(-1) !== line) person.memories = [...person.memories, line].slice(-16);
}
export function recordMotif(state: FieldStories, motifKey?: string) {
  const clean = String(motifKey || "").trim().slice(0, 80);
  if (!clean) return;
  const list = (state.motifs || []).filter((m) => m !== clean);
  state.motifs = [...list, clean].slice(-12);
}
/**
 * 找出所有活着、非玩家、非在途/囚禁、且已相识的常驻故人，
 * 供后续新的随机剧情自然返场，或继续聊天/喝酒/会见新生势力。
 */
export function returningCandidates(w: LifeWorld, place: string) {
  const state = w.ext.fieldStories;
  if (!state) return [];
  const activeFightCast = new Set(
    state.threads.filter((t) => !t.closed && t.enemies.length > 0).flatMap((t) => t.cast),
  );
  return state.people.flatMap((p) => {
    const card = w.sheets[p.name];
    if (!alive(card) || p.name === w.me || card.relationState?.imprisoned) return [];
    if (state.orders.some((o) => o.who === p.name) || state.critical.some((c) => c.name === p.name)) return [];
    if (activeFightCast.has(p.name)) return [];
    const at = locationOf(card);
    const skill = Array.isArray(card.abilities) ? String(card.abilities[0] || "") : "";
    const item = w.items.find((i) => i.owner === p.name && i.quantity > 0)?.name || "";
    return [{
      name: p.name,
      role: String(card.role || "旧友"),
      place: at || undefined,
      inPlace: at === place,
      lastMemory: p.memories.at(-1),
      ...(skill ? { skill } : {}),
      ...(item ? { item } : {}),
    }];
  });
}
export function sendPerson(w: LifeWorld, story: Thread, who: string, to: string, purpose: string) {
  const state = storiesOf(w.ext);
  const from = locationOf(w.sheets[who]);
  if (!from || from === to || !story.cast.includes(who) || who === w.me || !present(w,who,from) ||
      w.ext.partyMembers?.includes(who) || state.critical.some(x => x.name === who)) throw Error("此人此刻无法动身。");
  const places = w.ext.places;
  const tree = buildPlaceTree([...(places?.known ?? []), from, to], places?.parents);
  const start = clockIndex(normalizeClock(w.ext.clock));
  const due = start + Math.max(1, requiredJourneyLegs(estimateTravel(tree,from,to)));
  state.orders.push({ who, from, to, purpose, start, due, story: story.id });
  const card = w.sheets[who];
  card.location = "途中";
  card.status = { ...card.status, location: card.location };
  rememberPerson(state, who, purpose);
}

function rememberConsequence(w: LifeWorld, story: Thread, name: string, place: string, line: string, ref: string) {
  const state = storiesOf(w.ext);
  const witnessed = w.ext.places?.current === place && !w.ext.journey;
  const witnesses=story.cast.filter(n=>n!==name && present(w,n,place));
  const knownBy=[name,...witnesses,...(witnessed?[w.me]:[])];
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, { line, knownBy, who: [name], kind: "witness",
    turnId: null, source: "autonomy", round: w.round, weight: "notable" });
  for (const observer of [name,...witnesses]) rememberPerson(state,observer,line);
  if (witnessed) state.receipts.push({ story:story.id, ref, line, who:[name], helped:[] });
}

// 统一按世界时段兑现模型先前选择的行动。时钟没有前进，反复读档也不会再次执行。
export function advanceFieldStories(w: LifeWorld) {
  const state = w.ext.fieldStories;
  if (!state || (w.ext.battleMemory?.current && !w.ext.battleMemory.current.result)) return false;
  const now = clockIndex(normalizeClock(w.ext.clock));
  let changed = false;
  state.critical = state.critical.filter(crisis => {
    const person = w.sheets[crisis.name];
    if (!alive(person)) { changed = true; return false; }
    if (crisis.due > now) return true;
    const place=locationOf(person)||crisis.place;
    changed = true;
    Object.assign(person,markDead(person,w.round));
    person.alive = false;
    person.relationState = { ...person.relationState, dead:true };
    person.status = { ...person.status, location:place, health:"已故" };
    w.ext.partyMembers = w.ext.partyMembers?.filter(n => n !== crisis.name);
    for (const item of w.items) {
      if (item.owner !== crisis.name || item.quantity <= 0 || !("fieldItemId" in item)) continue;
      Object.assign(item,{owner:"场景",place,equipped:false,from:crisis.name});
    }
    const story = state.threads.find(t => t.id === crisis.story);
    if (story) rememberConsequence(w,story,crisis.name,place,
      crisis.name + "在" + place + "因重伤未能获救，已经离世。", "death:" + crisis.name + ":" + now);
    return false;
  });
  state.orders = state.orders.filter(o => {
    const card = w.sheets[o.who];
    if (!alive(card) || card.relationState?.imprisoned || locationOf(card) !== "途中") {
      changed = true;
      return false;
    }
    if (o.due > now) return true;
    card.location = o.to;
    card.status = { ...card.status, location: o.to };
    const story = state.threads.find(t=>t.id===o.story);
    if (story) {
      story.updated = now;
      rememberConsequence(w,story,o.who,o.to,o.who + "抵达" + o.to + "。", "travel:" + o.who + ":" + o.start);
    }
    changed = true;
    return false;
  });
  return changed;
}

export function cooperationAt(w: LifeWorld, place: string) {
  const state = w.ext.fieldStories;
  if (!state || w.ext.journey || w.ext.places?.current !== place) return;
  const able = (name:string) => present(w, name, place) && !state.critical.some(x=>x.name===name);
  const thread = [...state.threads].reverse().find(t => !t.closed && t.place === place &&
    t.allies.some(able) && t.enemies.some(able));
  if (!thread) return;
  return {id:"join:"+thread.id, allies:thread.allies.filter(able), enemies:thread.enemies.filter(able)};
}

type BattleWitness = {me:string;ext:Pick<GameExtensions,"fieldStories"|"clock">};
export function recordJointBattle(w:BattleWitness, siteId:string, battle:BattleRecord) {
  const state = w.ext.fieldStories;
  const thread = state?.threads.find(t=>"join:"+t.id===siteId);
  if (!state || !thread || !thread.enemies.length || !battle.result || battle.status !== "finished") return;
  const fought = thread.allies.filter(n=>battle.left.includes(n));
  const enemies = thread.enemies.filter(n=>battle.right.includes(n));
  const names = [...fought,...enemies];
  const helped = battle.outcome==="left" ? fought : [];
  const line = w.me + "与" + fought.join("、") + "在" + thread.place + "并肩迎战" +
    enemies.join("、") + "。" + battle.result;
  state.receipts.push({story:thread.id,ref:"battle:"+battle.id,line:line.slice(0,320),who:names,helped});
  const now=clockIndex(normalizeClock(w.ext.clock));
  for (const name of names) {
    rememberPerson(state,name,line);
    if (thread.mortal?.includes(name) && battle.hp?.[name] === 0 && state.people.some(p=>p.name===name) && !state.critical.some(x=>x.name===name)) {
      state.critical.push({name,story:thread.id,due:now+1,place:thread.place});
    }
  }
  thread.updated=now;
  thread.mortal=[];
  thread.enemies=[];
  thread.allies=[];
}
