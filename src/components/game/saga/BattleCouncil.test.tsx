// @vitest-environment jsdom
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import type {FieldView} from "@/core/game/battle-formation";
import {BattleCouncil} from "./BattleCouncil";
import {FormationStage} from "./FormationStage";

function field():FieldView{
 return {id:"test",sessionId:"a",place:"荒野",clock:"午",night:false,venue:"street",revision:3,
  me:"p0",queue:["p1","p0"],spent:{},skills:[],aliases:{},rounds:[],bag:[],ground:[],
  parley:{line:"都给我停手！",agreed:[]},crowd:[{id:"w",name:"陈风"}],
  pending:{actor:"p1",target:"p0",move:"直拳"},
  fighters:[{id:"p0",side:"left",name:"阿飞",masked:false,hp:90,max:100,portrait:"/a"},
   {id:"p1",side:"right",name:"蒙面客",masked:true,covered:true,hp:100,max:100,portrait:"/b"}]};
}
it("多人宣言按顺序单独入场，交涉只发给选中的人，退场不触发逃跑",async()=>{
 const f=field();
 f.entrances=[{id:"a",name:"甲",line:"住手！",from:"sky"},{id:"b",name:"乙",line:"慢着！",from:"right"}];
 const send=vi.fn(async()=>{});
 render(<BattleCouncil field={f} busy={false} send={send}/>);
 expect(screen.getByText("「住手！」")).toBeInTheDocument();
 expect(screen.queryByText("「慢着！」")).toBeNull();
 fireEvent.click(screen.getByLabelText("听完宣言"));
 expect(screen.getByText("「慢着！」")).toBeInTheDocument();
 fireEvent.click(screen.getByLabelText("听完宣言"));
 fireEvent.click(screen.getByText("问身份"));
 expect((screen.getByLabelText("当面说") as HTMLInputElement).value).toContain("蒙着脸");
 fireEvent.click(screen.getByText("陈风"));fireEvent.click(screen.getByText("求援"));
 fireEvent.click(screen.getByText("开口"));
 expect(send).toHaveBeenCalledWith(expect.objectContaining({kind:"discuss",target:"w"}));
 fireEvent.click(screen.getByText("退出"));expect(send).toHaveBeenLastCalledWith({kind:"leavePeace"});
});
it("重开交涉不会自动推进对方的回合，可以继续同一招",async()=>{
 const f=field();const sent:string[]=[];
 const request=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
  const kind=JSON.parse(String(init?.body)).kind;sent.push(kind);
  return Response.json({field:kind==="read"?f:{...f,revision:4,parley:undefined}});
 });
 render(<FormationStage initial={f} sagaId="s" request={request} onClose={()=>{}}/>);
 await waitFor(()=>expect(screen.getByText("再战")).toBeEnabled());
 expect(sent).toEqual(["read"]);
 fireEvent.click(screen.getByText("再战"));
 await waitFor(()=>expect(screen.queryByText("再战")).toBeNull());
 expect(sent).toEqual(["read","resume"]);
});
