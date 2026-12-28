import { describe, expect, it } from "vitest";
import type { Scene } from "./commission-actions";
import { readBook } from "./commission-book";
import { conflictingReply, readPactReply } from "./pact-dialogue";
import { pactAction, type PactTerms } from "./pact-ledger";
import { applyPact, pactView, type PactRequest } from "./pact-service";
import { parseExtensions, serializeExtensions } from "./session-extensions";
import { recordPactDeeds } from "./pact-news";

const terms:PactTerms={title:"点卯",text:"去照水阁取信",issuer:"林渡",holder:"",name:"照水阁",parent:"桃花宗",
  reward:{kind:"money",amount:30},mode:"escrow",kind:"visit",subject:"照水阁",returnProof:true};
function state():Scene {
  return {sessionId:"s",stateId:"st",chapter:1,round:2,me:"林渡",currency:"灵石",snapshot:"{}",causality:{},relations:{},items:[],
    sheets:{林渡:{name:"林渡",isPlayer:true},闻澜:{location:"云津渡",money:90}},narrative:"",entities:[],book:readBook(),
    ext:parseExtensions({places:{current:"云津渡",known:["云津渡"]},clock:{day:3,period:0},economy:{wallet:{currency:"灵石",amount:100}}})};
}
let next=0;
function op(action:PactRequest["action"],more:Partial<PactRequest>={}):PactRequest {
  return {sessionId:"s",requestId:"q"+ ++next,action,...more};
}
describe("主对话与发榜",()=>{
  it("兼容模型单元素数组，拒绝把多份或空草案当作一次同意",()=>{
    const draft={name:"太初圣地",parent:"青冥山",amount:30};
    expect(readPactReply(JSON.stringify([draft]))).toEqual(draft);
    expect(readPactReply(JSON.stringify(draft))).toEqual(draft);
    expect(()=>readPactReply(JSON.stringify([draft,draft]))).toThrow();
    expect(()=>readPactReply("[]")).toThrow();
  });
  it("反对先付十枚分期，承认中文三十与数字 30 同价",()=>{
    const check=(say:string)=>conflictingReply(terms,{say,decision:"agree"});
    expect(check("先付十枚灵石，余款事成即付")).toBe(true);
    expect(check("我只肯给二十灵石")).toBe(true);
    expect(check("三十灵石，一言为定")).toBe(false);
    expect(check("30枚灵石")).toBe(false);
  });
  it("公开发榜，陌生人生成后真实往返且不能在同一时段连走",()=>{
    const w=state();
    let j=applyPact(w,op("draft",{terms}),{});
    const ref={id:j.id,version:j.version};
    j=applyPact(w,op("post",ref),{});
    expect(pactView(w).pins).toEqual([]);
    const plan={id:j.id,step:"public",a:{decision:"take" as const,speaker:"阿远",role:"走镖人",motive:"顺道归乡",say:"我去"}};
    j=applyPact(w,op("tick"),plan);
    expect(j.terms.holder).toBe("阿远");
    expect(w.ext.economy?.wallet.amount).toBe(70);
    expect(()=>applyPact(w,op("tick"),plan)).toThrow();
    const lines=[];
    for(let step=0;step<16&&j.stage!=="done";step++){
      w.round++;w.ext=parseExtensions(serializeExtensions(w.ext));
      j=applyPact(w,op("tick"),{id:j.id,step:"route",a:{decision:"walk",say:"我出发了"}});
      lines.push(j.log.at(-1)?.line);
    }
    expect(lines.join("")).toContain("返程");
    expect(lines.join("")).not.toContain("我出发了");
    expect(j.stage).toBe("done");
    expect(j.payment).toBe("paid");
    expect(w.sheets.阿远.status.location).toBe("云津渡");
    expect(w.ext.economy?.wallet.amount).toBe(70);
  });
  it("拒绝伪造另一方签名、空降见证人及用角色当地图地址",()=>{
    const w=state(),t={...terms,holder:"闻澜"};
    const j=applyPact(w,op("draft",{terms:t}),{});
    expect(()=>applyPact(w,op("agree",{id:j.id,version:j.version}),{})).toThrow(/还没同意/);
    expect(()=>applyPact(w,op("draft",{terms:{...t,witnesses:["远人"]}}),{})).toThrow(/在场/);
    expect(()=>applyPact(w,op("draft",{terms:{...t,name:"闻澜"}}),{})).toThrow(/地图地址/);
    expect(pactView(w).pins.length).toBe(0);
  });
  it("伤而未死与传闻不构成战果，核验命中目标、实际地点、成功判定",()=>{
    const w=state();
    const t={...terms,issuer:"闻澜",holder:"林渡",kind:"deed" as const,subject:"黑鸦",text:"击杀黑鸦"};
    let j=pactAction(w,{action:"draft",actor:"闻澜",terms:t});
    j=pactAction(w,{action:"agree",actor:"林渡",id:j.id,version:j.version});
    const proof=(line:string,place="照水阁",outcome="gained")=>recordPactDeeds([j],undefined,w.me,place,line,"击杀黑鸦",outcome).evidence[j.id];
    expect(proof("黑鸦负伤逃脱")).toBeUndefined();
    expect(proof("听说黑鸦身亡")).toBeUndefined();
    expect(proof("黑鸦身亡","鬼城")).toBeUndefined();
    expect(proof("黑鸦身亡","照水阁","blocked")).toBeUndefined();
    expect(proof("黑鸦身亡")).toBeTruthy();
  });
});
