import { beforeEach, expect, it, vi } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "@/core/game/brothel";
import { visitState } from "@/core/game/town-visit";
import { GET, POST } from "./route";

type Row = Record<string, any>;
const mock = vi.hoisted(() => ({ save: {} as Row, reply: vi.fn() }));
vi.mock("@/core/llm/game-client", () => ({ completeText: mock.reply }));
vi.mock("@/lib/prisma", () => {
  // 读写都断开对象引用，避免未提交的修改误入读回结果。
  const clone = (s: Row) => JSON.parse(JSON.stringify(s));
  const db = {
    gameSession: {
      findUnique: async () => clone(mock.save),
      update: async ({ data }: Row) => clone(Object.assign(mock.save, clone(data))),
    },
    gameSaga: { update: async ({ data }: Row) => Object.assign(mock.save.saga, clone(data)) },
  };
  return { prisma: { ...db, $transaction: async (run: (d: Row) => Promise<Row>) => run(db) } };
});

const url = "http://localhost/api/game/world/rain?sessionId=rain";
const read = async () => (await GET(new Request(url))).json();
async function step(op: string, extra: Row = {}, status = 200) {
  const rev = (await read()).rev;
  const response = await POST(new Request(url, {
    method: "POST",
    body: JSON.stringify({ sessionId: "rain", rev, op, name: "柳眠", ...extra }),
  }));
  const body = await response.json();
  expect(response.status, op + " · " + (body.error || "")).toBe(status);
  return body;
}
const move = (room: string) => { mock.save.extensions.townVisit.room = room; };
const book = async () => {
  const first = await read();
  expect((await step("hall_book", { id: "arts" })).balance).toBe(440);
  await step("hall_book", { id: "arts", rev: first.rev }, 409);
  move("chamber");
  await step("parlor", { id: "show" });
  expect(mock.reply).not.toHaveBeenCalled();
};
beforeEach(() => {
  mock.reply.mockReset();
  const sheets: Row = { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 27, gender: "女" } };
  sheets.柳眠.artOnly = true;
  mock.save = {
    id: "rain", currentRound: 2, sagaId: "rain-story", saga: { playAsName: "阿青", characterSheets: sheets, relations: {} },
    extensions: {
      brothel: { ...emptyBrothelState(), entered: true },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
      clock: { day: 3, period: 2 }, economy: { wallet: { amount: 500, currency: "文" } },
    },
  };
});
it("自由议事按当席五人生成，模型不能篡改结算，离线仍能开会",async()=>{
  const saved=process.env.RAIN_OFFLINE;
  try {
    process.env.RAIN_OFFLINE="0";
    mock.save.saga.characterSheets.阿青.rainCareer={tower:{audience:"old",sponsor:"旧识"}};
    await step("tower_stairs");
    await step("tower_answer",{id:"seal"});
    mock.reply.mockResolvedValueOnce(JSON.stringify({voices:["先听听。","我守门。","我要验票。","留些药。","我去探信。"],gold:9999}));
    const first=await step("tower_declare",{text:"议事 扩建暗牢"});
    expect(first.tower.upper.hq.meeting.voices[1].line).toBe("我守门。");
    expect(first.balance).toBe(500);
    await step("tower_declare",{text:"搁置"});
    mock.reply.mockRejectedValueOnce(new Error("offline"));
    const second=await step("tower_declare",{text:"议事 分账"});
    expect(second.tower.upper.hq.meeting.voices).toHaveLength(5);
    expect(mock.save.extensions.npcEvents.at(-1).turnId).toBeNull();
    await step("tower_declare",{text:"搁置",rev:first.rev},409);
  } finally {
    if(saved===undefined) delete process.env.RAIN_OFFLINE;
    else process.env.RAIN_OFFLINE=saved;
  }
});
it("进楼后空房间沿用花厅，未进楼和外地不能冒用", async () => {
  move("");
  const floor=await read();
  expect(floor.tower?.room).toBe("hall");
  await step("tower_listen_in",{id:"score"});
  expect(mock.save.extensions.townVisit.room).toBe("hall");
  move("");
  mock.save.extensions.brothel.entered=false;
  expect((await read()).tower).toBeUndefined();
  mock.save.extensions.townVisit.venue="inn";
  expect((await read()).tower).toBeUndefined();
});
it("守卫和柜台走本地规则，旧版本重提不能再次结账", async () => {
  await step("tower_listen_in",{id:"score"});
  const gate = await step("tower_stairs");
  expect(gate.tower.upper).toBeUndefined();
  const upper = await step("tower_answer",{id:"tune"});
  const row = upper.tower.upper.desk.rows[0];
  const payload = {id:row.id,text:"books",rev:upper.rev};
  await step("tower_half",payload);
  await step("tower_half",payload,409);
  const saved = await read();
  expect(saved.balance).toBe(upper.balance + Math.floor(row.bids[0].price/2));
  expect(saved.tower.upper.desk.ledger).toHaveLength(1);
  expect(mock.reply).not.toHaveBeenCalled();
});
it("接口重读同一人物的内房、原席、关系和挂牌，下次购买单独结算", async () => {
  const artist = () => mock.save.saga.characterSheets.柳眠;
  const original = artist().role;
  await book();
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"进屋说吧。","listing":"open"}');
  await step("confide");
  expect((await read()).seat).toMatchObject({ name: "柳眠", inner: true, agreed: false });
  expect(artist().artOnly).toBe(true);
  mock.reply.mockResolvedValueOnce('{"reply":"我也想家。","delta":8}');
  await step("talk", { text: "我想念故乡的山水。" });
  expect((await read()).seat.lines.at(-1).reply).toBe("我也想家。");
  expect(artist().relationState.axes.affection).toBeGreaterThan(0);
  mock.reply.mockResolvedValueOnce('{"listing":"open","reply":"我往后也接雅席。"}');
  await step("listing");
  expect(artist().artOnly).toBe(false);
  expect((await read()).seat.only).toBe(true);
  await step("stop");
  expect((await read()).seat).toMatchObject({ inner: false, agreed: false });
  await step("finish");
  move("hall");
  const next = await read();
  expect(next.performers.find((x: Row) => x.name === "柳眠").only).toBe(false);
  expect(next.balance).toBe(440);
  await step("hall_book", { id: "open" });
  move("chamber");
  await step("parlor", { id: "show" });
  expect((await read()).seat).toMatchObject({ name: "柳眠", inner: false, agreed: false, only: false, role: original });
  await step("finish");
  expect((await read()).balance).toBe(380);
  expect(mock.save.extensions.npcEvents.some((e: Row) => e.line.includes("故乡的山水"))).toBe(true);
});
it("模型故障不能代替本人答应，玩家伪造同意或挂牌无效", async () => {
  await book();
  mock.reply.mockRejectedValueOnce(new Error("offline"));
  await step("confide", { consent: true, listing: "open" }, 400);
  expect((await read()).seat).toMatchObject({ inner: false, agreed: false, only: true });
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"进屋坐吧。"}');
  await step("confide");
  mock.reply.mockResolvedValueOnce('{"reply":"家里可好？"}');
  await step("talk", { text: "想念故乡的梅子。" });
  mock.reply.mockResolvedValueOnce('{"reply":"还没想过这事。"}');
  await step("listing", { listing: "open", consent: true });
  expect(mock.save.saga.characterSheets.柳眠.artOnly).toBe(true);
  mock.reply.mockRejectedValueOnce(new Error("offline"));
  await step("invite", { consent: true }, 400);
  expect((await read()).seat.agreed).toBe(false);
});

