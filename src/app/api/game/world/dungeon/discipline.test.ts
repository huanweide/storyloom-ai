import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { worldAction, worldView } from "./world-round";
import { parseExtensions } from "@/core/game/session-extensions";
import { TRAINING_BUTTONS } from "@/core/game/training-buttons";

const fake = vi.hoisted(() => ({
  load:vi.fn(), session:vi.fn(), sheets:vi.fn(), transaction:vi.fn(), model:vi.fn(),
}));
vi.mock("@/lib/prisma",()=>({ prisma:{ gameSession:{findUnique:fake.load}, $transaction:fake.transaction } }));
vi.mock("@/core/game/capsule-memory",()=>({saveCapsule:vi.fn()}));
vi.mock("@/core/llm/game-client",()=>({ completeText:fake.model }));
vi.mock("@/core/game/state-write",()=>({
  StateWriteError:class extends Error {constructor(message:string, public status:number){super(message)}},
  stateWriter:{updateSession:fake.session,updateSheets:fake.sheets},
}));

type Row = Record<string,any>;
let sheets:Row, extensions:Row, actor:string;
const target="陆青";
const submit=async (body:Row)=>{
  const response=await POST(new Request("http://localhost/api/game/world/dungeon",{
    method:"POST",body:JSON.stringify({sessionId:"scene",name:target,revision:0,requestId:"trial-1",...body}),
  }));
  return {status:response.status,...await response.json()};
};
const button={act:"train",buttonId:"slap"};
const point=[.04,1.62,.1];
const hand={act:"discipline",impacts:[{spot:"head",point}]};
function reset(){
  vi.clearAllMocks();
  actor="顾川";
  const base={age:27,consent:true,trainingState:{stamina:80,climaxGauge:93,health:90}};
  sheets={[actor]:{...base},[target]:{...base,relationState:{imprisoned:true,axes:{fear:5,trust:40,affection:1}}}};
  extensions={townBag:{面具:1},justice:{masked:true}};
  const session=()=>({id:"scene",sagaId:"saga",currentRound:2,extensions,
    saga:{id:"saga",playAsName:actor,characterSheets:sheets}});
  fake.load.mockImplementation(async()=>session());
  fake.model.mockResolvedValue("");
  fake.session.mockImplementation(async(_,fn)=>{
    const output=await fn({ext:parseExtensions(extensions),round:2});
    if(output.patch)extensions={...extensions,...output.patch};
    return output;
  });
  fake.sheets.mockImplementation(async(_,fn)=>{
    const output=await fn({sheets});
    if(output.sheets)sheets=output.sheets;
    return output;
  });
  fake.transaction.mockImplementation(async fn=>fn({
    gameSession:{findUniqueOrThrow:session,update:({data}:Row)=>{extensions=data.extensions}},
    gameSaga:{findUniqueOrThrow:()=>session().saga,update:({data}:Row)=>{sheets=data.characterSheets}},
  }));
}
beforeEach(reset);

it("黑市面具无需配饰槽，摘下或失去实物后地牢显露真名",()=>{
  const seen=()=>worldView(sheets,extensions,actor,"scene",()=>({})).masked;
  expect(seen()).toBe(true);
  extensions.justice.masked=false;
  expect(seen()).toBe(false);
  extensions.justice.masked=true;
  delete extensions.townBag.面具;
  expect(seen()).toBe(false);
});
it.each(["自制青铜面具","素纱面纱","黑色蒙面巾"])("配饰%s不提供地牢匿名身份",async(name)=>{
  extensions={};
  sheets[actor].attire={worn:{accessory:{name,state:"worn"}}};
  expect(worldView(sheets,extensions,actor,"scene",()=>({})).masked).toBe(false);
  expect((await submit(button)).status).toBe(200);
  expect(extensions.npcEvents[0].who).toContain(actor);
  expect(extensions.npcEvents[0].who).not.toContain("蒙面人");
});

