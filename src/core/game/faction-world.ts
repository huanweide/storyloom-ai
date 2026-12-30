/**
 * 世界卡 × 势力（v3.42.0）—— 把世界卡里的势力/阵营信息与人物卡里的势力对起来。
 *
 * 两套来源各管一层，互补、不互相覆盖：
 *   世界卡（sourceSnapshot：简介 / 设定条目 lore / 世界人物 characters / 地域链 geoChain）——
 *     是一股势力在「设定层面」本来的样子：山门与地理、门规铁律、相关秘闻、谁是主事的、跟谁有牵连。
 *     这是信息本身，不随玩家知不知道而变。
 *   人物卡（saga.characterSheets，由故事推演长出来）——
 *     是「此刻」的样子：如今谁还在门里、挂着什么职司、什么性子、是死是活。
 *   人物卡上写着「无门无派」而世界卡明写他是某阁剑尊的 —— 以世界卡这份信息为准（互补）。
 *   玩家「打听到的」认知（ext.factionLore）仍只在 faction-lore.ts 里，是第三层，不混进这里。
 *
 * 纯函数、零依赖、可单测。
 */

import type { FactionInfo } from "./world-factions";

export interface WorldCardLoreEntry {
  title: string;
  content: string;
  category: string;
  keys: string[];
}

export interface WorldCardCharacter {
  name: string;
  role: string;
  background: string;
  relations: string[];
}

export interface WorldCardShape {
  bookName: string;
  synopsis: string;
  lore: WorldCardLoreEntry[];
  characters: WorldCardCharacter[];
  geoChain: string[];
}

/** 势力名：以这些字收尾的专名才算（「九霄修仙界」「太阴真经」这类不是势力） */
const ORG_NAME_RE = /^[\u4e00-\u9fa5]{1,10}(?:宗|门|宫|阁|殿|谷|族|域|派|教|堂|府|楼|盟|帮)$/;

