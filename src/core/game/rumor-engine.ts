/**
 * rumor-engine.ts —— 世界舆论、传闻自运行与「游说官府联手造势」引擎（纯函数、零 IO、零 LLM 依赖）
 *
 * 两类来源共用同一套传播账：
 *   1. 行为回响（crime_echo）：蒙面偷窃 / 采花 / 留字条做多了，自动发酵「采花大盗」「蒙面夜贼」传闻；
 *      未露馅前 linkedToPlayer === false，坊间绝不把玩家真名和名号绑在一起；
 *   2. 主动造势（player_campaign / official_notice）：在街巷私下散播，或游说官府盖印联手宣讲
 *      （例如「炸天帮即将毁灭世界」），真的有热度与可信度后，NPC 会按性格与身份真的相信、囤货或奔走相告。
 */

export type RumorKind = "infamy" | "campaign" | "scandal";
export type RumorReach = "whisper" | "street" | "district" | "citywide";
export type NpcRumorStance = "believes" | "skeptical" | "dismisses";

export interface NpcRumorReaction {
  name: string;
  stance: NpcRumorStance;
  reason: string;
  chatter: string;
  day: number;
}

export interface RumorTopic {
  id: string;
  kind: RumorKind;
  headline: string;
  detail: string;
  personaTag?: string;
  linkedToPlayer: boolean;
  origin: "crime_echo" | "player_campaign" | "official_notice" | "npc_gossip";
  endorsedBy: string[];
  heat: number;
  credibility: number;
  reach: RumorReach;
  incidents: number;
  believers: Record<string, NpcRumorReaction>;
  worldEffects: string[];
  createdDay: number;
  lastSpreadDay: number;
  active: boolean;
}

export interface RumorMillState {
  version: 1;
  topics: RumorTopic[];
  lastTickDay: number;
  recentChatter: string[];
}

export const REACH_LABEL: Record<RumorReach, string> = {
  whisper: "零星私语",
  street: "街巷议论",
  district: "坊市热议",
  citywide: "全城皆知",
};

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const clean = (v: unknown, max = 160) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function reachOf(heat: number, incidents: number, endorsed: boolean): RumorReach {
  if (heat >= 75 || (endorsed && heat >= 60) || incidents >= 5) return "citywide";
  if (heat >= 48 || incidents >= 3 || (endorsed && heat >= 32)) return "district";
  if (heat >= 24 || incidents >= 2) return "street";
  return "whisper";
}

function effectsFor(topic: { kind: RumorKind; headline: string; personaTag?: string; reach: RumorReach; endorsedBy: string[] }): string[] {
  const out: string[] = [];
  const text = `${topic.headline} ${topic.personaTag || ""}`;
  if (/采花|淫贼|夜贼|盗|偷|潜/.test(text)) {
    if (topic.reach === "street") out.push("夜锁戒备+1");
    if (topic.reach === "district" || topic.reach === "citywide") {
      out.push("夜锁戒备+2", "巡夜盘查加严", "住户入夜早早闩门");
    }
    if (/采花/.test(text) && topic.reach !== "whisper") out.push("闺阁闭户防夜扰");
  }
  if (/毁灭|末日|屠|灾|灭世|邪教|炸天/.test(text)) {
    if (topic.reach === "district" || topic.reach === "citywide") {
      out.push("街坊囤粮备药", "商铺提防动荡");
    } else if (topic.reach === "street") {
      out.push("茶摊议论灾异");
    }
  }
  if (topic.endorsedBy.length) out.push(`已获${topic.endorsedBy[0]}背书张贴`);
  return Array.from(new Set(out)).slice(0, 4);
}

export function emptyRumorMill(): RumorMillState {
  return { version: 1, topics: [], lastTickDay: 0, recentChatter: [] };
}

