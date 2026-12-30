/**
 * 托人传音打听（v3.58.0，斯瑞定）：
 * 默认关闭「信息裂变」后，NPC 不主动四处传音；玩家想向不在场的人打听消息，就在传音里托一位相识的人
 * 代发一条传音问第三人，对方按性子回一句——**每轮至多 1 次**（数额受限），只走这一次小调用。
 */

export const RELAY_ASK_MAX_PER_ROUND = 1;
export const RELAY_ASK_QUESTION_MAX = 60;
/** 每轮托人传音打听落库事件里的固定记号（用来数这一轮用了几次，不另开 ext 字段） */
export const RELAY_ASK_MARKER = "受托传音";

export interface RelayAskAnswer {
  ask: string;
  answer: string;
}

export function cleanRelayQuestion(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, RELAY_ASK_QUESTION_MAX);
}

export function buildRelayAskPrompt(input: {
  me: string;
  via: string;
  viaCard?: string;
  to: string;
  toCard?: string;
  question: string;
}): { system: string; user: string } {
  const me = String(input.me || "主角").trim() || "主角";
  const via = String(input.via || "").trim();
  const to = String(input.to || "").trim();
  const system = [
    `你在写一段古风 / 仙侠世界里的传音往来：${me}托${via}传音向${to}打听一件事。`,
    `只输出一个 JSON：{"ask":"…","answer":"…"}，不写旁白、不加代码围栏。`,
    `ask 是${via}发给${to}的那条传音：≤50 字，带上${me}的名字或来意，口吻要像${via}。`,
    `answer 是${to}回给${via}的话：≤60 字，按${to}的性子与身份——可以答、可以含糊、可以推拒，只能说他愿意说或知道的，别编造没发生过的事。`,
  ].join("\n");
  const user = [
    `【托付的人】${me}`,
    `【传话的人】${via}${input.viaCard ? "：" + String(input.viaCard).slice(0, 160) : ""}`,
    `【被问的人】${to}${input.toCard ? "：" + String(input.toCard).slice(0, 160) : ""}`,
    `【要打听的事】${input.question}`,
  ].join("\n");
  return { system, user };
}

export function parseRelayAskAnswer(raw: string | null | undefined): RelayAskAnswer | null {
  if (!raw) return null;
  const t = String(raw).trim();
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const ask = String(j?.ask ?? "").trim().slice(0, 120);
    const answer = String(j?.answer ?? "").trim().slice(0, 160);
    if (!ask || !answer) return null;
    return { ask, answer };
  } catch {
    return null;
  }
}

/** 模型没回 / 解析不出时的保底：话仍递到了，回一句含糊话，不编造答案 */
export function stockRelayAskAnswer(to: string): RelayAskAnswer {
  return {
    ask: `「${to}，有件事想向你打听，方便时回一句。」`,
    answer: "「……眼下不便细说，回头再答你。」",
  };
}

export function relayAskEventLine(input: {
  me: string;
  via: string;
  to: string;
  question: string;
  answer: string;
}): string {
  return `${input.via}受${input.me}所托，传音向${input.to}打听「${input.question}」——${input.to}答：「${input.answer}」（${RELAY_ASK_MARKER}）`;
}
