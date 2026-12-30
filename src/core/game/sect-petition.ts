import { intentOf } from "./sect-intent";
import type { Order } from "./orders";
import { artisanProfile } from "./workshop-research";
import type { CombatTrait } from "./combat-traits";
import type { GameItem } from "./types";
import { atHome, living, news, plain, staffed, type Petition, type SectWorld } from "./sect-state";
import { payWorker, settleAccount } from "./sect-industry";
import { setCraftWorn } from "./workshop-gear";
import { teach } from "./sect-council";

export const recipes = {
  器物: { shop: "forge", cost: 3, materials: { 木料: 1, 精铁: 1 }, label: "木料一、精铁一，工银三两" },
  兵器: { shop: "forge", cost: 6, materials: { 精铁: 2, 炭: 1 }, label: "精铁二、炭一，工银六两" },
  衣甲: { shop: "tailor", cost: 3, materials: { 净布: 2 }, label: "净布二，工银三两" },
  宝物: { shop: "forge", cost: 4, materials: { 木料: 2, 净布: 1 }, label: "木料二、净布一，工银四两" },
  功法: { shop: "training", cost: 3, materials: { 净布: 1 }, label: "净布一，束脩三两" },
} as const;

function remember(w: SectWorld, n: string, line: string) {
  const card = w.sheets[n];
  card.orderHistory = [...(card.orderHistory || []).slice(-19), line];
}

export function petition(w: SectWorld, o: Order, kind: string, raw: string, by = w.me) {
  const s = o.society!;
  const name = plain(raw, "", 18);
  if (!Object.hasOwn(recipes, kind) || !name || !atHome(w, o).includes(by) || s.fallen)
    throw Error("须到本门立愿");
  if (!/^[\p{Script=Han}A-Za-z0-9·]{2,18}$/u.test(name)) throw Error("请另拟名号");
  if (s.petitions?.some((p) => p.by === by && (p.stage === "待料" || p.stage === "试制")))
    throw Error("前愿尚未了结");
  if (kind === "功法" && /绝世|无双|登峰造极|天下无敌|逆练/.test(name)) throw Error("请以招式命名");
  if (kind === "功法" && w.sheets[by].moves?.includes(name)) throw Error("此法已经习得");
  const p: Petition = { kind: kind as Petition["kind"], name, by, stage: "待料", submitted: s.turns };
  const old = s.petitions || [];
  s.petitions = [
    ...old.filter((x) => x.stage === "已成" || x.stage === "中止").slice(-15),
    ...old.filter((x) => x.stage === "待料" || x.stage === "试制"),
    p,
  ];
  remember(w, by, "向" + o.name + "求制" + name);
  news(o, "堂中收下了一份新呈帖。");
  return "呈帖已收";
}

function requirements(p: Petition) {
  const base = recipes[p.kind];
  const extra = p.design?.traits.length || 0;
  return {
    shop: base.shop,
    cost: base.cost + extra,
    materials: { ...base.materials, ...(extra ? { 灵砂: extra } : {}) },
  };
}

export function orderPrice(p: Petition) {
  const { materials, cost } = requirements(p);
  return [
    ...Object.entries(materials).map(([name, count]) => name + " × " + count),
    "工银" + cost + "两",
  ].join(" · ");
}

export function shortfall(o: Order, by: string) {
  const p = o.society?.petitions?.find((p) => p.by === by && p.stage === "待料");
  if (!p) return;
  const r = requirements(p),
    prices: Record<string, number> = { 精铁: 8, 炭: 4, 木料: 2, 净布: 2, 灵砂: 3 };
  const materials: Record<string, number> = {};
  let total = 0;
  for (const [name, n] of Object.entries(r.materials)) {
    const need = Math.max(0, n - (o.treasury.materials[name] || 0));
    if (!need) continue;
    materials[name] = need;
    total += need * prices[name];
  }
  return { total, materials, wage: r.cost };
}

export function purchase(w: SectWorld, o: Order) {
  const actor = w.sheets[w.me];
  const quote = shortfall(o, w.me);
  if (!actor.orderLeader && actor.orderRole !== "steward") throw Error("须掌印人签发");
  if (!quote?.total) throw Error("余料已足");
  if (
    o.silver - quote.total - quote.wage < o.society!.market.reserve ||
    !settleAccount(w, o, -quote.total, quote.materials, "依愿单采买缺料", w.me)
  )
    throw Error("库银不足");
  o.society!.market.supplierCash += quote.total;
  return "所缺材料已入库";
}

