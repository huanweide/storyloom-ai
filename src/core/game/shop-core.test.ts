import { describe, expect, it, vi } from "vitest";
import {
  SHOP_ARRIVALS_PER_ROUND,
  SHOP_DISCOUNT_CHAPTERS,
  SHOP_INCOMING_PER_CHAPTER,
  SHOP_PAWN_RATE,
  SHOP_REFUND_RATE,
  SHOP_SHELF_CAP,
  SHOP_WAREHOUSE_CAP,
  buyIncoming,
  chapterIncoming,
  createShop,
  generateIncoming,
  grantDiscount,
  pawnValue,
  putOnShelf,
  refundItem,
  roundArrivals,
  sellToCustomer,
  setPrice,
  shelfCount,
  takeOffShelf,
  totalStock,
  type ShopGoods,
  type ShopState,
} from "./shop-core";

function makeShop(
  overrides: {
    id?: string;
    name?: string;
    owner?: string;
    chapter?: number;
    share?: number;
  } = {},
): ShopState {
  return createShop({
    id: overrides.id ?? "shop-test",
    name: overrides.name ?? "云来杂货铺",
    owner: overrides.owner ?? "player",
    chapter: overrides.chapter ?? 3,
    ...(overrides.share !== undefined ? { share: overrides.share } : {}),
  });
}

function customShop(partial: Partial<ShopState> = {}): ShopState {
  return { ...makeShop(), ...partial };
}

function shelfGood(overrides: Partial<ShopGoods> = {}): ShopGoods {
  return {
    name: "青钢长剑",
    kind: "兵刃",
    cost: 75,
    price: 150,
    stock: 1,
    ...overrides,
  };
}

/** 一间已在货架摆好「青钢长剑」的铺子，用于测售卖 / 折扣 / 分成 */
function makeShelfShop(
  options: {
    price?: number;
    stock?: number;
    owner?: string;
    chapter?: number;
    share?: number;
  } = {},
): ShopState {
  const base = makeShop({
    owner: options.owner,
    chapter: options.chapter,
    share: options.share,
  });
  return {
    ...base,
    shelf: [
      shelfGood({
        price: options.price ?? 100,
        stock: options.stock ?? 1,
      }),
    ],
  };
}

