import {describe,expect,it} from "vitest";
import type {Scene} from "./commission-actions";
import {readBook} from "./commission-book";
import {applyPact, issueRevenge, pactView, prepare, type PactRequest} from "./pact-service";
import {namesOriginal} from "./pact-news";
import {pactAction, type Pact, type PactTerms} from "./pact-ledger";
import {hostile, recordHuntTurn, reservedTarget, huntBrief} from "./pact-hunt";
import {parseExtensions,serializeExtensions} from "./session-extensions";
import {hearers,conflictingReply} from "./pact-dialogue";
import {purse} from "./commission-sources";
import {markDead} from "./character-admission";

function game():Scene {
  return {sessionId:"s",stateId:"st",chapter:2,round:3,me:"陆遥",currency:"灵石",snapshot:"{}",causality:{},
    relations:{西陵:{level:-25,reason:"旧相识"},阿青:{level:76,reason:"患难之交"}},
    items:[],narrative:"",entities:[],book:readBook(),sheets:{
      陆遥:{name:"陆遥",isPlayer:true},秦掌柜:{location:"渡口",money:100},阿青:{location:"渡口"},
      西陵:{name:"西陵",location:"霜城",role:"校尉"},西陵云:{name:"西陵云",location:"霜城"}},
    ext:parseExtensions({places:{current:"渡口",known:["渡口","霜城","深林"]},clock:{day:4,period:0},economy:{wallet:{currency:"灵石",amount:90}}})};
}
const terms:PactTerms={title:"寻人",text:"照榜寻人",issuer:"陆遥",holder:"",subject:"西陵",name:"霜城",parent:"",
  kind:"deed",hunt:{source:"card",aim:"find",together:true},mode:"escrow",reward:{kind:"money",amount:25}};
