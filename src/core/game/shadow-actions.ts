import { createHash, randomInt } from "node:crypto";
import { openEncounter,ambush, battleSceneKey, begin, hiddenNames, witnessedFace } from "./battle-exchange";
import { canGive } from "./commission-sources";
import { nightTargetProfile, rollMaskExposure, rollNightSteal } from "./crime-engine";
import { normalizeEconomy } from "./economy";
import { normalizeJustice, openCase, setMask, type Evidence } from "./justice";
import {hasMarketMask,wearingMarketMask} from "./market-mask";
import { faceName } from "./tidings-network";
import { observedIdentity } from "./night-identity";
import { maskAt, stolenRisk, type StolenOrigin } from "./shadow-policy";
import { splitTradeUnit, validTradeLot } from "./trade-unit";
import { pay, purse } from "./trade-wallet";
import { isSelfOwner } from "./trade-bag";
import { isCurrencyItem } from "./unified-inventory";
import type { CraftContext } from "./workshop";
import { findLink } from "./world-contacts";
import { appendEvent, type NpcEvent, type NpcEventKind } from "./world-memory";

export type ShadowContext = CraftContext & {
  sessionId: string;
  sagaId: string;
  place: string;
  present: string[];
  day: number;
  skill: number;
  luck: number;
};

function available(c: ShadowContext, name: string) {
  const s = c.sheets[name];
  return Object.hasOwn(c.sheets, name) && s && !s.dead && !s.status?.dead && s.status !== "死亡"
    && !s.relationState?.dead && !s.relationState?.imprisoned && !s.missing && !s.battleCaptive
    && s.alive !== false && !c.ext.deaths?.includes(name);
}

// 地产、场景物和带独立账本的实物只能由各自的结算入口转手。
function portable(c: ShadowContext, i: ShadowContext["items"][number], currency: string) {
  if (!i.name || !Number.isSafeInteger(i.quantity) || !canGive(i) || i.craft || i.residentId ||
      i.manorTitle || "sceneKey" in i || "cityRelic" in i || ["quest","deed","title"].includes(i.category) ||
      /地契|房契/.test(i.name) || isCurrencyItem(i, currency)) return false;
  return validTradeLot(c.items,i);
}

function looseItem(c: ShadowContext, target: string, currency: string, requested = "") {
  return c.items.find(i => i.owner === target && (!requested || i.name === requested) && !i.hidden && portable(c,i,currency)
    && !c.ext.commissions?.seals?.some((seal: { owner: string; item: string }) =>
      seal.owner === target && seal.item === i.name));
}

function lostItem(c: ShadowContext, target: string, currency: string) {
  return c.items.find(i=>isSelfOwner(i.owner,[c.me]) && i.hidden && i.quantity===1 && i.from===target &&
    stolenRisk(i,"pawn").risk > 0 && portable(c,i,currency));
}

function watchers(c: ShadowContext, target: string) {
  const hidden = hiddenNames(c.sagaId, c.me, c.sheets, c.ext);
  return [...new Set([target, ...c.present])].filter(name =>
    c.present.includes(name) && !isSelfOwner(name, [c.me]) && available(c, name) && !hidden.has(name));
}

export function shadowView(c: ShadowContext, target: string) {
  const law = normalizeJustice(c.ext.justice);
  const current = c.ext.battleMemory?.current;
  const busy = !!current && !current.result;
  const names = watchers(c, target);
  const hasMask = hasMarketMask(c.ext,c.sheets,c.me,c.me);
  law.masked=wearingMarketMask(c.ext,c.sheets,c.me,c.me);
  const policy = maskAt(c.place,law.masked);
  const cover = /暗巷|后巷|林间|屏风|偏巷/.test(c.place);
  const held = law.cases.some(k => k.status === "custody" || k.status === "trial");
  const free = !busy && !held && available(c, c.me);
  const near = !!(free && names.includes(target));
  const tried = law.shadow?.day === c.day && law.shadow.attempted.includes(target);
  const currency = normalizeEconomy(c.ext.economy).wallet.currency;
  const item = near && !tried ? looseItem(c, target, currency) : undefined;
  const cash = near && !tried ? purse(c, target) : null;
  const lost = near ? lostItem(c,target,currency) : undefined;
  const plan = law.shadow?.day===c.day ? law.shadow.scout : undefined;
  const prepared = !!(near && plan && plan.session===c.sessionId && plan.target===target &&
    plan.place===c.place && plan.round===c.round);
  const token = createHash("sha256").update(JSON.stringify([
    c.sessionId, c.sagaId, c.me, target, c.round, c.day, c.place, names,
    law.shadow?.revision, law.masked, current?.id, cash, item, lost, prepared, hasMask,
    c.ext.townVisit?.revision, c.ext.clock?.period,
    near && !tried ? c.items.filter(i=>i.owner===target) : [],
  ])).digest("hex");
  return {
    people:free ? names.filter(n=>faceName(c,n)===n && !c.sheets[n].imprisoned && !c.sheets[n].away) : [],
    token, masked: law.masked, free: !!free, near, tried:!!tried, prepared, lost:lost?.name,
    hasMask, alone:near && names.length === 1, cover, warning:policy.warning, blocked:policy.blocked,
    cash: !!cash, item: !!item,
    battleId: busy && current.sessionId === c.sessionId && current.venue === "street" ? current.id as string : undefined,
  };
}

