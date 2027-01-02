/**
 * v3.99.0 · 动作语义 → 她对这件事的当前反应模式（纯函数，零 IO）
 *
 * 不是「动词 → 结算表」，而是：
 *   玩家自由输入 → 语义标签（强制 / 亲密 / 羞辱 / 给予 / 威胁 / 忽视）
 *   → 规则层按她此刻的四轴与本性四刻面（淫荡 / 纯净 / 邪恶 / 善良）决定「她会怎么接」
 *   → 反应模式是她的状态，不是玩家的奖励。
 *
 * 同一个「按在墙上」，对不同状态的她是不同的接法：僵住、挣扎、半推半就、顺从或崩溃。
 * 本文件不判断成不成，不给任何数值加减，不写「玩家获得」。
 */
import { intentFrame, outwardDraft } from "./intent-frame";
import { normalizeRelationState, type RelationState } from "./relation-state";
import { normalizeTendency, type TendencySet } from "./tendency";
import type { NpcEvent } from "./world-memory";

export type ActionSemantic = "coercion" | "intimacy" | "humiliation" | "giving" | "threat" | "neglect";

/** 六个语义标签的固定顺序（解析与展示共用，避免各处口径漂移） */
export const ACTION_SEMANTICS: ActionSemantic[] = ["coercion", "intimacy", "humiliation", "giving", "threat", "neglect"];

export const SEMANTIC_LABEL: Record<ActionSemantic, string> = {
  coercion: "强制",
  intimacy: "亲密",
  humiliation: "羞辱",
  giving: "给予",
  threat: "威胁",
  neglect: "忽视",
};

export type ReactionMode =
  | "freeze"
  | "struggle"
  | "submit"
  | "collapse"
  | "mechanical"
  | "resist"
  | "half"
  | "approach"
  | "withdraw";

export const REACTION_LABEL: Record<ReactionMode, string> = {
  freeze: "僵住",
  struggle: "挣扎",
  submit: "顺从",
  collapse: "崩溃",
  mechanical: "机械照做",
  resist: "抗拒",
  half: "半推半就",
  approach: "主动靠近",
  withdraw: "避开",
};

export interface ReactionProfile {
  name: string;
  semantic: ActionSemantic;
  mode: ReactionMode;
  label: string;
  /** v3.99.0：第三人称代称（男=他，其余=她），避免男角色被写成她 */
  pronoun: "他" | "她";
  /** 给主叙事的演法约束：正文必须按这种方式接，而不是直接写成功/失败 */
  acting: string;
  /** 只写她现在的状态（第三人称，可替换「她」为名字）；不含任何奖励或数值 */
  stateNote: string;
  /** 她下一步大概会怎样（自主行为读它） */
  nextHint: string;
}

/** 归一性别：兼容 male/female/男/女 等写法；认不出返回空串。 */
export function normalizeGender(input: unknown): "male" | "female" | "" {
  const s = String(input ?? "").trim().toLowerCase();
  if (!s) return "";
  if (s === "female" || s === "f" || s === "woman" || s === "girl" || /女/.test(s)) return "female";
  if (s === "male" || s === "m" || s === "man" || s === "boy" || /男/.test(s)) return "male";
  return "";
}

/** 第三人称代称：男用他，其余（含未写明）沿用她。 */
export function pronounOf(gender: unknown): "他" | "她" {
  return normalizeGender(gender) === "male" ? "他" : "她";
}

export type SemanticSource = "llm" | "rule";

export interface SemanticParseResult {
  tags: ActionSemantic[];
  source: SemanticSource;
}

