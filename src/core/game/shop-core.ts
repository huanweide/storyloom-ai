/**
 * 行商店铺 · 经济核心（非成人向）—— 纯函数、无 IO、无 React、无 Prisma。
 *
 * 一间铺子的日常：
 *   行商每章给十件「想进货」的候选 → 付本钱吃进库房 → 逐件定出售价 → 搬上货架；
 *   顾客按标价买走，遇上特惠气运则打折，实收再按玩家的份子拆成两笔；
 *   卖不动可以下架回库，也可以把压仓的货退给行商，只收回三成本钱。
 *
 * 几条约定：
 *   · 所有写操作都返回新的 ShopState；失败时原样返回传入的 shop，绝不改动输入。
 *   · 货位按「不同商品名」计，不按件数计；同名商品在货架 / 库房各自合并库存。
 *   · 120 件上限看的是库房 + 货架的总件数；库房条目上的可选 price 保存已定售价，
 *     同一商品名的库房与货架统一定价，未定价的新货上架时默认按进价两倍标价。
 *   · 本模块只算物品与银钱，不涉及任何人物描写或成人内容。
 */

export interface ShopGoods {
  name: string;
  kind: string;
  cost: number;
  price: number;
  stock: number;
}

export interface ShopIncoming {
  name: string;
  kind: string;
  cost: number;
}

/**
 * 库房里的货。price 是可选的扩展字段：
 * 进货时还没有定价，调用 setPrice 后才写入；搬上货架时据此生成 ShopGoods.price。
 */
export interface ShopWarehouseGoods {
  name: string;
  kind: string;
  cost: number;
  stock: number;
  price?: number;
}

export interface ShopState {
  id: string;
  name: string;
  owner: string; // 店长（具体角色名）或 'player'（自任）
  chapterOpened: number;
  shelf: ShopGoods[]; // 货架（最多 15 个「货位」，相同 name 合并 stock）
  warehouse: ShopWarehouseGoods[]; // 库房（总库存上限 120 件）
  discount?: { factor: number; untilChapter: number } | null; // 特惠气运：factor 0.8 或 0.1，持续到某章
  share?: number; // 玩家分成 0–1（入股 / 赞助）
}

export const SHOP_SHELF_CAP = 15;
export const SHOP_WAREHOUSE_CAP = 120;
export const SHOP_INCOMING_PER_CHAPTER = 10;
export const SHOP_ARRIVALS_PER_ROUND = 5;
export const SHOP_REFUND_RATE = 0.3;
export const SHOP_PAWN_RATE = 0.5;
export const SHOP_DISCOUNT_CHAPTERS = 12;

const SHOP_PRICE_MIN = 1;
const SHOP_PRICE_MAX = 9_999_999;
/** 未定价新货的默认标价倍数：进价 × 2，保证一上架就能卖，之后仍可用 setPrice 调整。 */
const DEFAULT_PRICE_MULTIPLIER = 2;

interface ShopCatalogItem {
  name: string;
  kind: string;
  cost: number;
}

/**
 * 内置古风商品池：七类、每类六件，共 42 个不同商品名。
 * cost 为行商批发进价，均落在本类目的合理区间内：
 *   药材 10–45、干粮 3–9、布匹 8–42、衣物 18–65、
 *   兵刃 28–90、饰品 15–70、杂货 2–14。
 */
