// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {BattleAfter} from "./BattleAfter";
const battle={sessionId:"session",battleId:"duel"};
const target={id:"p1",name:"江白",winner:"沈青",mine:true,phase:"open",actions:["talk","kill","release","demand"],known:["药"],loot:[],dialogue:[]};
const view={ok:true,token:"before",battleId:"duel",choices:[target],captives:[],summons:[]};
beforeEach(()=>{
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute("open","")};
 HTMLDialogElement.prototype.close=function(){this.removeAttribute("open")};
});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
function open(data:unknown=view) {
 const f=vi.fn().mockResolvedValueOnce(Response.json(data));
 vi.stubGlobal("fetch",f);
 render(<BattleAfter {...battle}/>);
 fireEvent.click(screen.getByRole("button",{name:"战后"}));
 return f;
}
it("选择击杀后可撤销，点选只填，确认前不扣物",async()=>{
 const f=open();
 fireEvent.click(await screen.findByRole("button",{name:"击杀"}));
 expect(f).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole("button",{name:"撤销"}));
 expect(f).toHaveBeenCalledTimes(1);
 expect(screen.queryByRole("button",{name:"确认"})).toBeNull();
});
it("对话可连续提交，每次使用新的战局令牌；过期只读回，不能重发",async()=>{
 const f=open();
 fireEvent.click(await screen.findByRole("button",{name:"对话"}));
 const input=screen.getByRole("textbox",{name:"战后说话"});
 fireEvent.change(input,{target:{value:"从哪儿来？"}});
 f.mockResolvedValueOnce(Response.json({...view,token:"next",line:"江白：渡口。",choices:[{...target,dialogue:[{text:"从哪儿来？",reply:"渡口。"}]}]}));
 fireEvent.click(screen.getByRole("button",{name:"确认"}));
 await waitFor(()=>expect(input).toHaveValue(""));
 expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({...battle,target:"p1",op:"talk",token:"before",text:"从哪儿来？"});
 f.mockResolvedValueOnce(Response.json({...view,token:"last",choices:[],ok:false,error:"战局已变。"},{status:409}));
 fireEvent.change(input,{target:{value:"谁同行？"}});
 fireEvent.click(screen.getByRole("button",{name:"确认"}));
 expect(await screen.findByText("战局已变。")).toBeVisible();
 expect(JSON.parse(f.mock.calls[2][1].body).token).toBe("next");
 expect(f).toHaveBeenCalledTimes(3);
 expect(screen.queryByRole("button",{name:"击杀"})).toBeNull();
});
it("队友获胜只能给建议，切换目标不带走旧确认",async()=>{
 open({...view,choices:[target,{...target,name:"方九",winner:"顾云",id:"p2",mine:false,actions:["advise"]}]});
 fireEvent.click(await screen.findByRole("button",{name:"击杀"}));
 fireEvent.click(screen.getByRole("button",{name:"方九"}));
 expect(screen.queryByRole("button",{name:"确认"})).toBeNull();
 expect(screen.queryByRole("button",{name:"击杀"})).toBeNull();
 expect(screen.getByRole("button",{name:"建议"})).toBeVisible();
});
it("只拾取已勾选的原物，局号不符不接受新战结果",async()=>{
 const f=open({...view,choices:[{...target,phase:"loot",actions:["take","leave"],loot:[{id:"ore",name:"铁矿",quantity:1},{id:"gold",name:"灵石",quantity:5}]}]});
 fireEvent.click(await screen.findByRole("button",{name:"拾取"}));
 const done=screen.getByRole("button",{name:"确认"});
 expect(done).toBeDisabled();
 fireEvent.click(screen.getByRole("checkbox",{name:/铁矿/}));
 f.mockResolvedValueOnce(Response.json({...view,battleId:"new"}));
 fireEvent.click(done);
 expect(await screen.findByText("这场交锋已经结束。")).toBeVisible();
 expect(JSON.parse(f.mock.calls[1][1].body).loot).toEqual(["ore"]);
 expect(screen.queryByRole("button",{name:"击杀"})).toBeNull();
});
it("同一场里可以先谈再选；邀约仅提交所选精元方式，回执读服务端两人的变化",async()=>{
  const person={...target,actions:["dual","talk","release"],practice:{spirit:27,cost:12,bonus:3,canInvest:true,familyEligible:true}};
  const f=open({...view,choices:[person]});
  fireEvent.click(await screen.findByRole("button",{name:"双修"}));
  const propose=screen.getByRole("button",{name:"邀约"});
  expect(propose).toBeDisabled();
  expect(screen.getByText("先择定精元方式，即可邀约")).toBeVisible();
  fireEvent.click(screen.getByRole("radio",{name:/注入精元/}));
  expect(screen.queryByText("先择定精元方式，即可邀约")).toBeNull();
  const field=screen.getByRole("textbox",{name:"战后说话"});
  fireEvent.change(field,{target:{value:"还记得桥上的事吗？"}});
  const dialogue=[{text:"（商议注入精元）还记得桥上的事吗？",reply:"那天我也在。"}];
  f.mockResolvedValueOnce(Response.json({...view,token:"reply",choices:[{...person,dialogue}]}));
  fireEvent.click(screen.getByRole("button",{name:"说一句"}));
  expect(await screen.findByText("那天我也在。")).toBeVisible();
  expect(screen.getByText("还记得桥上的事吗？")).toBeVisible();
  expect(screen.queryByText(/（商议注入精元）/)).toBeNull();
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({op:"talk",text:"还记得桥上的事吗？",discussion:"invest"});
  expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty("essence");
  const before={hp:83,spirit:27,experience:1,points:8,realm:"炼气"};
  const after={hp:78,spirit:23,experience:2,points:16,realm:"炼气"};
  const settlement={id:"p1",round:4,essenceCost:12,pendingFamily:true,
    people:[{name:"沈青",before,after},{name:"江白",before,after:{...after,spirit:35}}],
    dialogue:[...dialogue,{text:"我愿意一起练。",reply:"这次我也愿意。"}]};
  f.mockResolvedValueOnce(Response.json({...view,choices:[],settlements:[settlement]}));
  fireEvent.change(field,{target:{value:"我愿意一起练。"}});
  fireEvent.click(screen.getByRole("button",{name:"邀约"}));
  const result=await screen.findByRole("region",{name:"双修结算"});
  expect(result).toHaveTextContent("沈青");
  expect(result).toHaveTextContent("江白");
  expect(result).toHaveTextContent("待确认");
  expect(result).toHaveTextContent("行功回灵");
  expect(result).toHaveTextContent("23");
  expect(result).toHaveTextContent("35");
  expect(result).toHaveTextContent("这次我也愿意。");
  const onOpen=vi.fn();
  window.addEventListener("storyloom:open-family",onOpen,{once:true});
  fireEvent.click(screen.getByRole("button",{name:"家事 · 孕讯待确认"}));
  expect(onOpen).toHaveBeenCalledTimes(1);
  const sent=JSON.parse(f.mock.calls[2][1].body);
  expect(sent).toMatchObject({op:"dual",token:"reply",essence:true,text:"我愿意一起练。"});
  expect(sent).not.toHaveProperty("agree");
  expect(screen.queryByRole("button",{name:"邀约"})).toBeNull();
});
it("修炼不足仍可选择普通双修；未应允保留对话，不展示成功回执",async()=>{
  const person={...target,actions:["dual","talk"],practice:{spirit:3,cost:12,bonus:3,canInvest:false,familyEligible:false}};
  const f=open({...view,choices:[person]});
  fireEvent.click(await screen.findByRole("button",{name:"双修"}));
  expect(screen.getByRole("radio",{name:/注入精元/})).toBeDisabled();
  fireEvent.click(screen.getByRole("radio",{name:/不注入$/}));
  f.mockResolvedValueOnce(Response.json({...view,choices:[{...person,dialogue:[{text:"一起修炼？",reply:"今天不想练。"}]}]}));
  fireEvent.click(screen.getByRole("button",{name:"邀约"}));
  expect(await screen.findByText("今天不想练。")).toBeVisible();
  expect(screen.queryByRole("region",{name:"双修结算"})).toBeNull();
  expect(JSON.parse(f.mock.calls[1][1].body).essence).toBe(false);
});