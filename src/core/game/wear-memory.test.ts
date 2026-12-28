import {it,expect} from "vitest";
import {defaultAttire,normalizeAttire,removeSlot,wearItem,buildAttireContext} from "./attire";
import {landingOptions,recordTrace,cleanTrace,activeTraces,actualItems,washFromText} from "./wear-memory";
it("只列五项，未穿不可选，不能从衣柜指定",()=>{
 const a=normalizeAttire({worn:{}});
 const options=landingOptions(a);
 expect(options.map(x=>x.label)).toEqual(["内射","颜射","射身上","射鞋里","射袜子里"]);
 expect(options.filter(x=>x.reason)).toHaveLength(2);
 expect(()=>recordTrace(a,"shoes","伪造",["甲","乙"],2)).toThrow();
});
it("同款换穿、脱下、读档、再穿及清洗保留事件",()=>{
 let a=wearItem(defaultAttire(),"shoes","绣鞋","a");
 a=recordTrace(a,"shoes","a",["甲","乙"],2);
 a=wearItem(removeSlot(a,"shoes"),"shoes","绣鞋","b");
 expect(activeTraces(a)).toHaveLength(0);
 a=normalizeAttire(JSON.parse(JSON.stringify(removeSlot(a,"shoes"))));
 expect(actualItems(a,"shoes")).toHaveLength(0);
 a=wearItem(a,"shoes","绣鞋","a");
 expect(activeTraces(a)[0].itemId).toBe("a");
 expect(washFromText(a,"乙打算把鞋洗净。","乙")).toBe(a);
 expect(washFromText(a,"甲洗净了鞋。","乙")).toBe(a);
 expect(activeTraces(washFromText(a,"乙洗净了脚上的鞋。","乙"))).toHaveLength(0);
 a=cleanTrace(a,"a");
 expect(a.memory?.events[0].cleaned).toBe(true);
 expect(activeTraces(a)).toHaveLength(0);
});
it("袜子分层，正文分开记述事实、知情与外观",()=>{
 let a=wearItem(defaultAttire(),"hosiery","长袜","s1");
 a.sockLayers=[{slot:"hosiery",itemId:"s2",name:"短袜",state:"worn"}];
 a=recordTrace(a,"hosiery","s2",["甲","乙"],3);
 expect(landingOptions(a)[4].items).toHaveLength(2);
 const text=buildAttireContext({present:[{name:"乙",attire:normalizeAttire(a)}]});
 expect(text).toContain("短袜");expect(text).toContain("怀疑");expect(text).toContain("甲、乙");
 expect(activeTraces(cleanTrace(a,"s1"))).toHaveLength(1);
});