function copy(shop: ShopState): ShopState {
  return JSON.parse(JSON.stringify(shop)) as ShopState;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

describe("shop-core 常量", () => {
  it("导出规格约定的上限、概率与周期", () => {
    expect(SHOP_SHELF_CAP).toBe(15);
    expect(SHOP_WAREHOUSE_CAP).toBe(120);
    expect(SHOP_INCOMING_PER_CHAPTER).toBe(10);
    expect(SHOP_ARRIVALS_PER_ROUND).toBe(5);
    expect(SHOP_REFUND_RATE).toBe(0.3);
    expect(SHOP_PAWN_RATE).toBe(0.5);
    expect(SHOP_DISCOUNT_CHAPTERS).toBe(12);
  });
});

describe("createShop / 库存计数", () => {
  it("新铺子货架空、库房空、无折扣，并保留 id / 店名 / 店长 / 开业章", () => {
    const shop = makeShop({ id: "shop-yunlai", name: "云来杂货铺", owner: "player", chapter: 7, share: 0.4 });
    expect(shop.id).toBe("shop-yunlai");
    expect(shop.name).toBe("云来杂货铺");
    expect(shop.owner).toBe("player");
    expect(shop.chapterOpened).toBe(7);
    expect(shop.shelf).toEqual([]);
    expect(shop.warehouse).toEqual([]);
    expect(shop.discount).toBeNull();
    expect(shop.share).toBe(0.4);
    expect(shelfCount(shop)).toBe(0);
    expect(totalStock(shop)).toBe(0);
  });

  it("玩家自任且未填 share 时拿全份；NPC 店长未填 share 时默认 0；越界份子被钳制", () => {
    expect(makeShop({ owner: "player" }).share).toBe(1);
    expect(makeShop({ owner: "柳掌柜" }).share).toBe(0);
    expect(makeShop({ share: 3 }).share).toBe(1);
    expect(makeShop({ share: -0.5 }).share).toBe(0);
  });

  it("shelfCount 只数货位（不同商品条目），totalStock 把货架与库房件数相加", () => {
    const shop = customShop({
      shelf: [
        shelfGood({ name: "青钢长剑", stock: 3 }),
        shelfGood({ name: "止血草", kind: "药材", cost: 12, price: 20, stock: 2 }),
      ],
      warehouse: [
        { name: "青钢长剑", kind: "兵刃", cost: 75, stock: 4, price: 150 },
        { name: "粗陶碗", kind: "杂货", cost: 4, stock: 5 },
      ],
    });
    expect(shelfCount(shop)).toBe(2);
    expect(shelfCount(shop)).toBe(shop.shelf.length);
    expect(totalStock(shop)).toBe(14);
    expect(totalStock(makeShop())).toBe(0);
  });
});

describe("generateIncoming / chapterIncoming", () => {
  const KIND_COST_RANGES: Record<string, readonly [number, number]> = {
    药材: [5, 80],
    干粮: [2, 20],
    布匹: [5, 60],
    衣物: [15, 100],
    兵刃: [20, 120],
    饰品: [10, 100],
    杂货: [2, 30],
  };

  it("商品池至少 24 个名字，覆盖药材/干粮/布匹/衣物/兵刃/饰品/杂货，进价在各自类目合理区间", () => {
    const names = new Set<string>();
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 60; seed += 1) {
      const batch = generateIncoming(seed);
      expect(batch).toHaveLength(SHOP_INCOMING_PER_CHAPTER);
      expect(new Set(batch.map((item) => item.name)).size).toBe(batch.length);
      for (const item of batch) {
        names.add(item.name);
        kinds.add(item.kind);
        expect(Object.keys(item).sort()).toEqual(["cost", "kind", "name"]);
        const range = KIND_COST_RANGES[item.kind];
        expect(range).toBeDefined();
        if (!range) continue;
        expect(Number.isInteger(item.cost)).toBe(true);
        expect(item.cost).toBeGreaterThanOrEqual(range[0]);
        expect(item.cost).toBeLessThanOrEqual(range[1]);
      }
    }
    expect(names.size).toBeGreaterThanOrEqual(24);
    expect(Array.from(kinds).sort()).toEqual(Object.keys(KIND_COST_RANGES).sort());
  });

  it("同一个种子两次输出完全相同，且整个过程不调用 Math.random", () => {
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("generateIncoming 不应依赖 Math.random");
    });
    try {
      const first = generateIncoming(2026);
      const second = generateIncoming(2026);
      expect(first).toEqual(second);
      expect(first).toHaveLength(10);
      expect(generateIncoming(1)).not.toEqual(generateIncoming(2));
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("count 可少于 10，超过每章上限则封顶为 10，0 或负数返回空表", () => {
    const ten = generateIncoming(7);
    const three = generateIncoming(7, 3);
    expect(three).toHaveLength(3);
    expect(three).toEqual(ten.slice(0, 3));
    expect(generateIncoming(7, 99)).toHaveLength(10);
    expect(generateIncoming(7, 99)).toEqual(ten);
    expect(generateIncoming(7, 0)).toEqual([]);
    expect(generateIncoming(7, -3)).toEqual([]);
  });

  it("每章候选直接由章节号确定性生成，不改传入的店铺", () => {
    const shop = makeShop({ id: "chapter-shop" });
    const frozen = deepFreeze(shop);
    const before = copy(shop);
    const list = chapterIncoming(frozen, 12);
    expect(list).toHaveLength(10);
    expect(list).toHaveLength(SHOP_INCOMING_PER_CHAPTER);
    expect(list).toEqual(generateIncoming(12));
    expect(chapterIncoming(makeShelfShop(), 12)).toEqual(list);
    expect(copy(shop)).toEqual(before);
  });
});

describe("buyIncoming 进货", () => {
  const herb = { name: "止血草", kind: "药材", cost: 12 };

  it("新货进库房：件数、进价、类目齐全，不改入参并返回新状态", () => {
    const base = deepFreeze(makeShop());
    const before = copy(base);
    const result = buyIncoming(base, herb, 3);
    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.shop).not.toBe(base);
    expect(result.shop.warehouse).toEqual([
      { name: "止血草", kind: "药材", cost: 12, stock: 3 },
    ]);
    expect(result.shop.warehouse).not.toBe(base.warehouse);
    expect(totalStock(result.shop)).toBe(3);
    expect(copy(base)).toEqual(before);
  });

  it("同名货在库房合并库存，不新增重复条目", () => {
    const first = buyIncoming(makeShop(), herb, 3);
    const merged = buyIncoming(first.shop, herb, 2);
    expect(merged.ok).toBe(true);
    expect(merged.shop.warehouse).toHaveLength(1);
    expect(merged.shop.warehouse[0].stock).toBe(5);
    expect(merged.shop.warehouse[0].cost).toBe(12);
    expect(merged.shop.warehouse[0]).not.toBe(first.shop.warehouse[0]);
    expect(first.shop.warehouse[0].stock).toBe(3);
  });

  it("总库存刚好 120 件允许，再进 1 件或一次买超 120 件均拒绝并原样返回", () => {
    const maxed = buyIncoming(makeShop(), herb, SHOP_WAREHOUSE_CAP);
    expect(maxed.ok).toBe(true);
    expect(totalStock(maxed.shop)).toBe(120);

    const overByOne = buyIncoming(deepFreeze(maxed.shop), herb, 1);
    expect(overByOne.ok).toBe(false);
    expect(overByOne.reason).toBeTruthy();
    expect(overByOne.reason).toContain("120");
    expect(overByOne.shop).toBe(maxed.shop);
    expect(totalStock(maxed.shop)).toBe(120);

    const overFromEmpty = buyIncoming(makeShop(), { ...herb, name: "人参须", cost: 45 }, 121);
    expect(overFromEmpty.ok).toBe(false);
    expect(overFromEmpty.shop).not.toBe(maxed.shop);
    expect(totalStock(makeShop())).toBe(0);
  });

  it("120 件上限按库房 + 货架合计，不只数库房", () => {
    const withShelf = deepFreeze(customShop({ shelf: [shelfGood({ stock: 5 })] }));
    const toCap = buyIncoming(withShelf, herb, 115);
    expect(toCap.ok).toBe(true);
    expect(totalStock(toCap.shop)).toBe(120);
    const over = buyIncoming(withShelf, herb, 116);
    expect(over.ok).toBe(false);
    expect(over.reason).toBeTruthy();
    expect(over.shop).toBe(withShelf);
  });

  it("非法件数、非法进价、空名称或空类目均拒绝", () => {
    const base = deepFreeze(makeShop());
    for (const qty of [0, -1, 1.5, Number.NaN]) {
      const result = buyIncoming(base, herb, qty);
      expect(result.ok).toBe(false);
      expect(result.reason).toBeTruthy();
      expect(result.shop).toBe(base);
    }
    for (const cost of [0, -3, 1.5, Number.NaN]) {
      const result = buyIncoming(base, { ...herb, cost }, 1);
      expect(result.ok).toBe(false);
      expect(result.shop).toBe(base);
    }
    expect(buyIncoming(base, { ...herb, name: "  " }, 1).ok).toBe(false);
    expect(buyIncoming(base, { ...herb, kind: "" }, 1).ok).toBe(false);
    expect(totalStock(base)).toBe(0);
  });
});

