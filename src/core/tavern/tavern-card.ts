/**
 * tavern-card.ts —— 酒馆（SillyTavern）角色卡 / 世界书兼容解析器（2026-12-19）
 *
 * 对标：BiranSama/ReNovel-AI 的 `src/core/tavern_parser.py`
 *   它拿到 JSON 的方式是：PNG 的 tEXt 元数据里 `chara`（V2）或 `ccv3`（V3）字段
 *   是一段 base64 的 JSON；JSON 文件则直接读，若 `data` 是对象就拆一层（V2/V3），
 *   否则就是 V1 的顶层字段。我们沿用同一套约定，并做完整版：
 *
 *   · PNG：手工扫 chunks（tEXt / iTXt，不依赖 PIL / 第三方库）；
 *         `ccv3` 优先、其次 `chara`（ReNovel 先 chara 后 ccv3，V3 卡会因此丢 V3 字段）；
 *   · JSON：V1 顶层 / V2 / V3（data 内字段），含 character_book（卡内嵌世界书）；
 *   · 独立的世界书 JSON（SillyTavern World Info）：entries 是对象或数组都认；
 *   · 字段别名：first_mes / first_messages；personality 可能是数组；tags 可能是字符串。
 *
 * 纯函数、零网络、零 LLM。拿到的是"原始卡"→再交给 toCharacterDraft / toLorebookDrafts
 * 落成我们自己项目的角色卡与世界书形状。
 */

import { Buffer } from "node:buffer";
import { deflateSync, inflateSync } from "node:zlib";

export interface TavernLoreEntry {
  /** 触发关键词 */
  keys: string[];
  /** 次级关键词（selective 时配合） */
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  /** 排序（Tavern order / insertion_order / priority） */
  order: number;
  /** 标题/备注（comment 或 name） */
  title: string;
  /** 常驻（不靠关键词触发） */
  constant: boolean;
  /** 选择性（需要 secondary keys） */
  selective: boolean;
  /** Tavern position（0 角色定义前 / 1 后 / 2 AN 顶 / 3 AN 底 / 4 深度注入 / 5+ 扩展） */
  position?: number;
  /** 深度注入时的楼层深度 */
  depth?: number;
  /** 概率触发（useProbability 时生效） */
  probability?: number;
  /** 区分大小写 */
  caseSensitive?: boolean;
}

export interface TavernCharacterCard {
  /** chara_card_v2 / chara_card_v3 / v1（无 spec） */
  spec: string;
  specVersion?: string;
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  messageExamples: string;
  creatorNotes: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  alternateGreetings: string[];
  tags: string[];
  creator: string;
  characterVersion: string;
  /** 卡内嵌世界书（character_book.entries） */
  lorebook: TavernLoreEntry[];
  /** 扩展段（depth_prompt / talkativeness 等原样留档） */
  extensions: Record<string, unknown>;
  /** 原始 data 对象（V2/V3 的 data 或 V1 顶层） */
  raw: Record<string, unknown>;
}

/** 世界书草稿：可直接喂给 LorebookEntry 表 */
export interface LorebookDraft {
  title: string;
  category: string;
  keys: string[];
  content: string;
  insertionOrder: number;
  depth: number;
  enabled: boolean;
}

/** 角色卡草稿：可直接喂给 CharacterCard 表 */
export interface CharacterCardDraft {
  name: string;
  aliases: string[];
  age: string;
  gender: string;
  role: string;
  appearance: Record<string, unknown>;
  personality: unknown;
  dialogueStyle: Record<string, unknown>;
  background: string;
  abilities: string[];
  hiddenMotives: string[];
  relationships: unknown[];
  timeline: unknown[];
  arcProgress: string;
  currentStatus: string;
  tags: string[];
}

// ─── 小工具 ──────────────────────────────────────────────────

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n");
  if (v == null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : String(x))).filter(Boolean);
  if (typeof v === "string") {
    const t = v.trim();
    if (!t) return [];
    // 有的卡 tags 是逗号分隔字符串
    return t.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
}

// ─── PNG 元数据块读取 ───────────────────────────────────────

