import { cleanPlaceName } from "./place-ledger";

export type IntelTrip = { session:string; destination:string; origin:string; party:string[] };
type Statement = { claim:string; about:string; destination?:string };

// 只用公开口供定位。内情、付款物品和人名不能补出隐藏地点。
export function destinationOf(clue:Statement, known:string[]) {
  const explicit = cleanPlaceName(clue.destination);
  if (explicit && clue.claim.includes(explicit) && !/^(未知|不详|某处|这里|那里|无|附近)$/.test(explicit)) return explicit;
  const hits = known.filter(k => k && clue.claim.includes(k));
  const unique = hits.filter(k => !hits.some(other => other !== k && other.includes(k)));
  return unique.length === 1 ? unique[0] : "";
}

export function chooseParty(raw:unknown, available:string[]):string[] | null {
  if (!Array.isArray(raw) || raw.length > 4 || new Set(raw).size !== raw.length) return null;
  return raw.every(x => typeof x === "string" && available.includes(x)) ? raw : null;
}

export function readTrip(raw:unknown):IntelTrip | undefined {
  if (!raw || typeof raw !== "object") return;
  const { session, destination, origin, party } = raw as IntelTrip;
  if (!session || typeof session !== "string" || !cleanPlaceName(destination) ||
      !Array.isArray(party) || party.length > 4 || !party.every(n => typeof n === "string" && n.trim())) return;
  return {session, destination:cleanPlaceName(destination), origin:cleanPlaceName(origin), party};
}

export function checkSearch(trip:IntelTrip|undefined, session:string, current:string, available:string[]) {
  if (!trip || trip.session !== session) return "请先选择同行方式并出发。";
  if (trip.destination !== current) return "已离开目的地，请重新前往。";
  if (!chooseParty(trip.party, available)) return "同伴已离队，请重新选择同行方式。";
  return "";
}

// 地点簿在赶路中仍可能保留上次位置，停靠地需与当前位置互相印证。
export function trailStatus(journey:unknown, current:string) {
  const stop = (journey as {waypoint?:unknown} | null)?.waypoint;
  return { travelling:!!journey, onRoad:!!journey && (!stop || stop!==current) };
}

export function readyToTravel(person:unknown) {
  const p = person as {dead?:boolean; pendingFinish?:unknown; relationState?:{dead?:boolean; imprisoned?:boolean};
    trainingState?:{fainted?:boolean;health?:number}} | null;
  return !!p && !p.dead && !p.relationState?.dead && !p.relationState?.imprisoned &&
    !p.pendingFinish && !p.trainingState?.fainted && (p.trainingState?.health ?? 100)>30;
}
