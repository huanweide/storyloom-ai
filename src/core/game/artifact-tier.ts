import { parseRealm } from "./combat";

/* ═══ 平滑曲线（2026-12-31 第三批用户令）：品级不再是跳档，每一分都有意义 ═══ */

/** 品级区间内线性插值：紫品下沿 1.55 → 逼近上沿时平滑趋向极品 1.85。
    score 未知（显式标注）时取该档中值 mult——标「紫品」= 紫品中段实力。
    融合专属档（exclusive）是插值天花板：传说功法评分再高也只在本档内插，
    不会平滑摸到史诗的 ×4.0（第六批盲审 F2）。 */
export function tierMultSmooth(tier: ArtifactTier, score?: number | null): number {
  if (!Number.isFinite(score as number)) return tier.mult;
  const s = score as number;
  const pos = Math.max(0, Math.min(1, (s - tier.scoreMin) / Math.max(1, tier.scoreMax - tier.scoreMin)));
  const idx = ARTIFACT_TIERS.indexOf(tier);
  const next = ARTIFACT_TIERS[idx + 1];
  if (!next || next.exclusive) return tier.mult;      // 传说封顶：exclusive 档不作插值目标
  return Math.round((tier.mult + (next.mult - tier.mult) * pos) * 100) / 100;
}

/* ═══ 功法升级（炉火纯青 → 品级晋升）═══
   熟练度满级（xp ≥ need+5，即 stageOf 的「炉火纯青」）后功法可进阶：
   品级 +1 档写回 arts[].tier；名字演变走表（小李飞刀 → 大李飞刀），表外名字不变只升档。
   纯函数：不改卡，返回 patch 让调用方落账——升不升、何时升由玩法层决定。 */
export const EVOLVE_NAME: Record<string, string> = {
  "小李飞刀": "大李飞刀",
  "一阳指": "十阳指",
  "回浪剑": "怒浪回澜剑",
  "飞花剑谱": "飞花乱影谱",
  "断念拳": "断念崩心拳",
  "雨隙指": "雨隙贯虹指",
  "缺页掌": "缺页残卷掌",
  "飞镖": "燕回三绝镖",
};

export interface ArtEvolution {
  from: string;
  to: string;
  tierFrom: string;
  tierTo: string;
  /** true = 名字随品级演变（表内命中）；false = 只升档不改名 */
  renamed: boolean;
  /** 落账 patch：写回 powerPanel.arts[] 的对应条目 */
  patch: { tier: string; name: string };
}

export function evolveArt(
  name: string,
  card: Record<string, any> | undefined | null,
): ArtEvolution | null {
  const arts = card?.powerPanel?.arts;
  if (!Array.isArray(arts)) return null;
  const hit = arts.find((a: any) => a && String(a?.name || "").trim() === name);
  if (!hit) return null;
  // 满级判定优先看 lesson 的 xp（连续），回落看 mastery 文案（离散）
  const lesson = Array.isArray(card?.study?.lessons)
    ? (card.study.lessons as Array<{ name?: string; xp?: number; need?: number }>).find(
        (l) => l && String(l.name || "").trim() === name)
    : undefined;
  const lessonXp = lesson && Number.isSafeInteger(lesson.xp) ? (lesson.xp as number) : null;
  const lessonNeed = lesson && Number.isSafeInteger(lesson.need) ? (lesson.need as number) : null;
  const mastered = lessonXp != null && lessonNeed != null
    ? lessonXp >= lessonNeed + 5
    : /化境|炉火纯青/.test(String(hit.mastery || ""));
  if (!mastered) return null;
  // 深度感悟门（第六批用户令三条件；盲审 F4 接线）：满级只是基础——
  // 品阶晋升还需 修为达标 或 身怀机缘（实战胜场由调用方统计，这里只判可自动判的两条）。
  // 化境/炉火纯青的离散老卡（无 lesson）豁免——兼容旧数据。
  if (lessonXp != null) {
    const gate = insightGate(name, card, {
      realm: card?.realm || card?.cultivation || card?.level,
      fortuneItems: Array.isArray(card?.statusList) ? card.statusList.map(String) : [],
    });
    if (!gate.ok) return null;
  }
  const base = { force: 6 };
  const current = artTierOf(name, card, base);
  const idx = ARTIFACT_TIERS.indexOf(current);
  const next = ARTIFACT_TIERS[idx + 1];
  // 普通晋升不进融合专属档（第六批盲审 F1）：史诗/永恒只有功法融合与天大机缘可达——
  // 传说功法满级后停在传说，想再往上就去融合或等机缘。
  if (!next || next.exclusive) return null;
  const to = EVOLVE_NAME[name] || name;
  return {
    from: name,
    to,
    tierFrom: current.label,
    tierTo: next.label,
    renamed: to !== name,
    patch: { tier: next.key, name: to },
  };
}

