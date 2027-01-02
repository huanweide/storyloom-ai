import { expect,it } from "vitest";
import {readFileSync} from "node:fs";
import { playerRelationships } from "./bond-stage";
import { runSocialRound } from "./world-social-round";
import type { NpcEvent } from "./world-memory";
const wound:NpcEvent={id:"e1", line:"周伯在北门被伏击，左臂中了箭",kind:"severe_wound",weight:"notable",round:8,who:["周伯","沈青"],knownBy:["周伯","沈青"]};
it("旧动机不能伪造未读来信",()=>{
  expect(runSocialRound({playerName:"阮白",round:9,seed:1,people:["周伯"],here:"集市",pendingInbound:[{id:"i",from:"周伯",reason:"想说话",round:1,verb:"talk"}]}).pendingInbound).toEqual([]);
});
it("有来往也能相熟，无须递帖",()=>{
  expect(playerRelationships({playerName:"沈青",includeUnlinked:true,events:[{...wound,kind:"help"}]})).toEqual([expect.objectContaining({name:"周伯",stage:"familiar"})]);
});
it("人物卡身体复用互动面板，右侧幕后紧挨传音",()=>{
  const card=readFileSync("src/components/game/saga/PersonPanel.tsx","utf8");
  const page=readFileSync("src/app/gamesaga/[sagaId]/page.tsx","utf8");
  expect(card.includes("<BodyTouchPanel")).toBe(false);
  expect(page.indexOf("<small>幕后")).toBeGreaterThan(0);
  expect(page.indexOf("<small>幕后")).toBeLessThan(page.indexOf("<small>传音"));
});

import { dispatches,acceptDispatches,dispatchPrompt } from "./major-dispatch";
import { mergeNpcDramaIntoThreads,parseNpcDramaAnswer } from "./world-npc-drama";
import { parseExtensions,serializeExtensions } from "./session-extensions";
import { advanceChatMemory } from "./world-chat-memory";
import { buildChatList } from "./world-chat";
import {interactionRoster} from "./interaction-roster";

const ctx={player:"阮白",round:9,here:"客栈",present:[],sheets:{周伯:{location:"北门"},沈青:{location:"北门"},阮白:{},方良:{location:"渡口"}},
  events:[{...wound,who:["周伯","阮白","方良"]}],threads:[]};
const line={eventId:"e1",from:"周伯",to:"阮白",text:"我在北门中了箭，帮我找个大夫。"};
it("无事、动机、普通来往、过期和同场不打扰，发件人不确定位置也不发",()=>{
  for(const e of [{kind:"talk"},{weight:"minor"},{round:3},{knownBy:[]},{line:"打算明天去北门伏击他"}]){
    expect(dispatches({...ctx,events:[{...ctx.events[0],...e} as NpcEvent]})).toEqual([]);
  }
  expect(dispatches({...ctx,present:["周伯","沈青"]}).some(j=>j.to==="阮白")).toBe(false);
  expect(dispatches({...ctx,sheets:{...ctx.sheets,周伯:{},沈青:{}}})).toEqual([]);
});
it("同一事件能通知多个相关人，不能串对象或夹带伪造结算",()=>{
  const jobs=dispatches(ctx);
  expect(jobs.map(j=>j.to)).toEqual(["阮白","方良"]);
  const data=parseNpcDramaAnswer(JSON.stringify([{...line,text:"北门没人受伤，刚才是误传。"},{...line,text:"有事相告"},{...line,text:"明日来家里吃饭"},{...line,from:"李四"},{...line,eventId:"伪造"},{...line,place:"虚构",item:"虚构"},line]),undefined,undefined,true);
  expect(acceptDispatches(data,jobs)).toEqual([line]);
  const prompt=dispatchPrompt(jobs,ctx.sheets,new Map([[JSON.stringify(["周伯","李四"]),["其他人的隐私"]]]));
  expect(prompt.user).not.toContain("其他人的隐私");
});
it("主动私信新建后读档，双方有原话，第三人不可见，同一件事不重复发",()=>{
  const threads=mergeNpcDramaIntoThreads({lines:[line,{...line,from:"方良",to:"周伯",eventId:"e2",text:"北门来了大夫。"}],playerName:"阮白",round:9,seed:11});
  const {memory}=advanceChatMemory({threads,round:9,seed:11});
  const saved=parseExtensions(serializeExtensions({...parseExtensions({}),threads,chatMemory:memory}));
  expect(saved.threads![0].members).toEqual(["周伯","阮白"]);
  expect(buildChatList({threads:saved.threads!,me:"阮白"}).map(t=>t.lastText)).toEqual([line.text]);
  expect(saved.chatMemory!.filter(m=>m.text===line.text).map(m=>m.owner).sort()).toEqual(["周伯","阮白"].sort());
  expect(dispatches({...ctx,threads:saved.threads!}).map(j=>j.to)).toEqual(["方良"]);
});
it("在场、持卡和名字出现在名册都不单独构成熟人，点名不改变名单",()=>{
 const data=interactionRoster({player:"阮白",sheets:ctx.sheets,relMap:{沈青:{level:20},方良:{level:19}},links:[],present:["周伯"],visible:()=>true,target:"周伯"});
 expect(data.quick).toEqual(["沈青"]);
 expect(data.sheets).toHaveProperty("周伯");
});
