/**
 * v3.91.0 · 暗牢自由聊天推演（纯函数，LLM 只负责说人话，数值全在这里确定性结算）
 *
 * · 玩家可以对她说任意话：安抚/夸奖/命令/羞辱/调戏/露骨挑逗都会被她听进去；
 * · 每次推演只按语气给小幅数值，且「每轮」增加的总点数有硬上限（CHAT_ROUND_CAP=12，单句≤6）；
 * · 恶言也会当场有后果；说到动情处可能高潮（并触发「禁止高潮」违约）；
 * · 自定义规则会进入她的规矩表，与固定规则一起计入规则数平衡。
 */
import { applyPhysiology } from "./training-physiology";
import type { ChatLogEntry, TrainingState } from "./training-buttons";
import { adaptTrainingText, resolveActorGender, resolveTargetGender, trainingPronoun } from "./training-gender";
import { applyCustomRulePenalty, detectCustomRuleViolation } from "./training-rules";

export const CHAT_ROUND_CAP = 12;
export const CHAT_MESSAGE_POS_CAP = 6;
export const CHAT_MAX_CHARS = 160;
export const CUSTOM_RULE_MAX = 8;

type ChatStat = "resistance" | "dependency" | "pride" | "fear" | "taming" | "spoiling" | "despair" | "mood";
const STAT_LABEL: Record<ChatStat, string> = {
  resistance: "抵抗", dependency: "依赖", pride: "自尊", fear: "畏惧",
  taming: "驯服", spoiling: "娇惯", despair: "绝望", mood: "心境",
};
const STAT_ORDER: ChatStat[] = ["dependency", "mood", "taming", "fear", "resistance", "pride", "despair", "spoiling"];

export type ChatTone = "soft" | "command" | "harsh" | "tease" | "neutral";

export interface ChatAnalysis {
  tone: ChatTone;
  tags: string[];
  explicit: boolean;
  deltas: Partial<Record<ChatStat, number>>;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function normalizeCustomRules(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : [];
  return Array.from(new Set(
    arr.map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 24)).filter(Boolean),
  )).slice(0, CUSTOM_RULE_MAX);
}

