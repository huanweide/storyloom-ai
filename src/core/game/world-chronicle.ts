/**
 * 世情大事记（v3.41.0）——「世情」只记真正的大事，而且这些大事真的会发生、会改变世界。
 *
 * 用户定调（2026-12-20）：
 *  「世情的大世纪改成真正大事而不是小事情，比如宗主更换，战争，气运，发现秘境等情报（真的有，并且产生）」
 *
 * 能进这本大事记的只有五类：
 *   leader —— 宗主/掌门/宫主换人、被废、被杀传位
 *   war    —— 开战、灭门、围山、结盟破裂、割地
 *   omen   —— 气运出世/易主/断绝、天象示警
 *   realm  —— 秘境/遗迹/洞天/古冢被发现或开启
 *   other  —— 别的足以改天换地的大事（大灾、新朝、绝世功法现世）
 * 寒暄、谁跟谁说了句话、某家铺子换了掌柜——一律不收。
 *
 * 本文件纯函数：不含 LLM 调用、不含 IO。路由/引擎负责调模型、把结果落进 ext.worldEvents（importance:"major"）。
 */

import type { WorldEvent } from "./world-events";

export type ChronicleKind = "leader" | "war" | "omen" | "realm" | "other";
export const CHRONICLE_KINDS: ChronicleKind[] = ["leader", "war", "omen", "realm", "other"];
export const CHRONICLE_KIND_LABEL: Record<ChronicleKind, string> = {
  leader: "宗主更替",
  war: "战事",
  omen: "气运",
  realm: "秘境现世",
  other: "大事",
};

export interface ChronicleDraft {
  kind: ChronicleKind;
  /** 一句话标题（≤ 24 字）：如「玄天神宫换主：墨渊闭关，青鸾摄政」 */
  title: string;
  /** 发生了什么、意味着什么（≤ 100 字），写既成事实 */
  detail: string;
  /** 发生地（可空） */
  place?: string;
  /** 涉及的势力名（必须是名单里的，可空） */
  faction?: string;
  /** kind=leader 时的新任首领（可空；有就落到势力卡上） */
  newLeader?: string;
  /** kind=realm 时新现世的地点（可空；有就登记进已知地点） */
  newPlace?: string;
  /** 1 传闻级 · 2 一方震动 · 3 天下皆惊 */
  scale: 1 | 2 | 3;
}

