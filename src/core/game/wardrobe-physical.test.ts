import { describe, expect, it } from "vitest";
import { normalizeAttire, wearItem, removeSlot } from "./attire";
import { actualItems } from "./wear-memory";
import { everydayAttire, regularBag, regularWear, physicalCatalog, updateLook, garmentMatch } from "./wardrobe-physical";
import type { GameItem } from "./types";

const coat = (id:string,owner="阿竹",name="白狐裘") => ({
  name,owner,quantity:1,category:"clothing",source:"裁衣",acquiredRound:1,
  craft:{id,slot:"outer",maker:"锦娘",city:"青州",recipe:"披风",day:1,durability:99,history:[],work:3}
} satisfies GameItem);
const a=wearItem(normalizeAttire({}),"outer","白狐裘","wf:1");
const wearer={name:"阿竹",gender:"female",attire:a};
const bag=[coat("wf:1"),coat("wf:2"),coat("wf:3","别人")];
const catalog=(items:GameItem[])=>physicalCatalog(a,wearer,wearer,items,"阿竹","阿竹");

describe("衣装与双坊实物",()=>{
  it("同名工坊货只按当前持有人及编号入柜，收藏不冒出第三件",()=>{
    expect(catalog(bag).filter(w=>w.name==="白狐裘").map(w=>w.itemId)).toEqual(["wf:1","wf:2"]);
    expect(catalog([coat("wf:1","别人")]).some(w=>w.itemId==="wf:1")).toBe(false);
    expect(regularBag([...bag,{...coat("wf:0","别人"),craft:undefined}],"阿竹")).toEqual([]);
  });
  it("普通图鉴不会收下工坊穿着或脱下的同名衣物",()=>{
    expect(everydayAttire(a).worn.outer).toBeUndefined();
    expect(everydayAttire(removeSlot(a,"outer")).off.outer).toBeUndefined();
    expect(a.worn.outer?.itemId).toBe("wf:1");
  });
  it("不能通过普通穿衣接口命名一件未获得的实物",()=>{
    expect(()=>regularWear(a,"outer","白狐裘",wearer,wearer,bag,"阿竹")).toThrow();
    expect(()=>regularWear(a,"outer","从天而降",wearer,wearer,bag,"阿竹")).toThrow();
    expect(()=>regularWear(a,"held","素色外袍",wearer,wearer,bag,"阿竹")).toThrow();
    const own={...wearer,wardrobeOwned:["白狐裘"]};
    const next=regularWear(a,"outer","白狐裘",own,own,bag,"阿竹");
    expect(next.worn.outer?.itemId).not.toBe("wf:1");
    expect(next.worn.outer?.name).toBe("白狐裘");
  });
  it("成套恢复严格核对每件实物，售出、破损、消失不会偷换同名件",()=>{
    const saved=updateLook(a,catalog(bag),"save_look","冬装");
    const changed=removeSlot(saved,"outer");
    expect(saved.presets?.[0].ids).toEqual(["wf:1"]);
    const restore=(rows:GameItem[])=>updateLook(changed,catalog(rows),"use_look","冬装");
    expect(restore(bag).worn.outer?.itemId).toBe("wf:1");
    expect(()=>restore([coat("wf:2")])).toThrow();
    expect(()=>restore([{...coat("wf:1"),damaged:true}])).toThrow();
    expect(()=>restore([{...coat("wf:1"),quantity:0}])).toThrow();
    expect(()=>restore([{...coat("wf:1"),hidden:true}])).toThrow();
    expect(changed.worn.outer).toBeUndefined();
    expect(updateLook(saved,catalog(bag),"forget_look","冬装").presets).toHaveLength(0);
  });
  it("旧衣物可混搭，保留普通件和旧档状态，拒绝空穿搭",()=>{
    const state=wearItem(a,"top","水色小袄");
    const c=physicalCatalog(state,wearer,wearer,bag,"阿竹","阿竹");
    const saved=updateLook(state,c,"save_look","青衣");
    expect(actualItems(updateLook(saved,c,"use_look","青衣"))).toEqual(actualItems(state));
    expect(()=>updateLook(normalizeAttire({}),[],"save_look","空")).toThrow();
    expect(()=>updateLook(saved,c,"use_look","空")).toThrow();
    expect(()=>updateLook(saved,c,"save_look","青衣")).toThrow();
  });
  it("未进过旧图鉴的衣物也能在换掉后重新穿回，收存方案不会丢失旧档",()=>{
    const a=normalizeAttire({worn:{outer:{name:"祖传蓑衣",state:"worn"}}});
    const local=(state:typeof a)=>physicalCatalog(state,wearer,wearer,bag,"阿竹","阿竹");
    const saved=updateLook(a,local(a),"save_look","雨天");
    const swapped=wearItem(saved,"outer","白狐裘","wf:2");
    expect(updateLook(swapped,local(swapped),"use_look","雨天").worn.outer?.name).toBe("祖传蓑衣");
    expect(a.pieces).toBeUndefined();
  });
  it("工坊装备松开时不加成，穿回搭配会整理好",()=>{
    const saved=updateLook(a,catalog(bag),"save_look","冬装");
    const loose=normalizeAttire({...saved,worn:{outer:{...saved.worn.outer,state:"loose"}}});
    expect(updateLook(loose,catalog(bag),"use_look","冬装").worn.outer?.state).toBe("worn");
    expect(loose.worn.outer?.state).toBe("loose");
  });
  it("名字、产地、匠人、部位和实物编号可组合搜索",()=>{
    expect(garmentMatch("青州  wf:1 锦娘",["青州","锦娘","白狐裘","WF:1"])).toBe(true);
    expect(garmentMatch("青州 上衫",["青州","锦娘","外袍"])).toBe(false);
  });
});
