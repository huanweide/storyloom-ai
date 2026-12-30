/**
 * 自定规矩的「自我意识」判定（v3.94.0）
 *
 * 斯瑞定调：玩家在调教界面亲口给自己立的规矩（例如「对任何人都首先自称母狗」）
 * 不只是一句写进提示词的背景，而要真的进入：
 *   1. 正文推演（game-prompts）与城镇/暗牢推演提示词；
 *   2. 暗牢自由聊天的确定性结算——因为害羞/难为情没照做时，角色自己要有认知，
 *      并由系统如实扣数值（不是 AI 随口说改就改）。
 *
 * 这里只识别能确定性检查的规矩：要求「自称/称呼自己/叫自己 X」或「每句/开头先叫 X」。
 * 其余描述性规矩仍进提示词由扮演者自觉遵守，但不在此做硬判定，避免误伤。
 */
import type { TrainingState } from "./training-buttons";

export type CustomRuleViolationKind = "refusal" | "omitted" | "order";

export interface CustomRuleRequirement {
  rule: string;
  token: string;
  /** 要求说话时如何自称/称呼自己 */
  selfAddress: boolean;
  /** 要求首先/开头/每句都带这个词 */
  mustLead: boolean;
}

export interface CustomRuleViolation {
  rule: string;
  token: string;
  selfAddress: boolean;
  kind: CustomRuleViolationKind;
}

/** 自定规矩违约的固定代价（因害羞/忘记守规，不是 AI 自由发挥） */
export const CUSTOM_RULE_PENALTY = Object.freeze({
  taming: -3,
  pride: 2,
  resistance: 2,
  mood: -2,
});

function cleanRule(rule: unknown): string {
  return String(rule ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
}

/** 从一条自定规矩里解析可检查要求；不是可检查句式返回 null。 */
export function parseCustomRuleRequirement(rule: unknown): CustomRuleRequirement | null {
  const text = cleanRule(rule);
  if (!text) return null;
  const selfMatch = text.match(
    /(?:自称|称呼自己(?:为|作)?|称自己(?:为|作)?|管自己叫|叫自己)([^，。,.；;！!？?\s「」“”"'『』【】]{1,10})/,
  );
  if (selfMatch) {
    return {
      rule: text,
      token: selfMatch[1],
      selfAddress: true,
      mustLead: /首先|开头|每句|每次|一律|任何时候|只要开口|说话前|先/.test(text),
    };
  }
  const callMatch = text.match(
    /(?:每句|每次|回答前|说话前|开口前|首先|先)[^。]{0,8}?(?:先叫|先称呼|先称|叫|称)([^\s，。,.；;！!？?「」“”"'『』【】]{1,8})/,
  );
  if (callMatch) {
    return { rule: text, token: callMatch[1], selfAddress: false, mustLead: true };
  }
  return null;
}

export function parseCustomRuleRequirements(rules: unknown): CustomRuleRequirement[] {
  const arr = Array.isArray(rules) ? rules : [];
  const seen = new Set<string>();
  const out: CustomRuleRequirement[] = [];
  for (const r of arr) {
    const req = parseCustomRuleRequirement(r);
    if (!req || seen.has(req.rule)) continue;
    seen.add(req.rule);
    out.push(req);
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function looksLikeRefusal(text: string, req: CustomRuleRequirement): boolean {
  const tok = escapeRegExp(req.token);
  // 例：「好害羞，不想自称母狗」「母狗……才叫不出口」
  const before = new RegExp(
    `(?:不想|不愿|不要|不肯|才不|做不到|说不出口|叫不出口|不好意思|太害羞|好害羞|害羞|难为情|羞死|开不了口|难以启齿)[^。！？\\n]{0,22}(?:${tok}|自称|叫自己|这么叫|开不了口|叫不出口)`,
  );
  if (before.test(text)) return true;
  const after = new RegExp(
    `${tok}[^。！？\\n]{0,10}(?:说不出口|叫不出口|开不了口|不想|不愿|不要|才不|做不到)`,
  );
  return after.test(text);
}

/**
 * 检查一段角色自己的话/回应是否违反自定规矩。
 * @param opts.checkOmission true 时，该说而没说（漏掉称谓/没按要求开头）也算违约；
 *        只查显式拒绝/害羞说不出口时传 false。
 */
export function detectCustomRuleViolation(
  rawText: string,
  rules: unknown,
  opts: { checkOmission?: boolean } = {},
): CustomRuleViolation | null {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const reqs = parseCustomRuleRequirements(rules);
  const checkOmission = opts.checkOmission !== false;
  for (const req of reqs) {
    if (looksLikeRefusal(text, req)) {
      return { rule: req.rule, token: req.token, selfAddress: req.selfAddress, kind: "refusal" };
    }
    if (!checkOmission) continue;
    const hasToken = text.includes(req.token);
    if (!hasToken) {
      return { rule: req.rule, token: req.token, selfAddress: req.selfAddress, kind: "omitted" };
    }
    if (req.mustLead) {
      const lead = text.replace(/^[\s「『“"'【（(]+/, "");
      if (!lead.startsWith(req.token)) {
        return { rule: req.rule, token: req.token, selfAddress: req.selfAddress, kind: "order" };
      }
    }
  }
  return null;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** 角色自己的认知独白（不是系统旁白标签） */
export function customRuleAwarenessLine(v: CustomRuleViolation): string {
  if (v.kind === "refusal") {
    return `（自我认知：明明给自己立过「${v.rule}」——刚才却因为害羞，连「${v.token}」都叫不出口……这算我自己破了规矩。）`;
  }
  if (v.kind === "order") {
    return `（自我认知：自己定过「${v.rule}」，开口却又把「${v.token}」落在了后头……）`;
  }
  return `（自我认知：我给自己的规矩是「${v.rule}」，可这一句竟忘了自称「${v.token}」……）`;
}

/** 按固定代价扣数值，返回新状态与可展示的增删标签 */
export function applyCustomRulePenalty(
  state: TrainingState,
  v: CustomRuleViolation,
): { state: TrainingState; deltas: string[]; ruleBreach: string; selfAwareness: string } {
  const next: TrainingState = { ...state };
  const labels: string[] = [];
  for (const [key, delta] of Object.entries(CUSTOM_RULE_PENALTY) as Array<[keyof typeof CUSTOM_RULE_PENALTY, number]>) {
    const before = next[key];
    next[key] = clamp100(before + delta);
    const actual = next[key] - before;
    if (actual !== 0) {
      const name = { taming: "驯服", pride: "自尊", resistance: "抵抗", mood: "心境" }[key];
      labels.push(`${name}${actual > 0 ? "+" : ""}${actual}`);
    }
  }
  const why = v.kind === "refusal" ? "因害羞没照做" : v.kind === "order" ? "没按要求首先自称" : "忘了照规矩自称";
  const tail = labels.join("、");
  return {
    state: next,
    deltas: labels,
    ruleBreach: `违约「${v.rule}」：${why}${tail ? `（${tail}）` : ""}`,
    selfAwareness: customRuleAwarenessLine(v),
  };
}
