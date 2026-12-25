/**
 * 个人经历（2026-11-30 深夜，用户令）。
 *
 * 用户原话：
 *   「可以做，当成经历——顺便经历页面做精美些端到端，总结的时候可按照他们人设
 *    自己总结经历的样子，试试对比效果，达到能够理解并且有一定个人风格，
 *    有一定日记的效果但不要太长，小事情不记，忆达到 LLM 有记忆（明确是谁的经历总结）」
 *
 * 和「章纲」「witnessed」的分工：
 *   · **章纲**：这一章客观发生了什么（第三人称台账，给所有人看）
 *   · **witnessed**：这个人这一轮看见的正文原文（原料，最近 4 轮）
 *   · **经历**：这个人**自己**从所见里提炼的那一条（成品，第一人称，带口吻）
 *
 * 为什么不能只用 witnessed：原文是"大家都能看到的画面"，不是"他心里的账"。
 * 玩家要的是"这个人记得我"，那必须是他用自己的话写下来的那一句。
 *
 * 三条纪律：
 *   ① **小事不记**——没受影响的就写 NOTHING，宁可这一章他没有经历；
 *   ② **不许长**——一两句、60–100 字，长了就成了第二份章纲；
 *   ③ **必须能被认出是谁**——第一人称 + 各自口气，不许写成"某某觉得"。
 */

import { biographyToPromptText } from "./biography";
import { resolveMemoryTier } from "./npc-profile-seed";

export interface ExperienceEntry {
  round: number;
  /** 章号：哪一章记下的 */
  chapter: number;
  /** 第一人称那一条（60–100 字） */
  text: string;
  /** 记下时他在哪 */
  at?: string;
}

/** 一条经历的长度约束：太短是没写，太长是章纲 */
export const EXPERIENCE_MIN = 20;
export const EXPERIENCE_MAX = 160;

/** 每人保留多少条（页面翻得完，注入只取最近几条） */
export const EXPERIENCE_KEEP = 20;

export interface ExperiencePerson {
  name: string;
  /** 人设一句话（身世/口气/在意什么）——不许写成"配角"这种标签 */
  persona: string;
  /** 他这一章看见的东西（witnessed 原文，按轮次） */
  seen: string[];
  /**
   * v3.92.0（P1）：他这一章在城镇/商铺/黑市/擂台/暗牢里亲历的胶囊摘要
   * （按 actor/target/knownBy 认人，只给他自己知道的事）。
   */
  capsules?: string[];
}

export interface ExperienceInput {
  chapterIndex: number;
  chapterTitle: string;
  content: string;
  people: ExperiencePerson[];
}

/**
 * 生成提示词。
 *
 * 一次调用写所有人的（不是一人一次）：一章五个人就五次调用，成本顶不住；
 * 而且放在同一份上下文里，"谁看见了什么"不容易串。
 */
export function buildExperiencePrompt(input: ExperienceInput): string {
  const people = input.people.filter((p) => p?.name);
  if (!people.length) return "";
  const personaBlock = people
    .map((p) => {
      const seen = p.seen.length ? `\n  他这一章看见的：${p.seen.map((s) => `「${s}」`).join(" / ")}` : "";
      const caps = (p.capsules || []).filter(Boolean);
      const capLine = caps.length ? `\n  他这一章在城中场所亲历的片段：${caps.map((s) => `「${s}」`).join(" / ")}` : "";
      return `【${p.name}】${p.persona}${seen}${capLine}`;
    })
    .join("\n");

  return [
    "你是这部小说的记录员。这一章写完了，请**分别**替下面几个人各自写一条「经历」。",
    "",
    "什么叫经历：他自己心里记下的那一条。不是「这一章发生了什么」（那是章纲），",
    "也不是他看见的画面（那是原文），是他**用自己的话、按自己的性子**记下的一句半句。",
    "",
    "## 规矩",
    "0. **第一人称**，用「我」。不许写「XX 觉得」「XX 心想」。",
    "1. **一两句，60–100 字**。像日记，不像报道：允许记他自己的情绪、念头、担心、算计。",
    "2. **小事不记**。这一章对他没什么影响（只是在场、只是路过、只是递了句话）就写 `NOTHING`——",
    "   宁可他没有这一条，也不要凑一句「今日无事」。",
    "3. **不许复述情节**。要写「这件事对我意味着什么」，不写「我先去了哪再去哪」。",
    "4. **口气要像这个人**：粗人不用文绉绉的词，读书人不带脏字，官差说话带章程。",
    "5. 只输出结果，每行一条，格式：`EX|名字|内容`。写 NOTHING 的就输出 `EX|名字|NOTHING`。",
    "",
    "## 这几个人",
    personaBlock,
    "",
    `## 这一章（第 ${input.chapterIndex} 章 · ${input.chapterTitle}）`,
    input.content.slice(0, 2500),
  ].join("\n");
}

