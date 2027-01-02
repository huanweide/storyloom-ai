import { it, expect } from "vitest";
import { deal, projectNews, type NewsContext } from "./tidings-trade";
import { originate, heard, ledger } from "./tidings-network";
import { beginTidingsChat } from "./tidings-chat";
import { visitState } from "./town-visit";
import { tableTalk } from "./tidings-talk";
function situation(claim="青石渡的密信藏在第三个桥墩下。"){
 const c:NewsContext={session:"a",round:1,me:"阿青",items:[],sheets:{
 阿青:{name:"阿青",location:"落石镇"},洪师傅:{name:"洪师傅",location:"落石镇",role:"铸剑师",craftPost:"落石镇/sword",money:50}
 },ext:{workshops:{city:"落石镇",serial:0,revision:1,shops:[{city:"落石镇",kind:"sword",keeper:"洪师傅",day:2,ready:1,orders:[],stock:{},news:""}],skill:{}},clock:{day:2,period:0},economy:{wallet:{amount:500,currency:"银两"}},places:{current:"落石镇"},townVisit:visitState({venue:"merchant-street",room:"sword"})}};
 const word=originate(c,{actor:"洪师傅",voice:"洪师傅",claim,open:true,city:"落石镇",place:"锻造坊",target:{kind:"site",name:"青石渡",id:"ferry"}});
 const person=projectNews(c,"room").people.find(p=>p.name==="洪师傅")!;
 expect(person).toBeDefined();
 return {c,word,person,ask:(text:string)=>deal(c,{op:"ask",person:person.id,text},"room",false)};
}
it("陌生人问机密不泄密，买卖和对话也不绕开",()=>{
 const {c,word,person,ask}=situation();
 expect(ask("青石渡的密信呢？")).not.toContain("第三个桥墩");
 expect(heard(ledger(c).records.find(x=>x.key===word.key)!,c.me)).toBe(false);
 expect(person.offers).toHaveLength(0);
 expect(beginTidingsChat(c,"洪师傅",["洪师傅"],"我想打听青石渡的密信")?.prompt).not.toContain("第三个桥墩");
 expect(tableTalk({...c,relations:{}},["洪师傅"])).toBeUndefined();
});
it("没听过的话题不能把另一件事当答案",()=>{
 const {ask}=situation("青石渡明日有集。");
 expect(ask("可知道蝴蝶谷在哪里？")).not.toContain("青石渡");
 expect(ask("青石渡有什么消息？")).toContain("明日有集");
});
it("获得充分信任可以私下问出原话，蒙面不继承熟人信任",()=>{
 const {c,ask}=situation();
 c.sheets.洪师傅.relations={阿青:{level:5}};
 c.ext.townBag={面具:1};c.ext.justice={masked:true} as NonNullable<typeof c.ext.justice>;
 expect(ask("青石渡的密信呢？")).not.toContain("桥墩");
 delete c.ext.justice;
 expect(ask("青石渡的密信呢？")).toContain("第三个桥墩");
});
it("重要线索拒绝转述时也不经闲谈泄露",()=>{
 const {c,ask}=situation("青石渡有人暗中运送军饷。");
 expect(ask("最近有什么新消息？")).not.toContain("军饷");
 expect(projectNews(c,"room").notes).not.toContainEqual(expect.objectContaining({claim:expect.stringContaining("军饷")}));
});
