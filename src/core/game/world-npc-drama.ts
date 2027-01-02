/**
 * 世界动静 · NPC 自己的日子（v3.36.0）
 *
 * 用户定调（2026-12-20）：「让 npc 像小说一样，传音，看情节，背景，人设等，自扩展性，
 * 不是主角干什么，他们就必须看着，或者有事情就重复，听说听说，这不是人类自然传音……
 * 我不要你用函数概率来执行发展……不是天天打听，然后递贴的，npc 豁免递贴也能传音」。
 *
 * 所以这一层**不做任何」谁该找谁「的计算**：
 *   · 不散列选动词、不按好感阈值派动机、不截 16 个字当理由；
 *   · 只把「人物卡 + 最近正文 + 最近传音」交给模型，让它按每个人的性格与此刻的处境，
 *     写出这一拍真的会开口的 0–3 条传音（可以是 []，没人想说话就没人说）；
 *   · 写出来的台词原样进 threads，不经过任何模板；
 *   · NPC 之间写信不需要」先递帖通传音「——他们本就有自己的门路。
 *
 * 旧的那套（world-drive / world-social-round 的驱动）保留为默认，只在引擎里以
 * `narrativeDriven` 关掉，避免把历史测试与别的调用方一起推倒。
 */
import { normalizeThreads, openThread, pushOutgoing, type RemoteThread } from "./world-inbox";
import { isLegacyThreadTopic } from "./world-feed-filter";
import { isAcquainted, type AcquaintanceEdge } from "./world-acquaintance";
import { GOSSIP_RULES, gossipMaterialLines, normalizeDistortion, type GossipDistortion } from "./world-gossip";

export interface NpcDramaCastMember {
  name: string;
  /** 身份 / 角色 */
  role?: string;
  /** 说话方式（人物卡 speech） */
  speech?: string;
  /** 性格（人物卡 personality，压平成一句话） */
  personality?: string;
  /** 背景 / 最近处境（人物卡 background、当前状态） */
  background?: string;
  /** 相识账里他认得的人（只能给这些、且对方也认得他的人传音；v3.38.0） */
  knows?: string[];
  /** 最近传音里留下的零碎话（个人短期记忆，最多两条；v3.38.0） */
  recent?: string[];
}

export interface NpcDramaLine {
  eventId?: string;
  from: string;
  to: string;
  /** 传音正文——他真正会发出来的那几句话 */
  text: string;
  /** 旁观者能看懂的动机（不给角色看，不进 feed） */
  why?: string;
  /** 这句话是如实还是失真（v3.39.0）：压下不报 / 夸大 / 急报 / 嘲讽 / 说谎 */
  distortion?: GossipDistortion;
  /** 这条传音背后藏着的一件暗中图谋（v3.39.0）：C 让 A 盯着谁、她跑就抓住 */
  plot?: { target: string; goal: string; allies?: string[] };
  /** 这句话里带出来的新去处 / 新物件 / 新气运（v3.39.0，可选） */
  place?: string;
  item?: string;
  aura?: { name: string; desc?: string };
}

export interface NpcDramaHistoryLine {
  round?: number;
  from: string;
  to: string;
  text: string;
}

export interface NpcDramaPromptInput {
  round: number;
  place?: string;
  timeLabel?: string;
  /** 这一轮正文（会截断后再给模型，够它知道刚发生了什么） */
  narrative?: string;
  /** 主角这一拍做了什么（只是她的意图） */
  actionText?: string;
  /** 正文里点了名的在场者 */
  present?: string[];
  cast: NpcDramaCastMember[];
  /** 最近写过的传音——不要重复 */
  history?: NpcDramaHistoryLine[];
  /** 这一拍最多几条（默认 3） */
  max?: number;
  /** 主角名字（收信人可以是主角，但必须是主角与对方互相认得的前提，见规则 10） */
  playerName?: string;
  /** 主角最近传出去的重话（v3.39.0）：给「转述会失真」与「暗中的盘算」当原料 */
  recentPlayerChats?: Array<{ from: string; to: string; text: string; round: number }>;
  /** 已经在暗处推进的图谋（v3.39.0）：可继续推进，也可另起一件 */
  activePlots?: string[];
  /** v3.47.0：主角与在场者此刻真实的衣着（有没有穿、脱到哪一步）——传音房也得知道谁衣不蔽体 */
  attire?: string;
}

