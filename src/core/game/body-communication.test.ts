import {dispatches} from "./major-dispatch";
import { it,expect } from "vitest";
import {advanceThreads,openThread,pushOutgoing} from "./world-inbox";
import {runSocialRound} from "./world-social-round";

const send=(group:boolean)=>{
  const input={kind:group?"group" as const:"dm" as const,with:group?"茶会":"星河",members:group?["江秋","鹿鸣","星河"]:["鹿鸣","星河"],from:"鹿鸣",topic:"借书",round:1,seed:1};
  return pushOutgoing(openThread(input),{text:"借书",round:1,seed:1,from:"鹿鸣",by:"player"});
};
it("群聊主答和插话都不能替玩家或不能出声的人说话",()=>{
  for(let seed=1;seed<14;seed++){
    const a=advanceThreads([send(true)],{round:15,seed,playerName:"江秋",available:name=>name!=="星河"});
    expect(a.threads[0].messages.slice(1).every(m=>m.from==="鹿鸣")).toBe(true);
  }
});
it("自动推进不替昏迷者回话，也不因为旁人的消息到期而推进玩家自己的聊天",()=>{
  const group=send(true),dm=send(false);
  const a=runSocialRound({playerName:"江秋",people:[],here:"茶庄",seed:5,round:15,
    threads:[group,dm],sheets:{"星河":{trainingState:{fainted:true}}}});
  expect(a.threads.map(t=>t.messages.length)).toEqual([1,1]);
  expect(a.threads[1].silenceReason).not.toMatch(/看见|读过/);
});
it("大事传音不能由昏迷者代发，也不能把已送达的消息重复发送",()=>{
 const state: Parameters<typeof dispatches>[0]={player:"江秋",here:"城中",present:[],round:2,threads:[],
 sheets:{星河:{trainingState:{fainted:true}},鹿鸣:{}},location:()=>"山间",
 events:[{id:"t",line:"江秋遇袭",kind:"fight",knownBy:["星河"],who:["江秋"],weight:"notable",round:2} as any]};
 expect(dispatches(state)).toHaveLength(0);
 state.events[0].knownBy.push("鹿鸣");
 expect(dispatches(state)[0]?.from).toBe("鹿鸣");
 state.threads=[{...send(false),members:["星河","江秋"],messages:[{...send(false).messages[0],eventId:"t",from:"星河"}]}];
 expect(dispatches(state)).toHaveLength(0);
});
