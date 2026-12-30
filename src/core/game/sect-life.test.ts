import { describe, expect, it } from "vitest";
import { found, readOrders } from "./orders";
import { parseExtensions, serializeExtensions } from "./session-extensions";
import { factionRecords } from "./faction-record";
import { appendEvent } from "./world-memory";
import { settleSects, createSect, sectAction, type SectWorld } from "./sect-life";

const members = ["方舟", "林棠", "杨锐", "唐春", "商禾", "石九", "易雪"].map((name, i) => ({
  name,
  consent: true,
  age: 23 + i,
  gender: i % 2 ? "女" : "男",
  realm: "筑基",
  skill: "断潮刀法" + i,
  motive: "守住第" + i + "道关",
  role: ["leader", "artisan", "field", "steward", "guard", "field", "guard"][i],
}));
const plan = {
  name: "澄江门",
  base: "回澜渡",
  creed: "不得盗窃，严禁同门相残",
  ranks: ["弟子", "执事", "掌门"],
  ambition: "疏通水运",
  mission: "护船",
  destination: "南埠",
  kit: [],
  members,
  treasury: { silver: 30, materials: { 木料: 8, 净布: 4, 稻米: 6 }, source: "旧船入股" },
  candidate: { name: "柏安", realm: "筑基", skill: "水战", motive: "跟船" },
};
function world(): SectWorld {
  return {
    sheets: { 陆云: { name: "陆云", age: 23 } },
    items: [],
    ext: parseExtensions({ places: { current: "南津镇", known: ["南津镇"] } }),
    me: "陆云",
    round: 1,
    day: 1,
    session: "local",
  };
}
function run(w: SectWorld, to: number) {
  while (w.round < to) {
    w.day++;
    w.round++;
    settleSects(w);
    w.ext = parseExtensions(JSON.parse(JSON.stringify(serializeExtensions(w.ext))));
  }
}
const first = (w: SectWorld) => w.ext.orders![0];
describe("建派、离场自治、传承和争权", () => {
  it("七人分别同意才能建派，缺席、重复、死亡、沉默和拒签都不冒名，旧档仍可读", () => {
    const w = world();
    for (const invalid of [
      members.slice(1),
      [...members.slice(1), members[1]],
      members.map((m, i) => (i ? m : { ...m, consent: false })),
      members.map((m, i) => (i ? m : { ...m, consent: undefined })),
    ]) {
      expect(() => found(JSON.stringify({ ...plan, members: invalid }), w.sheets, [], 1)).toThrow();
    }
    expect(() =>
      createSect(w, { ...plan, members: members.map((m, i) => (i ? m : { ...m, consent: false })) }),
    ).toThrow();
    expect(w.ext.orders).toBeUndefined();
    createSect(w, plan);
    expect(first(w).members).toHaveLength(7);
    expect(first(w).members.every((m) => w.sheets[m.name].orderId === first(w).id)).toBe(true);
    const old = JSON.parse(JSON.stringify(w.ext.orders));
    delete old[0].society;
    for (const m of old[0].members) delete m.consent;
    expect(readOrders(old)).toHaveLength(1);
  });
  it("船到、交首款仍缺四两、尾款到账才开炉；一拍重放不重复扣款", () => {
    const w = world();
    createSect(w, plan);
    run(w, 3);
    expect(first(w).treasury.silver).toBe(32);
    expect(w.items.some((i) => i.craft?.slot === "held")).toBe(false);
    const before = JSON.stringify(w);
    settleSects(w);
    expect(JSON.stringify(w)).toBe(before);
    run(w, 4);
    expect(first(w).treasury.silver).toBe(12);
    expect(w.items.filter((i) => i.craft?.slot === "held")).toHaveLength(1);
    expect(first(w).society?.market.profit).toBe(10);
    expect(first(w).ledger.reduce((s, l) => s + l.silverDelta, 0)).toBe(12);
    run(w, 20);
    expect(w.items.some((i) => i.craft?.slot === "outer")).toBe(true);
    expect(w.items.some((i) => i.category === "consumable")).toBe(true);
    expect(first(w).society?.lineage.students.length).toBeGreaterThan(0);
    expect(first(w).meetings.length).toBeGreaterThan(0);
    expect(first(w).society?.buildings.some((b) => b.kind === "special")).toBe(true);
    expect(
      factionRecords({ playerName: w.me, sheets: w.sheets, ext: w.ext, round: w.round })[0].members,
    ).toEqual([]);
  });
  it("没钱不出货、不铸刀；未获款的买家不重复补钱", () => {
    const w = world();
    createSect(w, { ...plan, treasury: { ...plan.treasury, silver: 0 } });
    first(w).society!.buildings.find((b) => b.kind === "farm")!.state = "停用";
    run(w, 14);
    expect(first(w).treasury.silver).toBe(0);
    expect(w.items.some((i) => i.craft)).toBe(false);
    first(w).society!.buildings.find((b) => b.kind === "farm")!.state = "营业";
    run(w, 21);
    expect(first(w).ledger.some((e) => e.note.includes("收购余粮"))).toBe(true);
    const poor = world();
    createSect(poor, plan);
    first(poor).society!.market.buyerCash = 0;
    run(poor, 9);
    expect(first(poor).society!.market.profit).toBe(0);
    expect(poor.items.some((i) => i.craft?.slot === "held")).toBe(false);
  });
  it("无门内知情人不立案，后来有证人逐步移交、询问、逐出、追缉", () => {
    const w = world();
    createSect(w, { ...plan, creed: "不得盗窃，违者逐出追杀" });
    const facts = {
      line: "杨锐盗走货物",
      kind: "betray" as const,
      who: ["杨锐", "过客"],
      action: "steal",
      outcome: "completed",
      round: 2,
    };
    w.ext.npcEvents = appendEvent([], { ...facts, knownBy: ["过客", "杨锐"] });
    run(w, 3);
    expect(first(w).society?.cases).toHaveLength(0);
    w.ext.npcEvents![0].knownBy.push("林棠");
    run(w, 5);
    expect(first(w).society?.cases[0].stage).toBe("question");
    run(w, 9);
    expect(w.sheets.杨锐.orderId).toBeUndefined();
    expect(first(w).society?.cases[0].stage).toBe("hunt");
    expect(first(w).society?.cases).toHaveLength(1);
  });
  it("独立门派完成通商、议约、交接和共同履约，保留各自财物", () => {
    const w = world();
    createSect(w, plan);
    createSect(w, {
      ...plan,
      name: "白鹭社",
      base: "芦花渡",
      members: members.map((m) => ({ ...m, name: "白" + m.name })),
      candidate: { ...plan.candidate, name: "白柏安" },
    });
    run(w, 4);
    expect(first(w).society?.union?.stage).not.toBe("unified");
    run(w, 30);
    const [a, b] = w.ext.orders!;
    expect(a.society!.union?.stage).toBe("unified");
    expect(b.society!.union?.ruler).toBe(a.society!.union?.ruler);
    expect(a.treasury).not.toBe(b.treasury);
    expect(new Set(w.items.filter((i) => i.craft).map((i) => i.craft!.id)).size).toBe(
      w.items.filter((i) => i.craft).length,
    );
  });
  it("真实到访才可从驿站返城", () => {
    const w = world();
    createSect(w, plan);
    expect(() => sectAction(w, first(w), "return", "")).toThrow();
    w.ext.places!.current = plan.base;
    sectAction(w, first(w), "return", "");
    expect(w.ext.places!.current).toBe("南津镇");
    expect(() => sectAction(w, first(w), "return", "")).toThrow();
  });
});

