import {marketMaskOf} from "./mask-catalog";
import { relationFor, type RainState } from "./rain-house";
import { floorCast } from "./rain-presence";
import { spend } from "./rain-service";
import { faceName } from "./tidings-network";
import { normalizeClock } from "./world-clock";
import { pay, purse } from "./trade-wallet";
import { exchange, post } from "./rain-books";
import { investigateLater, type Office } from "./rain-office";
import { normalizeEconomy } from "./economy";
import { noteIntel, readIntel, matchWords, type Intel } from "./world-intelligence";
import { buildTaskOffers, normalizeTaskState, type TaskState } from "./task-core";
import { present } from "./rain-inner";
import { workshopCity } from "./workshop-site";
import { workshopLocal } from "./workshop-presence";
import { rankOf } from "./rain-command";
import { streetAlive } from "./town-residents";


type Row = Record<string, any>;
type Sale = { buyer: string; recipient?: string; amount: number; total: number; kind: "half" | "sell" | "forge"; disclosed: string };
type Entry = { note: string; amount: number; day: number };
export type Cabinet = {
  hq?: import("./rain-command").CommandBook;
  office?: Office;
  tune?: string;
  audience?: string;
  barred?: string;
  protection?: boolean;
  suspicion?: number;
  sales?: Record<string, Sale[]>;
  refused?: string[];
  ledger?: Entry[];
  credit?: Record<string, number>;
};
const houses = [
  { key: "books", label: "账房", wanted: /账房|密信|内线/ },
  { key: "watch", label: "护院", wanted: /暗巷|枕边|醉话/ },
];
const outside=[
  {key:"official",label:"官府",role:/捕头|捕快|巡检|官差|县令/,wanted:/审讯|验印|口供/},
  {key:"rival",label:"对家",role:/对家|对头|敌手/,wanted:/内线|枕边|暗巷/},
  {key:"patron",label:"恩客",role:/恩客|富商|贵客/,wanted:/密信|醉话|曲谱/},
  {key:"guild",label:"帮派",role:/帮主|帮众|舵主|堂主/,wanted:/耳目|暗巷/},
  {key:"inner",label:"掌印",role:/^掌印$/,wanted:/账房|验印|暗标/},
];
function member(s: RainState) {
  return s.ext.brothel?.members?.find((m: Row) => m.name === s.me && m.entry === "willing");
}
const live = (s: RainState, n: string) => {
  const card = s.sheets[n];
  return n !== s.me && card && streetAlive(card) && !card.away && !card.missing && !card.unavailable &&
    !card.imprisoned && !card.trainingState?.fainted && !card.status?.away && !card.status?.imprisoned;
};

