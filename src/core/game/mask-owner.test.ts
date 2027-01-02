import {describe,it,expect} from "vitest";
import {switchMaskOwner} from "./mask-owner";
import {changeMarketMask,wearingMarketMask} from "./market-mask";
describe("切换扮演者不共用黑市面具",()=>{
 it("甲有两张，乙没有，切回后完好",()=>{
  const sheets:any={甲:{},乙:{}};
  const ext:any={townBag:{面具:2,夜路图:1},justice:{masked:true},rainAuction:{masked:true},legacy:"保留"};
  switchMaskOwner(ext,sheets,"甲","乙",6);
  expect(ext.townBag).toEqual({夜路图:1});
  expect(ext.justice.masked).toBe(false);
  expect(ext.rainAuction.masked).toBe(false);
  expect(wearingMarketMask(ext,sheets,"乙","甲")).toBe(true);
  expect(()=>changeMarketMask(ext,sheets,"乙","乙","wear")).toThrow();
  switchMaskOwner(ext,sheets,"乙","甲",7);
  expect(ext.townBag).toEqual({夜路图:1,面具:2});
  expect(ext.legacy).toBe("保留");
  expect(ext.justice.masked).toBe(true);
  expect(sheets.甲.marketMask).toBeUndefined();
 });
 it("乙已有一张，甲戴的被击碎一张后仍各自记账",()=>{
  const sheets:any={甲:{},乙:{marketMask:{source:"黑市",paid:16,worn:false,round:1}}};
  const ext:any={townBag:{面具:2},justice:{masked:true}};
  switchMaskOwner(ext,sheets,"甲","乙",6);
  expect(ext.townBag.面具).toBe(1);
  expect(ext.justice.masked).toBe(false);
  changeMarketMask(ext,sheets,"乙","甲","break");
  switchMaskOwner(ext,sheets,"乙","甲",7);
  expect(ext.townBag.面具).toBe(1);
  expect(ext.justice.masked).toBe(false);
  expect(sheets.乙.marketMask?.worn).toBe(false);
 });
});