describe("setPrice 定价", () => {
  const herb = { name: "止血草", kind: "药材", cost: 12 };

  it("合法价格写入库房条目；下限 1 与上限 9999999 都接受", () => {
    const stocked = buyIncoming(makeShop(), herb, 3).shop;
    const frozen = deepFreeze(stocked);
    const before = copy(stocked);
    const priced = setPrice(frozen, "止血草", 29);
    expect(priced).not.toBe(frozen);
    expect(priced.warehouse[0].price).toBe(29);
    expect(priced.warehouse[0].stock).toBe(3);
    expect(frozen.warehouse[0].price).toBeUndefined();
    expect(copy(stocked)).toEqual(before);

    expect(setPrice(priced, "止血草", 1).warehouse[0].price).toBe(1);
    expect(setPrice(priced, "止血草", 9_999_999).warehouse[0].price).toBe(9_999_999);
    expect(priced.warehouse[0].price).toBe(29);
  });

  it("非法价格或查无此货时原样返回同一个对象", () => {
    const stocked = buyIncoming(makeShop(), herb, 3).shop;
    const priced = deepFreeze(setPrice(stocked, "止血草", 29));
    const before = copy(priced);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 10_000_000, "30" as unknown as number]) {
      expect(setPrice(priced, "止血草", bad)).toBe(priced);
    }
    expect(setPrice(priced, "不存在的货", 30)).toBe(priced);
    expect(copy(priced)).toEqual(before);
  });

  it("先定价后上架，货架条目自动带该售价；改价会同步库房与货架上的同名货", () => {
    const stocked = buyIncoming(makeShop(), herb, 3).shop;
    const priced = setPrice(stocked, "止血草", 29);
    const put = putOnShelf(priced, "止血草", 1);
    expect(put.ok).toBe(true);
    expect(put.shop.shelf[0].price).toBe(29);

    const repriced = setPrice(put.shop, "止血草", 35);
    expect(repriced).not.toBe(put.shop);
    expect(repriced.shelf[0].price).toBe(35);
    expect(repriced.warehouse[0].price).toBe(35);
    expect(put.shop.shelf[0].price).toBe(29);
  });
});