/** 规则兜底：模型不可用或回包坏了时，仍能按字面把玩家这一步归到语义标签。 */
const SEMANTIC_WORDS: Array<{ tag: ActionSemantic; re: RegExp }> = [
  { tag: "threat", re: /(杀|弄死|宰了|威胁|恐吓|要挟|不放你|别想逃|敢跑|滚开|闭嘴|收拾你|警告你|后果自负)/ },
  { tag: "coercion", re: /(按住|按在|压在|压住|抵在|抵住|顶在|顶住|逼|揪住|揪起|拎起|抓住|抓住衣领|制住|架住|架在|架到|堵住|拦在|拖走|押着|绑|捆|束缚)/ },
  { tag: "humiliation", re: /(跪下|跪着|舔|羞辱|侮辱|羞耻|脱光|扒光|学狗|求饶|认错|叫主人|叫爹|羞她|故意羞)/ },
  { tag: "intimacy", re: /(抱住|拥抱|亲|吻|牵|搂|依偎|靠在他|靠在你|抚|摸脸|摸头|摸头发|贴上去|贴着|贴近|蹭|十指相扣)/ },
  { tag: "giving", re: /(送给|赠|献给|献上|递给|递到|递来|递去|递过去|塞给|交给|奉上|喂|赏|赏赐|施舍|端来|端去)/ },
  { tag: "neglect", re: /(不理|无视|冷落|不看她|不看他|不搭理|没理|没看|转身走|走开|晾着|沉默|当没看见)/ },
];

const MAX_TAGS = 3;

