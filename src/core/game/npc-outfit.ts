import { normalizeAttire, removeSlot, wearItem, type AttireSlot } from "./attire";
import { seedBoons } from "./boon";
import type { Grant } from "./boon-receipt";
import { publicItemName } from "./card-loadout";
import { cardGender, normalizeGender } from "./character-gender";
import { dressCard, outfitField } from "./npc-profile-seed";
import type { GameItem } from "./types";

type Card = Record<string, any>;
type Sheets = Record<string, Card>;
const slots = new Set(["held", "armor", "accessory", "outer", "top", "bottom", "shoes"]);

function physical(card?: Card) {
  return card && !card.dead && !card.status?.dead && (!card.companion || card.companion.embodied && card.companion.beside);
}

function itemSlot(item: GameItem) {
  const slot = item.craft?.slot || item.slot;
  return slot === "weapon" ? "held" : slot;
}

function usable(item: GameItem, who: string) {
  return item.owner === who && item.quantity > 0 && !item.damaged && !item.tradeLot &&
    (item.craft?.durability ?? item.durability ?? 1) > 0 && slots.has(itemSlot(item) || "");
}

export function outfitContext(sheets: Sheets, present: string[], items: GameItem[]) {
  const actors = present.filter(name => physical(sheets[name])).slice(0, 8);
  if (!actors.length) return "";
  const rows = actors.map(who => {
    const attire = normalizeAttire(sheets[who].attire);
    const options: unknown[][] = items.filter(i => usable(i, who) && !i.hidden).map(i => [itemSlot(i), i.name, i.effect]);
    for (const [slot, name] of Object.entries(attire.off)) if (slots.has(slot)) options.push([slot, name]);
    const pack = items.filter(i => i.owner === who && !i.hidden && !i.equipped && i.quantity > 0)
      .map(i => i.name).slice(0, 10);
    return [who, options.slice(0, 12), pack];
  });
  return "\n在场人物、可换装备（槽位、品名、效用）与本人行李（玩家未必知晓，只有实际展示或探查成功后才写出物名）" + JSON.stringify(rows) +
    "。各人可按性格、关系、天气、战况、装备优劣或劝说自主决定，能拒绝。正文明确写本人穿上、换上、拿起或脱下的品名后，才在同一份 world_patch 填 npcGear 数组。每项 {who,slot,wear:品名} 或 {who,slot,remove:当前品名}，不替主角决定。\n";
}

export function cardBrief(sheets: Sheets, priority: string[]) {
  const names = [...new Set([...priority, ...Object.keys(sheets)])]
    .filter(n => physical(sheets[n]) && (!cardGender(sheets[n]) || sheets[n].autoOutfit))
    .slice(0, 6);
  if (!names.length) return "";
  const rows = names.map(name => {
    const c = sheets[name];
    return [name, c.title || c.role, cardGender(c), String(c.appearance || c.background || "").slice(0,100)];
  });
  return "\n角色卡写手随本次填表，在同一份 world_patch 的 profiles 数组补全这些人物，勿在正文复述或安排登场。每项 {name,gender:男或女或其他,outfit}。以本人设定为准，资料不足才结合人物背景设计，已有性别原样保留。" +
    outfitField + JSON.stringify(rows) + "\n";
}

export function applyProfiles(sheets: Sheets, raw: unknown) {
  if (!Array.isArray(raw)) return;
  for (const row of raw.slice(0, 6)) {
    const name = row?.name;
    if (typeof name !== "string" || !Object.hasOwn(sheets, name) || !physical(sheets[name])) continue;
    const card = sheets[name];
    const gender = cardGender(card) || normalizeGender(row.gender);
    const next = gender && gender !== card.gender ? { ...card, gender } : card;
    const outfit = row.outfit && typeof row.outfit === "object" && !Array.isArray(row.outfit) ? row.outfit : undefined;
    sheets[name] = dressCard(next, outfit);
    if (!card.kitIssued && Array.isArray(row.initialPack)) sheets[name].initialPack = row.initialPack;
  }
}