/* ═══ 效果不一定（同一功法，每一手都不同）═══
   确定性浮动：hashSeed(功法名+回合种子) → mulberry32 → 0.75-1.30。
   纯函数零随机源——同一局同一拍永远同一结果（可回放、可测试）。
   三档人话：≥1.15 超常发挥 / ≤0.85 失手 / 其余平平。 */
function hashStr(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface ArtVariance {
  mul: number;
  mood: "超常发挥" | "平平无奇" | "偶有失手";
}

export function artVariance(artName: string, roundSeed: number): ArtVariance {
  const s = (hashStr(String(artName || "")) ^ (roundSeed + 0x9e3779b1)) >>> 0;
  const v = Math.imul(s ^ (s >>> 15), s | 1) >>> 0;
  // JS 的 ^ 返回有符号 int32——最高位为 1 时会变负数穿透下界，必须 >>> 0 归一
  const r = ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  const mul = Math.round((0.75 + r * 0.55) * 100) / 100;
  return {
    mul,
    mood: mul >= 1.15 ? "超常发挥" : mul <= 0.85 ? "偶有失手" : "平平无奇",
  };
}

/**
 * artifact-tier.ts —— 功法/装备品级体系（2026-12-31 用户令）
 *
 * 根因：effectOf 的功法效果只有 namedEffects 手写表 + 名字正则推断，
 * 同系功法数值全同，唯一差异是熟练度 force +2~6——「菜逼技能怎么升也没用」。
 * 本模块给功法与装备建立统一的品级轴（参考轮回乐园装备品级，用户给定资料）：
 *
 *   凡品 → 良品 → 上品 → 珍品 → 极品 → 灵品 → 金品 → 传说
 *   (白)   (绿)   (蓝)   (紫)  (暗紫) (淡金)  (金)
 *
 * 封顶传说（色彩更金、glow 4 夺目）；不朽/史诗/圣灵/起源/永恒**不做**——
 * 那是灯塔满级后「功法进化」玩法的上升空间（小李飞刀 → 大李飞刀），本次留位不留实现。
 *
 * 数值纪律：
 *   - 显式标注优先：powerPanel.arts[].tier（功法）/ item.tier（装备），作者说了算；
 *   - 显式没有 → 按效果评分推断（force/hp/qi/guard 或 atk/def/hp/speed 的加权分落区间）；
 *   - 都判不出 → 凡品（mult=1），旧数据零回归——现有卡不受任何影响。
 * 特效纪律：glow 0-4 五级（无光/微光/光晕/炫光/夺目），传说级必带金光。
 */

export interface ArtifactTier {  key: string;
  label: string;
  /** 展示色（UI 着色/战力卡标色用） */
  color: string;
  /** 评分区间（轮回乐园口径，legend 上限放宽到 600 支持溢出） */
  scoreMin: number;
  scoreMax: number;
  /** 数值倍率：force/hp/qi/guard 与装备 atk/def/hp/qi/speed 都乘它 */
  mult: number;
  /** 出场特效等级：0 无光 / 1 微光 / 2 光晕 / 3 炫光 / 4 夺目（金光） */
  glow: 0 | 1 | 2 | 3 | 4;
  legendary?: boolean;
  /** 融合专属档：常规推断/显式标注不可达，只有功法融合与天大机缘写入（2026-12-31 第六批） */
  exclusive?: boolean;
}

export const ARTIFACT_TIERS: ArtifactTier[] = [
  { key: "white",      label: "凡品", color: "#c9c5ba", scoreMin: 1,    scoreMax: 10,   mult: 1.0,  glow: 0 },
  { key: "green",      label: "良品", color: "#7bbf6a", scoreMin: 10,   scoreMax: 30,   mult: 1.15, glow: 1 },
  { key: "blue",       label: "上品", color: "#5a9edb", scoreMin: 30,   scoreMax: 70,   mult: 1.3,  glow: 1 },
  { key: "purple",     label: "珍品", color: "#a678e0", scoreMin: 70,   scoreMax: 150,  mult: 1.55, glow: 2 },
  { key: "darkpurple", label: "极品", color: "#8f5fd6", scoreMin: 150,  scoreMax: 260,  mult: 1.85, glow: 2 },
  { key: "lightgold",  label: "灵品", color: "#e0c56a", scoreMin: 260,  scoreMax: 310,  mult: 2.2,  glow: 3 },
  { key: "gold",       label: "金品", color: "#d4a938", scoreMin: 310,  scoreMax: 400,  mult: 2.6,  glow: 3 },
  { key: "legend",     label: "传说", color: "#f2c437", scoreMin: 400,  scoreMax: 600,  mult: 3.2,  glow: 4, legendary: true },
  // 融合专属档（2026-12-31 第六批用户令）：独一无二的功法突破传说——常规途径不可达
  { key: "epic",       label: "史诗", color: "#e8a13c", scoreMin: 600,  scoreMax: 1000, mult: 4.0,  glow: 4, legendary: true, exclusive: true },
  { key: "eternal",    label: "永恒", color: "#f6d578", scoreMin: 1000, scoreMax: 6000, mult: 5.0,  glow: 4, legendary: true, exclusive: true },
];

const BY_KEY = new Map(ARTIFACT_TIERS.map((t) => [t.key, t]));
const BY_LABEL = new Map(ARTIFACT_TIERS.map((t) => [t.label, t]));

/** 当前体系的品级天花板 = 传说（进化玩法做上去了再放） */
export const TIER_CAP = "legend";

/** 品级序号查档（兼容品名传入——第六批盲审 F3：tierOf("史诗") 曾回落凡品）。 */
export function tierOf(key: string): ArtifactTier {
  return BY_KEY.get(String(key || "").trim()) || parseTier(key) || ARTIFACT_TIERS[0];
}

/* ── 作者标注 → 品级（宽容解析：品名/key/颜色词都认；超高品收到传说封顶）── */
export function parseTier(raw: unknown): ArtifactTier | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const byKey = BY_KEY.get(s.toLowerCase());
  if (byKey) return byKey;
  const byLabel = BY_LABEL.get(s.replace(/级|品$/u, (m) => (m === "级" ? "" : m)) as string) ||
    ARTIFACT_TIERS.find((t) => s.includes(t.label) || s.toLowerCase().includes(t.key));
  if (byLabel) return byLabel;
  // 轮回乐园口径的高品词：一律收到传说封顶（进化玩法的空间，不丢失作者意图）
  if (/不朽|史诗|圣灵|起源|永恒|神话/.test(s)) return BY_KEY.get("legend")!;
  return null;
}