export function normalizeRumorMill(raw: unknown): RumorMillState {
  const base = emptyRumorMill();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const o = raw as Record<string, any>;
  const topics: RumorTopic[] = Array.isArray(o.topics)
    ? o.topics
        .slice(-16)
        .filter((t: any) => t && typeof t === "object" && clean(t.headline, 80))
        .map((t: any, i: number): RumorTopic => {
          const believers: Record<string, NpcRumorReaction> = {};
          if (t.believers && typeof t.believers === "object") {
            for (const [k, v] of Object.entries(t.believers as Record<string, any>).slice(0, 24)) {
              const name = clean(k, 24);
              if (!name || !v || typeof v !== "object") continue;
              const stance: NpcRumorStance =
                v.stance === "believes" || v.stance === "skeptical" || v.stance === "dismisses" ? v.stance : "skeptical";
              believers[name] = {
                name,
                stance,
                reason: clean(v.reason, 80),
                chatter: clean(v.chatter, 140),
                day: clamp(Number(v.day) || 1, 1, 999999),
              };
            }
          }
          const endorsedBy: string[] = Array.isArray(t.endorsedBy)
            ? Array.from(new Set<string>(t.endorsedBy.map((x: any) => clean(x, 24)).filter(Boolean))).slice(0, 8)
            : [];
          const heat = clamp(Number(t.heat) || 10, 0, 100);
          const incidents = Math.max(1, clamp(Number(t.incidents) || 1, 1, 999));
          const reach: RumorReach =
            t.reach === "whisper" || t.reach === "street" || t.reach === "district" || t.reach === "citywide"
              ? t.reach
              : reachOf(heat, incidents, endorsedBy.length > 0);
          return {
            id: clean(t.id, 40) || `rm_${i + 1}`,
            kind: t.kind === "infamy" || t.kind === "campaign" || t.kind === "scandal" ? t.kind : "scandal",
            headline: clean(t.headline, 80),
            detail: clean(t.detail, 220),
            ...(clean(t.personaTag, 24) ? { personaTag: clean(t.personaTag, 24) } : {}),
            linkedToPlayer: Boolean(t.linkedToPlayer),
            origin:
              t.origin === "crime_echo" || t.origin === "player_campaign" || t.origin === "official_notice" || t.origin === "npc_gossip"
                ? t.origin
                : "npc_gossip",
            endorsedBy,
            heat,
            credibility: clamp(Number(t.credibility) || 20, 0, 100),
            reach,
            incidents,
            believers,
            worldEffects: Array.isArray(t.worldEffects)
              ? t.worldEffects.map((x: any) => clean(x, 40)).filter(Boolean).slice(0, 6)
              : [],
            createdDay: Math.max(1, clamp(Number(t.createdDay) || 1, 1, 999999)),
            lastSpreadDay: Math.max(1, clamp(Number(t.lastSpreadDay) || 1, 1, 999999)),
            active: t.active !== false,
          };
        })
    : [];
  const recentChatter = Array.isArray(o.recentChatter)
    ? o.recentChatter.map((x: any) => clean(x, 160)).filter(Boolean).slice(-8)
    : [];
  return {
    version: 1,
    topics,
    lastTickDay: Math.max(0, clamp(Number(o.lastTickDay) || 0, 0, 999999)),
    recentChatter,
  };
}

