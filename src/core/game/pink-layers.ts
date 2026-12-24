/**
 * v3.79.1 · 粉偶衣层 ← 妆阁 attire.worn 的纯推导（core 层，不依赖 UI）。
 * 只有「穿着 / 松了松 / 半褪」算还挂着；state === "off" 或槽位空（无物）算脱掉。
 * 外披=甲胄|外袍；上衣=上衣|里衣；下裳=下装|内裤；鞋=鞋履；腿袜=腿袜。
 * 配饰：配饰槽有物则跟它；槽空且没脱过→展位默认饰套；脱过→空。
 */
export interface DollAttireWorn { name?: string; state?: string }
export interface DollAttireLike {
  worn?: Partial<Record<string, DollAttireWorn | undefined>>;
  off?: Partial<Record<string, string | undefined>>;
}
export type HosieryStyle = "none" | "stockings" | "socks";
export interface PinkShowcaseLayers {
  puffer: boolean;
  cardigan: boolean;
  skirt: boolean;
  shoes: boolean;
  hosiery: boolean;
  /** 知识库可替换占位腿袜样式：none=赤足；stockings=黑丝（art_stockings）；socks=白短袜（art_socks） */
  hosieryStyle: HosieryStyle;
  choker: boolean;
  accessory: boolean;
  nude: boolean;
  onCount: number;
  total: number;
}
export function inferHosieryStyle(name?: string, on?: boolean): HosieryStyle {
  if (!on) return "none";
  const n = String(name || "");
  if (/白.*袜|短袜|罗袜|棉袜|蕾丝袜|sock/i.test(n)) return "socks";
  return "stockings";
}
export const PINK_LAYER_OPTIONS: Array<{ id: "puffer" | "cardigan" | "skirt" | "accessory" | "shoes" | "hosiery"; label: string; cover: boolean }> = [
  { id: "puffer", label: "外披", cover: true },
  { id: "cardigan", label: "上衣", cover: true },
  { id: "skirt", label: "下裳", cover: true },
  { id: "accessory", label: "配饰", cover: false },
  { id: "shoes", label: "鞋", cover: true },
  { id: "hosiery", label: "腿袜", cover: true },
];

export function pinkLayersFromAttire(attire?: DollAttireLike | null): PinkShowcaseLayers {
  const base: PinkShowcaseLayers = { puffer: true, cardigan: true, skirt: true, shoes: true, hosiery: false, hosieryStyle: "none", choker: true, accessory: true, nude: false, onCount: 4, total: 5 };
  if (!attire) return base;
  const active = (slot: string): boolean => {
    const w = attire.worn?.[slot];
    return !!w && !!w.name && w.state !== "off";
  };
  const puffer = active("armor") || active("outer");
  const cardigan = active("top") || active("intimate");
  const skirt = active("bottom") || active("underwear");
  const shoes = active("shoes");
  const hosiery = active("hosiery");
  const hosieryStyle = inferHosieryStyle(attire.worn?.hosiery?.name, hosiery);
  const accessory = attire.worn?.accessory ? active("accessory") : !attire.off?.accessory;
  const cover = [puffer, cardigan, skirt, shoes, hosiery];
  const onCount = cover.filter(Boolean).length;
  return { puffer, cardigan, skirt, shoes, hosiery, hosieryStyle, choker: accessory, accessory, nude: onCount === 0, onCount, total: cover.length };
}
