import { buildUnifiedInventory } from "./unified-inventory";
import { expect, it } from "vitest";
import { deskOrder, deskFocusFor } from "./desk-projection";
import { currentOutfit, outfitIdentity, outfitBinding, recordOutfit } from "./current-outfit";

it("明示已脱下优先于旧的背包标记，不影响无穿戴数据的旧兵器",()=>{
  const items=[{name:"短衫",owner:"我",quantity:1,category:"clothing",equipped:true},{name:"铜剑",owner:"我",quantity:1,category:"equipment",equipped:true}];
  const rows=buildUnifiedInventory({owner:"我",items:items.map(i=>({...i,source:"",acquiredRound:1})),attire:{worn:{},off:{top:"短衫"}}});
  expect(rows.find(r=>r.name==="短衫")).toMatchObject({equipped:false,worn:false});
  expect(rows.find(r=>r.name==="铜剑")?.equipped).toBe(true);
});
it("好感降序，同分原顺序，去重且第九人也能排首位；重排不切走手选的人", () => {
  const names = ["我","甲","乙","乙","丙","丁","戊","己","庚","辛","壬","未详"];
  const people = Object.fromEntries(names.slice(0,-1).map(name => [name, { axes: { affection: name === "壬" ? 99 : 21 } }]));
  const sorted = deskOrder(names,"我",people);
  expect(sorted).toEqual(["壬","甲","乙","丙","丁","戊","己","庚","辛"]);
  expect(deskFocusFor(sorted,"乙")).toBe("乙");
  expect(deskFocusFor(sorted,"已离开")).toBe("壬");
  expect(deskFocusFor([],null)).toBe("");
  const roster={...people,新来:{saved:true,axes:{affection:90}}};
  expect(deskOrder(["甲","我"],"我",roster)).toEqual(["新来","甲"]);
});
it("绘制中换装再返回，衣装卡随衣物恢复，姿势变化不改归属",()=>{
  const person={name:"小雨",avatarVersion:2,attire:{worn:{top:{name:"短衫",state:"worn"}}}};
  const changed={...person,attire:{worn:{top:{name:"夹袄",state:"worn"}}}};
  const binding=outfitBinding(person.name,person,"");
  const shot={key:"aaaaaaaa",url:"/abc",look:"短衫",binding};
  const result=recordOutfit(changed,person.name,shot,"");
  const files=new Set([shot.key]);
  expect(result.latestOutfitShot).toBeUndefined();
  expect(currentOutfit("saga123",person.name,result,files,"")).toBeUndefined();
  const returned={...result,attire:{...person.attire,pose:"sit",marks:[{label:"灰尘"}]}};
  expect(currentOutfit("saga123",person.name,returned,files,"")?.key).toBe(shot.key);
  expect(currentOutfit("saga123",person.name,{...returned,avatarVersion:3},files,"")).toBeUndefined();
  expect(currentOutfit("saga123",person.name,{...returned,attire:{...returned.attire,worn:{top:{name:"短衫",state:"half"}}}},files,"")).toBeUndefined();
});

it("只取当下这套，换回旧衣取旧图，换头像/失图/别人的图不能串用", () => {
  const card = (name:string) => ({name:"小雨", avatarVersion:5, attire:{worn:{top:{slot:"top",name,state:"worn"}}}});
  const a = card("短衫"), b = card("青袍");
  const k = outfitIdentity("小雨",a,"","art").key;
  const latest = { key:k, url:"/旧图" };
  const pick=(s:object, files=[k], name="小雨") => currentOutfit("saga123",name,{...s, latestOutfitShot:latest},new Set(files),"");
  expect(pick(a)?.url).toBe("/api/game/world/attire/shot?sagaId=saga123&key="+k);
  expect(pick(b)).toBeUndefined();
  expect(pick({...a,avatarVersion:6})).toBeUndefined();
  expect(pick(a,[])).toBeUndefined();
  expect(pick(a,[k],"旁人")).toBeUndefined();
  const kb=outfitIdentity("小雨",b,"","real").key;
  expect(pick(b,[k,kb])?.key).toBe(kb);
  expect(pick(a,[k,kb])?.key).toBe(k);
});
