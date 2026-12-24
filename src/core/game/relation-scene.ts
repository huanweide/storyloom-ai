/**
 * 推演（v3.75.0）：把一次当场发生的事写成有前因、经过、结果的完整一段，
 * 既能在「推演回放」里重看，也能原样导出进正文；正文后续的回合能读到它。
 */

export type SceneKind = "chat" | "settle" | "now" | "act";

export interface SceneReactionLike {
  npcSay?: string;
  npcBody?: string;
  mood?: string;
  scene?: string;
}

export interface SceneBlockInput {
  kind?: SceneKind | string;
  title?: string;
  targetName: string;
  prompt?: string;
  reaction?: SceneReactionLike | null;
  outcome?: string;
  at?: number;
}

export function sceneKindLabel(kind?: string): string {
  if (kind === "chat") return "聊天 · 提示词";
  if (kind === "settle") return "结算";
  if (kind === "now") return "推演";
  return "衣装";
}

/** 一段推演的可读全文：前因（你说了/做了什么）→ 经过（她的反应）→ 结果（关系/衣装落定）。 */
export function buildSceneBlock(input: SceneBlockInput): string {
  const name = String(input.targetName || "她").trim() || "她";
  const title = String(input.title || "").trim() || sceneKindLabel(input.kind);
  const r = input.reaction || {};
  const say = String(r.npcSay || "").trim() || "……";
  const mood = String(r.mood || "").trim();
  const lines: string[] = [`【推演 · ${title}】`];
  const prompt = String(input.prompt || "").trim();
  lines.push(`前因：${prompt || `${name}就在你面前，你的一举一动她都看在眼里。`}`);
  const scene = String(r.scene || "").trim();
  lines.push(`经过：${scene ? `${scene} ` : ""}${name}${mood ? `（${mood}）` : ""}：${say}`);
  const body = String(r.npcBody || "").trim();
  if (body) lines.push(`她的神态：${body}`);
  const outcome = String(input.outcome || "").trim();
  lines.push(`结果：${outcome || "这一下已经落定，留在她身上，也留在你的记忆里。"}`);
  return lines.join("\n");
}

/** 导出正文时再加一个时间锚，避免多段推演挤成一条分不清先后。 */
export function buildExportBlock(input: SceneBlockInput): string {
  const at = input.at ? new Date(input.at) : new Date();
  const stamp = Number.isNaN(at.getTime()) ? "" : `${at.getHours().toString().padStart(2, "0")}:${at.getMinutes().toString().padStart(2, "0")}`;
  return `${buildSceneBlock(input)}${stamp ? `\n落笔：${stamp}` : ""}`;
}
