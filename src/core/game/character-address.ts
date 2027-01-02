import { extractAliases } from "./semantic-alias";

type Sheets = Record<string, { [key: string]: unknown; aliases?: unknown; background?: string; notes?: string; isPlayer?: boolean }>;
type Addresses = ReadonlyMap<string, string>;

/** 先认卡上明记的称呼。推断只认一句直接呼唤后的应答或递接，不从同姓、共现猜人。 */
export function characterAddresses(sheets: Sheets, narrative = ""): Map<string, string> {
  const claims = new Map<string, Set<string>>();
  const claim = (alias: string, name: string) => {
    if (!alias || alias === name || alias.length > 24 || /[\r\n]/.test(alias)) return;
    if (!claims.has(alias)) claims.set(alias, new Set());
    claims.get(alias)!.add(name);
  };
  for (const [name, card] of Object.entries(sheets)) {
    if (!card || typeof card !== "object") continue;
    if (Array.isArray(card.aliases)) {
      for (const a of card.aliases) if (typeof a === "string") claim(a.trim(), name);
    }
    for (const t of [card.background, card.notes]) {
      if (typeof t !== "string") continue;
      for (const a of extractAliases(t)) if (!Object.hasOwn(sheets, a)) claim(a, name);
    }
  }
  const declared = new Set(claims.keys());
  const call = /[“「"]([小阿老][\u4e00-\u9fa5]{1,2})(?=[，,。！!？?、”」"])/g;
  for (const m of narrative.matchAll(call)) {
    const alias = m[1];
    if (declared.has(alias) || Object.hasOwn(sheets, alias) || /^(小心|小的|小子|小姐|小妹|小兄弟|小丫头|老爷|老子|老人家|老夫|老哥|阿娘|阿爹)$/.test(alias)) continue;
    const after = narrative.slice(m.index! + m[0].length, m.index! + m[0].length + 90);
    const close = after.search(/[”」"]/);
    if (close < 0) continue;
    const spoken = after.slice(0, close);
    const beat = after.slice(close + 1).replace(/^[。！？\s]+/, "").split(/[！!?？\n]|[。](?=[^”」"])/, 1)[0];
    for (const [name, card] of Object.entries(sheets)) {
      if (!card || card.isPlayer || name.length < 2 || !beat.includes(name) || spoken.includes(name)) continue;
      const [before, tail] = beat.split(name, 2);
      const reply = /^[，。…\s]*(?:忙|便|低声|赶忙|轻轻)?(?:应声|应了|答应|应道|应下|应着)/.test(tail);
      const handoff = /(?:拿着|接着|收好|帮我拿|替我拿)/.test(spoken) && /^(?:忙|便|伸手|抬手|赶忙)?(?:接过|接住|伸手接|接了)/.test(tail);
      const receive = /(?:向|给|往|朝|递到|塞到)$/.test(before) &&
        /^(?:的)?(?:手边|手里|手中|掌心|怀里|襟口|袖口|跟前|面前).{0,6}(?:递|塞|送|放|推)/.test(tail);
      if (reply || receive || handoff) claim(alias, name);
    }
  }
  const result = new Map<string, string>();
  for (const [alias, owners] of claims) {
    const [name] = owners;
    // 重名、循环声明、级联别名全部留待明确，不能吞掉另一张真卡。
    if (owners.size === 1 && !claims.has(name)) result.set(alias, name);
  }
  return result;
}

export function rememberAddresses(sheets: Sheets, names: Addresses) {
  const current = characterAddresses(sheets);
  for (const [alias, owner] of names) {
    const card = sheets[owner];
    if (!card || Object.hasOwn(sheets, alias) || current.has(alias)) continue;
    const old = Array.isArray(card.aliases) ? card.aliases : [];
    if (!old.includes(alias)) card.aliases = [...old, alias];
  }
}

export function canonicalEntities<T extends { name: string; type?: string; description?: string }>(entities: T[], names: Addresses): T[] {
  if (!names.size) return entities;
  const seen = new Set(entities.filter(e => e.type === "character" && !names.has(e.name)).map(e => e.name));
  const out: T[] = [];
  for (const e of entities) {
    const owner = e.type === "character" && names.get(e.name);
    if (!owner) out.push(e);
    else if (!seen.has(owner)) {
      seen.add(owner);
      out.push({ ...e, name: owner, description: "" });
    }
  }
  return out;
}

export function addressGuide(names: Addresses): string {
  const pairs = Array.from(names, ([alias, owner]) => "「" + alias + "」就是「" + owner + "」");
  return [
    "称呼与身份以人物卡和明确的叫答为准。先看叫的是谁、谁应声、谁接东西。昵称沿用原称，人物记录只填本名。不要把称呼、半句话或动作另立成人。",
    pairs.length ? "已确认同一人（优先于旧文误写）：" + pairs.join("；") + "。同一人不能互相说话、转交差事或各站一处。保留原来的身份、说话口气和经历，勿改名。" : "",
  ].filter(Boolean).join("\n");
}
