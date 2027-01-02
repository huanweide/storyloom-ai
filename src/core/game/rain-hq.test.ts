import { expect, it } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { worldStep, worldView } from "./rain-world";
import { renderPendingEventsBoard } from "./world-memory";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { advanceClock } from "./world-clock";
import { auctionView } from "./rain-auction-game";
import { readIntel, noteIntel } from "./world-intelligence";
import { relationFor, type RainState } from "./rain-house";

function step(s: RainState, op: string, id = "", text = "") {
  return worldStep(s, { op: "tower_" + op, id, text });
}
const declare = (s: RainState, text: string, id = "") => step(s, "declare", id, text);
function enter(s: RainState) {
  step(s, "stairs");
  step(s, "answer", "sponsor");
}
function start(inner = true) {
  const s: RainState = {
    session: "tower0session",
    round: 2,
    me: "阿青",
    items: [],
    sheets: {
      ...brothelSheetsSeed(),
      阿青: {
        age: 27,
        status: { stamina: 98 },
        rainCareer: {
          tower: { sponsor: "小满", ...(inner ? { audience: "old", reports: { old: "已结" } } : {}) },
        },
      },
    },
    ext: {
      clock: { day: 3, period: 2, clockVersion: 2 },
      brothel: { ...emptyBrothelState(), entered: true },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
    },
  };
  enter(s);
  return s;
}
const view = (s: RainState) => worldView(s).tower!.upper!;
const hq = (s: RainState) => view(s).hq!;
function job(s: RainState) {
  const target = view(s).office!.orders[0];
  step(s, "inspect", target.id);
  step(s, "take", target.id);
  return target;
}
it("未授印不能调人、开会或越门下令，旧印读档可入", () => {
  const s = start(false);
  expect(() => declare(s, "议事 扩建暗牢")).toThrow();
  expect(() => declare(s, "派燕拾探信 柳眠")).toThrow();
  expect(hq(s).seal).toBe("无印");
  step(s, "back");
  expect(() => declare(s, "制作机关")).toThrow();
  expect(hq(start()).seal).toBe("雨纹印");
});
it("议事先听五人言，再凭支持动库，建成后上印，不能重复领款", () => {
  const s = start();
  const old = view(s).office!.vault;
  declare(s, "议事 扩建暗牢");
  expect(hq(s).meeting?.voices).toHaveLength(5);
  expect(() => declare(s, "开工 暗牢")).toThrow();
  declare(s, "拉拢 林照雪");
  declare(s, "拍板 由林照雪看守");
  expect(s.ext.tradeContracts.at(-1).terms).toContain("暗牢");
  declare(s, "开工 暗牢");
  expect(view(s).office!.vault).toBeLessThan(old);
  expect(() => declare(s, "开工 暗牢")).toThrow();
  expect(hq(s).buildings).not.toContain("暗牢");
  step(s, "wait");
  enter(s);
  expect(hq(s).buildings).toContain("暗牢");
  step(s, "skill", "沈照微");
  declare(s, "请授黑骨印");
  expect(hq(s).seal).toBe("黑骨印");
  expect(renderPendingEventsBoard(s.ext.npcEvents)).toContain("暗牢");
});
it("楼上备装，楼下设局，押入真角色，审问与招安可跨读档", () => {
  const s = start();
  const row = job(s);
  step(s, "back");
  expect(() => step(s, "ambush", row.id, "设局")).toThrow();
  enter(s);
  declare(s, "扮作乐师", row.id);
  declare(s, "安排内应", row.id);
  step(s, "back");
  step(s, "ambush", row.id, "设局");
  expect(s.ext.custody[row.target].mode).toBe("locked");
  expect(s.sheets[row.target].imprisoned).toBe(true);
  s.ext = parseExtensions(mergeExtensions({}, s.ext));
  enter(s);
  declare(s, "审问 许诺", row.target);
  expect(worldView(s).book[0].source).toBe("审讯");
  declare(s, "奖励", row.target);
  declare(s, "转为眼线", row.target);
  expect(s.sheets[row.target].imprisoned).toBeFalsy();
  expect(s.ext.custody[row.target]).toBeUndefined();
  expect(s.ext.tradeContracts.some((x: any) => x.withNpc === row.target)).toBe(true);
});
it("暗桩计时、核验证词和消耗确证，同一条不能在两桌花两次", () => {
  const s = start();
  declare(s, "派燕拾探信 柳眠");
  expect(hq(s).spies).toHaveLength(1);
  expect(() => declare(s, "派燕拾探信 柳眠")).toThrow();
  s.ext.clock = advanceClock(s.ext.clock, 2);
  enter(s);
  const row = worldView(s).book[0];
  expect(row.source).toBe("耳目");
  step(s, "check", row.id);
  step(s, "check", row.id);
  if (worldView(s).book[0].verdict === "confirmed") {
    declare(s, "留作把柄", row.id);
    expect(hq(s).leverage).toHaveLength(1);
    expect(() => step(s, "sell", row.id, "books")).toThrow();
  } else expect(worldView(s).book[0].verdict).toBe("false");
});
it("落雨轩有真实耗材，产物入包；逆练须先有书且确认", () => {
  const s = start();
  expect(() => declare(s, "制清心丹")).toThrow();
  declare(s, "购料 药草");
  declare(s, "制清心丹");
  expect(s.items?.some((x) => x.name === "清心丹")).toBe(true);
  expect(s.items?.some((x) => x.name === "药草")).toBe(false);
  expect(declare(s, "我坐在雨里不躲")).toMatch(/式|手感|悟|水|雨/);
  expect(s.sheets.阿青.study.lessons.length).toBeGreaterThan(0);
  expect(declare(s, "我倒着练")).toMatch(/卷|书/);
});
it("暗库额度抵领料，账本守恒，药品可送到原拍卖柜", () => {
  const s = start();
  const row = job(s);
  step(s, "fund", row.id);
  declare(s, "折赏 额度", row.id);
  const old = worldView(s).balance;
  declare(s, "购料 药草");
  expect(hq(s).credit).toBe(row.pay - 6);
  expect(worldView(s).balance).toBe(old);
  declare(s, "制清心丹");
  expect(auctionView({ ...s, items: s.items! }).assets.some((a) => a.name === "清心丹")).toBe(true);
});
it("同城官差按真余额接收罪证，离城和再卖均被挡", () => {
  const s = start();
  s.sheets.陆捕头 = { role: "捕头", name: "陆捕头", age: 32, city: "落石镇", money: 240, metAt: "衙门" };
  const intel = noteIntel([], { source: "验印", claim: "衙门移交的案卷里有枚假印", value: 20 })[0];
  s.ext.worldIntel = [{ ...intel, verdict: "confirmed" }];
  const bid = view(s).desk!.rows[0].bids.find((b) => b.label === "官府")!;
  expect(bid).toBeTruthy();
  s.sheets.陆捕头.city = "白云城";
  expect(() => step(s, "sell", intel.id, bid.key)).toThrow();
  s.sheets.陆捕头.city = "落石镇";
  step(s, "sell", intel.id, bid.key);
  expect(s.sheets.陆捕头.money).toBe(240 - bid.price);
  expect(() => step(s, "sell", intel.id, bid.key)).toThrow();
});
it("逆练要确认且有真实经书，疯癫能缓解", () => {
  const s = start();
  s.items!.push({
    owner: s.me,
    name: "九阳真经",
    quantity: 1,
    category: "manual",
    source: "旧藏",
    acquiredRound: 1,
  });
  s.sheets.阿青.aptitude = "悟性极佳";
  declare(s, "逆练《九阳真经》");
  expect(hq(s).training.risk).toBe("九阳真经");
  declare(s, "确认逆练九阳真经");
  expect(s.sheets.阿青.study.reverseState).toBeTruthy();
  declare(s, "跳入寒潭调息");
  expect(hq(s).training.madness).toBe("");
});
it("有意愿才私会，选择不会替旁人作答", () => {
  const s = start();
  s.sheets.林照雪.consent = false;
  expect(declare(s, "私话 林照雪 露出")).toContain("还没应下");
  expect(hq(s).terms).toEqual([]);
  expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me, "林照雪"]);
});
it("收编是议定、接洽和安置的连续选择", () => {
  const s = start();
  step(s, "skill", "沈照微");
  declare(s, "议事 与地方帮派结盟");
  declare(s, "拉拢 燕拾");
  declare(s, "拍板 盟约");
  declare(s, "请授黑骨印");
  declare(s, "接洽 地方帮派 盟约");
  expect(hq(s).holdings).toHaveLength(0);
  declare(s, "安置 地方帮派 分权");
  expect(hq(s).holdings[0].name).toBe("地方帮派");
  expect(hq(s).openLoops.join("")).toContain("地方帮派");
});
it("旧卷收印后不能借旧职权试招，可补手续复印", () => {
  const s = start();
  declare(s, "议事 旧账");
  declare(s, "掀桌");
  expect(hq(s).seal).toBe("灰印");
  expect(() => step(s, "skill", "沈照微")).toThrow();
  declare(s, "平息风声");
  declare(s, "请授雨纹印");
  expect(view(s).office!.court).toHaveLength(5);
});
it("堂中当值客人可入新单，蒙面或离场不再新发", () => {
  const s = start();
  s.sheets.贺七 = { name: "贺七", age: 45, role: "帮主", metAt: "花厅", status: { location: "青楼·花厅" } };
  s.sheets.阿青.rainCareer.hall = { key: "3/2", offers: ["贺七"] };
  const offer = () => view(s).office!.orders.find((o) => o.target === "贺七");
  expect(offer()?.guard).toBeUndefined();
  expect(offer()).toBeTruthy();
  s.sheets.贺七.marketMask={source:"黑市",paid:16,worn:true,round:1};
  expect(offer()).toBeUndefined();
  s.sheets.贺七.marketMask.worn=false;
  s.sheets.贺七.away = true;
  expect(offer()).toBeUndefined();
});
it("在岗暗桩回执与监看消息分开，不能凭空制造燕拾行踪", () => {
  const s = start();
  declare(s, "布桩 集市");
  step(s, "wait");
  enter(s);
  expect(worldView(s).book.some((i) => i.source === "耳目")).toBe(false);
  expect(hq(s).cells[0].state).not.toBe("待回音");
});
it("暗雨室交付制药，游戏换更只结一次", () => {
  const s = start();
  const row = job(s);
  declare(s, "扮作乐师", row.id);
  declare(s, "安排内应", row.id);
  step(s, "back");
  step(s, "ambush", row.id, "押送");
  enter(s);
  declare(s, "审问 许诺", row.target);
  declare(s, "奖励", row.target);
  declare(s, "转为制药", row.target);
  declare(s, "购料 药草");
  declare(s, "歇一更");
  enter(s);
  const products = () => s.items!.filter((i) => i.owner === s.me && i.name === "伤药");
  expect(products()).toHaveLength(1);
  expect(s.items!.some((i) => i.name === "药草")).toBe(false);
  declare(s, "购料 药草");
  expect(products()).toHaveLength(1);
});
it("向席上人施压有关系与官府回响，不能对无名人施压", () => {
  const s = start();
  expect(() => declare(s, "恐吓 佚名")).toThrow();
  const before = relationFor(s, "裴砚").axes.trust;
  declare(s, "挑衅 裴砚");
  expect(s.sheets.裴砚.relationState.axes.trust).toBeLessThan(before);
  expect(s.ext.justice.attention).toBeGreaterThan(0);
  expect(view(s).office!.inquiries.length).toBeGreaterThan(0);
});
it("第一次揭出假单即能持灰印请见，不用再领真赏", () => {
  const s = start(false);
  for (const o of view(s).office!.orders) step(s, "inspect", o.id);
  const trap = view(s).office!.orders.find((o) => o.seal === "假")!;
  step(s, "expose", trap.id);
  expect(hq(s).seal).toBe("灰印");
  step(s, "audience", trap.id);
  expect(hq(s).seal).toBe("雨纹印");
});
it("委托的后半卷只交给付过头款的人", () => {
  const s = start();
  s.sheets.甲差 = { role: "官差", metAt: "衙门", city: "落石镇", money: 450 };
  s.sheets.乙差 = { role: "官差", metAt: "衙门", city: "落石镇", money: 450 };
  const row = noteIntel([], { source: "验印", claim: "印信与底册相同，信使从东门离开", value: 20 })[0];
  s.ext.worldIntel = [{ ...row, verdict: "confirmed" }];
  step(s, "half", row.id, "official");
  s.sheets.甲差.city = "白云城";
  expect(() => step(s, "sell", row.id, "official")).toThrow();
  expect(s.sheets.乙差.money).toBe(450);
});
it.each([
  [60, "在寒潭", "疯癫"],
  [60, "", "焚身"],
  [10, "", "伤脉"],
] as const)("逆练按精神与环境分途 %s %s", (spirit, place, phase) => {
  const s = start();
  s.items!.push({
    owner: s.me,
    name: "九阳真经",
    quantity: 1,
    category: "manual",
    source: "旧藏",
    acquiredRound: 1,
  });
  s.sheets.阿青.aptitude = "悟性极佳";
  s.sheets.阿青.status.spirit = spirit;
  declare(s, "逆练《九阳真经》");
  declare(s, "确认逆练九阳真经" + place);
  expect(s.sheets.阿青.study.reverseState.phase).toBe(phase);
});
it("议事有反对时可查账，不必替自己签下决定", () => {
  const s = start();
  declare(s, "议事 分账");
  declare(s, "拉拢 裴砚");
  const report = declare(s, "查账");
  expect(report).toContain("暗库");
  expect(hq(s).meeting?.status).toBe("待议");
  expect(hq(s).terms).toHaveLength(0);
});
it("办完工程和旧部安置、再议分账才拿到楼主印", () => {
  const s = start();
  step(s, "skill", "沈照微");
  for (const action of ["议事 扩建暗牢", "拉拢 林照雪", "拍板", "开工 暗牢", "请授黑骨印", "歇一更"])
    declare(s, action);
  enter(s);
  for (const action of ["议事 与地方帮派 盟约", "拉拢 燕拾", "拍板", "接洽 地方帮派 盟约", "安置 地方帮派 分权"])
    declare(s, action);
  expect(() => declare(s, "请授楼主印")).toThrow();
  for (const action of ["议事 地方帮派旧部要求重议分账", "拉拢 裴砚", "拍板", "请授楼主印"]) declare(s, action);
  expect(hq(s).seal).toBe("楼主印");
  expect(s.sheets.九娘.role).toBe("青楼掌事");
});
it.each(["请沈照微喂招折扇截刃", "向林照雪请教断水刀", "向温芷请教医理", "向沈照微请教眼神"])(
  "向当席师傅学真招 %s",
  (words) => {
    const s = start();
    const line = declare(s, words);
    expect(hq(s).training.arts.length, line).toBeGreaterThan(0);
  },
);
it("只在手一张时自由叙述可直接备装，真实遗漏能补齐", () => {
  const s = start();
  job(s);
  declare(s, "我先扮作乐师");
  declare(s, "我安排内应");
  expect(hq(s).tasks[0].missing).toEqual([]);
});
it("裴砚亲自验印要有经费，燕拾离席探信期间不能重复领差", () => {
  const s = start();
  const before = worldView(s).balance;
  step(s, "skill", "裴砚");
  expect(worldView(s).balance).toBe(before - 6);
  expect(worldView(s).book[0].source).toBe("验印");
  const row = view(s).office!.orders[0];
  step(s, "take", row.id);
  declare(s, "派燕拾探信 柳眠");
  expect(() => step(s, "skill", "燕拾")).toThrow();
  expect(hq(s).members.some((p) => p.name === "燕拾")).toBe(false);
});
it("折作印信要有独立效力，持印可过下一更的门禁", () => {
  const s = start(false);
  const row = job(s);
  step(s, "fund", row.id);
  declare(s, "折赏 印信", row.id);
  declare(s, "歇一更");
  step(s, "stairs");
  step(s, "answer", "seal");
  expect(hq(s).seal).toBe("灰印");
  expect(view(s).audience).toBe(false);
});
it("被押者说谎后可由温芷复核，伤势写入正文，脱押后不能再次审问", () => {
  const s = start();
  const row = job(s);
  declare(s, "扮作乐师", row.id);
  declare(s, "安排内应", row.id);
  step(s, "back");
  step(s, "ambush", row.id, "设局");
  enter(s);
  declare(s, "用刑", row.target);
  expect(s.ext.npcEvents.at(-1).line).toContain("腕伤");
  declare(s, "审问 请温芷验伤", row.target);
  expect(s.ext.npcEvents.at(-1).knownBy).toContain("温芷");
  declare(s, "释放", row.target);
  expect(() => declare(s, "审问 许诺", row.target)).toThrow();
});
