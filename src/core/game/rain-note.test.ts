import { it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { worldStep, worldView, inference } from "./rain-world";
import { visitState } from "./town-visit";
import { hallStep } from "./rain-live";
import { hallNote } from "./rain-note";
import type { RainState } from "./rain-house";

function session(): RainState {
  return {
    session: "note",
    round: 3,
    me: "阿青",
    sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 24, gender: "女", status: { stamina: 90 } } },
    ext: {
      brothel: { ...emptyBrothelState(), entered: true },
      economy: { wallet: { amount: 500, currency: "灵石" } },
      clock: { day: 3, period: 2, clockVersion: 2 },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
    },
  };
}
const clockOf = (s: RainState) => JSON.parse(JSON.stringify(s.ext.clock));
const findLine = (s: RainState, text: string) =>
  (s.ext.npcEvents || []).find((e: Record<string, any>) => String(e.line || "").includes(text));

it("公开夹花先要赠花，厅里看见的人进知情范围，没看见的人不知情", () => {
  const s = session();
  expect(() =>
    hallStep(s, { op: "hall_note", name: "柳眠", text: "散场等我", id: "flower" }, ["谢折枝"]),
  ).toThrow();
  hallStep(s, { op: "hall_tip", name: "柳眠", id: "30" }, ["谢折枝"]);
  const line = hallStep(s, { op: "hall_note", name: "柳眠", text: "散场等我", id: "flower" }, ["谢折枝"]);
  expect(line).toContain("谢折枝");
  const event = findLine(s, "散场等我")!;
  expect(event.knownBy).toEqual(expect.arrayContaining(["阿青", "柳眠", "谢折枝"]));
  expect(event.knownBy).not.toContain("白蘅");
  // 目击者只是知道，不算当事人
  expect(event.who).toEqual(["阿青", "柳眠"]);
});

it("公开夹花把在场的目击者都记进知情范围，不截断；执事不算看客", () => {
  const s = session();
  const allowed = ["谢折枝", "柳眠", "顾三", "沈五", "九娘", "小满"];
  hallStep(s, { op: "hall_tip", name: "白蘅", id: "30" }, allowed);
  hallStep(s, { op: "hall_note", name: "白蘅", text: "散场见", id: "flower" }, allowed);
  const event = findLine(s, "散场见")!;
  expect(event.knownBy).toEqual(expect.arrayContaining(["谢折枝", "柳眠", "顾三", "沈五"]));
  expect(event.knownBy).not.toContain("九娘");
  expect(event.knownBy).not.toContain("小满");
});

it("托小满转交欠一个人情，小满知道你在找谁；回笺带进同一雅间", () => {
  const s = session();
  worldStep(s, { op: "hall_note", name: "白蘅", text: "想听你的琴", id: "xiaoman" });
  expect(worldView(s).live.favors).toBe(1);
  expect(worldView(s).balance).toBe(500);
  const event = findLine(s, "想听你的琴")!;
  expect(event.knownBy).toEqual(expect.arrayContaining(["阿青", "白蘅", "小满"]));
  expect(event.knownBy).not.toContain("柳眠");
  worldStep(s, { op: "hall_book", name: "白蘅", id: "arts" });
  expect(worldView(s).seat?.lines[0]?.text).toBe("想听你的琴");
});

it("同一班只递一笺，重复递笺被拦下且不扣钱", () => {
  const s = session();
  worldStep(s, { op: "hall_note", name: "白蘅", text: "第一次", id: "xiaoman" });
  expect(() => worldStep(s, { op: "hall_note", name: "白蘅", text: "第二次", id: "xiaoman" })).toThrow();
  expect(worldView(s).balance).toBe(500);
  expect(worldView(s).live.messages?.["白蘅"]?.text).toBe("第一次");
});

it("等散场只耗一个时段；夜里闭馆就等到次日开厅，笺照样带进雅间", () => {
  const s = session();
  s.ext.clock = { day: 3, period: 5, clockVersion: 2 }; // 夜：下一格闭馆
  worldStep(s, { op: "hall_note", name: "白蘅", text: "散场留步", id: "wait" });
  expect(clockOf(s)).toEqual({ day: 4, period: 1, clockVersion: 2 });
  expect(worldView(s).live.messages?.["白蘅"]?.text).toBe("散场留步");
  expect(worldView(s).live.unsent).toEqual([]);
  worldStep(s, { op: "hall_book", name: "白蘅", id: "arts" });
  expect(worldView(s).seat?.lines[0]?.text).toBe("散场留步");
});

