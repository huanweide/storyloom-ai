/** 公共居民专用头像，固定剧情角色和玩家存档的头像不参与选取。 */
export const CITY_PORTRAIT_COUNTS = { male: 6, female: 6 } as const;

/** 传入同一性别内的稳定人物编号。居民换地点或列表重排后仍沿用原头像。 */
export function cityPortrait(gender: "male" | "female", index: number): string {
  const group = gender === "female" ? "female" : "male";
  const count = CITY_PORTRAIT_COUNTS[group];
  const id = Number.isFinite(index) ? Math.trunc(index) : 0;
  const slot = ((id % count) + count) % count;
  return `/weaver/ward/city/${group}-${slot}.webp`;
}