/* ── 功法评分 → 品级推断 ──
   force 为主轴（每点 5 分），hp/qi/guard 折算——与 namedEffects 手写强度对齐：
   九阳真经（36hp+48qi+3guard）≈75 分 → 珍品；无名小功法 force 6 → 30 分 → 良品。 */
export function artScoreOf(force: number, hp: number, qi: number, guard: number): number {
  return Math.round(force * 5 + hp * 0.5 + qi * 1 + guard * 3);
}

/* 推断封顶：自动归档最多到极品（暗紫）——灵品/金品/传说是作者的排面，
   必须显式标注（item.tier / powerPanel.arts[].tier）才给全量倍率。
   没有这一道闸，旧卡的普通功法会被评分误抬成传说，全局数值失控。 */
const INFER_CAP_KEY = "darkpurple";

function capInferred(t: ArtifactTier): ArtifactTier {
  return t.glow > 2 ? BY_KEY.get(INFER_CAP_KEY)! : t;
}

export function inferArtTier(force: number, hp: number, qi: number, guard: number): ArtifactTier {
  const score = artScoreOf(force, hp, qi, guard);
  const hit = ARTIFACT_TIERS.find((t) => score >= t.scoreMin && score < t.scoreMax) ||
    (score >= 600 ? BY_KEY.get("legend")! : ARTIFACT_TIERS[0]);
  return capInferred(hit);
}