it("等散场时人已不在厅里就把笺留在手里，不写成已送到", () => {
  const s = session();
  s.sheets.白蘅.away = true;
  const h: Record<string, any> = {};
  const out = hallNote(s, h, "白蘅", "明晚听琴", "wait", [], false);
  expect(out.sent).toBe(false);
  expect(h.messages?.["白蘅"]).toBeUndefined();
  expect(h.unsent?.[0]?.name).toBe("白蘅");
  expect(out.message).toContain("不在厅里");
});

it("三条路都落回同一间雅房，开场都带着原笺", () => {
  for (const via of ["flower", "xiaoman", "wait"] as const) {
    const s = session();
    if (via === "flower") worldStep(s, { op: "hall_tip", name: "白蘅", id: "30" });
    worldStep(s, { op: "hall_note", name: "白蘅", text: "雅间见", id: via });
    worldStep(s, { op: "hall_book", name: "白蘅", id: "arts" });
    expect(worldView(s).seat?.lines[0]?.text).toBe("雅间见");
    expect(worldView(s).seat?.lines).toHaveLength(1);
  }
});

it("推演只把本人知道的事交给这个角色，旁人看不到", () => {
  const s = session();
  worldStep(s, { op: "hall_note", name: "白蘅", text: "散场留步", id: "xiaoman" });
  worldStep(s, { op: "hall_book", name: "白蘅", id: "arts" });
  const talk = inference(s, { op: "talk", text: "今晚的琴" });
  expect(talk?.context.npcKnows?.some((l: string) => l.includes("散场留步"))).toBe(true);
  // 没经手的小满以外的人（比如柳眠）没有这条知情
  expect((s.ext.npcEvents || []).some((e: Record<string, any>) => e.knownBy?.includes("柳眠") && String(e.line).includes("散场留步"))).toBe(false);
});

// —— P1：回笺由模型按人物说，不再是正则套话 ——

it("hall_note 接模型回笺：写的回笺由模型给，不用正则套话", () => {
  const s = session();
  const line = hallStep(
    s,
    { op: "hall_note", name: "白蘅", text: "散场等我" },
    ["谢折枝"],
    { reply: "你先回，我这首弹完再说。" },
  );
  expect(line).toContain("你先回，我这首弹完再说。");
  expect(line).not.toContain("下半阕我留给你");
  expect(worldView(s).live.messages?.["白蘅"]?.reply).toBe("你先回，我这首弹完再说。");
});

it("hall_note 有 inference 任务，且把原笺与知情范围交给模型", () => {
  const s = session();
  const task = inference(s, { op: "hall_note", name: "白蘅", text: "散场等我" });
  expect(task).toBeTruthy();
  expect(task!.system).toContain("reply");
  expect(task!.context.npc).toBe("白蘅");
  expect(task!.context.action).toBe("散场等我");
  expect(task!.context.personality).toBeTruthy(); // 按人物口吻说，不是正则套话
});

it("模型没给回笺时才退回本地规则，且三种送法仍各自核对代价", () => {
  const s = session();
  const line = hallStep(s, { op: "hall_note", name: "白蘅", text: "散场等我" }, [], {});
  expect(line).toContain("回笺");
  // 夹花路仍要先赠花，模型给了回笺也不能跳过
  const s2 = session();
  expect(() =>
    hallStep(s2, { op: "hall_note", name: "柳眠", text: "散场等我", id: "flower" }, [], { reply: "好" }),
  ).toThrow();
});

// —— P1：知情簿玩家可见 ——

it("知情簿按人列出谁亲眼见过、谁只是听说，玩家在规则层可见", () => {
  const s = session();
  hallStep(s, { op: "hall_tip", name: "白蘅", id: "30" }, ["谢折枝"]);
  hallStep(s, { op: "hall_note", name: "白蘅", text: "散场见", id: "flower" }, ["谢折枝"]);
  const ledger = worldView(s).live.ledger;
  expect(Array.isArray(ledger)).toBe(true);
  const row = ledger.find((x: any) => String(x.line).includes("散场见"));
  expect(row).toBeTruthy();
  expect(row.seen).toEqual(expect.arrayContaining(["谢折枝"]));
  expect(row.parties).toEqual(["阿青", "白蘅"]);
});

// —— P2：等散场不凭空写赴约，只按真实在场状态 ——

it("等散场没送出去时只说人不在厅里，不凭空写赴了别人的约", () => {
  const s = session();
  s.sheets.白蘅.away = true;
  let msg = "";
  try { worldStep(s, { op: "hall_note", name: "白蘅", text: "明晚听琴", id: "wait" }); }
  catch (e) { msg = (e as Error).message; }
  // 走 hallNote 直取，确认文案没有「赴约」这种无凭据叙事
  const out = hallNote(s, {}, "白蘅", "明晚听琴", "wait", [], false);
  expect(out.message).toContain("不在厅里");
  expect(out.message).not.toContain("赴");
});
