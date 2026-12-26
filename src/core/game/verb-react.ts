/**
 * 通用交互的即时回话（v3.67.0）
 *
 * 规则层（verb-core.resolveVerb）已经定了这一手的成败与代价；
 * 这里只请 LLM 以「她」的身份把这一拍回出来——一句台词（say）+ 一句动作神态（body）+ 心境（mood），
 * 玩家在互动抽屉里当场看到，不用先看一段内部推演稿，也不用等主叙事整轮。
 * 模型失败或解析不出 → 调用方退回 resolveVerb 的确定性文案（绝不空回执）。
 */
import type { VerbId, VerbOutcome } from "./verb-core";

export type VerbReaction = { say: string; body: string; mood: string };

export interface VerbReactionPromptInput {
  verb: VerbId;
  actor: string;
  target: string;
  /** 她的人物卡摘要（身份、性子、背景） */
  persona?: string;
  /** 名分/关系，如「夫妻」「相识」「未识」 */
  relation?: string;
  /** 玩家这一手带的话（可为空） */
  words?: string;
  /** 规则层已经落定的结果（成败、代价、动作） */
  outcome: VerbOutcome;
  /** v3.99.0：她最近一次的反应模式余波（只读她的状态描述，不读分数/奖励） */
  recentState?: string;
  round?: number;
  place?: string;
}

export function buildVerbReactionPrompt(input: VerbReactionPromptInput): { system: string; user: string } {
  const { verb, actor, target, outcome } = input;
  const words = String(input.words || "").trim().slice(0, 200);
  const verbLabel: Record<string, string> = {
    look: "观察", talk: "交谈", ask: "打听", gift: "赠送", touch: "触碰", invite: "邀请",
    take: "拿取", steal: "偷窃", threaten: "威胁", detain: "羁留", crossline: "靠近", leave: "离开",
  };
  const system = [
    `你正在扮演「${target}」，不是助手或旁白。你此刻就在${actor}面前。`,
    "现在只写你这一拍的反应：一句你自己会说的台词，加一句动作/神态/语气。不要替对方说话，不决定对方下一步，不写剧情总结，不写任何系统、数值、回合、提示词之类的词。",
    "只输出 JSON：{\"say\":\"你此刻说的话（第一人称，非空）\",\"body\":\"你的动作神态（第三人称写自己，一句）\",\"mood\":\"四到八个字的此刻心境\"}",
  ].join("\n");
  const lines: string[] = [];
  lines.push(`【此刻】第 ${input.round ?? 1} 轮${input.place ? ` · ${input.place}` : ""}。`);
  if (input.persona) lines.push(`【你是谁】${input.persona}`);
  if (input.relation) lines.push(`【你们的关系】${input.relation}`);
  lines.push(`【${actor}对你做了什么】${verbLabel[verb] || verb}（${outcome.status === "done" ? "做成了" : outcome.status === "caught" ? "被你当场识破" : outcome.status === "opened" ? "这一步起了头" : outcome.status === "continued" ? "话接上了" : "没成"}）：${outcome.line}`);
  if (words) lines.push(`【${actor}开口说的是】「${words}」`);
  else lines.push(`【${actor}没有多说什么，只是这样做了。】`);
  if (input.recentState) lines.push(`【你身上还留着的余波】${String(input.recentState).slice(0, 100)}（按这个状态接，不要把它念成数值、模式名或标签。）`);
  if (outcome.status === "refused") lines.push("这一手没成——按你的性子给出不答应/避让/婉拒的反应，不要写成欣然接受。");
 else if (outcome.status === "caught") lines.push("你已识破对方的小动作——按你的性子表现出警觉、恼怒或戒备。");
 else if (verb === "invite") lines.push("你已经应下了他的邀请，愿意换个清静地方——用你自己的语气说出来。");
 lines.push("现在回话，只输出 JSON。");
 return { system, user: lines.join("\n") };
}

export function parseVerbReaction(raw: string): VerbReaction | null {
 const text = String(raw || "");
 const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
 const candidates: string[] = [];
 if (fenced?.[1]) candidates.push(fenced[1]);
 const first = text.indexOf("{");
 const last = text.lastIndexOf("}");
 if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
 for (const c of candidates) {
   try {
     const o = JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
     if (!o || typeof o !== "object") continue;
     const say = String(o.say ?? "").trim().slice(0, 240);
     if (!say) continue;
     const body = String(o.body ?? "").trim().slice(0, 240);
     const mood = String(o.mood ?? "").trim().slice(0, 20) || "神色微动";
     return { say, body, mood };
   } catch { /* try next */ }
 }
 return null;
}
