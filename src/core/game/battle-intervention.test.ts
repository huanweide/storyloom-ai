import {expect,it} from "vitest";
import {ambush,begin,view,step,resolveExchange,openEncounter,type Context,type Exchange} from "./battle-exchange";
import {sceneCrowd,crowdChance,relayTreasure,sceneOf} from "./battle-presence";
import {battleKey} from "./captive-news-key";

function setup(place="荒野"){
 const c:Context={me:"阿飞",round:2,sagaId:"s",sessionId:"se",items:[],ext:{places:{current:place}},
  sheets:{阿飞:{place},李沐晨:{place,marketMask:{source:"黑市",paid:16,worn:true,round:1}},陈风:{place:"外县"},徐骁:{place,role:"客人"}}};
 c.scene={source:"story",place,key:"story:"+place,people:[]};
 const b=begin(c,{left:["阿飞"],right:["李沐晨"],mode:"battle"});
 return {c,b};
}
const action=(b:Exchange,kind:string,extra={})=>({battleId:b.id,revision:b.revision,kind,...extra});
function talk(c:Context,b:Exchange,kind:string,target="",decision="reply"){
 return resolveExchange(c,b,action(b,kind,{target,text:"你蒙着脸，我怎能信你？"}),async()=>JSON.stringify({action:decision,words:"且慢，听我说。"}));
}
it("待落的攻击被真正冻结，重载后本人摘面，双方可零伤散场",async()=>{
 const {c,b}=setup(); b.queue=["p1","p0"];
 const a=step(c,b,action(b,"advance"));
 expect(a.pending).toBeTruthy();
 const p=await talk(c,a,"parley");
 expect(JSON.stringify(view(c,p))).not.toContain("李沐晨");
 await expect(talk(c,p,"advance")).rejects.toThrow();
 await expect(talk(c,p,"respond")).rejects.toThrow();
 await expect(talk(c,p,"settlePeace")).rejects.toThrow();
 const r=await talk(c,JSON.parse(JSON.stringify(p)),"discuss","p1","reveal");
 expect(r.fighters[1]).toMatchObject({masked:false,name:"李沐晨"});
 expect(c.ext.battleMemory.seen).toContain(r.fighters[1].ref);
 expect(c.sheets.李沐晨.marketMask.worn).toBe(false);
 const peace=await talk(c,r,"discuss","p1","agree");
 const end=await talk(c,peace,"settlePeace");
 expect(end.outcome).toBe("draw");expect(end.pending).toBeUndefined();
 expect(end.fighters.map(f=>f.hp)).toEqual(b.fighters.map(f=>f.hp));
 expect(end.exchangeIndex).toBe(a.exchangeIndex);
});
it("有人临时赶到、被说服参战、另一人反对担保，倒戈后取消友军攻击",async()=>{
 const {c,b}=setup();
 expect(sceneCrowd(c,b)).toEqual(["徐骁"]);
 c.sheets.陈风.place=b.place;
 let p=await talk(c,b,"parley");
 const people=view(c,p).crowd!;
 expect(people).toHaveLength(2);
 const chen=people.find(n=>n.name==="陈风")!.id;
 const xu=people.find(n=>n.name==="徐骁")!.id;
 c.sheets.陈风.place="异地";
 await expect(talk(c,p,"discuss",chen,"aid")).rejects.toThrow();
 c.sheets.陈风.place=b.place;
 p=await talk(c,p,"discuss",chen,"aid");
 expect(p.fighters[2]).toMatchObject({name:"陈风",side:"left"});
 p=await talk(c,p,"discuss",xu,"oppose");
 expect(p.fighters[3]).toMatchObject({name:"徐骁",side:"right"});
 p.pending={actor:"p3",target:"p0",move:"试掌"};
 p=await talk(c,p,"discuss","p3","switch");
 expect(p.fighters[3].side).toBe("left");expect(p.pending).toBeUndefined();
 expect(new Set(p.queue).size).toBe(p.queue.length);
 await expect(talk(c,p,"discuss",chen,"aid")).rejects.toThrow();
});
it("谈崩后原招仍在，冒用对方摘面、过期和无效回话均拒绝",async()=>{
 const {c,b}=setup();b.queue=["p1","p0"];
 const a=step(c,b,action(b,"advance"));
 const p=await talk(c,a,"parley");
 await expect(talk(c,p,"showFace","p1")).rejects.toThrow();
 await expect(talk(c,p,"discuss","p1","aid")).rejects.toThrow();
 await expect(resolveExchange(c,p,{...action(p,"resume"),revision:0})).rejects.toThrow();
 const r=await talk(c,p,"discuss","p1","refuse");
 const next=await talk(c,r,"resume");expect(next.pending).toEqual(a.pending);
 expect(next.parley).toBeUndefined();
});
it("地点错位的旧追杀局禁止出招，可原地收场，不判胜负",async()=>{
 const {c,b}=setup("半闲客栈");b.rescueId="old";delete b.sourceKey;
 c.scene={source:"town",place:"青楼 · 雅间",key:"room",people:[]};
 expect(view(c,b).displaced).toBe(true);
 await expect(talk(c,b,"attack")).rejects.toThrow();
 const end=await talk(c,b,"withdrawScene");expect(end.departed).toBe(true);
 expect(end.defeats).toBeUndefined();expect(end.outcome).toBe("draw");
});
it("现场不跨房间，荒野较少，历险高手更可能叫停；切磋不卷入",()=>{
 const {c,b}=setup("荒野");const low=crowdChance(c,b,"徐骁");
 c.sheets.徐骁.role="仗义高手";b.site={id:"abc",rev:1};
 expect(crowdChance(c,b,"徐骁")).toBeGreaterThan(low);
 c.scene={source:"town",key:"room",place:b.place,people:[]};expect(sceneCrowd(c,b)).toEqual([]);
 c.scene.people.push("徐骁");c.sheets.徐骁.sleeping=true;expect(sceneCrowd(c,b)).toEqual([]);
 c.sheets.徐骁.sleeping=false;
 for(let i=0;i<50;i++){
   b.id=String(i);
   if(parseInt(battleKey(b.id,"徐骁","0").slice(0,6),16)/16777216<.65)break;
 }
 b.sourceKey="room";openEncounter(c,b);
 expect(b.parley?.mediator).toBe("徐骁");
 expect(c.ext.npcEvents.some((e:any)=>e.line.includes("惊呼"))).toBe(true);
 b.venue="spar";delete b.parley;expect(view(c,b).crowd).toBeUndefined();
 openEncounter(c,b);expect(b.parley).toBeUndefined();
});
it("夺宝目击者在异地只能传音，接令、隔轮、到场缺一不可",()=>{
 const {c}=setup("渡口");delete c.ext.battleMemory;
 c.ext.links=[{id:["徐骁","陈风"].sort().join("|"),a:"徐骁",b:"陈风",status:"accepted"}];
 Object.assign(c.sheets.徐骁,{faction:"北凉",place:"王府"});
 Object.assign(c.sheets.陈风,{role:"亲卫",guardFor:"徐骁",faction:"北凉"});
 c.ext.clock={day:6,period:2};c.ext.worldAutoEvents={events:[{id:"e",status:"claimed",treasure:{holder:c.me,name:"玉"},
 witnesses:["徐骁"],alertedFactions:["北凉"],propagationQueue:[{witness:"徐骁",seenDay:1,dueDay:3,delivered:true,faction:"北凉"}]}]};
 expect(ambush(c)).toBeUndefined();relayTreasure({...c,session:c.sessionId});
 expect(c.ext.npcEvents).toHaveLength(2);expect(ambush(c)).toBeUndefined();
 c.sheets.陈风.place="渡口";expect(ambush(c)).toBeUndefined();
 c.round++;expect(ambush(c)?.names).toEqual(["陈风"]);
 c.ext.worldAutoEvents.events[0].interception.accepted=false;expect(ambush(c)).toBeUndefined();
 c.sheets.徐骁.place="渡口";expect(ambush(c)?.names).toEqual(["徐骁"]);
});

