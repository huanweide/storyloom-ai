import type { GameExtensions } from "./session-extensions";
import { buildFactionCardView, factionLoreOf } from "./faction-lore";
import { parseWorldCard, worldCardFactionNames } from "./faction-world";
import { acquaintancesOf, deriveAcquaintanceEdges, mergeAcquaintanceEdges } from "./world-acquaintance";
import { buildFactionsContext, factionNameOf, type FactionInfo } from "./world-factions";

type Sheet = Record<string, unknown>;
interface Evidence {
  playerName: string;
  round: number;
  ext: GameExtensions;
  sheets: Record<string, Sheet>;
  snapshot?: unknown;
  entities?: unknown;
}

const head = /^(?:掌门|宗主|阁主|宫主|殿主|楼主|寨主|府主|谷主|教主|帮主|盟主|家主|门主|首领)$/;
const privateText = /[%％]|百分之|(?:[\d０-９零〇一二两三四五六七八九十百千万亿]+[余多来]?[名人位口众骑家户]|[共计总有达][\d０-９零一二两三四五六七八九十百千万]+)|暗谋|阴谋|密谋|密令|暗线|潜伏|卧底|暗杀|暗中|秘辛|秘密|计划|谋划|图谋|意图|筹划|埋伏|突袭|夜袭|伏击|策反|内应|刺杀|夺权|叛变|后台/;
const appointment = /掌门|宗主|阁主|长老|执事|帮主|楼主|堂主|宫主|盟主|护法|首领|出任|担任|升任|接任|掌管|改投|叛出/;
const textOf = (value: unknown) => typeof value === "string" ? value.trim() : "";

function position(sheet: Sheet, faction: string) {
  const tag = sheet.orderLeader ? "首领" : sheet.orderRole === "guard" ? "把守"
    : sheet.orderRole === "artisan" ? "匠师" : sheet.orderRole === "steward" ? "管事" : "";
  const labels = [sheet.rank, sheet.position, sheet.title, sheet.role, sheet.identity]
    .map(value => textOf(value).replace(faction, "").replace(/^的/, "").trim())
    .filter(value => /^[\p{L}·]{1,12}$/u.test(value) && !/^(男主角?|女主角?|反派|主角|配角|路人|NPC|未知|未详|无)$/.test(value));
  const title = labels[0] || tag || "门人";
  return { title, role: tag && tag !== title && !head.test(title) ? tag : "" };
}

// 只读当前身份。旧背景、同门传记和世界卡的出场名单都不能证明当前归属。
function affiliation(sheet: Sheet): string {
  const explicit = [sheet.faction, sheet.sect, sheet.affiliation, sheet.organization, sheet.门派].map(textOf).find(Boolean);
  if (explicit) return factionNameOf(explicit);
  for (const field of [sheet.title, sheet.role, sheet.identity]) {
    const match = textOf(field).match(/^([\p{L}]{1,10}(?:宗|门|宫|阁|派|堂|府|楼|帮|盟|谷|教))的?(?:掌门|宗主|阁主|长老|执事|弟子|门人|帮主|楼主|堂主|宫主|护法)$/u);
    if (match) return factionNameOf(match[1]);
  }
  return "";
}

