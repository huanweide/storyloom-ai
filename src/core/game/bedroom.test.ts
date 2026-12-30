import {it,expect} from "vitest";
import {bedroomCommand} from "./bedroom";
import {mergeExtensions,parseExtensions} from "./session-extensions";
const make=()=>({
 player:"甲",name:"乙",room:"东厢",round:4,ext:parseExtensions({}),sheets:{乙:{age:24,gender:"女",attire:{worn:{top:{slot:"top",name:"青衫",state:"worn"}}},revealed:{inventory:[{name:"旧簪"}]}}},
 items:[{name:"竹笛",owner:"乙",quantity:2,category:"other",source:"自备",acquiredRound:0}],
});
it("同名换人后，旧寝房页面不能操作新角色的物品",()=>{
 const state=make();
 const first=bedroomCommand(state,{op:"open"});
 const next={...state,sheets:{乙:{...state.sheets.乙,characterId:"other"}}};
 expect(()=>bedroomCommand(next,{op:"search",revision:0,id:"old",actorId:first.result.id})).toThrow("人物已变更");
});
it("同一物只转移一次，失物在醒后才进入本人记忆",()=>{
 const state=make();
 const action={op:"clothes",slot:"top",item:"青衫",id:"first",revision:0,awake:false};
 const got=bedroomCommand(state,action);
 expect(got.items.find(x=>x.owner==="甲")?.name).toBe("青衫");
 expect(got.sheets.乙.attire.worn.top).toBeUndefined();
 expect(got.ext.npcEvents?.some(x=>x.knownBy?.includes("乙"))).toBeFalsy();
 const copy={...state,...got,ext:parseExtensions(mergeExtensions({},got.ext))};
 expect(bedroomCommand(copy,action).items).toEqual(got.items);
 expect(()=>bedroomCommand(copy,{...action,id:"second"})).toThrow();
 const awake=bedroomCommand(copy,{op:"wake",id:"waking"});
 expect(awake.ext.npcEvents?.filter(x=>x.knownBy?.includes("乙")&&x.line.includes("青衫"))).toHaveLength(1);
});
it("只从实物扣数量，错误物主、旧记忆、伪造物名不能生成物品",()=>{
 const state=make();
 expect(()=>bedroomCommand(state,{op:"clothes",slot:"top",item:"错",id:"bad",revision:0})).toThrow();
 const got=bedroomCommand(state,{op:"search",revision:0,id:"try"},()=>0);
 expect(got.items.map(x=>[x.name,x.quantity,x.owner])).toEqual([["竹笛",1,"乙"],["竹笛",1,"甲"]]);
 expect(got.result.searches).toBe(1);
 expect(()=>bedroomCommand({...state,...got},{op:"search",revision:0,id:"stale"})).toThrow();
});
it("工作坊实物保留唯一编号，临时内衣不可领取",()=>{
 const state=make();
 const shirt={...state.items[0],quantity:1,category:"clothing",name:"青衫",equipped:true,craft:{id:"wf:1",slot:"top"}};
 Object.assign(state.sheets.乙.attire.worn.top,{itemId:"wf:1"});
 const got=bedroomCommand({...state,items:[shirt as any]},{op:"clothes",slot:"top",item:"青衫",id:"craft",revision:0});
 expect(got.items).toHaveLength(1);
 expect(got.items[0]).toMatchObject({owner:"甲",equipped:false,craft:{id:"wf:1"}});
 expect(()=>bedroomCommand(state,{op:"clothes",slot:"underwear",item:"素底裤",id:"fake",revision:0})).toThrow();
});
