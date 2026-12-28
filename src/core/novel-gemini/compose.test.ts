import {auditMemory} from "./compose";
import {it,expect,} from "vitest";
import {chapters,recall,compose,initial,stamp,fields,validNote} from "./compose";

const nodes=Array.from({length:14},(_,i)=>({id:String(i),title:"场景"+i,order:i,content:"情节"+i+"。"}));
const stamps=new Map(nodes.map(n=>[n.id,"v"]));
const notes=nodes.map(n=>({id:n.id,stamp:"v",note:n.id==="1"?"最迟要动：第8章 钥匙":n.id==="2"?"林澈":"事件"+n.id+"。"}));
const ctx=recall(nodes,"12",notes,stamps,"林澈");
it("按顺序过滤空卷和已删除内容",()=>{
 expect(chapters([{...nodes[0],type:"volume"},{...nodes[1],deletedAt:1},nodes[4],nodes[2]])).toEqual([nodes[2],nodes[4]]);
});
it("召回关键词和到期项，不泄露当前或未来剧情",()=>{
 expect(ctx.notes).toHaveLength(8);
 expect(ctx.notes.join("")).toContain("钥匙");
 expect(ctx.notes.join("")).toContain("林澈");
 expect(ctx.notes.join("")).not.toMatch(/事件1[23]/);
 expect(ctx.recent).toHaveLength(2);
 expect(recall(nodes,"0",notes,stamps,"").notes).toEqual([]);
});
it("正文变动后失效",async()=>{
 expect(await stamp(nodes[1])).not.toEqual(await stamp({...nodes[1],content:"重写"}));
 expect(recall(nodes,"12",notes,new Map(stamps).set("1","v2"),"").stale).toEqual(["场景1"]);
});
it("双端同源，关掉规则不注入，审稿不混入未来大纲",()=>{
 const n={...nodes[12],outline:"未来计划"};
 const p=compose({...initial,enabled:[],sample:"例句"},n,ctx,"续写","目标");
 expect(p.web).toEqual(p.instruction+"\n\n"+p.body);
 expect(p.web).toContain("例句");
 expect(p.web).not.toContain("防御方式");
 expect(compose(initial,n,ctx,"审稿","").web).not.toContain("未来计划");
});
it("空模板不能入账",()=>{
 expect(validNote(fields.map(f=>f+"：").join("\n"))).toBe(false);
 expect(validNote(fields.map(f=>f+"：未定").join("\n"))).toBe(true);
});
it("提炼文风只使用样文",()=>{
 const p=compose({...initial,sample:"样文甲",canon:"隐藏设定"},nodes[12],ctx,"提炼文风","隐藏目标");
 expect(p.web).toContain("样文甲");
 expect(p.web).not.toMatch(/隐藏|林澈|情节|钥匙/);
});
it("兑现过的旧截止项不再抢占召回名额",()=>{
 const e=notes.map(x=>({...x}));
 e[1].note="最迟要动：第8章 #F1";
 e[9].note="本轮兑现：#F1 已查清";
 expect(recall(nodes,"12",e,stamps,"").notes.join("")).not.toContain("第8章 #F1");
 expect(recall(nodes,"12",e,new Map(stamps).set("9","过期"),"").notes.join("")).toContain("第8章 #F1");
});

it("自检与召回一致，空章不报漏记，修订后旧记录不再进入正文上下文",()=>{
 const source=nodes.slice(0,4);
 const modified=new Map(stamps).set(source[1].id,"revised");
 const records=notes.slice(0,2);
 const audit=auditMemory([...source,{...source[0],id:"blank",content:"  "}],records,modified);
 expect(audit.written).toHaveLength(4);
 expect(audit.changed.map(n=>n.id)).toEqual([source[1].id]);
 expect(audit.missing.map(n=>n.id)).toEqual(source.slice(2).map(n=>n.id));
 const context=recall(source,source[3].id,records,modified,"");
 expect(context.stale).toEqual([source[1].title]);
 expect(context.notes).toHaveLength(1);
});