describe("putOnShelf 上架", () => {
  const cloth = { name: "月白细纱", kind: "布匹", cost: 20 };

  it("从库房搬指定件数上架，带出成本、类目与定价，总库存不变，入参不被修改", () => {
    const priced = deepFreeze(setPrice(buyIncoming(makeShop(), cloth, 5).shop, "月白细纱", 50));
    const before = copy(priced);
    const first = putOnShelf(priced, "月白细纱", 2);
    expect(first.ok).toBe(true);
    expect(first.reason).toBeUndefined();
    expect(first.shop.shelf).toEqual([
      { name: "月白细纱", kind: "布匹", cost: 20, price: 50, stock: 2 },
    ]);
    expect(first.shop.warehouse[0].stock).toBe(3);
    expect(totalStock(first.shop)).toBe(5);
    expect(shelfCount(first.shop)).toBe(1);
    expect(copy(priced)).toEqual(before);
  });

  it("同名货再次上架只合并货架库存，不占新货位；库房清零后移除条目", () => {
    const priced = setPrice(buyIncoming(makeShop(), cloth, 5).shop, "月白细纱", 50);
    const first = putOnShelf(priced, "月白细纱", 2);
    const second = putOnShelf(first.shop, "月白细纱", 2);
    expect(second.ok).toBe(true);
    expect(second.shop.shelf).toHaveLength(1);
    expect(second.shop.shelf[0].stock).toBe(4);
    expect(second.shop.warehouse[0].stock).toBe(1);

    const third = putOnShelf(second.shop, "月白细纱", 1);
    expect(third.ok).toBe(true);
    expect(third.shop.warehouse).toEqual([]);
    expect(third.shop.shelf[0].stock).toBe(5);
    expect(shelfCount(third.shop)).toBe(1);
    expect(totalStock(third.shop)).toBe(5);
  });

  it("未定过价的新货上架时按进价两倍生成默认标价", () => {
    const fresh = buyIncoming(makeShop(), { name: "粗陶碗", kind: "杂货", cost: 4 }, 2).shop;
    const put = putOnShelf(fresh, "粗陶碗", 1);
    expect(put.ok).toBe(true);
    expect(put.shop.shelf[0].price).toBe(8);
    expect(put.shop.shelf[0].cost).toBe(4);
  });

  it("缺货、数量超过库房库存或件数非法时拒绝并原样返回", () => {
    const priced = deepFreeze(setPrice(buyIncoming(makeShop(), cloth, 5).shop, "月白细纱", 50));
    const over = putOnShelf(priced, "月白细纱", 6);
    expect(over.ok).toBe(false);
    expect(over.reason).toBeTruthy();
    expect(over.shop).toBe(priced);
    const missing = putOnShelf(priced, "没有的货", 1);
    expect(missing.ok).toBe(false);
    expect(missing.shop).toBe(priced);
    for (const qty of [0, -2, 1.2]) {
      const bad = putOnShelf(priced, "月白细纱", qty);
      expect(bad.ok).toBe(false);
      expect(bad.shop).toBe(priced);
      expect(bad.reason).toBeTruthy();
    }
    expect(totalStock(priced)).toBe(5);
    expect(priced.shelf).toEqual([]);
  });

  it("15 个货位已满时，新商品名被拒绝；已在货架上的同名货仍可继续上架合并", () => {
    const filled = roundArrivals(makeShop(), 99, 100);
    const full = filled.shop;
    expect(filled.arrived).toHaveLength(15);
    expect(shelfCount(full)).toBe(15);
    const onShelf = new Set(full.shelf.map((goods) => goods.name));

    let candidateName: string | undefined;
    for (let round = 1; round <= 20 && !candidateName; round += 1) {
      candidateName = generateIncoming(round).find((item) => !onShelf.has(item.name))?.name;
    }
    expect(candidateName).toBeDefined();
    if (!candidateName) return;
    const candidate = generateIncoming(99)
      .concat(...Array.from({ length: 20 }, (_, index) => generateIncoming(index + 1)))
      .find((item) => item.name === candidateName);
    expect(candidate).toBeDefined();
    if (!candidate) return;

    const stockedFull = buyIncoming(full, candidate, 1).shop;
    const rejected = putOnShelf(stockedFull, candidate.name, 1);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toContain("15");
    expect(rejected.shop).toBe(stockedFull);
    expect(shelfCount(rejected.shop)).toBe(15);

    const existing = full.shelf[0];
    const stockedExisting = buyIncoming(full, {
      name: existing.name,
      kind: existing.kind,
      cost: existing.cost,
    }, 1).shop;
    const merged = putOnShelf(stockedExisting, existing.name, 1);
    expect(merged.ok).toBe(true);
    expect(shelfCount(merged.shop)).toBe(15);
    expect(merged.shop.shelf.find((goods) => goods.name === existing.name)?.stock).toBe(existing.stock + 1);
    expect(totalStock(merged.shop)).toBe(totalStock(stockedExisting));
  });
});

