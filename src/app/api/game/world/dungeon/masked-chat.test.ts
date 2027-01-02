import { expect, it, vi } from "vitest";
import { POST } from "./route";

const fake = vi.hoisted(() => ({
  get: vi.fn(), complete: vi.fn(), save: vi.fn(), session: vi.fn(), sheets: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSession: { findUnique: fake.get } } }));
vi.mock("@/core/llm/game-client", () => ({ completeText: fake.complete }));
vi.mock("@/core/game/capsule-memory", () => ({ saveCapsule: fake.save }));
vi.mock("@/core/game/state-write", () => ({
  StateWriteError: class extends Error {},
  stateWriter: { updateSession: fake.session, updateSheets: fake.sheets },
}));

it.each([[true,"青禾","蒙面人"],[false,"青禾","许问舟"],[true,"许问舟","许问舟"]] as const)(
  "面具 %s 对 %s 交谈，记住 %s，玩家仍有查看权", async (masked, name, actor) => {
    const me="许问舟", ext={townBag:{面具:1},justice:{masked}};
    const sheets={许问舟:{age:30},青禾:{age:27,relationState:{imprisoned:true}, trainingState:{chatLog:[{role:"user",text:"许问舟在门外",round:1}]}}};
    fake.get.mockResolvedValueOnce({id:"unit",currentRound:2,extensions:ext,saga:{id:"stub",playAsName:me,characterSheets:sheets}});
    fake.complete.mockResolvedValueOnce("许问舟，我记得你。");
    fake.session.mockImplementationOnce((_,fn)=>fn({ext,round:2}));
    fake.sheets.mockImplementationOnce((_,fn)=>fn({sheets}));
    const response=await POST(new Request("http://localhost/api/game/world/dungeon",{method:"POST",body:JSON.stringify({sessionId:"unit",name,action:"chat",text:"茶凉了吗？"})}));
    const data=await response.json();
    expect(response.status,JSON.stringify(data)).toBe(200);
    const prompt=JSON.stringify(fake.complete.mock.calls.at(-1));
    expect(prompt).toContain(actor);
    const cap=fake.save.mock.calls.at(-1)![0];
    const event=(await fake.session.mock.results.at(-1)!.value).patch.npcEvents.at(-1);
    expect(cap.actor).toBe(actor);
    expect(cap.knownBy).toContain(me);
    expect(event.who).toContain(actor);
    expect(event.knownBy).toContain(me);
    expect(data.capsuleLine).toContain(actor);
    if(actor!==me){
      expect(prompt).not.toContain(me);
      expect(JSON.stringify([cap.summary,cap.detail,event.line,event.outcome,event.who,data.reply])).not.toContain(me);
    }
  },
);

it("模型返回前换了面具，不写入过期的身份记录", async () => {
  vi.clearAllMocks();
  fake.get.mockResolvedValueOnce({id:"unit",currentRound:2,extensions:{townBag:{面具:1},justice:{masked:true}},saga:{
    id:"stub",playAsName:"许问舟",characterSheets:{许问舟:{age:30},青禾:{age:27,relationState:{imprisoned:true}}},
  }});
  fake.complete.mockResolvedValueOnce("茶还热着。");
  fake.session.mockImplementationOnce((_,fn)=>fn({ext:{justice:{masked:false}},round:2}));
  const response=await POST(new Request("http://localhost/api/game/world/dungeon",{method:"POST",
    body:JSON.stringify({sessionId:"unit",name:"青禾",action:"free_chat",text:"茶凉了吗？"})}));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain("面具状态");
  expect(fake.sheets).not.toHaveBeenCalled();
  expect(fake.save).not.toHaveBeenCalled();
});

it("含真名的旧规矩不能经自动补写的对白泄名，原规矩仍保留",async () => {
  vi.clearAllMocks();
  const ext={townBag:{面具:1},justice:{masked:true}};
  const customRules=["每次都自称许问舟"];
  const sheets={许问舟:{age:30},青禾:{age:27,relationState:{imprisoned:true},trainingState:{customRules}}};
  fake.get.mockResolvedValueOnce({id:"unit",currentRound:2,extensions:ext,saga:{id:"stub",playAsName:"许问舟",characterSheets:sheets}});
  fake.complete.mockResolvedValueOnce("我不想这么叫。");
  fake.session.mockImplementationOnce((_,fn)=>fn({ext,round:2}));
  fake.sheets.mockImplementationOnce((_,fn)=>fn({sheets}));
  const response=await POST(new Request("http://localhost/api/game/world/dungeon",{method:"POST",
    body:JSON.stringify({sessionId:"unit",name:"青禾",action:"chat",text:"还记得吗？"})}));
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(JSON.stringify([data.reply, data.ruleBreach, fake.save.mock.calls[0][0].detail])).not.toContain("许问舟");
  expect(fake.sheets.mock.results[0].value.sheets.青禾.trainingState.customRules).toEqual(customRules);
});
