import type { Order, OrderPerson } from "./orders";
import { admitPlayerToOrder, evaluateCandidate } from "./orders";
import { acceptByCode } from "./sect-council";
import { living, locationOf, move, news, roster, staffed, type SectWorld } from "./sect-state";
import { payWorker, settleAccount } from "./sect-industry";
import { normalizeEconomy } from "./economy";
import { applyMoneyChanges } from "./currency";
import { appendEvent } from "./world-memory";
import { factionJournal } from "./faction-record";
import { setCraftWorn } from "./workshop-gear";

export const hostileVisits = ["窃银", "窃料", "盗宝", "擒人", "屠宗"];
export function influence(o: Order) {
  const s = o.society!;
  if (s.fallen) return 0;
  return (
    1 +
    Math.min(6, s.market.voyages) +
    (s.lineage.manuscript ? 2 : 0) +
    Math.min(4, s.lineage.students.length) +
    (s.union?.stage === "unified" ? 4 : 0) +
    Math.min(3, s.petitions?.filter((p) => p.stage === "已成").length || 0)
  );
}
export function disband(w: SectWorld, o: Order) {
  const s = o.society!;
  if (roster(w, o).length || s.fallen) return;
  s.fallen = true;
  o.recruitPolicy.openRecruit = false;
  delete s.motion;
  delete s.raid;
  for (const building of s.buildings) building.state = "停用";
  for (const guest of s.visitors || [])
    if (w.sheets[guest.actor]?.sectTrip === o.id) delete w.sheets[guest.actor].sectTrip;
  s.visitors = [];
  news(o, "山门失守，传承断绝。");
}
export function standingOf(o: Order) {
  const score = influence(o);
  return score === 0 ? "门庭已散" : score >= 10 ? "名动一方" : score >= 5 ? "远近闻名" : "初露声名";
}
export function defenders(w: SectWorld, o: Order) {
  return roster(w, o)
    .filter((n) => {
      const p = w.sheets[n];
      return (
        n !== w.me &&
        locationOf(p) === o.base &&
        !o.team.includes(n) &&
        !p.orderHunting &&
        !p.injured &&
        !p.away &&
        !p.missing &&
        !p.imprisoned &&
        !p.captive &&
        !p.battleCaptive &&
        !(p.age != null && p.age < 18)
      );
    })
    .sort((a, b) => Number(!!w.sheets[b].onGuard) - Number(!!w.sheets[a].onGuard));
}
export function theft(w: SectWorld, o: Order, actor: string, intent: string, note: string) {
  const s = o.society!;
  if (intent === "窃银") {
    const count = Math.min(5, o.silver);
    if (!count) throw Error("库中无银");
    if (actor === w.me) {
      const economy = normalizeEconomy(w.ext.economy);
      const credit = applyMoneyChanges(
        economy.wallet,
        [{ who: actor, delta: count, reason: o.name + "库银" }],
        actor,
      );
      if (credit.rejected.length || credit.next.amount - economy.wallet.amount !== count)
        throw Error("钱囊无法入账");
      w.ext.economy = { ...economy, wallet: credit.next };
    } else payWorker(w, actor, count);
    if (!settleAccount(w, o, -count, {}, "失窃库银", "库房")) throw Error("账面有变");
    return "库银失窃";
  }
  if (intent === "窃料") {
    const key = note || Object.keys(o.treasury.materials).find((k) => o.treasury.materials[k] > 0);
    if (
      !key ||
      !Object.hasOwn(o.treasury.materials, key) ||
      !settleAccount(w, o, 0, { [key]: -1 }, "库料失窃", "库房")
    )
      throw Error("未能取得原料");
    w.items.push({
      name: key,
      category: "other",
      source: o.name,
      quantity: 1,
      owner: actor,
      acquiredRound: w.round,
    });
    return "库料失窃";
  }
  if (intent === "盗宝" || intent === "领宝") {
    const item = s.vault?.[0];
    if (!item) throw Error("库中未见宝器");
    s.vault!.shift();
    item.owner = actor;
    item.acquiredRound = w.round;
    item.craft?.history.push(intent === "领宝" ? "堂上领用" : "库中失窃");
    if (intent === "领宝" && !w.sheets[actor].attire?.worn?.accessory) {
      w.sheets[actor] = setCraftWorn(w.sheets[actor], item, true);
      item.equipped = true;
    }
    w.items.push(item);
    return intent === "领宝" ? "领出" + item.name : "宝器失窃";
  }
  throw Error("所求未明");
}

