// 顺序为日景、夜景、入口徽章。每次进坊市只抽一次。
export const wardArt: Record<string, readonly [number,number,number]> = {
  palace:[17,16,22], inn:[57,60,46], manor:[15,75,12], homes:[25,51,26],
  market:[121,129,0], "merchant-street":[25,51,26], blackmarket:[14,35,76],
  "erotic-shop":[33,52,64], arena:[69,59,29], courtyard:[15,75,12],
  brothel:[57,60,46], dungeon:[80,81,78], workshop:[107,6,101], bank:[17,16,22], justice:[17,16,22],
  shop:[4,62,65], tea:[47,72,45], sword:[107,6,101], merchant:[25,51,26],
  cloth:[34,56,73], erotic:[33,52,64], black:[14,35,76], slave:[127,134,78],
};
export type WardLight = "day" | "night";
export function wardImage(place:string, light:WardLight | "badge") {
  // 巡守卫所公堂用专属 AI 公堂实景图（法官居中、左右真人差役与证人），不再借用钱庄内景
  if (place === "palace") return `/weaver/palace/${light}.svg`;
  if (place === "justice") {
    const f = light === "badge" ? "hall-badge" : light === "day" ? "hall-day" : "hall-night";
    return `/weaver/justice/${f}.webp`;
  }
  const ids = wardArt[place] ?? wardArt.market;
  return "/weaver/ward/" + ids[light === "badge" ? 2 : light === "day" ? 0 : 1] + ".webp";
}