export interface PngTextChunk {
  type: string;
  keyword: string;
  text: string;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** 读 PNG 签名 + 逐个 chunk，抽出 tEXt / iTXt / zTXt 的 keyword/text。CRC 不校验（只取元数据） */
export function readPngTextChunks(bytes: Uint8Array): PngTextChunk[] {
  const buf = Buffer.from(bytes);
  if (buf.length < 8 || PNG_SIG.some((b, i) => buf[i] !== b)) {
    throw new Error("不是有效的 PNG 文件（缺少 PNG 签名）");
  }
  const out: PngTextChunk[] = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > buf.length) break; // 截断的文件：停止
    if (type === "tEXt") {
      const data = buf.subarray(dataStart, dataEnd);
      const zero = data.indexOf(0);
      if (zero >= 0) {
        const keyword = data.toString("latin1", 0, zero);
        const text = data.toString("latin1", zero + 1);
        out.push({ type, keyword, text });
      }
    } else if (type === "zTXt") {
      // W9：zTXt = keyword \0 compressionMethod(1) compressedText（zlib 压缩，SillyTavern 部分导出器用）
      const data = buf.subarray(dataStart, dataEnd);
      const zero = data.indexOf(0);
      if (zero >= 0) {
        try {
          const keyword = data.toString("latin1", 0, zero);
          const text = inflateSync(data.subarray(zero + 2)).toString("utf8");
          out.push({ type, keyword, text });
        } catch {
          /* 坏块：跳过，不影响其余 chunk */
        }
      }
    } else if (type === "iTXt") {
      const data = buf.subarray(dataStart, dataEnd);
      const zero = data.indexOf(0);
      if (zero >= 0) {
        const keyword = data.toString("latin1", 0, zero);
        // keyword\0 compressionFlag(1) compressionMethod(1) languageTag\0 translatedKeyword\0 text
        const compFlag = data[zero + 1];
        if (compFlag === 0) {
          let p = zero + 3;
          const langEnd = data.indexOf(0, p);
          if (langEnd >= 0) {
            p = langEnd + 1;
            const transEnd = data.indexOf(0, p);
            if (transEnd >= 0) {
              const text = data.toString("utf8", transEnd + 1);
              out.push({ type, keyword, text });
            }
          }
        }
      }
    }
    off = dataEnd + 4; // 跳过 CRC
    if (type === "IEND") break;
  }
  return out;
}

// ─── 解析入口 ───────────────────────────────────────────────

function decodeCardPayload(value: string): Record<string, unknown> {
  const trimmed = value.trim();
  // 先按 base64 解（SillyTavern 约定）
  try {
    const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
    if (decoded.startsWith("{")) return JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    /* 落到下面按明文 JSON 试 */
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
  } catch {
    /* fallthrough */
  }
  throw new Error("角色卡元数据不是合法 JSON（base64 或明文都不识别）");
}

/** 从 PNG 字节中取出角色卡 JSON：优先 ccv3（V3），其次 chara（V2/V1） */
export function extractCardJsonFromPng(bytes: Uint8Array): Record<string, unknown> {
  const chunks = readPngTextChunks(bytes);
  const find = (kw: string) => chunks.find((c) => c.keyword.toLowerCase() === kw);
  const ccv3 = find("ccv3");
  if (ccv3) return decodeCardPayload(ccv3.text);
  const chara = find("chara");
  if (chara) return decodeCardPayload(chara.text);
  throw new Error("这张 PNG 里没有酒馆角色卡元数据（缺少 chara / ccv3 文本块）");
}

