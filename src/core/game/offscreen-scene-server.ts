/**
 * 幕后暗线小说 · 服务端统一生成入口
 *
 * 供 game-engine.ts（自动触发）与 POST /api/game/world/feed（「再窥一幕」/「接着听」手动触发）共用。
 * 核心约束：
 *  - 严格只从 saga.characterSheets 里真实有角色卡、非路人、未死亡的角色中选人；
 *  - 若用户输入引导提示词（如「天下五绝」），优先把匹配的角色卡全量纳入候选池（上限 10 人）；
 *  - 联动真实世界传闻 + 活跃暗谋 + 近期战录 + 前序章纲 digest（让有卡角色真正记得你干过的大事）；
 *  - 支持 `continueFrom` 续写合并（绝不“寸止”）；
 *  - 绝不写进主角记忆。
 */
import { prisma } from "@/lib/prisma";
import { completeText, getEffectiveConfig } from "@/core/llm/game-client";
import { readBattles } from "./battle-store";
import { describePersonality } from "./world-npc-drama";
import { normalizePlots } from "./world-plots";
import { normalizeWorldAutoState } from "./world-auto-events";
import {
  buildOffscreenScenePrompt,
  normalizeOffscreenScenes,
  parseOffscreenSceneAnswer,
  turnsToBody,
  type OffscreenCastMember,
  type OffscreenFocus,
  type OffscreenScene,
} from "./offscreen-scene";

type GameLLMConfig = Awaited<ReturnType<typeof getEffectiveConfig>>;
type AnyRec = Record<string, any>;

const GENERIC_ROLE_RE = /^(路人|店小二|小二|摊主|伙计|杂役|侍卫|士兵|百姓|群众|丫鬟|门童)/;

