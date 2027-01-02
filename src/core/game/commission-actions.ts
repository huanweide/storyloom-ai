import { closeJob, wages, type Commission } from "./commission-book";
import { wornNamesFromAttire } from "./unified-inventory";
import { alive, BoardError, canGive, chief, dayOf, mine, purse, windowOf, type World } from "./commission-sources";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { isCurrencyItem, syncWalletToCurrencyItem } from "./unified-inventory";
import { makePromise, MAX_PROMISES } from "./world-promise";
import { appendEvent, type NpcEventKind } from "./world-memory";
import { levelOf, type RelationMap } from "./relation-ledger";
import type { GameItem } from "./types";
import { registerPactPlaces } from "./pact-map";
import { findCaptive } from "./captive";
import { captiveKnownBy, rememberSource, seesCapture } from "./captive-news";

export type Scene = World & { relations: RelationMap; narrative: string; entities: string[];
  cityAt?: {name:string;place:string;people:string[]} };
function remember(w: World, person: string, line: string, kind: NpcEventKind) {
  const who = [w.me, person];
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, { line, kind, who, knownBy: who, weight: "notable", round: w.round });
}
function adjust(w: Scene, name: string, delta: number, reason: string) {
  const level = levelOf(w.relations, name);
  const next = Math.max(-100, Math.min(100, level + delta));
  w.relations[name] = { level: next, reason };
  const axes = w.sheets[name]?.relationState?.axes;
  if (axes) axes.trust = Math.max(0, Math.min(100, (Number(axes.trust) || 0) + delta));
  return next - level;
}
function giveOne(w: World, item: GameItem, to: string, from: string) {
  const same = w.items.find(x => x.name === item.name && x !== item &&
    (to === w.me ? mine(x, w.me) : x.owner === to));
  if (same) same.quantity++;
  else w.items.push({ ...item, quantity: 1, owner: to, from, fromRound: w.round,
    acquiredRound: w.round, hidden: false, source: from + "交付" });
  if (--item.quantity === 0) w.items.splice(w.items.indexOf(item), 1);
}
function handIn(w: World, j: Commission) {
  return w.items.find(i => mine(i, w.me) && i.name === j.subject && canGive(i) && !isCurrencyItem(i, w.currency)
    && !w.book.seals.some(s => s.item === i.name));
}
function goods(w: World, j: Commission) {
  const r = j.reward;
  return r.kind === "item" && w.items.find(i => i.owner === j.issuer && i.name === r.item &&
    canGive(i) && !isCurrencyItem(i, w.currency) && !i.hidden);
}
function blocked(w: World, j: Commission) {
  const s = w.sheets[j.issuer], r = j.reward;
  if (!alive(s) || w.me === j.issuer) return "委托人无法交接";
  if (r.kind === "money" && (j.currency !== w.currency || purse(w, j.issuer, s).balance < r.amount)) return "委托人目前付不起这笔钱";
  if (r.kind === "item" && !goods(w, j)) return "答应的物品已不在委托人手中";
  if (j.stage === "taken" && j.holder !== w.me) return "此事由" + j.holder + "接下";
  if (j.stage === "taken" && j.destination && (w.ext.journey || w.ext.places?.current !== j.destination))
    return "请先抵达「" + j.destination + "」再交差";
  if (j.stage === "taken" && (j.proof === "item" ? !handIn(w, j) : !j.evidence))
    return j.proof === "deed" ? "须实际" + j.verb + j.subject + "并取得成果" : j.proof === "item" ? "行囊缺少可交付的「" + j.subject + "」" : "待后续正文出现「" + j.subject + "」的新消息";
  return "";
}