function collect(input: Evidence) {
  const { playerName, ext, round, snapshot, sheets } = input;
  const events = (ext.npcEvents || []).filter(e => e.round <= round &&
    (e.knownBy.includes(playerName) || e.knownBy.includes("众人") || e.knownBy.includes("*")));
  const edges = mergeAcquaintanceEdges(ext.acquaintances || [], deriveAcquaintanceEdges({
    playerName, round, setup: snapshot, present: (ext.places as { present?: unknown })?.present,
    threads: ext.threads, events, socialLog: ext.socialLog, links: ext.links,
  }));
  const known = new Set([...acquaintancesOf(edges, playerName), playerName]);
  const names = new Set<string>();
  const clues = new Set<string>();
  function add(value: unknown) {
    const name = textOf(value);
    if (name.length >= 2 && name.length <= 24 && !privateText.test(name) && !/[\n，。！？]/.test(name)) names.add(name);
  }
  const visibleOrders=ext.orders?.filter(o=>!o.society?.hidden||o.society.announced||
    o.sites.some(site=>site.discoveredBy.includes(playerName)||site.discoveredBy.includes("*"))||
    o.base===ext.places?.current);
  for (const list of [ext.factions, ext.factionLore, visibleOrders]) {
    for (const item of list || []) add(item.name);
  }
  for (const entity of Array.isArray(input.entities) ? input.entities : []) {
    if (entity?.hidden || entity?.visible === false || entity?.firstSeenRound > round) continue;
    if (entity?.type === "faction" || entity?.type === "势力") {
      add(entity.name);
      clues.add(textOf(entity.name));
    }
    if (entity?.type === "character" || entity?.type === "角色") known.add(textOf(entity.name));
  }
  const people = new Map<string, Sheet>();
  const ambiguous = new Set<string>();
  for (const [key, sheet] of Object.entries(sheets || {})) {
    if (!sheet || typeof sheet !== "object" || Array.isArray(sheet)) continue;
    const name = textOf(sheet.name) || key.trim();
    if (people.has(name)) ambiguous.add(name);
    people.set(name, sheet);
  }
  const world = parseWorldCard(snapshot);
  const worldPeople = new Set<string>();
  for (const person of world.characters) {
    if (worldPeople.has(person.name)) ambiguous.add(person.name);
    worldPeople.add(person.name);
  }
  const hidden = new Set([...people.keys(), ...worldPeople]);
  const mentioned = new Set(worldCardFactionNames(world));
  for (const sheet of people.values()) mentioned.add(affiliation(sheet));
  mentioned.delete("");
  // 同一条线索出现全称时，不能连尾部同名的短门派一起揭露。
  const candidates = [...mentioned].sort((a, b) => b.length - a.length);
  for (const event of events) {
    let line = event.line;
    for (const name of candidates) {
      if (!line.includes(name)) continue;
      add(name);
      clues.add(name);
      line = line.replaceAll(name, " ");
    }
  }
  const infos = new Map<string, FactionInfo>();
  const publicSheets: Record<string, Sheet> = Object.create(null);
  for (const [name, sheet] of people) {
    if (ambiguous.has(name) || sheet.hidden === true || sheet.visible === false || sheet.isHidden === true ||
        !name || /^(众人|某人|无名氏|未详|未知|匿名|路人|弟子|门人|守卫|掌门|长老|主角)$/.test(name)) continue;
    const faction = affiliation(sheet);
    if (!faction) continue;
    const order = ext.orders?.find(o => o.name === faction);
    if (order && (sheet.orderId ? sheet.orderId !== order.id : !order.members.some(m => m.name === name))) continue;
    const evidence = clues.has(faction) && events.some(e =>
      e.line.includes(faction) && e.line.includes(name) && e.who.includes(name));
    const rumors = order?.rumoredMembers[playerName];
    if (!known.has(name) && !evidence && !(Array.isArray(rumors) && rumors.includes(name))) continue;
    if (name === playerName && !ext.factions?.some(m => m.name === faction)) continue;
    add(faction);
    hidden.delete(name);
    const info: FactionInfo = infos.get(faction) || { name: faction, members: [], leaders: [] };
    const { title, role } = position(sheet, faction);
    const alive = !sheet.dead && sheet.alive !== false && sheet.currentStatus !== "dead";
    publicSheets[name] = { title, role, faction, alive };
    info.members.push(name);
    if (alive && (sheet.orderLeader || head.test(title))) info.leaders.push(name);
    infos.set(faction, info);
  }
  hidden.delete(playerName);
  for (const order of ext.orders || []) {
    for (const site of order.sites) {
      if (!site.discoveredBy.includes(playerName) && !site.discoveredBy.includes("*")) hidden.add(site.name);
    }
    if (order.ambition) hidden.add(order.ambition);
    if (order.mission) hidden.add(order.mission);
    for (const member of order.members) {
      if (!publicSheets[member.name] && member.name !== playerName) hidden.add(member.name);
    }
  }
  const forbidden = [...hidden].filter(Boolean);
  const safe = (value?: string) => {
    const compact = textOf(value).replace(/\s+/g, "");
    return !privateText.test(compact) && !forbidden.some(n => compact.includes(n));
  };
  // 任免由当前名册核实，旧风闻与自由文本不作第二份职务表。
  const publicNote = (value: string) => safe(value) && !appointment.test(value);
  return { names, clues, infos, events, publicSheets, safe, publicNote };
}

