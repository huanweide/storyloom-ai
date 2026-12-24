/**
 * shop-registry.ts —— 城镇统一店铺账本（v3.91.0）
 *
 * 商业街（回春堂）/ 幽阁 / 黑市 共用同一套经营结构：
 *   - 店铺可收购（买下归你名下）
 *   - 归你名下后：可改招牌名、改定进货方向、更换掌柜（留任 / 委任熟人 / 亲自坐堂）
 *   - 现任掌柜若已阵亡或被关押，绝不诈尸，自动置空并支持随机补派新真卡 NPC 接手
 *   - 提供极简城镇场所常识板 buildTownLoreBoard() 注入主线正文
 */
import { seedRelationState } from "./relation-state";
import { normalizeAttire } from "./attire";

export type ManagedShopId = "shop" | "erotic" | "black";

export type StockThemeId = "herbs" | "pills" | "weapons" | "silks" | "intimate" | "contraband";

export const STOCK_THEME_LABEL: Record<StockThemeId, string> = {
  herbs: "药材丹散",
  pills: "灵丹妙药",
  weapons: "兵刃器具",
  silks: "布匹成衣",
  intimate: "闺房器具",
  contraband: "禁忌奇货",
};

export interface ShopEntry {
  shopId: ManagedShopId;
  /** 招牌名（买下后可改名） */
  name: string;
  /** 现任掌柜名 */
  managerName: string;
  /** 归属者（空 = 无主，等于主角名 = 归你名下） */
  ownerName: string;
  /** 进货方向（买下后可改） */
  stockTheme: StockThemeId;
  /** 收购价 */
  buyPrice: number;
  /** true = 公开行商处，人人皆知；false = 隐秘地下去处 */
  isPublic: boolean;
}

export const DEFAULT_SHOP_REGISTRY: ReadonlyArray<ShopEntry> = Object.freeze([
  {
    shopId: "shop",
    name: "回春堂",
    managerName: "沈老三",
    ownerName: "",
    stockTheme: "herbs",
    buyPrice: 1800,
    isPublic: true,
  },
  {
    shopId: "erotic",
    name: "幽阁",
    managerName: "柳姨",
    ownerName: "",
    stockTheme: "intimate",
    buyPrice: 2400,
    isPublic: false,
  },
  {
    shopId: "black",
    name: "黑门暗铺",
    managerName: "陆九爷",
    ownerName: "",
    stockTheme: "contraband",
    buyPrice: 3000,
    isPublic: false,
  },
]);

export function normalizeShopRegistry(raw: unknown): Record<ManagedShopId, ShopEntry> {
  const src = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const out = {} as Record<ManagedShopId, ShopEntry>;
  for (const def of DEFAULT_SHOP_REGISTRY) {
    const cur = (src[def.shopId] && typeof src[def.shopId] === "object" ? src[def.shopId] : {}) as Record<string, any>;
    const theme = String(cur.stockTheme || def.stockTheme) as StockThemeId;
    out[def.shopId] = {
      shopId: def.shopId,
      name: String(cur.name || def.name).trim().slice(0, 16) || def.name,
      managerName: String(cur.managerName ?? def.managerName).trim().slice(0, 16),
      ownerName: String(cur.ownerName || "").trim().slice(0, 20),
      stockTheme: theme in STOCK_THEME_LABEL ? theme : def.stockTheme,
      buyPrice: Math.max(100, Math.round(Number(cur.buyPrice) || def.buyPrice)),
      isPublic: def.isPublic,
    };
  }
  return out;
}

export function isManagerAvailable(sheets: Record<string, any>, name: string): boolean {
  if (!name) return false;
  const s = sheets[name];
  if (!s) return true; // 刚委任尚未落卡时保留
  if (s.relationState?.dead) return false;
  if (s.relationState?.imprisoned) return false;
  return true;
}

export function resolveActiveManager(
  entry: ShopEntry,
  sheets: Record<string, any>,
): { managerName: string; vacant: boolean; reason?: "dead" | "imprisoned" | "empty" } {
  const name = entry.managerName;
  if (!name) return { managerName: "", vacant: true, reason: "empty" };
  const s = sheets[name];
  if (s?.relationState?.dead) return { managerName: name, vacant: true, reason: "dead" };
  if (s?.relationState?.imprisoned) return { managerName: name, vacant: true, reason: "imprisoned" };
  return { managerName: name, vacant: false };
}

const SURNAMES = ["陈", "林", "周", "吴", "郑", "冯", "卫", "蒋", "韩", "许", "何", "崔", "程", "裴", "苏"];
const GIVEN_MALE = ["老实", "三爷", "伯谦", "景明", "守仁", "长风", "仲山"];
const GIVEN_FEMALE = ["娘子", "青衣", "秋娘", "兰心", "晚晴", "知微", "疏影"];

/** 随机生成一位全新的接任真卡 NPC（绝不覆盖现有角色） */
export function createReplacementManager(
  sheets: Record<string, any>,
  shop: ShopEntry,
  seedNum: number = Date.now(),
): { name: string; sheet: Record<string, any> } {
  const female = shop.shopId === "erotic" || seedNum % 2 === 0;
  const pool = female ? GIVEN_FEMALE : GIVEN_MALE;
  let name = "";
  for (let i = 0; i < 20; i++) {
    const s = SURNAMES[(seedNum + i * 7) % SURNAMES.length];
    const g = pool[(seedNum + i * 3) % pool.length];
    const cand = `${s}${g}`;
    if (!sheets[cand]) {
      name = cand;
      break;
    }
  }
  if (!name) name = `${SURNAMES[seedNum % SURNAMES.length]}掌柜${String(seedNum).slice(-2)}`;
  const nowIso = new Date().toISOString();
  const sheet = {
    name,
    title: `${shop.name}新掌柜`,
    role: `${STOCK_THEME_LABEL[shop.stockTheme]}掌柜`,
    gender: female ? "female" : "male",
    bio: `原掌柜去后新接手「${shop.name}」的生意人，懂行分寸足，做事求稳。`,
    townVenue: shop.shopId === "black" ? "blackmarket" : shop.shopId,
    isTownNpc: true,
    relationState: seedRelationState({ existing: { axes: { affection: 12, trust: 18, desire: 0, fear: 12 } } }),
    attire: normalizeAttire(undefined),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return { name, sheet };
}

/** 城镇常识板注入主线正文，去多余标签与括注 */
export function buildTownLoreBoard(
  registryRaw: unknown,
  sheets: Record<string, any>,
  playerName: string,
): string {
  const reg = normalizeShopRegistry(registryRaw);
  const lines = [
    "【城镇与铺面常识】",
    "- 人尽皆知的街市：集市主街、任务告示栏、行商街、回春堂，任何人皆可前往。",
    "- 需门路才可出入之处：黑市、幽阁、地下竞技场、暗牢，常人不会无故撞见。",
  ];
  for (const id of ["shop", "erotic", "black"] as ManagedShopId[]) {
    const e = reg[id];
    const res = resolveActiveManager(e, sheets);
    const mgrText = res.vacant
      ? `掌柜空缺`
      : `掌柜：${e.managerName}`;
    const ownText = e.ownerName === playerName ? "，归你名下" : e.ownerName ? `，归${e.ownerName}` : "";
    lines.push(`- ${e.name}，主营${STOCK_THEME_LABEL[e.stockTheme]}，${mgrText}${ownText}`);
  }
  return lines.join("\n");
}
