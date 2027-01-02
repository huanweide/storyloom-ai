/**
 * 幕后景趣（Off-Screen Novel Scenelet）
 *
 * 与碎片化传音或纯聊天气泡不同：
 * · 正文像真正的群像小说补充章（`body` 多段自然叙事，含环境、神态、博弈、对话甚至动手交锋）；
 * · 不固定字数/轮数，把事情自然写透写明白，并支持 `continueFrom` 续写（拒绝“寸止”）；
 * · 严格只从真实有角色卡的人物中选角，绝不用路人凑数；
 * · 支持自动开关、仅大事触发、顺序编号（1、2、3…）、涉己/江湖倾向与可选引导提示词权重；
 * · 读者（玩家）可见全过程，主角默认不知情（不写入主角记忆）。
 */

import { composeGameProse, continuationProseCue, gameProse, type GameProseStyle } from "./game-prose";
import { readSceneMemories, readSceneSound, type SceneMemory, type SceneSound } from "./offscreen-memory";

export type OffscreenFocus = "auto" | "self" | "world";
export type OffscreenMedium = "景趣" | "密谈" | "传音" | "密函" | "茶叙" | "暗会" | "交锋" | "暗线";

export interface OffscreenConfig {
  /** 默认开启 */
  enabled: boolean;
  /** 旧档兼容字段，统一读作 0（仅大事） */
  everyRounds: number;
  /** 自动触发时的倾向权重 */
  autoFocus: OffscreenFocus;
  /** 可选常驻自动引导词 */
  autoHint?: string;
}

export const DEFAULT_OFFSCREEN_CONFIG: OffscreenConfig = {
  enabled: true,
  everyRounds: 0,
  autoFocus: "auto",
};

export interface OffscreenSceneTurn {
  speaker: string;
  action?: string;
  line: string;
}

export interface OffscreenScenePlotEffect {
  owner: string;
  target: string;
  goal: string;
  allies?: string[];
}

export interface OffscreenScene {
  id: string;
  /** 1-based 顺序编号：1、2、3、4、5… */
  seq?: number;
  round: number;
  createdAt: number;
  title: string;
  medium: OffscreenMedium;
  place?: string;
  cast: string[];
  hook?: string;
  /** 真正的暗线小说正文（多段 \n\n 分段，融合环境/动作/对话/交手） */
  body?: string;
  /** 兼容旧版对话数组；纯正文模式下可为空数组 */
  turns: OffscreenSceneTurn[];
  outcome: string;
  /** 本幕倾向 */
  focus?: OffscreenFocus;
  /** 生成本幕时用户输入的引导提示词 */
  hint?: string;
  plot?: OffscreenScenePlotEffect;
  memories?: SceneMemory[];
  sound?: SceneSound;
}

export interface OffscreenCastMember {
  name: string;
  aliases?: string[];
  relationNote?: string;
  role?: string;
  faction?: string;
  personality?: string;
  speech?: string;
  background?: string;
  location?: string;
  /** 仅包含与主角确有交集的真实记忆；无交集则留空，绝不塞假记忆 */
  playerMemory?: string[];
  privateRecall?: string[];
  privateTemperament?: string;
  gender?: string;
}

export interface OffscreenPromptInput {
  proseStyle?: GameProseStyle;
  round: number;
  timeLabel?: string;
  place?: string;
  narrative?: string;
  worldRumors?: string[];
  activePlots?: string[];
  /** 近期真实战录、前章章纲大事（如「阿飞在街头交手中击败徐凤年」） */
  recentDeeds?: string[];
  cast: OffscreenCastMember[];
  identity?: string;
  featured?: string[];
  event?: string;
  recentSceneTitles?: string[];
  recentSceneOutcomes?: string[];
  playerName?: string;
  focus?: OffscreenFocus;
  hint?: string;
  /** 续写模式：紧接上一幕正文往下写，避免“寸止” */
  continueFrom?: OffscreenScene;
}