const SHOP_CATALOG: readonly ShopCatalogItem[] = [
  // 药材
  { name: "止血草", kind: "药材", cost: 12 },
  { name: "凝露草", kind: "药材", cost: 18 },
  { name: "茯苓片", kind: "药材", cost: 16 },
  { name: "清心莲", kind: "药材", cost: 24 },
  { name: "陈皮", kind: "药材", cost: 10 },
  { name: "人参须", kind: "药材", cost: 45 },
  // 干粮
  { name: "粗面饼", kind: "干粮", cost: 3 },
  { name: "芝麻烧饼", kind: "干粮", cost: 5 },
  { name: "酱肉干", kind: "干粮", cost: 9 },
  { name: "桂花糕", kind: "干粮", cost: 6 },
  { name: "灵谷米", kind: "干粮", cost: 8 },
  { name: "山楂糕", kind: "干粮", cost: 7 },
  // 布匹
  { name: "粗麻布", kind: "布匹", cost: 8 },
  { name: "青棉布", kind: "布匹", cost: 12 },
  { name: "素绫", kind: "布匹", cost: 24 },
  { name: "月白细纱", kind: "布匹", cost: 28 },
  { name: "靛蓝染布", kind: "布匹", cost: 15 },
  { name: "云纹锦", kind: "布匹", cost: 42 },
  // 衣物
  { name: "麻布短褐", kind: "衣物", cost: 18 },
  { name: "青布披风", kind: "衣物", cost: 30 },
  { name: "月白长衫", kind: "衣物", cost: 38 },
  { name: "素纱罩衣", kind: "衣物", cost: 50 },
  { name: "云纹锦靴", kind: "衣物", cost: 65 },
  { name: "细棉中衣", kind: "衣物", cost: 26 },
  // 兵刃
  { name: "精铁匕首", kind: "兵刃", cost: 30 },
  { name: "桃木剑", kind: "兵刃", cost: 28 },
  { name: "猎户短弓", kind: "兵刃", cost: 55 },
  { name: "青钢长剑", kind: "兵刃", cost: 75 },
  { name: "铁头长枪", kind: "兵刃", cost: 90 },
  { name: "柳叶飞刀", kind: "兵刃", cost: 40 },
  // 饰品
  { name: "桃木簪", kind: "饰品", cost: 15 },
  { name: "银丁香", kind: "饰品", cost: 22 },
  { name: "青玉镯", kind: "饰品", cost: 48 },
  { name: "白玉佩", kind: "饰品", cost: 70 },
  { name: "银流苏簪", kind: "饰品", cost: 55 },
  { name: "朱砂手串", kind: "饰品", cost: 32 },
  // 杂货
  { name: "火折子", kind: "杂货", cost: 3 },
  { name: "麻绳", kind: "杂货", cost: 2 },
  { name: "粗陶碗", kind: "杂货", cost: 4 },
  { name: "平安符", kind: "杂货", cost: 6 },
  { name: "竹骨纸伞", kind: "杂货", cost: 14 },
  { name: "艾草香囊", kind: "杂货", cost: 10 },
];

/** 是否为正整数件数（批量操作的数量校验） */
function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

/** 是否为可定价的合法标价：1..9999999 的整数 */
function isValidPrice(value: number): boolean {
  return Number.isInteger(value) && value >= SHOP_PRICE_MIN && value <= SHOP_PRICE_MAX;
}

/** 把件数参数规整成 0..ceiling 的整数；非有限值按 0 处理 */
function boundedCount(value: number, ceiling: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(ceiling, Math.max(0, Math.floor(value)));
}

/** 玩家在店里的份子：缺省时自任店长为 1，受雇 / 行商代管为 0；显式值钳在 0..1 */
function defaultShareFor(owner: string): number {
  return owner === "player" ? 1 : 0;
}

