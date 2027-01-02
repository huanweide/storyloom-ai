import type { OffscreenScene } from "./offscreen-scene";

/** 和原幕一同保存、回退及跨章。私事不写世界传闻、主角经历或公开事件。 */
export type SceneMemory = { who: string; fact?: string; thought?: string; cue?: string };
export type SceneSound = { sessionId: string; round: number; line: string };
const short = (v: unknown, length = 100) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, length) : "";

/** 只有新稿收录时提供正文核对。读取已保存的旧幕时保留原来的摘要。 */
export function readSceneMemories(
  raw: unknown, cast: string[], addresses?: ReadonlyMap<string, string>, body?: string,
): SceneMemory[] {
  const prose = body?.replace(/\s+/g, " ");
  const notes: SceneMemory[] = [];
  if (!Array.isArray(raw)) return notes;
  for (const row of raw.slice(-24)) {
    if (!row || typeof row !== "object") continue;
    const name = short(row.who, 24);
    const who = addresses?.get(name) || name;
    if (!who || !cast.includes(who)) continue;
    const fact = short(row.fact), cue = short(row.cue, 48);
    const excerpt = short(row.thought);
    let thought = prose === undefined || prose.includes(excerpt) ? excerpt : "";
    // 模型截取分句时常把逗号改成句号。只收正文确有的连续文字，不放宽到近义改写。
    if (!thought && prose && excerpt.endsWith("。")) {
      const clause = excerpt.slice(0, -1);
      if (clause.length >= 8 && ["，", "；", "、"].some(mark => prose.includes(clause + mark))) {
        thought = clause;
      }
    }
    if (!fact && !thought) continue;
    notes.push({ who, ...(fact ? {fact} : {}), ...(thought ? {thought} : {}), ...(cue ? {cue} : {}) });
  }
  return notes;
}

/** 可听见的上限。优先取模型摘出的原话，漏填时只认有明确发声动作的一句。 */
export function readSceneSound(body: string, line: unknown, sessionId: unknown, round: unknown): SceneSound | undefined {
  const quote = short(line, 96).replace(/^[“「"]|[”」"]$/g, "");
  const session = short(sessionId, 80);
  if (!session || !Number.isSafeInteger(round) || Number(round) < 1) return;
  const silent = /心想|暗想|心里|心下|心中|腹诽|默念|心道|暗道|脑中|想象|幻想|回想|想起|无声|没说出口|只敢想|若是|要是|假如|梦见|想道/;
  // “她大概会低声说”仍是预想。先核对完整的引语前句，再看有没有发声动作。
  const imagined = /假如|假使|倘若|如果|要是|真到了|若真|若能|要真|想象中|在脑[海内]|说不定|指不定|大概会|也许会|多半会|恐怕会|她想[，：]|他想[，：]|[她他我你](?:先|就|还|可能|准|才|也|一定)?会(?:先|把|抿|回|答|说|问|低|轻|垂|凑|应|道|骂|喊)/;
  const voice = /(?:低声|高声|轻声|小声|嘀咕|出声|开口|低低地|喃喃|嗫嚅|脱口|自言自语|叫道|骂道|问道|说道|答道|喊道)/;
  for (const m of body.matchAll(/[“「"]([^”」"\n]{1,320})[”」"]/g)) {
    if (quote && !m[1].includes(quote)) continue;
    const lead = body.slice(Math.max(0, m.index! - 160), m.index).split(/[。！？\n]/).pop() || "";
    if (imagined.test(lead)) continue;
    const intro = lead.slice(-36);
    const after = body.slice(m.index! + m[0].length, m.index! + m[0].length + 22).split(/[，。！？\n“「]/)[0];
    if (silent.test(intro) || silent.test(after)) continue;
    if (!quote && !voice.test(intro.slice(-12)) && !voice.test(after)) continue;
    return {sessionId:session, round:Number(round), line:quote || m[1].slice(0,96)};
  }
}

export function sceneForDisplay(scene: OffscreenScene) {
  const { memories: _notes, sound: _sound, ...display } = scene;
  return display;
}

export function personalRecall(scenes: OffscreenScene[] | undefined, who: string, addresses?: ReadonlyMap<string,string>): string[] {
  const name = addresses?.get(who) || who;
  const notes = (scenes || []).flatMap(s => s.memories || [])
    .filter(m => (addresses?.get(m.who) || m.who) === name);
  return [...new Set(notes.map(m => [
    m.fact && "亲历：" + m.fact, m.thought && "私念（未发生）：" + m.thought,
  ].filter(Boolean).join("；")))].slice(-4);
}

/** 普通主线只有可演出的反应，不投喂秘密原文。角色缺席时不凭记忆把人拉到场上。 */
export function visibleReactions(scenes: OffscreenScene[] | undefined, present: string[], player: string): string {
  const cues = new Map<string,string>();
  for (const s of scenes || []) for (const m of s.memories || []) {
    if (m.who !== player && present.includes(m.who) && m.cue && m.cue !== m.fact && m.cue !== m.thought)
      cues.set(m.who, m.cue);
  }
  if (!cues.size) return "";
  return "只在本人在场、话题碰到时可演出这些细节，不点破缘故，不替主角猜中：" +
    [...cues].slice(-5).map(([name, cue]) => name + "：" + cue).join("；");
}

export function listeningContext(scenes: OffscreenScene[] | undefined, input: {
  action: string; round: number; sessionId: string; player: string; place?: string;
}): string {
  if (!/偷听|窃听|听墙[角根]|侧耳|贴耳|伏在.{0,6}听|凑近.{0,6}听|听听.{0,12}(说|聊|动静)/.test(input.action) ||
      /(?:不再|不去|不想|不打算|没有|放弃|别|不要).{0,5}(?:偷听|窃听|侧耳|听墙)/.test(input.action)) return "";
  const last = scenes?.at(-1);
  const sound = last?.sound;
  const rule = "主角在尝试听。先判位置、距离、阻隔、时间与行动成败。可一无所获，不能读心、回放已结束的谈话或倒推出整场私事。";
  if (!last || !sound || !last.place || sound.round !== input.round || sound.sessionId !== input.sessionId ||
      last.cast.includes(input.player)) return rule;
  return rule + "以下为裁定用的声源上限，主角未必听到。只在确实赶得上且靠近了这一处，才可能听见这句的片段。别替主角移动或泄露说话者身份。"
    + "主角原在" + (input.place || "未详地点") + "，声源在" + last.place + "：“" + sound.line + "”。";
}