function upsertTopic(
  mill: RumorMillState,
  input: {
    matchTag?: string;
    headline: string;
    detail: string;
    kind: RumorKind;
    origin: RumorTopic["origin"];
    linkedToPlayer: boolean;
    heatGain: number;
    credGain: number;
    endorsedBy?: string[];
    day: number;
    inc?: number;
  },
): { mill: RumorMillState; topic: RumorTopic; created: boolean } {
  const base = normalizeRumorMill(mill);
  const tag = clean(input.matchTag, 24);
  const headline = clean(input.headline, 80);
  const idx = base.topics.findIndex(
    (t) => {
      // 同标题的案件可能来自不同蒙面人，不能串用另一个名号的指认结果。
      if (t.origin === "crime_echo" || input.origin === "crime_echo") return !!tag && t.personaTag === tag;
      return (!!tag && t.personaTag === tag) || t.headline === headline;
    },
  );
  if (idx >= 0) {
    const prev = base.topics[idx];
    const incidents = prev.incidents + (input.inc ?? 1);
    const heat = clamp(prev.heat + input.heatGain, 0, 100);
    const credibility = clamp(prev.credibility + input.credGain, 0, 100);
    const endorsedBy = Array.from(new Set([...prev.endorsedBy, ...(input.endorsedBy || [])])).slice(0, 8);
    const reach = reachOf(heat, incidents, endorsedBy.length > 0);
    const nextTopic: RumorTopic = {
      ...prev,
      headline: input.headline.length >= prev.headline.length ? headline : prev.headline,
      detail: clean(input.detail || prev.detail, 220),
      linkedToPlayer: prev.linkedToPlayer || input.linkedToPlayer,
      endorsedBy,
      heat,
      credibility,
      reach,
      incidents,
      lastSpreadDay: Math.max(prev.lastSpreadDay, input.day),
      active: true,
      worldEffects: effectsFor({ kind: prev.kind, headline, personaTag: prev.personaTag || tag, reach, endorsedBy }),
    };
    const topics = [...base.topics];
    topics[idx] = nextTopic;
    return { mill: { ...base, topics }, topic: nextTopic, created: false };
  }
  const endorsedBy = Array.from(new Set((input.endorsedBy || []).filter(Boolean))).slice(0, 8);
  const incidents = input.inc ?? 1;
  const heat = clamp(input.heatGain, 5, 100);
  const reach = reachOf(heat, incidents, endorsedBy.length > 0);
  const topic: RumorTopic = {
    id: `rm_${input.day}_${(hashStr(headline + (tag || "")) % 9999).toString(36)}`,
    kind: input.kind,
    headline,
    detail: clean(input.detail, 220),
    ...(tag ? { personaTag: tag } : {}),
    linkedToPlayer: input.linkedToPlayer,
    origin: input.origin,
    endorsedBy,
    heat,
    credibility: clamp(input.credGain, 5, 100),
    reach,
    incidents,
    believers: {},
    worldEffects: effectsFor({ kind: input.kind, headline, personaTag: tag, reach, endorsedBy }),
    createdDay: Math.max(1, input.day),
    lastSpreadDay: Math.max(1, input.day),
    active: true,
  };
  const topics = [...base.topics, topic].slice(-16);
  return { mill: { ...base, topics }, topic, created: true };
}

/** 犯罪行为回响：蒙面作案只累积神秘名号热度，不绑玩家真名 */
export function recordCrimeRumor(
  mill: RumorMillState | undefined,
  input: {
    alias: string;
    crimeLabel: string;
    place: string;
    detail: string;
    linkedToPlayer: boolean;
    day: number;
    heatGain?: number;
    extraTag?: string;
  },
): { mill: RumorMillState; topic: RumorTopic } {
  const alias = clean(input.alias, 24) || "蒙面夜贼";
  const headline = /采花/.test(alias) ? `城中现「${alias}」，夜扰闺阁` : `坊间流传「${alias}」${input.crimeLabel}`;
  const res = upsertTopic(mill || emptyRumorMill(), {
    matchTag: input.extraTag || alias,
    headline,
    detail: `${input.place}：${input.detail}`,
    kind: "infamy",
    origin: "crime_echo",
    linkedToPlayer: input.linkedToPlayer,
    heatGain: input.heatGain ?? 18,
    credGain: 14,
    day: input.day,
  });
  const chatter = `【${REACH_LABEL[res.topic.reach]}】茶客窃窃私语：「听说${alias}又在${input.place}现身了，晚上可得把门窗插紧。」`;
  return {
    mill: { ...res.mill, recentChatter: [...res.mill.recentChatter, chatter].slice(-8) },
    topic: res.topic,
  };
}

