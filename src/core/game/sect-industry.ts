import { appendLedger, syncMirrors, type Order } from "./orders";
import type { GameItem } from "./types";
import { setCraftWorn } from "./workshop-gear";
import { atHome, news, staffed, type SectWorld } from "./sect-state";

export function settleAccount(
  w: SectWorld,
  o: Order,
  delta: number,
  materials: Record<string, number>,
  note: string,
  actor: string,
) {
  const t = o.treasury;
  if (!Number.isSafeInteger(t.silver + delta) || t.silver + delta < 0) return false;
  for (const [name, count] of Object.entries(materials)) {
    const rest = (t.materials[name] || 0) + count;
    if (!Number.isSafeInteger(rest) || rest < 0) return false;
  }
  t.silver += delta;
  for (const [name, count] of Object.entries(materials))
    t.materials[name] = (t.materials[name] || 0) + count;
  syncMirrors(o);
  appendLedger(o, {
    round: w.round,
    kind: delta < 0 ? "expense" : delta > 0 ? "deposit" : "craft_complete",
    actor,
    silverDelta: delta,
    materialDeltas: materials,
    note,
  });
  return true;
}

// 码头只结算已存在的买卖。装船、交付、尾款分开，买方现钱与货源用尽后必须等待新的供需。
function voyage(w: SectWorld, o: Order) {
  const s = o.society!,
    m = s.market;
  const actor = staffed(w, o, "dock");
  if (!actor) return;
  if (m.status === "承运") {
    if (m.buyerCash < 10) return;
    if (!settleAccount(w, o, 10, {}, "代运到岸，货主支付运费", actor)) return;
    m.delivered += m.cargo;
    m.demand -= m.cargo;
    m.cargo = 0;
    m.profit += 6;
    m.voyages++;
    m.buyerCash -= 10;
    m.status = "待装";
    news(o, "替人送货到岸，按契领了运费。");
    return;
  }
  if (m.status === "待装") {
    const free = o.silver - m.reserve - (s.projectVote ? 4 : 0);
    if (m.supply < 10 || m.demand < 10 || m.buyerCash < 18 || free < 4) return;
    if (free < 16) {
      if (!settleAccount(w, o, -4, {}, "代运客货，先付船工及过闸费", actor)) return;
      m.cargo = 5;
      m.supply -= 5;
      m.wages += 4;
      m.status = "承运";
      return;
    }
    if (!settleAccount(w, o, -16, {}, "购桐油十桶，支付船工与过闸费", actor)) return;
    m.supplierCash += 12;
    m.wages += 4;
    m.supply -= 10;
    m.cargo = 10;
    m.paid = 0;
    m.status = "在途";
    news(o, "货船已离渡。");
    return;
  }
  if (m.status === "在途") {
    if (m.buyerCash < (m.loss ? 12 : 18)) return;
    const quantity = m.loss ? Math.floor(m.cargo / 2) : m.cargo;
    m.delivered += quantity;
    m.demand -= quantity;
    m.cargo = 0;
    const improved = s.buildings.some((b) => b.kind === "dock" && b.improvement);
    m.due = m.loss ? 12 : improved ? 30 : 26;
    m.status = "待收款";
  }
  const paid = Math.min(m.due, m.buyerCash, m.paid === 0 ? 18 : m.due);
  if (!paid || !settleAccount(w, o, paid, {}, m.paid ? "收齐或续收尾款" : "货到交割，收取货款", actor))
    return;
  m.paid += paid;
  m.buyerCash -= paid;
  m.due -= paid;
  if (m.due) {
    news(o, "货已交，余款尚未结清。");
    return;
  }
  m.voyages++;
  m.profit += m.paid - 16;
  m.status = "待装";
  news(o, m.loss ? "船货水损，折本归来。" : "船款已清，账房收了银。");
  delete m.loss;
}