describe("takeOffShelf 下架回库", () => {
  const cloth = { name: "月白细纱", kind: "布匹", cost: 20 };

  it("从货架退回库房：货架减、库房加、总库存不变，原标价随货保留", () => {
    const priced = setPrice(buyIncoming(makeShop(), cloth, 5).shop, "月白细纱", 50);
    const put = deepFreeze(putOnShelf(priced, "月白细纱", 2).shop);
    const before = copy(put);

    const backOne = takeOffShelf(put, "月白细纱", 1);
    expect(backOne.ok).toBe(true);
    expect(backOne.reason).toBeUndefined();
    expect(backOne.shop.shelf[0].stock).toBe(1);
    expect(backOne.shop.warehouse[0].stock).toBe(4);
    expect(backOne.shop.warehouse[0].price).toBe(50);
    expect(totalStock(backOne.shop)).toBe(5);
    expect(copy(put)).toEqual(before);

    const backAll = takeOffShelf(backOne.shop, "月白细纱", 1);
    expect(backAll.ok).toBe(true);
    expect(backAll.shop.shelf).toEqual([]);
    expect(shelfCount(backAll.shop)).toBe(0);
    expect(backAll.shop.warehouse[0].stock).toBe(5);
    expect(backAll.shop.warehouse[0].price).toBe(50);

    const again = putOnShelf(backAll.shop, "月白细纱", 1);
    expect(again.ok).toBe(true);
    expect(again.shop.shelf[0].price).toBe(50);
  });

  it("货架缺货、数量超过货架库存或件数非法时拒绝并原样返回", () => {
    const priced = setPrice(buyIncoming(makeShop(), cloth, 5).shop, "月白细纱", 50);
    const put = deepFreeze(putOnShelf(priced, "月白细纱", 2).shop);
    const missing = takeOffShelf(put, "没有的货", 1);
    expect(missing.ok).toBe(false);
    expect(missing.shop).toBe(put);
    expect(missing.reason).toBeTruthy();

    const over = takeOffShelf(put, "月白细纱", 3);
    expect(over.ok).toBe(false);
    expect(over.shop).toBe(put);
    expect(over.reason).toBeTruthy();

    for (const qty of [0, -1, 0.5]) {
      const bad = takeOffShelf(put, "月白细纱", qty);
      expect(bad.ok).toBe(false);
      expect(bad.shop).toBe(put);
    }
    expect(totalStock(put)).toBe(5);
    expect(put.shelf[0].stock).toBe(2);
  });

  it("回库后库房超过 120 件则拒绝；刚好到 120 件允许", () => {
    const boundary = customShop({
      warehouse: [{ name: "茯苓片", kind: "药材", cost: 16, stock: 118, price: 30 }],
      shelf: [shelfGood({ name: "青钢长剑", stock: 2 })],
    });
    const allowed = takeOffShelf(deepFreeze(boundary), "青钢长剑", 2);
    expect(allowed.ok).toBe(true);
    expect(allowed.shop.shelf).toEqual([]);
    expect(allowed.shop.warehouse.find((goods) => goods.name === "青钢长剑")?.stock).toBe(2);
    expect(totalStock(allowed.shop)).toBe(120);

    const fullWarehouse = deepFreeze(customShop({
      warehouse: [{ name: "茯苓片", kind: "药材", cost: 16, stock: 120, price: 30 }],
      shelf: [shelfGood({ stock: 1 })],
    }));
    const rejected = takeOffShelf(fullWarehouse, "青钢长剑", 1);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toContain("120");
    expect(rejected.shop).toBe(fullWarehouse);
    expect(totalStock(fullWarehouse)).toBe(121);
  });
});