export function capture(w: SectWorld, o: Order, actor: string, target: string) {
  const card = w.sheets[target];
  if (
    !living(card) ||
    card.battleCaptive ||
    card.orderId !== o.id ||
    locationOf(card) !== o.base ||
    card.imprisoned ||
    card.captive ||
    card.age < 18
  )
    throw Error("人已不在此处");
  const id = crypto.randomUUID();
  card.battleCaptive = { id, holder: actor, alias: target };
  card.onGuard = false;
  const captured = {
    name: "俘虏 · " + target,
    captiveId: id,
    owner: actor,
    bound: actor,
    quantity: 1,
    category: "quest",
    source: "山门交锋",
    acquiredRound: w.round,
  };
  w.items.push(captured);
}
export function gateAction(w: SectWorld, o: Order, intent: string, note = "") {
  const s = o.society!,
    me = w.sheets[w.me],
    current = w.ext.battleMemory?.current;
  if (
    !s ||
    !o.base ||
    w.ext.journey ||
    w.ext.places?.current !== o.base ||
    !living(me) ||
    me.captive ||
    me.battleCaptive ||
    me.imprisoned ||
    (current && !current.result)
  )
    throw Error("此刻无法进山");
  const inside = me.orderId === o.id;
  if (intent === "领宝") {
    if (!inside || (!me.orderLeader && me.orderRole !== "steward")) throw Error("须掌印人签领");
    return { message: theft(w, o, w.me, intent, note), guards: [] };
  }
  const site = o.sites.find((x) => x.name === o.base && x.status === "active");
  if (
    !hostileVisits.includes(intent) ||
    inside ||
    !site ||
    !site.discoveredBy.some((n) => n === w.me || n === "*")
  )
    throw Error("尚未探明此地");
  if (
    s.lastIntrusion?.session === w.session &&
    s.lastIntrusion.round === w.round &&
    s.lastIntrusion.actor === w.me
  )
    throw Error("本回合已动手");
  const guards = defenders(w, o);
  if (intent === "擒人") {
    const { cards } = factionJournal({
      playerName: w.me,
      sheets: w.sheets,
      ext: w.ext,
      round: w.round,
      entities: w.entities,
    });
    if (
      !cards.find((c) => c.name === o.name)?.memberCards.some((m) => m.name === note && m.alive) ||
      !guards.includes(note)
    )
      throw Error("须在场相识");
    guards.splice(guards.indexOf(note), 1);
    guards.unshift(note);
  }
  if (intent === "屠宗" && !guards.length) throw Error("山门已无应战之人");
  const stealth = /(妙手|窃术|潜行|隐身)/.test(
    [me.skill, ...(Array.isArray(me.moves) ? me.moves : [])].join(" "),
  );
  const unseen = stealth && guards.length < 3 && !guards.some((n) => w.sheets[n].onGuard);
  const combat = guards.length > 0 && (!unseen || intent === "屠宗" || intent === "擒人");
  const message = combat ? "山门示警，守山弟子迎战。" : theft(w, o, w.me, intent, note);
  s.lastIntrusion = { round: w.round, session: w.session, actor: w.me };
  news(o, message);
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
    kind: "panel",
    source: "panel",
    line: o.name + "：" + message,
    who: [w.me],
    knownBy: [w.me, ...(combat ? guards : [])],
    round: w.round,
    action: combat ? "attack" : "steal",
    outcome: combat ? "engaged" : "completed",
    turnId: null,
  });
  return { message, guards: combat ? guards.slice(0, 8) : [] };
}

export function admitVisitor(w: SectWorld, o: Order, n: string, note = "") {
  const p = w.sheets[n];
  if (
    !living(p) ||
    p.orderId ||
    p.battleCaptive ||
    p.imprisoned ||
    p.captive ||
    p.foundingConsent === false ||
    p.age < 18
  )
    return "不合入门条件";
  const person: OrderPerson = {
    name: n,
    skill:
      [p.skill, ...(p.powerPanel?.arts || []).map((a: { name: string }) => a.name)]
        .filter(Boolean)
        .join(" ") || "未习武",
    motive: note || p.goal || "拜入",
    gender: p.gender || p.sex,
    realm: p.realm || "凡人",
  };
  const refusal = acceptByCode(o, person);
  if (refusal) return refusal;
  const pool = { ...w.sheets };
  delete pool[n];
  const verdict = evaluateCandidate(o, person, pool);
  if (!verdict.accepted) return "未合招录条件";
  return "";
}

function aim(goal: string) {
  if (/拜师|投师|拜入|投奔|求入门/.test(goal)) return "拜入";
  if (/盗宝|偷宝|盗取宝物/.test(goal)) return "盗宝";
  if (/窃料|盗取材料/.test(goal)) return "窃料";
  if (/窃银|偷钱|盗取库银/.test(goal)) return "窃银";
  if (/抓人|擒人|掳人/.test(goal)) return "擒人";
  if (/灭门|屠宗/.test(goal)) return "屠宗";
  return "";
}

