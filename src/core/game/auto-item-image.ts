/**
 * 物品卡自动生图策略（2027-01-01 用户令）
 *
 * 物品卡按「自动分品质」的档位决定是否自动生图，阈值可在设置页改；
 * 默认「红色/传说以上」——只有够分量的物品才自动画，省额度。
 * 硬前提：物品必须有「作用 + 外表」描述，否则生图只会画出没有依据的图。
 *
 * 纯函数：不碰 IO / 数据库 / 模型，供设置页、世界弧路由与面板共用同一判据。
 */
import { ARTIFACT_TIERS } from "./artifact-tier";

/** 设置页下拉用的品质档位（低→高，与 ARTIFACT_TIERS 同源） */
export const AUTO_ITEM_IMAGE_TIER_OPTIONS = ARTIFACT_TIERS.map((t, i) => ({
  key: t.key,
  label: t.label,
  color: t.color,
  rank: i + 1,
}));

/** 默认阈值：红色/传说（legend）以上自动生图 */
export const DEFAULT_AUTO_ITEM_IMAGE_MIN_TIER = "legend";

/** rarity 四档 → ARTIFACT_TIERS 序号（与「自动分品质」对齐） */
const RARITY_RANK: Record<string, number> = {
  common: 1,
  fine: 2,
  rare: 4, // 珍 ≈ 珍品/极品之间
  legend: 8, // 绝 = 传说（红色）
  凡: 1,
  良: 2,
  珍: 4,
  绝: 8,
};

/** 品质 key / 中文档名 / rarity → 序号（0＝未识别）；序号越大品质越高 */
export function tierRankOf(raw?: string | null): number {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return 0;
  const idx = ARTIFACT_TIERS.findIndex(
    (t) => t.key === s || t.label.toLowerCase() === s || s.includes(t.label.toLowerCase()) || s.includes(t.key),
  );
  if (idx >= 0) return idx + 1;
  return RARITY_RANK[String(raw).trim()] || RARITY_RANK[s] || 0;
}

/** 阈值档位解析：未知值回落到默认阈值，避免误开全量生图 */
export function resolveMinTierRank(minTier?: string | null): number {
  const r = tierRankOf(minTier);
  return r > 0 ? r : tierRankOf(DEFAULT_AUTO_ITEM_IMAGE_MIN_TIER);
}

export interface AutoItemImageCandidate {
  tier?: string | null;
  rarity?: string | null;
  /** 作用（这东西能干什么） */
  effect?: string | null;
  /** 外表（形制/材质/色泽，供生图） */
  appearance?: string | null;
  /** 兼容统一物品栏的合并描述 */
  description?: string | null;
}

export interface AutoItemImagePolicy {
  enabled: boolean;
  minTier: string;
}

/** 作用 + 外表缺一不可；合并 description 不能替代两者（它是给玩家读的，不是给生图拆的） */
export function itemHasDescription(item: AutoItemImageCandidate): boolean {
  const effect = String(item.effect || "").trim();
  const appearance = String(item.appearance || "").trim();
  return effect.length >= 2 && appearance.length >= 2;
}

/** 是否自动生图：开关开 + 作用外表齐全 + 品质不低于阈值 */
export function shouldAutoItemImage(item: AutoItemImageCandidate, policy: AutoItemImagePolicy): boolean {
  if (!policy.enabled) return false;
  if (!itemHasDescription(item)) return false;
  const rank = Math.max(tierRankOf(item.tier), tierRankOf(item.rarity));
  return rank >= resolveMinTierRank(policy.minTier);
}

/** 拼给生图接口的说明：外表 + 作用，让画出来的图名实相符 */
export function composeItemImageNote(item: AutoItemImageCandidate): string {
  const look = String(item.appearance || "").trim();
  const effect = String(item.effect || "").trim();
  return [look ? `外表：${look}` : "", effect ? `作用：${effect}` : ""].filter(Boolean).join("；");
}