it.each([
  ["slap","我扇了他一巴掌","耳光"],["spank","掌责","掌责"],
  ["stand","罚站","罚站"],["kneel","跪下！","罚跪"],
])("%s 按钮与文字走同一笔结算",async (id,text,label)=>{
  expect(TRAINING_BUTTONS.filter(x=>x.id===id)).toMatchObject([{tab:"punish",label}]);
  for(const body of [{act:"train",buttonId:id},{act:"chat",text},{act:"free_chat",text}]){
    reset();
    const res=await submit(body);
    expect(res.status,res.error).toBe(200);
    expect(res.discipline.actions).toEqual([id]);
    expect(res.self.training.stamina).toBe(79);
    const person=sheets[target];
    expect(res.prisoners[0].training.stamina).toBe(person.trainingState.stamina);
    expect(person.trainingState).toMatchObject({health:90,climaxGauge:93});
    expect(person.trainingState.stamina).toBe(80-({slap:3,spank:2,kneel:5,stand:4} as Row)[id]);
    expect(person.relationState.axes.trust).toBe(40);
    if(id==="kneel"||id==="stand"){
      expect(person.attire.pose).toBe(id);
      expect(person.attire.marks??[]).toHaveLength(0);
    }else expect(person.attire.marks).toMatchObject([{part:id==="slap"?"头面":"臀",count:1}]);
    expect(extensions.npcEvents).toHaveLength(1);
    expect(extensions.npcEvents[0].who).toContain("蒙面人");
    expect(JSON.stringify([person.dungeonWorld,person.relationState.history,res.reply])).not.toContain(actor);
    expect(fake.model).not.toHaveBeenCalled();
    expect(fake.transaction).toHaveBeenCalledOnce();
  }
});

it("混合批次按顺序逐掌核算、按部位留痕；重试、过期版本与换人重放均无效",async()=>{
  const req={...hand,impacts:[...hand.impacts,...hand.impacts,{spot:"armL",point:[.25,1,.03]}]};
  const res=await submit(req);
  expect(res.status,res.error).toBe(200);
  expect(res.discipline.actions).toEqual(["slap","slap","spank"]);
  expect(new Set(res.discipline.replies).size).toBe(3);
  expect(res.revision).toBe(1);
  expect(sheets[target].trainingState.stamina).toBe(72);
  expect(sheets[actor].trainingState.stamina).toBe(77);
  expect(sheets[target].attire.marks).toMatchObject([{part:"头面",count:2,traces:[point,point]},{part:"左臂",count:1}]);
  expect(sheets[target].dungeonWorld.turns).toHaveLength(1);
  sheets.乙={age:22,consent:true,relationState:{imprisoned:true,axes:{}}};
  for(const duplicate of [req,{...req,revision:1},{...req,requestId:"later"},{...req,name:"乙"}])
    expect((await submit(duplicate)).status).toBe(409);
  expect(fake.transaction).toHaveBeenCalledOnce();
  expect(fake.model).not.toHaveBeenCalled();
});

it.each(["我跪下","我站起身","他罚站","她说，跪下","别掌责","（耳光）？","要罚跪吗","不要扇他耳光","我没（扇他耳光）","“罚站”","我让他罚站了吗","罚站再跪下"])(
  "%s 不处罚目标",text=>expect(worldAction("chat",{text})).toBe(false));
it.each(["站起来","我让她跪下","我扇了他一个耳光","罚他跪下","你站好","我命令他罚站","掌责他","（扇他一耳光）","打耳光","（罚跪）","我打了她一下屁股"])(
  "%s 明确指向在押目标",text=>expect(worldAction("chat",{text})).toBe(true));

it("无效批次与无权限请求均不写入，包括中途体力不够",async()=>{
  for(const body of [
    {...button,name:"第三人",with:target},{...button,name:actor},{...button,revision:undefined},{...button,requestId:""},
    {...hand,impacts:[]},{...hand,impacts:Array(13).fill(hand.impacts[0])},
    {...hand,impacts:[...hand.impacts,{spot:"unknown"}]},{...hand,impacts:[{spot:"head",point:[2,3,4]}]},
  ])expect((await submit(body)).ok,JSON.stringify(body)).toBe(false);
  for(const patch of [
    {age:17},{consent:false},{minor:true},{away:true},{pendingFinish:{}},{dead:true},
    {relationState:{imprisoned:false}},{trainingState:{health:30}},{trainingState:{fainted:true}},
    {dungeonWorld:{session:"another"}},{dungeonWorld:{session:"scene",phase:"street"}},
    {dungeonWorld:{session:"scene",phase:"moved"}},{trainingState:{stamina:5}},
  ]){
    sheets[target]={...sheets[target],...patch};
    const before=JSON.stringify(sheets);
    const result=await submit({...hand,confirmedAdults:true,impacts:[...hand.impacts,...hand.impacts]});
    expect(result.ok,JSON.stringify(patch)).toBe(false);
    expect(fake.transaction).not.toHaveBeenCalled();
    expect(JSON.stringify(sheets)).toBe(before);
    reset();
  }
  sheets[actor].relationState={imprisoned:true};
  expect((await submit(button)).ok).toBe(false);
  expect(fake.transaction).not.toHaveBeenCalled();
  expect(fake.model).not.toHaveBeenCalled();
});

