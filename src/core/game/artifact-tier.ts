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

export interface ArtifactTier {
  key: string;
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
];

const BY_KEY = new Map(ARTIFACT_TIERS.map((t) => [t.key, t]));
const BY_LABEL = new Map(ARTIFACT_TIERS.map((t) => [t.label, t]));

/** 当前体系的品级天花板 = 传说（进化玩法做上去了再放） */
export const TIER_CAP = "legend";

export function tierOf(key: string): ArtifactTier {
  return BY_KEY.get(String(key || "").trim()) || ARTIFACT_TIERS[0];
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