/** 世界人物正文里「某某宗少主 / 某某阁剑尊」这类说法：从标点或句首起抠出势力名 */
const PROSE_FACTION_RE =
  /(?:^|[，。；、：:！？\s“”"'（(])([\u4e00-\u9fa5]{2,8}?)(?:之主|掌门|宗主|宫主|阁主|殿主|谷主|教主|帮主|盟主|家主|峰主|长老|剑尊|刀尊|魔尊|尊主|族长|首领|统领|少主|少宗主|少宫主|少阁主)/g;

/** 提到势力名之后，能说明「这人是门里人」的职分字眼（{0,2} 个字的前缀如「外院」「大」「外门」） */
const ROLE_TAIL =
  "(?:之主|掌门|宗主|宫主|阁主|殿主|谷主|教主|帮主|盟主|家主|峰主|长老|剑尊|刀尊|魔尊|尊主|族长|首领|统领|少主|少宗主|少宫主|少阁主|弟子|门人|门中人|门下|执事|管事|侍女|护卫|护法|供奉|客卿|弟子堂|分坛|分舵)";
/** 能说明「这是主事的」的职分（少主不算——那是继承人，不是当下的主） */
const LEADER_TAIL =
  "(?:之主|掌门|宗主|宫主|阁主|殿主|谷主|教主|帮主|盟主|家主|峰主|长老|剑尊|刀尊|魔尊|尊主|族长|首领|统领)";

export type WorldEntryRole = "seat" | "rule" | "lore";
export const WORLD_ENTRY_ROLE_LABEL: Record<WorldEntryRole, string> = {
  seat: "舆图 · 山门",
  rule: "门规 · 禁令",
  lore: "设定 · 秘闻",
};

export interface FactionWorldEntry {
  title: string;
  content: string;
  category: string;
  categoryLabel: string;
  role: WorldEntryRole;
}

export interface FactionWorldFigure {
  name: string;
  role: string;
  /** 世界卡人物正文里提到这股势力的那一句 */
  note: string;
  isLeader: boolean;
}

export interface FactionWorldDossier {
  name: string;
  aliases: string[];
  /** 世界卡里写明的主事人（没有就 ""） */
  leader: string;
  /** 「魔域·万骨渊」这种写法里 · 后面的所在 */
  seat?: string;
  /** 主条目摘要（地理/山门那条；没有就取第一条） */
  brief: string;
  entries: FactionWorldEntry[];
  figures: FactionWorldFigure[];
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown, max = 4000): string {
  return String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function cleanName(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, "").trim().slice(0, 24);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function roleRe(alias: string, tail: string): RegExp {
  return new RegExp(`${escapeRe(alias)}[\\u4e00-\\u9fa5]{0,2}?${tail}`);
}

const CATEGORY_LABEL: Record<string, string> = {
  geography: "地理 · 舆图",
  custom: "设定 · 秘闻",
  faction: "势力",
  organization: "势力",
  character: "人物",
  history: "史事",
  item: "物品",
  rule: "规矩",
};

export function worldCategoryLabel(raw: string): string {
  const k = String(raw || "").trim().toLowerCase();
  if (!k) return "设定";
  return CATEGORY_LABEL[k] || String(raw).trim().slice(0, 12);
}

/** 一股势力的称呼：全名，加上（够长时）截尾两字的简称——「玄天神宫」也叫「神宫」，「天山剑阁」也叫「剑阁」。 */
export function factionAliases(name: string): string[] {
  const n = cleanName(name);
  if (!n) return [];
  const out = [n];
  if (n.length >= 4) {
    const tail = n.slice(-2);
    if (tail !== n) out.push(tail);
  }
  return out;
}

/** 把 sourceSnapshot（未知形状）读成世界卡形状；坏数据不炸。 */
export function parseWorldCard(snapshot: unknown): WorldCardShape {
  // 库里 sourceSnapshot 可能是字符串（JSON 文本）也可能是已解析的对象——两种都认
  let src: unknown = snapshot;
  if (typeof src === "string") {
    try {
      src = JSON.parse(src);
    } catch {
      src = null;
    }
  }
  const r = asRec(src);
  if (!r) {
    return { bookName: "", synopsis: "", lore: [], characters: [], geoChain: [] };
  }
  const lore: WorldCardLoreEntry[] = [];
  for (const item of Array.isArray(r.lore) ? r.lore : []) {
    const o = asRec(item);
    if (!o) continue;
    const title = str(o.title, 80);
    const content = str(o.content, 3000);
    if (!title && !content) continue;
    lore.push({
      title,
      content,
      category: str(o.category, 30),
      keys: Array.isArray(o.keys) ? o.keys.map((k) => str(k, 40)).filter(Boolean) : [],
    });
  }
  const characters: WorldCardCharacter[] = [];
  for (const item of Array.isArray(r.characters) ? r.characters : []) {
    const o = asRec(item);
    if (!o) continue;
    const name = str(o.name, 30);
    if (!name) continue;
    characters.push({
      name,
      role: str(o.role, 30),
      background: str(o.background, 2000),
      relations: Array.isArray(o.relations) ? o.relations.map((x) => str(x, 200)).filter(Boolean) : [],
    });
  }
  return {
    bookName: str(r.bookName, 80),
    synopsis: str(r.synopsis, 2000),
    lore,
    characters,
    geoChain: Array.isArray(r.geoChain) ? r.geoChain.map((g) => str(g, 40)).filter(Boolean) : [],
  };
}

function figureText(c: WorldCardCharacter): string {
  return `${c.background}。${c.relations.join("；")}`;
}

function noteSentence(text: string, aliases: string[]): string {
  const parts = text.split(/[。；;\n]/).map((s) => s.trim()).filter(Boolean);
  const hit = parts.find((s) => aliases.some((a) => s.includes(a)));
  return (hit || parts[0] || "").slice(0, 90);
}

function mentionsOrganization(text: string, aliases: string[]): boolean {
  return aliases.some((a) => roleRe(a, ROLE_TAIL).test(text));
}

function mentionsLeader(text: string, aliases: string[]): boolean {
  return aliases.some((a) => roleRe(a, LEADER_TAIL).test(text));
}

/** 从世界卡里读出势力名：设定条目标题（含「魔域·万骨渊」取 · 前）＋ 世界人物正文里的「某宗少主 / 某阁剑尊」。 */
export function worldCardFactionNames(snapshot: unknown): string[] {
  const snap = parseWorldCard(snapshot);
  const names: string[] = [];
  const add = (raw: string) => {
    const n = cleanName(raw);
    if (!n || names.includes(n)) return;
    names.push(n);
  };
  for (const l of snap.lore) {
    const t = l.title.trim();
    if (!t) continue;
    if (ORG_NAME_RE.test(t)) {
      add(t);
      continue;
    }
    const dot = t.search(/[·・•]/);
    if (dot > 0) {
      const head = t.slice(0, dot).trim();
      if (ORG_NAME_RE.test(head)) add(head);
    }
  }
  const seen = new Set<string>();
  for (const c of snap.characters) {
    const text = figureText(c);
    PROSE_FACTION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PROSE_FACTION_RE.exec(text))) {
      const cand = m[1];
      if (!cand || !ORG_NAME_RE.test(cand) || seen.has(cand)) continue;
      seen.add(cand);
      add(cand);
      if (m.index === 0) PROSE_FACTION_RE.lastIndex = Math.max(PROSE_FACTION_RE.lastIndex, 1);
    }
  }
  return names;
}

/**
 * 只从世界卡读出来的势力：成员与主事人都是世界卡自己写明的人。
 * （被世界卡提到、但只是「闯进神宫要人」的外人，不算门里人。）
 */
export function deriveWorldCardFactions(snapshot: unknown): FactionInfo[] {
  const snap = parseWorldCard(snapshot);
  const out: FactionInfo[] = [];
  for (const name of worldCardFactionNames(snap)) {
    const aliases = factionAliases(name);
    const members: string[] = [];
    const leaders: string[] = [];
    for (const c of snap.characters) {
      const text = figureText(c);
      if (!mentionsOrganization(text, aliases)) continue;
      if (!members.includes(c.name)) members.push(c.name);
      if (mentionsLeader(text, aliases) && !leaders.includes(c.name)) leaders.push(c.name);
    }
    out.push({ name, members, leaders, note: "世界卡" });
  }
  return out;
}

/**
 * 融合：世界卡定「本来的格局」（主事人、门里写明的人）→ 排前面；
 * 人物卡补「此刻还在门里的人、职司变化」→ 并进来；两边的成员/主事人取并集去重。
 * 世界卡是信息，人物卡是当下——世界卡写着的主事人排第一（如天山剑阁：谢长歌在人物卡上被人写成无门无派，这里以世界卡为准补回剑阁）。
 */
export function fuseFactionInfos(sheetFactions: FactionInfo[] | undefined, snapshot: unknown): FactionInfo[] {
  const map = new Map<string, FactionInfo>();
  for (const w of deriveWorldCardFactions(snapshot)) {
    map.set(w.name, { name: w.name, members: [...w.members], leaders: [...w.leaders], note: w.note });
  }
  for (const s of sheetFactions || []) {
    const name = cleanName(s.name);
    if (!name) continue;
    const cur = map.get(name);
    if (!cur) {
      map.set(name, {
        name,
        members: Array.from(new Set((s.members || []).map((m) => str(m, 30)).filter(Boolean))),
        leaders: Array.from(new Set((s.leaders || []).map((m) => str(m, 30)).filter(Boolean))),
        ...(s.note ? { note: s.note } : {}),
      });
      continue;
    }
    for (const m of s.members || []) if (m && !cur.members.includes(m)) cur.members.push(m);
    for (const l of s.leaders || []) if (l && !cur.leaders.includes(l)) cur.leaders.push(l);
  }
  for (const f of map.values()) {
    for (const l of f.leaders) if (l && !f.members.includes(l)) f.members.unshift(l);
  }
  return Array.from(map.values());
}

function classifyEntry(l: WorldCardLoreEntry): WorldEntryRole {
  if (l.category.trim().toLowerCase() === "geography") return "seat";
  if (/规矩|门规|戒律|禁令|铁律|祖训|只许|不得|违者/.test(`${l.title} ${l.content}`)) return "rule";
  return "lore";
}

/** 世界卡里关于这一股势力的那一份档案：相关设定条目、山门所在、主事人、被世界卡点到的人。 */
export function factionWorldDossier(name: string, snapshot: unknown): FactionWorldDossier {
  const fn = cleanName(name);
  const snap = parseWorldCard(snapshot);
  const out: FactionWorldDossier = { name: fn, aliases: factionAliases(fn), leader: "", brief: "", entries: [], figures: [] };
  if (!fn) return out;
  const aliases = out.aliases;
  const hit = (text: string) => !!text && aliases.some((a) => text.includes(a));
  for (const l of snap.lore) {
    const keyHit = l.keys.some((k) => hit(k));
    if (!(hit(l.title) || keyHit || hit(l.content))) continue;
    const role = classifyEntry(l);
    out.entries.push({
      title: l.title || "（无题）",
      content: l.content,
      category: l.category,
      categoryLabel: worldCategoryLabel(l.category),
      role,
    });
    const dot = l.title.search(/[·・•]/);
    // 只有「地理/山门」那一条的 · 后面才是所在（「魔域·万骨渊」→ 万骨渊）；
    // 秘闻条目的「神宫规矩·炉鼎归属」不是地名，不能当成山门。
    if (dot > 0 && !out.seat && role === "seat") {
      const tail = l.title.slice(dot + 1).trim();
      if (tail) out.seat = tail;
    }
  }
  for (const c of snap.characters) {
    const text = figureText(c);
    if (!hit(text)) continue;
    out.figures.push({
      name: c.name,
      role: c.role,
      note: noteSentence(text, aliases),
      isLeader: mentionsLeader(text, aliases),
    });
  }
  out.leader = (out.figures.find((f) => f.isLeader) || { name: "" }).name;
  const seatEntry = out.entries.find((e) => e.role === "seat");
  out.brief = (seatEntry || out.entries[0])?.content || "";
  return out;
}
