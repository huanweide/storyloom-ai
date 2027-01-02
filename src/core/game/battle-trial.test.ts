import { describe, expect, it, vi } from "vitest";
import { begin, resolveExchange, step, view, type Context } from "./battle-exchange";
import { planContact } from "./battle-choreography";

function setup(){
  const c:Context={sagaId:"t",sessionId:"s",me:"沈青",round:1,
    items:[{name:"布包",quantity:1,owner:"主角"},{name:"护符",quantity:2,owner:"主角",usable:{kind:"shield"}}],
    ext:{places:{current:"渡口"},partyMembers:[]},
    sheets:{沈青:{place:"渡口",speed:21,abilities:["凌波微步","穿云掌"]},陆云:{place:"渡口",speed:25,abilities:["断念拳"],personality:"多疑"}}};
  const b=begin(c,{left:["沈青"],right:["陆云"],mode:"spar"});
  b.queue=["p0","p1"];
  return {c,b};
}
const make=(b:ReturnType<typeof begin>,kind:string,args:Record<string,unknown>={})=>({kind,battleId:b.id,revision:b.revision,...args});
const show=(b:ReturnType<typeof begin>)=>make(b,"bag",{op:"show",item:"布包",target:"p1"});

describe("物件与对话",()=>{
  it.each(["reply","hesitate","defend","propose"])("可见反应由模型选 %s，不给模型结算权",async action=>{
    const {c,b}=setup();
    const writer=vi.fn(async(_s:string,_p:string)=>JSON.stringify({action,words:"这是什么？",scene:"陆云退了半步。",damage:200,hp:0}));
    const after=await resolveExchange(c,b,show(b),writer,{strict:true});
    expect(writer).toHaveBeenCalledTimes(1);
    const prompt=JSON.parse(writer.mock.calls[0][1]);
    expect(prompt.眼前.眼见).toContain("布包");
    expect(prompt.眼前.物件).toBe("布包");
    expect(prompt.眼前.动作).toBe("展示");
    expect(prompt.本人.性情).toBe("多疑");
    expect(after.rounds.at(-1)?.observation?.response).toContain("这是什么");
    expect(c.items[0].quantity).toBe(1);
    expect(after.spent.bag).toBe(true);
    expect(after.hesitation).toBe(action==="hesitate"?"p1":undefined);
    expect(!!after.fighters[1].guard).toBe(action==="defend");
    expect(after.offer).toBe(action==="propose"?"p1":undefined);
    expect(after.result).toBeUndefined();
    expect(after.fighters[0].hp).toBe(after.fighters[0].max);
    if(action==="hesitate"){
      const pass=step(c,after,make(after,"defend"));
      const next=await resolveExchange(c,pass,make(pass,"advance"),writer);
      expect(next.queue[0]).toBe("p0");
      expect(next.hesitation).toBeUndefined();
      expect(writer).toHaveBeenCalledTimes(1);
    }
  });
  it("来招中被眼前物件打断，原攻击不再落地",async()=>{
    const {c,b}=setup();
    b.queue=["p1","p0"];
    const pending=step(c,b,make(b,"advance"));
    const after=await resolveExchange(c,pending,show(pending),async()=>JSON.stringify({action:"hesitate",words:"等一下。"}),{strict:true});
    expect(after.pending).toBeUndefined();
    expect(after.queue[0]).toBe("p0");
    expect(after.fighters[0].hp).toBe(b.fighters[0].hp);
    expect(after.rounds.at(-1)?.observation?.effect).toContain("收回");
  });
  it("缺物零调用，模型失败不消费，重试后只消耗一份",async()=>{
    const {c,b}=setup();
    const writer=vi.fn(async()=>"bad");
    await expect(resolveExchange(c,b,{...show(b),item:"伪造"},writer,{strict:true})).rejects.toThrow();
    expect(writer).not.toHaveBeenCalled();
    const use=make(b,"bag",{op:"use",item:"护符",target:"p1"});
    await expect(resolveExchange(c,b,use,writer,{strict:true})).rejects.toThrow();
    expect(c.items[1].quantity).toBe(2);
    const after=await resolveExchange(c,b,use,async()=>JSON.stringify({action:"reply",words:"看见了。"}),{strict:true});
    expect(c.items[1].quantity).toBe(1);
    expect(after.fighters[0].guard).toBe(true);
    expect(after.rounds.at(-1)?.observation?.effect).toContain("守势");
  });
  it("身法移步有距离，下一次对上来招可以自动闪避，且不退出战场",async()=>{
    const {c,b}=setup();
    const ready=step(c,b,make(b,"footwork",{skill:"凌波微步"}));
    const me=view(c,ready).fighters[0];
    expect(me.readyFootwork).toBe("凌波微步");
    const move=ready.rounds.at(-1)!.moves[0];
    const from={x:380,y:400,width:100,height:90,left:330,right:430,top:355,bottom:480};
    const plan=planContact({from,to:from,width:800,height:600,move,visual:"light"});
    expect(Math.abs(plan.poses[2].defender.x)).toBeGreaterThan(60);
    const pending=step(c,ready,make(ready,"advance"));
    const after=step(c,pending,make(pending,"respond",{choice:"pass"}));
    expect(after.fighters[0].readyFootwork).toBeUndefined();
    expect(after.fighters[0].out).toBeFalsy();
    expect(after.rounds.at(-1)?.moves[0].effects?.byFootwork).toBe(true);
    expect(()=>step(c,b,make(b,"footwork",{skill:"穿云掌"}))).toThrow();
  });
});

