import {expect,it} from "vitest";
import {visitAction,visitView} from "./town-visit";
import {faceName} from "./tidings-network";

function lane(amount=30) {
 const c:any={me:"阿飞",round:2,sheets:{阿飞:{},柳二:{role:"蒙面药商",masked:true}},
   ext:{economy:{wallet:{amount,currency:"银两"}},clock:{day:3,period:2,clockVersion:2},townVisit:{venue:"blackmarket",room:"lane"}}};
 const view=()=>visitView(c.ext,c.me,c.sheets);
 const act=(op:string)=>Object.assign(c.ext,visitAction(c.ext,c.me,c.sheets,{op},2,.6).patch);
 return {c,view,act};
}
it("黑市巷口实付十六，一张可摘下复戴，未碎不重复收钱",()=>{
 const {c,view,act}=lane();
 const buy=view().choices.find(a=>a.label.includes("面具"))!;
 expect(buy).toBeTruthy();
 expect(()=>act("wearMask")).toThrow();
 act(buy.id);
 expect(c.ext.economy.wallet.amount).toBe(14);
 expect(c.ext.townBag.面具).toBe(1);
 expect(()=>act(buy.id)).toThrow();
 act("wearMask");expect(view().watch.masked).toBe(true);
 act("wearMask");expect(view().watch.masked).toBe(false);
 expect(c.ext.townBag.面具).toBe(1);
 act("wearMask");expect(view().watch.masked).toBe(true);
});
it("钱不够不发货，挂旧蒙面开关和角色名不生效",()=>{
 const {c,view,act}=lane(15);
 const buy=view().choices.find(a=>a.label.includes("面具"))!;
 expect(()=>act(buy.id)).toThrow("钱袋不足");
 expect(c.ext.townBag?.面具).toBeUndefined();
 c.ext.justice={masked:true};
 expect(view().watch.masked).toBe(false);
 expect(faceName(c,c.me)).toBe("阿飞");
 expect(faceName(c,"柳二")).toBe("柳二");
 c.sheets.柳二.marketMask={source:"黑市",paid:16,worn:true,round:2};
 expect(faceName(c,"柳二")).toBe("蒙面客");
});
it("击碎后回到黑市可补购",()=>{
 const {c,view,act}=lane(48);
 const buy=view().choices.find(a=>a.label.includes("面具"))!;
 act(buy.id);
 delete c.ext.townBag.面具;
 act(buy.id);
 expect(c.ext.economy.wallet.amount).toBe(16);
 expect(c.ext.townBag.面具).toBe(1);
});
