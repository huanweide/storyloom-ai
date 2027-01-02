import {describe,it,expect} from "vitest";
import {bodyState,bodyPrompt,bodyActionBlock,visibleBodyPrompt,visibleOutfit} from "./body-state";
import {applyFullbody} from "./fullbody";
import {ATTIRE_POSES,ATTIRE_RESTRAINTS,attireContextLine,normalizeAttire} from "./attire";
const wear=(...restraints:string[])=>({attire:{pose:"stand",restraints}});
const denied=(sheet:unknown,actionText:string,actionType="custom")=>bodyActionBlock(sheet,{actionText,actionType});
describe("可执行的此刻状态",()=>{
 it("悬挂优先于旧立姿，不凭空封嘴；过轮和请求救援仍可用",()=>{
   const x=wear("suspension");
   expect(denied(x,"我走向门口")).toContain("悬");
   expect(denied(x,"大声求救")).toBeNull();
   expect(denied(x,"空过","pass")).toBeNull();
   expect(bodyPrompt(x,"甲")).toContain("双脚离地");
   expect(bodyPrompt(x,"甲")).not.toContain("站好");
 });
 it("复合限制叠加，移除一件不解除其它限制",()=>{
   const x=wear("wrist","blindfold","gag");
   for(const text of ["拔剑","我告诉他密码","看清门上的字","选项：仔细观察四周"])expect(denied(x,text),text).toBeTruthy();
   for(const text of ["侧耳听脚步声","我没有说话，轻轻摇头","我等人来解开绳子","挣扎求救"])expect(denied(x,text),text).toBeNull();
   expect(denied(wear("blindfold"),"摸索着取下眼罩")).toBeNull();
   expect(denied(wear("wrist","gag"),"我点头，随后说出姓名")).toBeTruthy();
   expect(denied(wear("collar"),"向前走")).toBeNull();
 });
 it("昏迷包括多份旧档，不能靠空过携带扣物或移动操作",()=>{
   for(const sheet of [{trainingState:{fainted:true}},{unconscious:true},{status:{injury:"重伤昏迷"}},{status:{unconscious:true}}]){
     expect(denied(sheet,"点头")).toBeTruthy();
     expect(denied(sheet,"等待救援")).toBeNull();
     expect(bodyActionBlock(sheet,{actionType:"pass",travelTo:"西城"})).toBeTruthy();
     expect(bodyActionBlock(sheet,{actionType:"rest",worldOp:{kind:"use"}})).toBeTruthy();
   }
 });
 it("按毒性与明确症状限制，既往史和解毒不生效",()=>{
   expect(denied({status:{poisoned:true}},"全力冲刺")).toBeTruthy();
   expect(denied({status:{poisoned:true}},"服用解药")).toBeNull();
   expect(denied({statusList:["中毒","失声"]},"询问他")).toBeTruthy();
   for(const note of ["没有中毒","毒已解","担心中毒","曾经中毒，已经痊愈","他人中毒"]){
     expect(bodyState({status:{note}}).poisoned,note).toBe(false);
   }
 });
 it("禁锢、悬吊与束手不放过明显的动作，也不误拦求援",()=>{
   const x=wear("suspension");
   for(const words of ["我去市集","跑去山门","我往前迈出两步","直接飞往桥头"])expect(denied(x,words),words).toBeTruthy();
   for(const words of ["我试着解开双手的绳索","我活动手指试图挣脱","我请他伸手帮我拿起药瓶"])expect(denied(wear("wrist"),words),words).toBeNull();
   for(const words of ["我说你好","我跟他聊天","向守卫呼救","向他道谢"])expect(denied(wear("gag"),words),words).toBeTruthy();
   expect(denied(wear("blindfold"),"我看一下告示")).toBeTruthy();
   expect(denied(wear("blindfold"),"听听他怎么说")).toBeNull();
   expect(denied({status:{immobilized:true}},"我扭头示意")).toBeTruthy();
 });
 it("旧伤和中毒状态按现状读，明确否定和已经康复不锁人物",()=>{
   expect(bodyState({status:{poison:"鹤顶红"}}).poisoned).toBe(true);
   for(const note of ["已经苏醒，先前一度昏迷","昏迷已醒","不再被禁锢","从昏迷中醒来","毒性已消","昏迷已解除"]){
     const body=bodyState({status:{note}});
     expect(body.tags,note).toHaveLength(0);
   }
 });
 it("手脚、发声与观察的同义动作不应绕过限制",()=>{
   expect(denied(wear("suspension"),"我双脚着地，拔腿狂奔")).toBeTruthy();
   expect(denied(wear("blindfold"),"读出纸上的字")).toBeTruthy();
   expect(denied(wear("gag"),"我对他说你好")).toBeTruthy();
   expect(denied({status:{poisoned:true}},"我跑到山顶")).toBeTruthy();
   expect(denied(wear("wrist","ankle"),"我一跃而起")).toBeTruthy();
 });
 it("旧面板写的四个别名和新名混用也不丢不重",()=>{
   const a=normalizeAttire(wear("cuffs","ankles","suspend","gagRing","gag").attire);
   expect(a.restraints).toEqual(["wrist","ankle","suspension","gag"]);
   expect(bodyState({attire:a})).toMatchObject({hands:false,mobility:"fixed",speech:"muffled"});
 });
 it("否定和康复不能导致昏迷",()=>{
   for(const note of ["未失去意识","未晕厥","没有昏倒","已从昏迷中苏醒"])expect(bodyState({status:{note}}).unconscious,note).toBe(false);
 });
 it("悬吊和贴地姿势互斥，姿势面板不能直接改站立",()=>{
   const x={attire:{pose:"prostrate",restraints:["suspension"]}};
   expect(visibleBodyPrompt(x,"甲")).not.toContain("跪伏");
   expect(attireContextLine("甲",normalizeAttire(x.attire))).not.toContain("跪伏");
   expect(applyFullbody(normalizeAttire(x.attire),"pose-stand").ok).toBe(false);
 });
 it("姿势和十种约束都有物理含义；禁锢不等同关在牢里",()=>{
   for(const pose of ATTIRE_POSES.slice(1))expect(bodyPrompt({attire:{pose}},"甲")).toBeTruthy();
   for(const r of ATTIRE_RESTRAINTS)expect(bodyPrompt(wear(r),"甲")).toBeTruthy();
   expect(denied({status:{immobilized:true}},"起身")).toBeTruthy();
   expect(denied({relationState:{imprisoned:true}},"坐下休息")).toBeNull();
   expect(denied({relationState:{imprisoned:true}},"动身","explore")).toBeTruthy();
 });
 it("当面只展示可见衣物，不读取衣内、旧衣和身体私密记录",()=>{
   const view=visibleOutfit({attire:{worn:{outer:{name:"玄青外袍"},intimate:{name:"旧里衣"}},off:{shoes:"旧鞋"},
     insertables:[{name:"私物",where:"rear"}],marks:[{label:"隐蔽记号"}]}});
   expect(view.worn.outer?.name).toBe("玄青外袍");
   for(const word of ["旧里衣","旧鞋","私物","隐蔽记号"])expect(JSON.stringify(view)).not.toContain(word);
 });
 it("只提示看得见的异常，别人不会读出暗伤、药名或私密物品",()=>{
   expect(visibleBodyPrompt({status:{poison:"秘毒"},attire:{worn:{outer:{name:"长袍"}},insertables:[{where:"rear",name:"私物"}]}},"甲")).toBe("");
   const prompt=visibleBodyPrompt({...wear("blindfold"),status:{poison:"秘毒"}},"甲");
   expect(prompt).toContain("惊讶");expect(prompt).not.toContain("秘毒");
 });
});