function commission(w: SectWorld, o: Order, p: Petition) {
  const s = o.society!,
    r = requirements(p);
  const builder = p.madeBy || staffed(w, o, r.shop);
  if (!staffed(w, o, r.shop) || !builder || !atHome(w, o).includes(builder)) return false;
  if (p.by !== w.me && (s.market.due || s.projectVote || o.silver - r.cost < s.market.reserve + 4))
    return false;
  if (!atHome(w, o).includes(p.by) || o.silver - r.cost < s.market.reserve) return false;
  if (p.kind === "功法" && !staffed(w, o, "library")) return false;
  // 同门按自己的愿单采买。经营周转、待议工程和库银底线优先。
  if (p.by !== w.me && p.design) {
    const quote = shortfall(o, p.by);
    if (quote?.total) {
      if (o.silver - quote.total - r.cost < s.market.reserve + 4) return false;
      if (!settleAccount(w, o, -quote.total, quote.materials, "同门采买缺料", builder)) return false;
      s.market.supplierCash += quote.total;
    }
  }
  const materials = Object.fromEntries(Object.entries(r.materials).map(([k, n]) => [k, -n]));
  if (!settleAccount(w, o, -r.cost, materials, "领料试制" + p.name, builder)) return false;
  payWorker(w, builder, r.cost);
  p.stage = "试制";
  p.madeBy = builder;
  p.started = w.round;
  remember(w, builder, "承接" + p.name + "，材料已领");
  return true;
}

function assay(w: SectWorld, o: Order, p: Petition) {
  const maker = p.madeBy!,
    artisan = w.sheets[maker];
  const profile = artisanProfile(w, {
    city: o.base,
    keeper: maker,
    kind: p.kind === "衣甲" ? "cloth" : "sword",
    day: w.day,
    stock: {},
    orders: [],
    ready: 0,
    news: "",
  });
  const practice = Math.min(20, Math.max(0, Number(artisan.forgePractice) || 0) * 2);
  const tools = o.society!.buildings.some((b) => b.kind === recipes[p.kind].shop && b.improvement) ? 8 : 0;
  const trained =
    p.kind === "功法"
      ? Math.min(20, (artisan.powerPanel?.arts?.length || 0) * 4)
      : artisan.orderRole === "artisan"
        ? 10
        : 0;
  const ability = Math.floor((profile.skill * 2 + profile.knowledge) / 3) + practice + tools + trained;
  const traits: CombatTrait[] = [];
  for (const [index, kind] of (p.design?.traits || []).entries()) {
    const surplus = ability - (38 + index * 23);
    if (surplus >= 0) traits.push({ kind, power: Math.min(3, 1 + Math.floor(surplus / 18)) });
  }
  return { traits, ability };
}

function finish(w: SectWorld, o: Order, p: Petition) {
  const maker = p.madeBy!,
    s = o.society!;
  const artisan = w.sheets[maker];
  const { traits, ability } = assay(w, o, p);
  const signature = traits.map((t) => t.kind).join("、");
  if (p.design && ability < 25) {
    p.stage = "中止";
    p.result = p.kind === "功法" ? "推演失误，未成招" : "试制失手，材料已耗";
    artisan.forgePractice = (Number(artisan.forgePractice) || 0) + 1;
    remember(w, p.by, p.name + "，" + p.result);
    news(o, p.name + "试制未成。");
    return;
  }
  const quality = artisan.orderRole === "artisan" ? 2 : 1;
  const shop = s.buildings.find((b) => b.kind === recipes[p.kind].shop)!;
  const strength =
    quality + (shop.improvement ? 1 : 0) + Math.min(2, Math.floor((Number(artisan.forgePractice) || 0) / 4));
  if (p.kind === "功法") {
    const source = o.name + "·" + s.lineage.art + "衍式";
    teach(w, maker, p.name, source, "自创", traits);
    if (maker !== p.by) teach(w, p.by, p.name, source, "能授", traits);
    const collection = (s.manuals ??= []);
    if (!collection.some((m) => m.name === p.name)) collection.push({ name: p.name, teacher: maker, traits });
    p.result = "演练成招";
  } else {
    const weapon = p.kind === "兵器",
      treasure = p.kind === "宝物";
    const slot = weapon ? "held" : treasure || p.kind === "器物" ? "accessory" : "outer";
    const item: GameItem & { battleTraits?: CombatTrait[] } = {
      ...(p.design
        ? {
            battleTraits: traits,
            description: [
              o.name + " · " + maker + "制",
              ...(p.by === w.me ? ["所求：" + p.design.brief] : []),
              signature ? "实测：" + signature : "未验出额外效用",
            ].join("。"),
          }
        : {}),
      name: p.name,
      owner: p.by,
      quantity: 1,
      category: "equipment",
      source: o.name,
      acquiredRound: w.round,
      effect: weapon ? { atk: strength + 2 } : p.kind === "器物" ? {} : { def: strength },
      craft: {
        id: o.id + "/愿/" + ++s.workshop.serial,
        slot,
        maker,
        city: o.base,
        day: w.day,
        recipe: p.name,
        durability: 100,
        work: 2,
        history: [maker + "依" + o.name + "图谱制成"],
      },
    };
    artisan.forgePractice = (Number(artisan.forgePractice) || 0) + 1;
    if (treasure) {
      delete item.owner;
      (s.vault ??= []).push(item);
      p.result = "封存入库";
    } else {
      const free =
        !w.sheets[p.by].attire?.worn?.[slot] &&
        !w.items.some((i) => i.owner === p.by && i.equipped && i.craft?.slot === slot);
      if (free) {
        item.equipped = true;
        w.sheets[p.by] = setCraftWorn(w.sheets[p.by], item, true);
      }
      w.items.push(item);
      p.result = free ? "已穿戴" : "收入行囊";
    }
  }
  if (p.design) {
    const missing = p.design.traits.filter((t) => !traits.some((v) => v.kind === t));
    p.result +=
      " · " + (signature || "未验出额外效用") + (missing.length ? " · 未成：" + missing.join("、") : "");
  }
  p.stage = "已成";
  remember(w, p.by, p.name + "，" + p.result);
  news(o, p.name + "，" + p.result + "。");
}