it("有人半道闯入先喊话，打断未落的来招，既不结算也不替原行动者决定",async()=>{
 const {c,b}=setup("山路");
 b.queue=["p1","p0"];
 const a=step(c,b,action(b,"advance"));
 expect(a.pending?.actor).toBe("p1");
 c.sheets.陈风={place:"山路",guardFor:"阿飞",speed:45};
 const entered=await resolveExchange(c,a,action(a,"respond",{choice:"block"}),async()=>{throw Error("不应先请求下一人");});
 expect(entered.entrances?.[0]).toMatchObject({name:"陈风",from:"sky"});
 expect(entered.entrances?.[0].line).toContain("住手");
 expect(entered.parley).toBeTruthy();
 expect(entered.pending).toEqual(a.pending);
 expect(entered.queue[0]).toBe("p1");
 expect(entered.fighters.slice(0,2).map(f=>f.hp)).toEqual(a.fighters.map(f=>f.hp));
 const resumed=await talk(c,entered,"resume");
 const resolved=step(c,resumed,action(resumed,"respond",{choice:"block"}));
 expect(resolved.pending).toBeUndefined();
 expect(resolved.fighters.filter(f=>f.name==="陈风")).toHaveLength(1);
});
it("逐句交谈记住点名辱骂，未动手和已动手分开，各人自行离开",async()=>{
 const {c,b}=setup();
 const p=await talk(c,b,"parley");
 const xu=view(c,p).crowd!.find(n=>n.name==="徐骁")!.id;
 const answer=await resolveExchange(c,p,action(p,"discuss",{target:xu,text:"你是不是徐骁龟儿子？"}),async(_system,prompt)=>{
   const data=JSON.parse(prompt);
   expect(data.触动).toContain("辱骂直指本人");
   expect(data.现场经过.已出手.every((p:{出手:boolean})=>!p.出手)).toBe(true);
   return JSON.stringify({action:"reply",gesture:"收起笑意",words:"你再说一遍。"});
 });
 expect(answer.rounds.at(-1)?.narration).toContain("收起笑意");
 const continued=await resolveExchange(c,answer,action(answer,"discuss",{target:xu,text:"你若不愿，先走吧。"}),async(_system,prompt)=>{
   const data=JSON.parse(prompt);
   expect(data.上次态度).toContain("辱骂");
   expect(data.现场经过.刚才.join(" ")).toContain("你再说一遍");
   return JSON.stringify({action:"leave",words:"此事我不管了。"});
 });
 expect(view(c,continued).crowd?.some(p=>p.name==="徐骁")).toBe(false);
 const exit=await talk(c,continued,"leavePeace");
 expect(exit.result).toContain("退出");expect(exit.result).not.toContain("逃");
 expect(exit.rounds.every(r=>r.moves.length===0)).toBe(true);
});
it("主动者的喊话与招式先到，对方应对后才结算一次",async()=>{
 const {c,b}=setup("荒野");let calls=0;
 const after=await resolveExchange(c,b,action(b,"attack",{target:"p1",speech:"看拳！"}),async(_system,prompt)=>{
   const data=JSON.parse(prompt);
   expect(data.眼前.喊话).toBe("看拳！");expect(data.眼前.招法).toBe("直拳");calls++;
   return JSON.stringify({action:"pass",words:"好快！"});
 });
 const story=after.rounds.map(r=>r.narration).join("");
 expect(story.indexOf("看拳！")).toBeLessThan(story.indexOf("起手"));
 expect(story.indexOf("起手")).toBeLessThan(story.indexOf("好快！"));
 expect(after.rounds.filter(r=>r.moves.length)).toHaveLength(1);
 expect(calls).toBe(1);
});