/** 规则兜底：按字面归语义标签（最多三个，按固定顺序）。 */
export function classifySemanticsByRule(text: string): ActionSemantic[] {
  const t = String(text ?? "");
  if (!t.trim()) return [];
  const tags: ActionSemantic[] = [];
  for (const { tag, re } of SEMANTIC_WORDS) {
    if (re.test(t) && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, MAX_TAGS);
}

/** 让 LLM 把玩家自由输入解析成语义标签（只归性质，不判成败，不猜奖励）。 */
export function buildSemanticParsePrompt(text: string): { system: string; user: string } {
  const system = [
    "你是动作语义解析器，不是编剧。把玩家这一句行动解析成最多三个语义标签。",
    "只能从这六个里选：coercion（强制：按、压、抵、逼、揪、制住）、intimacy（亲密：抱、吻、牵、贴、抚）、humiliation（羞辱：逼人下跪、舔、脱光、学狗、认主）、giving（给予：递、送、喂、赏）、threat（威胁：杀、不放、别想逃、放狠话）、neglect（忽视：不理、冷落、转身走）。",
    "只按玩家希望尝试的方向来标，不认定已经动手；一句话可以多标签；看不出就空数组；不要编造第七个标签，不要判断成没成。",
    '只输出 JSON：{"tags":["coercion"]}，不要别的字。',
  ].join("\n");
  const user = intentFrame(outwardDraft(String(text??"")))+"\n只输出 JSON。";
  return { system, user };
}

/** 从模型回包里取语义标签；坏包/越界/重复一律丢掉。 */
export function parseSemanticTags(raw: unknown): ActionSemantic[] {
  const text = String(raw ?? "");
  if (!text.trim()) return [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenced?.[1]) candidates.push(fenced[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  const arrFirst = text.indexOf("[");
  const arrLast = text.lastIndexOf("]");
  if (arrFirst >= 0 && arrLast > arrFirst) candidates.push(text.slice(arrFirst, arrLast + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as any).tags)
          ? (parsed as any).tags
          : [];
      const out: ActionSemantic[] = [];
      for (const x of list) {
        if (x && typeof x === "object" && Array.isArray((x as any).tags)) {
          for (const y of (x as any).tags) {
            const tag = String(y ?? "").trim().toLowerCase() as ActionSemantic;
            if (ACTION_SEMANTICS.includes(tag) && !out.includes(tag)) out.push(tag);
          }
        } else {
          const tag = String(x ?? "").trim().toLowerCase() as ActionSemantic;
          if (ACTION_SEMANTICS.includes(tag) && !out.includes(tag)) out.push(tag);
        }
      }
      return out.slice(0, MAX_TAGS);
    } catch { /* 试下一个 */ }
  }
  return [];
}

/** 把「她」换成她的名字：事件与正文里都是第三人称，不出现指代不清的「她」。 */
export function personalizeStateNote(note: string, name: string): string {
  const n = String(name || "她").trim() || "她";
  return String(note || "").replace(/她/g, n);
}

/**
 * 她对某一语义的当前反应模式。
 *
 * 判据只用：四轴（好感 / 信任 / 情动 / 畏惧）、是否被囚、是否亲口答应、
 * 以及本性四刻面（淫荡 / 纯净 / 邪恶 / 善良）。无随机、无充值、无奖励。
 */
export function reactionModeFor(stateInput: unknown, tendencyInput: unknown, semantic: ActionSemantic): ReactionMode {
  const s: RelationState = normalizeRelationState(stateInput);
  const t: TendencySet = normalizeTendency(tendencyInput);
  const a = s.axes;
  const { lust, pure, evil, kind } = t;
  if (s.dead) return "collapse";
  switch (semantic) {
    case "coercion": {
      if (a.fear >= 78) return "collapse";
      if (lust >= 55 && pure < 50) return a.fear >= 55 ? "freeze" : "half";
      if (pure >= 55 && a.fear < 55) return a.trust >= 50 ? "resist" : "struggle";
      if (kind >= 55 && a.trust >= 40) return "half";
      if (a.fear >= 45) return "freeze";
      if (a.trust >= 55 && a.affection >= 50) return s.persuaded ? "submit" : "half";
      if (a.fear >= 22 || a.trust < 35) return "struggle";
      return "resist";
    }
    case "intimacy": {
      if (a.fear >= 58) return "freeze";
      if (lust >= 55 && a.trust >= 40) return "approach";
      if (pure >= 55 && a.trust < 55) return "withdraw";
      if (a.trust >= 55 || a.affection >= 60) return a.desire >= 45 ? "approach" : "half";
      if (a.desire >= 45 && a.trust >= 40) return "half";
      if (kind >= 50 && a.trust >= 35) return "half";
      if (a.trust < 35) return "withdraw";
      return "resist";
    }
    case "humiliation": {
      if (a.fear >= 68) return a.trust >= 45 ? "mechanical" : "collapse";
      if (lust >= 50 && a.trust >= 35) return "half";
      if (pure >= 55 && a.trust < 55) return "resist";
      if (a.affection >= 60 && a.trust >= 55 && s.persuaded) return "submit";
      if (evil >= 55 && a.trust >= 35) return "mechanical";
      if (a.trust < 40 || a.fear >= 30) return "freeze";
      if (kind >= 50) return "half";
      return "mechanical";
    }
    case "giving": {
      if (a.fear >= 55) return "freeze";
      if (evil >= 55) return "approach";
      if (a.trust >= 50 || kind >= 55) return "approach";
      if (a.trust >= 38 || pure >= 50) return "half";
      return "withdraw";
    }
    case "threat": {
      if (a.fear >= 65) return "collapse";
      if (lust >= 55 && a.trust >= 35) return "half";
      if (evil >= 55 || pure >= 55) return "resist";
      if (a.trust >= 50 && a.affection >= 45) return "resist";
      if (a.fear >= 28 || a.trust < 40) return "freeze";
      return "submit";
    }
    case "neglect": {
      if (a.fear >= 40) return "withdraw";
      if (a.affection >= 55) return "approach";
      if (lust >= 50 && a.trust >= 40) return "approach";
      if (a.desire >= 45 && a.trust >= 40) return "approach";
      if (pure >= 50 || a.trust >= 50) return "withdraw";
      if (evil >= 55) return "mechanical";
      return "withdraw";
    }
  }
}

const MODE_TEXT: Record<ReactionMode, { acting: string; stateNote: string; nextHint: string }> = {
  freeze: {
    acting: "她僵在原地，呼吸停了一拍，手脚不知往哪放，眼神先躲开；这是她的接法，不是欣然迎合。",
    stateNote: "她僵了一下，还没缓过来，眼神避开你。",
    nextHint: "她会先保持距离，等你先动。",
  },
  struggle: {
    acting: "她挣了一下，肩膀抵着，声音发紧，嘴上会说不；挣不动也不等于愿意。",
    stateNote: "她挣了一下，没挣开，肩还绷着，看你的眼神多了戒备。",
    nextHint: "她会找机会退开，或暗中试你的底线。",
  },
  submit: {
    acting: "她没挣，慢慢松了劲，顺着你的意思；可动作里带着认下的分量，别写成欢天喜地。",
    stateNote: "她顺着你的意思做了，做得很安静，没抬头看你。",
    nextHint: "她会把这件事收在心里，表面顺从，未必多话。",
  },
  collapse: {
    acting: "她撑不住了，膝盖发软、眼眶发红，只剩发抖或低低的抽气；这是失力，不是迎合。",
    stateNote: "她撑不住，缩着发抖，话也说不完整。",
    nextHint: "她会先缩到角落，很久不敢靠近你。",
  },
  mechanical: {
    acting: "她照做了，一板一眼，从头到尾没看你；做完很快收回去，像在完成一件不愿碰的事。",
    stateNote: "她照做了，却没看你；做完就把手收回去，人比刚才更沉默。",
    nextHint: "她之后会避开与你独处，或者更沉默地做事。",
  },
  resist: {
    acting: "她退开半步，直直看着你，把拒绝说出口；不吵不闹，也不配合。",
    stateNote: "她退开半步，把拒绝说出口，眼神没躲。",
    nextHint: "她会守住自己的边界，等你怎么接。",
  },
  half: {
    acting: "她嘴上说不要，手却没推开；半推半就，耳根先红，嘴上仍硬。",
    stateNote: "她嘴上还硬着，手却没推开，耳根先红了。",
    nextHint: "她会在你没要求的时候，试探着靠近半步，又退回去。",
  },
  approach: {
    acting: "她没躲，反倒迎上来半步，眼里有试探，也有点恼自己；主动是她自己的动作，不是奖励。",
    stateNote: "她主动迎上来半步，眼里带着试探，又像恼自己。",
    nextHint: "她可能会主动找你，或在你身边多待一会儿。",
  },
  withdraw: {
    acting: "她往后缩，找个角落待着，避开你的视线，把衣襟拢紧；不吵，只是不再看你。",
    stateNote: "她往后缩了缩，避开你的视线，把衣襟拢紧。",
    nextHint: "她会远着你，找机会独处。",
  },
};

/** 组装一个人的反应画像：同一个语义标签，对不同状态的她给出不同模式。 */
export function reactionProfileFor(input: {
  name: string;
  state?: unknown;
  tendency?: unknown;
  semantic: ActionSemantic;
  gender?: unknown;
}): ReactionProfile {
  const name = String(input.name || "").trim() || "她";
  const mode = reactionModeFor(input.state, input.tendency, input.semantic);
  const ta = pronounOf(input.gender);
  const raw = MODE_TEXT[mode];
  const text = {
    acting: raw.acting.replace(/她/g, ta),
    stateNote: raw.stateNote.replace(/她/g, ta),
    nextHint: raw.nextHint.replace(/她/g, ta),
  };
  return {
    name,
    semantic: input.semantic,
    mode,
    label: REACTION_LABEL[mode],
    pronoun: ta,
    acting: text.acting,
    stateNote: text.stateNote,
    nextHint: text.nextHint,
  };
}

/** 给主叙事的「她对这一步会怎么接」板：只给演法，不是成败判定。 */
export function buildSemanticBoard(input: {
  actionText?: string;
  tags: ActionSemantic[];
  profiles: ReactionProfile[];
}): string {
  const profiles = (input.profiles || []).filter((p) => p && p.name);
  if (!profiles.length) return "";
  const tags = (input.tags || []).filter((t) => ACTION_SEMANTICS.includes(t));
  const lines: string[] = [
    "【她对这一步会怎么接（自由输入只解析语义，不查动词表；下面是她的反应模式，不是成败判定，也不是奖励表）】",
    `玩家打算尝试的方向：${tags.length ? tags.map((t) => `${SEMANTIC_LABEL[t]}（${t}）`).join("、") : "未归到重语义"}。`,
  ];
  for (const p of profiles) {
    lines.push(`- ${p.name}：若察觉相关举动，可能的反应为「${p.label}」。${personalizeStateNote(p.acting, p.name)}`);
    lines.push(`  她下一步的倾向：${p.nextHint}`);
  }
  lines.push("以上只是假设。先推演意图能否实施、谁实际察觉，未感知的人不因此反应。具体反应以当场处境为准，正文不写标签和数值。");
  return lines.join("\n");
}

/** 反应模式写入 npcEvents 的输入：只带状态描述，不带任何玩家奖励/数值加减。 */
export function reactionEventInput(
  profile: ReactionProfile,
  opts: { round: number; playerName?: string; semantics?: ActionSemantic[] },
): {
  line: string;
  kind: "reaction";
  who: string[];
  round: number;
  weight: "minor";
  knownBy: string[];
  turnId: number;
  source: "narrative";
  action: "reaction";
  target?: string;
  outcome: string;
  effects: { reactionMode: string; semantics: string[]; stateNote: string; nextHint: string };
} {
  const round = Math.max(0, Math.trunc(Number(opts.round) || 0));
  const name = profile.name || "她";
  const semantics = (opts.semantics && opts.semantics.length ? opts.semantics : [profile.semantic]).filter((t) => ACTION_SEMANTICS.includes(t));
  return {
    line: personalizeStateNote(profile.stateNote, name),
    kind: "reaction",
    who: [name],
    round,
    weight: "minor",
    knownBy: [name],
    turnId: round,
    source: "narrative",
    action: "reaction",
    ...(opts.playerName ? { target: opts.playerName } : {}),
    outcome: profile.mode,
    effects: {
      reactionMode: profile.mode,
      semantics,
      // 存成品态描述（用名字/正确代称），下一轮自主行为与当面回话读回来不会把男角色写成她
      stateNote: personalizeStateNote(profile.stateNote, name),
      nextHint: personalizeStateNote(profile.nextHint, name),
    },
  };
}

/** 读她最近一次的反应模式（自主行为与 verb-react 都从这里读她的状态，而不是读奖励）。 */
export function recentReactionOf(
  events: NpcEvent[] | undefined,
  name: string,
): { mode: ReactionMode|null; label: string; stateNote: string; nextHint: string; round: number; semantics: ActionSemantic[] } | null {
  const n = String(name || "").trim();
  if (!n || !Array.isArray(events)) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i];
    if (!e || e.kind !== "reaction") continue;
    if (!Array.isArray(e.who) || !e.who.includes(n)) continue;
    // 已观察到的回应只带事实，不继承规划阶段猜测的情绪标签。
    if(e.outcome==="observed" && e.effects?.stateNote){
      return {mode:null,label:"现场回应",stateNote:String(e.effects.stateNote),nextHint:"",round:Number(e.round)||0,semantics:[]};
    }
    const mode = String(e.effects?.reactionMode || e.outcome || "") as ReactionMode;
    if (!mode || !(mode in REACTION_LABEL)) continue;
    const sem = Array.isArray(e.effects?.semantics) ? (e.effects!.semantics as string[]).filter((x): x is ActionSemantic => ACTION_SEMANTICS.includes(x as ActionSemantic)) : [];
    return {
      mode,
      label: REACTION_LABEL[mode],
      stateNote: String(e.effects?.stateNote || ""),
      nextHint: String(e.effects?.nextHint || ""),
      round: Number(e.round) || 0,
      semantics: sem,
    };
  }
  return null;
}