export function payWorker(w: SectWorld, name: string, amount: number) {
  const sheet = w.sheets[name];
  const currency = w.ext.economy?.wallet.currency || "两";
  const row = w.items.find((i) => i.owner === name && i.category === "currency" && i.name === currency);
  const current = row?.quantity ?? Number(sheet.spiritStones ?? sheet.money ?? 0);
  const next = (Number.isSafeInteger(current) ? current : 0) + amount;
  if (row) row.quantity = next;
  else
    w.items.push({
      name: currency,
      quantity: next,
      category: "currency",
      owner: name,
      source: "宗门工钱",
      acquiredRound: w.round,
    });
  sheet.money = next;
  if (sheet.spiritStones != null) sheet.spiritStones = next;
}
function worn(
  w: SectWorld,
  o: Order,
  maker: string,
  owner: string,
  slot: "outer" | "held",
  name: string,
  day: number,
) {
  const s = o.society!;
  const serial = ++s.workshop.serial;
  const item: GameItem = {
    name,
    owner,
    quantity: 1,
    equipped: true,
    category: "equipment",
    source: o.name,
    acquiredRound: w.round,
    effect:
      slot === "held"
        ? { atk: s.buildings.some((b) => b.kind === "forge" && b.improvement) ? 5 : 3 }
        : { def: s.buildings.some((b) => b.kind === "tailor" && b.improvement) ? 2 : 1 },
    craft: {
      id: o.id + "/造物/" + serial,
      slot,
      maker,
      city: o.base,
      day,
      recipe: name,
      durability: 100,
      work: 2,
      history: [maker + "在" + o.base + (slot === "held" ? "开炉试刃合格" : "按偏好裁衣试穿")],
    },
  };
  w.sheets[owner] = setCraftWorn(w.sheets[owner], item, true);
  w.items.push(item);
  news(o, slot === "held" ? "炉中出了新刃。" : "衣坊交了新衫。");
}
function available(w: SectWorld, o: Order, slot: "outer" | "held") {
  return atHome(w, o).find(
    (n) =>
      n !== w.me &&
      !w.sheets[n].attire?.worn?.[slot]?.itemId &&
      !w.items.some((i) => i.owner === n && i.craft?.slot === slot && i.equipped),
  );
}
function forge(w: SectWorld, o: Order, day: number) {
  const s = o.society!,
    maker = staffed(w, o, "forge"),
    owner = available(w, o, "held");
  if (!maker || !owner || s.market.due > 0) return false;
  const iron = Math.min(2, o.treasury.materials.精铁 || 0);
  const fuel = Math.min(1, o.treasury.materials.炭 || 0);
  const cost = 28 - iron * 8 - fuel * 4;
  if (o.silver - s.market.reserve < cost) return false;
  if (
    !settleAccount(
      w,
      o,
      -cost,
      { 精铁: -iron, 炭: -fuel },
      "精铁与炭按缺口采买，付工钱和试刃耗材",
      maker,
    )
  )
    return false;
  s.market.supplierCash += cost - 5;
  payWorker(w, maker, 5);
  const smith = w.sheets[maker];
  smith.forgePractice = (Number(smith.forgePractice) || 0) + 1;
  if (smith.orderRole !== "artisan" && !/铸|铁|锻/.test(smith.role || "") && smith.forgePractice < 2) {
    w.items.push({
      owner: maker,
      name: "裂坯",
      quantity: 1,
      category: "other",
      source: o.name,
      acquiredRound: w.round,
    });
    news(o, "试刃见裂，匠人留下废坯。");
    return true;
  }
  worn(w, o, maker, owner, "held", s.workshop.weapon, day);
  return true;
}