it("十二次连点只写一笔，消耗逐掌累计，伪造数量不起作用",async()=>{
  const batch=Array.from({length:12},()=>({spot:"head",point,count:100}));
  const res=await submit({...hand,impacts:batch});
  expect(res.status,res.error).toBe(200);
  expect(res.discipline.actions).toHaveLength(12);
  expect(res.discipline.replies).toHaveLength(12);
  expect(res.self.training.stamina).toBe(68);
  expect(sheets[target].trainingState.stamina).toBe(44);
  expect(sheets[target].attire.marks[0].count).toBe(12);
  expect(extensions.npcEvents).toHaveLength(1);
  expect(fake.transaction).toHaveBeenCalledOnce();
});

it("同回合更换操作者后旧命令不可落库",async()=>{
  const before=JSON.stringify(sheets);
  const txn=fake.transaction.getMockImplementation()!;
  fake.transaction.mockImplementationOnce(async fn=>{
    actor="另一人";
    return txn(fn);
  });
  expect((await submit(button)).status).toBe(409);
  expect(JSON.stringify(sheets)).toBe(before);
});

it("旧掌责直达入口和文字一致，悬吊时禁止站跪，当前另有人在街上则拦截",async()=>{
  const r=await submit({act:"spank"});
  expect(r.discipline.actions).toEqual(["spank"]);
  sheets[target].attire.restraints=["suspension"];
  const next={act:"chat",text:"罚站",revision:1,requestId:"next"};
  expect((await submit(next)).ok).toBe(false);
  sheets[target].attire.restraints=[];
  sheets.乙={relationState:{imprisoned:true},dungeonWorld:{phase:"street",session:"scene"}};
  expect((await submit(next)).ok).toBe(false);
  expect(fake.transaction).toHaveBeenCalledOnce();
});

it("混合连点、文字罚跪、重读、追问与换人走真实路由，数据层与外部调用隔离",async()=>{
  sheets.乙={age:24,consent:true,relationState:{imprisoned:true,axes:{}},trainingState:{stamina:70}};
  const reload=async()=>{
    sheets=JSON.parse(JSON.stringify(sheets));
    extensions=JSON.parse(JSON.stringify(extensions));
    return (await GET(new Request("http://localhost/api/game/world/dungeon?sessionId=scene"))).json();
  };
  const hits=await submit({...hand,impacts:[...hand.impacts,...hand.impacts,{spot:"armL",point:[.25,1,.03]}]});
  const order=await submit({act:"chat",text:"罚跪",revision:hits.revision,requestId:"order"});
  expect(order.discipline.actions).toEqual(["kneel"]);
  expect(fake.model).not.toHaveBeenCalled();
  const view=await reload();
  expect(view.self.training.stamina).toBe(76);
  const prisoner=view.prisoners.find((p:Row)=>p.name===target);
  expect(prisoner.training.stamina).toBe(67);
  expect(prisoner.attire.pose).toBe("kneel");
  expect(prisoner.attire.marks.map((m:Row)=>[m.part,m.count??1])).toEqual([["头面",2],["左臂",1]]);
  expect(view.world.people.find((p:Row)=>p.name===target).turns).toMatchObject([
    {action:"耳光×2、掌责×1",reply:hits.reply},{action:"罚跪",reply:order.reply}]);
  const feedback=await submit({act:"chat",impactFeedback:true,text:"刚才碰到的地方现在感觉怎么样？",revision:2});
  expect(feedback.reply).toContain("左臂");
  const prompt=JSON.stringify(fake.model.mock.calls.at(-1));
  expect(prompt).toContain("罚跪");
  expect(prompt).toContain("耳光");
  expect(prompt).toContain(order.reply);
  expect(prompt).not.toContain(actor);
  const recall=await submit({act:"chat",text:"刚才发生了什么？",revision:2});
  expect(recall.reply).toContain("罚跪");
  expect(recall.reply).toContain("耳光");
  expect(sheets[actor].trainingState.stamina).toBe(76);
  const other=await submit({act:"chat",name:"乙",text:"刚才发生了什么？"});
  expect(other.ok).toBe(true);
  expect(JSON.stringify(fake.model.mock.calls.at(-1))).not.toMatch(/陆青|罚跪|耳光|左臂/);
  const final=await reload();
  expect(final.world.people.find((p:Row)=>p.name===target).revision).toBe(2);
  expect(final.world.people.find((p:Row)=>p.name==="乙").turns).toHaveLength(0);
  expect(final.prisoners.find((p:Row)=>p.name==="乙").attire.marks??[]).toHaveLength(0);
  expect(fake.transaction).toHaveBeenCalledTimes(2);
});

