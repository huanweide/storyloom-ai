/**
 * 幕后暗线小说（Off-Screen Novel Scenelet）
 *
 * 与碎片化传音或纯聊天气泡不同：
 * · 正文像真正的群像小说补充章（`body` 多段自然叙事，含环境、神态、博弈、对话甚至动手交锋）；
 * · 不固定字数/轮数，把事情自然写透写明白，并支持 `continueFrom` 续写（拒绝“寸止”）；
 * · 严格只从真实有角色卡的人物中选角，绝不用路人凑数；
 * · 支持自动开关、频率可调、顺序编号（1、2、3…）、涉己/江湖倾向与可选引导提示词权重；
 * · 读者（玩家）可见全过程，主角默认不知情（不写入主角记忆）。
 */

export type OffscreenFocus = "auto" | "self" | "world";
export type OffscreenMedium = "密谈" | "传音" | "密函" | "茶叙" | "暗会" | "交锋" | "暗线";

export interface OffscreenConfig {
  /** 默认开启 */
  enabled: boolean;
  /** 每 N 轮自动触发 1 幕；0 表示仅遇大事触发；默认 2 */
  everyRounds: number;
  /** 自动触发时的倾向权重 */
  autoFocus: OffscreenFocus;
  /** 可选常驻自动引导词 */
  autoHint?: string;
}

export const DEFAULT_OFFSCREEN_CONFIG: OffscreenConfig = {
  enabled: true,
  everyRounds: 2,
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
}

export interface OffscreenCastMember {
  name: string;
  role?: string;
  faction?: string;
  personality?: string;
  speech?: string;
  background?: string;
  location?: string;
  /** 仅包含与主角确有交集的真实记忆；无交集则留空，绝不塞假记忆 */
  playerMemory?: string[];
}

