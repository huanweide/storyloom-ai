import { destinationOf, checkSearch, chooseParty, readTrip, type IntelTrip } from "./dungeon-trail";
export type Intel = {
  /** 走现场交易的说法。这里只保留听到的版本，不放见证或原件编号。 */
  thread?: string;
  id: string;
  claim: string;
  about: string;
  source: string;
  destination: string;
  verdict: "unverified" | "confirmed" | "false" | "trap";
  used?: string;
  trip?: IntelTrip;
  value: number;
  channel?: "枕边";
  pending?: boolean;
  due?: number;
  income?: number;
  shared?: string[];
};
const clean = (s: unknown, n = 36) => (typeof s === "string" ? s.trim().slice(0, n) : "");
export const matchWords=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\p{C}\s]/gu,"");
const identity=matchWords;
// 席间转述和模型摘句都走这里。整条、其中一句或加了引语的复述不能再挂旧簿兑现。
function fromThread(book:Intel[],line:string){
  const text=identity(line);
  return text.length>=4&&book.some(row=>{
    if(!row.thread)return false;
    const known=identity(row.claim);
    return known.includes(text)||(known.length>=4&&text.includes(known));
  });
}
export function readIntel(raw: unknown): Intel[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-120)
    .filter((x) => x && clean(x.claim) && clean(x.id, 90))
    .map((x) => ({
      id: clean(x.id, 90),
      ...(/^w[1-9]\d{0,15}$/.test(x.thread) ? {thread:x.thread} : {}),
      claim: clean(x.claim, 220),
      about: clean(x.about),
      source: clean(x.source),
      destination: clean(x.destination),
      verdict: ["confirmed", "false", "trap"].includes(x.verdict) ? x.verdict : "unverified",
      used: clean(x.used),
      ...(x.channel === "枕边" ? { channel: "枕边" as const } : {}),
      ...(x.pending === true ? { pending: true } : {}),
      value: Math.max(1, Math.min(300, Number(x.value) || 10)),
      trip: readTrip(x.trip),
      income: Math.max(0, Math.min(100, Number(x.income) || 0)),
      due: Number(x.due) || 0,
      shared: Array.isArray(x.shared) ? x.shared.filter((n: unknown) => typeof n === "string").slice(-40) : [],
    }));
}
export function noteIntel(
  book: Intel[],
  data: { claim: string; source: string; about?: string; destination?: string; value?: number; thread?: string; channel?: Intel["channel"] },
) {
  const claim = clean(data.claim, 220);
  if (!claim || (data.thread ? book.some(x=>x.thread===data.thread) :
      identity(claim).length<4||fromThread(book,claim)||book.some(x=>identity(x.claim)===identity(claim))))return book;
  const about = clean(data.about);
  const destination = data.thread ? "" : destinationOf({ claim, about, destination: clean(data.destination) }, []);
  const item: Intel = {
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
    claim,
    source: clean(data.source),
    ...(data.channel ? {channel:data.channel} : {}),
    ...(data.thread?{thread:data.thread}:{}),
    about,
    destination,
    verdict: "unverified",
    value: Math.min(300, Math.max(5, Math.floor(data.value || 30))),
  };
  const result = [...book, item];
  if (result.length > 120)
    result.splice(
      Math.max(
        0,
        result.findIndex((x) => x.used && !x.income),
      ),
      1,
    );
  return result;
}
export function disclose(book: Intel[], line: string, who: string) {
  const text = identity(line);
  return book.map((x) => {
    if (x.thread || !who || x.source === who || x.used || x.shared?.includes(who) || !text.includes(identity(x.claim)))
      return x;
    return { ...x, value: Math.max(1, Math.floor(x.value * 0.75)), shared: [...(x.shared || []), who].slice(-40) };
  });
}
export function harvest(book: Intel[], text: string, source: string, known: string[], people: string[], channel?: Intel["channel"]) {
  for (const claim of text
    .split(/[。！？\n]/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 8 &&
        /听说|传闻|听闻|秘密|藏在|暗中|据说|密信|私会|有人说|线索|行踪|把柄|丑闻|密道|据传|目睹|亲眼|埋在|密谋|暗号/.test(
          s,
        ),
    )
    .slice(0, 3)) {
    const about = people.find((n) => n !== source && claim.includes(n)) || "";
    book = noteIntel(book, {
      claim,
      source,
      about,
      destination: destinationOf({ claim, about }, known),
      value: about ? 45 : 25,
      channel,
    });
  }
  return book;
}
// 自己记下的猜想须有独立来源，原地查证仍可进行。
export function intelDestination(item: Intel) {
  if (item.thread || (item.source === "自述" && item.verdict !== "confirmed")) return "";
  return item.destination;
}

