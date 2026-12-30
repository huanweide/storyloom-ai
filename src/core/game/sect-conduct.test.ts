import {expect,it} from "vitest";
import {createSect,autonomousPlan,type SectWorld} from "./sect-life";
import {enforceRules} from "./sect-law";
import {parseExtensions,mergeExtensions} from "./session-extensions";
import {eventsOf} from "./world-memory";
import {shadowView,performShadow,type ShadowContext} from "./shadow-actions";
import {exchange,citizen} from "./caravan-exchange";

function start() {
 const here="回澜渡";
 const w:SectWorld={me:"路人甲",round:1,day:1,session:"office",ext:parseExtensions({places:{current:here,known:[here]},townBag:{面具:1},economy:{wallet:{amount:200,currency:"文"}}}),sheets:{},items:[]};
 const sect=createSect(w,autonomousPlan(w,"青石门",{creed:"严禁同门相残；不得盗窃；不得交易",base:here}));
 const [target,who,watcher]=sect.members.map(m=>m.name);
 w.me=who;
 w.round=3;
 for(const n of [who,target,watcher])Object.assign(w.sheets[n],{location:here,place:here,money:100,reportBreaches:true});
 const c:ShadowContext={...w,sessionId:w.session,sagaId:"book",place:here,present:[target,watcher],skill:2,luck:0};
 function act(op:string,die=20){performShadow(c,target,op,shadowView(c,target).token,()=>die,()=>1)}
 function cases(){
   w.ext=parseExtensions(JSON.parse(JSON.stringify(mergeExtensions({},c.ext))));
   const o=w.ext.orders![0];
   enforceRules(w,o);enforceRules(w,o);
   return o.society!.cases;
 }
 function buy(){
   const item={name:"赤铁矿",source:"矿山",price:20,quantity:2,owner:target,category:"material" as const,acquiredRound:1};
   c.items.push(item);
   w.sheets[target].role="行商";
   exchange({rev:0,areas:[]},c,{city:here,place:"集市"},citizen(c,target),citizen(c,who),item,24);
 }
 return {c,w,sect,who,target,watcher,act,cases,buy};
}
it("同一场行刺有两名同门指认，重读后只追究出手者一次",()=>{
 const {who,target,watcher,act,cases}=start();
 act("strike");
 const found=cases();
 expect(found).toHaveLength(1);
 expect(found[0].actor).toBe(who);
 expect([target,watcher]).toContain(found[0].witness);
});
it("蒙面静默接战后仍没有实名证词，旧案不能指向目击者或受害人",()=>{
 const {act,cases}=start();act("mask");act("strike");
 expect(cases()).toEqual([]);
});
it("仅旁观同门听出声音，受害人仍不知来者是谁",()=>{
 const {c,act,who,target,watcher,cases}=start();
 c.sheets[watcher].relationState={history:["旧交"]};
 act("mask");act("challenge");
 expect(JSON.stringify(eventsOf(c.ext.npcEvents,target))).not.toContain(who);
 expect(cases()).toMatchObject([{actor:who,witness:watcher}]);
});
it("只有失物记录，不能凭失单向门内举报",()=>{
 const {act,cases}=start();act("cash");expect(cases()).toEqual([]);
});
it("同门买卖的当事人才可能成为证人，蒙面交易不暴露实名",()=>{
 const open=start();open.buy();expect(open.cases()).toMatchObject([{actor:open.who,witness:open.target}]);
 const masked=start();masked.act("mask");masked.buy();
 expect(JSON.stringify(eventsOf(masked.c.ext.npcEvents,masked.target))).not.toContain(masked.who);
 expect(masked.cases()).toEqual([]);
});

