/**
 * 幕后景趣 · 服务端统一生成入口
 *
 * 供 game-engine.ts（自动触发）与 POST /api/game/world/feed（「再窥一幕」/「接着听」手动触发）共用。
 * 核心约束：
 *  - 严格只从 saga.characterSheets 里真实有角色卡、非路人、未死亡的角色中选人；
 *  - 若用户输入引导提示词（如「天下五绝」），优先把匹配的角色卡全量纳入候选池（上限 10 人）；
 *  - 按需取世界消息，点名日常戏优先沿用正文和人物卡；
 *  - 支持 `continueFrom` 续写合并（绝不“寸止”）；
 *  - 绝不写进主角记忆。
 */
import type { GameProseStyle } from "./game-prose";
import { normalizeGender } from "./character-gender";
import { personalRecall } from "./offscreen-memory";
import { addressGuide, characterAddresses } from "./character-address";
import { isMalformedAddress } from "./semantic-identity";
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

/** 游戏本的私人记录按角色分开。普通经历不升级为性格，重名的称谓不抢走真名。 */
function backstageProfiles(raw: unknown, sheets: Record<string, AnyRec>, addresses: Map<string, string>) {
  const traits = new Map<string, string>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return traits;

  const claims = new Map<string, Set<string>>();
  for (const [owner, entries] of Object.entries(raw)) {
    if (!Object.hasOwn(sheets, owner) || addresses.has(owner) || !Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (typeof entry !== "string") continue;
      const trait = "【幕后性情】";
      const title = "【幕后称谓】";
      if (entry.startsWith(trait)) {
        const detail = clip(entry.slice(trait.length), 520);
        if (detail) traits.set(owner, detail);
      } else if (entry.startsWith(title)) {
        const alias = entry.slice(title.length).trim();
        if (alias.length < 2 || alias.length > 16 || Object.hasOwn(sheets, alias) || addresses.has(alias)) continue;
        if (!claims.has(alias)) claims.set(alias, new Set());
        claims.get(alias)!.add(owner);
      }
    }
  }
  for (const [alias, owners] of claims) {
    if (owners.size === 1) addresses.set(alias, [...owners][0]);
  }
  return traits;
}

