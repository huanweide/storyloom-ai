import {describe,it,expect} from "vitest";
import {visitAction,visitView,townDestination,walkTo} from "./town-visit";
import {parseExtensions} from "./session-extensions";
import {openCase,emptyJusticeState,normalizeJustice} from "./justice";
import {commitSentence,prisonView,visitPrisoner} from "./justice-prison";
import {palaceCast} from "./palace";
import {manuscriptView} from "./manuscript";
import {ruling,type Decision} from "./palace-decision";

const me="云舟";
const wanted=()=>openCase(emptyJusticeState(),{crime:"theft",round:1,identityConfirmed:true}).state;
const enter=(room="")=>({op:"enter",venue:"palace",room});
function withRuling(body:any,d:Partial<Decision>){
  Object.defineProperty(body,ruling,{value:{outcome:"accept",line:"当事人点了点头。",take:false,invite:false,promote:false,...d} satisfies Decision});
  return body;
}
function game(j=emptyJusticeState()){
  let ext:any={clock:{day:2,period:0},justice:j};
  const sheets:Record<string,any>={...palaceCast({},me),云舟:{},吴九:{},齐二:{}};
  const view=()=>visitView(ext,me,sheets);
  const act=(body:any,roll=.5,items:any[]=[],d?:Partial<Decision>)=>{
    const req=d?withRuling({...body},d):body;
    const {patch,msg}=visitAction(ext,me,sheets,req,2,roll,items);
    ext=JSON.parse(JSON.stringify(parseExtensions({...ext,...patch})));
    return msg;
  };
  const report=()=>act({op:"palaceReport",text:"东市仓廒失火，愿署名请通政司查验。"});
  const move=()=>{act(enter());report();act(enter("court"));};
  return {act,view,report,move,sheets,get:()=>ext};
}
describe("皇城与原城镇",()=>{
  it("正文免查至外朝，直发请求和旧档无凭不得留在内殿",()=>{
    const g=game();
    expect(()=>g.act(enter("throne"))).toThrow(/宫门/);
    for(const text of ["我走进皇宫","前往皇城的内苑","我来到御前殿","我走进诏狱"]){
      const next=walkTo(g.get(),townDestination(text,undefined));
      expect([next.townVisit?.venue,next.townVisit?.room],text).toEqual(["palace","court"]);
    }
    g.act(enter());
    expect(g.view().people).toContain("裴鹤年");
    expect(g.view().v.room).toBe("court");
    expect(visitView({...g.get(),townVisit:{venue:"palace",room:"throne"}},me,g.sheets).v.room).toBe("court");
  });
  it("本人递话、外朝通政司、分区验放，跨日重验，死者不当值",()=>{
    const g=game();g.move();
    expect(g.view().v.room).toBe("court");
    g.act(enter("archive"));
    expect(()=>g.act(enter("garden"))).toThrow();
    const who=g.view().people[0];g.sheets[who].dead=true;
    expect(g.view().people).not.toContain(who);
    const x=visitView({...g.get(),clock:{day:3,period:0}},me,g.sheets);
    expect(x.v.room).toBe("archive");
    expect(x.palace?.allowed).toEqual(["court","archive","training"]);
    expect(x.palace?.allowed).not.toContain("garden");
  });
  it("冒名与伪造凭信无效；真实朝廷凭信须同时在手",()=>{
    const g=game();g.act(enter());
    const badge={id:"j",item:"金牌",issuer:"韩侍郎",faction:"朝廷",owner:me,forged:true,seen:[]};
    const item={name:"金牌",owner:me,source:"韩侍郎所赠 · j",quantity:1};
    g.get().commissions={seals:[badge]};
    const show=()=>g.act({op:"palaceSeal",credential:true},.5,[item]);
    expect(show).toThrow();badge.forged=false;
    expect(()=>g.act({op:"palaceSeal"})).toThrow();
    show();g.act(enter("court"));
    expect(g.view().v.room).toBe("court");
  });
  it("强者能闯，擅辩者可谈，善谋者能布计，潜入不等于任职",()=>{
    for(const [approach,plan] of [["persuade","边关急报，愿按军法领罪，请派人核对名册。"],["scheme","趁换防敲锣引开守军，扮作脚夫走西侧门，若被盘问就撤回集市。"],["force","趁换岗先夺刀破阵"],["sneak","趁换防贴墙敛息走西侧门"]]){
      const g=game();g.sheets.云舟={age:24,skills:["巧舌如簧","踏雪无痕","兵法"],cultivation:{realm:"化神",points:90000}};
      g.act(enter());g.act({op:"palaceObserve"});
      g.act({op:"palaceTry",approach,room:"garden",plan},.99,[],{outcome:"accept",line:"守军让开了门。"});
      expect(g.view().v.room,approach).toBe("garden");
      if(approach==="sneak"){
        expect(g.view().palace?.hidden).toBe(true);
        g.act(enter("archive"));expect(()=>g.act({op:"palaceWrit"})).toThrow();
        g.act({op:"enter",venue:"market"});g.act(enter());
        expect(()=>g.act(enter("garden"))).toThrow(/宫门/);
      }
    }
  });
  it("通缉者到承明门直接押回公堂；强闯失手押回原卫所；无权在押闯宫",()=>{
    const w=game(wanted());
    const origId=w.get().justice.cases[0].id;
    w.act(enter());
    expect(w.view().v.venue).toBe("justice");
    expect(w.get().justice.cases[0].id).toBe(origId);
    expect(w.get().justice.cases[0].status).toBe("custody");
    expect(()=>w.act(enter())).toThrow(/收押/);

    const g=game();g.act(enter());
    g.act({op:"palaceTry",room:"garden",approach:"force",plan:"我天下无敌，直接冲过宫门"},0,[],{outcome:"caught",line:"守军喝止并拿下。"});
    expect(g.view().watch.held).toBe(true);
    expect(g.view().v.venue).toBe("justice");expect(g.get().justice.cases).toHaveLength(1);
    expect(()=>g.act(enter())).toThrow();
  });
  it("诏狱按卷号找在押命案；不能借别案探视，刑满消失",()=>{
    const j=emptyJusticeState();
    for(const [id,crime,name] of [["a","homicide","吴九"],["b","theft","齐二"]]){
      const t:any={id,origin:"npc_daily",crime,plaintiff:{name:"赵三"},defendant:{name},status:"closed",verdict:"guilty",title:name+"案",evidence:[],transcript:[],witnesses:[],defenseScore:0,phase:"closed"};
      j.litigation!.trials.push(t);commitSentence(j,t,2);
    }
    const g=game(normalizeJustice(j));g.move();
    expect(prisonView(j,g.sheets,g.view().clock).cells.map(c=>c.id)).toEqual(["b"]);
    expect(()=>visitPrisoner(j,g.sheets,g.view().clock,"a","talk","谁？")).toThrow(/诏狱/);
    expect(g.view().palace?.cells).toEqual([]);
    g.act(enter("archive"));expect(()=>g.act({op:"palaceWrit"})).toThrow(/缘由/);g.act({op:"palaceWrit",text:"替家人探望吴九"});g.act(enter("gaol"));
    expect(g.view().palace?.cells.map(c=>c.id)).toEqual(["a"]);
    g.get().economy={wallet:{amount:0,currency:"灵石"}};
    expect(()=>g.act({op:"palaceVisit",id:"a",food:true})).toThrow(/钱袋不足/);
    g.get().economy.wallet.amount=5;g.act({op:"palaceVisit",id:"a",food:true});
    expect(g.get().economy.wallet.amount).toBe(2);
    const ask=(id:string)=>g.act({op:"palaceVisit",id,text:"案中还有何证人？"});
    expect(()=>ask("b")).toThrow();ask("a");expect(()=>ask("a")).toThrow();
    expect(g.get().justice.prison.cells[0].visits).toHaveLength(2);
    g.get().justice.prison.cells[0].until=2;
    expect(g.view().palace?.cells).toHaveLength(0);
  });
});

