import type { Order } from "./orders";
import { appendEvent, type NpcEvent } from "./world-memory";
import { living, locationOf, move, roster, type SectWorld, type Violation } from "./sect-state";
import { resent } from "./world-hatred";

const fighting = /见人就砍|见人就杀|逢人必战|杀人流|遇人必战/;
const hostile = /仇视女|敌视女|拒收女|不收女|仇女|见女必杀/;
const violations = [
  { rule: /不得.{0,4}(偷|盗)|禁.{0,4}(偷|盗)/, action: /^(steal|theft|盗窃|偷窃)$/ },
  {
    rule: /不得.{0,4}(杀|伤|斗)|严禁.{0,4}(杀|伤|斗)|禁止斗殴/,
    action: /^(attack|fight|kill|袭击|杀人)$/,
  },
  { rule: /守信|背信|失约/, action: /^(promise_broken|breakPromise)$/ },
  { rule: /私传|外传/, action: /^(teach|传功|传授)$/ },
  { rule: /不得.{0,4}(交易|经商)|禁止买卖/, action: /^(trade|sell|buy)$/ },
  { rule: /禁止赠礼|禁止收礼|不得送礼/, action: /^(gift|赠礼)$/ },
  { rule: /背叛|叛门/, action: /^(betray|叛门)$/ },
];
export function violated(w: SectWorld, o: Order, e: NpcEvent) {
  // 暗中行动的旧档只记目击者。当事人没有被认出，失物、失手、传闻都不能定人。
  const identified = e.source==="shadow" && (e.action==="行刺" || e.action==="喝阵")
    && e.outcome==="交锋，已认出" && e.who.length===2 && e.who[0]!==e.target
    && e.knownBy.includes(e.who[1]);
  if (e.source==="shadow" && !identified) return;
  const action = identified ? "attack" : e.action || e.kind;
  if (
    /blocked|failed|denied|refused|未遂|失败|拒绝/.test(e.outcome || "") ||
    (!identified && ["talk", "rumor", "witness"].includes(e.kind))
  )
    return;
  const verified = o.society!.findings?.[e.id];
  if (verified && o.society!.rules.includes(verified)) return verified;
  const target = e.target || e.who[1];
  const other = w.sheets[target];
  for (const rule of o.society!.rules) {
    if (
      /同门相残|伤及同门/.test(rule) &&
      other?.orderId === o.id &&
      /^(fight|attack|kill)$/.test(action)
    )
      return rule;
    if (/不得外传|私传/.test(rule) && other?.orderId === o.id) continue;
    if (
      hostile.test(rule) &&
      /女/.test(other?.gender || other?.sex || "") &&
      /^(help|ally|heal|gift|救助|救治)$/.test(action)
    )
      return rule;
    if (
      fighting.test(rule) &&
      other &&
      other.orderId !== o.id &&
      /^(spare|surrender|放行|饶过|放过|refuseFight)$/.test(action)
    )
      return rule;
    if (violations.some((v) => v.rule.test(rule) && v.action.test(action))) return rule;
    if (rule.split(/[，,]/).some((part) => part.match(/^(?:严禁|不得|禁止)(.+)$/)?.[1] === action))
      return rule;
  }
}

function notify(w: SectWorld, o: Order, c: Violation, line: string) {
  const names = [c.actor, c.witness, o.members[0].name].filter((n) => living(w.sheets[n]));
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
    line: o.name + "：" + line,
    kind: "panel",
    who: names,
    knownBy: names,
    source: "autonomy",
    action: "sectVerdict",
    target: c.actor,
    round: w.round,
    turnId: names.includes(w.me) ? null : w.round,
  });
}

function banish(w: SectWorld, o: Order, c: Violation) {
  const s = w.sheets[c.actor];
  if (!s || s.orderId !== o.id) return;
  s.orderHistory = [...(s.orderHistory || []), "因违反「" + c.rule + "」被逐出" + o.name];
  for (const k of ["orderId", "orderLeader", "orderRole", "faction", "rank", "onGuard", "guardingSite"])
    delete s[k];
  if (o.members.some((m) => m.name === c.actor)) s.role = "前" + o.name + "门人";
  o.team = o.team.filter((n) => n !== c.actor);
  if (o.expedition) o.expedition.team = o.expedition.team.filter((n) => n !== c.actor);
  for (const site of o.sites) site.guards = site.guards.filter((n) => n !== c.actor);
  if (c.actor === w.me) w.ext.factions = w.ext.factions?.filter((m) => m.name !== o.name);
  c.stage = "expelled";
  notify(w, o, c, "收回职权，逐出门墙。");
}