export interface ShouldTriggerInput {
  round: number;
  lastSceneRound: number;
  narrative?: string;
  attemptOutcome?: string;
  hasNewWorldRumor?: boolean;
  hasMajorEvent?: boolean;
  hasActiveBattleEnded?: boolean;
  config?: OffscreenConfig;
}

export const OFFSCREEN_SCENE_MAX = 40;
const VALID_MEDIUMS: OffscreenMedium[] = ["景趣", "密谈", "传音", "密函", "茶叙", "暗会", "交锋", "暗线"];
const VALID_FOCUS: OffscreenFocus[] = ["auto", "self", "world"];
function clip(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanBody(v: unknown, max = 6000): string {
  return String(v ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

function stableHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function normalizeMedium(v: unknown): OffscreenMedium {
  const s = clip(v, 8);
  if (VALID_MEDIUMS.includes(s as OffscreenMedium)) return s as OffscreenMedium;
  if (/打|战|交锋|拔刀|过招|截杀|动手/.test(s)) return "交锋";
  if (/传音|千里|玉符/.test(s)) return "传音";
  if (/信|函|帖|飞鸽/.test(s)) return "密函";
  if (/茶|酒|席|宴/.test(s)) return "茶叙";
  if (/暗会|堂|殿|盟/.test(s)) return "暗会";
  if (/暗线/.test(s)) return "暗线";
  return "密谈";
}

function normalizeFocus(v: unknown): OffscreenFocus {
  const s = String(v ?? "").trim();
  return VALID_FOCUS.includes(s as OffscreenFocus) ? (s as OffscreenFocus) : "auto";
}

export function normalizeOffscreenConfig(raw: unknown): OffscreenConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_OFFSCREEN_CONFIG };
  }
  const o = raw as Record<string, unknown>;
  const enabled = typeof o.enabled === "boolean" ? o.enabled : DEFAULT_OFFSCREEN_CONFIG.enabled;
  const autoFocus = normalizeFocus(o.autoFocus);
  const autoHint = clip(o.autoHint, 160);
  return {
    enabled,
    everyRounds: 0,
    autoFocus,
    ...(autoHint ? { autoHint } : {}),
  };
}

/** 将旧版 turns 渲染为可读小说段落（供续写或降级合并使用） */
export function turnsToBody(turns: OffscreenSceneTurn[]): string {
  return (turns || [])
    .filter((t) => t && t.speaker && t.line)
    .map((t) => (t.action ? `${t.speaker}${t.action}：“${t.line}”` : `${t.speaker}道：“${t.line}”`))
    .join("\n\n");
}

