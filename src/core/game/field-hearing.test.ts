import { expect, it } from "vitest";
import { addField, project, type Book } from "./field-district";
import { act, conversation, draft, reply, start, view, type Context } from "./field-story";
import { advanceLives, ensureLives, visitConversation, visitReply } from "./field-life";
import { hearsay, instant, originate, speech, tell } from "./tidings-network";
import { tickMarket } from "./workshop-market";
import type { Shop } from "./workshop";

const story=(prefix="")=>JSON.stringify({
  title:prefix+"野渡",
  places:["渡口","茶棚","枯井"].map((name,i)=>({name:prefix+name,art:["river","house","ruins"][i],intro:"芦花开了。"})),
  people:["清和","寻芳","曾显"].map((name,i)=>({
    name,role:i?"乐师":"行商",age:27,gender:"男",voice:"说话很慢",look:"衣角有水渍",
    want:"不愿提起的青瓦债",at:i?1:0,goal:i?1:0,plan:"study",peer:(i+1)%3,pace:4,
    rumor:"旧稿强塞的奇闻"+prefix+"枯井",
  })),
  things:["苇叶哨","山雀灯"].map((name,i)=>({
    name:prefix+name,look:"柄上有道磨痕",at:i?2:0,work:1,method:"拭净",skill:"辨声",
    effect:"trace",change:"水痕已干",clue:"旧稿私藏的"+prefix+name+"在"+prefix+"枯井",
  })),
});
const fresh=():Context=>({
  me:"行客",round:1,sheets:{},items:[],ext:{causality:[],goals:[],declaredFacts:[]}
});
function road(){
  const c=fresh();
  Object.assign(c.sheets,{清和:{name:"清和",money:777,dead:true},锦娘:{name:"锦娘",location:"落石镇",money:3}});
  const shop:Shop={city:"落石镇",kind:"cloth",keeper:"锦娘",day:1,stock:{净布:3,泉水:3},orders:[],ready:1,news:""};
  const wb=c.ext.workshops={revision:1,shops:[shop],skill:{},city:"落石镇",serial:0};
  Object.assign(c.ext,{clock:{day:2,period:0},economy:{wallet:{currency:"银两",amount:99}}});
  tickMarket(c,wb,shop,1,2);
  const book:Book={rev:0,areas:[]};
  const a=addField(book,c,story(),"east");
  addField(book,c,story("西"),"west");
  ensureLives(book,c);
  for(const f of a.fields)for(const actor of f.actors){
    actor.done=true;actor.life!.plan="stay";
  }
  const life=a.fields[0].actors[0].life!;
  Object.assign(life,{plan:"cloth",next:1,cash:80});
  function tick(n:number){
    for(let i=0;i<n;i++){
      for(const field of a.fields)field.tick++;
      advanceLives(book,c);
    }
  }
  return {c,book,shop,life,east:a.fields[0],west:a.fields[1],tick};
}
it("花阁不按楼层抄底稿；只转述白蘅真实听过且可公开的口信",()=>{
  const c=fresh(), s=start(story(),c,"east");
  act(s,c,"hall");act(s,c,"loft");
  const isOpen=()=>view(s,c).actions.some(x=>x.id==="hear");
  expect(isOpen()).toBe(false);
  expect(()=>act(s,c,"hear")).toThrow();
  const ctx={city:"落石镇",place:"渡口",open:true};
  originate(c,{...ctx,actor:"白蘅",claim:"隐处在枯井边。"});
  originate(c,{...ctx,actor:"白蘅",claim:"私话藏在被褥里。",open:false});
  const r=originate(c,{...ctx,actor:"field:east:n0",voice:"清和",claim:"今晨渡口来了一船药材。"});
  expect(isOpen()).toBe(false);
  expect(conversation(s,c,"r0","可有消息？")).not.toMatch(/枯井|旧稿|私话|药材|山雀灯/);
  tell(c,r,r.actor,"白蘅",{kind:"relay"});
  expect(isOpen()).toBe(true);
  expect(conversation(s,c,"r0","说一说")).toContain(r.claim);
  act(s,c,"hear","r0");
  expect(speech(r,c.me)).toBe(r.claim);
  expect(view(s,c).intel).toEqual([expect.objectContaining({source:"白蘅",claim:r.claim})]);
  expect(isOpen()).toBe(false);
  expect(JSON.stringify(view(s,c))).not.toMatch(/枯井|私话|山雀灯/);
  expect(c.items.some(i=>i.owner===c.me)).toBe(false);
});
it("旅人主动说起见闻，完整回话跟着本人走，原话只记一次",()=>{
  const {c,east,life}=road();
  const r=originate(c,{actor:life.id,place:"渡口",city:"落石镇",claim:"山边长桥今早修好了。",open:true});
  reply(east,c,"n0","说来听听。",JSON.stringify({reply:"你听。",intent:"hear"}));
  expect(life.memory.at(-1)).toEqual({you:"说来听听。",said:"你听。 "+r.claim});
  expect(view(east,c).log.filter(x=>x.line.includes(r.claim))).toHaveLength(1);
  expect(view(east,c).intel.map(x=>x.claim)).toEqual([r.claim]);
});
it("现场人的普通回话能带回本人知道的消息；隐蔽地点和愿望不能写进传闻",()=>{
  const c=fresh(), s=start(story(),c,"east");
  const message=originate(c,{actor:"field:east:n0",place:"渡口",city:"落石镇",claim:"茶棚今日不再收散茶。",open:true});
  const prompt=conversation(s,c,"n0","今日有什么见闻？");
  expect(prompt).toContain(message.claim);
  expect(prompt).not.toMatch(/青瓦债|旧稿|枯井/);
  const raw=(reply:string)=>JSON.stringify({reply,intent:"none"});
  expect(()=>reply(s,c,"n0","今日有什么见闻？",raw("听说在枯井。"))).toThrow();
  expect(()=>reply(s,c,"n0","今日有什么见闻？",raw("有人提起不愿提起的青瓦债。"))).toThrow();
  expect(c.ext.worldIntel).toBeUndefined();
  reply(s,c,"n0","今日有什么见闻？",raw("说给你听。"));
  expect(view(s,c).log.at(-1)?.line).toContain(message.claim);
  expect(view(s,c).intel).toContainEqual(expect.objectContaining({claim:message.claim}));
});
it("未发现的异处地名和私下心愿不从玩家问话转给楼中人，公开口信仍按原话传达",()=>{
  const {c,west}=road();
  act(west,c,"hall");act(west,c,"loft");
  const answer=JSON.stringify({reply:"我听着呢。"});
  expect(conversation(west,c,"r0","我听说货藏在枯井里。")).not.toContain("枯井");
  reply(west,c,"r0","我听说货藏在枯井里。",answer);
  reply(west,c,"r0","我听说清和有不愿提起的青瓦债。",answer);
  expect(hearsay(c.ext,"白蘅")).toHaveLength(0);
  expect(conversation(west,c,"r0","上次说到哪里了？")).not.toMatch(/枯井|青瓦债/);
  const news="我听说渡口要开一家茶棚。";
  reply(west,c,"r0",news,answer);
  expect(hearsay(c.ext,"白蘅").map(r=>speech(r,"白蘅"))).toEqual([news]);
});
it("人已去外城，原地的旧窗口不能替他说话或听取新消息",()=>{
  const {c,book,life,west,tick}=road();
  tick(5);
  expect(visitConversation(book,c,life.id,"你从哪里来")).toContain("西渡口");
  c.ext.places={current:"西陵城"} as typeof c.ext.places;
  const before=JSON.stringify(c.ext.tidings);
  expect(()=>conversation(west,c,"n0","风声如何？")).toThrow();
  expect(()=>reply(west,c,"n0","听说要涨价？",JSON.stringify({reply:"渡口见。"}))).toThrow();
  expect(()=>visitConversation(book,c,life.id,"你从哪里来")).toThrow();
  expect(()=>visitReply(book,c,life.id,"现场风声如何？",JSON.stringify({reply:"听说要涨价。"}))).toThrow();
  expect(JSON.stringify(c.ext.tidings)).toEqual(before);
});
it("同一句话有两条来路，消息簿各记其人",()=>{
  const c=fresh(),s=start(story(),c,"east");
  const base={city:"落石镇",place:"渡口",open:true,claim:"落霞前还有一趟渡船。"};
  const r=originate(c,{...base,actor:"field:east:n0",voice:"清和"});
  act(s,c,"hear","n0");
  expect(speech(r,c.me)).toBe(base.claim);
  act(s,c,"hall");act(s,c,"loft");
  const other=originate(c,{...base,actor:"白蘅",voice:"白蘅"});
  act(s,c,"hear","r0");
  expect(speech(other,c.me)).toBe(base.claim);
  expect(view(s,c).intel.map(x=>x.source).sort()).toEqual(["清和","白蘅"].sort());
});
it("约在明日抵达的口信，眼下连听闻入口也不见",()=>{
  const c=fresh(),s=start(story(),c,"east");
  act(s,c,"hall");act(s,c,"loft");
  const r=originate(c,{actor:"field:east:n0",voice:"清和",city:"落石镇",place:"渡口",open:true,claim:"风急，渡船且歇了。"});
  tell(c,r,r.actor,"白蘅",{kind:"relay",at:instant(c)+1});
  expect(view(s,c).actions.some(x=>x.id==="hear")).toBe(false);
  expect(conversation(s,c,"r0","有什么消息？")).not.toContain(r.claim);
});
it("眼前真正交接的原件只记到接手人名下，没在场的不能转述",()=>{
  const c=fresh(),s=start(story(),c,"east");
  act(s,c,"take0");
  expect(hearsay(c.ext,"field:east:n0")).toHaveLength(0);
  act(s,c,"give0","n0");
  const item=c.items.find(x=>x.sceneKey==="east.0")!;
  expect(item.owner).toBe("field:east:n0");
  const records=hearsay(c.ext,item.owner!);
  expect(records).toEqual([expect.objectContaining({place:"渡口",target:{kind:"goods",id:item.sceneKey,name:item.name}})]);
  expect(records[0].claim).not.toMatch(/枯井|青瓦债|山雀灯/);
  expect(hearsay(c.ext,"field:east:n1")).toHaveLength(0);
});
it("游历能是平静日常，允许不写传闻和楼中谜底",()=>{
  const raw=JSON.parse(story());
  for(const p of raw.people)delete p.rumor;
  for(const t of raw.things)delete t.clue;
  const c=fresh(),s=start(JSON.stringify(raw),c,"east");
  expect(view(s,c).actions.find(x=>x.id==="hear")).toBeUndefined();
  raw.people[0].rumor="";raw.things[0].clue="";
  expect(()=>start(JSON.stringify(raw),c,"plain")).not.toThrow();
  expect(draft("河边纳凉")).not.toMatch(/指向第三处地点|听雨楼传|至少两人目标冲突|具体风声|一件异事/);
});
it("行商实付带原件过渡，目击按人和物编号，面谈只还原本人的口信",()=>{
  const {c,book,shop,life,west,tick}=road();
  const stock=shop.market!.onShelf[0];
  tick(1);
  expect(hearsay(c.ext,life.id)).toHaveLength(0);
  tick(1);
  expect(shop.market!.receipts[0]).toMatchObject({id:stock,buyerId:life.id});
  expect(hearsay(c.ext,life.id)).toEqual([expect.objectContaining({place:"制衣坊",target:{kind:"goods",id:stock,name:"听雪斗篷"}})]);
  tick(3);
  expect(project(book,c)?.actorList.filter(row=>row.name==="清和")).toHaveLength(2);
  const latest=hearsay(c.ext,life.id).at(-1)!;
  expect(latest).toMatchObject({city:"落石镇",place:"西渡口",actor:life.id,target:{id:stock}});
  expect(latest.claim).toContain("听雪斗篷");
  expect(hearsay(c.ext,"清和")).toHaveLength(0);
  expect(hearsay(c.ext,west.actors[0].life!.id)).toHaveLength(0);
  const prompt=visitConversation(book,c,life.id,"说说衣裳的来历");
  expect(prompt).toContain("制衣坊");
  expect(prompt).not.toMatch(/青瓦债|枯井|wf:|field:/);
  expect(conversation(west,c,"n0","看见什么")).not.toMatch(/青瓦债|听雪斗篷|旧稿|枯井/);
  const line=visitReply(book,c,life.id,"你听说了什么消息？",JSON.stringify({reply:"说来话长。"}));
  expect(line).toContain(latest.claim);
  expect(speech(latest,c.me)).toBe(latest.claim);
  expect(project(book,c)?.intel.some(row=>row.claim===latest.claim)).toBe(true);
  expect(life.memory.at(-1)?.said).toBe(line);
  tick(5);
  const before=JSON.stringify(c.ext.tidings);
  expect(()=>visitReply(book,c,life.id,"有什么消息？",JSON.stringify({reply:"还有一件。"}))).toThrow();
  expect(JSON.stringify(c.ext.tidings)).toBe(before);
});
it.each(["没买到","藏起","已转手","重号"])("渡口不传无从亲眼见到的货：%s",mode=>{
  const {c,life,tick}=road();
  if(mode==="没买到")life.cash=0;
  tick(2);
  const item=c.items.find(row=>row.owner===life.id&&row.craft);
  if(mode==="藏起")item!.hidden=true;
  if(mode==="已转手")item!.owner=c.me;
  if(mode==="重号")c.items.push({...structuredClone(item!),owner:"另一个人"});
  tick(3);
  expect(hearsay(c.ext,life.id).filter(row=>row.place==="西渡口")).toHaveLength(0);
});