function pursue(w: SectWorld, o: Order, c: Violation) {
  const s = o.society!;
  const prey = w.sheets[c.actor];
  if (!living(prey)) return;
  if (!c.hunter) {
    const hunter = roster(w, o).find(
      (n) =>
        n !== w.me &&
        !w.sheets[n].onGuard &&
        !w.sheets[n].orderHunting &&
        !w.sheets[n].injured &&
        !o.team.includes(n) &&
        locationOf(w.sheets[n]) === o.base,
    );
    if (!hunter) return;
    c.hunter = hunter;
    c.stage = "hunt";
    const targetHere = c.actor === w.me ? w.ext.places?.current : locationOf(prey);
    // 只能沿最后一次有人看见的地点追索，目标转移后不会自动获知新址。
    c.destination = targetHere === o.base ? o.base : locationOf(w.sheets[c.witness]) || o.base;
    c.due = s.turns + 1;
    w.sheets[hunter].orderHunting = c.event;
    if (c.actor === w.me) w.sheets[hunter] = resent(w.sheets[hunter], 75, "奉令追索叛门者", w.round);
    notify(w, o, c, "追缉令已下。");
  }
  if (!c.destination || s.turns < (c.due || 0)) return;
  const hunter = w.sheets[c.hunter];
  if (!living(hunter) || hunter.orderId !== o.id) return;
  if (hunter.orderHunting === c.event) {
    move(hunter, c.destination);
    delete hunter.orderHunting;
  }
  if (locationOf(hunter) !== c.destination) return;
  const targetPlace = c.actor === w.me && !w.ext.journey ? w.ext.places?.current : locationOf(prey);
  if (targetPlace !== c.destination) {
    const clue = [...(w.ext.npcEvents || [])]
      .reverse()
      .find(
        (e) =>
          e.kind === "move" &&
          e.who.includes(c.actor) &&
          e.knownBy.some((n) => n !== c.actor && w.sheets[n]?.orderId === o.id) &&
          targetPlace &&
          e.line.includes(targetPlace),
      );
    if (clue && targetPlace) {
      c.destination = targetPlace;
      c.due = s.turns + 2;
      hunter.orderHunting = c.event;
    }
    return;
  }
  if (s.raid) return;
  if (c.actor === w.me) {
    s.raid = {
      id: o.id + "-hunt-" + c.event,
      target: c.actor,
      actor: c.hunter,
      place: c.destination,
      round: w.round,
      reason: "门内追缉",
    };
  } else if (!prey.injured) {
    prey.injured = true;
    notify(w, o, c, "追兵在" + c.destination + "与被逐门人交手，被逐者负伤。");
  }
  delete c.destination;
}