/**
 * 解析 `EX|名字|内容`。
 *
 * NOTHING / 空 / 太短 / 太长 一律丢掉（由调用方决定要不要留痕）。
 * 名字必须在这批人里——模型偶尔会自己加人（"路过的货郎感慨了一句"），
 * 那种没有角色卡，记下来也无处安放。
 */
export function parseExperiences(
  raw: string,
  allowed: string[]
): { recorded: Record<string, string>; dropped: Record<string, string> } {
  const recorded: Record<string, string> = {};
  const dropped: Record<string, string> = {};
  const names = new Set(allowed.map((n) => String(n || "").trim()).filter(Boolean));
  for (const line of String(raw || "").split(/\r?\n/)) {
    const m = line.match(/^\s*EX\s*[|｜]\s*([^|｜]+?)\s*[|｜]\s*([\s\S]*)$/);
    if (!m) continue;
    const who = m[1].trim();
    const text = m[2].trim().replace(/^["「『]|["」』]$/g, "");
    if (!names.has(who)) {
      dropped[who] = "不认识这个人";
      continue;
    }
    if (!text || /^nothing$/i.test(text) || text === "无") {
      dropped[who] = "这一章对他没什么";
      continue;
    }
    if (text.length < EXPERIENCE_MIN) {
      dropped[who] = "太短";
      continue;
    }
    recorded[who] = text.slice(0, EXPERIENCE_MAX);
  }
  return { recorded, dropped };
}

/** 挂到角色卡上（纯函数，返回新对象；保留最近 EXPERIENCE_KEEP 条） */
export function appendExperience(sheet: any, entry: ExperienceEntry): any {
  const base = sheet && typeof sheet === "object" ? sheet : {};
  const arr: ExperienceEntry[] = Array.isArray(base.experiences) ? base.experiences : [];
  // 同一章同一轮不重复记（重试/重放会再来一次）
  if (arr.some((e) => Number(e?.chapter) === entry.chapter && Number(e?.round) === entry.round)) {
    return base;
  }
  return { ...base, experiences: [...arr, entry].slice(-EXPERIENCE_KEEP) };
}

/**
 * 挑哪几条：跟此刻有关的优先，最近一条兜底（2026-11-30 晚）。
 *
 * 为什么不能只取"最近 N 条"：经历可能一口气攒到 20 条，
 * 而他此刻站在临江渡、面前是老黄，真正要顺着说的那条可能是十章前记的
 * 「老黄两次躲开刀的事」——按时间取最近三条刚好把它挤掉了。
 *
 * 兜底那一条必须留：最近一条是"他上一章记下了什么"，接续全靠它。
 * 相关的再相关，也不能把"上一章"挤掉。
 */
