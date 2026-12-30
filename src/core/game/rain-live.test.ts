import { it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { worldStep, worldView } from "./rain-world";
import { visitState, visitView } from "./town-visit";
import type { RainState } from "./rain-house";
function session(): RainState {
  return {
    session: "foyer",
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
it("上台的艺人只在台上，邀席后人随席走，花笺带入交谈", () => {
  const s = session();
  const v = worldView(s);
  const name = v.live.stage;
  expect(name).toBe("柳眠");
  expect(visitView(s.ext, s.me, s.sheets).people).toContain(name);
  worldStep(s, { op: "hall_note", name, text: "等我回来听下半阕" });
  worldStep(s, { op: "hall_tip", id: "30", name });
  expect(worldView(s).balance).toBe(470);
  worldStep(s, { op: "hall_book", name, id: "arts" });
  expect(worldView(s).balance).toBe(410);
  expect(worldView(s).seat?.lines[0]?.text).toContain("下半阕");
  expect(worldView(s).live.stage).not.toBe(name);
  expect(visitView(s.ext, s.me, s.sheets).people).not.toContain(name);
  s.ext.townVisit.room = "chamber";
  expect(visitView(s.ext, s.me, s.sheets).people).toContain(name);
  expect(() => worldStep(s, { op: "invite" }, { consent: true })).toThrow();
});
it("从去处直达听雨楼落在默认花厅，雅间不能重复入席", () => {
  const s = session();
  s.ext.townVisit.room = "";
  worldStep(s, { op:"hall_book", name:"柳眠", id:"open" });
  expect(worldView(s).seat?.name).toBe("柳眠");
  expect(worldView(s).balance).toBe(440);
  const other = session();
  other.ext.townVisit.room = "chamber";
  expect(()=>worldStep(other,{op:"hall_book",name:"柳眠",id:"open"})).toThrow("请回到花厅");
});

it("雅席可直接私邀，角色应允后能切换演出，回席清除状态",()=>{
  const s=session();
  worldStep(s,{op:"hall_book",name:"柳眠",id:"open"});
  s.ext.townVisit.room="chamber";
  const invite={op:"invite",name:"柳眠",choice:"direct"};
  worldStep(s,invite,{consent:true,reply:"好。"});
  expect(worldView(s).seat).toMatchObject({agreed:true,canStage:true});
  worldStep(s,{op:"stop",name:"柳眠"});
  expect(worldView(s).seat?.agreed).toBe(false);
});
it("散座当天不重复收茶钱，换人不串账", () => {
  const s = session();
  const act = { op: "hall_song", name: "柳眠" };
  worldStep(s, act);
  worldStep(s, act);
  expect(worldView(s).balance).toBe(492);
  worldStep(s, { op: "hall_song", name: "白蘅" });
  expect(worldView(s).balance).toBe(484);
  expect(worldView(s).live.stage).toBe("白蘅");
});
it("拒绝伪造赏钱和跨房旧按钮，离场和伤亡实时生效", () => {
  const s = session();
  const b = { op: "hall_tip", id: "-30", name: "柳眠" };
  expect(() => worldStep(s, b)).toThrow();
  s.sheets.柳眠.dead = true;
  expect(() => worldStep(s, { ...b, id: "10" })).toThrow();
  expect(worldView(s).live.stage).not.toBe("柳眠");
  s.ext.townVisit.room = "ledger";
  expect(() => worldStep(s, { op: "hall_song", name: "白蘅" })).toThrow();
  expect(worldView(s).balance).toBe(500);
});
it("挂牌、登台、客人递帖、接待是不同的动作，不刷客不直接收钱", () => {
  const s = session();
  expect(() => worldStep(s, { op: "hall_work", id: "qin" })).toThrow();
  worldStep(s, { op: "join" });
  worldStep(s, { op: "hall_work", id: "qin" });
  const v = worldView(s),
    name = v.live.guests[0].name;
  expect(s.sheets[name]).toBeTruthy();
  expect(v.seat).toBeNull();
  expect(s.ext.brothel.shifts.at(-1).selfShare).toBe(v.balance - 500);
  expect(v.actor.stamina).toBe(87);
  expect(() => worldStep(s, { op: "hall_work", id: "qin" })).toThrow();
  expect(() => worldStep(s, { op: "hall_host", name: "白蘅" })).toThrow();
  worldStep(s, { op: "hall_host", name });
  const after = worldView(s);
  expect(after.seat?.name).toBe(name);
  expect(after.actor.stamina).toBe(83);
  expect(after.balance).toBe(v.balance);
  expect(after.live.guests.map((x) => x.name)).not.toContain(name);
});
it("未应约的客人随时辰散场，不能用旧名帖接席", () => {
  const s = session();
  worldStep(s, { op: "join" });
  worldStep(s, { op: "hall_work", id: "wait" });
  const name = worldView(s).live.guests[0].name;
  s.ext.clock.period = 5;
  expect(() => worldStep(s, { op: "hall_host", name })).toThrow();
  expect(worldView(s).live.guests).toHaveLength(0);
});
it("点曲后细听只学一次，隔日重听也不能刷谈资", () => {
  const s = session(),
    name = "柳眠";
  const listen = () => worldStep(s, { op: "hall_hear", name });
  expect(listen).toThrow();
  worldStep(s, { op: "hall_song", name });
  listen();
  expect(listen).toThrow();
  expect(worldView(s).topics).toBe(1);
  expect(worldView(s).actor.stamina).toBe(89);
  s.ext.clock.day++;
  worldStep(s, { op: "hall_song", name });
  expect(listen).toThrow();
});
it("跨夜赴约带上花笺，入座前不预扣，散席留收据", () => {
  const s = session(),
    name = "白蘅";
  s.ext.clock.period = 5;
  worldStep(s, { op: "hall_note", name, text: "记得带琴" });
  worldStep(s, { op: "hall_reserve", name });
  expect(worldView(s).balance).toBe(500);
  expect(() => worldStep(s, { op: "hall_reserve", name })).toThrow();
  s.ext.clock = { day: 4, period: 0, clockVersion: 2 };
  expect(worldView(s).live.appointment.ready).toBe(false);
  s.ext.clock.period = 1;
  expect(worldView(s).live.appointment.ready).toBe(true);
  worldStep(s, { op: "hall_book", id: "arts", name });
  expect(worldView(s).seat?.lines[0].text).toBe("记得带琴");
  expect(worldView(s).live.appointment).toBeUndefined();
  const summary = worldStep(s, { op: "cancel" });
  expect(worldView(s).live.lastTable).toMatchObject({ name, summary });
});
it("迟到和离场都清掉约帖，敬酒要先叫酒，赠花计入花榜", () => {
  const s = session(),
    name = "柳眠";
  const reserve = () => worldStep(s, { op: "hall_reserve", name });
  reserve();
  s.ext.clock.day++;
  expect(worldView(s).live.appointment).toBeUndefined();
  const toast = () => worldStep(s, { op: "hall_toast", name });
  expect(toast).toThrow();
  worldStep(s, { op: "hall_wine" });
  toast();
  expect(toast).toThrow();
  const score = () => worldView(s).board.find((x) => x.name === name)!.score;
  const first = score();
  worldStep(s, { op: "hall_tip", name, id: "30" });
  expect(score()).toBe(first + 3);
  reserve();
  s.sheets[name].away = true;
  expect(worldView(s).live.appointment).toBeUndefined();
});