export interface ChroniclePromptInput {
  bookName: string;
  /** 世界观/前传摘要（可空） */
  worldview?: string;
  /** 已知势力：名字、首领、成员 */
  factions: Array<{ name: string; leader?: string; members?: string[] }>;
  /** 主角与当前局面的一句交代 */
  situation?: string;
  /** 过去了多久：如「这一拍」「主角闭关 11 年」 */
  elapsedLabel: string;
  /** 已有的近事（避免重复） */
  recent?: string[];
  /** 允许产出的事件数上限（默认：平常一拍 1 条且通常为 []；闭关 3 条） */
  max?: number;
  /** 是否已有大事模板可套（比如闭关很久，外界必然有变化）→ 提示至少产出 1 条（若世界观撑得住） */
  expectChange?: boolean;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function normalizeChronicleKind(raw: unknown): ChronicleKind {
  const s = String(raw || "").trim().toLowerCase();
  if ((CHRONICLE_KINDS as string[]).includes(s)) return s as ChronicleKind;
  if (/leader|宗主|掌门|换主|继位|更替|掌门人/.test(s)) return "leader";
  if (/war|战|攻|灭门|围山|结盟|叛/.test(s)) return "war";
  if (/omen|气运|天象|异象|祥瑞|凶兆/.test(s)) return "omen";
  if (/realm|秘境|遗迹|洞天|古冢|洞府现世/.test(s)) return "realm";
  return "other";
}

export function buildChroniclePrompt(input: ChroniclePromptInput): { system: string; user: string } {
  const max = Math.max(0, Math.min(3, input.max ?? 1));
  const factions = (input.factions || []).map((f) => `- ${f.name}${f.leader ? `（首领：${f.leader}）` : ""}${f.members && f.members.length ? `；门中人：${f.members.slice(0, 8).join("、")}` : ""}`).join("\n");
  const system = [
    "你是这个世界的史官，只记真正会改变天下格局的大事——不是村口小事，不是谁跟谁寒暄了几句。",
    "能记的只有这几类：",
    "  leader 宗主/掌门/宫主换人、被废、传位；",
    "  war 开战、灭门、围山、结盟或背盟、割地；",
    "  omen 气运出世、易主、断绝，或天象示警；",
    "  realm 秘境、遗迹、洞天、古冢被发现或开启；",
    "  other 别的足以改天换地的大事（大灾、新朝、绝世功法现世）。",
    "硬规矩：",
    `1. 只产出 0–${max} 条；平常的一小段时间没有大事就输出 {"events":[]}——绝不硬凑，绝不拿闲话、日常、寒暄充数。`,
    "2. 写的是已经发生的事实（不是预言、不是「可能会」）；每条都要有后果：谁因此变了——换了主、打起来了、某地出了什么、气运落在哪儿。",
    "3. 必须从下面给出的世界、势力、局面里长出来；可以顺着它推演出合理的新变化，但不要凭空搬来名单里没有的势力名当主角；没有势力可涉及时可写无名地点的大事。",
    "4. 涉及已有势力时 faction 必须原样写名单里的势力名；kind=leader 要给出 newLeader（人名，尽量是门中人）；kind=realm 若发现了新地方，给 newPlace。",
    "5. 已有近事里写过的不要再写。",
    "只输出一个 JSON 对象，不要解释、不要围栏：",
    '{"events":[{"kind":"leader|war|omen|realm|other","title":"一句话标题","detail":"发生了什么、意味着什么","place":"发生地（可空）","faction":"涉及势力（可空）","newLeader":"新任首领（可空）","newPlace":"新现世的地方（可空）","scale":1}]}',
    "scale：1 只在当地传闻 · 2 一方震动 · 3 天下皆惊。",
  ].join("\n");
  const user = [
    `【世界】${input.bookName}`,
    input.worldview ? `【世界观与前情】${input.worldview.slice(0, 1200)}` : "",
    input.factions?.length ? `【已知势力】\n${factions}` : "【已知势力】（没有明确的势力名单；可写无名的天下大事）",
    input.situation ? `【此刻局面】${input.situation.slice(0, 500)}` : "",
    `【过去了多久】${input.elapsedLabel}`,
    input.recent?.length ? `【已有近事（不要重复）】\n${input.recent.slice(-8).map((t) => `- ${t.slice(0, 80)}`).join("\n")}` : "",
    input.expectChange ? "这段时间够长，外界应当有真正的大事发生——至少写 1 条撑得住的。" : "绝大多数时候没有真正的大事：没有就输出 {\"events\":[]}，别硬写。",
    "输出 JSON：",
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

/** 解析史官 JSON；任何不合格的条目丢弃（不编、不硬凑）。 */
export function parseChronicleAnswer(raw: string, knownFactions?: string[]): ChronicleDraft[] {
  if (!raw) return [];
  let text = String(raw).trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let obj: any;
  try { obj = JSON.parse(text.slice(start, end + 1)); } catch { return []; }
  const arr = Array.isArray(obj?.events) ? obj.events : Array.isArray(obj) ? obj : [];
  const known = new Set((knownFactions || []).map((n) => String(n || "").trim()).filter(Boolean));
  const out: ChronicleDraft[] = [];
  const seen = new Set<string>();
  for (const e of arr) {
    if (!e || typeof e !== "object") continue;
    const title = String(e.title || "").replace(/\s+/g, " ").trim().slice(0, 24);
    const detail = String(e.detail || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!title || !detail) continue;
    const kind = normalizeChronicleKind(e.kind);
    const faction = String(e.faction || "").trim().slice(0, 24);
    const factionOk = faction && (!known.size || known.has(faction)) ? faction : (known.size && faction ? "" : faction);
    const draft: ChronicleDraft = {
      kind, title, detail,
      ...(String(e.place || "").trim() ? { place: String(e.place).trim().slice(0, 24) } : {}),
      ...(factionOk ? { faction: factionOk } : {}),
      ...(kind === "leader" && String(e.newLeader || "").trim() ? { newLeader: String(e.newLeader).trim().slice(0, 24) } : {}),
      ...(kind === "realm" && String(e.newPlace || "").trim() ? { newPlace: String(e.newPlace).trim().slice(0, 24) } : {}),
      scale: (Math.max(1, Math.min(3, Math.trunc(Number(e.scale) || 2))) as 1 | 2 | 3),
    };
    const key = `${draft.kind}|${draft.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(draft);
  }
  return out.slice(0, 3);
}

/** 把草稿变成一条 WorldEvent（major；全局可见，回话时会被「天下皆知」的正道带进提示词）。 */
export function chronicleToWorldEvent(draft: ChronicleDraft, ctx: { round: number; tick?: number; day?: number; source?: string; knownBy?: string[] }): WorldEvent {
  const id = `chr-${hashStr(`${draft.kind}|${draft.title}|${ctx.round}|${ctx.day ?? ""}`).toString(36)}`;
  const label = CHRONICLE_KIND_LABEL[draft.kind] || "大事";
  const effects: Array<{ path: string; value: unknown }> = [];
  if (draft.kind === "leader" && draft.faction && draft.newLeader) effects.push({ path: `faction.${draft.faction}.leader`, value: draft.newLeader });
  if (draft.kind === "realm" && (draft.newPlace || draft.place)) effects.push({ path: `place.${draft.newPlace || draft.place}.discovered`, value: true });
  if (draft.kind === "omen") effects.push({ path: `world.omen.${draft.title.slice(0, 12)}`, value: draft.detail.slice(0, 60) });
  const ev: WorldEvent = {
    id,
    tick: ctx.tick ?? 0,
    round: Math.max(0, ctx.round),
    scope: draft.scale >= 3 ? "global" : "faction",
    place: draft.place || draft.newPlace || "",
    text: `${label}｜${draft.title}：${draft.detail}`,
    importance: "major",
    knownBy: ctx.knownBy || [],
    source: `chronicle:${ctx.source || "world"}`,
    ...(effects.length ? { effects } : {}),
    chronicle: { kind: draft.kind, title: draft.title, detail: draft.detail, scale: draft.scale, faction: draft.faction, newLeader: draft.newLeader, newPlace: draft.newPlace, day: ctx.day },
  } as WorldEvent;
  return ev;
}

/** 合并进世界事件簿（按 id 去重；保留顺序；上限 120 条，优先保留 major）。 */
export function mergeChronicleEvents(existing: WorldEvent[], incoming: WorldEvent[], cap = 120): WorldEvent[] {
  const out = [...(existing || [])];
  const seen = new Set(out.map((e) => e.id));
  for (const e of incoming || []) {
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  if (out.length <= cap) return out;
  const major = out.filter((e) => e.importance === "major");
  const rest = out.filter((e) => e.importance !== "major");
  const keepMajor = major.slice(-cap);
  // v3.41.1：major 自己占满上限时 room=0，不能再拿 rest.slice(-0)（那等于把旧小事全带回来）
  const room = Math.max(0, cap - keepMajor.length);
  const keepRest = room > 0 ? rest.slice(-room) : [];
  return [...keepRest, ...keepMajor].sort((a, b) => (a.round || 0) - (b.round || 0));
}

/** 给界面用：大事的简短标题（worldEvent.text 是「类型｜标题：细节」，拆出标题给卡片）。 */
export function chronicleTitleOf(text: string): string {
  const s = String(text || "");
  const m = s.match(/^[^｜|]*[｜|]([^：:]+)[：:]/);
  return m ? m[1].trim() : s.slice(0, 24);
}
