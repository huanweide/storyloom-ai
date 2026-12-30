import type { Context, Exchange } from "./battle-exchange";
import { capture, defenders, disband, theft } from "./sect-gate";
import { living, news, type SectWorld } from "./sect-state";
import type { Order } from "./orders";
import { appendEvent } from "./world-memory";

type Seat = Exchange["fighters"][number];
export type GateDefense = {
  orderId: string;
  intent: string;
  target?: string;
  fielded: string[];
  retired?: Pick<Seat,"id"|"name"|"hp"|"max"|"masked"|"side">[];
  subdued?: boolean;
};
export type GateBattle = Exchange;
export type GateContext = Context & { siegeWrites?: Record<string, Record<string, unknown>> };

export function defend(
  c: GateContext,
  b: GateBattle,
  seat: (c: Context, n: string, side: "right", i: number) => Seat,
  who: (c: Context, f: Seat) => string,
) {
  const fight = b.defense;
  if (!fight) return;
  const w: SectWorld = {
    ext: c.ext as SectWorld["ext"],
    sheets: c.sheets,
    items: c.items as SectWorld["items"],
    me: c.me,
    session: c.sessionId,
    round: c.round,
    day: c.ext.clock?.day || 1,
  };
  const o: Order | undefined = w.ext.orders?.find((x) => x.id === fight.orderId);
  if (!o?.society || !o.base || o.base !== b.place || w.ext.places?.current !== o.base || w.ext.journey)
    throw Error("山门战局已变");
  const player = b.fighters.find((f) => f.ref === b.owner)!;
  const present = player.hp > 0 && !player.out && !b.result;
  const reserves = present ? defenders(w, o).filter((n) => !fight.fielded.includes(n)) : [];
  for (let i = 1; i < b.fighters.length; i++) {
    const f = b.fighters[i];
    if (f.hp > 0 && !f.out) continue;
    const name = who(c, f),
      card = w.sheets[name];
    if (!f.out && living(card) && card.orderId === o.id && !card.injured) {
      if (name === fight.target) fight.subdued = true;
      const killed = fight.intent === "屠宗";
      const change = killed
        ? { dead: true, alive: false, onGuard: false, currentStatus: "dead" }
        : { injured: true, onGuard: false };
      Object.assign(card, change);
      (c.siegeWrites ??= {})[name] = change;
      const line = f.name + (killed ? "战死于山门。" : "负伤退下。");
      w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
        kind: "panel",
        source: "panel",
        action: killed ? "kill" : "attack",
        outcome: "completed",
        who: [c.me, name],
        knownBy: [c.me, ...defenders(w, o)],
        line,
        round: w.round,
        turnId: null,
      });
      b.rounds.at(-1)?.events?.push(line);
    }
    const next = reserves.shift();
    if (!next) continue;
    // 记录离场时向玩家展示的身份。候补名单只留在服务端。
    const { id, hp, max, masked, side } = f;
    (fight.retired ??= []).push({ id, name:f.name, hp, max, masked, side });
    const replacement = seat(c, next, "right", i);
    replacement.id = "r" + fight.fielded.length;
    fight.fielded.push(next);
    b.fighters[i] = replacement;
    b.queue.push(replacement.id);
    (b.notice ??= []).push({ id: replacement.id, text: replacement.name + "赶来守山" });
    b.rounds.at(-1)?.events?.push(replacement.name + "补入战阵。");
  }
  disband(w, o);
  if (!present || b.fighters.some((f) => f.side === "right" && f.hp > 0 && !f.out)) return;
  const target = fight.target;
  if (["窃银", "窃料", "盗宝"].includes(fight.intent)) {
    let report = "库中未寻得所求。";
    try {
      report = theft(w, o, c.me, fight.intent, "");
      c.inventoryChanged = true;
      c.siegeWrites ??= {};
    } catch {
      /* 守卫倒下并不保证库中仍有货。 */
    }
    news(o, report);
    b.rounds.at(-1)?.events?.push(report);
  }
  if (
    fight.intent === "擒人" &&
    target &&
    fight.subdued &&
    living(w.sheets[target]) &&
    !w.sheets[target].battleCaptive
  ) {
    capture(w, o, c.me, target);
    (c.siegeWrites ??= {})[target] = {
      ...c.siegeWrites?.[target],
      battleCaptive: w.sheets[target].battleCaptive,
      onGuard: false,
    };
    c.inventoryChanged = true;
    news(o, "来人擒走了守山弟子。");
  }
}
