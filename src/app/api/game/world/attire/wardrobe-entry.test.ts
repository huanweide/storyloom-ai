import { beforeEach,expect,it,vi } from "vitest";
import { GET,POST } from "@/app/api/game/world/attire/route";
import { normalizeAttire, wearItem } from "@/core/game/attire";
import { setCraftWorn } from "@/core/game/workshop-gear";
import type { GameItem } from "@/core/game/types";

const store=vi.hoisted(()=>({sheets:{} as Record<string,any>,items:[] as GameItem[],ext:{} as any,model:vi.fn(),fail:false}));
vi.mock("@/core/llm/game-client",()=>({completeText:store.model}));
vi.mock("@/core/game/avatar-service",()=>({autoOutfitImageEnabled:async()=>false}));
vi.mock("@/core/game/garment-image",()=>({listGarmentImages:async()=>({})}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene:{present:["阿竹"]}})}));
vi.mock("@/lib/prisma",()=>{
  const saga=()=>({id:"book",playAsName:"阿竹",characterSheets:structuredClone(store.sheets)});
  const db={
    gameSession:{findUnique:async()=>({id:"play",currentRound:1,sagaId:"book",saga:saga(),extensions:store.ext,states:[{id:"round",items:structuredClone(store.items)}]}),
      update:async({data}:any)=>{store.ext=data.extensions}},
    gameState:{findFirst:async()=>({items:structuredClone(store.items)}),update:async({data}:any)=>{store.items=data.items}},
    gameSaga:{findUnique:async()=>saga(), update:async({data}:any)=>{if (store.fail) throw Error("模拟写卡失败");store.sheets=data.characterSheets}},
    $transaction:async(fn:any)=>{
      if (Array.isArray(fn)) return Promise.all(fn);
      const before=structuredClone({items:store.items,sheets:store.sheets,ext:store.ext});
      try{return await fn(db)}catch(e){Object.assign(store,before);throw e}
    },
  };
  return {prisma:db};
});

const url="http://localhost/api/game/world/attire?sessionId=play&with=阿竹";
const post=(action:string,more:Record<string,unknown>={})=>POST(new Request(url,{method:"POST",body:JSON.stringify({sessionId:"play",with:"阿竹",action,...more})}));
beforeEach(()=>{
  store.model.mockReset();
  store.fail=false; store.ext={};
  store.items=["wf:1","wf:2"].map((id,i)=>({name:"白狐裘",category:"clothing",owner:"阿竹",quantity:1,
    acquiredRound:1,source:"制衣坊",equipped:i===0,craft:{id,maker:"锦娘",slot:"outer",recipe:"coat",work:1,city:"临安",day:2,durability:100,history:[]}}));
  store.sheets={阿竹:{name:"阿竹",age:26,gender:"female",attire:wearItem(normalizeAttire({}),"outer","白狐裘","wf:1")}};
});

it("衣柜和图鉴区分同名实物与普通收藏，拒绝任意名字和编号",async()=>{
  const view=await (await GET(new Request(url))).json();
  expect(view.collection.items.find((i:any)=>i.name==="白狐裘")).toMatchObject({owned:false,worn:false});
  expect(view.wearable).toEqual([]);
  expect((await post("wear",{name:"白狐裘",slot:"outer",itemId:"wf:2"})).status).toBe(409);
  expect((await post("wear",{name:"天外飞衣",slot:"outer"})).status).toBe(409);
  expect(store.sheets.阿竹.attire.worn.outer.itemId).toBe("wf:1");
  expect(store.model).not.toHaveBeenCalled();
});
it("普通换装、穿搭存取、状态和旧套装共用实物装备位",async()=>{
  expect((await post("save_look",{preset:"登山"})).status).toBe(200);
  expect((await post("wear",{slot:"outer",name:"素色外袍"})).status).toBe(200);
  expect(store.items[0].equipped).toBe(false);
  expect(store.sheets.阿竹.wardrobeOwned||[]).not.toContain("白狐裘");
  expect((await post("use_look",{preset:"登山"})).status).toBe(200);
  expect(store.items.map(i=>i.equipped)).toEqual([true,false]);
  await post("state",{slot:"outer",state:"loose"});
  expect(store.items[0].equipped).toBe(false);
  await post("state",{slot:"outer",state:"worn"});
  expect(store.items[0].equipped).toBe(true);
  expect((await post("cloud_set")).status).toBe(200);
  expect(store.items[0].equipped).toBe(false);
  store.items[0].owner="陆青砚";
  const before=structuredClone(store.sheets);
  expect((await post("use_look",{preset:"登山"})).status).toBe(409);
  expect(store.sheets).toEqual(before);
  expect(store.items.every(i=>!i.equipped)).toBe(true);
  expect(store.model).not.toHaveBeenCalled();
});
it("换下工坊实物同步增加工坊版本，旧库存请求失效",async()=>{
  store.ext={workshops:{city:"临安",revision:4,shops:[],serial:2,skill:{}}};
  await post("remove",{slot:"outer"});
  expect(store.ext.workshops.revision).toBe(5);
  await post("save_look",{preset:"无衣物"});
  expect(store.ext.workshops.revision).toBe(5);
});
it("并发两次脱下只有一次生效",async()=>{
  const calls=await Promise.all([post("remove",{slot:"outer"}),post("remove",{slot:"outer"})]);
  expect(calls.map(r=>r.status).sort()).toEqual([200,409]);
  expect(store.items.length).toBe(2);
  expect(store.items[0].equipped).toBe(false);
});
it("模拟写卡失败，行囊同一事务回滚",async()=>{
  store.fail=true;
  await expect(post("remove",{slot:"outer"})).rejects.toThrow("模拟写卡失败");
  expect(store.items[0].equipped).toBe(true);
  expect(store.sheets.阿竹.attire.worn.outer.itemId).toBe("wf:1");
});
it("衣柜收起后，保留物品编号的旧件可以重新装备",async()=>{
  await post("remove",{slot:"outer"});
  expect(store.sheets.阿竹.attire.offIds.outer).toBe("wf:1");
  expect(setCraftWorn(store.sheets.阿竹,store.items[0],true).attire.worn.outer.itemId).toBe("wf:1");
});

