import { biographyToPromptText } from "./biography";
import { activeMood } from "./chat-delta";
import { buildCoreAnchor, buildPersonaBlock } from "./role-voice";
import { normalizeRelationState } from "./relation-state";
import { groupMemosByNpc } from "./world-chat";
import { renderChatMemoryForPrompt } from "./world-chat-memory";
import { buildMemoryBlock, type NpcEvent } from "./world-memory";
import { renderPromisesForPrompt } from "./world-promise";
import type { Context } from "./battle-exchange";

function clip(value: unknown, limit: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

// 与传音共用人物卡、小传和本人可知的经历。阵前的匿名身份不能串到真名私聊。
export function aftermathMemory(
  c: Context,
  name: string,
  viewer: string,
  alias: string,
  viewerMasked: boolean,
  present: string[],
) {
  const card = c.sheets[name] || {};
  const faceKnown = !viewerMasked && viewer === c.me;
  const role = {
    name: alias,
    role: alias === name ? clip(card.role, 40) : undefined,
    personality: clip(card.personality, 150),
    speech: clip(card.speech, 100),
    mood: activeMood(c.ext.moods || [], name, c.round) || clip(card.status?.mood, 50),
    background: alias === name ? clip(card.background, 115) : undefined,
  };
  const relation = normalizeRelationState(card.relationState);
  const mine = (c.ext.npcEvents || []).filter((e: NpcEvent) => {
    if (e.round > c.round) return false;
    if (!(e.knownBy?.includes(name) || e.knownBy?.includes("众人"))) return false;
    if (viewerMasked && (e.who.includes(viewer) || e.line.includes(viewer))) return false;
    return true;
  });
  const memories = buildMemoryBlock({
    events: mine, name, viewer: viewerMasked ? "" : viewer, present, round: c.round, budget: 320,
  });
  const history = biographyToPromptText(card.biography, 3) || clip(card.memory, 240);
  const anchor = card.core && {
    want: clip(card.core.want, 60), fear: clip(card.core.fear, 60),
    toward: faceKnown ? clip(card.core.toward, 60) : "",
  };
  const oldChat = faceKnown
    ? groupMemosByNpc((c.ext.chatMemos || []).filter((m: { round: number; npc: string }) =>
        m.npc === name && m.round <= c.round), 3)[name] || []
    : [];
  return {
    人设: buildPersonaBlock(role),
    心愿和顾虑: buildCoreAnchor({ name: alias, core: anchor }),
    本人小传: viewerMasked && history.includes(viewer) ? "" : history.slice(-240),
    关系: faceKnown ? {
      ...relation.axes,
      近期: relation.history.slice(-3).map(h => clip(h.text, 80)),
      旧话: relation.chat.slice(-3).map(h => [h.role, clip(h.text, 80)]),
      旧怨: clip(card.enmity?.reason || card.enmity?.note, 80),
    } : undefined,
    本人记得: memories,
    旧约: faceKnown ? renderPromisesForPrompt({
      promises: c.ext.promises, speaker: name, viewer, round: c.round, limit: 2,
    }).slice(0, 200) : undefined,
    谈过的事: oldChat.map(m => clip(m.fact, 80)),
    传音: faceKnown ? renderChatMemoryForPrompt(
      (c.ext.chatMemory || []).filter((m: {round:number})=>m.round<=c.round), name, { with: viewer, limit: 3 },
    ) : undefined,
  };
}
