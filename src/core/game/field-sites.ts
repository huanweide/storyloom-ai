/** 与展示层共用，保留原顺序及稳定标识。 */
export function divideSites<T>(sites: readonly T[]) {
  return { main: sites.slice(0, 5), near: sites.slice(5) };
}