function encounter(w: SectWorld, o: Order, n: string, intent: string) {
  const s = o.society!,
    p = w.sheets[n];
  if (intent === "拜入") {
    if (!staffed(w, o, "hall") || admitVisitor(w, o, n)) return "门前有人投帖，未获准入。";
    admitPlayerToOrder(o, n, w.sheets, w.round, "自愿投师");
    o.applications.at(-1)!.source = "recruit";
    Object.assign(w.sheets[n], {
      quarters: "弟子房",
      foundingOath: { orderId: o.id, creed: o.creed, round: w.round, agreed: true },
    });
    return "来客经堂上核验，已拜入门下。";
  }
  const guards = defenders(w, o);
  if (!w.ext.journey && w.ext.places?.current === o.base && w.sheets[w.me]?.orderId === o.id) {
    if (!s.raid || s.raid.round < w.round - 3)
      s.raid = {
        id: o.id + "/访/" + w.round,
        target: w.me,
        actor: n,
        place: o.base,
        round: w.round,
        reason: intent,
        invader: true,
      };
    return "有人闯山，山门响起警钟。";
  }
  const guard = guards[0];
  const skill = String(p.skill || p.powerPanel?.overview || "");
  const power = (pwr: Record<string, any>) =>
    Number(pwr.merit || 0) +
    Number(pwr.powerPanel?.arts?.length || 0) +
    w.items
      .filter((i) => i.owner === pwr.name && i.equipped)
      .reduce((v, i) => v + (i.effect?.atk || 0) + (i.effect?.def || 0), 0);
  if (
    guard &&
    !(guards.length < 3 && /潜行|窃术/.test(skill) && !guards.some((g) => w.sheets[g].onGuard))
  ) {
    if (power(p) <= power(w.sheets[guard]) + guards.length) {
      p.injured = true;
      return "守门弟子击退闯山者。";
    }
    if (intent === "屠宗") {
      w.sheets[guard].dead = true;
      w.sheets[guard].alive = false;
      disband(w, o);
      return "守山弟子战死，山门告急。";
    }
    if (intent === "擒人") {
      capture(w, o, n, guard);
      return "守山弟子被来客擒走。";
    }
    w.sheets[guard].injured = true;
    if (guards.length > 1) return "来客伤人，余下守卫封住库房。";
  }
  if (intent === "擒人" || intent === "屠宗") return "闯山者扑空。";
  try {
    return theft(w, o, n, intent, "");
  } catch {
    return "库房未有损失。";
  }
}

// 只有同地，或确有航线、熟知山门的 NPC 才能动身。抵达后重新核验原卡。
export function visitors(w: SectWorld, o: Order) {
  const s = o.society!;
  if (s.fallen || !o.base) return;
  const queue = (s.visitors ??= []);
  for (const entry of [...queue]) {
    if (entry.due > s.turns) continue;
    queue.splice(queue.indexOf(entry), 1);
    const p = w.sheets[entry.actor];
    if (p && p.sectTrip === o.id) {
      delete p.sectTrip;
      if (
        locationOf(p) === entry.origin &&
        living(p) &&
        !p.injured &&
        !p.orderId &&
        !p.battleCaptive &&
        !p.captive &&
        !p.imprisoned
      )
        move(p, o.base);
    }
  }
  for (const [n, p] of Object.entries(w.sheets)) {
    if (
      n === w.me ||
      !living(p) ||
      p.orderId ||
      p.isPlayer ||
      p.injured ||
      p.away ||
      p.captive ||
      p.imprisoned ||
      p.battleCaptive ||
      p.sectTrip ||
      p.age < 18 ||
      (p.lastGateSession === w.session && p.lastGateRound >= w.round - 5) ||
      w.ext.partyMembers?.includes(n)
    )
      continue;
    const goal = String(p.goal || "");
    const intent = aim(goal);
    if (
      !intent ||
      (p.faction && !/^(散修|无门无派|无)$/.test(p.faction)) ||
      w.ext.orders?.some((x) => x !== o && goal.includes(x.name))
    )
      continue;
    const origin = locationOf(p);
    if (origin !== o.base) {
      if (
        origin !== s.town ||
        (!s.market.voyages && !p.knownSites?.some((a: { orderId: string }) => a.orderId === o.id))
      )
        continue;
      if (!goal.includes(o.name) && (w.round + n.charCodeAt(0)) % 18 >= influence(o)) continue;
      p.sectTrip = o.id;
      queue.push({ actor: n, origin, due: s.turns + 2 });
      break;
    }
    p.lastGateSession = w.session;
    p.lastGateRound = w.round;
    const line = encounter(w, o, n, intent);
    news(o, line);
    w.sheets[n].orderHistory = [...(w.sheets[n].orderHistory || []).slice(-19), o.name + "：" + line];
    break;
  }
}
