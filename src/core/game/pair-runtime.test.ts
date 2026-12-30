import {describe,expect,it} from "vitest";
import {pinkLayersFromAttire,CLOUD_SET} from "./pink-layers";
import {eligible} from "./wear-closet";

describe("同足叠穿",()=>{
 it("黑丝上穿厚棉袜，应按外层绘制",()=>{
   expect(pinkLayersFromAttire({worn:{hosiery:{name:"黑丝"}},sockLayers:[{name:"厚棉袜"}]}).hosieryStyle).toBe("socks");
 });
 it("银链保留，叠穿的黑丝仍可见",()=>{
   const p=pinkLayersFromAttire({worn:{hosiery:{name:CLOUD_SET.hosiery}},sockLayers:[{name:"黑色丝袜"}]});
   expect(p.xianxia?.hosiery).toBe("worn");
   expect(p.hosieryStyle).toBe("stockings");
 });
 it("拒绝、未成年或昏迷不可用，未填年龄默认可用且无需额外确认",()=>{
   for(const who of [{age:17},{age:25,consent:false},{age:25,trainingState:{fainted:true}},{minor:true}])expect(eligible(who,true,true)).toBe(false);
   expect(eligible({gender:"女"},true,false)).toBe(true);
 });
});
import {pairBlock,pairMotion,nextSegment} from "./pair-runtime";
import {normalizeAttire,wearItem} from "./attire";
import {outfit} from "./wear-closet";
import {actualItems,recordTrace,activeTraces,landingOptions,cleanTrace} from "./wear-memory";

describe("双向局部动作",()=>{
 const ready={worn:{top:{name:"青衫"}}};
 it("两人衣柜分别校验",()=>{
   expect(pairBlock("footjob",{worn:{shoes:{name:"绣鞋"}}},ready)).toMatch(/鞋/);
   expect(pairBlock("cowgirl",ready,{worn:{bottom:{name:"长裤"}}})).toMatch(/男方/);
   expect(pairBlock("cowgirl",{worn:{underwear:{name:"衬裤"}}},ready)).toMatch(/下装/);
   expect(pairBlock("footjob",ready,ready)).toBeNull();
   expect(pairBlock("handjob",ready,ready)).toBeNull();
 });
 it("仅持续段可续，已停和非自愿动作不可续",()=>{
   for(const s of ["approach","hold","withdraw","recover","done","idle"])expect(nextSegment("vaginal",s)).toBe(false);
   for(const s of ["vaginal","anal","cowgirl","voluntary_sex","edge_stroke","footjob","handjob"])expect(nextSegment(s,"loop")).toBe(true);
   for(const s of ["rape","rape_anal",""])expect(pairMotion(s)).toBe("none");
 });
 it("银链不列入袜子落点，叠穿不泄露内层状态，单件清洗不影响外层",()=>{
   let a=wearItem(normalizeAttire({}),"hosiery",CLOUD_SET.hosiery,"bell");
   expect(landingOptions(a)[4].items).toEqual([]);
   expect(()=>recordTrace(a,"hosiery","bell",["甲","乙"],7)).toThrow();
   a.sockLayers=["silk","knit"].map(itemId=>({itemId,slot:"hosiery",state:"worn",name:itemId==="silk"?"白丝":"厚棉袜"}));
   for(const id of ["silk","knit"])a=recordTrace(a,"hosiery",id,["甲","乙"],7);
   expect(activeTraces(a)[0].visibility).toBe("隐蔽");
   expect(activeTraces(cleanTrace(a,"silk")).map(t=>t.itemId)).toEqual(["knit"]);
 });
 it("试穿袜子不改变原来半褪的下装",()=>{
   const a=normalizeAttire({worn:{bottom:{name:"长裙",state:"half"}}});
   const items=[...actualItems(a),{slot:"hosiery" as const,itemId:"sock",name:"黑丝"}];
   const b=outfit(a,items,items.map(w=>w.itemId));
   expect(b.worn.bottom?.state).toBe("half");expect(a.worn.hosiery).toBeUndefined();
 });
});