/* ── 装备评分 → 品级推断（atk 主轴）── */
export function gearScoreOf(atk: number, def: number, hp: number, qi: number, speed: number): number {
  return Math.round(atk * 4 + def * 3 + hp / 2 + qi * 2 + speed * 5);
}

export function inferGearTier(atk: number, def: number, hp: number, qi: number, speed: number): ArtifactTier {
  const score = gearScoreOf(atk, def, hp, qi, speed);
  if (score < 1) return ARTIFACT_TIERS[0];
  const hit = ARTIFACT_TIERS.find((t) => score >= t.scoreMin && score < t.scoreMax) ||
    (score >= 600 ? BY_KEY.get("legend")! : ARTIFACT_TIERS[0]);
  return capInferred(hit);
}

/* ── 功法品级判定入口：显式标注 → 评分推断 ──
   powerPanel.arts[] 的条目可以是 { name, mastery, tier? }（作者标品级）。 */
export function artTierOf(name: string, card: Record<string, any> | undefined | null, base: {
  force: number; hp?: number; qi?: number; guard?: number;
}): ArtifactTier {
  const hit = card?.powerPanel?.arts && Array.isArray(card.powerPanel.arts)
    ? card.powerPanel.arts.find((a: any) => a && String(a.name || "").trim() === name)
    : null;
  const explicit = parseTier(hit?.tier);
  if (explicit) return explicit;
  return inferArtTier(base.force, base.hp || 0, base.qi || 0, base.guard || 0);
}

/* ── 装备品级判定入口：显式 item.tier → effect 评分推断 ── */
export function gearTierOf(item: Record<string, any> | undefined | null): ArtifactTier {
  const explicit = parseTier(item?.tier);
  if (explicit) return explicit;
  const e = item?.effect || {};
  return inferGearTier(
    Number(e.atk) || 0,
    Number(e.def) || 0,
    Number(e.hp) || 0,
    Number(e.qi) || 0,
    Number(e.speed) || 0,
  );
}

/** force 上限随品级放宽：凡品 18 不变（旧卡零回归），传说放到 42 */
export function tierForceCap(tier: ArtifactTier): number {
  return 18 + tier.glow * 6;
}

/* ═══ 可玩度联动三件（2026-12-31 第二批：战场/修炼/调息）═══ */

/** 修炼效率倍率：高品功法练得更快——金品功法修炼一日≈凡品两日。
    推断/显式都走这张表（品级在谁的功法上就乘谁的）；史诗/永恒融合专属档
    也在此列（第六批盲审 F3：表缺档导致融合功法修炼效率回落 1.0）。 */
export function practiceGainMul(tier: ArtifactTier): number {
  const table: Record<string, number> = {
    white: 1.0, green: 1.1, blue: 1.2, purple: 1.35,
    darkpurple: 1.5, lightgold: 1.7, gold: 1.9, legend: 2.2,
    epic: 2.5, eternal: 2.8,
  };
  return table[tier.key] ?? 1.0;
}

/** 战场伤害修正：切磋点到为止（×0.8）、地牢阴私刀刀见血（×1.15）、街头/擂台常态。
    venue 来自 BattleRecord.venue（street | spar | arena | dungeon）。 */
export function venueDamageMul(venue?: string | null): number {
  if (venue === "spar") return 0.8;
  if (venue === "dungeon") return 1.15;
  return 1.0;
}

/** 战后调息恢复率：境界战力段位越高、随身边品级功法，调息回得越多。
    基线 0.18（凡人）→ 0.5（高段位）；身边有珍品以上功法再 +10%~25%。
    返回 {rate, label}——label 写进战录/回执，人话。 */