export function factionJournal(input: Evidence) {
  const { ext, playerName } = input;
  const { names, clues, infos, events, publicSheets, safe, publicNote } = collect(input);
  const cards = [...names].filter(safe).map(name => {
    const info = infos.get(name) || { name, members: [], leaders: [] };
    const lore = factionLoreOf(ext.factionLore, name);
    const view = buildFactionCardView({
      info, playerName, knownNames: info.members, sheets: publicSheets,
      lore: [{ ...lore, leader: info.leaders.includes(lore.leader || "") ? lore.leader : undefined }],
      mine: ext.factions, events, socialLog: ext.socialLog, promises: ext.promises,
    });
    // 白名单组装，避免世界条目、人物底稿和精确人数沿嵌套字段返回。
    const facts = view.facts.filter(f => publicNote(f.text) || (f.kind === "deed" && f.text.startsWith(playerName + "投帖") && safe(f.text)));
    const summary = (value: string) => publicNote(value) && !facts.some(f => f.text === value) ? value : "";
    return {
      name, leader: view.leader, leaders: info.leaders, members: info.members, knownMembers: info.members,
      memberCards: view.memberCards.map(m => ({ ...m, title: safe(m.title) ? m.title : "门人" })),
      standing: view.standing, rank: view.rank, member: view.member,
      selfImage: summary(view.selfImage), outsiderView: summary(view.outsiderView), creed: summary(view.creed),
      facts, applications: view.applications.filter(a => safe(a.reason) && safe(a.task) && safe(a.note)),
      deeds: view.deeds.filter(d => safe(d.line)), contribution: view.contribution,
    };
  });
  return { cards, safe, publicNote, events, clues };
}

export function factionRecords(input: Evidence) {
  return factionJournal(input).cards;
}

export function factionRecall(input: Evidence): string {
  if (!input.playerName) return "";
  const identity = buildFactionsContext(input.ext.factions, input.playerName);
  const { cards,safe }=factionJournal(input);
  const rows = cards.slice(-16).map(card => {
    const people = card.memberCards.slice(0, 8).map(m => m.name + "·" + m.title + (m.alive ? "" : "（故）"));
    const notes = card.facts.slice(-3).map(f => (f.kind === "outsider" ? "听说" : "记得") + f.text);
    const order=input.ext.orders?.find(o=>o.name===card.name);
    const society=order?.society;
    const local=order?.base&&order.base===input.ext.places?.current&&!input.ext.journey;
    const memory=card.standing==="member"?society?.minutes?.slice(-2).map(m=>m.proposal+"，"+m.decision):[];
    const context=society&&(local||card.standing==="member")?
      [...society.rules,...(memory||[]),...(card.standing==="member"?[...society.news.slice(-2),society.motion?.subject]:[])].filter(v=>v&&safe(v)).join("；"):"";
    return [card.name, context, people.join("、"), card.creed, card.selfImage, card.outsiderView, ...notes].filter(Boolean).join("｜");
  });
  return [identity, rows.length ? "【势力见闻】传闻仍待核实，未见者不补名册。\n" + rows.join("\n").slice(0, 1200) : ""].filter(Boolean).join("\n");
}