it("普通交谈等待中途切换现场，过期回答不再写回",async()=>{
  await submit(hand);
  fake.model.mockImplementationOnce(async()=>{
    sheets[target].dungeonWorld.session="other";
    return "之前的那一掌。";
  });
  const res=await submit({act:"chat",text:"刚才发生了什么？",revision:1});
  expect(res.ok).toBe(false);
  expect(sheets[target].trainingState.chatLog).toHaveLength(0);
});

async function readSaved(){
  sheets=JSON.parse(JSON.stringify(sheets));
  extensions=JSON.parse(JSON.stringify(extensions));
  const res=await GET(new Request("http://localhost/api/game/world/dungeon?sessionId=scene"));
  expect(res.status).toBe(200);
  return res.json();
}
it.each(["（扇她一耳光）可行吗？","有人建议【打她一巴掌】，我拒绝了","据传（扇她一耳光）",
  "（罚跪）我拒绝","（我罚她跪下）可行吗？","我罚她跪下吗？","假若【我罚他站好】","（我跪下）"])(
  "真实对话入口不把 %s 当作纪律动作",async text=>{
    const result=await submit({act:"chat",text});
    expect(result.ok).toBe(true);
    expect(result.discipline).toBeUndefined();
    expect(fake.model).toHaveBeenCalledOnce();
    expect(fake.transaction).not.toHaveBeenCalled();
    const view=await readSaved();
    expect(view.world.people[0].revision).toBe(0);
    expect(view.prisoners[0].attire.marks??[]).toHaveLength(0);
    expect(view.self.training.stamina).toBe(80);
  });

it.each([
  ["slap",hand,"扇她一耳光",["偏过脸","我听清了","退了半步"]],
  ["spank",{act:"discipline",impacts:[{spot:"butt"}]},"掌责她",["避了一下","够了","不再答话"]],
  ["stand",{act:"train",buttonId:"stand"},"我罚她站好",["走到墙边","换了换重心","还要站多久"]],
  ["kneel",{act:"train",buttonId:"kneel"},"我罚她跪下",["屈膝跪下","我还跪着","沉默片刻"]],
] as const)("%s 独立提交跨读档、追问和换人，从一到三",async(id,first,text,lines)=>{
  sheets.乙={age:29,consent:true,relationState:{imprisoned:true,axes:{}}};
  let serial=0;
  const post=async (name:string,body:Row)=>{
    const view=await readSaved();
    const revision=view.world.people.find((p:Row)=>p.name===name).revision;
    return submit({name,revision,requestId:"isolated-"+ ++serial,...body});
  };
  const one=await post(target,first);
  expect(one.reply).toContain(lines[0]);
  const feedback=await post(target,{act:"chat",text:"刚才发生了什么？"});
  expect(feedback.ok).toBe(true);
  expect(JSON.stringify(fake.model.mock.calls.at(-1))).toContain(one.reply);
  const second=await post(target,{act:"chat",text});
  expect(second.discipline?.actions).toEqual([id]);
  expect(second.reply).toContain(lines[1]);
  expect((await post("乙",first)).reply).toContain(lines[0]);
  const third=await post(target,{act:"train",buttonId:id});
  expect(third.reply).toContain(lines[2]);
  const view=await readSaved();
  expect(view.world.people.find((p:Row)=>p.name===target).turns.map((t:Row)=>t.reply)).toEqual([one.reply,second.reply,third.reply]);
  expect(view.world.people.find((p:Row)=>p.name==="乙").revision).toBe(1);
  expect(view.self.training.stamina).toBe(76);
  expect(fake.model).toHaveBeenCalledOnce();
});

it("首击独立发出，随后两次连点组成一批，前后读档记录依次递进",async()=>{
  const one=await submit(hand);
  expect(one.reply).toContain("偏过脸");
  const saved=await readSaved();
  const batch=await submit({...hand,impacts:[...hand.impacts,...hand.impacts],revision:saved.world.people[0].revision,requestId:"more"});
  expect(batch.discipline.replies).toEqual([expect.stringContaining("我听清了"),expect.stringContaining("退了半步")]);
  const end=await readSaved();
  expect(end.prisoners[0].attire.marks[0].count).toBe(3);
  expect(end.prisoners[0].training.stamina).toBe(71);
  expect(end.world.people[0].revision).toBe(2);
  expect(end.self.training.stamina).toBe(77);
});