export function restRecovery(
  realm?: string | null,
  sheet?: Record<string, any> | null,
): { rate: number; label: string } {
  const tier = parseRealm(realm);
  const rank = tier.rank ?? 1;
  let rate = 0.18 + Math.min(0.32, (rank - 1) * 0.05);
  if (tier.peak && tier.rank) rate += 0.05;   // 巅峰标记只在境界可辨识时可信
  // 功法品级加成：珍品以上取最高一档
  const arts = sheet?.powerPanel?.arts;
  if (Array.isArray(arts)) {
    let best = 0;
    for (const a of arts.slice(0, 14)) {
      const name = String(a?.name || "").trim();
      if (!name) continue;
      const base = { force: 6 };
      const t = artTierOf(name, sheet, base);
      if (t.glow >= 2 && t.mult > best) best = t.mult;
    }
    if (best >= 2.6) rate += 0.25;
    else if (best >= 1.85) rate += 0.15;
    else if (best >= 1.3) rate += 0.1;
  }
  rate = Math.min(0.6, rate);
  const label = rate >= 0.45 ? "内息绵长，调息大半恢复" : rate >= 0.3 ? "调息过后，恢复近半" : "略作调息，恢复两三成";
  return { rate: Math.round(rate * 100) / 100, label };
}

/* ═══ 升级系统正式化 + 数值动态平衡 + 大机缘（2026-12-31 第四批用户令）═══ */

/** 升级落账：写回 arts[].tier/name，并同步 lessons[].name 与 abilities[]——
    之前只返回 patch 的隐患就在这里：改名不连 lessons，熟练度就断链。
    返回实际改了什么（回执层人话），没的可升返回 null。 */
export function applyEvolution(
  card: Record<string, any> | undefined | null,
  name: string,
): { renamed: boolean; from: string; to: string; tierTo: string } | null {
  const evo = evolveArt(name, card);
  if (!evo) return null;
  const arts = card!.powerPanel.arts as Array<Record<string, any>>;
  const hit = arts.find((a: any) => a && String(a?.name || "").trim() === name);
  if (!hit) return null;
  hit.tier = evo.patch.tier;
  const renamed = evo.renamed && evo.to !== name;
  hit.name = renamed ? evo.to : name;
  // 熟练度连名：lessons 同步改名，xp 重置为 1（进阶后从头练起——
  // 否则满级标记不消费，每次收束都会再进一档，白升链；第六批盲审 F2）
  if (Array.isArray(card!.study?.lessons)) {
    for (const l of card!.study.lessons as Array<Record<string, any>>) {
      if (l && String(l.name || "").trim() === name) {
        l.name = hit.name;
        if (Number.isSafeInteger(l.need) && (l.need as number) >= 2) l.xp = 1;   // need 不动，从头练
      }
    }
  }
  // 招式清单同步（abilities 是 string[]，功法名也在里面）
  if (Array.isArray(card!.abilities)) {
    card!.abilities = (card!.abilities as string[]).map((x) => (String(x).trim() === name ? hit.name : x));
  }
  return { renamed, from: name, to: hit.name, tierTo: evo.tierTo };
}

/** 数值动态平衡：境界战力段位 vs 功法品级档差。
    低境界拿高品功法 = 驾驭不了（发挥打折），档差越大折扣越狠（下限 ×0.5）；
    匹配或低于自身境界档 = 全额发挥。防「白嫖传说功法一路平推」的数值闸。 */
export function realmBalanceMul(realm?: string | null, tier?: ArtifactTier | null): number {
  if (!tier) return 1;
  const rank = parseRealm(realm).rank;
  if (rank == null) return 1;                    // 境界体系认不出 → 不平衡（宁自由演）
  const tierRank = ARTIFACT_TIERS.indexOf(tier) + 1;   // 1-8
  const overflow = tierRank - rank * 1.5;
  if (overflow <= 0) return 1;
  return Math.max(0.5, Math.round((1 - overflow * 0.18) * 100) / 100);
}

/** 大机缘升级：与普通进化不同——可跨档（scale 1-3），且全维额外效果
    （「一点点全部升级品质」+馈赠 hp/qi 落在 arts[].fortuneBonus）。
    scale 由玩法层定：小机缘 1、大机缘 2、天大机缘 3。纯函数，落账由调用方执行。 */