describe("交手前提交预判",()=>{
  it("必须引用本人接过的真招，提前不泄露，复用与换招的结果相反",async()=>{
    const {c,b}=setup();
    const player=await resolveExchange(c,b,make(b,"attack",{skill:"穿云掌",target:"p1",stance:"steady"}),async()=>JSON.stringify({action:"pass"}));
    const first=player.rounds.at(-1)!.index;
    const act=(round:number)=>resolveExchange(structuredClone(c),player,make(player,"advance"),async(_s,p)=>{
      expect(JSON.parse(p).已接招次数).toBe(1);
      expect(JSON.parse(p).亲自接过的招[0].回合).toBe(first);
      return JSON.stringify({action:"defend",prepareRound:round});
    },{strict:true});
    const waiting=await act(first);
    expect(waiting.anticipation?.p1.round).toBe(first);
    expect(JSON.stringify(view(c,waiting))).not.toMatch(/anticipation|prepareRound|提前押/);
    expect((await act(999)).anticipation?.p1).toBeUndefined();
    for (const same of [true,false]) {
      const after=await resolveExchange(structuredClone(c),waiting,
        make(waiting,"attack",{target:"p1",skill:"穿云掌",stance:same?"steady":"feint"}),async()=>JSON.stringify({action:"block"}));
      expect(after.anticipation?.p1).toBeUndefined();
      expect(after.rounds.at(-1)?.moves[0].effects?.prepared).toEqual({round:first,matched:same});
      expect(after.rounds.at(-1)?.observation?.effect).toContain(same?"猜中":"猜错");
    }
  });
});

it("正式对局遇到无效招式，由模型依据校验结果重新决定，同一拍只结算一次",async()=>{
  const {c,b}=setup();
  const writer=vi.fn(async (sys:string)=>JSON.stringify(sys.includes("未掌握所选招式")?{action:"block"}:{action:"counter",move:"虚构攻法"}));
  const next=await resolveExchange(c,b,make(b,"attack",{target:"p1"}),writer,{strict:true,repair:true});
  expect(writer).toHaveBeenCalledTimes(2);
  expect(next.revision).toBe(1);
  expect(next.stock).toBeFalsy();
  expect(next.rounds.at(-1)?.moves[0].effect).toBe("招架");
});
it("对方两次无效答复不消耗道具或行动",async()=>{
  const {c,b}=setup(),before=structuredClone(c);
  const writer=vi.fn(async()=>"{ }");
  await expect(resolveExchange(c,b,make(b,"bag",{op:"use",item:"护符",target:"p1"}),writer,{strict:true,repair:true})).rejects.toThrow("重试");
  expect(writer).toHaveBeenCalledTimes(2);expect(c).toEqual(before);
});
it("文职本事和身法不进入攻击候选",async()=>{
  const {c,b}=setup();
  c.sheets.陆云.abilities=["以言代刃的规矩手腕","茶肆打听（消息+13）","凌波微步","断念拳"];
  const writer=vi.fn(async(_s:string,_p:string)=>JSON.stringify({action:"block"}));
  await resolveExchange(c,b,make(b,"attack",{target:"p1"}),writer,{strict:true});
  const prompt=JSON.parse(writer.mock.calls[0][1]);
  expect(prompt.本人.可用招式).toEqual(["断念拳"]);
  expect(prompt.本人.身法).toEqual(["凌波微步"]);
});

it("模型省略招名旁的面板数值也能认招，不接收伪造数值",async()=>{
  const {c,b}=setup();b.queue=["p1","p0"];
  c.items.push({owner:"陆云",name:"佩剑",quantity:1,equipped:true});
  c.sheets.陆云.abilities=["御剑术（近战 +18）"];
  const dec=(name:string)=>async()=>JSON.stringify({action:"attack",move:name,target:"p0"});
  await expect(resolveExchange(c,b,make(b,"advance"),dec("御剑术（近战 +38）"),{strict:true})).rejects.toThrow();
  const next=await resolveExchange(c,b,make(b,"advance"),dec("御剑术"),{strict:true});
  expect(next.pending?.original).toBe("御剑术（近战 +18）");
});
it("旧档普通消耗品可当面取用，扣一份，模型能收手但不能加血",async()=>{
  const {c,b}=setup();c.items.push({owner:"主角",name:"茯苓饼",quantity:2,category:"consumable"});
  b.fighters[0].hp-=10;
  const writer=vi.fn(async(_s:string,_p:string)=>JSON.stringify({action:"hesitate",words:"你还有空吃饼？",heal:500}));
  const next=await resolveExchange(c,b,make(b,"bag",{op:"use",item:"茯苓饼",target:"p1"}),writer,{strict:true});
  expect(c.items.at(-1)?.quantity).toBe(1);expect(next.hesitation).toBe("p1");
  expect(next.fighters[0].hp).toBe(b.fighters[0].hp);
  expect(JSON.parse(writer.mock.calls[0][1]).眼前.动作).toBe("使用");
  expect(next.rounds.at(-1)?.observation?.effect).toContain("茯苓饼");
});
