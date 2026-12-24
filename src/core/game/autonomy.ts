/**
 * v3.99.0 · 自主行为层（纯函数，零 IO）
 *
 * 她不是等待调教的容器，也不是等玩家点按钮才反应的终端。
 * 每回合 tick 时，按她此刻的四轴、本性四刻面、被囚/束缚与上一步的余波，
 * 决定她「此刻正在做什么」的倾向；LLM 只把这一倾向渲染成一句叙事信号。
 * 信号写进 npcEvents（kind=autonomy），主叙事下一拍必须自然接住。
 *
 * 只写她的动作与状态，不写玩家获得什么，不加减任何数值。
 */
import { normalizeRelationState } from "./relation-state";
import { normalizeTendency } from "./tendency";
import { normalizeGender, pronounOf, REACTION_LABEL, type ReactionMode } from "./semantic-react";

export type AutonomyTendencyId =
  | "hide"
  | "guard"
  | "seek"
  | "test-retreat"
  | "speak"
  | "quiet-obey"
  | "avoid"
  | "untie"
  | "small-kind"
  | "quiet";

export interface AutonomyTendency {
  id: AutonomyTendencyId;
  label: string;
  shape: string;
  stock: (name: string) => string;
}

const T = (id: AutonomyTendencyId, label: string, shape: string, stock: (name: string) => string): AutonomyTendency => ({ id, label, shape, stock });

const TENDENCIES: Record<AutonomyTendencyId, AutonomyTendency> = {
  hide: T(
    "hide",
    "缩在角落",
    "缩在角落、避开你的视线、把外袍拢紧，做一件很小的、不引人注意的事；不主动开口。",
    (n) => `${n}缩在角落，没看你，把外袍拢得比先前更紧。`,
  ),
  guard: T(
    "guard",
    "保持距离",
    "不主动靠近；只在你走近时抬眼，手边留着能退开的路；说话很短或不说。",
    (n) => `${n}没迎上来，只在你走近时抬了下眼，手还攥着衣角。`,
  ),
  seek: T(
    "seek",
    "主动靠近",
    "主动靠近一点点——递东西、站近些、抬眼等你看见；主动是她自己的动作，别写成迎合。",
    (n) => `${n}在你进来时抬起头，往你这边移了半步，又停住。`,
  ),
  "test-retreat": T(
    "test-retreat",
    "试探着靠近，又退回",
    "做一个试探性的靠近（挪近、抬眼、伸手又收回），随即退回原处；她自己也没全明白。",
    (n) => `${n}看了你一眼，往你这边偏了偏，像忽然意识到什么，又低头坐回去。`,
  ),
  speak: T(
    "speak",
    "主动开口",
    "主动开口问你一件她惦记的小事（最多一句短话），不是等你先说话。",
    (n) => `${n}没等你开口，先问了一句：“你今天……还出去吗？”`,
  ),
  "quiet-obey": T(
    "quiet-obey",
    "表面顺从，更沉默",
    "表面顺从，话更少；安静做自己手上的事，不主动提刚才，也不迎上来。",
    (n) => `${n}低着头做自己的事，动作很轻，没再多说一句。`,
  ),
  avoid: T(
    "avoid",
    "找由头避开独处",
    "避开与你独处：找一件要离开的由头，或把位置挪远；不吵，也不看你。",
    (n) => `${n}起身往门外看了一眼，像是想找个出去的由头，没看你。`,
  ),
  untie: T(
    "untie",
    "试着解束缚",
    "试着摸被绑住的手腕或绳结，小心看你有没有注意；不是求救，只是不肯就这么认了。",
    (n) => `${n}被绑着的手在身后轻轻挣了挣，眼睛盯着你看没看见。`,
  ),
  "small-kind": T(
    "small-kind",
    "安静做件小事",
    "安静做一件自己的小事（拢衣、温茶、拾起什么），顺手照料身边，不看你、不等指令。",
    (n) => `${n}把膝上的衣摆拢平，又将手边那盏茶往你这边推了推，没抬头。`,
  ),
  quiet: T(
    "quiet",
    "自己待着，不等指令",
    "做自己的事（看窗外、理袖口、数什么东西），不等待指令，也不主动看你。",
    (n) => `${n}没等你开口，坐在窗边理着袖口，偶尔往门外看一眼。`,
  ),
};

/**
 * 她此刻的自主行为倾向。
 * 先看「上一步的余波」（最近一次 reactionMode）——她的反应改变她下一步做什么；
 * 没有余波时，才按四轴与本性四刻面推。
 */