/** 把任意版本的酒馆 card JSON 统一成 V2/V3 形状：data 里有就用 data，否则认顶层（V1） */
export function normalizeTavernCard(input: unknown): TavernCharacterCard {
  const top = asRecord(input);
  const inner = top.data && typeof top.data === "object" && !Array.isArray(top.data) ? asRecord(top.data) : top;

  const name = asString(inner.name ?? inner.char_name ?? "").trim() || "未命名角色";
  const extensions = asRecord(inner.extensions);
  const raw = inner;

  // character_book.entries 是数组（V2/V3 规范）；兼容少数对象形式
  let lorebook: TavernLoreEntry[] = [];
  const book = inner.character_book;
  if (book && typeof book === "object") {
    const entriesRaw = (book as Record<string, unknown>).entries;
    lorebook = parseLorebookEntries(entriesRaw);
  }

  const spec = typeof top.spec === "string" ? top.spec : "";
  const specVersion = typeof top.spec_version === "string" ? top.spec_version : undefined;

  return {
    spec: spec || "v1",
    specVersion,
    name,
    description: asString(inner.description),
    personality: asString(inner.personality),
    scenario: asString(inner.scenario),
    firstMessage: asString(inner.first_mes ?? inner.first_messages ?? inner.first_message),
    messageExamples: asString(inner.mes_example ?? inner.message_examples),
    creatorNotes: asString(inner.creator_notes ?? inner.creatorcomment),
    systemPrompt: asString(inner.system_prompt),
    postHistoryInstructions: asString(inner.post_history_instructions),
    alternateGreetings: asStringArray(inner.alternate_greetings),
    tags: asStringArray(inner.tags ?? inner.tagline),
    creator: asString(inner.creator ?? inner.author),
    characterVersion: asString(inner.character_version ?? inner.char_version),
    lorebook,
    extensions,
    raw,
  };
}

/** 世界书条目解析：兼容数组（character_book.entries）与对象映射（World Info entries: {"0":{...}}） */
export function parseLorebookEntries(entriesRaw: unknown): TavernLoreEntry[] {
  if (!entriesRaw) return [];
  let list: unknown[] = [];
  if (Array.isArray(entriesRaw)) list = entriesRaw;
  else if (typeof entriesRaw === "object") list = Object.values(entriesRaw as Record<string, unknown>);
  else return [];

  const out: TavernLoreEntry[] = [];
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    const r = e as Record<string, unknown>;
    const ext = asRecord(r.extensions);
    const keys = asStringArray(r.keys ?? r.key);
    const content = asString(r.content).trim();
    if (!content && keys.length === 0) continue;
    const secondaryKeys = asStringArray(r.secondary_keys ?? r.keysecondary);
    const order = asNumber(r.insertion_order ?? r.order ?? r.priority) ?? 50;
    const title = asString(r.comment ?? r.name ?? "").trim() || `世界书 ${out.length + 1}`;
    // enabled：character_book 用 enabled；World Info 用 disable（true 表示禁用）
    const enabled = r.enabled === undefined ? r.disable !== true : r.enabled !== false;
    const constant = r.constant === true;
    const selective = r.selective === true;
    const positionRaw = asNumber(ext.position ?? r.position);
    const depthRaw = asNumber(ext.depth ?? r.depth);
    const probabilityRaw = asNumber(r.probability);
    const caseSensitive =
      typeof ext.case_sensitive === "boolean"
        ? ext.case_sensitive
        : typeof r.case_sensitive === "boolean"
          ? r.case_sensitive
          : undefined;
    out.push({
      keys,
      secondaryKeys,
      content,
      enabled,
      order,
      title,
      constant,
      selective,
      ...(positionRaw !== undefined ? { position: positionRaw } : {}),
      ...(depthRaw !== undefined ? { depth: depthRaw } : {}),
      ...(probabilityRaw !== undefined ? { probability: probabilityRaw } : {}),
      ...(caseSensitive !== undefined ? { caseSensitive } : {}),
    });
  }
  return out;
}

/** 解析独立的世界书 JSON（SillyTavern World Info）：{entries:{...}} 或 {entries:[...]} 或裸数组 */
export function parseWorldInfoJson(input: unknown): TavernLoreEntry[] {
  const r = asRecord(input);
  const entries = r.entries ?? input;
  return parseLorebookEntries(entries);
}

/** 输入可以是 PNG 字节(Uint8Array) 或 JSON 对象/字符串，输出统一角色卡 */
export function parseCharacterCard(input: {
  bytes?: Uint8Array;
  json?: unknown;
  text?: string;
}): TavernCharacterCard {
  if (input.bytes && input.bytes.length > 0) {
    const b = Buffer.from(input.bytes);
    if (b.length >= 8 && PNG_SIG.every((x, i) => b[i] === x)) {
      return normalizeTavernCard(extractCardJsonFromPng(b));
    }
    // 不是 PNG：当 JSON 文本试
    return normalizeTavernCard(JSON.parse(b.toString("utf8")));
  }
  if (input.json !== undefined) return normalizeTavernCard(input.json);
  if (typeof input.text === "string" && input.text.trim()) return normalizeTavernCard(JSON.parse(input.text));
  throw new Error("没有可解析的内容");
}