function buildCastMembers(input: {
  sheets: Record<string, AnyRec>;
  relations?: Record<string, { level?: number; reason?: string }>;
  ext: AnyRec;
  playerName: string;
  hint?: string;
  continueFrom?: OffscreenScene;
  addresses: ReadonlyMap<string, string>;
  narrative?: string;
}): OffscreenCastMember[] {
  const me = clip(input.playerName, 24);
  const hint = clip(input.hint, 160);
  const canonical = (n: string) => input.addresses.get(n) || n;
  const continueCast = new Set(input.continueFrom?.cast.map(canonical) || []);
  const npcEvents = Array.isArray(input.ext?.npcEvents) ? input.ext.npcEvents : [];

  const getPlayerMemory = (name: string): string[] => {
    const mem: string[] = [];
    if (me) {
      for (const e of npcEvents.slice(-50).reverse()) {
        if (!e || ["reaction", "autonomy", "panel"].includes(String(e.kind || ""))) continue;
        if (e.weight === "minor") continue;
        const who = Array.isArray(e.who) ? e.who.map((w: unknown) => canonical(clip(w, 24))) : [];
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
    if (input.addresses.has(name) || isMalformedAddress(name) || /^(是|替|给|把|那|这|问|叫|向|对)姑娘$/.test(name)) continue;
    if (GENERIC_ROLE_RE.test(name)) continue;
    if (!sh || typeof sh !== "object" || Array.isArray(sh)) continue;
    if (sh.isPlayer || sh.isTownNpc || ["town-resident", "town-night"].includes(String(sh.origin || ""))) continue;
    if (sh.dead === true || sh.alive === false || sh.relationState?.dead === true) continue;

    const aliases = Array.from(input.addresses).filter(([, owner]) => owner === name).map(([a]) => a);
    const gender = normalizeGender(sh.gender);
    const role = clip([sh.title, sh.role].filter(x => x && x !== "无").join(" · "), 40);
    const faction = clip(sh.faction, 24);
    const personality = describePersonality(sh.personality);
    const speech = clip(sh.speech || (typeof sh.voice === "string" ? sh.voice : ""), 80);
    const background = clip([sh.background, sh.notes].filter(Boolean).join("；"), 140);
    const location = clip(sh.status?.location || sh.location || sh.place, 24);
    const playerMemory = getPlayerMemory(name);

    const blob = `${role} ${sh.role || ""} ${faction} ${background}`;
    let score = 0;
    if (continueCast.has(name)) score += 100;
    if ([name, ...aliases].some(n => hint.includes(n))) score += 200;
    if ([name, ...aliases].some(n => input.narrative?.includes(n))) score += 12;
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
        ...(aliases.length ? { aliases } : {}),
        ...(gender ? { gender } : {}),
        ...(sh.relationNote ? { relationNote: clip(sh.relationNote, 80) } : {}),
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
  proseStyle?: GameProseStyle;
  npcMemories?: unknown;
  round: number;
  event?: string;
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
  const hint = clip(input.hint || input.continueFrom?.hint, 160);
  const focus: OffscreenFocus = input.continueFrom?.focus || input.focus || "auto";
  const addresses = characterAddresses(input.sheets || {}, input.narrative);
  const profiles = backstageProfiles(input.npcMemories, input.sheets || {}, addresses);
  const canonical = (name: string) => addresses.get(name) || name;
  const candidates = buildCastMembers({
    sheets: input.sheets || {},
    relations: input.relations,
    ext: input.ext || {},
    playerName: input.playerName,
    hint,
    continueFrom: input.continueFrom,
    addresses,
    narrative: input.narrative,
  });
  if (!candidates.length) return null;
  // 明确点名独角戏，心里提到别人或模仿对方的说话口吻，都不等于邀请对方到场。
  const solo = candidates.filter(c => [c.name, ...(c.aliases || [])].some(name =>
    ["独处", "的独白", "的独角戏"].some(suffix => hint.includes(name + suffix)) ||
    ["只写", "只看", "跟着", "只跟"].some(prefix =>
      hint.includes(prefix + name + "一个人") || hint.includes(prefix + name + "独自"))));
  const cast = solo.length === 1 ? solo : candidates;
  const mentioned = cast.filter(c => [c.name, ...(c.aliases || [])].some(n => hint.includes(n)));
  const prior = new Set(input.continueFrom?.cast.map(canonical) || []);
  const featured = (mentioned.length ? mentioned : cast.filter(c => prior.has(c.name))).map(c => c.name);
  if (prior.size && !cast.some(c => prior.has(c.name))) return null;

  // 原话要取到被点名的人。长正文不能只截第一轮的前半页。
  const prose = input.narrative || "";
  const anchors = mentioned.flatMap(c => [c.name, ...(c.aliases || [])]);
  const at = Math.max(-1, ...anchors.map(n => prose.lastIndexOf(n)));
  const excerpt = at >= 0 && at < prose.length - 1450
    ? prose.slice(Math.max(0, at - 260), at + 480) + "\n…\n" + prose.slice(-720)
    : prose.slice(-1500);

  const political = /暗谋|密谋|暗杀|争权|夺位|追查|阴谋|战报|战绩|战局|战后|决斗|大战|战场|复仇|刺杀/.test(hint);
  const worldRumors = political || (!hint && focus === "world") ? collectWorldRumors(input.ext || {}) : [];
  const recentDeeds = political && focus !== "world" ? await collectRecentDeeds(input.sagaId) : [];
  const activePlots = normalizePlots(political ? input.ext?.plots : [])
    .filter((p) => p.status !== "done" && p.status !== "abandoned")
    .slice(-5)
    .map((p) => `${p.owner}${p.allies.length ? `（同伙：${p.allies.join("、")}）` : ""} → ${p.target}：「${p.goal}」（进度 ${p.progress}%）`);

  const existingScenes: OffscreenScene[] = normalizeOffscreenScenes(input.ext?.offscreenScenes);
  const recent = existingScenes.slice(-5);

  // 点名独处时只带本人旧事，避免旁观人物的私念串入他的视角。
  for (const member of cast) {
    if (featured.length && !featured.includes(member.name)) continue;
    const privateTrait = profiles.get(member.name);
    if (privateTrait && (focus !== "world" || !input.playerName || !privateTrait.includes(input.playerName))) {
      member.privateTemperament = privateTrait;
    }
    const memories = personalRecall(existingScenes, member.name, addresses);
    if (memories.length && (focus !== "world" || !input.playerName || !memories.some(m => m.includes(input.playerName)))) {
      member.privateRecall = memories;
    }
  }

  const pr = buildOffscreenScenePrompt({
    proseStyle: input.proseStyle,
    round: Math.max(1, input.round),
    timeLabel: input.timeLabel,
    place: input.place,
    narrative: excerpt,
    featured,
    event: input.event,
    identity: addressGuide(new Map([...addresses].filter(([, owner]) =>
      cast.some(c => c.name === owner) || (focus !== "world" && owner === input.playerName)))),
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
    model: input.llmConfig?.writerModel,
    temperature: 0.88,
    maxTokens: 2800,
  });

  const parsed = parseOffscreenSceneAnswer(raw, {
    round: Math.max(1, input.round),
    allowedNames: cast.map((c) => c.name),
    sessionId: input.sessionId,
    addresses,
    featured,
    continuing: !!input.continueFrom,
    playerName: input.playerName,
    seed: `${input.sessionId}|${Date.now()}`,
    focus,
    hint,
    seq: input.continueFrom?.seq ?? input.seq,
  });
  if (!parsed) return null;
  if (prior.size && !parsed.cast.some(name => prior.has(name))) return null;
  if (!political && parsed.medium !== "暗线" && parsed.medium !== "暗会") delete parsed.plot;

  // 续写模式：无缝拼入原幕，保留原 id 与编号 seq
  if (input.continueFrom) {
    const baseBody = input.continueFrom.body || turnsToBody(input.continueFrom.turns);
    const addBody = parsed.body || turnsToBody(parsed.turns);
    const mergedBody = [baseBody.trim(), addBody.trim()].filter(Boolean).join("\n\n");
    if (mergedBody.length > 60000 || baseBody.trim().endsWith(addBody.trim())) return null;
    const mergedCast = Array.from(new Set([...prior, ...parsed.cast])).slice(0, 8);
    return {
      ...input.continueFrom,
      cast: mergedCast,
      memories: [...(input.continueFrom.memories || []), ...(parsed.memories || [])].slice(-24),
      sound: parsed.sound,
      medium: parsed.medium || input.continueFrom.medium,
      body: mergedBody,
      turns: [],
      outcome: parsed.outcome || input.continueFrom.outcome,
      ...(parsed.plot ? { plot: parsed.plot } : {}),
    };
  }

  return parsed;
}