describe("宫禁与巡防",()=>{
  it.each(["。","　· ？","\u200b","啊啊啊"])("无事由不登记、不耗时 %s",text=>{
    const g=game();g.act(enter());const v=g.view().v;
    expect(()=>g.act({op:"palaceReport",text})).toThrow(/来意/);
    expect(g.view().v).toEqual(v);
  });
  it("简短来意可登记，空计不可提交，门簿不在案前乱签探视牒",()=>{
    const g=game();g.act(enter());
    expect(()=>g.act({op:"palaceTry",approach:"scheme",room:"garden",plan:"！"})).toThrow(/计策/);
    g.act({op:"palaceReport",text:"献诗"});g.act(enter("archive"));
    expect(()=>g.act({op:"palaceWrit",text:"查命案"})).toThrow(/在押/);
    expect(g.view().palace?.allowed).not.toContain("gaol");
  });
  it("冒险离宫后不得绕门直达内苑",()=>{
    const g=game();g.act(enter());g.act({op:"palaceObserve"});
    g.act({op:"palaceTry",room:"garden",approach:"sneak",plan:"趁换防贴墙敛息走西侧门"},.99,[],{outcome:"accept",line:"你悄声绕进了内苑。"});
    expect(g.view().v.room).toBe("garden");
    g.act({op:"enter",venue:"market"});g.act(enter());
    expect(()=>g.act(enter("garden"))).toThrow(/宫门/);
  });
  it.each(["court","archive"])("同一道关，文官不能代替守卫，%s 出发",room=>{
    const g=game();g.move();if(room==="archive")g.act(enter(room));
    const msg=g.act({op:"palaceTry",room:"garden",approach:"force",plan:"我破阵"},.76,[],{outcome:"caught",line:"裴鹤年喝令拿下。"});
    expect(g.view().watch.held).toBe(true);expect(msg).toContain("裴鹤年");
  });
  it("现场只写守卫反应，骰点留在裁决详情，重读仍可查",()=>{
    const g=game();g.act(enter());
    const msg=g.act({op:"palaceTry",room:"garden",approach:"persuade",plan:"来访"},.05,[],{outcome:"refuse",line:"沈执衡冷声回绝。"});
    expect(msg).not.toMatch(/骰|\d+\/\d+/);expect(msg).toContain("沈执衡");
    expect(g.view().v.palace.ruling).toContain("沈执衡");
  });
});