export function autonomyTendencyFor(input: {
  state?: unknown;
  tendency?: unknown;
  recentMode?: ReactionMode | null;
  restrained?: boolean;
}): AutonomyTendency {
  const s = normalizeRelationState(input.state);
  const t = normalizeTendency(input.tendency);
  const a = s.axes;
  const recent = input.recentMode && (input.recentMode in REACTION_LABEL) ? input.recentMode : null;

  // 一、上一步的余波：她怎么接的，决定她接下来自己做什么。
  if (recent) {
    if (recent === "mechanical") return TENDENCIES.avoid;
    if (recent === "withdraw") return TENDENCIES.guard;
    if (recent === "half") return TENDENCIES["test-retreat"];
    if (recent === "submit") return TENDENCIES["quiet-obey"];
    if (recent === "approach") return TENDENCIES.seek;
    if (recent === "collapse" || recent === "freeze") return TENDENCIES.hide;
    if (recent === "struggle" || recent === "resist") return TENDENCIES.guard;
  }

  // 二、四轴与本性：不看玩家刚才做了什么，她此刻本来会做什么。
  if (s.dead) return TENDENCIES.quiet;
  if (s.imprisoned && input.restrained && a.fear >= 35) return TENDENCIES.untie;
  if (a.fear >= 58 && a.trust < 42) return TENDENCIES.hide;
  if (a.desire >= 45 && a.trust < 55) return TENDENCIES["test-retreat"];
  if (a.trust >= 55 && (a.affection >= 50 || t.kind >= 50)) return TENDENCIES.speak;
  if (t.lust >= 55 && a.trust >= 45) return TENDENCIES.seek;
  if (t.pure >= 50 && a.fear < 25) return TENDENCIES["small-kind"];
  if (a.affection >= 55 && a.fear < 30) return TENDENCIES.seek;
  if (s.imprisoned) return input.restrained ? TENDENCIES.untie : TENDENCIES["quiet-obey"];
  return TENDENCIES.quiet;
}

/** 让 LLM 把她此刻的自主行为倾向渲染成一句叙事信号。 */
export function buildAutonomyPrompt(input: {
  name: string;
  state?: unknown;
  tendency?: unknown;
  tendencyDef: AutonomyTendency;
  /** v3.99.0：性别决定第三人称代称（男=他），不能把男角色写成她 */
  gender?: unknown;
  recentNote?: string;
  recentEvents?: string;
  place?: string;
}): { system: string; user: string } {
  const s = normalizeRelationState(input.state);
  const t = normalizeTendency(input.tendency);
  const a = s.axes;
  const name = String(input.name || "").trim() || "她";
  const def = input.tendencyDef || TENDENCIES.quiet;
  const g = normalizeGender(input.gender);
  const ta = pronounOf(input.gender);
  const genderLine = g === "male"
    ? `【性别】${name}是男性——一律用「他」指代，绝对不要写成「她」。`
    : g === "female"
      ? `【性别】${name}是女性——用「她」指代。`
      : `【性别】未写明——多用「${name}」或「对方」称呼，不要用错代词。`;
  const system = [
    `你是叙事信号器，不是助手。此刻只写「${name}在没有人下指令时正在做什么」的一句叙事信号。`,
    genderLine,
    `${name}此刻的倾向：${def.label}——${def.shape}`,
    `要求：第三人称（${ta}），一个具体、能被正文接住的动作或细节，15 到 45 个字；可以带一句很短的台词（也可以没有）；写${name}此刻，不写玩家做了什么，不写剧情总结。句首用${name}或「${ta}」，别写错性别。`,
    "绝对不写：好感度、信任、情动、畏惧之类的数值，奖励、加分、扣分、系统、模型、选项、回合、提示词；不重复最近已经发生过的事。",
    `只输出 JSON：{"line":"${name}此刻正在做的那件事"}，不要别的字。`,
  ].join("\n");
  const lines: string[] = [];
  lines.push(`【此刻】${input.place ? `在${input.place}。` : ""}`);
  lines.push(`【${name}此刻的关系状态（数值只供你拿捏分寸，信号里绝不念出来）】好感 ${a.affection} / 信任 ${a.trust} / 情动 ${a.desire} / 畏惧 ${a.fear}${s.imprisoned ? "；被囚着" : ""}${s.persuaded ? "；亲口答应并记得" : ""}。${genderLine}`);
  lines.push(`【${name}的本性四刻面】淫荡 ${t.lust} / 纯净 ${t.pure} / 邪恶 ${t.evil} / 善良 ${t.kind}。`);
  if (input.recentNote) lines.push(`【${name}身上还留着上一步的余波】${String(input.recentNote).slice(0, 100).replace(/她/g, name)}`);
  if (input.recentEvents) lines.push(`【${name}最近经历的事】${String(input.recentEvents).slice(0, 300)}`);
  lines.push(`请写${name}此刻正在做的那一件事，只输出 JSON。`);
  return { system, user: lines.join("\n") };
}

