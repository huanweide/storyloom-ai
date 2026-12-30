import type { Order } from "./orders";
import { living, type SectWorld } from "./sect-state";
import { roomScene } from "./sect-scene";
import { isPlaceInsideTown } from "./town-travel";

type RequestSite = { room?: unknown; entry?: unknown; note?: unknown };
function free(w: SectWorld) {
  const me = w.sheets[w.me],
    battle = w.ext.battleMemory?.current;
  return (
    !!w.me &&
    living(me) &&
    !me.battleCaptive &&
    !me.captive &&
    !me.imprisoned &&
    !w.ext.journey &&
    !!w.ext.places?.current &&
    (!battle || !!battle.result)
  );
}
export function canFoundHere(w: SectWorld, place: unknown) {
  return (
    free(w) &&
    place === w.ext.places?.current &&
    !isPlaceInsideTown(String(place)) &&
    !w.sheets[w.me]?.orderId &&
    !w.ext.orders?.some((o) => o.base === place || o.sites.some((x) => x.name === place))
  );
}
export function canAskHere(w: SectWorld) {
  const v = w.ext.townVisit;
  const place = w.ext.places?.current || "";
  return (
    free(w) &&
    !!v &&
    (isPlaceInsideTown(place) || /[城镇县都]$/.test(place)) &&
    ((v.venue === "inn" && (!v.room || v.room === "lobby")) ||
      (v.venue === "market" && v.room === "board")) &&
    !v.night?.scene &&
    v.night?.access !== "outside"
  );
}
// 入口和请求同查一场战斗，避免同地切磋或别派冲突占用山门。
export function activeGateBattle(w: SectWorld, o: Order) {
  const battle = w.ext.battleMemory?.current;
  if (
    !battle?.defense ||
    battle.defense.orderId !== o.id ||
    battle.triggerRound !== w.round ||
    battle.result ||
    w.ext.journey ||
    !o.base ||
    battle.place !== o.base ||
    w.ext.places?.current !== o.base
  )
    return;
  return battle;
}

export function enterSect(w: SectWorld, o: Order, room: string, snapshot?: unknown) {
  if (!free(w)) throw Error("无法入内");
  const scene = roomScene(w, o, room, snapshot);
  const s = o.society!;
  const entry = crypto.randomUUID();
  s.presence = { entry, room, session: w.session, actor: w.me, round: w.round };
  return { entry, room, scene };
}

export function atBusiness(w: SectWorld, o: Order, action: string, body: RequestSite) {
  const s = o.society,
    visit = s?.presence;
  if (
    !s ||
    !visit ||
    visit.actor !== w.me ||
    visit.session !== w.session ||
    visit.round !== w.round ||
    body.entry !== visit.entry ||
    body.room !== visit.room ||
    !free(w) ||
    w.ext.places?.current !== o.base
  )
    return false;
  const room = visit.room,
    inside = w.sheets[w.me].orderId === o.id;
  if (action === "leaveRoom" || action === "scene") return true;
  if (action === "擒人" && !inside) {
    try {
      return roomScene(w, o, room).actors.some((a) => a.name === body.note);
    } catch {
      return false;
    }
  }
  if (room === "仓廪门外")
    return (
      !inside && ["窃银", "窃料", "盗宝"].includes(action) && s.buildings.some((b) => b.kind === "store")
    );
  if (room === "山门") {
    if (action === "scout") return true;
    return inside ? action === "recruit" : ["apply", "屠宗"].includes(action);
  }
  const b = s.buildings.find((x) => x.name === room);
  if (!b || s.fallen) return false;
  if (action === "return") return b.kind === "station";
  if (action === "answer")
    return b.kind === "hall" && !!s.cases.find((c) => c.actor === w.me && c.stage === "question");
  if (!inside) return false;
  if (action === "upgrade" || action === "repair") return body.note === room;
  if (b.state !== "营业") return false;
  if (action === "许愿" || action === "撤愿") {
    const kind =
      action === "许愿"
        ? String(body.note || "").split("：")[0]
        : s.petitions?.find((x) => x.by === w.me && x.stage === "待料")?.kind;
    if (kind === "衣甲") return b.kind === "tailor";
    if (kind === "功法") return b.kind === "library";
    return (kind === "兵器" || kind === "宝物" || kind === "器物") && b.kind === "forge";
  }
  switch (b.kind) {
    case "hall":
      return ["motion", "report", "dispatch", "recall", "planSite"].includes(action);
    case "store":
      return ["deposit", "revoke", "采买", "领宝"].includes(action);
    case "forge":
      return action === "craft";
    case "training":
      return action === "study";
    case "station":
      return action === "pass";
    default:
      return false;
  }
}