it("同一回合不能无限生成据点；拒绝的原成员不能被补招替换", () => {
  const w = world();
  w.entities = [
    { type: "faction", name: "朝阳派" },
    { type: "faction", name: "重霄派" },
  ];
  settleSects(w);
  const saved = JSON.stringify(w);
  settleSects(w);
  expect(JSON.stringify(w)).toBe(saved);
  const other = world();
  const o = createSect(other, { ...plan, members: members.slice(0, 3) });
  expect(o.members).toHaveLength(7);
  expect(o.members.every((m) => other.sheets[m.name].foundingOath.agreed)).toBe(true);
  const dead = world();
  dead.sheets.杨锐 = { name: "杨锐", dead: true };
  expect(() => createSect(dead, plan, ["杨锐"])).toThrow();
  expect(dead.ext.orders).toBeUndefined();
});

it("拒收不合门规的人，敌视女性的门派仅对实际到场的女角色发动拦截", () => {
  const w = world();
  const fierce = {
    ...plan,
    creed: "仇视女性；只收战斗好手",
    members: members.map((m) => ({ ...m, gender: "男" })),
    candidate: { ...plan.candidate, skill: "抄经", gender: "男" },
  };
  expect(() =>
    createSect(world(), {
      ...fierce,
      members: fierce.members.map((m, i) => (i ? m : { ...m, skill: "炒菜" })),
    }),
  ).toThrow();
  createSect(w, fierce);
  w.sheets.陆云.gender = "女";
  run(w, 6);
  expect(first(w).society?.raid).toBeUndefined();
  expect(w.sheets.柏安).toBeUndefined();
  w.ext.places!.current = plan.base;
  run(w, 7);
  expect(first(w).society?.raid?.target).toBe("陆云");
});