function witnesses(s: RainState) {
  const { stage, active } = floorCast(s.ext, s.me, s.sheets);
  const career = s.sheets[s.me].rainCareer;
  const clock = normalizeClock(s.ext.clock);
  const shift = s.ext.brothel?.shifts?.findLast((x: Row) => x.members?.includes(s.me));
  const letter = career?.letter;
  const result = [];
  if (stage && live(s, stage)) result.push({
    key: "score", label: "辨曲", source: "曲谱暗记", value: 12,
    claim: "第" + clock.day + "日，花厅谱尾落着" + faceName(s, stage) + "的当值记号。",
  });
  if (active.toastWith && live(s,active.toastWith)) result.push({
    key: "wine", label: "听醉话", source: "醉话", value: 17,
    claim: faceName(s,active.toastWith) + "在花厅举杯回礼，约你席间再叙。",
  });
  if (shift) result.push({
    key: "books", label: "核分账", source: "账房", value: 24,
    claim: "第" + shift.day + "日第" + (shift.period + 1) + "班，楼里收了" + shift.houseShare + "，你分得" + shift.selfShare + "。",
  });
  if (letter?.status === "delivered" && live(s,letter.to)) result.push({
    key: "letter", label: "验回执", source: "密信", value: 20,
    claim: faceName(s,letter.to) + "已签收你的信，信首写着「" + String(letter.text).slice(0,30) + "」。",
  });
  const trail = career?.alleyWitness;
  if (trail && trail.day === clock.day && live(s,trail.name)) result.push({
    key: "alley", label: "对脚印", source: "暗巷", value: 18,
    claim: "第" + trail.day + "日，" + faceName(s,trail.name) + "在青楼后门露过面。",
  });
  return result;
}
function fresh(s: RainState) {
  const book = readIntel(s.ext.worldIntel);
  return witnesses(s).filter(w => !book.some(r => matchWords(r.claim) === matchWords(w.claim)));
}
export function floorSources(s: RainState) {
  return fresh(s).map(({key,label}) => ({key,label}));
}
export function listenIn(s: RainState, state: Cabinet, id: string, slot: string) {
  const fact = fresh(s).find(x => x.key === id);
  if (!fact) throw Error("这条线索已断，或已抄进簿里。");
  const book = readIntel(s.ext.worldIntel);
  const next = noteIntel(book, fact);
  if (next === book) throw Error("旧话已入簿。");
  spend(s.sheets[s.me], 2);
  s.ext.worldIntel = next;
  if (id === "score") state.tune = slot;
  return fact.claim + (id === "score" ? " 末两拍，侧梯里也有人应和。" : "");
}
function trusted(s: RainState) {
  return Object.keys(s.sheets).find(n => present(s,n) && (s.sheets[n].rainIdentity==="shenzhaowei" || /掌事|账房/.test(s.sheets[n].role || "")) &&
    relationFor(s,n).axes.trust >= 25);
}
export function vouched(s: RainState) {
  const who = trusted(s);
  return who ? faceName(s,who) : undefined;
}
function append(s: RainState, state: Cabinet, note: string, amount = 0) {
  const day = normalizeClock(s.ext.clock).day;
  state.ledger = [...(state.ledger || []), {day,note,amount}].slice(-100);
  return note;
}
function offers(s: RainState, state: Cabinet, item: Intel, sales: Sale[]) {
  const context={...s,items:s.items||[]};
  const city=workshopCity(s.ext);
  const list=rankOf(state)>=2 ? [...houses,...outside] : houses;
  return list.flatMap(h => {
    const previous = sales.find(x => x.buyer === h.key);
    if (state.refused?.includes(h.key) || state.office?.inquiries.some(q=>q.refused===h.key) ||
        previous && previous.kind !== "half") return [];
    const role=outside.find(group=>group.key===h.key)?.role;
    const buyer=Object.keys(s.sheets).find(n=>{
      if(previous?.recipient && n!==previous.recipient) return false;
      if(n===s.me || n===item.source || item.shared?.includes(n)) return false;
      const card=s.sheets[n];
      if(!role) return present(s,n) && card.role?.endsWith?.(h.label);
      if(!live(s,n) || !role.test(card.role||"") || card.refuseTrade || marketMaskOf(card)?.worn ||
          !(card.metAt || card.rainIdentity || card.rain?.visits)) return false;
      return workshopLocal(context,{city,kind:"sword",keeper:""},n,normalizeClock(s.ext.clock).day);
    });
    if (!buyer) return [];
    const factor = h.wanted.test(item.channel || item.source) ? 1.5 : h.key === "books" ? 1 : role ? 1.1 : 0.8;
    const resale = sales.some(x => x.buyer !== h.key);
    const haircut = (resale ? 0.55 : 1) / (1 + (state.suspicion || 0) / 3);
    const value = item.value * (item.verdict === "confirmed" ? 3 : 1);
    const price = previous ? previous.total - previous.amount : Math.max(2,Math.floor(value * factor * haircut));
    if ((purse({...s,items:s.items||[]},buyer)??0)<price) return [];
    return [{key:h.key,label:h.label,price,remainder:!!previous, buyer}];
  });
}
function eligible(book: Intel[], item: Intel, sales: Sale[]) {
  if (item.thread || item.trip && item.verdict === "unverified" || item.income ||
      item.verdict === "false" || item.verdict === "trap" || item.source === "自述" && item.verdict !== "confirmed")
    return false;
  if (item.used && !(item.used === "阁中寄售" && sales.length)) return false;
  const text = matchWords(item.claim);
  return !book.some(x => x.thread && (text.includes(matchWords(x.claim)) || matchWords(x.claim).includes(text)));
}
// 标题和要价可以先看，正文只在出钱后写入对应案卷。
function sealedOffers(tasks: TaskState) {
  const all = buildTaskOffers();
  return tasks.active.flatMap(task => {
    const offer = all.find(o => o.kind === "bounty" && task.kind === o.kind && o.id === task.offerId);
    if (!offer || task.details.length >= 8) return [];
    return offer.info.filter(info => !task.details.some(d => d.includes(info.text))).map(info => ({
      id:task.id + "/" + info.key, label:task.title + " · " + info.label,
      claim:info.text, detail:info.label + "：" + info.text, task,
    }));
  });
}
function verification(s: RainState, r: Intel) {
  const record=s.sheets[s.me]?.rainCareer?.tower?.hq?.clues?.[r.id];
  if(record?.claim===r.claim) return true;
  if (r.source === "内线") {
    const tasks = normalizeTaskState(s.ext.tasks);
    return [...tasks.active,...tasks.history].some(t => t.kind === "bounty" && t.details.some(d => d.endsWith("：" + r.claim)));
  }
  return witnesses(s).find(x => x.source === r.source && x.claim === r.claim);
}
export function cabinetView(s: RainState, state: Cabinet) {
  const book = readIntel(s.ext.worldIntel);
  const rows = book.slice().reverse().flatMap(r => {
    const sales = state.sales?.[r.id] || [];
    if (!eligible(book,r,sales)) return [];
    const stage = r.verdict === "confirmed" ? "确证" : r.pending ? "待证" : "传闻";
    return [{
      id:r.id, source:r.channel ? r.channel + " · " + r.source : r.source, claim:r.claim, stage,
      check: stage !== "确证" && !!verification(s,r),
      bids:offers(s,state,r,sales).map(({key,label,price,remainder}) => ({key,label,price,remainder})),
      exchange: stage === "确证" && !sales.length,
    }];
  });
  const {wallet} = normalizeEconomy(s.ext.economy);
  const tasks = normalizeTaskState(s.ext.tasks);
  const jobs = tasks.active.filter(t=>t.kind === "bounty" && !state.credit?.[t.id])
    .map(t=>({id:t.id,title:t.title}));
  return {
    rows, jobs, currency:wallet.currency, balance:wallet.amount,
    protection:!!state.protection, redeem:member(s)?.contract?.redeemPrice || 0,
    ledger:(state.ledger || []).slice(-10).reverse(),
    offers:sealedOffers(tasks).map(({id,label})=>({id,label})),
    needsPass:!state.audience || rankOf(state)<2,
  };
}
export function settleCredit(s: RainState, state: Cabinet, id: string) {
  const amount = state.credit?.[id];
  if (!amount) return "";
  exchange(s,"暗","情报抵赏",amount,id);
  delete state.credit![id];
  return " " + append(s,state,"情报抵赏，另支 " + amount,amount);
}
export function transact(s: RainState, state: Cabinet, op: string, id: string, text: string) {
  if (op === "tower_buy") {
    const tasks = normalizeTaskState(s.ext.tasks);
    const fact = sealedOffers(tasks).find(o => o.id === id);
    if (!fact) throw Error("这封消息已撤。");
    const needsPass = !state.audience || rankOf(state)<2;
    if (needsPass && !state.protection) throw Error("掌柜按住信封。“拿保帖来，或请楼主作保。”");
    const book = readIntel(s.ext.worldIntel);
    const next = noteIntel(book,{claim:fact.claim,source:"内线",value:25});
    if (next === book) throw Error("这封消息已入簿。");
    exchange(s,"暗","内线买信",-18,fact.label);
    if (needsPass) state.protection = false;
    fact.task.details.push(fact.detail);
    s.ext.tasks = tasks;
    s.ext.worldIntel = next;
    return {line:append(s,state,"内线 · " + fact.label,-18) + "。 " + fact.claim};
  }
  const book = readIntel(s.ext.worldIntel);
  const row = book.find(r => r.id === id);
  const sales = state.sales?.[id] || [];
  if (!row || !eligible(book,row,sales)) throw Error("这条消息已撤。");
  if (op === "tower_check") {
    if (row.verdict !== "unverified" || !verification(s,row)) throw Error("人证或原件已不在，暂难查实。");
    spend(s.sheets[s.me],2);
    if (row.pending) row.verdict = state.hq?.clues[row.id]?.falsehood ? "false" : "confirmed";
    row.pending = row.verdict === "unverified";
    s.ext.worldIntel = book;
    return {line:row.pending ? "柜上留了底，请来人对证。" : row.verdict==="false" ? "原件驳回了这条假口供。" : "证词与原件相符，朱印已落。"};
  }
  if (["tower_half","tower_sell","tower_forge"].includes(op)) {
    const bid = offers(s,state,row,sales).find(b => b.key === text);
    if (!bid || bid.remainder && op !== "tower_sell") throw Error("对方已不肯接这笔买卖。");
    const kind = op === "tower_half" ? "half" : op === "tower_forge" ? "forge" : "sell";
    const amount = kind === "half" ? Math.floor(bid.price / 2) : bid.price;
    const double = !bid.remainder && sales.length > 0;
    const reason = bid.label + " · " + (kind === "forge" ? "假报" : kind === "half" ? "半卷" : bid.remainder ? "补尾" : "全卷");
    const trade={...s, items:s.items||[]};
    pay(trade,bid.buyer,s.me,amount,reason);
    s.items=trade.items;
    const disclosed = kind === "forge" ? "原定的碰头处改在了城北，天明才有人来。"
      : kind === "half" ? row.claim.slice(0,Math.floor(row.claim.length/2)) + "…" : row.claim;
    const sale: Sale = {buyer:text,recipient:bid.buyer,amount,kind,total:bid.price,disclosed};
    state.sales = {...state.sales, [id]:[...sales.filter(x => x.buyer !== text), sale]};
    row.used = "阁中寄售";
    s.ext.worldIntel = book;
    post(s,"暗","情报交割",0,reason + " · 经手 " + amount);
    if (kind === "forge" || double) {
      investigateLater(s,state,{
        by:bid.buyer,reason:kind === "forge" ? "假报" : "一信两卖",
        amount:kind === "forge" ? amount+10 : Math.ceil(amount/3),
        refused:kind === "forge" ? text : undefined,
      });
    }
    const line = append(s,state,reason + (double ? " · 一信两卖" : "") + "「" + disclosed + "」", amount);
    return {line:line + "，收 " + amount + "。", buyer:bid.buyer};
  }
  if (sales.length || row.verdict !== "confirmed") throw Error("只收未拆封的确证。");
  let reason = "";
  if (op === "tower_protect" && !state.protection) {
    state.protection = true;
    reason = "换得一回庇护";
  } else if (op === "tower_redeem" && member(s)?.contract?.redeemPrice > 0) {
    const contract = member(s).contract;
    const amount = Math.min(contract.redeemPrice,row.value * 3);
    contract.redeemPrice -= amount;
    reason = "赎身银抵去 " + amount;
  } else if (op === "tower_credit") {
    const job = normalizeTaskState(s.ext.tasks).active.find(t => t.kind === "bounty" && t.id === text);
    if (!job || state.credit?.[text]) throw Error("这宗悬赏不能再抵。");
    const amount = Math.min(row.value * 3,Math.ceil(job.pay / 2));
    state.credit = {...state.credit,[text]:amount};
    reason = "抵赏「" + job.title + "」 · 交卷领 " + amount;
  } else throw Error("这笔交换办不成。");
  row.used = reason;
  s.ext.worldIntel = book;
  post(s,"暗","情报抵换",0,reason);
  return {line:append(s,state,reason)};
}