export interface OffscreenPromptInput {
  round: number;
  timeLabel?: string;
  place?: string;
  narrative?: string;
  worldRumors?: string[];
  activePlots?: string[];
  /** 近期真实战录、前章章纲大事（如「阿飞在街头交手中击败徐凤年」） */
  recentDeeds?: string[];
  cast: OffscreenCastMember[];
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
const VALID_MEDIUMS: OffscreenMedium[] = ["密谈", "传音", "密函", "茶叙", "暗会", "交锋", "暗线"];
const VALID_FOCUS: OffscreenFocus[] = ["auto", "self", "world"];
const MAJOR_EVENT_RE = /杀|死|夺|密谋|叛|大战|悬赏|宗主|皇|王府|秘境|截杀|重宝|打了一顿|交手/;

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
  const erRaw = Number(o.everyRounds);
  const everyRounds = Number.isFinite(erRaw)
    ? Math.max(0, Math.min(12, Math.trunc(erRaw)))
    : DEFAULT_OFFSCREEN_CONFIG.everyRounds;
  const autoFocus = normalizeFocus(o.autoFocus);
  const autoHint = clip(o.autoHint, 160);
  return {
    enabled,
    everyRounds,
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
    const body = cleanBody(o.body);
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
    out.push({
      id,
      ...(seq ? { seq } : {}),
      round,
      createdAt: Number.isFinite(Number(o.createdAt)) && Number(o.createdAt) > 0 ? Math.trunc(Number(o.createdAt)) : Date.now(),
      title,
      medium: normalizeMedium(o.medium),
      ...(place ? { place } : {}),
      cast: Array.from(castSet).slice(0, 8),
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

/**
 * 触发判据：
 * - 若 config.enabled === false → 关闭自动生成，返回 false；
 * - 遇新世界传闻 / 重大事件 / 战斗落幕 / 正文重大变故 → 必出；
 * - everyRounds > 0 时，按每 everyRounds 轮自动出 1 幕（0 表示仅大事触发）。
 */
export function shouldTriggerOffscreenScene(input: ShouldTriggerInput): boolean {
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const last = Math.max(0, Math.trunc(Number(input.lastSceneRound) || 0));
  if (round < 1) return false;
  if (input.config && !input.config.enabled) return false;
  if (input.hasNewWorldRumor || input.hasMajorEvent || input.hasActiveBattleEnded) return true;
  if (last < round && (input.attemptOutcome === "fatal" || input.attemptOutcome === "gained" || input.attemptOutcome === "costly")) {
    return true;
  }
  if (last < round && input.narrative && MAJOR_EVENT_RE.test(input.narrative)) {
    return true;
  }
  const every = input.config?.everyRounds ?? DEFAULT_OFFSCREEN_CONFIG.everyRounds;
  if (every <= 0) return false;
  return round >= every && (last <= 0 || round - last >= every);
}

export function buildOffscreenScenePrompt(input: OffscreenPromptInput): { system: string; user: string } {
  const me = clip(input.playerName, 24);
  const focus = normalizeFocus(input.focus);
  const hint = clip(input.hint, 160);
  const isContinue = !!input.continueFrom;

  const focusRule =
    focus === "self"
      ? `3. **倾向：与主角有关（涉己）**：围绕主角${me ? `「${me}」` : ""}近期**真实做过的大事、战绩或引发的波澜**（见下方「近期真实大事」与交集），写这些有卡人物在幕后怎么议论、评价、忌惮或盘算利用主角。**严禁硬编**主角没做过的事；若某人跟主角八竿子打不着，就别硬拉他凑数。`
      : focus === "world"
        ? `3. **倾向：与主角无关（江湖）**：**严禁提主角${me ? `「${me}」` : ""}一个字！**完全聚焦江湖传闻、势力格局、旧账恩怨与他们自己的暗中图谋。`
        : `3. **倾向：自动智能**：综合近期真实大事与世界传闻挑最有戏的一条线——若主角近期刚闹出惊动江湖的大动静且人物合理知情，可自然议论；否则专写他们自己的江湖恩怨与大局，绝不强凑主角。`;

  const system = [
    "你是一位顶级群像武侠/玄幻小说作家，正在写主线之外的**「幕后暗线」补充小说章节**。",
    "",
    "核心要求：",
    "1. **这是真正的暗线小说，不是聊天记录**：请像正常小说正文一样自然叙事，把环境氛围、动作神态、内心试探、原话对白、甚至翻脸拍案、拔刀交锋或暗中调度自然融为一体。不局限于传音，也不局限于纯对话。",
    "2. **自然篇幅，拒绝“寸止”**：不固定字数、不强卡轮数。不要啰嗦注水，也不要匆匆赶进度——这件事本身需要多少笔墨能写透、聊明白、演出锋芒与转折，就自然写足写完整，有起承转合，有真实落定。",
    focusRule,
    "4. **严格只用候选名单里真实有角色卡的人物**：绝不凭空编造无名路人、店小二或无名护卫来演主角戏。主角本人不在场、默认不知道这场幕后（禁止把主角放进 cast）。",
    "5. **贴脸人设，拒绝套话**：严格按人物卡的身份、性情、说话腔调落笔。每个人的反应、立场、算盘都截然不同；不要写「此事事关重大，切莫轻举妄动」这种空套话。",
    hint
      ? `6. **最高权重引导提示词**：读者特别想看——「${hint}」。请围绕这个方向选出最合适的人物，把这件事在幕后写深、写丰满、写出戏剧张力（仍须遵守不硬编与真角色卡原则）。`
      : "6. 若没有额外引导，请从世界传闻、活跃暗谋或近期大事里挑最有张力的一件事自然展开。",
    isContinue
      ? "7. **续写模式**：紧接下方【上一幕已写正文】的末尾继续往后写！**绝不重复前面已经写过的段落**，把冲突、博弈、可能的动手或善后推向更深处，给出新的阶段性落定。"
      : "7. 避开近期已演过的场名和结论；不复述主正文里已经写过的台词。",
    "8. 严格只输出单个 JSON 对象，不要 markdown 代码块、不要任何解释。格式如下：",
    '{"title":"4-14字章节式场名","medium":"密谈|传音|密函|茶叙|暗会|交锋|暗线","place":"发生地点或双方所在","hook":"引子（30字内）","cast":["人名A","人名B"],"body":"暗线小说正文（多段，段落之间用 \\n\\n 分隔）","outcome":"一句话落定/结局","plot":{"owner":"主使人名","target":"针对对象或地名","goal":"具体要干什么","allies":["同伙人名"]}}',
    "说明：body 内不要夹杂 JSON 键名；plot 仅在确实定下了具体阴谋或行动计划时填写，否则省略该字段。",
  ].join("\n");

  const lines: string[] = [];
  lines.push(`第 ${input.round} 轮${input.timeLabel ? ` · ${clip(input.timeLabel, 30)}` : ""}${input.place ? ` · 主角此刻所在：${clip(input.place, 30)}` : ""}`);

  if (input.continueFrom) {
    const prevBody = input.continueFrom.body || turnsToBody(input.continueFrom.turns);
    lines.push(
      "",
      `【上一幕已写正文：《${input.continueFrom.title}》】`,
      prevBody.slice(-2600),
      "",
      `上一幕暂定落定：${input.continueFrom.outcome}`,
      "请直接紧接末尾续写下一段暗线小说（body 只输出**新增部分**）。",
    );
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
  if (input.narrative) {
    lines.push("", "【主正文最近片段（仅供背景参照，不要复述）】", clip(input.narrative, 900));
  }

  lines.push("", "【可用真角色卡人物（严禁使用名单外无卡路人）】");
  for (const c of input.cast.slice(0, 10)) {
    const bits = [
      c.role ? `身份：${clip(c.role, 36)}` : "",
      c.faction ? `势力：${clip(c.faction, 20)}` : "",
      c.location ? `所在：${clip(c.location, 20)}` : "",
      c.personality ? `性格：${clip(c.personality, 80)}` : "",
      c.speech ? `腔调：${clip(c.speech, 60)}` : "",
      c.background ? `近况：${clip(c.background, 90)}` : "",
    ].filter(Boolean);
    lines.push(`- ${c.name}${bits.length ? `（${bits.join("；")}）` : ""}`);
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
      lines.push(`- 《${clip(input.recentSceneTitles?.[i], 28)}》：${clip(input.recentSceneOutcomes?.[i], 90)}`);
    }
  }

  lines.push("", "请直接输出符合要求的单个 JSON 对象。");
  return { system, user: lines.join("\n") };
}

export function parseOffscreenSceneAnswer(
  raw: string,
  opts: {
    round: number;
    allowedNames?: string[];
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
    const speaker = clip(to.speaker, 24);
    const line = clip(to.line, 300);
    if (!line || isBlockedSpeaker(speaker)) continue;
    const action = clip(to.action, 48);
    turns.push({ speaker, ...(action ? { action } : {}), line });
    turnSpeakers.add(speaker);
    if (turns.length >= 12) break;
  }

  const rawCast = Array.isArray(o.cast)
    ? o.cast.map((c) => clip(c, 24)).filter((c) => c && !isBlockedSpeaker(c))
    : [];
  const cast = Array.from(new Set([...rawCast, ...turnSpeakers])).slice(0, 8);

  const hasValidBody = body.length >= 60 && cast.length >= 2;
  const hasValidTurns = turns.length >= 3 && turnSpeakers.size >= 2;
  if (!hasValidBody && !hasValidTurns) return null;

  const round = Math.max(1, Math.trunc(Number(opts.round) || 1));
  const title = clip(o.title, 32) || `${cast.slice(0, 2).join("与")}暗线`;
  const outcome = clip(o.outcome, 200) || "此事暂告段落，暗流仍在涌动。";
  const place = clip(o.place, 48);
  const hook = clip(o.hook, 80);
  const hint = clip(opts.hint, 160);

  let plot: OffscreenScenePlotEffect | undefined;
  if (o.plot && typeof o.plot === "object") {
    const po = o.plot as Record<string, unknown>;
    const owner = clip(po.owner, 24);
    const target = clip(po.target, 32);
    const goal = clip(po.goal, 140);
    if (owner && target && goal && !isBlockedSpeaker(owner)) {
      const allies = Array.isArray(po.allies)
        ? Array.from(new Set(po.allies.map((a) => clip(a, 24)).filter((a) => a && a !== owner && !isBlockedSpeaker(a)))).slice(0, 6)
        : undefined;
      plot = { owner, target, goal, ...(allies?.length ? { allies } : {}) };
    }
  }

  return {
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