it("亲见、在场和已办成的行为才产生追责，举报后可申辩，逐出要真的清权", () => {
  const w = world();
  w.ext.places!.current = plan.base;
  createSect(
    w,
    {
      ...plan,
      creed: "不得盗窃；违者逐出",
      members: [{ ...members[0], name: w.me }, ...members.slice(1)],
    },
    [w.me],
  );
  const e = {
    line: "陆云伸手偷拿",
    kind: "panel" as const,
    who: [w.me, "林棠"],
    action: "steal",
    knownBy: [w.me, "林棠"],
  };
  w.ext.npcEvents = appendEvent([], { ...e, outcome: "blocked", round: 2 });
  run(w, 4);
  expect(first(w).society?.cases).toHaveLength(0);
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, { ...e, outcome: "gained", round: 5 });
  run(w, 6);
  sectAction(w, first(w), "answer", "认错，愿意补过");
  run(w, 9);
  expect(first(w).society?.cases[0].stage).toBe("warned");
  expect(w.sheets.陆云.orderId).toBe(first(w).id);
  w.ext.npcEvents = appendEvent(w.ext.npcEvents, { ...e, outcome: "gained", round: 10 });
  run(w, 14);
  expect(w.sheets.陆云.orderId).toBeUndefined();
  expect(w.ext.factions?.some((f) => f.name === plan.name)).toBeFalsy();
  expect(first(w).members[0].name).not.toBe(w.me);
});

it("换章后接着走，已扣款货物不重新买，旧案不重复判", () => {
  const w = world();
  createSect(w, plan);
  run(w, 3);
  w.session = "next";
  w.round = 1;
  settleSects(w);
  expect(first(w).society?.market.due).toBe(8);
  run(w, 2);
  expect(first(w).society?.market.profit).toBe(10);
  expect(first(w).ledger.filter((l) => l.note.includes("购桐油"))).toHaveLength(1);
});

