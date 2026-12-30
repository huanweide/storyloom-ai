import { isDeepNight, normalizeClock } from "./world-clock";
type Row = Record<string, any>;
export function canAttend(x?: Row) {
  return (
    !!x &&
    !x.dead &&
    x.alive !== false &&
    !x.relationState?.dead &&
    !x.relationState?.imprisoned &&
    !x.imprisoned &&
    !x.away &&
    !x.unavailable &&
    !x.trainingState?.fainted &&
    !x.rainCareer?.seat &&
    !x.minor &&
    !x.isMinor &&
    Number.parseInt(x.age, 10) >= 18
  );
}
// 花厅、访客名单和雅间只认一份当值记录，换时辰自然失效。
export function floorCast(ext: Row, me: string, sheets: Row) {
  const p = sheets[me]?.rainCareer || {},
    clock = normalizeClock(ext.clock),
    key = clock.day + "/" + clock.period;
  const active = p.hall?.key === key ? p.hall : {};
  const seat = p.seat?.name;
  const ready = (n: string) => n !== me && n !== seat && canAttend(sheets[n]) && !ext.partyMembers?.includes(n);
  const guests: string[] = (active.offers || []).filter(ready);
  const order =
    isDeepNight(clock.period) || clock.day % 3 === 1
      ? ["白蘅", "柳眠", "谢折枝"]
      : clock.period === 0
        ? ["谢折枝", "柳眠", "白蘅"]
        : ["柳眠", "白蘅", "谢折枝"];
  const stage: string =
    active.stage === me && !seat && ext.townVisit?.room === "hall"
      ? me
      : [active.stage, ...order].find((n) => n && ready(n) && !guests.includes(n)) || "";
  return { key, active, stage, guests, seat };
}