describe("refundItem 退货回收三成", () => {
  it("从库房退一件：退回 round(cost × 30%)，只在成功时减少一件，输入不变", () => {
    const base = deepFreeze(buyIncoming(makeShop(), { name: "陈皮", kind: "药材", cost: 35 }, 2).shop);
    const before = copy(base);
    const first = refundItem(base, "陈皮");
    expect(first.ok).toBe(true);
    expect(first.refund).toBe(11);
    expect(first.refund).toBe(Math.round(35 * SHOP_REFUND_RATE));
    expect(first.shop.warehouse[0].stock).toBe(1);
    expect(totalStock(first.shop)).toBe(1);
    expect(copy(base)).toEqual(before);

    const second = refundItem(first.shop, "陈皮");
    expect(second.ok).toBe(true);
    expect(second.refund).toBe(11);
    expect(second.shop.warehouse).toEqual([]);
    expect(totalStock(second.shop)).toBe(0);
  });

  it("库房没有时从货架退一件，货架清零即移除；15 文成本按四舍五入退 5 文", () => {
    const shelfOnly = deepFreeze(customShop({
      shelf: [shelfGood({ name: "茯苓片", kind: "药材", cost: 15, price: 30, stock: 1 })],
    }));
    const result = refundItem(shelfOnly, "茯苓片");
    expect(result.ok).toBe(true);
    expect(result.refund).toBe(5);
    expect(result.shop.shelf).toEqual([]);
    expect(result.shop.warehouse).toEqual([]);
    expect(shelfOnly.shelf[0].stock).toBe(1);
  });

  it("库房与货架都有同名货时优先退库房那件，货架件数暂不动", () => {
    const both = deepFreeze(customShop({
      warehouse: [{ name: "陈皮", kind: "药材", cost: 15, stock: 1 }],
      shelf: [shelfGood({ name: "陈皮", kind: "药材", cost: 15, price: 30, stock: 1 })],
    }));
    const result = refundItem(both, "陈皮");
    expect(result.ok).toBe(true);
    expect(result.refund).toBe(5);
    expect(result.shop.warehouse).toEqual([]);
    expect(result.shop.shelf[0].stock).toBe(1);
    expect(totalStock(result.shop)).toBe(1);
    expect(totalStock(both)).toBe(2);
  });

  it("查无此货时 ok=false、refund=0、原样返回 shop", () => {
    const shop = deepFreeze(makeShelfShop());
    const result = refundItem(shop, "不存在的货");
    expect(result.ok).toBe(false);
    expect(result.refund).toBe(0);
    expect(result.shop).toBe(shop);
  });
});