const roll = () => randomInt(1, 21);

function remember(c:ShadowContext, who:string[], action:string, target:string, outcome:string,
  line:string, reaction:string, kind:NpcEventKind = "panel", recognizedAttack = false) {
  c.ext.npcEvents = appendEvent(c.ext.npcEvents, {
    // 仅能指认的证词写出手者；另一位目击者的真名判断不能传给未认出的当事人。
    who:recognizedAttack ? [c.me,...who] : who, knownBy:who, action, target, outcome, line, kind, round:c.round, weight:"notable",
    source:"shadow", turnId:null, seed:c.ext.justice?.shadow?.revision || 0,
    effects:{stateNote:c.place + " · " + outcome},
    reaction:{npcSay:"", npcBody:reaction, mood:"未详"},
  });
}

function acquainted(c: ShadowContext, name: string) {
  if (findLink(c.ext.links, c.me, name) || c.sheets[name].relationState?.history?.length
    || c.ext.townVisit?.inn?.people?.[name]?.trust) return true;
  return !!c.ext.npcEvents?.some((event: NpcEvent) =>
    event.kind === "talk" && event.who.includes(c.me) && event.who.includes(name) && event.knownBy.includes(name));
}

function recordWitnesses(c: ShadowContext, target: string, action: string, ripped: boolean, identify: () => number) {
  const evidence: Evidence[] = [];
  let confirmed = false;
  const theft = action === "cash" || action === "item";
  const shouted = action === "challenge";
  for (const name of watchers(c, target)) {
    const seen = witnessedFace(c,c.me,name);
    const recognized = ripped || seen || rollMaskExposure({
      masked: !!c.ext.justice?.masked, isAcquaintance: acquainted(c, name), heardVoice: shouted,
      criticalFail: false, die: identify(),
    }).exposed;
    const actor = observedIdentity(c.me, !!c.ext.justice?.masked, recognized);
    const victim = name === target ? "自己" : target;
    const fact = theft ? "偷取" + victim + "的财物未遂" : (shouted ? "喝了一声，" : "") + "向" + victim + "行刺";
    const clue = ripped ? "，对方面具落地" : seen && c.ext.justice?.masked ? "，先前见过对方的真容" : recognized && c.ext.justice?.masked ? "，听出了对方的嗓音" : "";
    const line = name + "在" + c.place + "看见" + actor + fact + clue + "。";
    confirmed ||= recognized;
    evidence.push({kind: "witness", witnessName: name, weight: recognized ? 3 : 1, text: line});
    remember(c,[name],theft ? "偷窃" : shouted ? "喝阵" : "行刺",target,
      (theft ? "失手" : "交锋") + (recognized ? "，已认出" : "，身份未明"),line,
      name === target ? (theft ? "一把按住衣袋。" : "侧身迎敌。") : "退到一旁，记下眼前一幕。",
      !theft && name === target ? "fight" : "witness", !theft && recognized);
  }
  return { evidence, confirmed };
}

