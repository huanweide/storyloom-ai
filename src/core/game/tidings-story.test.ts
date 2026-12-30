import { describe, expect,it } from "vitest";
import { previewTidings, applyTidings } from "./tidings-story";
import { originate,tell,knownWords } from "./tidings-network";
import { visitState } from "./town-visit";
import type { NewsContext } from "./tidings-trade";

function scenario():NewsContext{
  const c:NewsContext={session:"one",round:4,me:"阿敏",items:[],sheets:{
    阿敏:{name:"阿敏",money:80},陆青砚:{name:"陆青砚",money:50,role:"铸剑师",location:"落石镇"},
    罗掌柜:{name:"罗掌柜",money:90,role:"商人",location:"落石镇"},
    彭婆婆:{name:"彭婆婆",role:"高手",location:"京城"}},
    ext:{townVisit:visitState({venue:"merchant-street",room:"sword",bond:["罗掌柜"]}),clock:{day:3,period:1},
      economy:{wallet:{currency:"文",amount:80}},places:{current:"落石镇"}}};
  originate(c,{actor:"陆青砚",event:"event:wf:902",claim:"渡口新来了一批刀坯。箱子上有铜钱印。",open:true,city:"落石镇",place:"渡口"});
  originate(c,{actor:"彭婆婆",event:"behind",claim:"天字号库房藏着一具傀儡。",open:false,city:"京城",place:"库房"});
  return c;
}
describe("自由正文只结实际当面做的事",()=>{
  it("当面打听，模型只见现场可复述一句，落账后才能转卖",()=>{
    const c=scenario(),before=JSON.stringify(c);
    const ask=previewTidings(c,"师傅，打听一下渡口有什么风声？","陆青砚")!;
    expect(ask.prompt).toContain("刀坯");
    expect(ask.prompt).not.toMatch(/wf:|event:|傀儡|behind|库房/);
    expect(JSON.stringify(c)).toBe(before);
    const answer=applyTidings(c,ask);
    expect(answer).toContain("铜钱印");
    expect(knownWords(c,c.me).join("")).toContain("刀坯");
    const sale=previewTidings(c,"我把刚听来的刀坯消息卖给罗掌柜","罗掌柜")!;
    expect(sale.op).toBe("sell");
    expect(applyTidings(c,sale)).toContain("罗掌柜");
    expect(c.ext.economy.wallet.amount).toBeGreaterThan(80);
    expect(c.ext.economy.wallet.amount+c.sheets.罗掌柜.money).toBe(170);
    const next=JSON.stringify(c);
    expect(()=>applyTidings(c,sale)).toThrow();
    expect(JSON.stringify(c)).toBe(next);
  });
  it("编造消息不产生实物；否定、报价询问、选错对象不得触发成交",()=>{
    const c=scenario();
    const tellPlan=previewTidings(c,"我故意散播假消息，说湖底藏着玉玺","罗掌柜")!;
    expect(tellPlan.op).toBe("tell");
    applyTidings(c,tellPlan);
    expect(knownWords(c,"罗掌柜").join("")).toContain("玉玺");
    expect(knownWords(c,"罗掌柜").join("")).not.toContain("故意");
    expect(c.items).toEqual([]);
    for(const line of ["我不卖消息","你肯花钱买消息吗","路过看看","帮我锻一件玉玺"]){
      expect(previewTidings(c,line,"罗掌柜")?.op||"").not.toMatch(/^(?:sell|buy)$/);
    }
    expect(previewTidings(c,"向彭婆婆打听玉玺","彭婆婆")).toBeUndefined();
    c.ext.townVisit.bond=[];
    expect(previewTidings(c,"我向彭婆婆买消息")).toBeUndefined();
    expect(previewTidings(c,"我买消息")?.op).not.toBe("buy");
  });
  it("寻觅不在场来历时不会虚增目击；故意伪造原件不予交割",()=>{
    const c=scenario();
    const r=originate(c,{actor:"陆青砚",claim:"有人在收药材。",open:true,city:"落石镇",place:"渡口"});
    tell(c,r,"陆青砚",c.me,{kind:"talk"});
    const plan=previewTidings(c,"把这条药材消息卖给罗掌柜","罗掌柜")!;
    c.sheets.罗掌柜.dead=true;
    expect(()=>applyTidings(c,plan)).toThrow();
    expect(c.ext.economy.wallet.amount).toBe(80);
  });
});
