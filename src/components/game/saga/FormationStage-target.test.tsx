// @vitest-environment jsdom
import {expect,it,vi,afterEach} from "vitest";
import {render,cleanup,screen,waitFor,fireEvent} from "@testing-library/react";
import {FormationStage} from "./FormationStage";
import type {FieldView} from "@/core/game/battle-formation";
afterEach(()=>cleanup());
function start(mask?:"bare"|"worn"|"none"){
 const f:FieldView={id:"one",sessionId:"a",place:"渡口",clock:"午",night:false,venue:"spar",revision:1,me:"p0",queue:["p0","p1"],spent:{},skills:["穿云掌","凌波微步","烈阳掌"],footwork:["凌波微步"],aliases:{},rounds:[],bag:[],ground:[],
 fighters:["甲","乙","丙"].map((name,i)=>({name,id:"p"+i,side:i?"right":"left",hp:90,max:100,masked:false,portrait:"/a",momentum:i?0:3})),ultimates:{"甲":{line:"照夜。",art:"烈阳掌",drafted:true}}};
 if(mask){f.hasMask=mask!=="none";f.fighters[0].covered=mask==="worn"}
 const sent:Record<string,string>[]=[];
 const request=vi.fn(async(_u:any,init:any)=>{const cmd=JSON.parse(init.body);sent.push(cmd);return Response.json({field:f})});
 render(<FormationStage initial={f} sagaId="s" onClose={()=>{}} request={request}/>);
 return sent;
}
it.each([["bare","戴面","wear"],["worn","摘面","remove"]] as const)("面具按钮核对当前状态 %s",async(mask,label,op)=>{
 const sent=start(mask);
 const button=await screen.findByRole("button",{name:label});
 await waitFor(()=>expect(button).toBeEnabled());
 fireEvent.click(button);
 await waitFor(()=>expect(sent.at(-1)).toMatchObject({kind:"mask",op}));
});
it("没面具只显示购买门路",async()=>{
 const sent=start("none");
 const button=await screen.findByRole("button",{name:"戴面"});
 expect(button).toBeDisabled();
 expect(button.title).toContain("黑市");
 fireEvent.click(button);
 expect(sent.filter(c=>c.kind==="mask")).toHaveLength(0);
});
it.each([["",""],["虚晃",""],["","你看好了"],["虚晃","你看好了"]])("方式与喊话独立可选，始终只向点中的人出手 %s %s",async(note,speech)=>{
 const sent=start();
 const btn=await screen.findByRole("button",{name:"穿云掌"});
 await waitFor(()=>expect(btn).toBeEnabled());
 fireEvent.click(btn);expect(screen.getByText("请选择一个对手")).toBeTruthy();
 if(note)fireEvent.change(screen.getByLabelText("出招方式"),{target:{value:note}});
 if(speech)fireEvent.change(screen.getByLabelText("喊话"),{target:{value:speech}});
 expect(sent.filter(x=>x.kind==="attack")).toHaveLength(0);
 fireEvent.click(document.querySelector('[data-seat="p2"]')!);
 await waitFor(()=>expect(sent.filter(x=>x.kind==="attack")).toHaveLength(1));
 const cmd=sent.at(-1)!;expect(cmd.target).toBe("p2");expect(cmd.note).toBe(note||undefined);expect(cmd.speech).toBe(speech||undefined)
});
it("点必杀只架好重击和武学，点人后才发出",async()=>{
 const sent=start();const ult=await screen.findByRole("button",{name:"施展必杀"});
 await waitFor(()=>expect(ult).toBeEnabled());fireEvent.click(ult);
 expect(sent.filter(x=>x.kind==="attack")).toHaveLength(0);
 fireEvent.click(document.querySelector('[data-seat="p1"]')!);
 await waitFor(()=>expect(sent.at(-1)).toMatchObject({kind:"attack",skill:"烈阳掌",stance:"heavy",target:"p1"}))
});