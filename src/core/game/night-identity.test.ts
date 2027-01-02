import { describe, expect, it, vi } from "vitest";
import { emptyJusticeState, normalizeJustice, openCase, unmaskCases } from "./justice";
import { rollMaskExposure } from "./crime-engine";
import { generateNightScene, resolveScene } from "./night-story-server";
import { visitView } from "./town-visit";
import { exposeRumorAlias, recordCrimeRumor, spreadStreetRumor } from "./rumor-engine";

const chat = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { gameSaga: { findUnique: async () => null } } }));
vi.mock("@/core/llm/game-client", () => ({ createLLMClient: () => ({ chat }) }));
vi.mock("@/core/llm/town-gemini", () => ({ townWriter: () => ({ writerModel: "offline" }) }));

describe("目击与指认分开", () => {
  it("同标题下按名号区分案件，仅查实的名号披露真名", () => {
    const input = {alias:"蒙面夜贼",crimeLabel:"偷窃",place:"街口",detail:"门锁被撬",linkedToPlayer:false,day:1};
    const a = recordCrimeRumor(undefined,input);
    const b = recordCrimeRumor(a.mill,{...input,extraTag:"青衣客"});
    expect(b.mill.topics).toHaveLength(2);
    const exposed = exposeRumorAlias(b.mill,"蒙面夜贼","许问舟",2);
    expect(exposed.topics[0].linkedToPlayer).toBe(true);
    expect(exposed.topics[1].linkedToPlayer).toBe(false);
    expect(exposed.topics[1].detail).not.toContain("许问舟");
  });
  it("闲谈中仅提及名号的标题不算指认证据", () => {
    const a = spreadStreetRumor(undefined,{headline:"听说蒙面夜贼逃走",detail:"没人看清",personaTag:"街头闲谈",place:"街口",day:1});
    expect(exposeRumorAlias(a.mill,"蒙面夜贼","许问舟",2)).toEqual(a.mill);
  });
  it("蒙面无名案仍能报案和悬红，不计本人通缉；实名案分开", () => {
    const s = { ...emptyJusticeState(), masked: true };
    const a = openCase(s, { crime: "theft", round: 1, evidence: [{ kind: "witness", text: "周伯看见蒙面人拿走钱袋", weight: 3 }] });
    expect(a.case).toMatchObject({ identityConfirmed: false, suspectAlias: "蒙面人" });
    expect(a.state.wanted).toBe("clear");
    expect(a.state.bounty).toBeGreaterThan(0);
    const b = openCase(a.state, { crime: "theft", masked: true, identityConfirmed: true, round: 2 });
    expect(b.state.cases).toHaveLength(2);
    expect(b.case.identityConfirmed).toBe(true);
  });
  it("旧案只看案发时的面具，明确指认保留", () => {
    const s = normalizeJustice({masked:true,wanted:"hunted",cases:[{maskedAtCrime:true},{maskedAtCrime:true,identityConfirmed:true},{}]});
    expect(s.cases[0]).toMatchObject({identityConfirmed:false,suspectAlias:"蒙面人"});
    expect(s.cases[1].identityConfirmed).toBe(true);
    expect(s.cases[2].identityConfirmed).not.toBe(false);
    expect(normalizeJustice({wanted:"hunted",cases:[{maskedAtCrime:true}]}).wanted).toBe("clear");
  });
  it("识破一个名号不牵连另一名号，空名号不能一网打尽", () => {
    const a = openCase(emptyJusticeState(), { crime: "theft", round: 1, masked:true, suspectAlias:"蒙面夜贼" });
    const b = openCase(a.state, { crime: "theft", round: 2, masked:true, suspectAlias:"铜面客" });
    expect(unmaskCases(b.state, "蒙面夜贼","目睹面具滑落", 3).unmaskedCount).toBe(1);
    expect(unmaskCases(b.state, "", "目睹面具滑落", 3).unmaskedCount).toBe(0);
  });
  it("熟人也不能听到沉默者的声音，听过声音或面具扯落仍可指认", () => {
    const silent = { masked:true, isAcquaintance:true, criticalFail:false, die:1 };
    expect(rollMaskExposure(silent).exposed).toBe(false);
    expect(rollMaskExposure({...silent, heardVoice:true}).exposed).toBe(true);
    expect(rollMaskExposure({...silent, criticalFail:true}).maskRipped).toBe(true);
    expect(rollMaskExposure({...silent, masked:false}).exposed).toBe(true);
  });
});

it("蒙面场景的历史、提示与模型回显都不透露真名，保留未涉身份的线索", async () => {
  const ext = {clock:{day:5,period:1}, justice:{masked:true}, townBag:{面具:1}, townVisit:{venue:"market",room:"tea"}};
  const sheets = {许问舟:{age:30}, 周伯:{age:55}};
  const view = visitView(ext, "许问舟", sheets);
  view.v.night.clues.push("许问舟的印记","桌上有半盏茶");
  chat.mockResolvedValueOnce({content: JSON.stringify({title:"许问舟进门",text:"周伯叫出许问舟的名字。",choices:["许问舟离开","观察"],clue:"许问舟的鞋印"})});
  const g = await generateNightScene(view,"observe",0,"test");
  const prompt=JSON.stringify(chat.mock.calls.at(-1)![0].messages);
  expect(prompt).toContain("蒙面人");
  expect(prompt).not.toContain("许问舟");
  expect(prompt).toContain("桌上有半盏茶");
  expect(JSON.stringify(g)).not.toContain("许问舟");
  const result=resolveScene(ext,view,sheets,g);
  expect(JSON.stringify(result.patch.townVisit.night.scene)).not.toContain("许问舟");
  expect(view.city.me).toBe("许问舟");
  expect(view.v.night.clues).toContain("许问舟的印记");
});

it("酒楼住客会记住自己见过的蒙面人，不套用实名旧交", async () => {
  const ext = {clock:{day:5,period:1}, justice:{masked:true}, townBag:{面具:1}, townVisit:{venue:"inn"}};
  const sheets = {许问舟:{age:30}};
  const view = visitView(ext, "许问舟", sheets);
  const actor = view.people.find(name => !view.sleeping.includes(name))!;
  expect(actor).toBeTruthy();
  const gen = {actor,seed:"街谈",title:"茶盏落地",text:"杯子掉在地上。",choices:["观察","离开"],intent:"停步",invite:false,clue:"",event:undefined};
  resolveScene(ext,view,sheets,gen);
  const memory = view.v.inn.people[actor].memory;
  expect(memory.at(-1)).toContain("蒙面人 · 茶盏落地");
  memory.push("许问舟订了酒菜");
  view.v.night.scene = null;
  chat.mockResolvedValueOnce({ content:JSON.stringify({title:"酒香",text:"客人喝了口酒。",choices:["观察","离开"]}) });
  await generateNightScene(view,"observe",0,"test");
  const prompt=JSON.stringify(chat.mock.calls.at(-1)![0].messages);
  expect(prompt).toContain("茶盏落地");
  expect(prompt).not.toContain("许问舟");
});

it("没买黑市面具时，单独伪造蒙面开关不能匿名进夜场",()=>{
 const view=visitView({clock:{day:5,period:1},justice:{masked:true},townVisit:{venue:"market",room:"tea"}},"许问舟",{许问舟:{age:30},周伯:{age:55}});
 expect(view.crime.masked).toBe(false);
 expect(view.watch.masked).toBe(false);
});
