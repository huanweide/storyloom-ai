import { expect, it } from "vitest";
import {
  cityDay,
  cityState,
  arrivals,
  cityPanel,
  cityHere,
  cityAct,
  writeCityCards,
} from "./city-life";
import { streetCast } from "./town-residents";
import { visitAction, visitView } from "./town-visit";
const init = () => {
  const sheets: Record<string, any> = {
    苏昔: { age: 25 },
    ...streetCast("wo1", {}, "苏昔"),
  };
  Object.assign(sheets, arrivals("wo1", 1, sheets, "苏昔"));
  const v = {
    night: { scene: null },
    venue: "inn",
    room: "",
    city: cityState(null),
    inn: { people: {} },
  };
  return { v, sheets };
};
it("三十日不点邀请也会产生搭档与冲突。重读存档不重结", () => {
  const { v, sheets } = init();
  for (let day = 1; day <= 30; day++) {
    Object.assign(sheets, arrivals("wo1", day, sheets, "苏昔"));
    cityDay(v, { day }, sheets, "苏昔", []);
    const saved = JSON.stringify(v.city);
    v.city = cityState(JSON.parse(saved));
    cityDay(v, { day }, sheets, "苏昔", []);
    expect(JSON.stringify(v.city)).toBe(saved);
  }
  const people = Object.values(v.city.people),
    ties = people.flatMap((p) => Object.values(p.ties));
  expect(ties.some((v) => v >= 3)).toBe(true);
  expect(ties.some((v) => v < 0)).toBe(true);
  for (const [name, p] of Object.entries(v.city.people)) {
    expect(p.memory.length).toBeLessThanOrEqual(8);
    for (const [n, vv] of Object.entries(p.ties))
      expect(v.city.people[n].ties[name]).toBe(vv);
  }
  expect(people.some((p) => p.stage >= 4)).toBe(true);
  expect(writeCityCards({ v }, sheets)).toBe(true);
  expect(writeCityCards({ v }, sheets)).toBe(false);
});
it("各处行程互斥，私房、故去、在押和已经住下的人不出现在街上", () => {
  const { v, sheets } = init(),
    c = { day: 1, period: 0 };
  const extra = Object.keys(sheets).filter((n) => sheets[n].streetSlot === -2);
  sheets[extra[0]].dead = true;
  sheets[extra[1]].relationState = { imprisoned: true };
  const names = [
    "inn",
    "bank",
    "arena",
    "workshop",
    "blackmarket",
    "homes",
    "brothel",
    "erotic-shop",
    "merchant-street",
  ].flatMap((venue) =>
    cityHere({ ...v, venue }, c, sheets, "苏昔", [extra[2]], false),
  );
  expect(names.sort()).toEqual(extra.slice(3).sort());
  expect(
    cityHere({ ...v, room: "plum" }, c, sheets, "苏昔", [], false),
  ).toEqual([]);
});
it("从结识到邀请与安置沿用同一张卡。陌生人、重复和隔空邀请失败", () => {
  const { sheets } = init();
  let ext: any = {
    clock: { day: 1, period: 0 },
    townVisit: { venue: "inn" },
    courtyard: { stage: "settled" },
  };
  const run = (op: string, target = "", room = "", venue = "") => {
    const { patch } = visitAction(
      ext,
      "苏昔",
      sheets,
      { op, target, room, venue },
      2,
    );
    ext = { ...ext, ...patch };
  };
  const n = visitView(ext, "苏昔", sheets).city.rows.find(
    (r) => sheets[r.name].arrival === 1,
  )!.name;
  expect(() => run("recruit", n)).toThrow();
  run("greet", n);
  expect(() => run("greet", n)).toThrow();
  run("support", n);
  run("recruit", n);
  expect(() => run("recruit", n)).toThrow();
  run("enter", "", "", "courtyard");
  run("settle", n, "west");
  expect(sheets[n].relationState.courtyardRoom).toBe("west");
  run("enter", "", "west", "courtyard");
  expect(visitView(ext, "苏昔", sheets).people).toContain(n);
  run("enter", "", "", "inn");
  const view = visitView(ext, "苏昔", sheets);
  expect(view.people).not.toContain(n);
  expect(ext.partyMembers).toContain(n);
  expect(() => run("greet", n)).toThrow();
  writeCityCards(view, sheets);
  expect(sheets[n].cityMemory.join()).toContain("西厢");
});
it("说和改变两人的关系，两边都有记录，不能凭空制造争执", () => {
  const { v, sheets } = init(),
    clock = { day: 1, period: 1 };
  const [n, m] = cityDay(v, clock, sheets, "苏昔", []);
  const p = v.city.people;
  p[n].ties[m] = p[m].ties[n] = -2;
  const get = () => ({
    v,
    clock,
    entry: {},
    city: cityPanel(v, clock, [n], sheets, [], { rooms: [] }, [], "苏昔"),
  });
  cityAct(get(), "mediate", n, m);
  expect(p[n].ties[m]).toEqual(1);
  expect(p[m].ties[n]).toEqual(1);
  expect(p[m].memory.join()).toContain("说和");
  expect(() => cityAct(get(), "mediate", n, m)).toThrow();
});
it("熟人引荐须真有交情。次日来大堂，赴约后保留当日座位，角色卡区分共同和个人经历", () => {
  const { sheets, v } = init();
  const clock = { day: 1, period: 0 };
  const n = Object.keys(sheets).find((k) => sheets[k].arrival === 1)!;
  const other = Object.keys(sheets).find((k) => sheets[k].streetSlot === 0)!;
  cityDay(v, clock, sheets, "苏昔", []);
  const people = v.city.people;
  people[n].trust = 2;
  let ext: any = { clock, townVisit: v };
  const introduce = () =>
    visitAction(ext, "苏昔", sheets, { op: "introduce", target: n, other }, 1);
  expect(() => introduce()).toThrow();
  people[n].ties[other] = 3;
  people[other].ties[n] = 3;
  const result = introduce();
  ext = { ...ext, ...result.patch, clock: { day: 2, period: 0 } };
  const current = visitView(ext, "苏昔", sheets);
  expect(current.people.filter((k) => k === other)).toHaveLength(1);
  const accepted = visitAction(
    ext,
    "苏昔",
    sheets,
    { op: "keepDate", target: other },
    2,
  );
  const after = visitView({ ...ext, ...accepted.patch }, "苏昔", sheets);
  expect(after.people).toContain(other);
  expect(after.v.inn.people[other].trust).toBe(2);
  writeCityCards(after, sheets);
  expect(sheets[other].cityMemory.join()).toContain("托人带话");
  expect(sheets[other].cityPersonal.join()).not.toContain("托人带话");
});