let seq=0;
function op(action:PactRequest["action"],p:Partial<PactRequest>={}):PactRequest{
  return {sessionId:"s",requestId:"op-"+(++seq),action,...p};
}
const ref=(j:Pact)=>({id:j.id,version:j.version});
function publish(w:Scene,t=terms){
  const j=applyPact(w,op("draft",{terms:t}),{});
  return applyPact(w,op("post",ref(j)),{});
}
function take(w:Scene,j:Pact,speaker="白禾"){
  return applyPact(w,op("tick"),{id:j.id,step:"public",a:{decision:"take",speaker,role:"过路人",motive:"赚盘缠",say:"我来。"}});
}
function walk(w:Scene,j:Pact){
  w.round++;
  return applyPact(w,op("tick"),{id:j.id,step:"route",a:{decision:"walk",say:"动身"}});
}
function enemy(w:Scene){
  w.relations.秦掌柜={level:-89,reason:"破坏生意"};
  return issueRevenge(w,{enemy:{name:"秦掌柜",aim:"kill",amount:22,text:"寻人对付陆遥"}})!;
}
describe("人物悬赏",()=>{
  it("同一个人重复嘲讽不刷屏，改口接单仍然有效",()=>{
    const w=game(),j=publish(w);
    const mock=()=>applyPact(w,op("tick"),{id:j.id,step:"public",a:{speaker:"秦掌柜",decision:"mock",say:"太少。"}});
    const before=mock().log.length;
    w.round++;
    expect(mock().log.length).toBe(before);
    w.round++;
    expect(take(w,j,"秦掌柜").stage).toBe("active");
  });
  it("披露底价和要求足额支付要区分",()=>{
    expect(conflictingReply(terms,{decision:"take",say:"我接了，只求到时别少我一枚。"})).toBe(false);
    expect(conflictingReply(terms,{decision:"take",say:"三十枚灵石我接了。"})).toBe(true);
  });
  it("目击公开离开才追旧路，中途改道不会暴露当前位置",()=>{
    const w=game(),j=enemy(w);w.round++;
    walk(w,take(w,j));
    recordHuntTurn(w.ext.pacts!,[],w.me,"",w.sheets,"","describe","gained",++w.round,{from:"渡口",to:"深林"});
    const trail=w.ext.pacts!.jobs[0].trail!;
    expect(trail.alerted).toBeFalsy();
    expect(trail.lead).toBe("深林");
    recordHuntTurn(w.ext.pacts!,[],w.me,"霜城",w.sheets,"","describe","gained",++w.round);
    expect(trail.lead).toBe("深林");
    expect(walk(w,j).trail?.identified).toBeUndefined();
    expect(w.sheets.白禾.location).not.toBe("霜城");
  });
  it("编辑成更长的同名人物，不继续沿用原指认",()=>{
    expect(namesOriginal("我要找西陵云","西陵",["西陵云"])).toBe(false);
    expect(namesOriginal("我指认西陵","西陵",["西陵","西陵云"])).toBe(true);
    const w=game(),j=publish(w);
    w.sheets.西陵={name:"西陵",location:"霜城"};
    expect(()=>take(w,j)).toThrow(/原角色卡/);
    expect(w.ext.economy?.wallet.amount).toBe(90);
  });
  it("对同行人反目，记录毁约、降信任并离队，押金不回流",async()=>{
    const w=game(),j=take(w,publish(w,{...terms,subject:"乌有",hunt:{...terms.hunt!,source:"rumor"}}));
    recordHuntTurn(w.ext.pacts!,w.ext.partyMembers!,w.me,"渡口",w.sheets,"白禾","steal","gained",++w.round);
    const b=op("tick",{automatic:true});
    const broken=applyPact(w,b,await prepare(w,b));
    expect(broken.stage).toBe("broken");
    expect(broken.breacher).toBe(w.me);
    expect(broken.payment).toBe("held");
    expect(w.ext.partyMembers).not.toContain("白禾");
    expect(w.relations.白禾?.level).toBeLessThan(0);
    expect(()=>applyPact(w,op("join",ref(j)),{})).toThrow();
  });
  it("击退追兵退还雇主押金，不能重复领赏",async()=>{
    const w=game(),j=enemy(w);w.round++;
    const current=walk(w,take(w,j));
    expect(pactView(w).autoHunt).toBe(false);
    recordHuntTurn(w.ext.pacts!,[],w.me,"渡口",w.sheets,"白禾","spar","gained",++w.round);
    const b=op("tick");
    const ended=applyPact(w,b,await prepare(w,b));
    expect(ended.stage).toBe("expired");
    expect(ended.payment).toBe("refunded");
    expect(purse(w,"秦掌柜",w.sheets.秦掌柜).balance).toBe(100);
    expect(()=>walk(w,current)).toThrow();
  });
  it("仇家也能只出价找人，确认本人就结算",()=>{
    const w=game();
    w.relations.秦掌柜={level:-92,reason:"宿怨"};
    const j=issueRevenge(w,{enemy:{name:"秦掌柜",aim:"find",amount:12,text:"找陆遥"}})!;
    w.round++;
    const done=walk(w,take(w,j));
    expect(done.stage).toBe("done");expect(done.payment).toBe("paid");
    expect(w.ext.economy?.wallet.amount).toBe(90);
  });
  it("期限已过的追索令可以自行收回，不要求目标有改约权限",async()=>{
    const w=game(),j=enemy(w);w.round++;
    take(w,j);
    w.ext.clock!.day=10;
    const b=op("tick");
    expect(applyPact(w,b,await prepare(w,b)).stage).toBe("expired");
  });
  it("仇敌按财力决策，不代签，生死之交不揭追杀你的榜",()=>{
    const w=game();
    expect(hostile(w)).toBeUndefined();
    const j=enemy(w);
    expect(j.terms.subject).toBe(w.me);
    expect(hearers(w,j)).not.toContain("阿青");
    expect(()=>applyPact(w,op("withdraw",ref(j)),{})).toThrow();
    w.round++;
    expect(()=>take(w,j,"阿青")).toThrow();
    const active=take(w,j);
    expect(purse(w,"秦掌柜",w.sheets.秦掌柜).balance).toBe(78);
    const encounter=walk(w,active);
    expect(encounter.trail?.alerted).toBe(true);
    expect(w.sheets.陆遥.dead).toBeFalsy();
    expect(huntBrief(w.ext.pacts,w.me,[],"渡口")).toContain("对峙");
    expect(hostile(w)).toBeUndefined();
  });
  it("模型不能许下超预算的追赏，同日不重复发榜",()=>{
    const w=game();w.relations.秦掌柜={level:-60,reason:"宿怨"};
    expect(hostile(w)?.budget).toBe(30);
    expect(issueRevenge(w,{enemy:{name:"秦掌柜",aim:"kill",amount:42,text:"动手"}})).toBeUndefined();
    expect(hostile(w)).toBeUndefined();
    expect(w.ext.economy?.wallet.amount).toBe(90);
  });
  it("当面指认，跨读档保留原卡；同名换卡无法骗过验收",()=>{
    const w=game(), j=take(w,publish(w));
    expect(w.ext.partyMembers).toContain("白禾");
    expect(pactView(w).pins[0].name).toBe("霜城");
    expect(pactView(w).jobs[0].trail?.key).toBeUndefined();
    expect(()=>applyPact(w,op("inspect",ref(j)),{})).toThrow();
    w.ext=parseExtensions(serializeExtensions(w.ext));
    w.ext.places!.current="霜城";
    const old=w.sheets.西陵;
    w.sheets.西陵={name:"西陵",role:"同名路人",location:"霜城"};
    expect(applyPact(w,op("inspect",ref(j)),{}).trail?.identified).toBeUndefined();
    w.sheets.西陵=old;
    expect(applyPact(w,op("inspect",ref(j)),{}).trail?.result).toContain("西陵");
    expect(walk(w,j).payment).toBe("paid");
    expect(w.ext.partyMembers).not.toContain("白禾");
    expect(w.ext.economy?.wallet.amount).toBe(65);
  });
  it("口述找不到不造人，也不能凭同名新卡、伪造结果或谎报交差",()=>{
    const w=game(),t={...terms,subject:"子虚",hunt:{...terms.hunt!,source:"rumor" as const}};
    const posted=publish(w,t);
    expect(()=>take(w,posted,"子虚")).toThrow();
    const j=take(w,posted);
    expect(reservedTarget(w.ext.pacts,"子虚")).toBe(true);
    expect(w.sheets.子虚).toBeUndefined();
    w.sheets.子虚={location:"霜城"};
    w.ext.places!.current="霜城";
    expect(applyPact(w,op("inspect",ref(j)),{}).trail?.result).toBeUndefined();
    expect(()=>pactAction(w,{action:"perform",actor:"白禾",...ref(j),event:"找到了子虚"})).toThrow();
    expect(applyPact(w,op("lead",{...ref(j),to:"深林"}),{}).trail?.lead).toBe("深林");
    expect(huntBrief(w.ext.pacts,w.me,w.ext.partyMembers||[],"霜城")).toContain("白禾");
  });
  it("需原角色、原地、指定对象和真正的战果才能结算",()=>{
    const w=game(), j=take(w,publish(w,{...terms,hunt:{...terms.hunt!,aim:"kill"}}));
    w.ext.places!.current="霜城";
    applyPact(w,op("inspect",ref(j)),{});
    const result=(target:string,outcome:string)=>recordHuntTurn(w.ext.pacts!,w.ext.partyMembers!,w.me,"霜城",w.sheets,target,"kill",outcome,6).jobs[0].trail?.result;
    expect(result("西陵云","fatal")).toBeUndefined();
    expect(result("西陵","blocked")).toBeUndefined();
    expect(result("西陵","fatal")).toContain("西陵");
    expect(()=>pactAction(w,{action:"perform",actor:"白禾",...ref(j)})).toThrow();
    w.sheets.西陵=markDead(w.sheets.西陵,6);
    expect(walk(w,j).stage).toBe("done");
    expect(w.sheets.西陵云.dead).toBeFalsy();
  });
  it("移走后反复搜索不会刷新原角色或凭空得手",()=>{
    const w=game(),j=take(w,publish(w,{...terms,hunt:{source:"card",aim:"kill",together:false}}));
    const key=w.sheets.西陵.pactIdentity;
    for(let k=0;k<8&&!w.ext.pacts?.jobs[0].trail?.identified;k++)walk(w,j);
    expect(w.ext.pacts!.jobs[0].trail?.identified).toBe("霜城");
    w.sheets.西陵.location="深林";
    expect(walk(w,j).trail?.identified).toBeUndefined();
    expect(w.sheets.西陵.pactIdentity).toBe(key);
    expect(w.sheets.西陵.dead).toBeFalsy();
  });
});