export function pickExperiences(
  sheet: any,
  opts: { relevantTo?: string[]; limit?: number } = {}
): ExperienceEntry[] {
  const arr: ExperienceEntry[] = Array.isArray(sheet?.experiences) ? sheet.experiences : [];
  const limit = Math.max(1, Number(opts.limit) || 3);
  if (arr.length <= limit) return arr.slice();

  const keys = (opts.relevantTo || [])
    .map((n) => String(n || "").trim())
    .filter((n) => n.length >= 2);
  const took = new Set<number>([arr.length - 1]);

  if (keys.length) {
    const scored = arr
      .map((e, i) => ({ i, score: keys.filter((k) => String(e?.text || "").includes(k)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.i - a.i);
    for (const x of scored) {
      if (took.size >= limit) break;
      took.add(x.i);
    }
  }
  // 还不够就往前补最近的
  for (let i = arr.length - 2; i >= 0 && took.size < limit; i--) took.add(i);
  return [...took].sort((a, b) => a - b).map((i) => arr[i]);
}

/**
 * 注入用：他自己记得的事。
 *
 * 和章纲不同，这是**他的**记忆——只给他本人看，不写进别人的提示词。
 * 「明确是谁的经历总结」这句要求就落在这里：抬头必须带名字。
 *
 * **抬头必须带那句限定**（2026-11-30 晚补）：经历是主观记录，可能是错的。
 * 沈观澜记过「要么老黄撒谎，要么那皂衣汉子在诈我」——那是**他的判断**，
 * 没有任何人证实过。不写清楚，模型下一轮就会把它当客观事实写进正文，
 * 于是「老黄撒谎」变成了世界的定论。这是把猜测升格成事实，比没记忆更糟。
 */
export function experienceLines(
  name: string,
  sheet: any,
  limit = 3,
  opts: { relevantTo?: string[]; voice?: "npc" | "player" } = {}
): string[] {
  const arr: ExperienceEntry[] = Array.isArray(sheet?.experiences) ? sheet.experiences : [];
  if (!arr.length) return [];
  const picked = pickExperiences(sheet, { relevantTo: opts.relevantTo, limit });
  const head =
    opts.voice === "player"
      ? "以下是你自己记下的。这是**你的看法**，不是已经证实的事实——可以照它行事、起疑、后悔，但别把它当世界的定论。"
      : `以下是${name}自己记下的。这是**他的看法**，他可能记错、可能想偏——写他的念头与话要顺着这些，但事实不以此为准。`;
  return [
    head,
    ...picked.map(
      (e) =>
        `【${name}记在第 ${e.chapter} 章】${e.text}`
    ),
  ];
}

/**
 * v3.102.0：在场核心 NPC 的「长期传记 + 最近个人经历」注入板。
 *
 * 以前章末花 LLM Token 总结出的 NPC `experiences` 与 `biography` 只在传音/角色卡读到，
 * 主正文推演与开篇完全不读——这里按在场人物过滤，且只给 `core`（跳过 `regular` 路人），
 * 控制预算上限，确保「胶囊 → 章末自述 → 传记 → 正文推演」真正闭环。
 */
export function buildNpcMemoryBoard(input: {
  sheets: Record<string, any> | null | undefined;
  presentNames: string[];
  playerName?: string | null;
  relevantTo?: string[];
  maxPeople?: number;
  maxChars?: number;
}): string {
  const sheets = input.sheets && typeof input.sheets === "object" ? input.sheets : {};
  const me = String(input.playerName || "").trim();
  const maxPeople = Math.max(1, Math.min(8, Number(input.maxPeople) || 5));
  const maxChars = Math.max(200, Math.min(2400, Number(input.maxChars) || 1000));
  const seenNames = new Set<string>();
  const rows: string[] = [];
  let totalChars = 0;

  for (const rawName of input.presentNames || []) {
    const name = String(rawName || "").trim();
    if (!name || name === me || seenNames.has(name)) continue;
    seenNames.add(name);
    const sheet = sheets[name];
    if (!sheet || typeof sheet !== "object" || sheet.dead === true) continue;
    if (resolveMemoryTier(sheet) !== "core") continue;

    const bio = biographyToPromptText(sheet.biography, 2).slice(0, 220);
    const exps = pickExperiences(sheet, { relevantTo: input.relevantTo, limit: 1 });
    const expLine = exps.length ? `第${exps[0].chapter}章自述「${String(exps[0].text || "").trim().slice(0, 120)}」` : "";
    if (!bio && !expLine) continue;

    const parts = [
      bio ? `传记自述：${bio}` : "",
      expLine ? `近期经历：${expLine}` : "",
    ].filter(Boolean);
    const block = `- **${name}**：${parts.join("；")}`;
    if (rows.length >= maxPeople || (totalChars > 0 && totalChars + block.length > maxChars)) break;
    rows.push(block);
    totalChars += block.length;
  }

  if (!rows.length) return "";
  return [
    "## 在场核心人物的长期记忆与自述（主观记忆——写他们说话行事要顺着这些，但客观事实以正文和已发生事件为准）",
    ...rows,
  ].join("\n");
}