it("妆阁空行囊不能凭空添加器具，手输名字也不行",async()=>{
  const before=structuredClone(store.sheets);
  for (const [action,payload] of [["insert",{name:"羊脂玉塞",where:"rear"}],["insert",{name:"口球",where:"mouth"}],["restraint",{restraint:"blindfold",on:true}],["restraint",{restraint:"collar",on:true}]] as const){
    expect((await post(action,payload)).status).toBe(409);
  }
  expect(store.sheets).toEqual(before);
});
it("只可选本人有余量的实物，占用后取下可再用，旧档取下不送道具",async()=>{
  store.items=["羊脂玉塞","丝绒眼罩","玄铁项圈","软皮口球","黑曜渐变拉珠","玉塞","按摩棒"].map((name,i)=>({
    name,category:"other",owner:i===2?"旁人":"阿竹",quantity:i===3?0:1,hidden:i===4,damaged:i===6,source:"坊市",acquiredRound:1,
  }));
  store.sheets.旁人={attire:{insertables:[{name:"玉塞",where:"rear",at:1}]}};
  const tools=async()=>((await (await GET(new Request(url))).json()).tools as {name:string}[]).map(t=>t.name).sort();
  expect(await tools()).toEqual(["羊脂玉塞","丝绒眼罩"].sort());
  expect((await post("restraint",{restraint:"collar",on:true})).status).toBe(409);
  expect((await post("insert",{name:"玉塞",where:"rear"})).status).toBe(409);
  expect((await post("insert",{name:"羊脂玉塞",where:"rear"})).status).toBe(200);
  expect(await tools()).toEqual(["丝绒眼罩"]);
  expect((await post("insert",{name:"羊脂玉塞",where:"front"})).status).toBe(409);
  expect((await post("restraint",{restraint:"blindfold",on:true})).status).toBe(200);
  expect(await tools()).toEqual([]);
  expect((await post("pullout",{name:"羊脂玉塞",where:"rear"})).status).toBe(200);
  expect(await tools()).toEqual(["羊脂玉塞"]);
  store.items=[];
  expect((await post("restraint",{restraint:"blindfold",on:false})).status).toBe(200);
  expect(await tools()).toEqual([]);
  expect(store.items).toHaveLength(0);
});


it("同一件器具并发使用只有一次通过，旧档取出不生成库存",async()=>{
  store.items=[{name:"羊脂玉塞",quantity:1,owner:"阿竹",source:"黑市",acquiredRound:1,category:"other"}];
  const replies=await Promise.all(["front","rear"].map(where=>post("insert",{where,name:"羊脂玉塞"})));
  expect(replies.map(r=>r.status).sort()).toEqual([200,409]);
  expect(store.sheets.阿竹.attire.insertables).toHaveLength(1);
  store.items=[];
  expect((await post("pullout",{name:"羊脂玉塞"})).status).toBe(200);
  expect(store.items).toEqual([]);
  expect((await post("insert",{name:"羊脂玉塞",where:"rear"})).status).toBe(409);
});
it("另一个佩戴入口也不能凭空使用眼罩",async()=>{
  const {POST:fullbody}=await import("../fullbody/route");
  const response=await fullbody(new Request(url,{method:"POST",body:JSON.stringify({
    sessionId:"play",with:"阿竹",act:"bind-blindfold",
  })}));
  expect(response.status).toBe(409);
  expect((await response.json()).error).toContain("行囊");
  expect(store.sheets.阿竹.attire.restraints).toBeUndefined();
});