export function fortuneEvolve(
  name: string,
  card: Record<string, any> | undefined | null,
  scale = 2,
): { from: string; to: string; tierFrom: string; tierTo: string; bonus: { hp: number; qi: number } } | null {
  const arts = card?.powerPanel?.arts;
  if (!Array.isArray(arts)) return null;
  const hit = arts.find((a: any) => a && String(a?.name || "").trim() === name);
  if (!hit) return null;
  const current = artTierOf(name, card, { force: 6 });
  const idx = ARTIFACT_TIERS.indexOf(current);
  const nextIdx = Math.min(ARTIFACT_TIERS.length - 1, idx + Math.max(1, Math.min(3, scale)));
  if (nextIdx <= idx) return null;               // 已传说，封顶
  const next = ARTIFACT_TIERS[nextIdx];
  const to = EVOLVE_NAME[name] || name;          // 机缘也允许改名（表外不变）
  const bonus = {
    hp: Math.round(6 * next.mult),               // 机缘馈赠随目标档水涨船高
    qi: Math.round(8 * next.mult),
  };
  return { from: name, to, tierFrom: current.label, tierTo: next.label, bonus };
}

/** 大机缘推演提示词：LLM 只写「机缘是怎么来的」故事，数值层由本系统定死
    （判据纪律：模型不当裁判）。{customHint} 是玩家自己输入的推演插槽——
    玩家可以提示「在雷劈古洞悟得」「吞了蛟血」等，NPC 同样走这个模板。 */
export function fortunePrompt(
  name: string,
  holder: string,
  scale = 2,
  customHint?: string,
): string {
  const current = artTierOf(name, holder ? { powerPanel: { arts: [{ name }] } } : null, { force: 6 });
  const idx = ARTIFACT_TIERS.indexOf(current);
  const next = ARTIFACT_TIERS[Math.min(ARTIFACT_TIERS.length - 1, idx + Math.max(1, Math.min(3, scale)))];
  return `【大机缘推演 · ${holder}的「${name}」】
现状：${current.label}（${current.key}）→ 机缘后：${next.label}（${next.key}）。
请写一段 2-3 段的机缘叙事：${holder}是在什么境遇下撞上这场机缘的（奇遇/险境/顿悟/前辈馈赠皆可），机缘如何淬炼了这门功法，进阶之后功法有了什么新的气象。
${customHint ? `【机缘方向（作者指定）】${customHint}` : "【机缘方向】自拟，须贴合-holder-的性格与所在之地。".replace("-holder-", holder)}
【纪律】只写故事与感受，不要写数值、不要写「品级」二字；进阶是一次性的，不要写成日常水准。`;
}

/* ═══ 深度感悟晋阶 + 功法融合 + 世界播报（2026-12-31 第六批用户令）═══
   用户语义：品阶升级不是简简单单升档——「毕竟是很难领悟的」。
   三条件满足其一才准「深度感悟」；两门功法可融合出独一无二的功法（1+1>2），
   品阶跳升可突破传说到史诗/永恒（融合专属档），出谶语，世界公开播报。 */

/** 晋阶三条件门（满足其一即可深度感悟）：
    ① 实战经验：battleWins ≥ 门槛（目标品阶越高门槛越高：紫 3 / 金 6 / 传说+ 10）
    ② 修为达标：境界段位 rank × 2 ≥ 目标品阶序（金丹 rank6 撑得起金品 7？差一档可用+实战补）
       —— 精确式：rank ≥ ceil(tierRank / 2)
    ③ 奇遇在身：fortuneItems 含机缘标记（天材地宝/前辈传功/秘境感悟）
    ctx 由调用方传（战录胜场统计 / 卡上机缘标记），本函数只判定。 */
export interface InsightGateInput {
  realm?: string | null;
  battleWins?: number;
  fortuneItems?: string[];
}

