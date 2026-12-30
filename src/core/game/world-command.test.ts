import {describe,it,expect} from "vitest";
import {routeDeclaration} from "./world-command";

describe("正文与城镇的同句声明",()=>{
  const people=["顾三","周掌柜","老顾三","陆遥"];
  const route=(s:string,target?:string)=>routeDeclaration(s,"陆遥",people,target);
  it("蒙面和摘面归本人，复合行动归指名者，优先长名",()=>{
    expect(route("我蒙面")).toMatchObject({type:"shadow",who:"陆遥"});
    expect(route("摘下面具","周掌柜")).toMatchObject({who:"陆遥"});
    expect(route("我蒙上面摸周掌柜的钱袋","顾三")).toMatchObject({type:"shadow",who:"周掌柜"});
    expect(route("拔刀刺向老顾三")).toMatchObject({who:"老顾三"});
    expect(route("我摸他钱袋","周掌柜")).toMatchObject({who:"周掌柜"});
  });
  it("没写目标就先选，多人不能自动取第一个，旁白排除",()=>{
    expect(route("我偷他腰间玉佩")).toMatchObject({who:""});
    expect(route("我当众喝他阵")).toMatchObject({who:""});
    expect(route("我行刺周掌柜与顾三")).toMatchObject({who:""});
    for(const input of ["向周掌柜打听密信","我听说他偷了钱袋","不要去蒙面","我偷听一下","我不想行刺","看看那人戴着面具没有","明天再去青石渡","去黑市买面具","如果我抵押玉佩会怎样？","我在夜里偷偷练习剑法","我偷看了一眼账本"])
      expect(route(input),input).toBeUndefined();
  });
  it("街面声明不越过普通交谈，不吞下暗中行窃",()=>{
    for(const s of ["抵押我的玉扣","寄拍这件玉佩","我要赎回当物","恐吓周掌柜","我挑衅他","我暗中使用烟丸"])
      expect(route(s),s).toMatchObject({type:"market"});
    expect(route("我暗中偷走周掌柜的赤铁矿")).toMatchObject({type:"shadow",who:"周掌柜"});
  });
});