function clampShare(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function resolveShare(shop: Pick<ShopState, "owner" | "share">): number {
  const raw = shop.share;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return defaultShareFor(shop.owner);
  return clampShare(raw);
}

/** 银钱按「分」规整，消去 0.1、0.8、0.3 等二进制浮点尾差，同时保留折后的小数 */
function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** 未定价新货的默认标价：进价两倍，并收进合法价格区间 */
function defaultSalePrice(cost: number): number {
  const doubled = Math.round(cost * DEFAULT_PRICE_MULTIPLIER);
  return Math.min(SHOP_PRICE_MAX, Math.max(SHOP_PRICE_MIN, doubled));
}

/**
 * 确定性伪随机：mulberry32 + 种子混洗。
 * 同一个 seedOrRound 永远得到同一排列，不读 Math.random、不碰时间与全局状态。
 */
function createSeededRandom(seedOrRound: number): () => number {
  const normalized = Number.isFinite(seedOrRound) ? Math.trunc(seedOrRound) : 0;
  let state = (Math.imul(normalized | 0, 0x9e3779b1) + 0x6d2b79f5) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 从商品池按种子洗牌后取前 count 个；同一批不重复，返回的是池子的副本 */
function pickCatalogItems(seedOrRound: number, count: number): ShopCatalogItem[] {
  const indexes = SHOP_CATALOG.map((_, index) => index);
  const random = createSeededRandom(seedOrRound);
  for (let i = indexes.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = indexes[i];
    indexes[i] = indexes[j];
    indexes[j] = tmp;
  }
  return indexes.slice(0, count).map((index) => ({ ...SHOP_CATALOG[index] }));
}

function cloneShelf(shelf: ShopGoods[]): ShopGoods[] {
  return shelf.map((goods) => ({ ...goods }));
}

function cloneWarehouse(warehouse: ShopWarehouseGoods[]): ShopWarehouseGoods[] {
  return warehouse.map((goods) => ({ ...goods }));
}

/** 成功写入前统一深拷贝一层，保证返回的新状态不与入参共用可变对象 */
function cloneShop(shop: ShopState): ShopState {
  return {
    ...shop,
    shelf: cloneShelf(shop.shelf),
    warehouse: cloneWarehouse(shop.warehouse),
    discount: shop.discount ? { ...shop.discount } : shop.discount,
  };
}

/** 库房当前件数（不含货架）；仅用于下架回库时的库房容量校验 */
function warehouseStock(shop: ShopState): number {
  return shop.warehouse.reduce((sum, goods) => sum + goods.stock, 0);
}

/** 开一间新铺子：空货架、空库房、无折扣。玩家自任店长且未填 share 时默认拿全份 */
export function createShop(input: {
  id: string;
  name: string;
  owner: string;
  chapter: number;
  share?: number;
}): ShopState {
  const rawShare = input.share;
  const share = typeof rawShare === "number" && Number.isFinite(rawShare)
    ? clampShare(rawShare)
    : defaultShareFor(input.owner);
  return {
    id: input.id,
    name: input.name,
    owner: input.owner,
    chapterOpened: input.chapter,
    shelf: [],
    warehouse: [],
    discount: null,
    share,
  };
}

/** 货架上的货位数（不同商品名的条目数），对应规格里的 shelf.length */
export function shelfCount(shop: ShopState): number {
  return shop.shelf.length;
}

/** 店里总件数 = 库房库存 + 货架库存，用于 120 件上限校验 */
export function totalStock(shop: ShopState): number {
  return warehouseStock(shop) + shop.shelf.reduce((sum, goods) => sum + goods.stock, 0);
}

/**
 * 生成每章的进货候选：同一个 seedOrRound 给定完全相同的清单。
 * 每批至多 SHOP_INCOMING_PER_CHAPTER（10）件且不重名，cost 取自内置商品池。
 */
export function generateIncoming(
  seedOrRound: number,
  count = SHOP_INCOMING_PER_CHAPTER,
): ShopIncoming[] {
  const limit = Math.min(SHOP_INCOMING_PER_CHAPTER, SHOP_CATALOG.length);
  const take = boundedCount(count, limit);
  return pickCatalogItems(seedOrRound, take).map(({ name, kind, cost }) => ({ name, kind, cost }));
}

/**
 * 付 cost × qty 进货进库房（本函数只记账，不扣外部钱袋）。
 * 超 120 件总库存、非法件数或进价时拒绝并原样返回 shop；同名货在库房合并库存，保留首次进价。
 */
export function buyIncoming(
  shop: ShopState,
  incoming: ShopIncoming,
  qty = 1,
): { ok: boolean; reason?: string; shop: ShopState } {
  if (!isPositiveInteger(qty)) {
    return { ok: false, reason: "进货数量必须为正整数", shop };
  }
  if (!Number.isInteger(incoming.cost) || incoming.cost <= 0) {
    return { ok: false, reason: "进价必须为正整数", shop };
  }
  if (
    typeof incoming.name !== "string" ||
    incoming.name.trim() === "" ||
    typeof incoming.kind !== "string" ||
    incoming.kind.trim() === ""
  ) {
    return { ok: false, reason: "货物名称与类目不能为空", shop };
  }
  if (totalStock(shop) + qty > SHOP_WAREHOUSE_CAP) {
    return { ok: false, reason: `总库存不能超过 ${SHOP_WAREHOUSE_CAP} 件`, shop };
  }

  const next = cloneShop(shop);
  const existing = next.warehouse.find((goods) => goods.name === incoming.name);
  if (existing) {
    existing.stock += qty;
  } else {
    next.warehouse.push({
      name: incoming.name,
      kind: incoming.kind,
      cost: incoming.cost,
      stock: qty,
    });
  }
  return { ok: true, shop: next };
}

/**
 * 给店里的某件货定出售价（1..9999999 的整数），不合法或查无此货则原样返回。
 * 同一商品名在库房与货架上的标价同步更新：库房条目写入可选 price，货架条目改 price。
 * 定价后再上架，新货直接带这个价；已在货架上的存货也能立刻按新价出售。
 */
export function setPrice(shop: ShopState, name: string, price: number): ShopState {
  if (!isValidPrice(price)) return shop;
  const exists =
    shop.warehouse.some((goods) => goods.name === name) ||
    shop.shelf.some((goods) => goods.name === name);
  if (!exists) return shop;

  const next = cloneShop(shop);
  for (const goods of next.warehouse) {
    if (goods.name === name) goods.price = price;
  }
  for (const goods of next.shelf) {
    if (goods.name === name) goods.price = price;
  }
  return next;
}

/**
 * 从库房搬货上架。
 * 拒绝：件数非法、库房库存不足、或要开新货位但货架已经摆满 15 个货位。
 * 已有同名货则合并 stock（不占新货位）；库房条目清零后删除。
 * 未定过价的货按进价两倍生成默认标价。
 */
export function putOnShelf(
  shop: ShopState,
  name: string,
  qty = 1,
): { ok: boolean; reason?: string; shop: ShopState } {
  if (!isPositiveInteger(qty)) {
    return { ok: false, reason: "上架数量必须为正整数", shop };
  }
  const stockIndex = shop.warehouse.findIndex((goods) => goods.name === name);
  if (stockIndex < 0 || shop.warehouse[stockIndex].stock < qty) {
    return { ok: false, reason: "库房库存不足", shop };
  }
  const shelfIndex = shop.shelf.findIndex((goods) => goods.name === name);
  if (shelfIndex < 0 && shelfCount(shop) >= SHOP_SHELF_CAP) {
    return { ok: false, reason: `货架货位已满（最多 ${SHOP_SHELF_CAP} 种商品）`, shop };
  }

  const next = cloneShop(shop);
  const stock = next.warehouse[stockIndex];
  const shelfGoods = next.shelf[shelfIndex];
  if (shelfGoods) {
    shelfGoods.stock += qty;
  } else {
    next.shelf.push({
      name: stock.name,
      kind: stock.kind,
      cost: stock.cost,
      price: stock.price ?? defaultSalePrice(stock.cost),
      stock: qty,
    });
  }
  stock.stock -= qty;
  if (stock.stock === 0) next.warehouse.splice(stockIndex, 1);
  return { ok: true, shop: next };
}

/**
 * 从货架把货退回库房（只换存放位置，总库存不变）。
 * 拒绝：件数非法、货架库存不足、或回库后库房件数超过 120。
 * 同名货在库房合并；货架清零后删除，回库时保留原标价。
 */
export function takeOffShelf(
  shop: ShopState,
  name: string,
  qty = 1,
): { ok: boolean; reason?: string; shop: ShopState } {
  if (!isPositiveInteger(qty)) {
    return { ok: false, reason: "下架数量必须为正整数", shop };
  }
  const shelfIndex = shop.shelf.findIndex((goods) => goods.name === name);
  if (shelfIndex < 0 || shop.shelf[shelfIndex].stock < qty) {
    return { ok: false, reason: "货架库存不足", shop };
  }
  if (warehouseStock(shop) + qty > SHOP_WAREHOUSE_CAP) {
    return { ok: false, reason: `库房容量不足（最多 ${SHOP_WAREHOUSE_CAP} 件）`, shop };
  }

  const next = cloneShop(shop);
  const shelfGoods = next.shelf[shelfIndex];
  const warehouseGoods = next.warehouse.find((goods) => goods.name === name);
  if (warehouseGoods) {
    warehouseGoods.stock += qty;
    if (warehouseGoods.price === undefined) warehouseGoods.price = shelfGoods.price;
  } else {
    next.warehouse.push({
      name: shelfGoods.name,
      kind: shelfGoods.kind,
      cost: shelfGoods.cost,
      stock: qty,
      price: shelfGoods.price,
    });
  }
  shelfGoods.stock -= qty;
  if (shelfGoods.stock === 0) next.shelf.splice(shelfIndex, 1);
  return { ok: true, shop: next };
}

/**
 * 退掉一件已进价的货：优先从库房扣，库房没有才扣货架，并整件移出店铺。
 * 退回 Math.round(成本 × 30%)；查无此货时 ok=false、refund=0、原样返回 shop。
 */
export function refundItem(
  shop: ShopState,
  name: string,
): { ok: boolean; refund: number; shop: ShopState } {
  const warehouseIndex = shop.warehouse.findIndex(
    (goods) => goods.name === name && goods.stock > 0,
  );
  if (warehouseIndex >= 0) {
    const refund = Math.round(shop.warehouse[warehouseIndex].cost * SHOP_REFUND_RATE);
    const next = cloneShop(shop);
    const goods = next.warehouse[warehouseIndex];
    goods.stock -= 1;
    if (goods.stock === 0) next.warehouse.splice(warehouseIndex, 1);
    return { ok: true, refund, shop: next };
  }

  const shelfIndex = shop.shelf.findIndex((goods) => goods.name === name && goods.stock > 0);
  if (shelfIndex >= 0) {
    const refund = Math.round(shop.shelf[shelfIndex].cost * SHOP_REFUND_RATE);
    const next = cloneShop(shop);
    const goods = next.shelf[shelfIndex];
    goods.stock -= 1;
    if (goods.stock === 0) next.shelf.splice(shelfIndex, 1);
    return { ok: true, refund, shop: next };
  }

  return { ok: false, refund: 0, shop };
}

/**
 * 顾客按标价买走货架上的货。
 *
 * 折扣有效期：规格里的有效条件是 chapter <= untilChapter。
 * ShopState 本身没有「当前第几章」字段，因此第四个参数 chapter 可选：
 *   · 传入 chapter：按它判断折扣是否仍有效（推荐每轮由调用方传入当前章）；
 *   · 省略 chapter：以 chapterOpened 作为当前章的兼容兜底，便于旧调用三点式使用。
 * 行内实收按分规整；playerShare = 实收 × 玩家份子，storeShare = 实收 − playerShare，
 * 两者相加严格等于 revenue。
 */
export function sellToCustomer(
  shop: ShopState,
  name: string,
  qty = 1,
  chapter?: number,
): { ok: boolean; revenue: number; storeShare: number; playerShare: number; shop: ShopState } {
  if (!isPositiveInteger(qty)) {
    return { ok: false, revenue: 0, storeShare: 0, playerShare: 0, shop };
  }
  const shelfIndex = shop.shelf.findIndex((goods) => goods.name === name);
  if (shelfIndex < 0 || shop.shelf[shelfIndex].stock < qty) {
    return { ok: false, revenue: 0, storeShare: 0, playerShare: 0, shop };
  }

  const goods = shop.shelf[shelfIndex];
  const currentChapter = chapter ?? shop.chapterOpened;
  const discount = shop.discount;
  const discountActive =
    discount != null &&
    Number.isFinite(discount.factor) &&
    discount.factor > 0 &&
    currentChapter <= discount.untilChapter;
  const factor = discountActive ? discount.factor : 1;

  const revenue = roundMoney(goods.price * qty * factor);
  const share = resolveShare(shop);
  const playerShare = roundMoney(revenue * share);
  const storeShare = roundMoney(revenue - playerShare);

  const next = cloneShop(shop);
  const nextGoods = next.shelf[shelfIndex];
  nextGoods.stock -= qty;
  if (nextGoods.stock === 0) next.shelf.splice(shelfIndex, 1);

  return { ok: true, revenue, storeShare, playerShare, shop: next };
}

/** 典当估值：按成本的一半四舍五入（round(cost × 0.5)） */
export function pawnValue(cost: number): number {
  return Math.round(cost * SHOP_PAWN_RATE);
}

/**
 * 授予特惠气运：factor 只收 0.1（全店一折）或 0.8（八折），有效期至 chapter + 12（含边界）。
 * 新折扣覆盖旧折扣；factor 非法或 chapter 非有限值时原样返回。
 */
export function grantDiscount(shop: ShopState, factor: 0.1 | 0.8, chapter: number): ShopState {
  if (factor !== 0.1 && factor !== 0.8) return shop;
  if (!Number.isFinite(chapter)) return shop;
  const next = cloneShop(shop);
  next.discount = {
    factor,
    untilChapter: chapter + SHOP_DISCOUNT_CHAPTERS,
  };
  return next;
}

/**
 * 每轮到店：以 round 为种子从商品池确定性取货（默认 5 件），逐件尝试摆上货架。
 * 每件到货 1 件、默认标价为进价两倍；同名已在货架则合并库存，不占新货位。
 * 新商品名遇货架满 15 个货位则跳过；总库存到 120 件即停止收入。
 * 返回的 arrived 只列真正加进店里的到货（与货架条目互不共享对象）；一件都加不进时原样返回 shop。
 */
export function roundArrivals(
  shop: ShopState,
  round: number,
  count = SHOP_ARRIVALS_PER_ROUND,
): { shop: ShopState; arrived: ShopGoods[] } {
  const take = boundedCount(count, SHOP_CATALOG.length);
  if (take === 0) return { shop, arrived: [] };

  const picks = pickCatalogItems(round, take);
  const next = cloneShop(shop);
  const arrived: ShopGoods[] = [];

  for (const pick of picks) {
    if (totalStock(next) >= SHOP_WAREHOUSE_CAP) break;

    const existing = next.shelf.find((goods) => goods.name === pick.name);
    if (existing) {
      existing.stock += 1;
      arrived.push({
        name: existing.name,
        kind: existing.kind,
        cost: existing.cost,
        price: existing.price,
        stock: 1,
      });
      continue;
    }

    if (next.shelf.length >= SHOP_SHELF_CAP) continue;

    const goods: ShopGoods = {
      name: pick.name,
      kind: pick.kind,
      cost: pick.cost,
      price: defaultSalePrice(pick.cost),
      stock: 1,
    };
    next.shelf.push(goods);
    arrived.push({ ...goods });
  }

  return { shop: arrived.length > 0 ? next : shop, arrived };
}

/**
 * 每章的十件进货候选：直接用章节号作为确定性种子，不读店铺当前库存，也不改传入的 shop。
 * 同一章对任何店铺都给出同一份想进货清单。
 */
export function chapterIncoming(shop: ShopState, chapter: number): ShopIncoming[] {
  void shop;
  return generateIncoming(chapter);
}