/** 把 base64（可能带 data:image/png;base64, 前缀）解成字节 */
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(",") && b64.startsWith("data:") ? b64.slice(b64.indexOf(",") + 1) : b64;
  return new Uint8Array(Buffer.from(clean, "base64"));
}

// ─── PNG 角色卡写出（W9：encodeCardPng）────────────────────

/** PNG chunk CRC-32（IEEE 802.3，反射多项式 0xEDB88320） */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

/** tEXt chunk：keyword \0 text（latin1）。base64 是纯 ASCII，安全 */
function tEXtChunk(keyword: string, text: string): Buffer {
  return pngChunk("tEXt", Buffer.concat([Buffer.from(keyword, "latin1"), Buffer.from([0]), Buffer.from(text, "latin1")]));
}

/** 把 TavernCharacterCard 还原成 V2/V3 规范的 JSON（导出用） */
export function tavernCardToExportJson(card: TavernCharacterCard, version: 2 | 3 = 2): Record<string, unknown> {
  const data: Record<string, unknown> = {
    name: card.name,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    first_mes: card.firstMessage,
    mes_example: card.messageExamples,
    creator_notes: card.creatorNotes,
    system_prompt: card.systemPrompt,
    post_history_instructions: card.postHistoryInstructions,
    alternate_greetings: card.alternateGreetings,
    tags: card.tags,
    creator: card.creator,
    character_version: card.characterVersion,
    extensions: card.extensions || {},
  };
  if (card.lorebook.length > 0) {
    data.character_book = {
      name: `${card.name} 的世界书`,
      entries: card.lorebook.map((e, i) => ({
        id: i,
        keys: e.keys,
        secondary_keys: e.secondaryKeys,
        content: e.content,
        enabled: e.enabled,
        insertion_order: e.order,
        comment: e.title,
        constant: e.constant,
        selective: e.selective,
        position: e.position ?? "before_char",
        extensions: {
          ...(e.depth !== undefined ? { depth: e.depth } : {}),
          ...(e.probability !== undefined ? { probability: e.probability, useProbability: true } : {}),
          ...(e.caseSensitive !== undefined ? { case_sensitive: e.caseSensitive } : {}),
        },
      })),
    };
  }
  if (version === 3) {
    data.group_only_greetings = [];
    return { spec: "chara_card_v3", spec_version: "3.0", data };
  }
  return { spec: "chara_card_v2", spec_version: "2.0", data };
}

/**
 * 把角色卡写成 PNG 字节：签名 + IHDR + tEXt(chara,ccv3) + IDAT + IEND。
 * avatarPng 为空时生成 1×1 透明 PNG（仅作载体）；给了头像则保留其图像块、只替换文本块。
 */
export function encodeCardPng(
  card: TavernCharacterCard,
  options?: { avatarPng?: Uint8Array; includeV3?: boolean },
): Uint8Array {
  const chara = Buffer.from(JSON.stringify(tavernCardToExportJson(card, 2)), "utf8").toString("base64");
  const ccv3 = Buffer.from(JSON.stringify(tavernCardToExportJson(card, 3)), "utf8").toString("base64");
  const textChunks = Buffer.concat([
    tEXtChunk("chara", chara),
    ...(options?.includeV3 === false ? [] : [tEXtChunk("ccv3", ccv3)]),
  ]);
  const sig = Buffer.from(PNG_SIG);

  const avatar = options?.avatarPng ? Buffer.from(options.avatarPng) : null;
  if (avatar && avatar.length > 8 && PNG_SIG.every((b, i) => avatar[i] === b)) {
    // 保留原图所有非文本块（IHDR/PLTE/IDAT/...），去掉 IEND 后统一追加文本块与新 IEND
    const kept: Buffer[] = [];
    let off = 8;
    while (off + 12 <= avatar.length) {
      const len = avatar.readUInt32BE(off);
      const type = avatar.toString("latin1", off + 4, off + 8);
      const end = off + 12 + len;
      if (end > avatar.length) break;
      if (type !== "tEXt" && type !== "zTXt" && type !== "iTXt" && type !== "IEND") {
        kept.push(avatar.subarray(off, end));
      }
      off = end;
      if (type === "IEND") break;
    }
    return new Uint8Array(Buffer.concat([sig, ...kept, textChunks, pngChunk("IEND", Buffer.alloc(0))]));
  }

  // 1×1 透明 RGBA PNG
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = deflateSync(Buffer.from([0, 0, 0, 0, 0])); // filter 0 + 4 bytes
  return new Uint8Array(
    Buffer.concat([sig, pngChunk("IHDR", ihdr), textChunks, pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]),
  );
}