describe("grantDiscount / sellToCustomer 折扣、售卖与分成", () => {
  const sword = "青钢长剑";

  it("无折扣时按 price × qty 实收，按 share 拆分；售出后减库存，归零即下架", () => {
    const shop = deepFreeze(makeShelfShop({ price: 100, stock: 3, share: 0.3 }));
    const before = copy(shop);
    const sale = sellToCustomer(shop, sword, 2);
    expect(sale.ok).toBe(true);
    expect(sale.revenue).toBe(200);
    expect(sale.playerShare).toBe(60);
    expect(sale.storeShare).toBe(140);
    expect(sale.playerShare + sale.storeShare).toBe(sale.revenue);
    expect(sale.shop).not.toBe(shop);
    expect(sale.shop.shelf[0].stock).toBe(1);
    expect(totalStock(sale.shop)).toBe(1);
    expect(copy(shop)).toEqual(before);

    const cleared = sellToCustomer(makeShelfShop({ price: 50, stock: 2, share: 1 }), sword, 2);
    expect(cleared.ok).toBe(true);
    expect(cleared.revenue).toBe(100);
    expect(cleared.shop.shelf).toEqual([]);
    expect(shelfCount(cleared.shop)).toBe(0);
    expect(totalStock(cleared.shop)).toBe(0);
  });

  it("share 落在 0、0.25、1 时分成正确；自任未填 share 拿全款，NPC 店长未填 share 不分给玩家", () => {
    const half = sellToCustomer(makeShelfShop({ price: 100, stock: 2, share: 0.25 }), sword, 2);
    expect(half.revenue).toBe(200);
    expect(half.playerShare).toBe(50);
    expect(half.storeShare).toBe(150);

    const self = sellToCustomer(makeShelfShop({ price: 100, stock: 1, owner: "player" }), sword, 1);
    expect(self.playerShare).toBe(100);
    expect(self.storeShare).toBe(0);

    const agent = sellToCustomer(makeShelfShop({ price: 100, stock: 1, owner: "柳掌柜" }), sword, 1);
    expect(agent.playerShare).toBe(0);
    expect(agent.storeShare).toBe(100);

    const full = sellToCustomer(makeShelfShop({ price: 100, stock: 1, share: 1 }), sword, 1);
    expect(full.playerShare).toBe(100);
    expect(full.storeShare).toBe(0);

    const none = sellToCustomer(makeShelfShop({ price: 100, stock: 1, share: 0 }), sword, 1);
    expect(none.playerShare).toBe(0);
    expect(none.storeShare).toBe(100);
  });

  it("缺货、查无此货或件数非法时失败，实收与分成全为 0，原样返回 shop", () => {
    const shop = deepFreeze(makeShelfShop({ price: 100, stock: 1, share: 0.5 }));
    for (const qty of [0, -1, 1.5, 2]) {
      const result = sellToCustomer(shop, sword, qty);
      expect(result.ok).toBe(false);
      expect(result.revenue).toBe(0);
      expect(result.storeShare).toBe(0);
      expect(result.playerShare).toBe(0);
      expect(result.shop).toBe(shop);
    }
    const missing = sellToCustomer(shop, "没有的货", 1);
    expect(missing.ok).toBe(false);
    expect(missing.revenue).toBe(0);
    expect(missing.shop).toBe(shop);
    expect(shop.shelf[0].stock).toBe(1);
  });

  it("grantDiscount 设定 factor 与 untilChapter=chapter+12，覆盖旧折扣，不改入参", () => {
    const base = deepFreeze(makeShelfShop({ price: 100, stock: 5, share: 0.4, chapter: 3 }));
    const before = copy(base);
    const granted = grantDiscount(base, 0.8, 4);
    expect(granted).not.toBe(base);
    expect(granted.discount).toEqual({ factor: 0.8, untilChapter: 16 });
    expect(granted.discount?.untilChapter).toBe(4 + SHOP_DISCOUNT_CHAPTERS);
    expect(base.discount).toBeNull();
    expect(copy(base)).toEqual(before);

    const overwritten = grantDiscount(granted, 0.1, 10);
    expect(overwritten.discount).toEqual({ factor: 0.1, untilChapter: 22 });
    expect(granted.discount).toEqual({ factor: 0.8, untilChapter: 16 });
  });

  it("八折在 chapter <= untilChapter 时生效（含边界章），超过后失效恢复原价", () => {
    const base = deepFreeze(makeShelfShop({ price: 100, stock: 5, share: 0.4, chapter: 3 }));
    const granted = deepFreeze(grantDiscount(base, 0.8, 4)); // 有效至第 16 章

    const active = sellToCustomer(granted, sword, 2, 16);
    expect(active.ok).toBe(true);
    expect(active.revenue).toBe(160);
    expect(active.playerShare).toBe(64);
    expect(active.storeShare).toBe(96);
    expect(active.playerShare + active.storeShare).toBe(active.revenue);
    expect(active.shop.shelf[0].stock).toBe(3);

    const expired = sellToCustomer(granted, sword, 2, 17);
    expect(expired.ok).toBe(true);
    expect(expired.revenue).toBe(200);
    expect(expired.playerShare).toBe(80);
    expect(expired.storeShare).toBe(120);
    expect(expired.shop.shelf[0].stock).toBe(3);
    expect(granted.shelf[0].stock).toBe(5);
  });

  it("一折气运：100 文实收 10 文，并按份子拆分", () => {
    const granted = grantDiscount(makeShelfShop({ price: 100, stock: 3, share: 0.5 }), 0.1, 5);
    expect(granted.discount).toEqual({ factor: 0.1, untilChapter: 17 });
    const sale = sellToCustomer(granted, sword, 1, 5);
    expect(sale.ok).toBe(true);
    expect(sale.revenue).toBe(10);
    expect(sale.playerShare).toBe(5);
    expect(sale.storeShare).toBe(5);
    expect(sale.shop.shelf[0].stock).toBe(2);
  });

  it("省略第四个参数时以 chapterOpened 兜底判断：开业章仍在有效期内则打折，已过则原价", () => {
    const granted = grantDiscount(makeShelfShop({ price: 100, stock: 2, share: 0.5, chapter: 3 }), 0.8, 4);
    const fallbackActive = sellToCustomer(granted, sword, 1);
    expect(fallbackActive.revenue).toBe(80);

    const fallbackExpired: ShopState = {
      ...granted,
      discount: { factor: 0.8, untilChapter: 2 },
    };
    const noDiscount = sellToCustomer(fallbackExpired, sword, 1);
    expect(noDiscount.revenue).toBe(100);
    expect(noDiscount.playerShare).toBe(50);
  });

  it("非法 factor 或非有限 chapter 不产生新折扣，原样返回", () => {
    const base = deepFreeze(makeShelfShop());
    expect(grantDiscount(base, 0.5 as unknown as 0.1 | 0.8, 3)).toBe(base);
    expect(grantDiscount(base, 0.8, Number.NaN)).toBe(base);
    expect(grantDiscount(base, 0.8, Number.POSITIVE_INFINITY)).toBe(base);
    expect(base.discount).toBeNull();
  });

  it("折后实收与分成按分规整，不出现浮点长尾，两份之和守恒", () => {
    const granted = grantDiscount(makeShelfShop({ price: 99, stock: 1, share: 0.3 }), 0.8, 1);
    const sale = sellToCustomer(granted, sword, 1, 1);
    expect(sale.revenue).toBe(79.2);
    expect(sale.playerShare).toBe(23.76);
    expect(sale.storeShare).toBe(55.44);
    expect(sale.playerShare + sale.storeShare).toBeCloseTo(sale.revenue, 10);
  });
});

describe("pawnValue 典当估值", () => {
  it("按成本一半四舍五入", () => {
    expect(pawnValue(10)).toBe(5);
    expect(pawnValue(11)).toBe(6);
    expect(pawnValue(25)).toBe(13);
    expect(pawnValue(1)).toBe(1);
    expect(pawnValue(0)).toBe(0);
    expect(pawnValue(75)).toBe(Math.round(75 * SHOP_PAWN_RATE));
  });
});

