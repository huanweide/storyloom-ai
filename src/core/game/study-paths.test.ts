import { describe, expect, it } from "vitest";
import { planStudy, settleStudy, stockStudy, lessonsOf, type StudyContext } from "./study";
import { categoryOf } from "./study-catalog";
import { buildFighterProfile } from "./arena";
import { patchPower } from "./power-panel";
import { appendEvent, normalizeNpcEvents, pendingEventsOf } from "./world-memory";
import { setCraftWorn } from "./workshop-gear";

function scene(place="静室"): StudyContext {
  return {
    session:"折枝", round:1, me:"陆云", place, present:["青竹"],
    sheets:{
      陆云:{name:"陆云",age:24,abilities:["听风","裁衣","烹饪","锻造","声线","鉴宝","易容"],status:{spirit:80},trainingState:{stamina:90}},
      青竹:{name:"青竹",age:26,status:{location:place},abilities:["回浪剑","眼神"]},
    },
    items:[{name:"九阳真经",quantity:1,owner:"主角"},{name:"飞花剑谱",quantity:1},
      {name:"绸布",quantity:3},{name:"铁料",quantity:2},{name:"青菜",quantity:3},{name:"药草",quantity:2}],
    ext:{economy:{wallet:{amount:100,currency:"文"}}},
  };
}
function act(c:StudyContext,text:string) {
  const plan=planStudy(c,text);
  expect(plan,text).toBeTruthy();
  const result=settleStudy(c,plan!,stockStudy(c,plan!), "gained")!;
  expect(result?.line).toBeTruthy();
  c.round++;
  return result;
}
describe("同谱五艺",()=>{
  it("旧本事、五类与无师声明",()=>{
    expect(["剑法","足技","开锁","烹饪","鉴宝"].map(categoryOf)).toEqual(["martial","sensual","shadow","craft","intellect"]);
    const c=scene();
    act(c,"我拿起竹剑，跟青竹学回浪剑");
    expect(lessonsOf(c.sheets.陆云)[0]).toMatchObject({source:"teach",teacher:"青竹",category:"martial",stage:"初窥"});
    act(c,"参悟《飞花剑谱》");
    expect(lessonsOf(c.sheets.陆云)[0].source).toBe("manual");
    expect(act(c,"学一门本领").outcome).toBe("clarify");
  });
  it("老师要价，先谈后付，只转一件；藏私不授艺",()=>{
    const c=scene();
    c.sheets.青竹.teaching={ask:"绸布"};
    expect(act(c,"向青竹请教回浪剑").outcome).toBe("offer");
    expect(c.sheets.陆云.study?.lessons?.length||0).toBe(0);
    act(c,"拿「绸布」换青竹指点「回浪剑」");
    expect(c.items.find(i=>i.name==="绸布")?.quantity).toBe(2);
    expect(c.items.find(i=>i.owner==="青竹")?.quantity).toBe(1);
    c.sheets.青竹.teaching={hidden:true};
    expect(act(c,"向青竹请教回浪剑").outcome).toBe("hidden");
  });
  it("偷师有得形、看漏和被察觉三条路",()=>{
    const results=new Set();
    for(let round=1;round<25;round++){
      const c=scene();c.round=round;
      results.add(act(c,"旁观青竹偷学「回浪剑」").outcome);
      expect(c.sheets.陆云.abilities).not.toContain("回浪剑");
    }
    expect(results).toEqual(new Set(["glimpse","miss","caught"]));
  });
  it("雨里自悟有成、有偏、有未解，反复悟成独门，可再练",()=>{
    const c=scene("庭院");
    const states=new Set();
    for(let i=0;i<10;i++) states.add(act(c,"我在雨里自悟").outcome);
    expect(states.has("insight")).toBe(true);
    expect(states.has("deviation")).toBe(true);
    expect(states.has("miss")).toBe(true);
    const me=c.sheets.陆云;
    expect(me.study.openLoops.length).toBeGreaterThan(0);
    const art=me.powerPanel.arts.find((a:any)=>a.selfCreated);
    expect(art.name).toBeTruthy();
    expect(me.abilities).toContain(art.name);
    expect(patchPower(me,{arts:[{name:art.name,mastery:"无敌"}]},{event:"复核"}).arts[0].selfCreated).toBe(true);
    act(c,"练习「"+art.name+"」");
  });
  it("逆练先示警，再核实秘籍；大成、半成、失败可压制",()=>{
    const c=scene("冰潭");
    const before=buildFighterProfile(c.me,c.sheets.陆云);
    expect(act(c,"把九阳倒着练").outcome).toBe("risk");
    expect(c.sheets.陆云.powerPanel?.madness).toBeFalsy();
    c.sheets.陆云.aptitude="悟性极佳";
    const result=act(c,"确认逆练九阳");
    expect(result.outcome).toBe("supreme");
    expect(buildFighterProfile(c.me,c.sheets.陆云).power).toBeGreaterThan(before.power+45);
    expect(c.sheets.陆云.powerPanel.madness).toBeTruthy();
    expect(act(c,"跳入冰潭压制焚身").outcome).toBe("calmed");
    const broken=scene("荒山");
    broken.sheets.陆云.status.spirit=12;
    act(broken,"把九阳倒着练");
    expect(act(broken,"确认逆练九阳").outcome).toBe("injury");
    expect(act(broken,"用药草疗伤").outcome).toBe("calmed");
    const half=scene("荒山");
    act(half,"逆练九阳");
    expect(act(half,"确认逆练九阳").outcome).toBe("partial");
    const lost=scene();
    act(lost,"逆练九阳");
    lost.items=[];
    expect(act(lost,"确认逆练九阳").outcome).toBe("missing");
  });
  it("手作可穿送，没见柜主不能凭空兑钱，旧当票仍赎回原件",()=>{
    const c=scene("布庄");
    act(c,"给她裁件肚兜");
    const item=c.items.find(i=>i.craft)!;
    expect(item.craft!.slot).toBe("intimate");
    expect(setCraftWorn(c.sheets.陆云,item as any,true).attire.worn.intimate.itemId).toBe(item.craft!.id);
    const old=c.ext!.economy.wallet.amount;
    expect(act(c,"抵押「"+item.name+"」").outcome).toBe("market");
    expect(c.items).toContain(item);
    expect(c.ext!.economy.wallet.amount).toBe(old);
    c.sheets.陆云.study={...c.sheets.陆云.study,pledges:[{item,redeem:8}]};
    c.items.splice(c.items.indexOf(item),1);
    act(c,"赎回「"+item.name+"」");
    expect(c.items.some(i=>i.craft?.id===item.craft!.id)).toBe(true);
    expect(act(c,"拍卖「"+item.name+"」").outcome).toBe("market");
    expect(c.ext!.economy.wallet.amount).toBe(old-8);
    expect(c.items.filter(i=>i.craft?.id===item.craft!.id)).toHaveLength(1);
    c.place="铁匠铺";
    act(c,"打铁锻造一把飞刀");
    expect(c.items.some(i=>i.craft?.slot==="held")).toBe(true);
    c.place="灶房";c.sheets.青竹.status.location=c.place;
    act(c,"做一道菜");
    const dish=c.items.find(i=>i.studyPiece?.kind==="dish")!;
    expect(dish).toBeTruthy();
    act(c,"把「"+dish.name+"」送给青竹");
    expect(c.items.some(i=>i.name===dish.name&&i.owner==="青竹")).toBe(true);
  });
  it("花阁身价与暗线，拒绝不越过，事件读档后待消费",()=>{
    const c=scene("花阁");
    const r=act(c,"向青竹施展勾引，借机套话");
    expect(r.source).toBe("sensual");
    expect(c.sheets.陆云.study.flower).toBeTruthy();
    const events=normalizeNpcEvents(appendEvent([], {...r,kind:"panel",round:1,weight:"minor",turnId:null}));
    expect(pendingEventsOf(events)[0]).toMatchObject({source:"sensual",target:"青竹",action:"charm"});
    c.sheets.青竹.consent=false;
    expect(act(c,"勾引青竹").outcome).toBe("refused");
  });

  it("首次从风险卡送出，旧档无 study 也能逆练",()=>{
    const c=scene("静室");
    const r=act(c,"已知逆经之险，仍要逆练《九阳真经》");
    expect(r.outcome).toBe("partial");
    expect(c.sheets.陆云.study.reverseState.phase).toBe("焚身");
  });
  it("传艺教给对方；师徒双方记录独立，不能重复发放",()=>{
    const c=scene();
    act(c,"教青竹「听风」");
    expect(c.sheets.青竹.study.lessons[0]).toMatchObject({name:"听风",teacher:"陆云"});
    expect(lessonsOf(c.sheets.陆云)).toHaveLength(0);
    const before=JSON.stringify(c);
    c.round--;
    expect(settleStudy(c,planStudy(c,"教青竹「听风」")!,"你示范听风，青竹跟着练了一遍。","gained")).toBeNull();
    c.round++;
    expect(JSON.stringify(c)).toBe(before);
  });
  it("同名产物须指定，确认交给柜台前保留两件原物",()=>{
    const c=scene("布庄");
    act(c,"裁件肚兜");act(c,"裁件肚兜");
    expect(act(c,"拍卖「肚兜」").outcome).toBe("clarify");
    const goods=c.items.filter(i=>i.craft);
    expect(goods).toHaveLength(2);
    expect(act(c,"拍卖「肚兜」〔手作第2件〕").outcome).toBe("market");
    expect(act(c,"拍卖「肚兜」〔手作第3件〕").outcome).toBe("missing");
    expect(act(c,"拍卖「肚兜」〔"+goods[1].craft!.id+"〕").outcome).toBe("market");
    expect(c.items.filter(i=>i.craft)).toEqual(goods);
    expect(c.ext!.economy.wallet.amount).toBe(100);
  });
  it("残卷须在手；自悟不是凭空变出残卷",()=>{
    const c=scene();
    expect(act(c,"我把残卷倒着看").outcome).toBe("missing");
    expect(lessonsOf(c.sheets.陆云)).toHaveLength(0);
  });
  it("习艺不能把做菜装成竞技场招式",()=>{
    const c=scene();
    act(c,"练习烹饪");
    expect(c.items.find(i=>i.name==="青菜")?.quantity).toBe(3);
    expect(c.sheets.陆云.study.lessons[0].category).toBe("craft");
    expect(buildFighterProfile(c.me,c.sheets.陆云).abilities).not.toContain("烹饪");
  });
  it("风月尺度可收放，定性兴趣不替客人应允",()=>{
    const c=scene("花阁");
    expect(act(c,"风月收敛").outcome).toBe("tone");
    expect(act(c,"勾引青竹").line).not.toContain("腰线");
    act(c,"风月放开");
    expect(act(c,"勾引青竹").line).toContain("腰线");
    expect(c.sheets.青竹.consent).toBeUndefined();
  });

  it("见证人能把作品名传给熟人，私席不外传，孤立角色未知",()=>{
    const c=scene("布庄");
    c.sheets.远客={name:"远客",location:"城外"};
    c.sheets.路人={name:"路人",location:"城外"};
    c.ext!.links=[{a:"青竹",b:"远客",bond:"ally"}];
    const event=act(c,"裁件肚兜");
    expect(event.knownBy).toContain("远客");
    expect(event.knownBy).not.toContain("路人");
    c.place="花阁";
    c.sheets.青竹.status.location="花阁";
    expect(act(c,"勾引青竹").knownBy).not.toContain("远客");
  });
  it("药膳、食用、任务交付按实物逐笔结算",()=>{
    const c=scene("灶房");
    act(c,"做一道菜");
    const dish=c.items.find(i=>i.studyPiece)!;
    expect(act(c,"给「"+dish.name+"」下药").outcome).toBe("dosed");
    expect(act(c,"拍卖「"+dish.name+"」").outcome).toBe("refused");
    expect(act(c,"吃下「"+dish.name+"」").outcome).toBe("ate");
    expect(c.items.filter(i=>i.studyPiece)).toHaveLength(0);
    act(c,"做一道菜");
    const second=c.items.find(i=>i.studyPiece)!;
    c.sheets.青竹.commission={requested:second.name};
    act(c,"向青竹交付任务「"+second.name+"」");
    expect(c.sheets.青竹.commission.fulfilled).toBe(true);
  });

  it("囚中仍能观想，不能跨门跟人习剑，旧伤能在静室调息",()=>{
    const c=scene("静室");
    c.sheets.陆云.imprisoned=true;
    expect(act(c,"被囚之中，我在雨里自悟").outcome).not.toBe("refused");
    expect(act(c,"跟青竹学回浪剑").outcome).toBe("refused");
    c.sheets.陆云.imprisoned=false;
    c.sheets.陆云.study.reverseState={phase:"伤脉"};
    expect(act(c,"在静室调息").outcome).toBe("calmed");
  });
  it("练习后的危险须以实际状态为据，不因写下寒潭就瞬移",()=>{
    const c=scene("荒山");
    act(c,"逆练九阳");act(c,"确认逆练九阳");
    expect(act(c,"跳入寒潭压制焚身").outcome).toBe("missing");
    expect(c.sheets.陆云.study.reverseState.phase).toBe("焚身");
  });
});