// 每一件都要实际领料，已领料的订单跨日不二次扣款。
export function workPetitions(w: SectWorld, o: Order) {
  const s = o.society!;
  if (s.fallen) return;
  if (s.turns >= 6 && s.turns % 6 === 0) {
    const people = atHome(w, o).filter(
      (n) => n !== w.me && !s.petitions?.some((p) => p.by === n && p.stage !== "已成" && p.stage !== "中止"),
    );
    const by = people.length ? people[(s.turns / 6 - 1) % people.length] : undefined;
    if (by) {
      const card = w.sheets[by];
      const aim = String(card.goal || "");
      const goal = /掌法|功法|心法|裁衣|甲|神兵|刀剑|软剑|兵器|长剑|短刀/.test(aim)
        ? aim
        : aim + " " + String(card.preference || "");
      const { matches } = intentOf(goal);
      const kind = /掌法|心法|功法|练武|求学/.test(goal)
        ? "功法"
        : /裁衣|窄袖|绸|护甲|衣甲/.test(goal)
          ? "衣甲"
          : /神兵|刀剑|软剑|兵器|长剑|短刀/.test(goal) && (matches.length || o.treasury.materials.精铁 >= 2)
            ? "兵器"
            : "宝物";
      const title =
        kind === "功法"
          ? "听涛掌"
          : kind === "兵器"
            ? goal.includes("软剑")
              ? "软剑"
              : "护山剑"
            : kind === "衣甲"
              ? "行衣"
              : "护身玉牌";
      const name = o.name.slice(0, 8) + "·" + title;
      if (
        !s.petitions?.some((p) => p.by === by && p.name === name) &&
        !card.moves?.includes(name) &&
        /^[\p{Script=Han}A-Za-z0-9·]+$/u.test(name)
      ) {
        petition(w, o, kind, name, by);
        if (matches.length) s.petitions!.at(-1)!.design = { brief: name, traits: matches.slice(0, 4) };
      }
    }
  }
  for (const p of s.petitions || []) {
    if (p.stage === "已成" || p.stage === "中止") continue;
    if ([p.by, p.madeBy].some((n) => n && (!living(w.sheets[n]) || w.sheets[n].orderId !== o.id))) {
      p.stage = "中止";
      p.result = "人已离门";
      continue;
    }
    if (p.stage === "待料") {
      if (commission(w, o, p)) break;
      continue;
    }
    if (
      w.round === (p.started ?? w.round) ||
      !atHome(w, o).includes(p.madeBy!) ||
      !atHome(w, o).includes(p.by) ||
      !staffed(w, o, recipes[p.kind].shop)
    )
      continue;
    if (p.kind === "功法" && !staffed(w, o, "library")) continue;
    finish(w, o, p);
  }
}