describe("roundArrivals 每轮到店", () => {
  it("默认到店 5 件、每件 1 件库存，标价为进价两倍；新状态与 arrived 条目互不共享，结果确定可重放", () => {
    const base = deepFreeze(makeShop());
    const before = copy(base);
    const first = roundArrivals(base, 21);
    expect(first.arrived).toHaveLength(SHOP_ARRIVALS_PER_ROUND);
    expect(first.arrived).toHaveLength(5);
    expect(first.shop).not.toBe(base);
    expect(shelfCount(first.shop)).toBe(5);
    expect(totalStock(first.shop)).toBe(5);
    expect(new Set(first.shop.shelf.map((goods) => goods.name)).size).toBe(5);
    for (const goods of first.arrived) {
      expect(goods.stock).toBe(1);
      expect(goods.price).toBe(goods.cost * 2);
      const onShelf = first.shop.shelf.find((item) => item.name === goods.name);
      expect(onShelf).toEqual(goods);
      expect(onShelf).not.toBe(goods);
    }
    expect(copy(base)).toEqual(before);
    const replay = roundArrivals(base, 21);
    expect(replay).toEqual(first);
  });

  it("同一轮次重复到货时同名合并库存，不新增货位；arrived 仍只记本次新增的 1 件", () => {
    const first = roundArrivals(makeShop(), 21);
    const second = roundArrivals(first.shop, 21);
    expect(second.arrived.map((goods) => goods.name)).toEqual(first.arrived.map((goods) => goods.name));
    expect(second.arrived).toHaveLength(5);
    expect(second.arrived.every((goods) => goods.stock === 1)).toBe(true);
    expect(shelfCount(second.shop)).toBe(5);
    expect(second.shop.shelf.every((goods) => goods.stock === 2)).toBe(true);
    expect(totalStock(second.shop)).toBe(10);
    expect(totalStock(first.shop)).toBe(5);
  });

  it("count 可指定较少件数；0 件不到货；想一次取超过 15 件时受货位上限约束只会上架 15 种", () => {
    const three = roundArrivals(makeShop(), 7, 3);
    expect(three.arrived).toHaveLength(3);
    expect(totalStock(three.shop)).toBe(3);
    const none = roundArrivals(makeShop(), 7, 0);
    expect(none.arrived).toEqual([]);
    expect(totalStock(none.shop)).toBe(0);

    const many = roundArrivals(makeShop(), 99, 100);
    expect(many.arrived).toHaveLength(SHOP_SHELF_CAP);
    expect(shelfCount(many.shop)).toBe(15);
    expect(totalStock(many.shop)).toBe(15);
    expect(new Set(many.arrived.map((goods) => goods.name)).size).toBe(15);
  });

  it("15 个货位全满时，本轮随机到的 5 个新商品名全部被跳过，原样返回 shop", () => {
    const arrivalsAtOne = generateIncoming(1, SHOP_ARRIVALS_PER_ROUND).map((item) => item.name);
    const blockedNames = new Set(arrivalsAtOne);
    const filler: ShopGoods[] = [];
    for (let round = 2; round <= 100 && filler.length < 15; round += 1) {
      for (const item of generateIncoming(round)) {
        if (!blockedNames.has(item.name) && !filler.some((goods) => goods.name === item.name)) {
          filler.push({ name: item.name, kind: item.kind, cost: item.cost, price: item.cost * 2, stock: 1 });
        }
        if (filler.length === 15) break;
      }
    }
    expect(filler).toHaveLength(15);
    const full = deepFreeze(customShop({ shelf: filler }));

    const blocked = roundArrivals(full, 1, 5);
    expect(blocked.arrived).toEqual([]);
    expect(blocked.shop).toBe(full);
    expect(shelfCount(full)).toBe(15);
    expect(totalStock(full)).toBe(15);
  });

  it("总库存只剩 2 件余量时只收入前 2 件到货，达到 120 件后再到货全部停止", () => {
    const stocked = buyIncoming(makeShop(), { name: "陈皮", kind: "药材", cost: 10 }, 118).shop;
    const partial = roundArrivals(stocked, 21, 5);
    expect(partial.arrived).toHaveLength(2);
    expect(partial.arrived.every((goods) => goods.stock === 1)).toBe(true);
    expect(totalStock(partial.shop)).toBe(120);
    expect(shelfCount(partial.shop)).toBe(2);
    expect(totalStock(stocked)).toBe(118);

    const full = roundArrivals(partial.shop, 22, 5);
    expect(full.arrived).toEqual([]);
    expect(full.shop).toBe(partial.shop);
    expect(totalStock(full.shop)).toBe(120);
    expect(shelfCount(full.shop)).toBe(2);
  });
});
