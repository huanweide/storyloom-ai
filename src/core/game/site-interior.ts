/**
 * 地点内部构造（2026-12-31 二轮）——把「这一处里面长什么样」从地点账里摊成可读的一叠层。
 *
 * 为什么要有它：地点账里 `places.sites[地名]` 只回答了「有哪几层」，
 * 没人回答「外层进去没有、哪一层还没踏足、门槛是什么」。地图、游历现场、正文提示词
 * 三处各写一遍就会漂——所以只在这里拼一次。
 *
 * 纯函数、零依赖、零 IO。
 */

import type { PlaceState, SiteEntry } from "./place-ledger";

export type SiteTier = SiteEntry["tier"];

export const SITE_TIER_LABEL: Record<SiteTier, string> = {
  outer: "外层",
  inner: "中层",
  core: "深层",
};

const TIER_ORDER: Record<SiteTier, number> = { outer: 0, inner: 1, core: 2 };

export interface InteriorLevel {
  name: string;
  tier: SiteTier;
  tierLabel: string;
  intro: string;
  /** 进这一层要过什么关（空串＝直接可进） */
  gate: string;
  purpose: string;
  /** 玩家真的踏进过这一层 */
  entered: boolean;
  /** 踏进去过几回 */
  visits: number;
  /** 第几层：0＝最外 */
  depth: number;
}

export interface PlaceInterior {
  place: string;
  levels: InteriorLevel[];
  /** 已踏足的层数 */
  enteredCount: number;
  total: number;
  /** 入口层（最外一层的名字）；没有层级时为空串 */
  entry: string;
}

/**
 * 一处地方的内部构造。没有层级记录（只是听说的地方 / 普通镇子）返回 null——不凭空造层。
 */
export function buildInterior(place: string, places: PlaceState | undefined | null): PlaceInterior | null {
  const name = String(place || "").trim();
  const raw = name ? places?.sites?.[name] : undefined;
  if (!name || !Array.isArray(raw) || raw.length === 0) return null;
  const levels: InteriorLevel[] = raw
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (TIER_ORDER[a.s.tier] ?? 9) - (TIER_ORDER[b.s.tier] ?? 9) || a.i - b.i)
    .map(({ s }, depth) => {
      const visits = Number(places?.siteVisits?.[name]?.[s.name] || 0);
      return {
        name: s.name,
        tier: s.tier,
        tierLabel: SITE_TIER_LABEL[s.tier] || SITE_TIER_LABEL.outer,
        intro: s.intro || "",
        gate: s.gate || "",
        purpose: s.purpose || "",
        entered: visits > 0,
        visits,
        depth,
      };
    });
  return {
    place: name,
    levels,
    enteredCount: levels.filter((l) => l.entered).length,
    total: levels.length,
    entry: levels[0]?.name || "",
  };
}
