import {it,expect} from "vitest";
import {begin,step,hiddenNames,resolveExchange,view,type Context,type Exchange} from "./battle-exchange";
import {battleKey} from "./captive-news-key";

const real=()=>({source:'黑市',paid:16,worn:true,round:1});
function world():Context{
 return {sagaId:"s",sessionId:"a",me:"沈青",round:1,items:[],ext:{places:{current:"渡口"}},
  sheets:{沈青:{location:"渡口",speed:50,abilities:["穿云掌"]},陆云:{location:"渡口",speed:5},证人:{location:"渡口"}}};
}
const open=(c:Context)=>begin(c,{left:["沈青"],right:["陆云"]});
const go=(c:Context,b:Exchange,options:Record<string,unknown>)=>step(c,b,{battleId:b.id,revision:b.revision,...options});
it("旧人物标记、旧匿名锁与来袭都不能凭空变出面具",()=>{
 const c=world();
 c.sheets.陆云.masked=true;
 c.ext.battleMemory={locked:[battleKey("s","沈青","陆云")]};
 expect(hiddenNames("s",c.me,c.sheets,c.ext).has("陆云")).toBe(false);
 expect(open(c).fighters[1]).toMatchObject({masked:false,name:"陆云"});
});
it("读取仍在进行的旧局不会沿用无实物遮面，不覆写旧战报",()=>{
 const c=world(),b=open(c);
 Object.assign(b.fighters[1],{masked:true,name:"蒙面客·乙"});
 b.rounds.push({index:1,moves:[],narration:"蒙面客·乙踏入渡口。"});
 const f=view(c,b);
 expect(f.fighters[1]).toMatchObject({name:"陆云",masked:false,covered:false});
 expect(f.rounds[0].narration).toContain("蒙面客");
});
it("玩家有黑市面具才可当场戴，戴上后不抹掉本场既有目击",()=>{
 const c=world(),b=open(c);
 expect(()=>go(c,b,{kind:"mask",op:"wear"})).toThrow("面具");
 c.ext.townBag={面具:1};
 const covered=go(c,b,{kind:"mask",op:"wear"});
 expect(covered.fighters[0]).toMatchObject({masked:false,covered:true,name:"沈青"});
 expect(c.ext.justice.masked).toBe(true);
 expect(view(c,covered).hasMask).toBe(true);
 go(c,covered,{kind:"stop"});
 expect(open(c).fighters[0]).toMatchObject({masked:false,covered:true,name:"沈青"});
});
it("重击打碎玩家面具只消耗正在佩戴的一张，未击碎可继续遮脸",()=>{
 const c=world();
 c.ext.townBag={面具:2};c.ext.justice={masked:true};c.ext.rainAuction={masked:true};
 const b=open(c);
 const both=new Set<boolean>();
 for(let i=0;i<30 && both.size<2;i++){
  const trial=structuredClone(c);
  const incoming={...b,id:"test"+i,queue:["p1","p0"],pending:{actor:"p1",target:"p0",move:"直拳",stance:"heavy" as const}};
  const next=go(trial,incoming,{kind:"respond",choice:"pass"});
  const broken=next.rounds.some(r=>r.narration.includes("面具碎裂"));
  both.add(broken);
  expect(trial.ext.townBag.面具).toBe(broken?1:2);
  expect(trial.ext.justice.masked).toBe(!broken);
  expect(trial.ext.rainAuction.masked).toBe(!broken);
 }
 expect(both.size).toBe(2);
});
it("起手蒙面隐藏身份，主动摘面后仍有实物，未戴不得冒用匿名",()=>{
 const c=world();
 c.ext.townBag={面具:1};c.ext.justice={masked:true};
 const b=open(c);
 expect(b.fighters[0]).toMatchObject({masked:true,covered:true,name:"蒙面刺客"});
 expect(view(c,b).skills).toContain("穿云掌");
 const after=go(c,b,{kind:"mask",op:"remove"});
 expect(c.ext.justice.masked).toBe(false);
 expect(c.ext.townBag.面具).toBe(1);
 expect(after.fighters[0]).toMatchObject({masked:false,covered:false,name:"沈青"});
 expect(c.ext.npcEvents.at(-1).knownBy).toContain("陆云");
});
it("扯面不毁实物，旁观者仅记现场，已识破者再见不失忆",()=>{
 const c=world();c.sheets.陆云.marketMask=real();
 const b=open(c);b.bystanders=["证人"];
 const d=go(c,b,{kind:"unmask",target:"p1",method:"pull"});
 expect(c.sheets.陆云.marketMask).toMatchObject({worn:false,source:"黑市"});
 expect(c.ext.npcEvents.at(-1).knownBy).toEqual(expect.arrayContaining(["证人","陆云","沈青"]));
 const switched=structuredClone(c);
 switched.sheets.陆云.marketMask.worn=true;
 expect(hiddenNames(c.sagaId,"证人",switched.sheets,switched.ext).has("陆云")).toBe(false);
 expect(hiddenNames(c.sagaId,"路人",switched.sheets,switched.ext).has("陆云")).toBe(true);
 go(c,d,{kind:"stop"});
 c.sheets.陆云.marketMask.worn=true;
 expect(open(c).fighters[1]).toMatchObject({name:"陆云",masked:false,covered:true});
});
it("击碎需实际重击命中，预判失败不能提前破面，破损后旧标记不会重生",async()=>{
 const c=world();c.sheets.陆云.marketMask=real();
 const b=open(c);
 let found="";
 for(let i=0;i<30;i++){
  const test=structuredClone(c);
  const after=go(test,{...b,id:"mask-"+i},{kind:"attack",target:"p1",stance:"heavy"});
  if(after.rounds.some(r=>r.narration.includes("面具碎裂"))){found=after.id;break}
 }
 expect(found).not.toBe("");
 b.id=found;
 const trial=structuredClone(c);
 go(trial,b,{kind:"attack",target:"p1",stance:"steady"});
 expect(trial.sheets.陆云.marketMask).toEqual(real());
 const command={battleId:b.id,revision:0,kind:"attack",target:"p1",stance:"heavy"};
 await expect(resolveExchange(c,b,command,async()=>"?",{strict:true})).rejects.toThrow();
 expect(c.sheets.陆云.marketMask).toEqual(real());
 const d=go(c,b,command);
 expect(d.fighters[1]).toMatchObject({covered:false,masked:false,name:"陆云"});
 expect(d.rounds.at(-1)?.moves[0].target).toBe("陆云");
 expect(c.sheets.陆云.marketMask?.worn).not.toBe(true);
 expect(hiddenNames(c.sagaId,c.me,c.sheets,c.ext).has("陆云")).toBe(false);
});