/** 当玩家身份败露/被扯下面具时，将对应名号传闻与玩家真名绑定 */
export function exposeRumorAlias(
  mill: RumorMillState | undefined,
  alias: string,
  playerName: string,
  day: number,
): RumorMillState {
  const base = normalizeRumorMill(mill);
  const tag = clean(alias, 24);
  if (!tag) return base;
  let changed = false;
  const topics = base.topics.map((t) => {
    if (t.personaTag !== tag) return t;
    changed = true;
    const heat = clamp(t.heat + 22, 0, 100);
    const credibility = clamp(t.credibility + 20, 0, 100);
    const reach = reachOf(heat, t.incidents + 1, t.endorsedBy.length > 0);
    return {
      ...t,
      linkedToPlayer: true,
      heat,
      credibility,
      reach,
      lastSpreadDay: Math.max(t.lastSpreadDay, day),
      detail: `${t.detail}（已坐实此名号正是${playerName}）`.slice(0, 220),
      worldEffects: effectsFor({ kind: t.kind, headline: t.headline, personaTag: t.personaTag, reach, endorsedBy: t.endorsedBy }),
    };
  });
  if (!changed) return base;
  return {
    ...base,
    topics,
    recentChatter: [...base.recentChatter, `【轰动】原来坊间传得沸沸扬扬的「${tag}」，竟然就是${playerName}！`].slice(-8),
  };
}

/** 玩家私下在街巷/茶摊散播消息（初始可信度低，需多次发酵或官府背书） */
export function spreadStreetRumor(
  mill: RumorMillState | undefined,
  input: { headline: string; detail: string; personaTag?: string; place: string; day: number; heatGain?: number },
): { mill: RumorMillState; topic: RumorTopic; note: string } {
  const res = upsertTopic(mill || emptyRumorMill(), {
    matchTag: input.personaTag || input.headline.slice(0, 12),
    headline: input.headline,
    detail: input.detail || `${input.place}流传开来的消息。`,
    kind: "campaign",
    origin: "player_campaign",
    linkedToPlayer: false,
    heatGain: input.heatGain ?? 16,
    credGain: 10,
    day: input.day,
  });
  const note = `你在${input.place}放出了风声「${res.topic.headline}」· 热度 ${res.topic.heat} · 可信 ${res.topic.credibility}（${REACH_LABEL[res.topic.reach]}）。`;
  const chatter = `【${REACH_LABEL[res.topic.reach]}】${input.place}有人起头议论：「${res.topic.headline}」`;
  return { mill: { ...res.mill, recentChatter: [...res.mill.recentChatter, chatter].slice(-8) }, topic: res.topic, note };
}

/** 游说官府联手宣讲（如说服卫所共传「炸天帮即将毁灭世界」） */
export function persuadeOfficialCampaign(
  mill: RumorMillState | undefined,
  input: {
    headline: string;
    detail: string;
    personaTag?: string;
    officialName: string;
    officialPost: string;
    leaning: string;
    playerFame: number;
    trust: number;
    hasEvidence: boolean;
    bribe: number;
    die: number;
    day: number;
    me: string;
  },
): {
  mill: RumorMillState;
  ok: boolean;
  suspicion: boolean;
  dc: number;
  total: number;
  bonus: number;
  note: string;
  topic?: RumorTopic;
} {
  const base = normalizeRumorMill(mill);
  const leaning = input.leaning || "evidence";
  const dcBase = leaning === "strict" ? 15 : leaning === "evidence" ? 16 : leaning === "lenient" ? 13 : 14;
  const evCut = input.hasEvidence ? (leaning === "evidence" ? 5 : 3) : 0;
  const dc = Math.max(8, dcBase - evCut);
  const bribeBonus = leaning === "greedy" ? Math.min(6, Math.floor(input.bribe / 15)) : Math.min(3, Math.floor(input.bribe / 25));
  const bonus = Math.floor(Math.max(0, input.playerFame) / 20) + Math.floor(Math.max(0, input.trust) / 20) + (input.hasEvidence ? 4 : 0) + bribeBonus;
  const die = clamp(input.die, 1, 20);
  const total = die + bonus;
  const ok = die !== 1 && (die === 20 || total >= dc);
  const suspicion = !ok && !input.hasEvidence && die <= 5;

  if (!ok) {
    const why =
      leaning === "strict"
        ? `${input.officialName}沉下脸：「官府告示岂是儿戏？拿不出铁证，休要动摇人心！」`
        : leaning === "evidence"
          ? `${input.officialName}摇头：「据证慎刑，无凭无据之言本官绝不盖印。」`
          : leaning === "greedy"
            ? `${input.officialName}弹了弹茶盖：「这点心意，还不够替你扛上官的责问呢。」`
            : `${input.officialName}叹气：「兹事体大，眼下风声不稳，暂且不敢妄张榜文。」`;
    const note = `骰点 ${die} ＋ 加成 ${bonus} ＝ ${total} / 难度 ${dc} · 游说失败。${why}${suspicion ? "（卫所暗记了一笔怀疑你妖言惑众。）" : ""}`;
    return { mill: base, ok: false, suspicion, dc, total, bonus, note };
  }

  const res = upsertTopic(base, {
    matchTag: input.personaTag || input.headline.slice(0, 12),
    headline: input.headline,
    detail: input.detail || `巡守卫所与${input.me}联手贴榜示警。`,
    kind: "campaign",
    origin: "official_notice",
    linkedToPlayer: false,
    heatGain: 32,
    credGain: 35,
    endorsedBy: ["巡守卫所", input.officialName],
    day: input.day,
  });
  const note = `骰点 ${die} ＋ 加成 ${bonus} ＝ ${total} / 难度 ${dc} · 游说成功！${input.officialName}盖印准贴告示，与你联手传开「${res.topic.headline}」· 可信度升至 ${res.topic.credibility}，热度 ${res.topic.heat}（${REACH_LABEL[res.topic.reach]}）。`;
  const chatter = `【官府背书】街口告示刚贴出，「${res.topic.headline}」已盖上巡守卫所大印，行人驻足议论纷纷！`;
  return {
    mill: { ...res.mill, recentChatter: [...res.mill.recentChatter, chatter].slice(-8) },
    ok: true,
    suspicion: false,
    dc,
    total,
    bonus,
    note,
    topic: res.topic,
  };
}

