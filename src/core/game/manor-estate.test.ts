import { describe, expect, it } from "vitest";
import {
  MANOR_PRICE,
  MANOR_RESIDENTS,
  MANOR_VACANCY_DAYS,
  applyManorEstate,
  normalizeManorEstate,
  reconcileManorEstate,
  type ManorEstateEvent,
} from "./manor-estate";

const husband = "裴砚庭",
  wife = "沈照棠",
  child = "裴知微",
  guest = "陆青";
const people = MANOR_RESIDENTS.map((r) => r.name);
const cards = Object.fromEntries(
  [...MANOR_RESIDENTS, { name: "方云", age: 28 }, { name: "林静", age: 29 }].map((r) => [
    r.name,
    { age: r.age },
  ]),
);
const dead = (names: string[]) => Object.fromEntries(names.map((n) => [n, { dead: true }]));
const all = { ...cards, ...dead(people) };
const buy = { op: "buy", me: "方云", balance: MANOR_PRICE } as const;
const event = (s: unknown, e: ManorEstateEvent, sh: Record<string, any> = cards) =>
  applyManorEstate(s, sh, 9, { op: "event", event: e });

describe("裴宅 · 产权与人口", () => {
  it("不凭文字判死亡，缺卡仍保留一户四人", () => {
    const s = reconcileManorEstate(null, { [wife]: { bio: "已死，离家" } }, 1);
    expect(s.owner).toBe(husband);
    expect(s.residents).toHaveLength(4);
    expect(s.present).toEqual(people);
    expect(s.couples).toEqual([[husband, wife]]);
    expect(s.canBuy).toBe(false);
    expect(normalizeManorEstate(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(reconcileManorEstate(null, dead(people.slice(0, 3)), 1).canBuy).toBe(false);
  });
  it("三种落库死亡字段都能识别，先由生存配偶继承，再到下一代", () => {
    const s = reconcileManorEstate(
      null,
      { [husband]: { relationState: { dead: true } }, [guest]: { alive: false } },
      4,
    );
    expect(s.widowed).toContain(wife);
    expect(s.owner).toBe(wife);
    expect(s.couples).toHaveLength(0);
    const next = reconcileManorEstate(s, { [wife]: { dead: true } }, 5);
    expect(next.owner).toBe(child);
    expect(next.canBuy).toBe(false);
  });
  it("全部迁出仍禁购，返回覆盖同步前的旧标记", () => {
    const away = Object.fromEntries(people.map((n) => [n, { manorDeparted: true }]));
    const s = reconcileManorEstate(null, away, 8);
    expect(s.status).toBe("away");
    expect(s.owner).toBe(husband);
    expect(s.present).toHaveLength(0);
    expect(applyManorEstate(s, { ...cards, ...away }, 9, buy).ok).toBe(false);
    expect(reconcileManorEstate(s, away, 900).generation).toBe(1);
    const returned = event(s, { kind: "return", id: "back", actor: wife }, away);
    expect(returned.state.present).toEqual([wife]);
    expect(returned.state.owner).toBe(wife);
    const sync = reconcileManorEstate(returned.state, away, 9);
    expect(sync.present).toEqual([wife]);
    const stable = reconcileManorEstate(sync, { ...away, [wife]: { manorDeparted: false } }, 9);
    expect(stable.returned).toEqual([]);
    expect(reconcileManorEstate(stable, away, 10).present).toEqual([]);
  });
  it("全死起三天可售，错过窗口自动补人。新一代缺卡也不会算死亡", () => {
    const s = reconcileManorEstate(null, all, 7);
    expect(s.vacantSince).toBe(7);
    expect(s.buyUntil).toBe(9);
    expect(s.canBuy).toBe(true);
    expect(applyManorEstate(s, all, 9, buy).ok).toBe(true);
    const late = applyManorEstate(s, all, 10, buy);
    expect(late.ok).toBe(false);
    const next = late.state;
    expect(next.generation).toBe(2);
    expect(next.canBuy).toBe(false);
    expect(next.newcomers.length).toBeGreaterThan(1);
    expect(next.residents).not.toContain(husband);
    expect(reconcileManorEstate(next, {}, 40).residents).toEqual(next.residents);
    const end = reconcileManorEstate(next, dead(next.residents), 41);
    expect(reconcileManorEstate(end, {}, 41 + MANOR_VACANCY_DAYS).generation).toBe(3);
  });
  it("购置扣一次，地契随赠予转手，无权者、自己、不存在或死亡对象不可转赠", () => {
    expect(applyManorEstate(null, all, 7, { ...buy, balance: 4999 }).ok).toBe(false);
    const paid = applyManorEstate(null, all, 7, buy);
    expect(paid.delta).toBe(-5000);
    const s = paid.state;
    expect(s.deed?.owner).toBe("方云");
    expect(applyManorEstate(s, all, 7, buy).delta).toBe(0);
    for (const target of [wife, "方云", "佚名", "__proto__"])
      expect(applyManorEstate(s, all, 7, { op: "gift", me: "方云", target }).ok).toBe(false);
    const gift = { op: "gift", me: "方云", target: "林静" } as const;
    const sent = applyManorEstate(s, all, 7, gift);
    expect(sent.state.deed?.owner).toBe("林静");
    expect(sent.state.deed?.id).toBe(s.deed?.id);
    expect(applyManorEstate(sent.state, all, 8, { ...gift, target: "方云" }).ok).toBe(false);
    expect(s.owner).toBe("方云");
    expect(reconcileManorEstate(sent.state, all, 99).owner).toBe("林静");
  });
  it("调查不自动造成破裂，和解和离婚互斥，丧偶后能改嫁", () => {
    const base = { actor: wife, target: husband };
    expect(event(null, { ...base, id: "not-yet", kind: "divorce" }).ok).toBe(false);
    const s = event(null, { actor: wife, id: "c", kind: "confirm" }).state;
    expect(s.rifts).toEqual([]);
    const f = event(s, { ...base, id: "r", kind: "rift" }).state;
    expect(event(f, { ...base, id: "r", kind: "divorce" }).ok).toBe(false);
    const healed = event(f, { ...base, id: "p", kind: "reconcile" }).state;
    expect(healed.rifts).toEqual([]);
    expect(healed.couples).toHaveLength(1);
    const sep = event(f, { ...base, id: "d", kind: "divorce" }).state;
    expect(sep.couples).toEqual([]);
    expect(sep.divorced).toContain(wife);
    const widowed = reconcileManorEstate(healed, dead([husband]), 9);
    expect(event(widowed, { actor: wife, target: "方云", id: "m", kind: "marry" }).state.couples).toEqual([
      [wife, "方云"],
    ]);
    expect(
      event(widowed, { actor: wife, target: "方云", id: "m", kind: "marry" }, { ...cards, 方云: { age: 17 } })
        .ok,
    ).toBe(false);
  });

  it("持契者迁出仍持契，在宅配偶与短租客无权代赠，身故才继承", () => {
    const sheets = { ...all, 秦砚秋: { age: 30, origin: "town-night" } };
    const bought = applyManorEstate(null, sheets, 7, buy).state;
    const married = event(bought, { kind: "marry", id: "m1", actor: "方云", target: "林静" }, sheets);
    const away = event(married.state, { kind: "depart", id: "d1", actor: "方云" }, sheets);
    expect(away.ok).toBe(true);
    expect(away.state.present).toEqual(["林静"]);
    expect(away.state.owner).toBe("方云");
    expect(away.state.deed).toEqual(bought.deed);
    const saved = normalizeManorEstate(JSON.parse(JSON.stringify(away.state)));
    for (const me of ["林静", "秦砚秋"]) {
      expect(applyManorEstate(saved, sheets, 10, { op: "gift", me, target: "方云" }).ok).toBe(false);
      expect(applyManorEstate(saved, sheets, 10, { ...buy, me }).ok).toBe(false);
    }
    const inherited = reconcileManorEstate(saved, { ...sheets, 方云: { dead: true } }, 11);
    expect(inherited.owner).toBe("林静");
    expect(inherited.deed).toEqual({ ...bought.deed, owner: "林静" });
    expect(inherited.canBuy).toBe(false);
    const vacant = reconcileManorEstate(inherited, { ...sheets, 林静: { dead: true } }, 12);
    expect(vacant.deed).toBeUndefined();
    expect(vacant.canBuy).toBe(true);
  });
  it("人物卡标记迁出、跨日重读不变更产权，持契人仍能主动过户", () => {
    const bought = applyManorEstate(null, all, 7, buy).state;
    const married = event(bought, { kind: "marry", id: "m2", actor: "方云", target: "林静" }, all);
    const sheets = { ...all, 方云: { manorDeparted: true } };
    const away = reconcileManorEstate(married.state, sheets, 10);
    expect(away.present).toEqual(["林静"]);
    expect(reconcileManorEstate(away, {}, 100).deed).toEqual(bought.deed);
    const gift = applyManorEstate(away, sheets, 11, { op: "gift", me: "方云", target: "林静" });
    expect(gift.ok).toBe(true);
    expect(gift.state.deed).toEqual({ ...bought.deed, owner: "林静" });
  });
  it("过户后旧主不能自动收回，新主人去世时不留旧地契", () => {
    const bought = applyManorEstate(null, all, 7, buy).state;
    const gift = applyManorEstate(bought, all, 7, { op: "gift", me: "方云", target: "林静" }).state;
    expect(gift.present).toEqual(["林静"]);
    const after = reconcileManorEstate(gift, { ...all, 林静: { dead: true } }, 8);
    expect(after.deed).toBeUndefined();
    expect(after.owner).toBe("");
    expect(after.canBuy).toBe(true);
  });
  it("换代不覆盖同名旧人物，读取旧状态可重复计算，迁出与返回经事件编号去重", () => {
    const state = reconcileManorEstate(null, all, 1);
    const sheets = { ...all, 温怀安: { dead: true } };
    const next = reconcileManorEstate(state, sheets, 4);
    expect(next).toEqual(reconcileManorEstate(state, sheets, 4));
    expect(next.residents).not.toContain("温怀安");
    const leave: ManorEstateEvent = { kind: "depart", actor: husband, id: "left" };
    const away = event(null, leave).state;
    expect(away.owner).toBe(wife);
    const back = event(away, { kind: "return", actor: husband, id: "home" }).state;
    expect(back.present).toContain(husband);
    expect(event(back, leave).ok).toBe(false);
  });
});
