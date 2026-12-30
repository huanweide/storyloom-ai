import {expect,it,vi} from "vitest";
import {applyFrontendItemChanges} from "./reconcile";
import {applyItemChanges} from "./game-engine";
import type {GameItem} from "./types";
vi.mock("@/lib/prisma",()=>({prisma:{}}));
const ore=(id:string,owner="陆遥"):GameItem=>({tradeLot:id,owner,quantity:1,name:"赤铁矿",price:20,source:"锻造坊",category:"material",acquiredRound:1});
for(const apply of [applyFrontendItemChanges,applyItemChanges]){
 it("单份转手不能与新主人同名物合并或丢失原价",()=>{
  const old=[ore("lot:1"),ore("lot:2","周掌柜")];
  const next=apply(old,[{operation:"transfer",name:"赤铁矿",fromOwner:"陆遥",owner:"周掌柜"}],5);
  expect(next).toHaveLength(2);
  expect(next.find(i=>i.tradeLot==="lot:1")).toMatchObject({owner:"周掌柜",from:"陆遥",price:20,quantity:1});
  expect(old[0].owner).toBe("陆遥");
 });
 it("同主多笔消耗必须足额，不能误扣他人、吞掉半笔或倒增",()=>{
  const old=[ore("lot:1"),ore("lot:2"),ore("lot:3","顾师傅")];
  const use=(quantity:number)=>apply(old,[{operation:"consume",name:"赤铁矿",owner:"陆遥",quantity}],4);
  expect(use(2)).toEqual(old.slice(2));
  for(const n of [3,-1,0,0.5])expect(use(n)).toEqual(old);
 });
 it("正常获得新货不修改已编号的单件",()=>{
  const old=[ore("lot:1")];
  const next=apply(old,[{operation:"gain",name:"赤铁矿",owner:"陆遥",quantity:2}],5);
  expect(next[0]).toEqual(old[0]);
  expect(next[1].quantity).toBe(2);
 });
}