it("玩家知情可暂不举报，主动报案后不重复收件", () => {
  const w = world();
  w.ext.places!.current = plan.base;
  createSect(w, { ...plan, members: [{ ...members[0], name: w.me }, ...members.slice(1)] }, [w.me]);
  w.ext.npcEvents = appendEvent([], {
    line: "杨锐偷走货物",
    kind: "panel",
    action: "steal",
    round: 2,
    who: ["杨锐", "客商"],
    knownBy: [w.me, "杨锐"],
  });
  const evidence = w.ext.npcEvents[0].id;
  run(w, 4);
  expect(first(w).society?.cases).toHaveLength(0);
  expect(() => sectAction(w, first(w), "report", "伪造")).toThrow();
  sectAction(w, first(w), "report", evidence);
  expect(() => sectAction(w, first(w), "report", evidence)).toThrow();
  expect(first(w).society?.cases).toHaveLength(1);
});
it("水损折本，已拿到的款不能重复结入总账", () => {
  const w = world();
  createSect(w, plan);
  run(w, 2);
  first(w).society!.market.loss = true;
  run(w, 3);
  expect(first(w).silver).toBe(26);
  expect(first(w).society!.market.profit).toBe(-4);
  expect(w.items.some((i) => i.craft?.slot === "held")).toBe(false);
});
it("同盟三个月过账逐笔平衡，老掌门离世后由真人接任，徒弟保留已学内容", () => {
  const w = world();
  createSect(w, plan);
  createSect(w, {
    ...plan,
    name: "北渡社",
    base: "北渡",
    members: members.map((m) => ({ ...m, name: "北" + m.name })),
    candidate: { ...plan.candidate, name: "北柏安" },
  });
  run(w, 31);
  const disciple = first(w).society!.lineage.students[0];
  expect(disciple).toBeTruthy();
  w.sheets.方舟.dead = true;
  run(w, 90);
  expect(first(w).members[0].name).not.toBe("方舟");
  expect(first(w).society!.lineage.teacher).not.toBe("方舟");
  expect(
    w.sheets[disciple].powerPanel.arts.some((a: any) => a.name === first(w).society!.lineage.art),
  ).toBe(true);
  for (const order of w.ext.orders!) {
    expect(order.ledger.reduce((n, e) => n + e.silverDelta, 0)).toBe(order.silver);
    expect(order.silver).toBeGreaterThanOrEqual(0);
    expect(order.society!.market.buyerCash).toBeGreaterThanOrEqual(0);
  }
});

it("堂主用款改建，开工停业、完工恢复，重提同一升级不扣钱", () => {
  const w = world();
  w.ext.places!.current = plan.base;
  const o = createSect(w, { ...plan, members: [{ ...members[0], name: w.me }, ...members.slice(1)] }, [
    w.me,
  ]);
  sectAction(w, o, "upgrade", "码头");
  expect(o.silver).toBe(24);
  expect(() => sectAction(w, o, "upgrade", "码头")).toThrow();
  run(w, 3);
  expect(first(w).society!.buildings.find((b) => b.kind === "dock")?.state).toBe("营业");
  expect(first(w).society!.market.voyages).toBe(0);
});
it("取得共约后通票可实际到对岸，拒绝履约后取消", () => {
  const w = world();
  w.ext.places!.current = plan.base;
  createSect(w, { ...plan, members: [{ ...members[0], name: w.me }, ...members.slice(1)] }, [w.me]);
  createSect(w, {
    ...plan,
    name: "白鹭社",
    base: "芦花渡",
    members: members.map((m) => ({ ...m, name: "白" + m.name })),
    candidate: { ...plan.candidate, name: "白柏安" },
  });
  expect(() => sectAction(w, first(w), "pass", "芦花渡")).toThrow();
  run(w, 24);
  expect(first(w).society!.union?.stage).toBe("unified");
  expect(sectAction(w, first(w), "pass", "芦花渡")).toContain("凭共约抵达");
  expect(w.ext.places?.current).toBe("芦花渡");
  first(w).society!.priority = "分立";
  run(w, 27);
  expect(first(w).society!.charters).toBeUndefined();
});
it("在押者不能联署", () => {
  const w = world();
  w.sheets.林棠 = { name: "林棠", role: "管事", age: 27, captive: true, location: plan.base };
  expect(() => createSect(w, plan, ["林棠"])).toThrow();
});

it("同一天内反复行动不消耗七日缴款宽限", () => {
  const w = world();
  createSect(w, plan);
  createSect(w, {
    ...plan,
    name: "白鹭社",
    base: "芦花渡",
    members: members.map((m) => ({ ...m, name: "白" + m.name })),
    candidate: { ...plan.candidate, name: "白柏安" },
  });
  for (let round = 2; round <= 55; round++) {
    w.round = round;
    w.day = Math.min(6, 1 + Math.floor(round / 6));
    settleSects(w);
  }
  expect(first(w).society?.union?.stage).toBe("交接");
  w.day = 7;
  w.round++;
  settleSects(w);
  expect(first(w).society?.union?.stage).toBe("unified");
});