function pay(w: Scene, j: Commission) {
  const r = j.reward, s = w.sheets[j.issuer];
  if (r.kind === "money") {
    const economy = normalizeEconomy(w.ext.economy);
    const payment = applyMoneyChanges(economy.wallet, [{ who: w.me, delta: r.amount, reason: j.title }], w.me);
    if (payment.rejected.length) throw new BoardError(payment.rejected[0].why);
    const balance = purse(w, j.issuer, s).balance - r.amount;
    s.money = balance;
    if (s.spiritStones != null) s.spiritStones = balance;
    w.ext.economy = { ...economy, wallet: payment.next };
    w.items = syncWalletToCurrencyItem(w.items, j.issuer, w.currency, balance, w.round);
    w.items = syncWalletToCurrencyItem(w.items, w.me, w.currency, payment.next.amount, w.round);
  } else if (r.kind === "item") {
    const item = goods(w, j);
    if (!item) throw new BoardError("报酬已不在委托人手中。");
    giveOne(w, item, w.me, j.issuer);
  } else if (r.kind === "promise") {
    const p = makePromise({ by: j.issuer, to: w.me, what: r.text, madeRound: w.round, assumedDue: true, seed: w.book.sequence });
    if (!p) throw new BoardError("这份约定无法立据。");
    w.ext.promises = [...w.ext.promises || [], p].slice(-MAX_PROMISES);
    remember(w, j.issuer, j.issuer + "应下" + w.me + "一件事：" + r.text, "promise");
  } else {
    const forged = r.forged || !chief(s) || s.faction !== j.faction;
    const name = j.faction + "客卿令·" + j.id.slice(7);
    w.book.seals.push({ id: j.id, item: name, issuer: j.issuer, faction: j.faction, owner: w.me, forged, exposed: false, seen: [] });
    w.items.push({ name, quantity: 1, owner: w.me, category: "quest", from: j.issuer, acquiredRound: w.round,
      source: j.issuer + "所赠 · " + j.id, bound: "本人凭信", description: "可向他人出示，落款为" + j.faction + "。" });
    if (!forged && !w.ext.factions?.some(f => f.name === j.faction) && (w.ext.factions?.length || 0) < 5) {
      w.ext.factions = [...w.ext.factions || [], { name: j.faction, contribution: 0, rank: "永久客卿", joinedRound: w.round }];
    }
  }
}
export function actOnJob(w: Scene, id: string, action: "take" | "deliver" | "leave") {
  const j = w.book.jobs.find(x => x.id === id);
  if (!j) throw new BoardError("此榜已撤或已经交差。");
  const problem = blocked(w, j);
  if (action === "take") {
    if (j.stage !== "open") throw new BoardError("此榜已揭。");
    if (problem) throw new BoardError(problem);
    j.stage = "taken";
    j.holder = w.me;
    j.acceptedState = w.stateId;
    if (j.destination) {
      const pins = w.book.jobs.flatMap(row => row.stage === "taken" && row.holder === w.me && row.destination
        ? [{ id: row.id, title: row.title, name: row.destination, parent: row.parent || "", until: row.until }] : []);
      w.ext.places = registerPactPlaces(w.ext.places, pins);
    }
    remember(w, j.issuer, w.me + "揭下了" + j.issuer + "的「" + j.title + "」。", "help");
    return j.destination ? "已揭榜，地图已标出「" + j.destination + "」。" : "已揭榜，履约期间不撤榜。";
  }
  if (j.stage !== "taken" || j.holder !== w.me) throw new BoardError("你未接下这桩委托。");
  if (action === "leave") {
    closeJob(w.book, j, "已辞去 · 未领酬");
    if (alive(w.sheets[j.issuer])) adjust(w, j.issuer, -3, "辞去委托");
    remember(w, j.issuer, w.me + "辞去了「" + j.title + "」。", "betray");
    return "已辞去委托，未领报酬。";
  }
  if (problem) throw new BoardError(problem);
  const item = handIn(w, j);
  if (j.proof === "item" && item) giveOne(w, item, j.issuer, w.me);
  pay(w, j);
  const line = w.me + "向" + j.issuer + "交差「" + j.title + "」，收到" + wages(j) + "。";
  closeJob(w.book, j, "已交差 · " + wages(j));
  remember(w, j.issuer, line, "promise_kept");
  return line;
}

export function observers(w: Scene) {
  if(w.cityAt)return w.cityAt.people;
  return Object.keys(w.sheets).filter(n => {
    const s = w.sheets[n];
    if (n === w.me || !alive(s)) return false;
    const location = s.status?.location || s.location;
    return location ? location === w.ext.places?.current : w.narrative.includes(n) || w.entities.includes(n);
  });
}