export function insightGate(
  name: string,
  card: Record<string, any> | undefined | null,
  ctx: InsightGateInput,
): { ok: boolean; via: "battle" | "realm" | "fortune" | null; reason: string } {
  const tier = artTierOf(name, card, { force: 6 });
  const tierRank = ARTIFACT_TIERS.indexOf(tier) + 1;
  // ① 实战经验
  const winNeed = Math.max(3, tierRank * 1.2);
  if (Number.isFinite(ctx.battleWins) && (ctx.battleWins as number) >= winNeed) {
    return { ok: true, via: "battle", reason: `实战 ${ctx.battleWins} 场，胜负里悟出了真意` };
  }
  // ② 修为达标
  const rank = parseRealm(ctx.realm).rank;
  if (rank != null && rank >= Math.ceil(tierRank / 2)) {
    return { ok: true, via: "realm", reason: `修为已至对应的品阶层次（境界段位 ${rank}）` };
  }
  // ③ 奇遇在身
  const fortunes = Array.isArray(ctx.fortuneItems) ? ctx.fortuneItems.map(String) : [];
  if (fortunes.some((f) => /机缘|奇遇|传功|顿悟|秘境|天材地宝|造化/.test(f))) {
    return { ok: true, via: "fortune", reason: `身怀机缘（${fortunes[0]}），厚积薄发` };
  }
  return { ok: false, via: null, reason: "实战、修为、机缘三缺其——还没到深度感悟的时候" };
}

/** 融合名表：用户例（降龙十八掌+六脉神剑 → 屠龙术）优先；缺省自动取 A 首字 + B 末字。 */
const FUSE_NAME: Record<string, string> = {
  "降龙十八掌+六脉神剑": "屠龙术",
  "六脉神剑+降龙十八掌": "屠龙术",
};

/** 融合谶语表：独一无二的功法配一句谶语——世界播报与战录都用它。 */
const FUSION_OMEN: Record<string, string> = {
  "屠龙术": "屠龙一出，谁与争锋。",
};

/** 两门功法合二为一（1+1>2）：
    条件：两门都已在卡上（powerPanel.arts）；品阶跳升 = max(A,B) + 2（可突破传说入史诗/永恒）；
    特性融合：A 特性为主轴 + B 特性为辅（styleTraitsOf 抽签）——语义层出新效果。
    旧功法退役：arts 里两条标记 retired=true（不删历史），新增融合条目。
    fusionName 缺省走 FUSE_NAME 表 → 自动取名（A 首字 + B 末字）。 */
export interface FusionResult {
  name: string;
  omen: string;
  tierFrom: string;
  tierTo: string;
  styleKey: string;
  /** 落账指引：两条旧功法退役、一条新功法入册 */
  patch: { retire: string[]; art: { name: string; tier: string; styleDesc: string; fusedFrom: string[] } };
}

export function fuseArts(
  card: Record<string, any> | undefined | null,
  artA: string,
  artB: string,
  fusionName?: string,
): FusionResult | null {
  const arts = card?.powerPanel?.arts;
  if (!Array.isArray(arts)) return null;
  const a = arts.find((x: any) => x && String(x?.name || "").trim() === artA);
  const b = arts.find((x: any) => x && String(x?.name || "").trim() === artB);
  if (!a || !b || artA === artB) return null;
  const ta = artTierOf(artA, card, { force: 6 });
  const tb = artTierOf(artB, card, { force: 6 });
  // 品阶跳升：1+1>2 —— max(A,B)+2，且**保底史诗**（第六批盲审 F2）：
  // 融合是「唯一的功法」的诞生时刻，两门未标注的普通功法融合也不该落极品——
  // 屠龙一出谁与争锋，融合品阶至少入史诗，保底封顶永恒。
  const idxA = ARTIFACT_TIERS.indexOf(ta);
  const idxB = ARTIFACT_TIERS.indexOf(tb);
  const toIdx = Math.min(ARTIFACT_TIERS.length - 1, Math.max(Math.max(idxA, idxB) + 2, ARTIFACT_TIERS.length - 2));
  const to = ARTIFACT_TIERS[toIdx];
  const name = fusionName || FUSE_NAME[`${artA}+${artB}`] || FUSE_NAME[`${artB}+${artA}`] ||
    (String(artA).slice(0, 1) + String(artB).slice(-1) + "诀");
  // 特性融合：A 为主轴，B 为辅——语义层出「快速与刚猛合二为一」的新效果
  const sa = styleTraitsOf(artA);
  const sb = styleTraitsOf(artB);
  const styleKey = sa.key === sb.key ? sa.key : `${sa.key}+${sb.key}`;
  const styleDesc = `${sa.desc.replace(/，.*$/, "")}与${sb.label}合而为一，${to.label}气象`;
  const omen = FUSION_OMEN[name] || `${name}现世，${to.label}气象，非同凡响。`;
  return {
    name,
    omen,
    tierFrom: `${ta.label}/${tb.label}`,
    tierTo: to.label,
    styleKey,
    patch: {
      retire: [artA, artB],
      art: { name, tier: to.key, styleDesc, fusedFrom: [artA, artB] },
    },
  };
}

