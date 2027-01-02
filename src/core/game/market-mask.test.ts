import {changeMarketMask,hasMarketMask,wearingMarketMask} from "./market-mask";
import {describe,it,expect} from "vitest";
import {parseExtensions,serializeExtensions} from "./session-extensions";
describe("蒙面须有实物",()=>{
 it("两张面具只扣在戴那张，备用品不自动佩戴，不能空手戴或重复击碎",()=>{
   const ext:any={townBag:{面具:2},rainAuction:{masked:true}};
   const change=(op:"wear"|"remove"|"break")=>changeMarketMask(ext,{},"甲","甲",op);
   change("wear");change("remove");
   expect(ext.townBag.面具).toBe(2);
   expect(ext.rainAuction.masked).toBe(false);
   change("wear");change("break");
   expect(ext.townBag.面具).toBe(1);
   expect(ext.justice.masked).toBe(false);
   expect(()=>change("break")).toThrow();
   change("wear");change("break");
   expect(hasMarketMask(ext,{},"甲","甲")).toBe(false);
   expect(()=>change("wear")).toThrow("黑市");
 });
 it("不共用玩家面具，旧角色标记不能生成面具",()=>{
   const ext={townBag:{面具:1}},s:any={乙:{masked:true}};
   expect(hasMarketMask(ext,s,"甲","乙")).toBe(false);
   s.乙.marketMask={source:"黑市",paid:16,round:2,worn:true};
   expect(wearingMarketMask(ext,s,"甲","乙")).toBe(true);
   changeMarketMask(ext,s,"甲","乙","remove");
   expect(wearingMarketMask(ext,s,"甲","乙")).toBe(false);
   changeMarketMask(ext,s,"甲","乙","wear");
   changeMarketMask(ext,s,"甲","乙","break");
   expect(s.乙.marketMask).toBeUndefined();
   expect(ext.townBag.面具).toBe(1);
 });
 it("只清当前无物蒙面，保留过去身份未明的案件",()=>{
   const raw={justice:{masked:true,cases:[{id:"past",crime:"assault",maskedAtCrime:true,identityConfirmed:false}]}};
   const ext=parseExtensions(raw);
   expect(ext.justice?.masked).toBe(false);
   expect(ext.justice?.cases[0]?.maskedAtCrime).toBe(true);
   expect(serializeExtensions({...ext,justice:{...ext.justice!,masked:true}}).justice?.masked).toBe(false);
   expect(parseExtensions({...raw,townBag:{面具:1}}).justice?.masked).toBe(true);
 });
});