export function intelAction(
  raw: Intel[],
  id: string,
  op: string,
  ctx: {
    session: string;
    party: string[];
    available: string[];
    current: string;
    round: number;
    verdict?: Intel["verdict"];
    day?: number;
    result?: string;
  },
) {
  const book = readIntel(raw),
    item = book.find((x) => x.id === id);
  if (!item) throw Error("消息不存在");
  if (item.thread || (!item.used&&!item.trip&&fromThread(book,item.claim))) throw Error("这桩买卖得找当事人面谈。");
  let destination = "",
    money = 0;
  const day = ctx.day || 1;
  if (op === "collect") {
    if (!item.income || day < Number(item.due)) throw Error("还未到收款日");
    money = item.income;
    item.due = day + 3;
  } else if (op === "depart" || op === "search") {
    if (item.verdict !== "unverified" || !item.destination) throw Error("缺少确切地点或已经查过");
    if (op === "depart") {
      if (item.destination !== ctx.current && !book.some(clue => intelDestination(clue) === item.destination)) {
        throw Error("无此去路，须先打听");
      }
      const party = chooseParty(ctx.party, ctx.available);
      if (!party) throw Error("同行人不能出发");
      destination = item.destination;
      item.trip = { party, session: ctx.session, origin: ctx.current, destination };
    } else {
      const why = checkSearch(item.trip, ctx.session, ctx.current, ctx.available);
      if (why || item.trip?.destination !== item.destination) throw Error(why || "请先赶到现场");
      if (!ctx.verdict || ctx.verdict === "unverified") throw Error("查证尚无结果");
      item.verdict = ctx.verdict;
    }
  } else {
    if (item.used || ["false", "trap"].includes(item.verdict)) throw Error("这条消息已经失去交易价值");
    const price = item.verdict === "confirmed" ? item.value * 3 : item.value;
    if (op === "sell") {
      if (item.source === "自述" && item.verdict !== "confirmed") throw Error("自述需要先查证或交涉");
      money = price;
      item.used = "已售";
    } else if (op === "exchange") item.used = "已交换";
    else if (op === "leverage") {
      item.used = ctx.result || "遭拒";
      if (ctx.result === "封口") money = price * 2;
      if (ctx.result === "供养") {
        money = Math.ceil(price / 2);
        item.income = Math.min(100, money);
        item.due = day + 3;
      }
    } else throw Error("无此操作");
  }
  return { book, destination, money, item };
}

export type IntelCircle = "public" | "rumor" | "inner" | "secret";
export const INTEL_CIRCLE_LABEL: Readonly<Record<IntelCircle, string>> = {
  public: "街谈",
  rumor: "传闻",
  inner: "圈内",
  secret: "绝密",
};

export interface MergedIntelItem {
  id: string;
  claim: string;
  source: string;
  destination: string;
  circle: IntelCircle;
  circleLabel: string;
  origin: "intel" | "tidings" | "item_rumor" | "world_event";
  verdict: Intel["verdict"] | "rumor" | "aftermath";
}

