import {it,expect} from "vitest";
import {begin,step,view,type Context} from "./battle-exchange";
import {dodgeChance,dodgeOutcome} from "./battle-dodge";
import {contactDuration,planContact,advancePose} from "./battle-choreography";
import {effectOf} from "./study-loadout";
const pair=(guard=false)=>{
 const c:Context={sagaId:"s",sessionId:"se",round:9,me:"青",ext:{places:{current:"渡口"}},items:[],sheets:{
 青:{speed:21,abilities:["凌波微步","穿云掌","一阳指",...(guard?["金钟罩"]:[])]},
 乙:{speed:21,abilities:["铁掌"],boonEffects:[{stat:"hp",amount:350}]}}};
 const b=begin(c,{left:["青"],right:["乙"],mode:"spar"});b.queue=["p0","p1"];return {c,b};
};
it("同速身法有明显优势但非必闪，准备与受压会改变窗口",()=>{
 const x={attackerSpeed:21,defenderSpeed:21,footwork:true};
 expect(dodgeChance(x)).toBeGreaterThan(dodgeChance({...x,footwork:false}));
 expect(dodgeChance(x)).toBeLessThan(1);
 expect(dodgeChance({...x,prepared:true})).toBeGreaterThan(dodgeChance(x));
 expect(dodgeChance({...x,ultimate:true})).toBeLessThan(dodgeChance(x));
 const outcomes=Array.from({length:1000},(_,i)=>dodgeOutcome({...x,roll:(i+.5)/1000}).kind);
 expect(outcomes.filter(x=>x==="evade").length).toBeCloseTo(1000*dodgeChance(x),0);
});
it("同一攻击的决定可复现，不能靠重复读取换结果",()=>{
 const {b,c}=pair();b.queue=["p1","p0"];const q=step(c,b,{kind:"advance",battleId:b.id,revision:0});
 const hit=()=>step(structuredClone(c),q,{kind:"respond",choice:"dodge",skill:"凌波微步",battleId:b.id,revision:q.revision}).rounds.at(-1)?.moves[0];
 const m=hit();expect(m?.effects?.dodgeChance).toBeGreaterThan(0);expect(m?.damage).toEqual(hit()?.damage);
});
it("金钟罩占护体栏，正常格挡有独立减伤，不许拿它当攻击",()=>{
 const {c,b}=pair(true);const v=view(c,b);
 expect(v.skills).not.toContain("金钟罩");expect(v.guardArts).toContain("金钟罩");
 expect(effectOf("金钟罩").guard).toBeGreaterThan(0);
 expect(()=>step(c,b,{kind:"attack",target:"p1",skill:"金钟罩",battleId:b.id,revision:0})).toThrow();
 const block=(armor:boolean)=>{const {c,b}=pair(armor);b.queue=["p1","p0"];
 const q=step(c,b,{kind:"advance",battleId:b.id,revision:0});return step(c,q,{kind:"respond",choice:"block",battleId:b.id,revision:1}).rounds.at(-1)!.moves[0]};
 const defended=block(true);expect(defended.damage!).toBeLessThan(block(false).damage!);expect(defended.effects?.feedback).toContain("金钟罩");
});
it("两次稳打自然攒足两势，重招打中或被挡都真实消耗",()=>{
 const {c,b}=pair();let p=b;
 c.sheets.青.ultimate={art:"一阳指"};
 for(let i=1;i<=2;i++){
 const beforeAttack=p.fighters[0].momentum||0;
 p=step(c,p,{battleId:p.id,revision:p.revision,kind:"attack",skill:"穿云掌",target:"p1",stance:"steady"});
 // 两次进攻之间成功格挡也会积势。每次稳打增加一势，上限两势。
 expect(p.fighters[0].momentum).toBe(Math.min(2,beforeAttack+1));
 p=step(c,p,{kind:"advance",battleId:p.id,revision:p.revision});p=step(c,p,{kind:"respond",choice:"block",battleId:p.id,revision:p.revision});
 }
 for(const guard of [false,true]){const q=structuredClone(p);q.fighters[1].guard=guard;
 const end=step(structuredClone(c),q,{kind:"attack",target:"p1",skill:"一阳指",stance:"heavy",battleId:q.id,revision:q.revision});
 expect(end.fighters[0].momentum).toBe(0);expect(end.rounds.at(-1)?.moves[0].ultimate).toBe(true);}
});
it("普攻与远攻提速，低刷新率不再每帧只能挪六像素，停顿与收势按次序完整",()=>{
 const move={actor:"青",target:"乙",move:"穿云掌",side:"left" as const,effect:"受击",text:"近身",damage:10};
 expect(contactDuration(move)).toBeLessThan(1050);
 expect(contactDuration({...move,move:"一阳指"})).toBeLessThan(contactDuration(move));
 const box=(y:number)=>({x:390,y,width:86,height:90,left:347,right:433,top:y-50,bottom:y+50});
 for(const m of [move,{...move,ultimate:true},{...move,effect:"破防"}]){
 const p=planContact({from:box(550),to:box(70),width:780,height:630,move:m,visual:"attack"});
 expect(p.poses.every((x,i,arr)=>!i||x.at>arr[i-1].at)).toBe(true);
 let t=0,n=0;while(t<p.poses.at(-1)!.at&&n<500){t=advancePose(p.poses,t,1000/60);n++}
 expect(n*1000/60).toBeLessThan(contactDuration(m)+180)}
});