export function atShowing(w:Scene,to:string){
  if(w.cityAt)return w.cityAt.people.includes(to);
  const observer=w.sheets[to],hero=w.sheets[w.me];
  const here=w.ext.places?.current || hero?.location || hero?.place || hero?.currentPlace;
  const location=observer?.status?.location || observer?.location || observer?.place || observer?.currentPlace;
  if(location)return !!here && location===here && !/^(未知|未详|行踪不明)$/.test(location);
  const battle=w.ext.battleMemory?.current;
  if(battle && battle.sessionId===w.sessionId && battle.triggerRound===w.round && battle.place===here &&
    (battle.bystanders?.includes(to) || battle.fighters.some(f=>f.name===to && !f.out && f.hp>0 && !f.masked)))return true;
  // 旧档人物可能未定位。名册、传闻与远方回忆不能充当眼前的见证。
  return w.narrative.split(/[。！？\n]/).some(sentence=>{
    if(!sentence.includes(to)||/远在|听说|回忆|想起|曾经|传音|来信|据说|不在|离开|未到|如果|假如|梦见|[「“]/.test(sentence))return false;
    return ["站在你面前","站在眼前","就在眼前","走到你面前","就在你身边","在场","当面看向你"].some(action=>sentence.includes(to+action)) ||
      ["就在眼前的","站在你面前的","身旁的","在场的"].some(action=>sentence.includes(action+to));
  });
}

export function present(w: Scene, item: string, to: string) {
  const held = w.items.find(i => mine(i, w.me) && i.name === item && i.quantity > 0);
  const worn = wornNamesFromAttire(w.sheets[w.me]?.attire).has(item);
  if (!held && !worn) throw new BoardError("你的行囊里没有这件物品。");
  if (held?.captiveId || /^(龟甲缚|俘虏)\s*·/.test(item)) {
    if(to===w.me || !atShowing(w,to))throw new BoardError("此人不在场。");
    const hit=held?.captiveId && findCaptive(w.sheets,w.items,w.me,held.captiveId);
    if(!hit)throw new BoardError("凭据与在押人不符。");
    if(!seesCapture(w.sheets[to]))throw new BoardError("对方此刻看不见。");
    const known=captiveKnownBy(hit.card,w.ext.npcEvents);
    hit.card.battleCaptive.witnesses=[...new Set([...known,to])];
    const line=w.me+"向"+to+"出示了受缚的"+hit.name+"本人，"+to+"认明此人正由"+w.me+"押着。";
    remember(w,to,line,"witness");
    rememberSource(hit.card,w.ext.npcEvents!.at(-1)!);
    return line;
  }
  if (!observers(w).includes(to)) throw new BoardError("此人不在场。");
  const seal = w.book.seals.find(s => s.item === item && s.owner === w.me && held?.source === s.issuer + "所赠 · " + s.id);
  let reply = "看过后把它还给了你。";
  if (seal && !held?.damaged) {
    if (seal.seen.includes(to)) return to + "已看过这枚令牌，态度不变。";
    const insider = w.sheets[to].faction === seal.faction || to === seal.issuer;
    const expert = insider || /鉴定|鉴宝|掌印|验印/.test(w.sheets[to].role || "");
    const caught = seal.forged && (expert || seal.exposed);
    seal.seen.push(to);
    if (caught) seal.exposed = true;
    reply = caught ? "查出是假令，起了疑心。" : expert ? "核过印信，认下你的客卿身份。" : "不识这枚印，暂不作保。";
    if (expert || caught) {
      const delta = adjust(w, to, caught ? -6 : insider ? 5 : 2, reply);
      reply += " 好感 " + (delta >= 0 ? "+" : "") + delta;
    }
  } else if (held?.damaged) reply = "看见物件有损，未能确认。";
  const line = w.me + "向" + to + "出示「" + item + "」，" + to + reply;
  remember(w, to, line, "witness");
  return line;
}

/** 明账只下发可观察信息，令牌真伪、钱包余额与人物私欲留在服务端。 */
export function boardView(w: Scene) {
  return {
    day: dayOf(w), period: w.ext.clock?.period || 0,
    heard: w.book.lastListen === windowOf(w), revision: w.book.sequence,
    jobs: w.book.jobs.filter(j => !j.holder || j.holder === w.me).map(j => ({
      id: j.id, kept: !!j.kept, issuer: j.issuer, title: j.title, letter: j.letter, faction: j.faction, stage: j.stage,
      role: String(w.sheets[j.issuer]?.role || "").slice(0, 28), stranger: j.stranger, origin: j.origin,
      destination: j.destination, parent: j.parent,
      here: !!j.destination && !w.ext.journey && w.ext.places?.current === j.destination,
      subject: j.subject, proof: j.proof, verb: j.verb, evidence: j.evidence, until: j.until, posted: j.posted,
      pay: wages(j), blocked: blocked(w, j),
    })),
    history: w.book.history.slice(-8).reverse(),
    promises: (w.ext.promises || []).filter(p => p.to === w.me && ["open","due"].includes(p.status))
      .map(p => ({ id: p.id, by: p.by, what: p.what, due: p.dueRound })),
  };
}

