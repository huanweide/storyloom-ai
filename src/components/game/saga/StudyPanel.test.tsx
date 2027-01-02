// @vitest-environment jsdom
import { CharacterSheetView } from "./CharacterSheetView";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PersonPanel } from "./PersonPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function openPanel(name: string) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    sheets: {
      陆云: {name:"陆云", avatarVersion:1, abilities:["听风"]},
      青竹: {name:"青竹", avatarVersion:1, abilities:["回浪剑（近战 +12）"]},
    },
  })));
  const act = vi.fn();
  render(<PersonPanel open name={name} isSelf={name==="陆云"} sagaId="story" sessionId="chapter"
    level={2} extSlots={[]} items={[{name:"飞花剑谱",quantity:1,owner:"主角"}]}
    onAct={act} onClose={()=>{}}/>);
  fireEvent.click(await screen.findByRole("tab", {name:"本事"}));
  return act;
}
it("本人本事页可练旧学、研读随身书，也可手写", async () => {
  const act = await openPanel("陆云");
  fireEvent.click(await screen.findByRole("button", {name:"听风"}));
  fireEvent.click(await screen.findByRole("button", {name:"再练"}));
  expect(act).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox",{name:"修习行动"})).toHaveValue("练习「听风」");
  fireEvent.click(screen.getByRole("button", {name:"研读飞花剑谱"}));
  expect(act).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox",{name:"修习行动"})).toHaveValue("参悟《飞花剑谱》");
  const input = screen.getByRole("textbox", {name:"修习行动"});
  fireEvent.change(input, {target:{value:"跟青竹学回浪剑"}});
  fireEvent.click(screen.getByRole("button", {name:"修习"}));
  expect(act).toHaveBeenCalledWith("跟青竹学回浪剑", "custom");
});
it("向他人请教仅声明请求，隐藏数值", async () => {
  const act = await openPanel("青竹");
  fireEvent.click(await screen.findByRole("button", {name:"请教回浪剑"}));
  expect(act).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name:"修习"}));
  expect(act).toHaveBeenCalledWith("向青竹请教「回浪剑」并跟练", "custom");
  expect(screen.queryByRole("button", {name:"研读飞花剑谱"})).toBeNull();
  expect(screen.queryByPlaceholderText("对青竹做什么，直接写")).toBeNull();
});

it("本人角色卡从本事页进入真实回合组件，一次研读只发一次", async () => {
  const actions: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (url:string, init?:RequestInit) => {
    if (url.includes("/world/seclusion")) return Response.json({
      playerName:"陆云", manuals:[{name:"飞花剑谱", quantity:1}], arts:[{name:"步法"}],
    });
    if (url === "/api/game/roll") return Response.json({ok:true, skipped:true});
    if (url === "/api/game/action") {
      actions.push(JSON.parse(String(init?.body)));
      return new Response('data: {"type":"game_done","narrative":"你照着飞花剑谱演练。","currentRound":2}\n\n');
    }
    return Response.json({ok:true, summary:{turns:[]}});
  });
  render(<CharacterSheetView sheet={{name:"陆云",isPlayer:true}} grouped={{}}
    playerName="陆云" sessionId="chapter" sagaId="story"/>);
  fireEvent.click(screen.getByRole("button", {name:"本事"}));
  fireEvent.click(await screen.findByRole("button", {name:"研读飞花剑谱"}));
  expect(actions).toEqual([]);
  fireEvent.click(screen.getByRole("button", {name:"修习"}));
  await waitFor(()=>expect(actions).toEqual([expect.objectContaining({
    actionText:"参悟《飞花剑谱》", sessionId:"chapter", actionType:"custom",
  })]));
});

it("风险确认前不提交，确认后填声明；取消不会换掉原话",async()=>{
  const act=await openPanel("陆云");
  const field=screen.getByRole("textbox",{name:"修习行动"});
  fireEvent.change(field,{target:{value:"静坐听雨"}});
  fireEvent.click(screen.getByRole("button",{name:"逆练飞花剑谱"}));
  expect(screen.getByRole("alertdialog")).toHaveTextContent("逆经");
  fireEvent.click(screen.getByRole("button",{name:"作罢"}));
  expect(field).toHaveValue("静坐听雨");
  fireEvent.click(screen.getByRole("button",{name:"逆练飞花剑谱"}));
  fireEvent.click(screen.getByRole("button",{name:"仍要逆练"}));
  expect(field).toHaveValue("已知逆经之险，仍要逆练《飞花剑谱》");
  expect(act).not.toHaveBeenCalled();
});
it("同名手作填可读的次序，不把存档编号写进玩家声明",async()=>{
 const {StudyPanel}=await import("./StudyPanel");
 const act=vi.fn();
 const items=[1,2].map(n=>({name:"柳叶飞刀",owner:"主角",quantity:1,studyPiece:{id:"wf:study:example:"+n,kind:"metal",grade:"精制",detail:"薄刃"}}));
 render(<StudyPanel sheet={{name:"陆云"}} self items={items} onAct={act}/>);
 fireEvent.click(screen.getAllByRole("button",{name:"抵押"})[1]);
 expect(screen.getByRole("textbox",{name:"修习行动"})).toHaveValue("抵押「柳叶飞刀」〔手作第2件〕");
 expect(act).not.toHaveBeenCalled();
});