/** 传闻自运行：按天数推进热度，并计算城中在世 NPC 的相信/怀疑/嗤笑立场与具体谈资 */
export function tickRumorMill(
  mill: RumorMillState | undefined,
  input: { day: number; sheets: Record<string, any>; me: string; maxNpcEval?: number },
): RumorMillState {
  const base = normalizeRumorMill(mill);
  if (!base.topics.length) return { ...base, lastTickDay: Math.max(base.lastTickDay, input.day) };
  const day = Math.max(1, input.day);
  const deltaDays = base.lastTickDay > 0 ? Math.max(0, day - base.lastTickDay) : 0;
  const maxNpc = input.maxNpcEval ?? 16;
  const npcs = Object.entries(input.sheets || {})
    .filter(([name, s]) => name && name !== input.me && s && !s.dead && s.alive !== false && !s.relationState?.dead)
    .slice(0, maxNpc);
  const chatterPool: string[] = [];

  const topics = base.topics.map((t) => {
    if (!t.active) return t;
    let heat = t.heat;
    let credibility = t.credibility;
    if (deltaDays > 0) {
      if (t.endorsedBy.length > 0 || t.heat >= 50) {
        heat = clamp(heat + Math.min(12, deltaDays * 4), 0, 100);
        if (t.endorsedBy.length) credibility = clamp(credibility + Math.min(6, deltaDays * 2), 0, 100);
      } else {
        heat = clamp(heat - Math.min(18, deltaDays * 3), 0, 100);
      }
    }
    const reach = reachOf(heat, t.incidents, t.endorsedBy.length > 0);
    const believers: Record<string, NpcRumorReaction> = { ...t.believers };
    const shouldEval = heat >= 18 || t.endorsedBy.length > 0;
    if (shouldEval) {
      for (const [name, s] of npcs) {
        const persona = `${s.title || ""} ${s.role || ""} ${s.personality || ""} ${s.bio || s.background || ""}`;
        let score = credibility * 0.65 + (t.endorsedBy.length ? 22 : 0) + (reach === "citywide" ? 15 : reach === "district" ? 8 : 0);
        let traitReason = "听风就是雨";
        if (/胆小|老实|妇|农|书生|百姓|小吏|学徒/.test(persona)) { score += 16; traitReason = "生性谨慎，宁可信其有"; }
        if (/掌柜|商|账房|药|医/.test(persona)) { score += 6; traitReason = "担心生计受波及"; }
        if (/冷峻|多思|严苛|谨慎|捕头|推官|幕友|老谋/.test(persona)) { score -= 18; traitReason = "习惯先看实证"; }
        const jitter = ((hashStr(name + t.id) % 21) - 10);
        const total = score + jitter;
        let stance: NpcRumorStance = "skeptical";
        let chatter = "";
        if (total >= 62) {
          stance = "believes";
          if (/毁灭|末日|炸天|灾|邪教/.test(t.headline)) {
            chatter = `${name}压低嗓音道：「连${t.endorsedBy[0] || "街头巷尾"}都在传${t.headline}，我得先囤些米药！」`;
          } else if (/采花|夜贼|盗/.test(t.headline)) {
            chatter = `${name}一脸警惕：「最近夜里可得把门窗钉死，据说${t.personaTag || "那贼人"}神出鬼没！」`;
          } else {
            chatter = `${name}深信不疑：「${t.headline}——我看多半是真的，早做打算吧。」`;
          }
        } else if (total >= 36) {
          stance = "skeptical";
          chatter = `${name}半信半疑：「听说${t.headline}，不知谁放的风声，先观望几日。」`;
        } else {
          stance = "dismisses";
          chatter = `${name}嗤笑一声：「${t.headline}？我看多半是有人装神弄鬼！」`;
        }
        believers[name] = { name, stance, reason: traitReason, chatter, day };
        if (stance === "believes" && chatterPool.length < 6) chatterPool.push(chatter);
      }
    }
    return {
      ...t,
      heat,
      credibility,
      reach,
      believers,
      active: heat > 0 || t.endorsedBy.length > 0,
      worldEffects: effectsFor({ kind: t.kind, headline: t.headline, personaTag: t.personaTag, reach, endorsedBy: t.endorsedBy }),
    };
  });

  const recentChatter = chatterPool.length
    ? [...base.recentChatter, ...chatterPool].slice(-8)
    : base.recentChatter;

  return { ...base, topics, lastTickDay: Math.max(base.lastTickDay, day), recentChatter };
}