export function enforceRules(w: SectWorld, o: Order, reportId?: string) {
  const s = o.society!,
    members = new Set(roster(w, o));
  for (const review of w.reviewed || []) {
    if (review.order !== o.id || !s.rules.includes(review.rule)) continue;
    const event = w.ext.npcEvents?.find((e) => e.id === review.event);
    if (
      !event ||
      !members.has(event.who[0]) ||
      !event.knownBy.some((n) => n !== event.who[0] && members.has(n))
    )
      continue;
    s.findings = { ...s.findings, [review.event]: review.rule };
  }
  for (const e of w.ext.npcEvents || []) {
    const actor = e.who[0];
    if (
      e.round > w.round ||
      e.round < (w.sheets[actor]?.orderJoinedRound ?? s.created) ||
      !members.has(actor) ||
      s.checked.includes(e.id) ||
      e.action === "sectVerdict"
    )
      continue;
    const rule = violated(w, o, e);
    if (!rule) continue;
    const witness = e.knownBy.find(
      (n) => n !== actor && members.has(n) && (n !== w.me || e.id === reportId),
    );
    if (!witness) continue;
    if (s.cases.some((c) => c.event === e.id)) continue;
    // 同场交锋每名见证人各记一份。门内只处理一案，保留每人的独立证词。
    if (e.source==="shadow" && s.cases.some(c=>{
      if(c.actor!==actor)return false;
      const first=w.ext.npcEvents?.find(x=>x.id===c.event);
      return first?.source==="shadow" && first.round===e.round && first.target===e.target && first.action===e.action;
    })) {
      s.checked=[...s.checked.slice(-799),e.id];
      continue;
    }
    s.checked = [...s.checked.slice(-799), e.id];
    if (
      witness !== w.me &&
      (w.sheets[witness].protects === actor || w.sheets[witness].reportBreaches === false)
    )
      continue;
    s.cases.push({
      event: e.id,
      actor,
      witness,
      rule,
      stage: "reported",
      since: s.turns,
      serious: /追杀|追缉|逐出|严惩|死罪|清理门户|见人就砍|杀人流/.test(o.creed) || e.action === "kill",
    });
  }
  for (const c of s.cases) {
    if (c.since >= s.turns) continue;
    if (c.stage === "reported") {
      if (!living(w.sheets[c.witness]) || w.sheets[c.witness].orderId !== o.id) {
        c.stage = "cleared";
        continue;
      }
      c.stage = "question";
      c.since = s.turns;
      notify(w, o, c, "传问：" + c.rule + "。可在堂前申辩。");
    } else if (c.stage === "question" && s.turns - c.since >= 2) {
      const evidence = w.ext.npcEvents?.find((e) => e.id === c.event);
      const repeated = s.cases.some((x) => x !== c && x.actor === c.actor && x.stage === "warned");
      c.since = s.turns;
      if (!evidence || !violated(w, o, evidence) || !living(w.sheets[c.actor])) {
        c.stage = "cleared";
        notify(w, o, c, "证据不全，暂予销案。");
      } else if (
        (c.serious || repeated) &&
        !(c.answer && /认错|赔偿|补过/.test(c.answer) && !repeated && !/追杀|死罪/.test(o.creed))
      ) {
        banish(w, o, c);
      } else {
        c.stage = "warned";
        notify(w, o, c, "记过，限期补过。");
      }
    } else if (
      (c.stage === "expelled" && /追杀|追缉|清理门户|死罪/.test(o.creed)) ||
      c.stage === "hunt"
    ) {
      pursue(w, o, c);
    }
  }
  s.cases = s.cases.filter(
    (c) => !["warned", "cleared", "expelled"].includes(c.stage) || s.turns - c.since < 90,
  );
  if (s.findings) {
    const retained = new Set(w.ext.npcEvents?.map((e) => e.id));
    for (const key of Object.keys(s.findings)) if (!retained.has(key)) delete s.findings[key];
  }
  if (
    s.raid &&
    (w.round - s.raid.round > 3 ||
      !living(w.sheets[s.raid.actor]) ||
      w.ext.places?.current !== s.raid.place)
  )
    delete s.raid;
  if (s.raid || w.ext.journey || !o.base || w.ext.places?.current !== o.base || members.has(w.me))
    return;
  const persona = w.sheets[w.me];
  if (!living(persona)) return;
  if (
    !fighting.test(o.creed) &&
    !(hostile.test(o.creed) && /女/.test(persona.gender || persona.sex || ""))
  )
    return;
  const attacker = [...members].find(
    (n) => locationOf(w.sheets[n]) === o.base && !w.sheets[n].injured && !o.team.includes(n),
  );
  if (attacker)
    s.raid = {
      id: o.id + "-gate-" + w.me + "-" + Math.floor(s.turns / 5),
      actor: attacker,
      target: w.me,
      place: o.base,
      round: w.round,
      reason: "门规拦截",
    };
}
export function deniedByCreed(creed: string, card: CardsLike) {
  return hostile.test(creed) && /女/.test(card?.gender || card?.sex || "");
}
type CardsLike = Record<string, any>;