/**
 * 统一融合情报库（worldIntel）+ 传闻流（tidings）+ 器物传闻（itemRumors）+ 月度奇遇（仅玩家已知）。
 * 严守信息隔离：非玩家已知绝不入簿。
 */
export function mergeIntelligenceFeed(input: {
  playerName: string;
  worldIntel?: readonly Intel[];
  tidings?: { records?: readonly { key: string; event?: string; actor: string; voice: string; claim: string; place: string; edges?: readonly { from: string; to: string; voice: string; said: string }[] }[] };
  itemRumors?: readonly { name: string; saidBy: readonly string[]; details: readonly string[]; stage: "whisper" | "established" }[];
  autoEvents?: readonly { id: string; title: string; place: string; rumorLine: string; kind: string; status: string; knownByPlayer: boolean; aftermath?: { summary: string } }[];
}): MergedIntelItem[] {
  const out: MergedIntelItem[] = [];
  const seen = new Set<string>();
  const push = (row: MergedIntelItem) => {
    const key = identity(row.claim);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(row);
  };

  // 1) 听雨楼情报库（worldIntel）
  for (const x of input.worldIntel || []) {
    if (!x || !x.claim) continue;
    const circle: IntelCircle = x.verdict === "confirmed" ? "inner" : x.thread ? "rumor" : x.destination ? "public" : "rumor";
    push({
      id: `intel:${x.id}`,
      claim: x.claim,
      source: x.source || "听雨楼",
      destination: x.destination || "",
      circle,
      circleLabel: INTEL_CIRCLE_LABEL[circle],
      origin: "intel",
      verdict: x.verdict,
    });
  }

  // 2) 传闻流（tidings）：仅收录玩家亲口或经人转述听见的条目
  for (const r of input.tidings?.records || []) {
    if (!r) continue;
    const edge = (r.edges || []).find((e) => e.to === input.playerName);
    const mine = r.actor === input.playerName;
    if ((!mine && !edge) || r.event?.startsWith("question:")) continue;
    const claim = mine ? r.claim : edge!.said;
    const circle: IntelCircle = edge ? "rumor" : "inner";
    push({
      id: `tidings:${r.key}`,
      claim,
      source: mine ? "亲见" : edge!.voice || r.voice,
      destination: r.place || "",
      circle,
      circleLabel: INTEL_CIRCLE_LABEL[circle],
      origin: "tidings",
      verdict: "rumor",
    });
  }

  // 3) 器物传闻（itemRumors）
  for (const ir of input.itemRumors || []) {
    if (!ir || !ir.name) continue;
    const detail = ir.details[0] ? `${ir.name}：${ir.details[0]}` : `坊间流传「${ir.name}」的下落`;
    const circle: IntelCircle = ir.stage === "established" ? "inner" : "rumor";
    push({
      id: `ir:${ir.name}`,
      claim: detail,
      source: ir.saidBy[0] || "坊间",
      destination: "",
      circle,
      circleLabel: INTEL_CIRCLE_LABEL[circle],
      origin: "item_rumor",
      verdict: ir.stage === "established" ? "confirmed" : "rumor",
    });
  }

  // 4) 月度奇遇/秘境（严禁泄露玩家未知情事件）
  for (const ev of input.autoEvents || []) {
    if (!ev || !ev.knownByPlayer) continue;
    const circle: IntelCircle = ev.kind === "simple_secret" ? "secret" : ev.kind === "contested_realm" ? "inner" : "public";
    const text = ev.status === "aftermath" && ev.aftermath?.summary
      ? `${ev.title} · ${ev.aftermath.summary}`
      : `${ev.title} · ${ev.rumorLine}`;
    push({
      id: `wae:${ev.id}`,
      claim: text,
      source: ev.status === "aftermath" ? "余波传闻" : "打听所得",
      destination: ev.place,
      circle,
      circleLabel: INTEL_CIRCLE_LABEL[circle],
      origin: "world_event",
      verdict: ev.status === "aftermath" ? "aftermath" : "unverified",
    });
  }

  return out;
}