/** 城中夜贼 / 采花传闻抬高夜间门锁警觉 DC */
export function nightAlertBonusFromRumors(mill: RumorMillState | undefined): number {
  const base = normalizeRumorMill(mill);
  let bonus = 0;
  for (const t of base.topics) {
    if (!t.active) continue;
    if (!/采花|淫贼|夜贼|潜|盗|偷/.test(`${t.headline} ${t.personaTag || ""}`)) continue;
    if (t.reach === "district" || t.reach === "citywide") bonus = Math.max(bonus, 2);
    else if (t.reach === "street") bonus = Math.max(bonus, 1);
  }
  return bonus;
}

/** 生成主线正文与城镇推演共用的精炼舆论看板（严格不泄密未坐实的玩家真名） */
export function buildRumorBoard(mill: RumorMillState | undefined, presentNames: string[] = []): string {
  const base = normalizeRumorMill(mill);
  const hot = base.topics.filter((t) => t.active && t.heat >= 15).sort((a, b) => b.heat - a.heat).slice(0, 4);
  if (!hot.length) return "";
  const lines = hot.map((t) => {
    const reactions = Object.values(t.believers);
    const believeCount = reactions.filter((r) => r.stance === "believes").length;
    const here = presentNames
      .map((n) => t.believers[n])
      .filter(Boolean)
      .slice(0, 3)
      .map((r) => `${r.name}(${r.stance === "believes" ? "深信" : r.stance === "skeptical" ? "半信半疑" : "不信"})`)
      .join("、");
    const auth = t.endorsedBy.length ? `｜${t.endorsedBy.join("/")}背书` : "";
    const identity = t.linkedToPlayer ? "｜坊间已坐实就是主角" : "｜坊间尚不知与主角有关，禁止无据直接认定主角";
    return `- 「${t.headline}」[${REACH_LABEL[t.reach]} · 热度${t.heat}/可信${t.credibility}${auth}]${believeCount ? ` · 已知 ${believeCount} 人相信` : ""}${here ? ` · 在场态度：${here}` : ""}${identity}`;
  });
  return `【城中舆论与传闻（NPC 有自己的谈资与立场）】\n${lines.join("\n")}`;
}
