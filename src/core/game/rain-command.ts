import { applyRelationDelta } from "./relation-state";
import { relationFor, type RainState } from "./rain-house";
import { now, post, treasury } from "./rain-books";
import type { Cabinet } from "./rain-intel";
import { courtKey, courtView, present, TOWER_OWNER } from "./rain-inner";
import { readIntel, noteIntel } from "./world-intelligence";
import type { Office } from "./rain-office";
import { spend } from "./rain-service";
import { normalizeTradeContracts } from "./world-status";

export const facilities = {
  暗牢: { keeper: "林照雪", fee: 72 },
  机关坊: { keeper: "裴砚", fee: 80 },
  藏经阁: { keeper: "沈照微", fee: 96 },
  暗拍阁: { keeper: "裴砚", fee: 120 },
  暗桩堂: { keeper: "燕拾", fee: 60 },
  药庐: { keeper: "温芷", fee: 64 },
  密室: { keeper: "沈照微", fee: 88 },
};
export type Facility = keyof typeof facilities;
export const factions = ["对家楼", "地方帮派", "宗门分舵", "官府暗线", "青楼分楼"];
export const methods = ["盟约", "联姻", "经济控制", "收编", "政变", "暗杀", "继承", "共同外敌"];
export const seals = ["无印", "灰印", "雨纹印", "黑骨印", "楼主印"] as const;
type Voice = { name: string; stance: string; line: string };
type Meeting = {
  topic: string;
  voices: Voice[];
  allies: string[];
  status: "待议" | "搁置" | "半决" | "通过" | "架空";
};
export type Setup = {
  disguise?: string;
  inside?: string;
  route?: string;
  alibi?: string;
  tool?: string;
  escort?: string;
};
export type Captive = {
  name: string;
  source: string;
  place: string;
  mood: string;
  temperament: string;
  former?: string;
  testimony?: string;
  cooperation: number;
  exit?: string;
  produced?: number;
  last?: string;
  clothing?: string;
  wound?: string;
};
export type CommandBook = {
  rank?: number;
  favor: number;
  heat: number;
  clean?: boolean;
  resolved?: boolean;
  buildings: Facility[];
  project?: { site: Facility; due: number; stalled?: boolean };
  meeting?: Meeting;
  mandate?: string;
  pending?: { name: string; via: string; patron: string };
  holdings: { name: string; via: string; settlement: string }[];
  terms: string[];
  openLoops: string[];
  leverage: { id: string; title: string; claim: string; about: string }[];
  setups: Record<string, Setup>;
  captives: Captive[];
  spies: { target: string; area: string; due: number; kind: string; agent: string }[];
  cells: { area: string; agent: string; state: string }[];
  clues: Record<string, { falsehood: boolean; claim: string }>;
  bonds: Record<string, { preference: string; last: string; when: number; promise?: string }>;
  supplies?: number;
  lesson?: string;
  notice?: string;
  counter?: number;
  pass?: string;
};
export function emptyBook(): CommandBook {
  return {
    favor: 0,
    heat: 0,
    buildings: [],
    holdings: [],
    terms: [],
    openLoops: [],
    leverage: [],
    setups: {},
    captives: [],
    spies: [],
    cells: [],
    clues: {},
    bonds: {},
  };
}
export type Context = { s: RainState; state: Cabinet; office: Office; h: CommandBook; id: string; text: string };
export type Reply = { line: string; seen?: string[] };
export const rankOf = (state: Cabinet) => state.hq?.rank ?? (state.audience ? 2 : state.office?.warrant ? 1 : 0);
export function requireRank(state: Cabinet, rank = 2) {
  if (rankOf(state) < rank || (rank >= 2 && !state.audience))
    throw Error("门童拦住了你。“请出示" + seals[rank] + "。”");
}
export function link(h: CommandBook, line: string) {
  h.openLoops = [line, ...h.openLoops.filter((x) => x !== line)].slice(0, 12);
}
export function bind(s: RainState, h: CommandBook, withNpc: string, terms: string) {
  h.terms = [terms, ...h.terms.filter((x) => x !== terms)].slice(0, 16);
  s.ext.tradeContracts = normalizeTradeContracts([
    ...(s.ext.tradeContracts || []),
    {
      id: "rain-" + s.session + "-" + now(s) + "-" + (h.counter = (h.counter || 0) + 1),
      withNpc,
      terms,
      round: s.round,
      status: "active",
      owedBy: "npc",
    },
  ]);
}
export function trust(s: RainState, name: string, delta: number, why: string) {
  const person = s.sheets[name];
  if (person)
    person.relationState = applyRelationDelta(
      relationFor(s, name),
      { trust: delta, affection: Math.sign(delta) },
      why,
    ).next;
}
export function source(
  s: RainState,
  h: CommandBook,
  channel: string,
  claim: string,
  about: string,
  falsehood = false,
) {
  const before = readIntel(s.ext.worldIntel);
  const after = noteIntel(before, { source: channel, claim, about, value: 32 });
  if (after === before) return;
  s.ext.worldIntel = after;
  const row = after.at(-1)!;
  h.clues[row.id] = { claim: row.claim, falsehood };
  for (const id of Object.keys(h.clues)) if (!after.some((r) => r.id === id)) delete h.clues[id];
}
export function officer(s: RainState, label: string) {
  const key = courtKey(s, label);
  if (!courtView(s).some((c) => c.name === key)) throw Error(key + "不在内室。");
  return key;
}
export function officerIn(s: RainState, text: string) {
  return courtView(s).find((c) => text.includes(c.name) || text.includes(c.label));
}
export function useLeverage(h: CommandBook, id: string) {
  const index = id ? h.leverage.findIndex((l) => l.id === id) : 0;
  if (index < 0 || !h.leverage[index]) throw Error("先把确证封成把柄。");
  return h.leverage.splice(index, 1)[0];
}
export const siteIn = (text: string) => (Object.keys(facilities) as Facility[]).find((k) => text.includes(k));
const replies: Record<string, [string, string]> = {
  shenzhaowei: ["掌局", "先说谁来担这笔账。空头人情，我不替你押。"],
  lin: ["守楼", "后门的两班人不能撤。人手不够，我带刀先去。"],
  pei: ["核账", "先把印样和支出对一遍。上回那张假票，还欠我一个交代。"],
  wen: ["护人", "折损几人，药要从哪儿来？先留一份退路。"],
  yan: ["探路", "西巷有生面孔。你们再吵两句，我能听清他替谁跑腿。"],
};
function debate(s: RainState, h: CommandBook, topic: string): Meeting {
  const voices = courtView(s).map((p) => {
    const [stance, words] = replies[p.art];
    const wary = relationFor(s, p.name).axes.trust < 0 || s.sheets[p.name].enmity?.level >= 35;
    const site = siteIn(topic);
    const line = wary
      ? "上一次你还欠着我，这回别把我的人算进去。"
      : site && facilities[site].keeper === p.label
        ? site + "交给我。要动工，先留足 " + facilities[site].fee + " 库银。"
        : p.art === "pei" && h.heat > 1
          ? "官差已经看过账了，再支一笔，谁去解释？"
          : words;
    return { name: p.name, stance: wary ? "存疑" : stance, line };
  });
  return { topic, voices, allies: [], status: "待议" };
}
function promote(c: Context): Reply {
  const { s, state, h, office, text } = c;
  if (!state.audience) throw Error("先呈上对牌。");
  const host = officer(s, TOWER_OWNER);
  const before = rankOf(state);
  const next = seals.findIndex((x) => text.includes(x));
  if (next !== before + 1 || next < 2 || office.debt || h.heat >= 5)
    throw Error(host+"合上印匣。“先把手上的旧事了结。”");
  if (next === 2 && !h.resolved && !h.clean) throw Error("拿一件办妥的案子来。");
  if (next === 3 && (!office.mentor || !h.terms.length || relationFor(s, host).axes.trust < 0))
    throw Error(host+"侧过身。“先同我过招，再拿一份议定的契书来。”");
  if (next === 4 && (!h.holdings.length || !h.buildings.length || h.openLoops.some((x) => x.includes("旧部"))))
    throw Error("新堂未立，或旧部还没安顿妥。");
  h.rank = next;
  return { line: host+"把" + seals[next] + "交到你手里。", seen: [host] };
}
export function council(c: Context): Reply {
  const { s, h, state, office, text, id } = c;
  if (/请授|晋印|升印/.test(text)) return promote(c);
  requireRank(state);
  if (/^(开工|复工)/.test(text)) {
    const site = siteIn(text);
    if (!site || h.buildings.includes(site)) throw Error("没有这份待建的图。");
    const { keeper, fee } = facilities[site];
    const who = officer(s, keeper);
    if (h.project?.stalled && h.project.site === site) {
      if (h.heat >= 4) throw Error("街上的风声还没有平。");
      h.project = { site, due: now(s) + 1 };
      return { line: who + "召回了匠人，原料仍在。", seen: [who] };
    }
    if (h.project || !h.mandate?.includes(site) || office.debt || !h.meeting?.allies.includes(who))
      throw Error("缺议定的图样、主事人的支持，或另有工程未完。");
    if (!office.warrant && !state.audience) throw Error("先交回一张干净的凭单。");
    post(s, "暗", "扩建", -fee, site);
    h.project = { site, due: now(s) + 1 };
    delete h.mandate;
    return { line: who + "签了工料单，" + site + "动工，下一更验收。", seen: [who] };
  }
  if (/^接洽/.test(text)) {
    requireRank(state, 3);
    const name = factions.find((n) => text.includes(n));
    const via = methods.find((m) => text.includes(m));
    if (
      !name ||
      !via ||
      h.pending ||
      h.holdings.some((o) => o.name === name) ||
      !h.mandate?.includes(name) ||
      !h.mandate.includes(via)
    )
      throw Error("先在席上议定对家和办法。");
    const patron = h.meeting?.allies.find((n) => present(s, n));
    if (!patron) throw Error("没有肯出面的担保人。");
    if (via === "经济控制") post(s, "暗", "盘铺", -140, name);
    if (["暗杀", "政变", "继承", "共同外敌"].includes(via)) {
      useLeverage(h, id);
      h.heat += 2;
    }
    if (via === "联姻" && !Object.values(h.bonds).some((b) => b.promise)) throw Error("没有双方应下的婚约。");
    h.pending = { name, via, patron };
    delete h.mandate;
    link(h, name + "等你安置旧众");
    return { line: patron + "带回" + name + "的" + via + "条件。旧众站在门外等你发话。", seen: [patron] };
  }
  if (/^安置/.test(text)) {
    requireRank(state, 3);
    const deal = h.pending;
    const settlement = text.match(/分权|收编|留任|清退/)?.[0];
    if (!deal || !text.includes(deal.name) || !settlement || !present(s, deal.patron))
      throw Error("先谈妥条件，找担保人来。");
    h.holdings.push({ name: deal.name, via: deal.via, settlement });
    h.openLoops = h.openLoops.filter((x) => !x.includes(deal.name));
    link(h, deal.name + "旧部要求重议分账");
    h.heat += settlement === "清退" ? 3 : 1;
    const terms = deal.name + "以" + deal.via + "归入听雨楼，旧部" + settlement;
    bind(s, h, deal.patron, terms);
    delete h.pending;
    return { line: terms + "。旧部仍有异议。", seen: [deal.patron] };
  }
  if (/^议事|开会|召集|商议/.test(text)) {
    if (h.meeting && ["待议", "半决"].includes(h.meeting.status)) throw Error("先把上个议题拍板或搁置。");
    const topic = text.replace(/^(议事|开会|召集|商议)[：:， ]*/, "").trim() || h.openLoops[0] || "分账";
    if (h.mandate && !text.includes("撤案")) throw Error("前议尚未执行，先办妥或撤案。");
    if (text.includes("撤案")) delete h.mandate;
    h.meeting = debate(s, h, topic.slice(0, 90));
    if (h.meeting.voices.length < 2) throw Error("席间无人应议。");
    return {
      line:
        "珠帘落下。议题「" + topic + "」。" + h.meeting.voices.map((v) => v.name + "：“" + v.line + "”").join(" "),
      seen: h.meeting.voices.map((v) => v.name),
    };
  }
  const m = h.meeting;
  if (!m || !["待议", "半决", "搁置"].includes(m.status)) throw Error("案上没有待议的事。");
  const seats = new Set(courtView(s).map((p) => p.name));
  const seen = m.voices.map((v) => v.name).filter((n) => seats.has(n));
  if (/搁置|拖时间|散会/.test(text)) {
    m.status = "搁置";
    link(h, m.topic);
    return { line: "搁置「" + m.topic + "」，散会。", seen };
  }
  if (/掀桌|逼宫/.test(text) && !h.leverage.length) {
    m.status = "架空";
    h.rank = 1;
    h.heat += 2;
    link(h, "旧案待清，雨纹印被收回");
    return { line: "护法横刀，"+courtKey(s,TOWER_OWNER)+"抽走雨纹印。门外有人带着消息离开。", seen };
  }
  if (/拉拢|私下问|揭短|逼宫|换支持|说服/.test(text)) {
    const member = officerIn(s, text);
    if (!member || !seen.includes(member.name)) throw Error("要找席上的哪一位？");
    if (m.allies.includes(member.name)) throw Error("此人已经应允。");
    const leverage = /揭短|逼宫|换支持/.test(text);
    if (/私下问/.test(text)) {
      const voice = m.voices.find((v) => v.name === member.name)!;
      return {
        line: member.label + "凑近了些。“" + (s.sheets[member.name].core?.want || voice.line) + "。”",
        seen: [member.name],
      };
    }
    if (leverage) useLeverage(h, id);
    if (!leverage && (relationFor(s, member.name).axes.trust < 0 || h.heat >= 5)) {
      link(h, member.name + "带走了副本");
      return { line: member.name + "推回你的茶盏，转身叫人抄下议题。", seen: [member.name] };
    }
    if (!leverage) spend(s.sheets[s.me], 2);
    m.allies.push(member.name);
    trust(s, member.name, leverage ? -2 : 1, m.topic);
    m.status = "待议";
    return { line: member.name + "在「" + m.topic + "」旁署了名。", seen: [member.name] };
  }
  if (/查账/.test(text)) {
    const accountant = officer(s, "裴砚");
    const till = treasury(s);
    const latest = till.rows
      .slice(0, 3)
      .map((e) => e.label + " " + e.amount)
      .join("，");
    return {
      line: accountant + "展开暗账。暗库余 " + till.cash + "，待追缴 " + office.debt + "。" + latest,
      seen,
    };
  }
  if (/拍板|定案|通过|就这么办|交给|去办/.test(text)) {
    const site = siteIn(m.topic);
    const patron = m.allies.find((n) => seen.includes(n) && (!site || n === courtKey(s, facilities[site].keeper)));
    if (!patron || office.debt || !seen.includes(courtKey(s, TOWER_OWNER))) {
      m.status = "半决";
      return {
        line: "只议定一半。" + (site ? "还要" + facilities[site].keeper + "签字。" : "尚缺担保或欠款未清。"),
        seen,
      };
    }
    m.status = "通过";
    const decision = m.topic + " · " + text.slice(0, 60);
    if (site || (factions.some((n) => m.topic.includes(n)) && !m.topic.includes("旧部"))) h.mandate = decision;
    h.openLoops = h.openLoops.filter(
      (x) =>
        !m.topic.includes(x) &&
        !(
          m.topic.includes("旧部") &&
          x.includes("旧部") &&
          factions.some((n) => x.includes(n) && m.topic.includes(n))
        ),
    );
    bind(s, h, patron, decision);
    h.heat = Math.max(0, h.heat - 1);
    return { line: courtKey(s,TOWER_OWNER)+"落印，" + patron + "接下「" + decision + "」。", seen };
  }
  return { line: "席间静了一会。裴砚记下你的话：“" + text + "”。", seen };
}
