import { now, dateOf, post } from "./rain-books";
import { courtView } from "./rain-inner";
import {
  emptyBook,
  council,
  rankOf,
  seals,
  link,
  source,
  officer,
  requireRank,
  type Context,
  type Reply,
} from "./rain-command";
import {
  pressure,
  ambush,
  question,
  prepare,
  evidence,
  cleanup,
  dispatchSpy,
  gaps,
  targets,
} from "./rain-inquiry";
import { trainingView, privateTalk, workshop } from "./rain-training";
import type { RainState } from "./rain-house";
import type { Cabinet } from "./rain-intel";
import { spend } from "./rain-service";

import { normalizeJustice } from "./justice";
import { auctionView } from "./rain-auction-game";

import { normalizeClock, advanceClock } from "./world-clock";

export function commandView(s: RainState, state: Cabinet) {
  const h = state.hq || emptyBook();
  const rank = rankOf(state);
  const trusted = rank >= 2 && !!state.audience;
  const office = state.office;
  const captive = h.captives.filter((p) => !p.exit && s.ext.custody?.[p.name]?.place === "听雨楼·暗雨室");
  const available = targets(s).filter((n) => trusted || s.sheets[n]?.origin !== "rain-inner");
  const tasks =
    office?.orders
      .filter((o) => o.status === "在手" && o.end >= now(s))
      .map((o) => {
        const missing = gaps(h, o);
        const setup = h.setups[o.id] || {};
        const shift = (now(s) + o.target.charCodeAt(0)) % 2 === 0 ? "正值换班" : "下更换班";
        return {
          id: o.id,
          title: o.title,
          target: o.target,
          missing,
          ready: Object.values(setup),
          condition: o.checked
            ? [o.room, o.guard, shift, o.weakness, setup.alibi ? "已有席证" : "缺不在场证明"].join("，")
            : "尚未查清换班时辰",
          raided: o.raided,
        };
      }) || [];
  return {
    seal: seals[rank],
    targets: available,
    tasks,
    captives: captive,
    training: trainingView(s),
    meeting: trusted ? h.meeting : undefined,
    buildings: h.buildings,
    project: h.project,
    mandate: trusted ? h.mandate : undefined,
    openLoops: h.openLoops,
    terms: h.terms.slice(0, 5),
    leverage: h.leverage.map(({ id, title }) => ({ id, title })),
    holdings: h.holdings,
    pending: h.pending,
    notice: h.notice,
    favor: h.favor > 0,
    credit: h.supplies || 0,
    spies: h.spies.map((t) => ({ target: t.target, area: t.area, when: dateOf(t.due) })),
    cells: h.cells,
    host:courtView(s).find(p=>p.role==="楼主")?.name,
    members: trusted
      ? courtView(s).map((p) => ({
          name: p.name,
          label: p.label,
          skill: p.skill,
          role: p.role,
          image: p.image,
          action: p.action,
          lever: h.leverage.some((l) => l.about === p.name),
          wanted: s.sheets[p.name].core?.want as string,
          support: h.meeting?.allies.includes(p.name),
          bond: h.bonds[p.name]?.last,
        }))
      : [],
    hints: [...(office?.inquiries || []).map((q) => q.reason), ...h.openLoops].slice(0, 4),
  };
}
function reward(c: Context): Reply {
  const { s, id, text, h, office } = c;
  const o = office.orders.find((o) => o.id === id && o.status === "在手" && o.end >= now(s));
  if (!o || !o.evidence || o.fake || office.debt) throw Error("交不出一份能结的案卷。");
  const type = text.match(/额度|人情|把柄|印信|情报/)?.[0];
  if (!type) throw Error("先说好要换什么。");
  if (type === "额度") {
    post(s, "暗", "预留赏额", -o.pay, o.title);
    h.supplies = (h.supplies || 0) + o.pay;
  }
  if (type === "印信") {
    if (h.pass || c.state.audience) throw Error("你已有入楼的印信。");
    h.pass = o.id;
  }
  if (type === "人情") h.favor++;
  if (type === "把柄") h.leverage.push({ id: o.id, title: o.title, about: o.target, claim: o.evidence });
  if (type === "情报") source(s, h, "验印", o.title + " · " + o.weakness + "，" + o.guard + "。", o.target);
  if (!c.state.audience) h.rank = 1;
  h.clean = true;
  o.status = "办结";
  office.warrant = o.id;
  return { line: o.title + "已交卷，折作" + type + "，凭帖可见楼主。" };
}
function proceed(c: Context, lower: boolean): Reply {
  const { text, h, s, state } = c;
  if (lower) return ambush(c);
  if (/^(恐吓|挑衅|施压)/.test(text)) return pressure(c);
  if (/^查暗标/.test(text)) {
    requireRank(state);
    if (!h.buildings.includes("暗拍阁")) throw Error("要先开暗拍阁。");
    const by = officer(s, "裴砚");
    const receipt = auctionView({ ...s, items: s.items || [] }).ledger.find((r) => !r.voided && r.buyer);
    if (!receipt) throw Error("账上还没有交割过的拍品。");
    const claim =
      "第" +
      receipt.round +
      "回，" +
      receipt.name +
      "由" +
      receipt.buyer +
      "以" +
      receipt.price +
      receipt.currency +
      "接下。";
    source(s, h, "拍卖回执", claim, receipt.buyer);
    return { line: by + "摊开回执。" + claim, seen: [by] };
  }
  if (/^(私话|私会|双修|缔约)/.test(text)) return privateTalk(c);
  if (/^(审问|转为|招安|奖励|释放|放回|逼供|调教|给药|用刑|说服)/.test(text)) return question(c);
  if (/^(善后|平息风声|嫁祸|假证|反杀|买通|销案|毁证|赖账|跑路|谈判|赔钱|请.{1,24}出面)/.test(text))
    return cleanup(c);
  if (/^(派燕拾|探信|布桩|派驻|安插|监听|递暗号)/.test(text)) return dispatchSpy(c);
  if (/^(留作|封作|抵账|换软肋|封入暗标)/.test(text)) return evidence(c);
  if (/^(折赏|换赏)/.test(text)) return reward(c);
  if (/^(扮作|伪装|备下|准备|安排|托裴砚|请裴砚验|请林照雪护|路线|踩点|不在场)/.test(text)) return prepare(c);
  if (
    /^(议事|开会|召集|商议|拉拢|私下问|揭短|逼宫|换支持|拍板|定案|就这么办|通过|查账|掀桌|搁置|散会|拖时间|开工|复工|接洽|安置|请授|晋印|升印)/.test(
      text,
    )
  )
    return council(c);
  if (/等一更|候一更|过一更|歇一更/.test(text)) {
    const time = normalizeClock(s.ext.clock);
    const next = advanceClock(time, 1);
    if (state.tune === [s.session, time.day, time.period].join("/"))
      state.tune = [s.session, next.day, next.period].join("/");
    s.ext.clock = next;
    if (/歇/.test(text)) spend(s.sheets[s.me], -12);
    return { line: "窗外换了班。" };
  }
  const words = text.replace(/^我+(?:想|去|要|来|打算)?(?:先|再)?/, "").trim();
  if (words && words !== text) return proceed({ ...c, text: words }, false);
  if (
    /^(请|拿|给|让|分|先|撤|将|以|把|由)/.test(text) &&
    h.meeting?.status === "待议" &&
    !/教|学|练|招|病/.test(text)
  )
    return council(c);
  return workshop(c);
}
export function command(s: RainState, state: Cabinet, id: string, text: string, lower = false): Reply {
  if (!text?.trim()) throw Error("先写下要办的事。");
  const h = (state.hq ??= emptyBook());
  const office = (state.office ??= { orders: [], inquiries: [], debt: 0 });
  const heat = h.heat;
  const result = proceed({ s, state, h, office, id, text: text.trim().slice(0, 240) }, lower);
  if (h.heat > heat) {
    const justice = normalizeJustice(s.ext.justice);
    justice.attention = Math.min(100, justice.attention + (h.heat - heat) * 3);
    s.ext.justice = justice;
  }
  if (h.heat >= 6 && rankOf(state) > 1) {
    h.rank = 1;
    link(h, "外头风声太紧，楼主暂时收印");
  }
  return result;
}
