import { planStudy, settleStudy, stockStudy, type StudyContext } from "./study";
import { madnessEcho, reverseBooks } from "./study-paths";
import { ownItem } from "./study-craft";
import { lessonsOf } from "./study-catalog";
import { exchange, now, post } from "./rain-books";
import { courtView } from "./rain-inner";
import { officerIn, requireRank, trust, bind, type Context, type Reply } from "./rain-command";
import { relationFor, type RainState } from "./rain-house";
import { spend } from "./rain-service";

import type { GameItem } from "./types";

export const prices: Record<string, number> = { 药草: 6, 布料: 8, 精铁: 12, 青菜: 5, 沉香: 9 };
export function carry(
  s: RainState,
  name: string,
  price: number,
  source: string,
  category = "other",
  from?: string,
) {
  const item = {
    name,
    quantity: 1,
    category,
    owner: s.me,
    price,
    source,
    acquiredRound: s.round,
    ...(from ? { from } : {}),
  };
  (s.items ??= []).push(item);
  return item;
}
export function owned(s: RainState) {
  return (s.items || []).filter((i) => ownItem(i, s.me) && i.category !== "currency" && i.category !== "quest");
}
export function consume(s: RainState, item: GameItem) {
  const index = s.items?.indexOf(item) ?? -1;
  if (index < 0 || !ownItem(item, s.me)) throw Error("这件东西不在你手上。");
  if (item.quantity > 1) item.quantity--;
  else s.items!.splice(index, 1);
}
const preferences: Record<string, string> = {
  shenzhaowei: "糖兔",
  lin: "对练",
  wen: "煎茶",
  pei: "对印",
  yan: "猜谜",
};
export function privateTalk(c: Context): Reply {
  const { s, state, h, id, text } = c;
  requireRank(state);
  const who = officerIn(s, text) || courtView(s).find((p) => p.name === id);
  if (!who) throw Error("先找一位在场的人。");
  const { name, art } = who;
  const card = s.sheets[name],
    me = s.sheets[s.me];
  const seen = [name],
    like = preferences[art],
    old = h.bonds[name];
  const intimate = /双修|私会|调情|露出|足技|试衣|侍奉|缔约|婚约/.test(text);
  const willing = [card, me].every(
    (p) =>
      Number(p.ageYears || p.age) >= 18 &&
      !p.minor &&
      !p.imprisoned &&
      p.consent !== false &&
      p.relationState?.consent !== false &&
      !p.unconscious &&
      !p.trainingState?.fainted,
  );
  const willingNow = willing && !card.relationState?.hostile && relationFor(s, name).axes.trust >= 1;
  if (intimate && !willingNow) return { seen, line: name + "收回手。“这件事，我还没应下。”" };
  if (intimate && /双修|私会/.test(text) && !h.buildings.includes("密室")) throw Error("还没有单独说话的静处。");
  let line = who.label + "低声道：“改日有空，一起" + like + "吧。”";
  if (text.includes(like)) line = who.label + "应了你的" + like + "之约，约定此事只在两人之间说。";
  if (intimate) line = who.label + "亲口应下，随你移到屏风后。“我说停，就停。”";
  if (/婚约|缔约/.test(text)) {
    if (!old || relationFor(s, name).axes.trust < 3 || old.promise) throw Error("这份婚书还缺两人的心意。");
    line = who.label + "收下信物，与你各执半纸婚书。";
    bind(s, h, name, line);
  }
  if (/双修/.test(text) && willingNow) {
    const reverse = me.study?.reverseState;
    if (reverse) reverse.quietUntil = s.round + 4;
    me.status = { ...me.status, spirit: Math.min(100, Number(me.status?.spirit ?? 50) + 10) };
    line += "两人对坐行功，心火暂歇。";
  }
  if (old?.when !== now(s)) trust(s, name, text.includes(like) ? 2 : 1, "内室私语");
  h.bonds[name] = {
    preference: like,
    last: line,
    when: now(s),
    promise: /婚约|缔约/.test(text) ? line : old?.promise,
  };
  return { line, seen };
}
function studyContext(c: Context): StudyContext {
  const { s, state, text } = c;
  const court = state.audience && (state.hq?.rank ?? 2) >= 2 ? courtView(s) : [];
  const area = /寒潭|冰潭/.test(text)
    ? "寒潭"
    : /裁|缝/.test(text)
      ? "裁衣案"
      : /锻|打铁|打造/.test(text)
        ? "锻造炉房"
        : /烹饪|做菜/.test(text)
          ? "厨房"
          : "楼主内室";
  return {
    me: s.me,
    session: s.session + "/听雨楼/" + now(s),
    round: Math.max(1, s.round),
    sheets: s.sheets,
    items: (s.items ??= []),
    ext: s.ext,
    present: court.map((p) => p.name),
    place: "听雨楼·" + area,
  };
}
export function workshop(c: Context): Reply {
  const { s, state, h, text } = c;
  const actor = s.sheets[s.me];
  if (/^购料/.test(text)) {
    const material = text.includes("食材") ? "青菜" : Object.keys(prices).find((k) => text.includes(k));
    if (!material) throw Error("柜里只有药草、布料、精铁、食材与沉香。");
    const price = prices[material];
    const credit = Math.min(h.supplies || 0, price);
    if (price > credit) exchange(s, "暗", "购料", credit - price, material);
    if (credit) {
      post(s, "暗", "额度抵料", credit, material);
      h.supplies = (h.supplies || 0) - credit;
    }
    carry(s, material, price, "落雨轩领料");
    return { line: "领得一份" + material + "，现付 " + (price - credit) + "，额度抵 " + credit + "。" };
  }
  if (/借阅|取经|领书/.test(text)) {
    if (!h.buildings.includes("藏经阁")) throw Error("先建藏经阁。");
    if (owned(s).some((i) => i.name === "九阳真经")) throw Error("经书已在你手里。");
    exchange(s, "暗", "抄经", -28);
    carry(s, "九阳真经", 28, "听雨楼藏经阁抄本", "manual");
    return { line: "一册《九阳真经》收进行囊。" };
  }
  const product = text.match(/(?:制|炼)(清心丹|冰心丹|迷香|毒囊|伤药)/)?.[1];
  if (product) {
    const need = product === "迷香" ? "沉香" : "药草";
    const material = owned(s).find((i) => i.name === need && !i.craft);
    if (!material) throw Error("缺一份" + need + "。");
    spend(actor, h.buildings.includes("药庐") ? 2 : 5);
    consume(s, material);
    carry(s, product, 18, s.me + "在落雨轩制成", "consumable");
    return { line: product + "已封好，收进行囊。" };
  }
  const ctx = studyContext(c);
  const mentor = officerIn(s, text);
  if (mentor) requireRank(state);
  let words = text;
  if (mentor) words = words.replace(mentor.label, mentor.name);
  if (/我倒着练|^倒着练$/.test(text)) words = "逆练";
  if (
    /压制|求医|疗伤|调息/.test(text) &&
    mentor &&
    ["wen", "shenzhaowei"].includes(mentor.art) &&
    !/请教/.test(text)
  ) {
    if (s.sheets[mentor.name].consent === false || s.sheets[mentor.name].relationState?.hostile)
      return { line: mentor.label + "将手收了回去。", seen: [mentor.name] };
    ctx.place = "听雨楼·静室";
    words = "疗伤压制焚身";
  }
  if (/^确认逆练/.test(words)) {
    const risk = actor.study?.risk;
    if (!risk || risk.session !== ctx.session || !words.includes(risk.book))
      throw Error("先选经卷，看清这一次的风险。");
    const medicine = text.match(/清心丹|冰心丹/)?.[0] || "";
    words = "已知逆经之险，仍要逆练《" + risk.book + "》" + (text.includes("寒潭") ? "在寒潭" : "") + medicine;
  }
  const plan = planStudy(ctx, words, mentor?.name);
  if (!plan) throw Error("师傅停了笔。“要练哪一式，还是做件什么？”");
  if (plan.action === "reverse" && !plan.book) return { line: "手边没有对应的经卷。" };
  if (plan.action === "work" && plan.work?.action !== "make") throw Error("这件物品请拿到柜上交割。");
  if (plan.action === "work" && plan.work?.kind === "metal" && !h.buildings.includes("机关坊"))
    throw Error("还要一座机关坊的炉子。");
  if (plan.teacher && !mentor) throw Error("这位师傅不在跟前。");
  if (plan.action === "charm" && !mentor) throw Error("要邀席的人不在跟前。");
  if (plan.action === "teach") throw Error("眼下是来向人学艺的。");
  if (plan.action === "reverse" && actor.study?.risk && /^确认/.test(text)) {
    plan.action = "reverse";
    plan.book = actor.study.risk.book;
  }
  const last = actor.study?.last;
  if (last?.session === ctx.session && last.round >= ctx.round) {
    if (actor.study?.risk || plan.action === "heal") ctx.session += "/续";
    else return { line: "这一更刚练过，且等气息平复。" };
  }
  const result = settleStudy(ctx, plan, stockStudy(ctx, plan), "gained");
  if (!result) throw Error("这一更已经练过了。");
  s.items = ctx.items as GameItem[];
  h.lesson = result.line;
  if (result.outcome === "supreme") actor.traits = [...new Set([...(actor.traits || []), "逆经无双"])];
  if (result.outcome === "injury") h.heat++;
  return { line: result.line, seen: result.knownBy.filter((n) => n !== s.me) };
}
export function trainingView(s: RainState) {
  const me = s.sheets[s.me];
  const risk = me.study?.risk;
  return {
    madness: madnessEcho(me, s.round, []),
    risk: risk?.session === s.session + "/听雨楼/" + now(s) ? (risk.book as string) : undefined,
    arts: lessonsOf(me)
      .slice(0, 6)
      .map((l) => l.name + " · " + l.stage),
    equipment: owned(s)
      .filter((i) => i.craft || i.source?.includes("落雨轩"))
      .slice(-10)
      .map((i) => ({ name: i.name, detail: i.description || i.source, quantity: i.quantity })),
    books: reverseBooks({
      me: s.me,
      session: s.session,
      round: s.round,
      sheets: s.sheets,
      items: s.items || [],
      place: "听雨楼",
    }).map((b) => b.name),
  };
}