const AUTONOMY_BANNED = /(好感度|好感|信任度|情动值|畏惧值|数值|奖励|加分|减分|系统|模型|提示词|回合|选项|玩家)/;

/** 从模型回包里取那一句信号；坏包/说教/带数值的一律不要，宁可退回保底句。 */
export function parseAutonomyLine(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const candidates: string[] = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  let line = "";
  for (const c of candidates) {
    try {
      const o = JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
      if (o && typeof o === "object" && typeof o.line === "string") {
        line = o.line.trim();
        break;
      }
    } catch { /* 试下一个 */ }
  }
  if (!line) line = text.replace(/^["“「]+|["”」]+$/g, "").trim();
  line = line.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 88);
  if (line.length < 6 || AUTONOMY_BANNED.test(line)) return "";
  if (/^(她|他)?(现在)?(正在)?(等待|等待指令|等你)/.test(line)) return "";
  return line;
}

/** 模型失败时的保底信号：仍是「她在自己做事」，不是等待指令的空待机。 */
export function stockAutonomyLine(name: string, tendencyDef: AutonomyTendency): string {
  const n = String(name || "她").trim() || "她";
  const def = tendencyDef || TENDENCIES.quiet;
  return def.stock(n).slice(0, 88);
}

export interface AutonomySignal {
  name: string;
  line: string;
  tendencyId: AutonomyTendencyId;
  tendencyLabel: string;
  source: "llm" | "stock";
  recentMode?: ReactionMode | null;
  recentNote?: string;
}

/** 自主行为写入 npcEvents 的输入：只写她在做什么，不附带任何奖励。 */
export function autonomyEventInput(
  name: string,
  line: string,
  round: number,
  tendencyId: AutonomyTendencyId,
): {
  line: string;
  kind: "autonomy";
  who: string[];
  round: number;
  weight: "minor";
  knownBy: string[];
  turnId: number;
  source: "autonomy";
  action: "autonomy";
  outcome: string;
  effects: { autonomyTendency: string };
} {
  const n = String(name || "").trim() || "她";
  const r = Math.max(0, Math.trunc(Number(round) || 0));
  return {
    line: String(line || "").trim().slice(0, 88) || `${n}安静地做着自己的事。`,
    kind: "autonomy",
    who: [n],
    round: r,
    weight: "minor",
    knownBy: [n],
    turnId: r,
    source: "autonomy",
    action: "autonomy",
    outcome: String(tendencyId || "quiet"),
    effects: { autonomyTendency: String(tendencyId || "quiet") },
  };
}

/** 给主叙事的「她此刻正在做什么」板：读的是 npcEvents 的自主信号。 */
export function buildAutonomyBoard(entries: AutonomySignal[]): string {
  const list = (entries || []).filter((e) => e && e.name && e.line);
  if (!list.length) return "";
  const lines: string[] = [
    "【她此刻正在做什么 · 自主行为信号（不是等你指令，也不是玩家触发的奖励事件；她有自己的状态，会自己做事）】",
  ];
  for (const e of list) {
    lines.push(`- ${e.name}（${e.tendencyLabel}）：${e.line}`);
    if (e.recentMode && e.recentNote) {
      lines.push(`  她身上还留着上一步「${REACTION_LABEL[e.recentMode] || e.recentMode}」的余波：${String(e.recentNote).replace(/她/g, e.name).slice(0, 80)}`);
    }
  }
  lines.push("这些是她自己的动作。正文要自然接住：她可能正做着这件事，也可能因为你进来而停一下；不许当作没发生，不许写成她在等你发话。正文里不写倾向名，也不写数值。");
  return lines.join("\n");
}

export function autonomyTendencyById(id: string): AutonomyTendency {
  return TENDENCIES[(id as AutonomyTendencyId)] || TENDENCIES.quiet;
}