it("旧入口不能从琴席或闲谈跳到动作，本人同意后不再按满意度拦截", async () => {
  mock.save.saga.characterSheets.柳眠.artOnly = false;
  await step("hall_book", { id: "open" });
  move("chamber");
  await step("parlor", { id: "show" });
  await step("invite", {}, 400);
  expect(mock.reply).not.toHaveBeenCalled();
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"进去谈吧。"}');
  await step("confide");
  await step("invite", {}, 400);
  mock.reply.mockResolvedValueOnce('{"reply":"原来如此。","delta":-24}');
  await step("talk", { text: "我的家乡在很远的海边。" });
  expect((await read()).seat.score).toBeLessThan(30);
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"我也心悦你。"}');
  expect((await step("invite")).seat.agreed).toBe(true);
  expect((await read()).balance).toBe(440);
});

it.each(["finish", "cancel"])("%s 后即使重复请求、换人再进，双方只有一份已发生的记录", async op => {
  await book();
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"到里面说吧。"}');
  await step("confide");
  mock.reply.mockResolvedValueOnce('{"reply":"我最想念的也是那年夏天。","delta":23}');
  await step("talk", { text: "我想告诉你去年的一件事。" });
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"我愿意。"}');
  await step("invite");
  await step("tender", { id: "touch" });
  expect((await read()).seat.gesture).toBe("touch");
  const rev = (await read()).rev;
  await step(op);
  await step(op, { rev }, 409);
  await step(op, {}, 400);
  expect((await read()).balance).toBe(440);
  expect(mock.save.extensions.brothel.ledger.filter((x: Row) => x.amount === 60)).toHaveLength(1);
  move("hall");
  await step("hall_book", { id: "open", name: "谢折枝" });
  move("chamber");
  await step("talk", { text: "旧席未发完的话" }, 400);
  await step("stop", {}, 400);
  await step("cancel", {}, 400);
  expect((await read()).seat).toMatchObject({ name: "谢折枝", inner: false, agreed: false });
  expect((await read()).balance).toBe(385);
  const cards = mock.save.saga.characterSheets;
  for (const [a, b] of [["柳眠", "阿青"], ["阿青", "柳眠"]]) {
    expect(cards[a].intimacyLog).toMatchObject([{ partner: b, intimate: 1, count: 0 }]);
    expect(cards[a].totals).toMatchObject({ intimacy: 1, encounters: 0 });
  }
  expect(cards.谢折枝.intimacyLog).toBeUndefined();
});

it("内房模型故障不能产生一次对话资格、动作或双向亲密记录", async () => {
  await book();
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"到里面坐。" }');
  await step("confide");
  mock.reply.mockRejectedValueOnce(new Error("offline"));
  await step("talk", { text: "说说雨天的事。" }, 400);
  await step("invite", {}, 400);
  expect((await read()).seat.confided).toBe(false);
  mock.reply.mockResolvedValueOnce('{"reply":"我也喜欢雨天。" }');
  await step("talk", { text: "说说雨天的事。" });
  mock.reply.mockResolvedValueOnce('{"consent":true,"reply":"我也喜欢你。" }');
  const v = await step("invite");
  mock.reply.mockRejectedValueOnce(new Error("offline"));
  await step("move", { id: v.moves[0].id }, 400);
  await step("stop");
  await step("finish");
  for (const n of ["阿青", "柳眠"]) expect(mock.save.saga.characterSheets[n].intimacyLog).toBeUndefined();
});