function confirmed(narrative: string, who: string, name: string, removing: boolean) {
  return narrative.split(/[。！？\n]/).some(line => {
    const index = line.indexOf(who);
    if (index < 0 || /劝|请|建议|希望|要他|要她|[“「"]/.test(line.slice(0, index))) return false;
    const action = line.slice(index + who.length, index + who.length + 90);
    if (!action.includes(name) || /拒绝|不肯|不愿|不想|不穿|不换|没有|并未|打算|准备|试图|劝说|假如|如果|能否|[“「"]/.test(action)) return false;
    return removing ? /脱下|卸下|放下|摘下|收起|解下|取下/.test(action) :
      /换上|穿上|披上|戴上|拿起|握住|提起|佩上|系上|装备上/.test(action);
  });
}

export function applyNpcGear(input: {sheets: Sheets; items: GameItem[]; present: string[]; hero: string; narrative: string; round?: number}, raw: unknown) {
  const changes: string[] = [];
  if (!Array.isArray(raw)) return changes;
  const { sheets, items, present, hero, narrative } = input;
  for (const row of raw.slice(0, 12)) {
    const who = row?.who;
    const slot: AttireSlot = row?.slot;
    const name = row?.wear || row?.remove;
    if (!slots.has(slot) || !publicItemName(name) || !present.includes(who) || who === hero ||
        !Object.hasOwn(sheets, who) || !physical(sheets[who]) || !!row.wear === !!row.remove) continue;
    if (!confirmed(narrative, who, name, !!row.remove)) continue;
    const card = dressCard(sheets[who]);
    const attire = normalizeAttire(card.attire);
    const old = attire.worn[slot];
    const candidates = items.filter(i => i.owner === who && itemSlot(i) === slot && i.name === name);
    if (row.remove) {
      if (old?.name !== name) continue;
    } else {
      if (old?.name === name || candidates.length > 1) continue;
      if (candidates.length ? !usable(candidates[0], who) : attire.off[slot] !== name || !!attire.offIds?.[slot]) continue;
    }
    // 建卡衣服最初只存在穿戴表。第一次取下实物才进入本人的包，已有编号的装备沿用原件。
    if (old && !old.itemId && !items.some(i => i.owner === who && i.name === old.name)) {
      items.push({ owner:who, name:old.name, slot, source:"原有穿戴", quantity:1,
        category:"equipment", acquiredRound:input.round ?? 0, equipped:false });
    }
    const item = candidates[0];
    const next = row.remove ? removeSlot(attire, slot) : wearItem(attire, slot, name, item?.craft?.id || item?.fieldItemId);
    if (!row.remove && next.offIds) delete next.offIds[slot];
    for (const i of items) {
      if (i.owner === who && itemSlot(i) === slot) i.equipped = !row.remove && i === item;
    }
    sheets[who] = { ...card, attire: next };
    changes.push(who + (row.remove ? "卸下" : slot === "held" ? "拿起" : "穿上") + name);
  }
  return changes;
}

// 章节继承走既有背包。只有全新首章才可重新取原卡，绝不从旧回合的奖励池复制物品。
export function restartBag(raw: unknown, hero: string, card: Card | undefined, session: string, chapter: number): Grant[] {
  const sessions = card?.boonLedger?.sessions;
  if (chapter !== 1 || !hero || card?.boonStart || !Array.isArray(sessions) || !sessions.length ||
    sessions.some(s => s.id === session)) return [];
  try {
    const snapshot = typeof raw === "string" ? JSON.parse(raw) : structuredClone(raw);
    if (!snapshot?.characters?.some((c: Card) => c.name === hero)) return [];
    return seedBoons(snapshot, hero)[hero]?.boonStart || [];
  } catch {
    return [];
  }
}

// 普通行李与上身装备分别落账。领过一次后送完、用完也不补发。
function dailyItems(card: Card) {
  const text = [card.title, card.role, card.faction, String(card.background || "").slice(0,120)].join(" ");
  if (/星舰|赛博|飞船|机甲|公司|学校|都市|现代/.test(text)) return ["随身终端","便签本","纸巾","钥匙扣"];
  if (/掌柜|商人|账房|行商/.test(text)) return ["小算盘","货单","炭笔","印泥"];
  if (/医师|大夫|郎中|医女|药师/.test(text)) return ["针囊","药方","纱布","小药瓶"];
  if (/书生|翰林|文士|先生/.test(text)) return ["线装书","墨条","书签","竹笔"];
  if (/皇帝|教皇|王府|世子|公主|王妃|贵人/.test(text)) return ["名帖","绢帕","小香囊","漆盒"];
  if (/镖师|剑客|侠客|护卫|军士/.test(text)) return ["火折子","水囊","行路图","磨刀石"];
  if (/修士|修仙|金丹|元婴|宗主|仙门|筑基/.test(text)) return ["空玉瓶","符纸","修行札记","小布囊"];
  return ["手巾","水壶","针线包","小木梳"];
}

export function issueKits(sheets: Sheets, items: GameItem[], hero: string, round: number) {
  let changed = false;
  for (const [who, card] of Object.entries(sheets)) {
    if (who === hero || !physical(card) || card.kitIssued || card.companion || card.isPlayer || card.encounterView) continue;
    if (!card.castMember && !card.authored && !card.fromWish && !card.initialPack && !card.memoryPolicy) continue;
    const dressed = dressCard(card);
    const owned = items.filter(i => i.owner === who && i.quantity > 0);
    const attire = normalizeAttire(dressed.attire);
    const worn = new Set(Object.values(attire.worn).map(i => i.name));
    if (!owned.length) {
      const authored = Array.isArray(dressed.initialPack) ? dressed.initialPack.filter((s: unknown) =>
        publicItemName(s) && s.length <= 18 && !/货币|灵石|银两|黄金|神兵|神器|奖励|未获得|未知|未详/.test(s)) : [];
      const pack: string[] = authored.length ? authored.slice(0, 6) : dailyItems(dressed);
      for (const name of new Set(pack)) {
        if (worn.has(name)) continue;
        items.push({ owner: who, name, source: "随身旧物", acquiredRound: round, category: "other", quantity: 1 });
      }
    }
    for (const slot of ["held","armor","accessory","outer"] as const) {
      if (attire.off[slot]) continue;
      const options = owned.filter(i => usable(i, who) && !i.hidden && itemSlot(i) === slot);
      const current = attire.worn[slot];
      const item = options.find(i => i.equipped) || options.find(i => i.name === current?.name)
        || (dressed.autoOutfit || !current ? options[0] : undefined);
      if (!item || (current?.itemId && current.itemId !== item.craft?.id && current.itemId !== item.fieldItemId)) continue;
      item.equipped = true;
      attire.worn[slot] = { name: item.name, slot, state: "worn", itemId: item.craft?.id || item.fieldItemId };
    }
    sheets[who] = { ...dressed, attire, kitIssued: true };
    delete sheets[who].initialPack;
    changed = true;
  }
  return changed;
}