function dailyWork(w: SectWorld, o: Order, day: number) {
  const s = o.society!,
    shop = s.workshop;
  const tailor = staffed(w, o, "tailor"),
    person = available(w, o, "outer");
  if (tailor && person && (o.treasury.materials.净布 || 0) > 0 && o.silver > s.market.reserve) {
    const cloth = w.sheets[person].preference;
    const color =
      typeof cloth === "string" ? cloth.match(/靛青|玄黑|朱红|墨绿|月白|素白|浅蓝/)?.[0] : null;
    if (settleAccount(w, o, -1, { 净布: -1 }, "领布裁衣", tailor)) {
      payWorker(w, tailor, 1);
      worn(w, o, tailor, person, "outer", (color || "青灰") + shop.coat, day);
    }
    return;
  }
  const worker = staffed(w, o, "forge");
  if (
    worker &&
    !w.items.some((i) => i.source === o.name && i.name === shop.tool) &&
    settleAccount(w, o, 0, { 木料: -1 }, "木工领料制具", worker)
  ) {
    w.items.push({
      owner: worker,
      name: shop.tool,
      quantity: 1,
      category: "other",
      source: o.name,
      acquiredRound: w.round,
    });
    news(o, "木作交了一件新器。");
  }
}
function kitchen(w: SectWorld, o: Order, day: number) {
  const s = o.society!,
    cook = staffed(w, o, "kitchen");
  if (!cook) return;
  const pot = w.items.find(
    (i) => i.source === o.name && i.name === s.workshop.dish && i.category === "consumable",
  );
  if (pot) {
    if (day - (s.workshop.lastMeal ?? day) >= 3 || --pot.quantity <= 0)
      w.items.splice(w.items.indexOf(pot), 1);
    else return;
  }
  if (!settleAccount(w, o, 0, { 稻米: -1 }, "领米备餐", cook)) return;
  s.workshop.lastMeal = day;
  const portions = s.buildings.some((b) => b.kind === "kitchen" && b.improvement) ? 5 : 3;
  w.items.push({
    owner: cook,
    name: s.workshop.dish,
    quantity: portions,
    category: "consumable",
    source: o.name,
    acquiredRound: w.round,
  });
}
export function industryDay(w: SectWorld, o: Order, day: number) {
  const s = o.society!,
    m = s.market;
  const farmer = staffed(w, o, "farm");
  if (day % 7 === 0 && farmer) {
    const harvest = s.buildings.some((b) => b.kind === "farm" && b.improvement) ? 8 : 5;
    settleAccount(w, o, 0, { 稻米: harvest, 净布: 1, 木料: 1 }, "收谷、织布、采木", farmer);
    // 油坊以已收货款购买布行用油制成的防水布，恢复下一批需求。
    if (m.delivered >= 10 && m.supplierCash >= 26) {
      m.supplierCash -= 26;
      m.buyerCash += 26;
      m.demand += 10;
      m.delivered -= 10;
      m.supply += 10;
    }
    if (
      (!s.buildings.some((b) => b.kind === "dock") || o.silver < 16) &&
      m.buyerCash >= 6 &&
      o.treasury.materials.稻米 > 3
    ) {
      if (settleAccount(w, o, 6, { 稻米: -2 }, "山下粮行收购余粮", farmer)) m.buyerCash -= 6;
    }
  }
  // 维护按完整营业日计算。同一时刻只检修一处，返城站始终正常。
  if (!s.maintenance) s.maintenance = day + 30;
  if (day >= s.maintenance) {
    const facility = s.buildings.find(
      (b) => b.state === "营业" && ["special", "training", "tailor"].includes(b.kind),
    );
    if (facility) {
      facility.state = "失修";
      news(o, facility.name + "暂停，等人修缮。");
    }
    s.maintenance = day + 30;
  }
  voyage(w, o);
  kitchen(w, o, day);
  if (day <= s.lastDay) return;
  const firstBlade = !w.items.some((i) => i.source === o.name && i.craft?.slot === "held");
  if (
    m.status === "待装" &&
    (firstBlade || (!s.projectVote && s.priority !== "扩建")) &&
    forge(w, o, day)
  )
    return;
  // 航次未收清时，不挪用首炉所需的周转金裁衣。
  const funded = m.voyages > 0 || !s.buildings.some((b) => b.kind === "dock");
  if (funded && !s.projectVote && o.silver > m.reserve + 4 && (s.turns > 3 || day - s.lastDay > 3))
    dailyWork(w, o, day);
}
