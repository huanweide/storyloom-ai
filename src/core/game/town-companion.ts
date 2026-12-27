import { moveResidentIn, moveResidentOut, normalizeCourtyardState } from "./courtyard";
import { innCard } from "./inn-cast";
import { seedRelationState } from "./relation-state";
import { DEFAULT_SHOP_REGISTRY, normalizeShopRegistry, resolveActiveManager } from "./shop-registry";
import { normalizePartyMembers } from "./town-gameplay";

type Row = Record<string, any>;

/** 庭院抽屉和场内动作共用，原卡的关系进度、其他扩展字段保留。 */
export function residentSheet(sheet: Row, room: string, round: number): Row {
  const relationState = { ...sheet.relationState };
  if (room) {
    Object.assign(relationState, seedRelationState({ existing: sheet.relationState }), {
      courtyardRoom: room,
      courtyardAtRound: round,
    });
  } else {
    delete relationState.courtyardRoom;
    delete relationState.courtyardAtRound;
  }
  return { ...sheet, relationState, updatedAt: new Date().toISOString() };
}

function checkPerson(me: string, sheets: Row, name: string) {
  if (!name || name === me) throw Error("请指定同行的其他人");
  const sh = Object.hasOwn(sheets, name) && sheets[name];
  if (!sh || typeof sh !== "object" || Array.isArray(sh)) throw Error("名册里找不到此人");
  if (sh.dead || sh.alive === false || sh.relationState?.dead) throw Error("此人已经离世");
  if (sh.relationState?.imprisoned) throw Error("在押者不能随队行动");
  return sh;
}

function changeParty(ext: Row, name: string, join: boolean): string {
  const party = normalizePartyMembers(ext.partyMembers);
  if (join) {
    if (party.includes(name)) throw Error(name + "已在队伍中");
    const next = normalizePartyMembers([...party, name]);
    if (!next.includes(name)) throw Error("同行队伍已满");
    ext.partyMembers = next;
    return name + "答应与你同行";
  }
  if (!party.includes(name)) throw Error("此人没有随队");
  ext.partyMembers = party.filter((n) => n !== name);
  return name + "已先行离队";
}

/** 只改队伍、庭院和人物卡。时钟、记忆与落库由入口统一办理。 */
export function companionAct(
  ext: Row,
  me: string,
  sheets: Row,
  view: Row,
  op: string,
  target: string,
  room: string,
): string {
  const name = target.trim();
  const sh = checkPerson(me, sheets, name);
  const v = view.v;
  const job = v.street?.job;
  if (job?.added && job.lead === name) throw Error("请先办完或结束这趟临时同行");
  if (view.sleeping?.includes(name)) throw Error(name + "睡着了，请先唤醒");
  const home = normalizeCourtyardState(ext.courtyard, sheets);
  if (op === "recruit" || op === "depart") {
    if (!view.people?.includes(name)) throw Error("此人不在场");
    if (view.entry?.infiltrated) throw Error("潜入时不能商议同行");
    if (op === "recruit") {
      if (!v.venue || ["courtyard", "dungeon", "manor"].includes(v.venue) || view.entry?.outside)
        throw Error("请在酒楼或街坊碰面后再邀同行");
      if (home.rooms.some((r) => r.residents.includes(name))) throw Error("请先到庭院安排搬出");
      const trust = v.inn?.people?.[name]?.trust ?? v.city?.people?.[name]?.trust;
      if (!Number.isFinite(trust) || trust < 2) throw Error(name + "与你还不熟，交情达到 2 再来邀请");
    }
    return changeParty(ext, name, op === "recruit");
  }
  if (op !== "settle" && op !== "moveOut") throw Error("未知的同行安排");
  if (v.venue !== "courtyard" || home.stage !== "settled") throw Error("请先回到已接契的庭院");
  if (op === "settle" && !normalizePartyMembers(ext.partyMembers).includes(name))
    throw Error("请先邀请对方正式入队");
  const round = Math.max(1, Math.trunc(Number(view.round) || 1));
  const moved =
    op === "settle" ? moveResidentIn(home, name, room, round) : moveResidentOut(home, name, round);
  if (!moved.ok) throw Error(moved.error || "无法变更住处");
  sheets[name] = residentSheet(sh, op === "settle" ? room : "", round);
  ext.courtyard = moved.state;
  return moved.text || "住处已更新";
}

/** 旧商铺抽屉仍可直接邀请原掌柜。临时任命新居民为掌柜不能跳过交情检查。 */
export function marketPartyAct(
  ext: Row,
  me: string,
  sheets: Row,
  view: Row,
  op: "invite_party" | "leave_party",
  name: string,
) {
  const sh = checkPerson(me, sheets, name);
  const local=view.v.city?.people?.[name];
  const known = view.v.inn?.people?.[name] || (local?.last||local?.memory?.length||local?.trust);
  const keeper =
    DEFAULT_SHOP_REGISTRY.some((shop) => shop.managerName === name) ||
    (sh.isTownNpc === true && String(sh.role || "").endsWith("掌柜"));
  const regular =
    !known &&
    !innCard(name) &&
    sh.origin !== "town-resident" &&
    (["周伯", "陆青砚"].includes(name) ||
      (keeper &&
        Object.values(normalizeShopRegistry(ext.shopRegistry)).some(
          (shop) => shop.managerName === name && !resolveActiveManager(shop, sheets).vacant,
        )));
  if (regular) return changeParty(ext, name, op === "invite_party");
  return companionAct(ext, me, sheets, view, op === "invite_party" ? "recruit" : "depart", name, "");
}