export const NPC_DRAMA_MAX = 3;
export const NPC_DRAMA_TEXT_MAX = 200;
export const NPC_DRAMA_WHY_MAX = 120;
const NPC_DRAMA_NAME_MAX = 30;

function clipStr(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 人物卡的 personality 有两种形状：字符串 / 数组 / 结构化对象（dominant、drive、habits…） */
export function describePersonality(p: unknown): string {
  if (!p) return "";
  if (typeof p === "string") return clipStr(p, 160);
  if (Array.isArray(p)) return clipStr(p.map((x) => clipStr(x, 40)).filter(Boolean).join("、"), 160);
  if (typeof p === "object") {
    const o = p as Record<string, unknown>;
    const bits = [
      clipStr(o.dominant, 40),
      clipStr(o.drive, 40),
      Array.isArray(o.habits) ? clipStr((o.habits as unknown[]).map((h) => clipStr(h, 24)).filter(Boolean).join("、"), 60) : "",
      clipStr(o.surface, 60),
      clipStr(o.middle, 60),
    ].filter(Boolean);
    return clipStr(bits.join("；"), 200);
  }
  return "";
}

/** 把角色卡（gameSaga.characterSheets 的一条）压成给模型看的人物卡；没有卡也至少留名字 */
export function personToDramaCast(name: string, sheet: unknown): NpcDramaCastMember {
  const s = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, unknown>;
  return {
    name: clipStr(name, NPC_DRAMA_NAME_MAX),
    role: clipStr(s.title || s.role, 40) || undefined,
    speech: clipStr(s.speech, 120) || undefined,
    personality: describePersonality(s.personality) || undefined,
    background: clipStr(s.background || s.notes, 200) || undefined,
  };
}

/** 最近写过的传音（做「不要重复」的黑名单，也给模型看口吻） */
export function recentDramaLines(
  threads: RemoteThread[] | undefined,
  max = 8
): NpcDramaHistoryLine[] {
  const out: NpcDramaHistoryLine[] = [];
  for (const t of threads || []) {
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    for (const m of msgs) {
      const members = t.members || [];
      const other = t.kind === "group" ? t.with : members.find((x) => x !== m.from) || t.with;
      out.push({ round: Number(m.round) || 0, from: m.from, to: other, text: m.text });
    }
  }
  return out
    .filter((l) => l.from && l.text)
    .slice(-max);
}

export function buildNpcDramaPrompt(input: NpcDramaPromptInput): { system: string; user: string } {
  const max = Math.max(1, Math.min(NPC_DRAMA_MAX, Math.trunc(input.max ?? NPC_DRAMA_MAX)));
  const system = [
    "你是一部群像小说的「传音房」——只写各人此刻私下递出去的传音，不写旁白，不写主角的戏。",
    "",
    "世界在自行运转。每个人都有自己的日子要过：功课、差事、病痛、心事、盘算、旧账、牵挂、没说出口的话。主角不在场、没去找他们的时候，他们照样按自己的性格与处境活着——不是所有人都围着主角转，也不是每一拍都非得有人动。",
    "",
    `你要做的，是从下面的人里挑出这一拍**真的会开口**的人（0 到 ${max} 个），写他/她发给另一个人的一条传音。`,
    "",
    "写法：",
    "1. 先想：这个人此刻在哪、在做什么、心里挂着什么（看人物卡与最近正文）；他/她为什么偏要现在找对方？说不出具体的理由，就别写这一条。",
    "2. 每个人只按自己的口吻说话：人物卡里的身份、性情、说话方式、背景决定用词、句子长短、分寸与脾气。同一个人前后要像同一个人；不同的人要明显不像同一个人。",
    "3. 传音是写给活人看的私信：会试探、会压着火、会示弱、会卖好、会讨价还价、会警告、会报信、会抱怨、会撒娇、会只寒暄半句。直接说想说的那件事，不用解释为什么想说。",
    "4. 禁止写「听说了……想弄明白」「我需要了解更多」这类打听模板，也禁止复述最近正文里的句子；最近写过的传音不要重复，也不许换个说法再说一遍。",
    "5. 不要每一拍都给主角发消息：多数传音是 NPC 彼此之间；只有当这个人此刻真的会想起主角（有求于她、挂念她、恼她、试探她、欠她人情）才写给主角。",
    "6. 只用人设与最近正文里可以推断他知道的事，不得让他说出不该知道的消息，不许编造正文里没有发生过的「大事」。",
    "7. 每条正文 text = 他真正会发出来的那几句话，最多两三句、十几到一百字；不要加引号，不要加「某某说：」，不要加动作或括号旁白，不要写「他写道」之类的转述。",
    "8. 只输出一个 JSON 数组，不要解释、不要代码块。没有值得写的就输出 []。每条形如：{\"from\":\"发信人\",\"to\":\"收信人\",\"text\":\"传音内容\",\"why\":\"一句旁观者能看懂的动机\"}",
    `9. from 必须是下面人物卡里的人（原样写）；to 可以是人物卡里的人，${input.playerName ? `或主角「${clipStr(input.playerName, 30)}」` : "或主角"}。from 不能等于 to。`,
    "10. 只能写给「认得的人」里的人——每个人物卡下面列了『认得的人（只能传给这些）』，from 与 to 必须互相认得。没列到的人，哪怕再有名、再好看、再厉害，也不许给他/她传音。",
    "11. 不要让全天下的人都认识主角，更不要让所有男人都惦记主角。他们各有各的日子、各自的恩怨、牵挂与盘算；主角只是这世上一个人，不是每个人的中心。主角不认识的人，不会凭空给她传音。",
    "11·补：只有主角真与某人产生了互动（传音、见面、交易、得罪、相救、许诺……），或故事正进行的事牵动到某人，才该有因这件事而起的传音；与眼下故事无关的闲话、礼节、问候一律不写。",
    ...GOSSIP_RULES,
    "15. 若这一拍有人因传音或见面得知了新的地方、新的物件，或主角身上多了一层气运（福缘、煞气、贵人相助之类），可在该条上加可选字段 \"place\":\"新地名\"、\"item\":\"新物品名\"、\"aura\":{\"name\":\"气运名\",\"desc\":\"一句话\"}。每拍至多各一样，必须是这条传音里自然带出来的；没有就不加，不许编。",
  ].join("\n");

  const lines: string[] = [];
  lines.push(`第 ${input.round} 拍 · 此刻所在：${clipStr(input.place, 30) || "未详"}${input.timeLabel ? ` · ${clipStr(input.timeLabel, 30)}` : ""}`);
  const narrative = clipStr(input.narrative, 1400);
  lines.push("", "【最近正文（节选）】", narrative || "（这一拍没有正文）");
  const action = clipStr(input.actionText, 240);
  if (action) lines.push("", "【主角这一拍做了什么（只是她的意图）】", action);
  const chatLines = gossipMaterialLines(input.recentPlayerChats || []);
  if (chatLines.length) lines.push("", ...chatLines);
  if (input.activePlots && input.activePlots.length) {
    lines.push("", "【已经在暗处推进的事（可继续推进，也可另起一件；不是每拍都要写）】", ...input.activePlots.map((p) => `- ${p}`));
  }
  const present = (input.present || []).map((x) => clipStr(x, 30)).filter(Boolean);
  lines.push("", "【正文里点了名的在场者】", present.length ? present.join("、") : "（没点名谁）");
  if (input.attire) {
    lines.push("", "【此刻各人身上的衣着 · 传音里提到某人时要当真】", input.attire);
  }

  lines.push("", "【人物卡】");
  const cast = (input.cast || []).filter((c) => c && c.name);
  if (!cast.length) lines.push("（没有可写的人）");
  for (const c of cast) {
    const bits = [
      c.role ? `身份：${c.role}` : "",
      c.personality ? `性格：${c.personality}` : "",
      c.speech ? `说话方式：${c.speech}` : "",
      c.background ? `背景/近况：${c.background}` : "",
    ].filter(Boolean);
    lines.push(`- ${c.name}${bits.length ? `（${bits.join("；")}）` : ""}`);
    if (Array.isArray(c.knows)) {
      const knows = c.knows.map((n) => clipStr(n, 30)).filter(Boolean);
      lines.push(
        knows.length
          ? `  认得的人（只能传给这些）：${knows.join("、")}`
          : "  认得的人：一个也没有——这一拍不能传出任何传音"
      );
    }
    const recent = (c.recent || []).map((x) => clipStr(x, 80)).filter(Boolean).slice(-2);
    if (recent.length) lines.push(`  最近传音里留下的话：${recent.join("　")}`);
  }

  const history = (input.history || []).filter((h) => h && h.from && h.text).slice(-8);
  lines.push("", "【最近写过的传音（不要重复）】");
  if (!history.length) lines.push("（还没有）");
  for (const h of history) {
    lines.push(`- ${h.round ? `第${h.round}拍 ` : ""}${h.from} → ${h.to || "？"}：「${clipStr(h.text, 120)}」`);
  }
  lines.push("", `请按上面的规矩，输出 JSON 数组（0–${max} 条）。`);
  return { system, user: lines.join("\n") };
}

/**
 * 解析模型返回的传音数组。任何不合规的条目直接丢掉（不补、不猜）；
 * 整个回复不是 JSON 就返回 []——宁可这一拍没人说话，也不塞模板。
 */
export function parseNpcDramaAnswer(raw: string, knownNames?: string[], edges?: AcquaintanceEdge[], eventBound=false): NpcDramaLine[] {
  if (!raw || typeof raw !== "string") return [];
  let s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const start = s.indexOf("[");
  const end = s.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  s = s.slice(start, end + 1);
  let data: unknown;
  try {
    data = JSON.parse(s);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const known = (knownNames || []).map((n) => clipStr(n, NPC_DRAMA_NAME_MAX)).filter(Boolean);
  const knownSet = known.length ? new Set(known) : null;
  const out: NpcDramaLine[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const from = clipStr(o.from, NPC_DRAMA_NAME_MAX);
    const to = clipStr(o.to, NPC_DRAMA_NAME_MAX);
    const text = clipStr(o.text, NPC_DRAMA_TEXT_MAX);
    if (!from || !to || !text || from === to) continue;
    if (knownSet && (!knownSet.has(from) || !knownSet.has(to))) continue;
    // v3.38.0 相识论：不是「名册上有名字」就能传音——两边必须有相识的证据
    if (edges && !isAcquainted(edges, from, to)) continue;
    const key = JSON.stringify([eventBound ? o.eventId : null,from,to,text]);
    if (seen.has(key)) continue;
    seen.add(key);
    const why = clipStr(o.why, NPC_DRAMA_WHY_MAX);
    const distortion = normalizeDistortion(o.distortion);
    let plot: NpcDramaLine["plot"];
    if (o.plot && typeof o.plot === "object") {
      const po = o.plot as Record<string, unknown>;
      const pt = clipStr(po.target, NPC_DRAMA_NAME_MAX);
      const pg = clipStr(po.goal, 80);
      if (pt && pg && pt !== from) {
        const allies = Array.isArray(po.allies)
          ? Array.from(new Set(po.allies.map((a) => clipStr(a, NPC_DRAMA_NAME_MAX)).filter((a) => a && a !== from))).slice(0, 5)
          : undefined;
        plot = { target: pt, goal: pg, ...(allies && allies.length ? { allies } : {}) };
      }
    }
    let aura: NpcDramaLine["aura"];
    if (o.aura && typeof o.aura === "object") {
      const ao = o.aura as Record<string, unknown>;
      const an = clipStr(ao.name, 24);
      const ad = clipStr(ao.desc, 80);
      if (an) aura = { name: an, ...(ad ? { desc: ad } : {}) };
    }
    const place = clipStr(o.place, 24);
    const itemName = clipStr(o.item, 30);
    out.push({
      from, to, text,
      ...(typeof o.eventId==="string" ? {eventId:o.eventId} : {}),
      ...(why ? { why } : {}),
      ...(distortion ? { distortion } : {}),
      ...(plot ? { plot } : {}),
      ...(place ? { place } : {}),
      ...(itemName ? { item: itemName } : {}),
      ...(aura ? { aura } : {}),
    });
    if (!eventBound && out.length >= NPC_DRAMA_MAX) break;
  }
  return out;
}

function dramaHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 把模型写好的传音并入 threads（同一对人有旧私聊就接上，没有就开一条）。
 *
 * 写进去之后把线程置回 `open`、清掉 replyDueRound：
 * `advanceThreads` 只会去推 `awaiting` 的线程，那样会再造出模板回复（「你说的我记下了…」）。
 * 下一拍要不要回、怎么回，同样交给下一拍的模型自己决定。
 */
export function mergeNpcDramaIntoThreads(input: {
  threads?: RemoteThread[] | unknown;
  lines?: NpcDramaLine[];
  round: number;
  seed: number;
  playerName?: string;
  /** 相识账：不在账上的两人，写出的传音一律不收（v3.38.0，防御性再筛一遍） */
  edges?: AcquaintanceEdge[];
}): RemoteThread[] {
  const lines = (input.lines || []).filter(
    (l) =>
      l && l.from && l.to && l.from !== l.to && l.text &&
      (!input.edges || isAcquainted(input.edges, l.from, l.to))
  );
  let out = normalizeThreads(input.threads);
  if (!lines.length) return out;
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const me = (input.playerName || "").trim();
  const isMe = (n: string) => !!me && n === me;
  lines.forEach((line, i) => {
    const findIdx = out.findIndex(
      (t) =>
        t.kind === "dm" &&
        // 旧 drive 模板开的线程（topic 是被截断的「听说了「…」）不接：feed 已把整条藏起来，
        // 新传音若接进去就成了隐形消息。另开一条干净的。
        !isLegacyThreadTopic(t.topic) &&
        (t.members || []).includes(line.from) &&
        (t.members || []).includes(line.to)
    );
    let thread: RemoteThread;
    if (findIdx >= 0) {
      thread = out[findIdx];
    } else {
      // v3.37.0：写给主角的传音，会话的 with 必须落在「对方（NPC）」身上。
      // 玩家聊天窗按 with 归档（标题=对方名）；以前 with 取了 line.to（=主角自己），
      // 结果会话列表里是「主角和自己聊」，玩家收得到却看不到、也回不了。
      const withPeer = isMe(line.to) ? line.from : line.to;
      thread = openThread({
        kind: "dm",
        with: withPeer,
        members: [line.from, line.to],
        from: line.from,
        topic: line.text.slice(0, 20),
        intent: "chat",
        round,
        seed: dramaHash(`${input.seed}|${line.from}|${line.to}|${round}|${i}`),
      });
    }
    const pushed = pushOutgoing(thread, {
      text: line.text,
      round,
      from: line.from,
      seed: dramaHash(`${input.seed}|${line.from}|${i}|${round}`),
      by: "npc",
    });
    if(line.eventId) pushed.messages[pushed.messages.length-1].eventId=line.eventId;
    const settled: RemoteThread = {
      ...pushed,
      members: [line.from,line.to],
      status: "open",
      replyDueRound: undefined,
      turns: (pushed.turns || 0) + 1,
    };
    if (findIdx >= 0) out = out.map((t, k) => (k === findIdx ? settled : t));
    else out = [...out, settled];
  });
  return out;
}
