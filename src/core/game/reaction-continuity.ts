/**
 * v3.83 · 面板推演的多段续写。
 *
 * 斯瑞：「一次写不完分多次，前因后果写好，然后下回合改成直接可选促发推演」。
 * 当反应模型把 more 置为 true（这一手还没写完），这里带着已有 beats 再请求
 * 下一段，最多续 2 次；每段只追加新的 beats，不重复前文，写坏了就停、保留已有内容。
 */
import { completeText } from "@/core/llm/game-client";
import { parseReactionContinuation, type AttireReaction } from "./attire";

export const REACTION_CONTINUE_MAX = 2;

/** 纯合并：把续写段接到已有 beats 后面（去重、最多 8 段、总字数封顶）。 */
export function mergeReactionContinuation(
  base: AttireReaction,
  next: { beats: string[]; more: boolean },
): AttireReaction {
  const cur = Array.isArray(base.beats) ? base.beats : [];
  const merged: string[] = [...cur];
  for (const raw of next.beats || []) {
    const b = String(raw || "").trim().slice(0, 200);
    if (!b || merged.includes(b)) continue;
    merged.push(b);
    if (merged.length >= 8) break;
  }
  const { more: _dropMore, ...rest } = base;
  return {
    ...rest,
    ...(merged.length ? { beats: merged } : {}),
    ...(merged.length >= 2 ? { cause: base.cause || merged[0].slice(0, 160), effect: merged[merged.length - 1].slice(0, 160) } : {}),
    ...(next.more && merged.length < 8 ? { more: true } : {}),
  };
}

/**
 * 还有后续段时继续问模型；失败静默停止（已有段落就是这一手的推演）。
 * 调用方把返回值直接存进 reaction；不抛错、不阻断面板动作。
 */
export async function continueReactionSegments(
  reaction: AttireReaction,
  opts?: { temperature?: number },
): Promise<AttireReaction> {
  let cur = reaction;
  for (let i = 0; i < REACTION_CONTINUE_MAX; i += 1) {
    if (!cur.more) break;
    const already = (cur.beats || []).join("\n");
    const sys = [
      "你是同一个互动小说推演器的续写手，正在接着上一段继续写同一场戏的下一段。",
      "只输出一个 JSON 对象，不要反引号、不要解释：先承上（不重复已有段落，不重新开头），按前因→经过→后果继续写 1–3 段放进 beats。",
      "每段 ≤120 字；写具体动作、身体感受与情绪反应，贴合人物关系与此刻状态；若还有后续段没写完，more 设为 true；写完或不确定就 more=false。",
      '{"beats":["下一段…"],"more":false}',
    ].join("\n");
    const user = [
      "【已有推演（按先后）】",
      already || cur.npcSay || "",
      "",
      "请从【已有推演】的末尾自然续写下一段，不要重复已有句子，不要另起人物或场景。",
    ].join("\n");
    let raw = "";
    try {
      raw = await completeText(sys, user, { temperature: opts?.temperature ?? 0.8, maxTokens: 420, json: true });
    } catch {
      break;
    }
    const next = parseReactionContinuation(raw);
    if (!next) break;
    cur = mergeReactionContinuation(cur, next);
  }
  return cur;
}