/** 融合的世界公开播报文本（exposure: public、knownBy 众人——调用方落 world-memory）。 */
export function fusionBroadcast(holder: string, fusion: FusionResult): { text: string; exposure: "public"; knownBy: string[] } {
  return {
    text: `${holder}将${fusion.patch.retire[0]}与${fusion.patch.retire[1]}合二为一，创出独一无二的「${fusion.name}」——${fusion.omen}消息传开，天下侧目。`,
    exposure: "public",
    knownBy: ["众人"],
  };
}

/* ═══ 特性抽签（核心层：fuseArts 与 evolution-llm 共用，防循环依赖）═══ */

export interface StyleTraits {
  key: "fierce" | "tricky" | "enduring" | "guardian" | "plain";
  label: string;
  desc: string;
  /** 递进累加速率：每多用一次的增幅（0.08-0.15） */
  momentumRate: number;
  /** 命中修正（刚猛大开大合略降，诡变加成） */
  accBonus: number;
  /** 护体加成（护守系） */
  guardBonus: number;
  /** 命中带毒倾向（诡变系） */
  poisonBias: boolean;
}

const TRAITS: Record<StyleTraits["key"], StyleTraits> = {
  fierce:   { key: "fierce",   label: "刚猛", desc: "大开大合，正面碾压，越战越勇", momentumRate: 0.15, accBonus: -3, guardBonus: 0, poisonBias: false },
  tricky:   { key: "tricky",   label: "诡变", desc: "诡峭难防，暗劲伤人，剑走偏锋", momentumRate: 0.08, accBonus: 4,  guardBonus: 0, poisonBias: true },
  enduring: { key: "enduring", label: "绵长", desc: "后劲绵长，叠浪递进，一浪高过一浪", momentumRate: 0.12, accBonus: 0,  guardBonus: 1, poisonBias: false },
  guardian: { key: "guardian", label: "护守", desc: "守中带攻，护体气机深厚", momentumRate: 0.08, accBonus: 0,  guardBonus: 3, poisonBias: false },
  plain:    { key: "plain",    label: "平实", desc: "朴实无华，稳扎稳打", momentumRate: 0.1,  accBonus: 0,  guardBonus: 0, poisonBias: false },
};

/** 从功法名+描述抽特性。优先级：护守 > 诡变 > 刚猛 > 绵长 > 平实。
    「降龙十八掌」按用户语义是刚猛正面（第六批盲审 F4）——绵长词里的
    「十八掌/九式」是掌式数量不是节奏特征，已移出；护守词去掉单字「御」
    （御剑是攻击系），保留御守/御敌。 */
export function styleTraitsOf(artName: string, desc?: string): StyleTraits {
  const s = `${artName || ""} ${desc || ""}`;
  if (/护|盾|罡|守|不坏|金刚|铁布衫|罩|钟罩|御守|御敌/.test(s)) return TRAITS.guardian;
  if (/诡|影|暗|毒|蛊|偷|无影|蛇|蚀骨|幽/.test(s)) return TRAITS.tricky;
  if (/刚|猛|降龙|亢龙|霸|重|崩|裂|烈阳|焚|雷霆|昊天|飞龙|十八掌/.test(s)) return TRAITS.fierce;
  if (/绵|叠|浪|潮|回|连环|九式|长拳连环/.test(s)) return TRAITS.enduring;
  return TRAITS.plain;
}
