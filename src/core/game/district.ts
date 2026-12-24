/**
 * 坊市 · 建筑群名录（v3.84.0）
 *
 * 坊市不再是一张摊价清单，而是一片能慢慢添屋的街区。
 * 每一栋屋宇在机器里只是一条登记：门牌（id）、字形、灯色、状态、一句话。
 * 以后要加新建筑：在 DISTRICT_BUILDINGS 里添一条、把 status 设为 "open"，
 * 建筑群会把它的门脸自动摆进街区；还没准备好的写 "sealed"，玩家只看得到留白。
 * 不改界面结构、不改路由——名录本身就是扩展口。
 */

export type DistrictBuildingId = "market" | "merchant-street" | "dungeon" | "workshop" | "bank";
export type DistrictBuildingStatus = "open" | "sealed";
export type DistrictTone = "amber" | "gold" | "iron" | "mist" | "stone";

export interface DistrictBuilding {
  /** 门牌：界面与动作接线只认它 */
  id: DistrictBuildingId;
  /** 匾额上的名字 */
  name: string;
  /** 门脸上的一个字 */
  glyph: string;
  /** 檐下小字：这栋屋在街的哪一段 */
  eyebrow: string;
  /** 推门之前就能读懂的一句话 */
  blurb: string;
  /** open = 今夜亮灯可进；sealed = 留白待添 */
  status: DistrictBuildingStatus;
  /** 灯火色调：不同屋宇各有各的灯 */
  tone: DistrictTone;
  /** 亮灯时脚下的动作词 */
  actionLabel: string;
}

/** 机器正本：顺序就是街区里从左到右、从上到下的摆法 */
export const DISTRICT_BUILDINGS: ReadonlyArray<DistrictBuilding> = Object.freeze([
  {
    id: "market",
    name: "集市",
    glyph: "市",
    eyebrow: "街口 · 摊棚",
    blurb: "今日摊价、招工短笺与街口闲话，都摆在露天地里。",
    status: "open",
    tone: "amber",
    actionLabel: "去赶集",
  },
  {
    id: "merchant-street",
    name: "行商街",
    glyph: "商",
    eyebrow: "长街 · 灯火",
    blurb: "掌柜各守一间铺子——看货、讲价、搭句话，下回待遇就不一样。",
    status: "open",
    tone: "gold",
    actionLabel: "推门进街",
  },
  {
    id: "dungeon",
    name: "暗牢",
    glyph: "牢",
    eyebrow: "巷尾 · 不挂牌",
    blurb: "灯照不到的地方，门缝里透出一点潮冷的铁气。",
    status: "open",
    tone: "iron",
    actionLabel: "推开窄门",
  },
  {
    id: "workshop",
    name: "工坊",
    glyph: "工",
    eyebrow: "留白 · 待添",
    blurb: "炉火还没生。日后的打造与修补，会在这里开张。",
    status: "sealed",
    tone: "mist",
    actionLabel: "尚未开张",
  },
  {
    id: "bank",
    name: "钱庄",
    glyph: "兑",
    eyebrow: "留白 · 待添",
    blurb: "门板还上着。存兑与汇划，留给往后的日子。",
    status: "sealed",
    tone: "stone",
    actionLabel: "尚未开张",
  },
]);

/** 给界面的一份干净副本：外部怎么改都动不到机器正本 */
export function listDistrictBuildings(): DistrictBuilding[] {
  return DISTRICT_BUILDINGS.map((b) => ({ ...b }));
}

export function findDistrictBuilding(id: string): DistrictBuilding | undefined {
  return DISTRICT_BUILDINGS.find((b) => b.id === id);
}

/** 牌匾计数：亮灯几处、留白几处、总共几处 */
export function countDistrictBuildings(): { open: number; sealed: number; total: number } {
  const open = DISTRICT_BUILDINGS.filter((b) => b.status === "open").length;
  return { open, sealed: DISTRICT_BUILDINGS.length - open, total: DISTRICT_BUILDINGS.length };
}