it("死亡簿与人物卡有时差，已死官员不能接待",()=>{
  const g=game();g.move();g.act(enter("archive"));g.get().deaths={闻简:true};
  expect(g.view().people).not.toContain("闻简");
  expect(()=>g.act({op:"palaceWrit",text:"询问卷宗"})).toThrow(/当面/);
});
it("先署名不影响持旨补验，重读门籍保留内廷准入",()=>{
  const g=game();g.act(enter());g.get().townVisit.palace.edict="御前准许云舟入内";
  g.report();g.act({op:"palaceSeal"});g.act(enter("throne"));
  expect(g.view().v.room).toBe("throne");
});


describe("庭院落笔与城中行囊",()=>{
  type WithItems = {__writtenItems:any[]};
  const desk={op:"manuscriptWrite",kind:"诗",title:"山夜",text:"一灯分岭色，\n数雁过寒塘。"};
  const tools=[{name:"宣纸",quantity:2,owner:me},{name:"砚台",quantity:1,owner:me}];
  function write(g:ReturnType<typeof game>,items:any[]=tools){
    const patch=visitAction(g.get(),me,g.sheets,desk,2,.5,items).patch;
    return (patch as typeof patch & WithItems).__writtenItems;
  }
  it("不能在宫中、街头或无契的庭院凭空写成原件",()=>{
    const g=game();g.act(enter());
    expect(()=>write(g)).toThrow(/庭院/);
    g.act({op:"enter",venue:"market"});expect(()=>write(g)).toThrow(/庭院/);
    g.act({op:"enter",venue:"courtyard"});expect(()=>write(g)).toThrow(/房契|庭院/);
    g.get().courtyard={stage:"settled"};
    expect(()=>write(g,[])).toThrow(/纸/);
    expect(()=>write(g,[tools[0]])).toThrow(/砚/);
    expect(()=>write(g,[tools[1],{...tools[0],owner:"吴九"}])).toThrow(/纸/);
    expect(()=>write(g,[tools[0],{...tools[1],damaged:true}])).toThrow(/砚/);
    const items=write(g);expect(items[0].quantity).toBe(1);expect(items[1]).toEqual(tools[1]);
    expect(items[2]).toMatchObject({quantity:1,owner:me,manuscript:{text:desk.text,title:"山夜",author:me}});
    expect(items[2].name).toContain("山夜");
    expect(()=>write(g,items)).toThrow(/写过/);expect(items[0].quantity).toBe(1);
    expect(tools[0].quantity).toBe(2);
  });
  it("商铺买纸砚、庭院用尽末张、原件随身进宫，赠稿不改门籍",()=>{
    const g=game();g.get().economy={wallet:{amount:50,currency:"灵石"}};
    const buy=(op:string)=>g.act({op});
    expect(()=>buy("buyPaper")).toThrow(/行商百货/);
    g.act({op:"enter",venue:"merchant-street",room:"merchant"});
    expect(g.view().choices.map(x=>x.id)).toEqual(expect.arrayContaining(["buyPaper","buyInkstone"]));
    const buyOne=(op:string,items:any[])=>{
      const patch=visitAction(g.get(),me,g.sheets,{op},2,.5,items).patch;
      return patch as typeof patch & WithItems & {economy:{wallet:{amount:number}}};
    };
    const first=buyOne("buyPaper",[]);expect(first.economy.wallet.amount).toBe(48);
    const stock=buyOne("buyInkstone",first.__writtenItems);
    expect(stock.economy.wallet.amount).toBe(38);
    expect(()=>buyOne("buyInkstone",stock.__writtenItems)).toThrow(/已有/);
    g.get().economy={wallet:{amount:0,currency:"灵石"}};
    expect(()=>buyOne("buyPaper",[])).toThrow(/不足/);
    g.get().courtyard={stage:"settled"};g.act({op:"enter",venue:"courtyard",room:"main"});
    const written=write(g,stock.__writtenItems);
    expect(written.map(i=>i.name)).not.toContain("宣纸");
    const original=manuscriptView(written,me).records[0];
    g.move();g.act(enter("archive"));
    for(const op of ["palacePost","palaceRecommend"])expect(()=>g.act({op,id:original.id},.5,written)).toThrow();
    const given=visitAction(g.get(),me,g.sheets,{op:"manuscriptGive",id:original.id,target:"闻简"},3,.5,written).patch;
    expect(given.townVisit.palace.allowed).toEqual(["court","archive","training"]);
    expect(given.townVisit.palace.allowed).not.toContain("garden");
    expect(manuscriptView((given as typeof given & WithItems).__writtenItems,me).records[0]).toMatchObject({id:original.id,text:desk.text,holder:"闻简"});
  });
  it("皇榜巡禁凭当值查获复命，不凭诗文，不能跳步或多领钱",()=>{
    const g=game();g.sheets.云舟={age:24,gender:"男"};g.get().economy={wallet:{amount:10,currency:"灵石"}};
    g.act(enter());expect(()=>g.act({op:"palaceDebrief"})).toThrow();
    expect(()=>g.act({op:"palaceDuty"})).toThrow(/差遣|资格/);
    g.get().townVisit.palace.edict="御前差遣巡禁";
    g.act(enter("court"));
    g.act({op:"palaceDuty"});expect(()=>g.act({op:"palaceDuty"})).toThrow();
    g.act(enter("garden"));g.act({op:"palaceObserve"});g.act({op:"palaceInspect",side:"west"});
    g.act(enter("throne"));g.act({op:"palaceDebrief"});
    expect(g.get().economy.wallet.amount).toBe(30);
    expect(()=>g.act({op:"palaceDebrief"})).toThrow();
  });
});