function clip(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 常见群体称呼 → 卡片特征词（命中 hint 时提权选角） */
const GROUP_HINTS: Array<{ re: RegExp; match: RegExp }> = [
  { re: /五绝|四绝|天下五绝/, match: /东邪|西毒|南帝|北丐|中神通|黄药师|欧阳锋|段智兴|洪七公|王重阳|大理皇朝皇帝/ },
  { re: /北凉|王府/, match: /北凉|徐骁|徐凤年/ },
  { re: /丐帮/, match: /丐帮|洪七公/ },
  { re: /全真|道门/, match: /全真|王重阳|周伯通/ },
  { re: /桃花岛/, match: /桃花岛|黄药师/ },
  { re: /听雨楼/, match: /听雨楼|林仙儿/ },
  { re: /白驼/, match: /白驼|欧阳锋/ },
];

function collectWorldRumors(ext: AnyRec): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (text: string) => {
    const s = clip(text, 140);
    if (!s || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };

  const auto = normalizeWorldAutoState(ext?.worldAutoEvents);
  for (const ev of auto.events || []) {
    if (ev.status !== "active") continue;
    const evAny = ev as AnyRec;
    const summary = evAny.rumor || evAny.summary || ev.title || (ev.treasure?.name ? `${ev.place || "某地"}传出「${ev.treasure.name}」的风声` : "");
    if (summary) add(summary);
    if (out.length >= 4) break;
  }

  if (Array.isArray(ext?.itemRumors)) {
    for (const r of ext.itemRumors.slice(-3)) {
      const text = typeof r === "string" ? r : (r?.text || r?.rumor || r?.summary || "");
      if (text) add(String(text));
    }
  }

  if (Array.isArray(ext?.worldEvents)) {
    for (const w of ext.worldEvents.slice(-5).reverse()) {
      if (w?.importance === "major" && w?.text) {
        add(`${w.place ? `${w.place}：` : ""}${w.text}`);
      }
    }
  }

  if (Array.isArray(ext?.tidings?.items)) {
    for (const t of ext.tidings.items.slice(-3)) {
      const text = t?.title || t?.summary || t?.text || "";
      if (text) add(String(text));
    }
  }

  return out.slice(0, 6);
}

async function collectRecentDeeds(sagaId: string): Promise<string[]> {
  const out: string[] = [];
  try {
    const battles = await readBattles(sagaId);
    const finished = battles
      .filter((b) => b.status !== "active" && b.title)
      .slice(-4)
      .reverse();
    for (const b of finished) {
      out.push(`战录「${b.title}」：${clip(b.result || "已分胜负", 80)}`);
    }
  } catch {
    // 战录读不到不影响生成
  }
  try {
    const chapters = await prisma.gameSagaChapter.findMany({
      where: { sagaId, status: "archived" },
      orderBy: { index: "desc" },
      take: 3,
      select: { index: true, title: true, digest: true },
    });
    for (const ch of chapters) {
      const d = clip(ch.digest, 240);
      if (d) out.push(`第${ch.index}章纪要：${d}`);
    }
  } catch {
    // 章纲读不到不影响生成
  }
  return out.slice(0, 7);
}

function hintBoostOf(name: string, blob: string, hint: string): number {
  if (!hint) return 0;
  let boost = 0;
  if (hint.includes(name)) boost += 20;
  for (const g of GROUP_HINTS) {
    if (g.re.test(hint) && (g.match.test(name) || g.match.test(blob))) {
      boost += 18;
    }
  }
  const tokens = hint.split(/[\s,，。、；;·的之与和问聊看说]+/).filter((t) => t.length >= 2);
  for (const tok of tokens) {
    if (name.includes(tok) || blob.includes(tok)) boost += 4;
  }
  return boost;
}

function buildCastMembers(input: {
  sheets: Record<string, AnyRec>;
  relations?: Record<string, { level?: number; reason?: string }>;
  ext: AnyRec;
  playerName: string;
  hint?: string;
  continueFrom?: OffscreenScene;
}): OffscreenCastMember[] {
  const me = clip(input.playerName, 24);
  const hint = clip(input.hint, 160);
  const continueCast = new Set(input.continueFrom?.cast || []);
  const npcEvents = Array.isArray(input.ext?.npcEvents) ? input.ext.npcEvents : [];

  const getPlayerMemory = (name: string): string[] => {
    const mem: string[] = [];
    if (me) {
      for (const e of npcEvents.slice(-50).reverse()) {
        if (!e || ["reaction", "autonomy", "panel"].includes(String(e.kind || ""))) continue;
        if (e.weight === "minor") continue;
        const who = Array.isArray(e.who) ? e.who.map((w: unknown) => clip(w, 24)) : [];
        const line = clip(e.line, 80);
        if (line && who.includes(name) && who.includes(me)) {
          mem.push(line);
          if (mem.length >= 2) break;
        }
      }
    }
    const rel = input.relations?.[name];
    if (rel && (Math.abs(Number(rel.level) || 0) >= 15 || (rel.reason && String(rel.reason).trim()))) {
      const rText = clip(rel.reason || `好感 ${rel.level}`, 60);
      if (rText && !mem.includes(rText)) mem.push(rText);
    }
    return mem.slice(0, 2);
  };

  // 严格以 saga.characterSheets 为唯一真角色卡底池，不接纳无卡路人
  const candidates: Array<{ member: OffscreenCastMember; score: number }> = [];
  for (const [rawName, sh] of Object.entries(input.sheets || {})) {
    const name = clip(rawName, 24);
    if (!name || name === "主角" || (me && name === me)) continue;
    if (GENERIC_ROLE_RE.test(name)) continue;
    if (!sh || typeof sh !== "object" || Array.isArray(sh)) continue;
    if (sh.isTownNpc || ["town-resident", "town-night"].includes(String(sh.origin || ""))) continue;
    if (sh.dead === true || sh.alive === false) continue;

    const role = clip(sh.title || sh.role, 40);
    const faction = clip(sh.faction, 24);
    const personality = describePersonality(sh.personality);
    const speech = clip(sh.speech, 80);
    const background = clip(sh.background || sh.notes, 100);
    const location = clip(sh.status?.location || sh.location || sh.place, 24);
    const playerMemory = getPlayerMemory(name);

    const blob = `${role} ${sh.role || ""} ${faction} ${background}`;
    let score = 0;
    if (continueCast.has(name)) score += 30;
    score += hintBoostOf(name, blob, hint);
    if (faction) score += 2;
    if (role && role !== "人物") score += 2;
    if (personality) score += 2;
    if (speech) score += 1;
    if (background) score += 1;
    if (playerMemory.length) score += 2;

    candidates.push({
      score,
      member: {
        name,
        ...(role ? { role } : {}),
        ...(faction ? { faction } : {}),
        ...(personality ? { personality } : {}),
        ...(speech ? { speech } : {}),
        ...(background ? { background } : {}),
        ...(location ? { location } : {}),
        ...(playerMemory.length ? { playerMemory } : {}),
      },
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.member);
}

export async function generateOffscreenSceneForSession(input: {
  sagaId: string;
  sessionId: string;
  round: number;
  narrative?: string;
  place?: string;
  timeLabel?: string;
  ext: AnyRec;
  sheets: Record<string, AnyRec>;
  relations?: Record<string, { level?: number; reason?: string }>;
  playerName: string;
  llmConfig?: GameLLMConfig;
  focus?: OffscreenFocus;
  hint?: string;
  continueFrom?: OffscreenScene;
  seq?: number;
}): Promise<OffscreenScene | null> {
  const hint = clip(input.hint, 160);
  const focus: OffscreenFocus = input.focus || "auto";
  const cast = buildCastMembers({
    sheets: input.sheets || {},
    relations: input.relations,
    ext: input.ext || {},
    playerName: input.playerName,
    hint,
    continueFrom: input.continueFrom,
  });
  if (cast.length < 2) return null;

  const worldRumors = collectWorldRumors(input.ext || {});
  const recentDeeds = await collectRecentDeeds(input.sagaId);
  const activePlots = normalizePlots(input.ext?.plots)
    .filter((p) => p.status !== "done" && p.status !== "abandoned")
    .slice(-5)
    .map((p) => `${p.owner}${p.allies.length ? `（同伙：${p.allies.join("、")}）` : ""} → ${p.target}：「${p.goal}」（进度 ${p.progress}%）`);

  const existingScenes: OffscreenScene[] = normalizeOffscreenScenes(input.ext?.offscreenScenes);
  const recent = existingScenes.slice(-5);

  const pr = buildOffscreenScenePrompt({
    round: Math.max(1, input.round),
    timeLabel: input.timeLabel,
    place: input.place,
    narrative: input.narrative,
    worldRumors,
    activePlots,
    recentDeeds,
    cast,
    recentSceneTitles: recent.map((s) => s.title),
    recentSceneOutcomes: recent.map((s) => s.outcome),
    playerName: input.playerName,
    focus,
    hint,
    continueFrom: input.continueFrom,
  });

  const raw = await completeText(pr.system, pr.user, {
    config: input.llmConfig,
    temperature: 0.88,
    maxTokens: 2200,
  });

  const parsed = parseOffscreenSceneAnswer(raw, {
    round: Math.max(1, input.round),
    allowedNames: cast.map((c) => c.name),
    playerName: input.playerName,
    seed: `${input.sessionId}|${Date.now()}`,
    focus,
    hint,
    seq: input.continueFrom?.seq ?? input.seq,
  });
  if (!parsed) return null;

  // 续写模式：无缝拼入原幕，保留原 id 与编号 seq
  if (input.continueFrom) {
    const baseBody = input.continueFrom.body || turnsToBody(input.continueFrom.turns);
    const addBody = parsed.body || turnsToBody(parsed.turns);
    const mergedBody = [baseBody.trim(), addBody.trim()].filter(Boolean).join("\n\n");
    const mergedCast = Array.from(new Set([...input.continueFrom.cast, ...parsed.cast])).slice(0, 8);
    return {
      ...input.continueFrom,
      cast: mergedCast,
      medium: parsed.medium || input.continueFrom.medium,
      body: mergedBody,
      turns: [],
      outcome: parsed.outcome || input.continueFrom.outcome,
      ...(parsed.plot ? { plot: parsed.plot } : input.continueFrom.plot ? { plot: input.continueFrom.plot } : {}),
    };
  }

  return parsed;
}
