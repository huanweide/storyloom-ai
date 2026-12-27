type Row = Record<string,any>;
export function streetSpot(s: Row, day: number, period: number) {
  if (s.metAt === day * 4 + period) return 0;
  const n = s.streetSlot < 0 ? s.streetSeed % 10 : s.streetSlot;
  const direction = n < 5 ? 1 : -1;
  const offset = (s.townOffset ?? 0) + Math.floor(day / 5) * 2;
  return (((n + direction * (day + period * 2 + Math.floor(day / 5)) + offset) % 5) + 5) % 5;
}