/** 导出 PNG 的 base64（无 data: 前缀） */
export function encodeCardPngBase64(card: TavernCharacterCard, options?: { avatarPng?: Uint8Array; includeV3?: boolean }): string {
  return Buffer.from(encodeCardPng(card, options)).toString("base64");
}

// ─── 映射到我们自己的表形状 ─────────────────────────────────┘

export function toCharacterDraft(card: TavernCharacterCard): CharacterCardDraft {
  const parts: string[] = [];
  if (card.description) parts.push(card.description.trim());
  if (card.scenario) parts.push(`【场景】${card.scenario.trim()}`);
  if (card.creatorNotes) parts.push(`【作者注】${card.creatorNotes.trim()}`);
  if (card.systemPrompt) parts.push(`【系统提示】${card.systemPrompt.trim()}`);
  if (card.postHistoryInstructions) parts.push(`【历史后指令】${card.postHistoryInstructions.trim()}`);
  if (card.messageExamples) parts.push(`【对话示例】\n${card.messageExamples.trim()}`);
  if (card.alternateGreetings.length) {
    parts.push(`【备选开场白】\n${card.alternateGreetings.map((g, i) => `${i + 1}. ${g}`).join("\n")}`);
  }

  const appearance: Record<string, unknown> = {};
  if (card.description) appearance.description = card.description;
  if (card.raw.avatar) appearance.avatar = card.raw.avatar;

  const dialogueStyle: Record<string, unknown> = {};
  if (card.firstMessage) dialogueStyle.firstMessage = card.firstMessage;

  const personality = card.personality.trim() ? [card.personality.trim()] : [];

  return {
    name: card.name,
    aliases: [],
    age: asString(card.raw.age ?? "") || "未知",
    gender: asString(card.raw.gender ?? "") || "未知",
    role: "supporting",
    appearance,
    personality,
    dialogueStyle,
    background: parts.join("\n\n"),
    abilities: [],
    hiddenMotives: [],
    relationships: card.raw.relationships && Array.isArray(card.raw.relationships) ? card.raw.relationships : [],
    timeline: [],
    arcProgress: "",
    currentStatus: "alive",
    tags: [...new Set([...card.tags, "酒馆卡"])],
  };
}

export function toLorebookDrafts(card: TavernCharacterCard): LorebookDraft[] {
  return loreEntriesToDrafts(card.lorebook);
}

/** 世界书条目 → 我们项目的 LorebookEntry 草稿（角色卡内嵌与独立 World Info 共用） */
export function loreEntriesToDrafts(entries: TavernLoreEntry[]): LorebookDraft[] {
  return entries.map((entry, idx) => ({
    title: (entry.title || `世界书 ${idx + 1}`).slice(0, 120),
    category: "custom",
    keys: entry.keys,
    content: entry.content,
    // Tavern order 常见 0..200；我们的 0..100。越靠前越优先
    insertionOrder: clampInt(entry.order, 0, 100),
    depth: mapPositionToDepth(entry),
    enabled: entry.enabled,
  }));
}

/** Tavern position → 我们的 depth 0..4（0 正文前强效 / 1 指令上方 / 2 系统上下文常驻 / 3 背景·关键词触发 / 4 深层背景） */
export function mapPositionToDepth(entry: TavernLoreEntry): number {
  if (entry.constant) return 2; // 常驻 → 走系统上下文层
  const pos = entry.position;
  if (pos === undefined) return 3;
  if (pos === 2 || pos === 3) return 2; // AN 顶/底：常驻上下文
  if (pos === 4) return clampInt(entry.depth ?? 4, 0, 4); // 深度注入
  return 3; // 0/1/5+ → 关键词触发的背景设定
}