export function normalizeOffscreenScenes(raw: unknown): OffscreenScene[] {
  if (!Array.isArray(raw)) return [];
  const out: OffscreenScene[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const title = clip(o.title, 32);
    const outcome = clip(o.outcome, 200);
    const body = cleanBody(o.body, 60000);
    const turnsRaw = Array.isArray(o.turns) ? o.turns : [];
    const turns: OffscreenSceneTurn[] = [];
    for (const t of turnsRaw) {
      if (!t || typeof t !== "object") continue;
      const to = t as Record<string, unknown>;
      const speaker = clip(to.speaker, 24);
      const line = clip(to.line, 300);
      if (!speaker || !line) continue;
      const action = clip(to.action, 48);
      turns.push({ speaker, ...(action ? { action } : {}), line });
      if (turns.length >= 12) break;
    }
    const hasValidBody = body.length >= 40;
    const hasValidTurns = turns.length >= 3;
    if (!title || !outcome || (!hasValidBody && !hasValidTurns)) continue;

    const castSet = new Set<string>();
    if (Array.isArray(o.cast)) {
      for (const c of o.cast) {
        const name = clip(c, 24);
        if (name) castSet.add(name);
      }
    }
    for (const t of turns) castSet.add(t.speaker);
    const round = Math.max(1, Math.trunc(Number(o.round) || 1));
    const id = clip(o.id, 64) || `scene_r${round}_${stableHash(`${title}|${outcome}`)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const place = clip(o.place, 48);
    const hook = clip(o.hook, 80);
    const hint = clip(o.hint, 160);
    const seqNum = Number(o.seq);
    const seq = Number.isFinite(seqNum) && seqNum > 0 ? Math.trunc(seqNum) : undefined;
    const focus = o.focus ? normalizeFocus(o.focus) : undefined;

    let plot: OffscreenScenePlotEffect | undefined;
    if (o.plot && typeof o.plot === "object") {
      const po = o.plot as Record<string, unknown>;
      const owner = clip(po.owner, 24);
      const target = clip(po.target, 32);
      const goal = clip(po.goal, 140);
      if (owner && target && goal) {
        const allies = Array.isArray(po.allies)
          ? Array.from(new Set(po.allies.map((a) => clip(a, 24)).filter((a) => a && a !== owner))).slice(0, 6)
          : undefined;
        plot = { owner, target, goal, ...(allies?.length ? { allies } : {}) };
      }
    }
    const cast = Array.from(castSet).slice(0, 8);
    const memories = readSceneMemories(o.memories, cast);
    const source = o.sound as Partial<SceneSound> | undefined;
    const sound = source && readSceneSound(body, source.line, source.sessionId, source.round);
    out.push({
      id,
      ...(seq ? { seq } : {}),
      round,
      createdAt: Number.isFinite(Number(o.createdAt)) && Number(o.createdAt) > 0 ? Math.trunc(Number(o.createdAt)) : Date.now(),
      title,
      medium: normalizeMedium(o.medium),
      ...(place ? { place } : {}),
      cast,
      ...(memories.length ? { memories } : {}),
      ...(sound ? { sound } : {}),
      ...(hook ? { hook } : {}),
      ...(hasValidBody ? { body } : {}),
      turns,
      outcome,
      ...(focus ? { focus } : {}),
      ...(hint ? { hint } : {}),
      ...(plot ? { plot } : {}),
    });
  }
  const sliced = out.slice(-OFFSCREEN_SCENE_MAX);
  let maxSeq = sliced.reduce((m, s) => Math.max(m, s.seq || 0), 0);
  if (maxSeq === 0) {
    return sliced.map((s, i) => ({ ...s, seq: i + 1 }));
  }
  return sliced.map((s) => {
    if (s.seq && s.seq > 0) return s;
    maxSeq += 1;
    return { ...s, seq: maxSeq };
  });
}

/** 生成期间手动窥听也可能写入。锁内按最新卷册分配编号，重试不重复追加。 */
export function appendOffscreenScene(latest: OffscreenScene[] | undefined, scene: OffscreenScene): OffscreenScene[] {
  const current = normalizeOffscreenScenes(latest);
  if (current.some(s => s.id === scene.id)) return current;
  const seq = current.reduce((max, s) => Math.max(max, s.seq || 0), 0) + 1;
  return normalizeOffscreenScenes([...current, { ...scene, seq }]);
}

/** 只信本轮结算。普通收益、陈年传闻和正文中的称谓均不代表发生了大事。 */
export function shouldTriggerOffscreenScene(input: ShouldTriggerInput): boolean {
  if (!Number.isFinite(input.round) || input.round < 1 || input.config?.enabled === false) return false;
  if (input.lastSceneRound === input.round) return false;
  return !!(input.hasMajorEvent || input.hasActiveBattleEnded || input.attemptOutcome === "fatal");
}

export function buildOffscreenScenePrompt(input: OffscreenPromptInput): { system: string; user: string } {
  const me = clip(input.playerName, 24);
  const focus = normalizeFocus(input.focus);
  const hint = clip(input.hint || input.continueFrom?.hint, 160);
  const isContinue = !!input.continueFrom;

  const focusRule = focus === "self"
    ? `与主角有关（涉己）。引子里的“我、我的”通常指主角「${me || "主角"}」。写别人背着主角过的那一截日子，主角可只在一句念头里出现。`
    : focus === "world"
      ? `江湖。严禁提主角${me ? `「${me}」` : ""}一个字。写这些人自己的生活、欲念、笑料和关系。`
      : "找一件台面上看不出来的私事。即便起因是大事，落笔也可以很小。";

  const prose = gameProse(input.proseStyle, "offscreen");
  const system = [
    "你在为同一本小说写一场幕后景趣。幕后指主角不知道的事情，玩家读得到，主角此刻并不知情。人物自己活着，镜头可以贴着他的脑子走。不预设偷听者，别替主角折返，别默认有脚步声、隔墙接话、被撞破或被抓包。永远无人发现也完全成立。",
    focusRule,
    "body 采用贴近人物的第三人称限知视角。心声沿用本人语气，不写成用‘我’自述，也别句句加‘她想’。真正开口的对白保留正常人称。引子、旧幕和旧记忆里的自述不改变叙事视角。",
    "选题的最高权重引导提示词在引子里。人物卡定这人的脾气，旧事定彼此的关系。看准本人平日最在乎的一件事，接着写到私心露出来之后，多走一步。不能用打断、转场或‘没再往下想’藏住答案。",
    ...(prose.active ? [
      "本人的欲望、偏见和顾虑照实写。没发生的事情只可在脑中排演，别凭空增添冲突。场景和人物按本书来。",
    ] : [
      "成年人的好色和性幻想可以直写。照人物卡里那点具体偏好写出想做的事。想骂就把脏话写全。惯用敬语的人有自己的歪理。千万别照搬别人的癖好。",
      "笔法短例，案情、人名和动作都不进这本书。",
      "巡夜人照规矩不能进门。茶端到门槛上，靴尖往外挪了半寸。好，能喝了。",
      "掌柜拨完算盘，欠款两清。糟了，往后给那姑娘写信，连个讨债的由头都没了。提笔又记了两文，寄信的脚钱。",
      "头一回输剑，向来好胜的剑客整夜没睡。倒巴不得明儿还输。姓章的王八蛋赢了就爱骑在人身上，拿剑鞘敲着脸逼人叫好哥哥。午后那阵光顾着嘴硬，没顾上尝一口近在跟前的嘴。再来一回，叫声爹都成。",
    ]),
    "气味只在合情境时写，用具体名词，凭本人经验辨出来源，别把气味引出的联想当证据。独白、悄悄话、心里的小剧场都能独立成戏。",
    "最锋利的一句要出现在 body。遮住 memories，光看正文也能听见这人最不肯说出口的原话。别加诊断或总结。",
    "回忆里的原话、动作和接触部位严格沿用原文，别随手给台词数字数。凭空添的事只能是幻想。认清谁对谁说话、谁在想谁。不能逐字回想自己根本没听到的台词；相邻两个他或她容易混，就用名字。实际出场的人只从名单里选，独角戏可以只有一个人。cast 填本名，小说里照常用昵称。上幕的旧误称服从认人表。绝不把被想起的人拉到现场给主角解惑。",
    isContinue
      ? "续写模式。承接上一幕末尾的动作、语气和未尽的念头。只写新增部分，不重演旧事，不重复上次的记忆。"
      : "这一幕从人物最有意思的一刻写起。别复述主线，别重复上一幕的包袱。",
    '仅输出一个 JSON 对象，格式 {"title":"场名","medium":"景趣","place":"实际地点","hook":"引子","cast":["本名"],"body":"多段小说原文，至少60字，段落用\\n\\n分隔","outcome":"收住时的一件小事","memories":[{"who":"本名","fact":"自己确实做过或见到的事","thought":"逐字摘录本段正文中最关键的心声原句","cue":"日后被勾起时一个可见的细微反应"}],"audible":""}。',
    "先写完整小说，再记忆。每个当事人只记自己的事：fact 只记亲历；thought 只从本次 body 逐字摘录本人最关键的连续一两句（100字内），不改写、不补写结论。想写进 thought 而正文还没有的那一层，必须先写到正文里，再摘原句。cue 只写以后可能露出的外在动作，无则留空。audible 默认空串；仅当本段真有人开口说出一句话，可摘录一句带引号的原话（去掉外层引号）。回忆、内心独白、想象都不能填。不得为填字段强添台词。",
    "寻常事用景趣。其他场面可选密谈、传音、密函、茶叙、暗会、交锋、暗线。景趣、抱怨、气话都不填 plot。只在确实敲定了要做的暗谋时另填 plot，包含 owner、target、goal、allies。",
  ].join("\n");

  const lines = [`第 ${input.round} 轮${input.timeLabel ? ` · ${clip(input.timeLabel, 30)}` : ""}`];
  if (input.place && focus !== "world") lines.push("主角所在（幕后可在别处）：" + clip(input.place, 30));
  if (hint) lines.push("【引子】" + hint);
  if (input.identity) lines.push("【认人表】", input.identity);
  if (input.featured?.length) lines.push("【点名人物】" + input.featured.join("、") + "。镜头跟着点名的人走，正文至少写出一次本人的原称或本名，不可换人。");
  if (input.event) lines.push("【刚发生的大事】" + clip(input.event, 220));
  if (input.continueFrom) {
    const prev = input.continueFrom;
    const prevBody = prev.body || turnsToBody(prev.turns);
    lines.push(`【上一幕已写正文：《${prev.title}》 · ${prev.place || ""}】`, prevBody.slice(-2600), "接此处写，只输出新增部分。");
  }

  if (input.recentDeeds && input.recentDeeds.length) {
    lines.push("", "【近期真实大事 / 战录 / 前章纪要】", ...input.recentDeeds.slice(0, 8).map((d) => `- ${clip(d, 180)}`));
  }
  if (input.worldRumors && input.worldRumors.length) {
    lines.push("", "【当前江湖传闻与风声】", ...input.worldRumors.slice(0, 6).map((r) => `- ${clip(r, 140)}`));
  }
  if (input.activePlots && input.activePlots.length) {
    lines.push("", "【暗处正在发酵的图谋】", ...input.activePlots.slice(0, 6).map((p) => `- ${clip(p, 160)}`));
  }
  if (input.narrative && focus !== "world") {
    lines.push("", "【正文原句，参考称呼、动作和口气，旧误称以认人表为准】", input.narrative.slice(-1500));
  }

  lines.push("", "【可用真角色卡人物（严禁使用名单外无卡路人）】");
  for (const c of input.cast.slice(0, 10)) {
    const bits = [
      c.aliases?.length ? "又称：" + c.aliases.join("、") : "",
      focus !== "world" && c.relationNote ? "和主角的关系：" + clip(c.relationNote, 80) : "",
      c.gender ? `性别：${c.gender}` : "",
      c.role ? `身份：${clip(c.role, 36)}` : "",
      c.faction ? `势力：${clip(c.faction, 20)}` : "",
      c.location ? `所在：${clip(c.location, 20)}` : "",
      c.personality ? `性格：${clip(c.personality, 80)}` : "",
      c.speech ? `腔调：${clip(c.speech, 60)}` : "",
      c.background ? `近况：${clip(c.background, 90)}` : "",
    ].filter(Boolean);
    lines.push(`- ${c.name}${bits.length ? `（${bits.join("；")}）` : ""}`);
    if (c.privateTemperament) {
      lines.push("  只有" + c.name + "本人才有的私下性情（外界不知）。这决定他独处时的取舍，不能照抄成标签或当作已发生的情节：" + c.privateTemperament);
    }
    if (c.privateRecall?.length) {
      lines.push("  仅" + c.name + "本人记得，其他人不能读心：" + c.privateRecall.join(" / "));
    }
    if (focus !== "world" && c.playerMemory && c.playerMemory.length) {
      lines.push(`  与主角的真实交集：${c.playerMemory.slice(0, 2).map((m) => clip(m, 70)).join("；")}`);
    } else if (focus === "world") {
      lines.push(`  禁提主角`);
    }
  }

  if (!input.continueFrom && (input.recentSceneTitles?.length || input.recentSceneOutcomes?.length)) {
    lines.push("", "【近期已演过的幕后戏（勿重复）】");
    const n = Math.max(input.recentSceneTitles?.length || 0, input.recentSceneOutcomes?.length || 0);
    for (let i = 0; i < Math.min(5, n); i++) {
      lines.push(`- 《${clip(input.recentSceneTitles?.[i], 28)}》` + (hint ? "" : `：${clip(input.recentSceneOutcomes?.[i], 90)}`));
    }
  }

  if (hint) lines.push("", "照应引子的事，别复刻引子的人称和句法。");
  if (prose.anti && input.continueFrom) {
    const cue = continuationProseCue(input.continueFrom.body || turnsToBody(input.continueFrom.turns));
    if (cue) lines.push(cue);
  }
  if (!prose.tail) lines.push("正文和心声都用第三人称。最要紧的一步在正文演完。");
  const styled = composeGameProse(system, lines.join("\n"), prose);
  return {system:styled.system, user:styled.user + "\n请直接输出符合要求的单个 JSON 对象。"};
}

function splitIdentity(text: string, from: string, to: string): boolean {
  for (const part of text.split(from).slice(1)) {
    const end = part.indexOf(to);
    if (end < 0 || end > 22) continue;
    const between = part.slice(0, end);
    if (/^(?:和|与|跟|、)$/.test(between) || /^[^。！？”“\n]{0,18}(?:对|朝|冲|问|看着|瞪着|吩咐|交给|递给|塞给|推给|转交给|叫来|喊来)$/.test(between)) return true;
  }
  return false;
}

export function parseOffscreenSceneAnswer(
  raw: string,
  opts: {
    round: number;
    allowedNames?: string[];
    sessionId?: string;
    addresses?: ReadonlyMap<string, string>;
    featured?: string[];
    continuing?: boolean;
    playerName?: string;
    seed?: string;
    focus?: OffscreenFocus;
    hint?: string;
    seq?: number;
  },
): OffscreenScene | null {
  if (!raw || typeof raw !== "string") return null;
  let s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  s = s.slice(start, end + 1);
  let data: unknown;
  try {
    data = JSON.parse(s);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const me = clip(opts.playerName, 24);
  const allowed = opts.allowedNames && opts.allowedNames.length
    ? new Set(opts.allowedNames.map((n) => clip(n, 24)).filter(Boolean))
    : null;
  const canonical = (v: unknown) => {
    const name = clip(v, 24);
    return opts.addresses?.get(name) || name;
  };
  const isBlockedSpeaker = (name: string) =>
    !name || name === "主角" || (!!me && name === me) || (allowed !== null && !allowed.has(name));

  // 优先解析小说正文 body
  const body = cleanBody(o.body);
  // 同时兼容旧格式 turns
  const turnsRaw = Array.isArray(o.turns) ? o.turns : [];
  const turns: OffscreenSceneTurn[] = [];
  const turnSpeakers = new Set<string>();
  for (const t of turnsRaw) {
    if (!t || typeof t !== "object") continue;
    const to = t as Record<string, unknown>;
    const speaker = canonical(to.speaker);
    const line = clip(to.line, 300);
    if (!line || isBlockedSpeaker(speaker)) continue;
    const action = clip(to.action, 48);
    turns.push({ speaker, ...(action ? { action } : {}), line });
    turnSpeakers.add(speaker);
    if (turns.length >= 12) break;
  }

  const listed = Array.isArray(o.cast) ? o.cast.map(canonical).filter(Boolean) : [];
  if (opts.addresses && listed.some(n => isBlockedSpeaker(n) && n !== me && n !== "主角")) return null;
  const rawCast = listed.filter(n => !isBlockedSpeaker(n));
  const cast = Array.from(new Set([...rawCast, ...turnSpeakers])).slice(0, 8);

  if (opts.featured?.length && !opts.featured.some(name => {
    if (!cast.includes(name)) return false;
    if (opts.continuing || !body || body.includes(name)) return true;
    return Array.from(opts.addresses || []).some(([alias, owner]) => owner === name && body.includes(alias));
  })) return null;
  if (opts.addresses) {
    // 别名可以用在叙述和对白里，不能变成接东西或对话的另一个人。
    const text = [body, ...turns.map(t => t.speaker + t.line), clip(o.outcome, 200)].join("\n");
    for (const [alias, owner] of opts.addresses) {
      if (!text.includes(alias) || !text.includes(owner)) continue;
      if (splitIdentity(text, alias, owner) || splitIdentity(text, owner, alias)) return null;
    }
  }
  const hasValidBody = body.length >= 60 && cast.length >= 1;
  const hasValidTurns = turns.length >= 3 && turnSpeakers.size >= 2;
  if (!hasValidBody && !hasValidTurns) return null;

  const round = Math.max(1, Math.trunc(Number(opts.round) || 1));
  const title = clip(o.title, 32) || `${cast.slice(0, 2).join("与")}轶事`;
  const outcome = clip(o.outcome, 200) || "这一幕到此打住。";
  const place = clip(o.place, 48);
  const hook = clip(o.hook, 80);
  const hint = clip(opts.hint, 160);

  let plot: OffscreenScenePlotEffect | undefined;
  if (o.plot && typeof o.plot === "object") {
    const po = o.plot as Record<string, unknown>;
    const owner = canonical(po.owner);
    const target = opts.addresses?.get(clip(po.target, 32)) || clip(po.target, 32);
    const goal = clip(po.goal, 140);
    if (normalizeMedium(o.medium) !== "景趣" && owner && target && owner !== target && goal && !isBlockedSpeaker(owner) && cast.includes(owner)) {
      const allies = Array.isArray(po.allies)
        ? Array.from(new Set(po.allies.map(canonical).filter((a) => a && a !== owner && !isBlockedSpeaker(a)))).slice(0, 6)
        : undefined;
      plot = { owner, target, goal, ...(allies?.length ? { allies } : {}) };
    }
  }

  const memories = readSceneMemories(o.memories, cast, opts.addresses, hasValidBody ? body : undefined);
  // 旧模型漏了记忆栏时，独角戏本人仍可记起原文。不把多人场面的全知视角分给每个人。
  if (!memories.length && hasValidBody && cast.length === 1) {
    memories.push({who: cast[0], thought: body.split(/\n+/).at(-1)!.trim().slice(-85)});
  }
  const sound = readSceneSound(body, o.audible, opts.sessionId, round);
  return {
    ...(memories.length ? { memories } : {}),
    ...(sound ? { sound } : {}),
    id: `scene_r${round}_${stableHash(`${opts.seed || ""}|${title}|${outcome}|${(body || turns[0]?.line || "").slice(0, 30)}`)}`,
    ...(opts.seq && opts.seq > 0 ? { seq: Math.trunc(opts.seq) } : {}),
    round,
    createdAt: Date.now(),
    title,
    medium: normalizeMedium(o.medium),
    ...(place ? { place } : {}),
    cast,
    ...(hook ? { hook } : {}),
    ...(hasValidBody ? { body } : {}),
    turns,
    outcome,
    ...(opts.focus ? { focus: opts.focus } : {}),
    ...(hint ? { hint } : {}),
    ...(plot ? { plot } : {}),
  };
}