export function performShadow(c: ShadowContext, target: string, op: string, token: string, die = roll, identify = roll,
  choice: {maskFirst?:boolean; targetItem?:string} = {}) {
  const offer = shadowView(c, target);
  if (token !== offer.token) throw Error("眼前情形已变，请再看一眼。");
  if (!offer.free) throw Error(offer.battleId ? "交锋未了，先回战阵。" : "此刻身不由己。");
  if (choice.maskFirst && !offer.masked && ["item","cash","challenge","strike"].includes(op)) {
    // 同一声明中的戴面与后续动作只在全部通过后落账。
    const draft = structuredClone(c);
    settle(draft,target,"mask",offer,die,identify);
    const result = settle(draft,target,op,shadowView(draft,target),die,identify,choice.targetItem);
    Object.assign(c,draft);
    return {...result,line:"你蒙上脸。" + result.line};
  }
  return settle(c,target,op,offer,die,identify,choice.targetItem);
}

function settle(c:ShadowContext,target:string,op:string,offer:ReturnType<typeof shadowView>,
  die:()=>number,identify:()=>number,requested="") {
  const law = normalizeJustice(c.ext.justice);
  law.masked=wearingMarketMask(c.ext,c.sheets,c.me,c.me);
  const attempted = law.shadow?.day === c.day ? [...law.shadow.attempted] : [];
  const shadow = { revision: (law.shadow?.revision || 0) + 1, day: c.day, attempted };
  if(!Number.isSafeInteger(shadow.revision)) throw Error("行动簿已满。");
  if (op === "mask" || op === "unmask") {
    if (law.masked === (op === "mask")) throw Error("装束已变。");
    if (op === "mask" && !offer.hasMask) throw Error("先到黑市购置面具。");
    c.ext.justice = setMask({...law, shadow:offer.prepared ? {...shadow,scout:law.shadow?.scout} : shadow}, op === "mask", c.round);
    const action = op === "mask" ? "蒙面" : "摘面";
    const line = op === "mask" ? "你蒙上脸，只露出一双眼睛。" : "你摘下面具，收入怀中。";
    const reaction = maskAt(c.place,op === "mask").warning || (op === "mask" ? "面巾贴住了下颌。" : "脸上凉了下来。");
    remember(c,[c.me],action,"自身",op === "mask" ? "已蒙面" : "已摘面",line,reaction,"attire");
    return {line, changedItems:false, battleId:undefined};
  }
  if (!offer.near) throw Error("此人不在场。");
  if (offer.blocked) throw Error(offer.warning);
  if (c.ext.justice?.masked && !offer.hasMask) throw Error("面具已遗失，请到黑市巷口补购。");

  if (op === "scout") {
    if (offer.prepared) throw Error("已看过此处。");
    const scout = {session:c.sessionId,target,place:c.place,round:c.round};
    c.ext.justice = {...law,shadow:{...shadow,scout}};
    const line = target + (watchers(c,target).length > 1 ? "身边还有人。你看清了对方的架势。" : "独自一人。你看清了对方的架势。");
    remember(c,[c.me],"踩点",target,"已看清架势",line,"你记住了对方起手的习惯。");
    return {line, changedItems:false, battleId:undefined};
  }
  if (op === "return") {
    const currency=normalizeEconomy(c.ext.economy).wallet.currency;
    const row=lostItem(c,target,currency);
    if(!row) throw Error("这件失物已不在手里。");
    const actor=observedIdentity(c.me,law.masked,false);
    row.owner=target;
    row.from=actor;
    row.acquiredRound=row.fromRound=c.round;
    row.hidden=false;
    row.source="失而复得";
    Reflect.deleteProperty(row,"origin");
    delete row.to;
    c.ext.justice={...law,shadow};
    const line=actor+"把「"+row.name+"」归还给"+target+"。";
    remember(c,watchers(c,target),"归还",target,"失而复得",line,target+"接过失物，翻看了一遍。","deed");
    return {line,changedItems:true,battleId:undefined};
  }

  let line: string;
  let battleId: string | undefined;
  let onAssault:(()=>void)|undefined;
  let ripped = false;
  let loot = "";
  const theft = op === "cash" || op === "item";
  if (theft) {
    if (offer.tried) throw Error("今天他已有提防，近不了身。");
    const currency = normalizeEconomy(c.ext.economy).wallet.currency;
    const selected = op === "item" ? looseItem(c,target,currency,requested) : undefined;
    if (op === "item" && requested && !selected) {
      const other = looseItem(c,target,currency);
      const line = "你盯着「" + requested + "」，" + (other ? "手只够到「"+other.name+"」，便收了回来。" : "衣袋贴身，你没敢再动。");
      attempted.push(target);
      c.ext.justice = {...law,shadow};
      remember(c,[c.me],"偷窃",target,"未取物",line,"你空手退开。");
      return {line,changedItems:false,battleId:undefined};
    }
    if (!offer[op]) throw Error(op==="cash" ? "钱袋已经空了。" : "衣袋贴身，无物可取。");
    const sheet = c.sheets[target];
    const check = rollNightSteal({
      skill: c.skill, luck: c.luck, noise: maskAt(c.place,law.masked).alert, bag: c.ext.townBag || {}, awake: true, sedated: false,
      masked: law.masked, die: die(), target: nightTargetProfile(target, sheet.role, sheet),
    });
    attempted.push(target);
    if (check.ok) {
      if (op === "cash") {
        const amount = Math.min(check.money, purse(c, target) || 0);
        pay(c, target, c.me, amount, "行窃所得");
        loot = amount + currency;
      } else {
        const item = selected!;
        const row=splitTradeUnit(c.items,item,"lot",shadow.revision);
        row.owner=c.me;
        row.from=target;
        row.fromRound=row.acquiredRound=c.round;
        row.source="stolen";
        const origin:StolenOrigin = {kind:"stolen",owner:target,day:c.day,place:c.place,round:c.round};
        Object.assign(row,{origin});
        row.hidden=true;
        delete row.to;
        loot = "「" + item.name + "」";
      }
      line = "得手，取走" + loot + "。";
    } else {
      ripped = rollMaskExposure({masked: law.masked, isAcquaintance: false,
        criticalFail: check.criticalFail, die: identify()}).maskRipped;
      line = ripped ? "失手，面具落地。" : "失手，" + target + "抓住了你的手腕。";
    }
  } else if (op === "strike" || op === "challenge") {
    if (ambush(c)) throw Error("有人拦路，先回战阵。");
    const actor = law.masked && !witnessedFace(c,c.me,target) ? "蒙面刺客" : c.me;
    line = actor + (op === "challenge" ? "喝道「看招！」" : "一言不发，") + "向" + target + "行刺。";
    const guarded = offer.prepared && op==="strike";
    if(guarded) line += actor+"认得对方的起手，已摆好守势。";
    const fighters = {...c.sheets, [target]: {...c.sheets[target], location: c.place}};
    const scene={place:c.place,people:c.present,source:"story" as const,key:"story:"+c.place};
    const context={...c,scene,sheets:fighters,ext:{...c.ext,places:{...c.ext.places,current:c.place}}};
    const battle = begin(context,
      {left:[c.me], right:[target], openingNarrative:line});
    battle.shadow=true;
    battle.sceneKey=battleSceneKey(c);
    battle.bystanders=watchers(c,target).filter(name=>name!==target);
    if(guarded) battle.fighters[0].guard=true;
    c.ext.battleMemory = {...c.ext.battleMemory, current: battle};
    onAssault=()=>openEncounter({...context,ext:c.ext},battle);
    battleId = battle.id;
  } else {
    throw Error("此举不可行。");
  }

  let evidence: Evidence[], confirmed: boolean;
  if (loot) {
    const loss = target + "在" + c.place + "发现少了" + loot + "，未见窃贼。";
    remember(c,[target],"偷窃",target,"失物，未见窃贼",loss,
      op === "cash" ? target+"摸了摸轻下来的钱袋。" : target+"摸遍衣袋，仍找不到"+loot+"。");
    evidence = [{kind:"physical", weight:1, text:loss}];
    confirmed = false;
  } else {
    ({evidence, confirmed} = recordWitnesses(c, target, op, ripped, identify));
    if (ripped) remember(c,watchers(c,target),"掉面具",target,"露出真容","面具落地，众人认出了"+c.me+"。","在场者看清了来人的脸。");
  }
  const opened = openCase({...law, shadow}, {
    crime: theft ? "theft" : "assault", round: c.round, masked: law.masked,
    identityConfirmed: confirmed, location: c.place, evidence,
    suspectAlias: confirmed ? undefined : loot ? "无名窃贼" : theft ? "蒙面窃贼" : "蒙面刺客",
    note: c.place + " · " + target + (theft ? "失窃案" : "遇刺案"),
  });
  c.ext.justice = ripped ? setMask(opened.state, false, c.round) : opened.state;
  // 先记目击行刺的证词，再记被这件事惊动的人。
  onAssault?.();
  return {line, battleId, changedItems: !!loot};
}