// 命令针对听者。只认完整祈使句，避免把提问、转述和玩家自身的动作结算到对方身上。
function hasDirectCommand(text: string): boolean {
  const line = text.replace(/\s+/gu, "");
  if (/[?？吗么呢“”‘’「」『』"']|如果|倘若|要是|假如|的话|听说|据说|(?:说|喊|讲|问|叫)(?:道|过|了句)?[，,:：]|(?:^|[，,])(?:别|不|不要)[，,]|记得|回忆|昨天|刚才|曾经|要不要|能不能|好不好|行不行|可不可以/u.test(line)) return false;
  const imperative = /^(?:我命令你|命令你|你)?(?:请|快点?|赶紧|立刻|马上|乖乖|现在就?)?(?:给我)?(?:老老实实)?(?:跪下去?|跪好|跪|抬头|抬起头来?|看着我|过来|趴下|趴|张嘴|腿分开|把腿分开|守规矩|规矩点|照做|听我的)(?:一下|点|吧|啊|呀)?$/u;
  return line.split(/[，,、。.!！;；]/u).some(part =>
    imperative.test(part) || /^(?:你)?不许(?:乱动|动|说话|出声|离开|哭|笑|反抗|作弊|逃跑|逃走|碰我)$/u.test(part),
  );
}

export function analyzeChatText(raw: string): ChatAnalysis {
  const text = String(raw || "").trim().slice(0, CHAT_MAX_CHARS);
  const has = (words: string[]) => words.some((w) => text.includes(w));
  const soft = has(["乖", "别怕", "不怕", "辛苦", "抱抱", "抱", "哄", "温柔", "喜欢你", "爱你", "疼你", "没事", "慢慢来", "好孩子", "真棒", "漂亮", "可爱", "谢谢", "听话", "陪我"]);
  const praise = has(["乖", "好孩子", "真棒", "漂亮", "可爱", "做得好", "进步"]);
  const command = hasDirectCommand(text);
  const harsh = has(["贱", "骚", "母狗", "废物", "畜生", "恶心", "去死", "欠收拾", "欠调教", "下贱"]);
  const tease = has(["想我", "亲", "摸摸", "抱抱", "贴", "宠", "今晚", "陪我睡", "侍寝", "疼疼"]);
  const explicit = has(["湿了", "高潮", "自慰", "想要我", "弄你", "插", "操", "做爱", "脱光", "给我看", "想要了"]);
  const d: Partial<Record<ChatStat, number>> = {};
  const add = (k: ChatStat, v: number) => { d[k] = (d[k] || 0) + v; };
  if (soft) { add("dependency", 2); add("mood", 2); add("fear", -1); add("resistance", -1); }
  if (praise) { add("dependency", 1); add("mood", 2); }
  if (command) { add("taming", 1); add("fear", 1); add("resistance", -1); }
  if (harsh) { add("pride", -2); add("despair", 2); add("fear", 1); add("resistance", 1); }
  if (tease) { add("dependency", 1); add("mood", 2); add("resistance", -1); }
  if (explicit) { add("mood", 2); add("dependency", 1); add("resistance", -1); }
  const tone: ChatTone = harsh ? "harsh" : explicit || tease ? "tease" : command ? "command" : soft || praise ? "soft" : "neutral";
  const tags: string[] = [];
  if (soft) tags.push("安抚");
  if (praise) tags.push("夸奖");
  if (command) tags.push("命令");
  if (harsh) tags.push("羞辱");
  if (tease) tags.push("调戏");
  if (explicit) tags.push("露骨挑逗");
  return { tone, tags, explicit, deltas: d };
}

export interface ChatOutcome {
  ok: boolean;
  error?: string;
  state: TrainingState;
  fixedReply: string;
  deltas: string[];
  climax: boolean;
  pulse: "none" | "climax" | "hit" | "shiver";
  ruleBreach?: string;
  fainted?: boolean;
  pregnancyNotice?: string;
  budgetLeft: number;
  spent: number;
  capsuleLine: string;
}

function fallbackReply(tone: ChatTone, target: string, s: TrainingState, isSelf = false): string {
  const nm = isSelf ? "你" : target;
  if (tone === "harsh") return `${nm}被这话刺得脸色发白，别过脸去，指尖却攥紧了衣角。`;
  if (tone === "command") return s.taming >= 45 ? `${nm}迟疑了一瞬，还是照着你的话做了，耳根悄悄泛红。` : `${nm}抿着唇没动，眼底还压着几分抗拒。`;
  if (tone === "tease") return s.mood >= 55 ? `${nm}红着脸啐了一口，却没有真的躲开。` : `${nm}垂下眼，睫毛轻轻颤了一下。`;
  if (tone === "soft") return s.dependency >= 55 ? `${nm}抬眼看你，声音低下来：「……你别走太远。」` : `${nm}绷紧的肩松了一点，却还没完全信你。`;
  return `${nm}安静听着，半晌才轻轻应了一声。`;
}

export function buildDungeonChatPrompt(args: {
  actor: string; target: string; text: string; state: TrainingState; round: number;
  /** v3.92：目标性别与是否自调（缺省兼容旧调用） */
  targetGender?: unknown; isSelf?: boolean;
  recent?: {kind:string;part:string;count:number;grade:string;visible:boolean;age:number}[];
}): { system: string; user: string } {
  const { actor, target, text, state: s, round } = args;
  const targetGender = resolveTargetGender(args.targetGender);
  const isSelf = args.isSelf ?? actor === target;
  const who = trainingPronoun(targetGender);
  const roleLine = isSelf
    ? `你正在扮演${target}——${actor}本人，正在暗牢里自我调教、与自己内心对话`
    : `你正在扮演被${actor}关在暗牢里的${target}`;
  const ruleTexts = [
    ...s.rules.map((r) => ({ no_masturbation: "不许自慰", no_orgasm: "禁止高潮", hygiene: "必须保持卫生", silence: "必须沉默", humility: "必须谦卑", must_work: "每天必须工作", no_toilet: "严控私密起居" } as Record<string, string>)[r] || r),
    ...(s.customRules || []),
  ];
  const customRuleTexts = (s.customRules || []).filter(Boolean);
  const hist = (s.chatLog || []).slice(-4).map((m) => `${m.role === "user" ? (isSelf ? "你" : actor) : (isSelf ? "自己" : target)}：${m.text}`).join("\n");
  const system = isSelf
    ? `${roleLine}。只写 1~3 句你自己此刻的回应（可带极少量动作或镜中神态），用第一人称「我」或对镜自称「你」；不要写成第二人，不要把${actor}当成闯进来的外人，不许出现「别过来／不要靠近／你是谁」这类话；不要替${actor}说话，不要讲系统/数值，不要写长段旁白。${customRuleTexts.length ? "你亲口给自己立下的规矩是有意识的：说话时必须照规矩自称/称呼；若因害羞、难为情或抗拒做不到，不要装作没这回事——必须在回应里明确写出自我认知，例如“好害羞，不想自称……”并承认自己破了规矩（系统会照实记违约并改数值）。" : ""}`
    : `${roleLine}${targetGender === "male" ? "（男体，代词一律用「他」）" : ""}。只写 1~3 句${who}的回应（可带极少量动作神态），用第一人称或第三人称都可以，但不要替${actor}说话，不要跳出角色讲系统/数值，不要写长段旁白。`;
  const user = [
    ...(args.recent?.length ? ["人物卡最近的痕迹，按新到旧排列。按当前感受自然回应，衣物挡住的地方不能凭视觉判断，避免复述数字。",
      ...args.recent.map(m=>[m.part,m.kind, m.count+"次",m.grade==="heavy"?"重":m.grade==="mid"?"中":"轻",
        m.visible?"可见":"衣物遮挡",m.age>0?"恢复中":"近期"].join("·"))] : []),
    `第 ${round} 轮。${target}此刻：心境 ${s.mood}、体力 ${s.stamina}、畏惧 ${s.fear}、抵抗 ${s.resistance}、依赖 ${s.dependency}、驯服 ${s.taming}、自尊 ${s.pride}、特质「${s.trait}」。`,
    ruleTexts.length
      ? (isSelf ? `你给自己立下的规矩：${ruleTexts.join("；")}。请让回应贴合你此刻的状态与规矩。` : `${who}身上生效的规矩：${ruleTexts.join("；")}。请让回应贴合${who}此刻的状态与规矩。`)
      : (isSelf ? "你还没有给自己立下规矩。" : `${who}身上还没有立下规矩。`),
    customRuleTexts.length
      ? (isSelf
          ? `【有意识守规】例如规矩写「对谁都自称母狗」，你开口第一句就必须这样自称；但如果此刻害羞得说不出口，请直接把那点自我认知说/想出来（例：「好害羞……不想自称母狗。」「母狗……不，我居然忘了自称。」）。`
          : `【有意识守规】${who}对身上的自定规矩是有意识的；若因害羞/抗拒做不到，回应里要让人看出${who}自己意识到违背了哪条规矩。`)
      : "",
    hist ? `刚才的对话：\n${hist}` : "",
    isSelf ? `${actor}对自己说：「${text.slice(0, CHAT_MAX_CHARS)}」` : `${actor}对${who}说：「${text.slice(0, CHAT_MAX_CHARS)}」`,
    isSelf ? `请以你自己内心的口吻写出回应（第一人称「我」）。` : `请以${target}的身份写出${who}的回应。`,
  ].filter(Boolean).join("\n");
  return { system, user };
}

export function applyFreeChat(input: {
  state: TrainingState;
  text: string;
  actor: string;
  target: string;
  round: number;
  nowIso?: string;
  replyOverride?: string;
  /** v3.92：真实人物卡性别；缺省按历史默认（施加者男 / 目标女） */
  actorGender?: unknown;
  targetGender?: unknown;
  isSelf?: boolean;
}): ChatOutcome {
  const isSelf = input.isSelf ?? input.actor === input.target;
  const actorGender = resolveActorGender(input.actorGender);
  const targetGender = resolveTargetGender(input.targetGender);
  const who = trainingPronoun(targetGender);
  const selfName = isSelf ? "你" : input.target;
  const fail = (error: string): ChatOutcome => ({
    ok: false, error, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none",
    budgetLeft: Math.max(0, CHAT_ROUND_CAP - (input.state.chatRound === input.round ? input.state.chatSpent : 0)),
    spent: 0, capsuleLine: "",
  });
  const text = String(input.text || "").replace(/\s+/g, " ").trim().slice(0, CHAT_MAX_CHARS);
  if (!text) return fail(isSelf ? "先写下想对自己说的话。" : `先对${who}说点什么。`);
  if (input.state.fainted) return fail(isSelf ? "你已经昏倒，听不进话——先洗浴休整醒来。" : `${who}已昏倒，听不进话——先洗浴休整让${who}醒来。`);
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const s: TrainingState = { ...input.state, chatLog: [...(input.state.chatLog || [])], customRules: [...(input.state.customRules || [])] };
  const priorSpent = s.chatRound === round ? s.chatSpent : 0;
  let spent = priorSpent;
  let msgPositive = 0;
  const analysis = analyzeChatText(text);
  const deltas: string[] = [];
  const rawOverride = String(input.replyOverride || "").trim().slice(0, 360);

  for (const key of STAT_ORDER) {
    const rawV = analysis.deltas[key] || 0;
    if (!rawV) continue;
    const before = s[key];
    if (rawV > 0) {
      const allowed = Math.max(0, Math.min(rawV, CHAT_MESSAGE_POS_CAP - msgPositive, CHAT_ROUND_CAP - spent));
      if (allowed <= 0) { continue; }
      s[key] = clamp100(before + allowed);
      const gained = s[key] - before;
      spent += gained;
      msgPositive += gained;
      if (gained > 0) deltas.push(`${STAT_LABEL[key]}+${gained}`);
    } else {
      s[key] = clamp100(before + rawV);
      const diff = s[key] - before;
      if (diff !== 0) deltas.push(`${STAT_LABEL[key]}${diff > 0 ? "+" : ""}${diff}`);
    }
  }
  s.chatRound = round;
  s.chatSpent = spent;

  // 露骨挑逗可能让她高潮；「禁止高潮」当场违约
  let climax = false;
  if (analysis.explicit && s.dependency >= 20 && s.mood >= 40 && s.resistance <= 70) {
    let h = 2166136261;
    for (const ch of `${input.target}|${round}|${text}|chat-climax`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    climax = ((h >>> 0) % 100) < 55;
  }
  let ruleBreach: string | undefined;
  if (climax && s.rules.includes("no_orgasm")) {
    s.taming = clamp100(s.taming - 5);
    s.pride = clamp100(s.pride + 3);
    s.fear = clamp100(s.fear + 2);
    deltas.push("驯服-5", "自尊+3", "畏惧+2");
    ruleBreach = "违约「禁止高潮」：只说几句话就去了（驯服-5、自尊+3、畏惧+2）";
  }

  // v3.94：自定规矩的自我意识——自己亲口立的规矩要真的算数。
  // 自调时检查输入与镜中回应（漏称谓也算）；非自调只查目标显式拒绝，避免把系统兜底台词算成她故意违规。
  let customAwareness = "";
  const customRulesNow = (s.customRules || []).filter(Boolean);
  if (customRulesNow.length) {
    const partsToCheck = isSelf
      ? [text, ...(rawOverride ? [rawOverride] : [])]
      : (rawOverride ? [rawOverride] : []);
    for (const part of partsToCheck) {
      const violation = detectCustomRuleViolation(part, customRulesNow, { checkOmission: isSelf });
      if (!violation) continue;
      const pen = applyCustomRulePenalty(s, violation);
      s.taming = pen.state.taming;
      s.pride = pen.state.pride;
      s.resistance = pen.state.resistance;
      s.mood = pen.state.mood;
      deltas.push(...pen.deltas);
      ruleBreach = ruleBreach ? `${ruleBreach}；${pen.ruleBreach}` : pen.ruleBreach;
      customAwareness = pen.selfAwareness;
      break;
    }
  }

  // 规则数平衡（自定义规则同样计入）
  const totalRules = s.rules.length + s.customRules.length;
  if (totalRules < 3) {
    const before = s.spoiling;
    s.spoiling = clamp100(before + 2);
    if (s.spoiling > before) deltas.push(`娇惯+${s.spoiling - before}`);
  } else if (totalRules > 6) {
    const before = s.pride;
    s.pride = clamp100(before - 1);
    if (s.pride < before) deltas.push("自尊-1");
  }

  const phys = applyPhysiology(s, { round, actionId: "chat", climax, target: input.target, isSelf, actorGender, targetGender });
  const at = input.nowIso || new Date().toISOString();
  const baseReply = fallbackReply(analysis.tone, input.target, phys.state, isSelf);
  const rawReply = rawOverride || baseReply;
  const reply = adaptTrainingText(rawReply, { target: input.target, targetGender, isSelf });
  let finalReply = customAwareness ? `${customAwareness}\n${reply}` : reply;
  if (phys.fainted) finalReply += `……${selfName}眼前一黑，软软地昏倒下去。`;
  if (phys.pregnancyNotice) finalReply += `\n${phys.pregnancyNotice}`;
  finalReply = adaptTrainingText(finalReply, { target: input.target, targetGender, isSelf });
  const log = [
    ...phys.state.chatLog,
    { round, at, role: "user" as const, text },
    { round, at, role: "her" as const, text: finalReply, deltas: deltas.slice(0, 6) },
  ].slice(-24) as ChatLogEntry[];
  const next: TrainingState = { ...phys.state, chatLog: log };
  const capsuleLine = `${input.actor}在暗牢${isSelf ? "里对自己" : `对${input.target}`}低语了几句${deltas.length ? `（${deltas.slice(0, 4).join("、")}）` : ""}。`.slice(0, 80);
  return {
    ok: true,
    state: next,
    fixedReply: finalReply,
    deltas,
    climax,
    pulse: climax ? "climax" : analysis.tone === "harsh" || analysis.tone === "command" ? "shiver" : "none",
    ...(ruleBreach ? { ruleBreach: adaptTrainingText(ruleBreach, { target: input.target, targetGender, isSelf }) } : {}),
    ...(phys.fainted ? { fainted: true } : {}),
    ...(phys.pregnancyNotice ? { pregnancyNotice: phys.pregnancyNotice } : {}),
    budgetLeft: Math.max(0, CHAT_ROUND_CAP - spent),
    spent,
    capsuleLine,
  };
}
