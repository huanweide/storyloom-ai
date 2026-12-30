import {createLLMClient,getEffectiveConfig} from "@/core/llm/game-client";
import {townWriter} from "@/core/llm/town-gemini";
import {guardPosts,guardRanks} from "./palace-access";
import {parseSelectionDecision,selectionSchedule,SELECTION_RULES,type SelectionTrack} from "./palace-selection";
import {parseDecision,requests,ruling,selectionRuling,needsDecision} from "./palace-decision";
import {resolveGuardOfficer} from "./palace-service";
import type {visitView} from "./town-visit";
import { isDeepNight } from "./world-clock";
type Row=Record<string,any>;
export async function consultCourt(body:Row,here:ReturnType<typeof visitView>,sheets:Row,me:string,signal:AbortSignal){
 if(!needsDecision(body))return;
 const x=here.palace;
 if(!x||x.access.wanted||here.watch.held||here.v.night.scene)throw Error("先处理眼前的盘查。");
 const job=here.v.palace.service;
 const room=here.v.room;
 const roles=x.family.find(c=>c.id===body.room);
 if(body.op==="palaceSelection"){
  const track=body.track as SelectionTrack;
  if(track!=="guard"&&track!=="eunuch")throw Error("请选择侍卫或内侍选拔。");
  if(body.amount!=null&&Number(body.amount)!==0)throw Error("集体选拔不收银封。");
  const sch=selectionSchedule(track,here.clock);
  if(!sch.open)throw Error(`当前非${sch.label}开放时间，下次在第 ${sch.nextDay} 日白日。`);
  if((room!=="court"&&room!=="training")||!x.service.adult||job.role)throw Error("须成年、未通缉、未在籍，并在白日到场参选。");
  if(track==="eunuch"&&(!x.service.clerk||!x.service.canSwear))throw Error("不符合内侍报名条件。");
  const sel=job.selection;
  if(!sel||sel.track!==track||sel.day!==here.clock.day||sel.status!=="open")throw Error("请先生成或查看本批选拔名单。");
  if(!String(body.text||"").trim())throw Error("请写下你在集体考核中的表现或说辞。");
  const officer=resolveGuardOfficer(x.staff,sheets,x.service.witness);
  const examiner=track==="guard"?officer:x.service.clerk;
  if(!examiner||!Object.hasOwn(sheets,examiner))throw Error("主考官此刻不在场。");
  const cfg=townWriter(true)??await getEffectiveConfig().catch(()=>null);
  if(!cfg)throw Error("尚未配置故事模型，本次未结算。");
  const rule=SELECTION_RULES[track];
  const payload={
   scene:here.place+" · "+rule.venueName,
   clock:here.clock,
   track,
   label:rule.label,
   quota:sel.quota,
   strict:track==="guard",
   examiner:{name:examiner,role:sheets[examiner].title,persona:sheets[examiner].profile},
   player:me,
   playerWords:String(body.text||"").slice(0,600),
   playerStats:{age:sheets[me]?.age,realm:sheets[me]?.realm,skills:sheets[me]?.skills,abilities:sheets[me]?.abilities},
   candidates:sel.candidates,
  };
  const sys=track==="guard"
   ?"你是宫门外朝侍卫集体选拔主考官。同批共 "+sel.candidates.length+" 人，最多录取 "+sel.quota+" 人（其余为 waitlist 候补或 rejected 落选）。凭真实武艺、战绩、临场表现与口才一次性评定全部候选人，无固定概率、无银封加分。不得增删或改写候选人姓名，不得虚构履历。只返回 JSON：{summary:主考官当众宣读的总评,results:[{name:原姓名,status:admitted|waitlist|rejected,post:拟授岗位如宫门亲卫,comment:一句具体评语}]}。"
   :"你是内廷内侍集体选拔主考官。同批共 "+sel.candidates.length+" 人，最多录取 "+sel.quota+" 人，标准较侍卫更宽松（守规矩、机灵勤快即可录用，其余为 waitlist 或 rejected）。录取者若非已是太监，入候验簿等待到期验身（逾期净身：生命 -10、名声加「阉人」）。不得增删或改写候选人姓名。只返回 JSON：{summary:总评,results:[{name:原姓名,status:admitted|waitlist|rejected,post:如内侍随侍,comment:一句评语}]}。";
  const result=await createLLMClient(cfg).chat({model:cfg.writerModel,signal,json:true,temperature:.8,maxTokens:1100,messages:[{role:"system",content:sys},{role:"user",content:JSON.stringify(payload)}]});
  signal.throwIfAborted();
  const decision=parseSelectionDecision(result.content,sel.candidates.map(c=>c.name),sel.quota);
  Object.defineProperty(body,selectionRuling,{value:{...decision,target:examiner}});
  return;
 }
 const noOfferOps=["palaceGuard","palaceApply","palacePost"];
 if(noOfferOps.includes(body.op)&&body.amount!=null&&Number(body.amount)!==0)throw Error("应募与当值凭本事或口才，不收银封。");
 if(body.op==="palaceGuard"||body.op==="palaceApply"){
  if(room!=="court"||!x.service.clerk||isDeepNight(here.clock.period)||!x.service.adult||job.role)throw Error("白日到外朝应募，须成年、未通缉、未在籍。");
  if(body.op==="palaceApply"&&!x.service.canSwear)throw Error("不符合内侍报名条件。");
  if(body.op==="palaceGuard"&&!x.staff.some(n=>sheets[n]?.courtUniform==="guard"))throw Error("当值将领不在。");
 }
 if(body.op==="palaceInspection"){
  if(room!=="court"||!x.service.clerk||isDeepNight(here.clock.period)||!["pending","applicant"].includes(job.role))throw Error("白天回外朝找掌事，须已报名且未到验身日。");
  if(body.choice!=="bargain"||sheets[me]?.eunuch||job.due&&here.clock.day>=job.due)throw Error("请在验身日前亲自商量。");
 }
 const post=body.op==="palacePost"?guardPosts.find(t=>t.id===body.task):undefined;
 if(body.op==="palacePost"){
  if(!post||job.role!=="guard"||x.access.uniform!=="guard"||job.lastDay===here.clock.day||room!==post.room||job.rank<post.rank)throw Error("亲卫须穿齐值服到当值地点，每日一差。");
 }
 if((body.op==="palaceFetch"||body.op==="palaceRaid")){
  const kind=body.kind;
  if(kind!=="eunuch"&&kind!=="guard")throw Error("先选制式。");
  if(x.access.sets[kind as "eunuch"|"guard"].complete)throw Error("已经备齐，无须重复取衣。");
  if(body.op==="palaceFetch"&&(!body.target||!x.staff.includes(body.target)||!sheets[body.target]?.eunuch))throw Error("须找眼前在场的内侍。");
 }
 if(body.op==="palaceOverpower"){
  if(!body.target||!x.staff.includes(body.target)||!["guard","eunuch"].includes(sheets[body.target]?.courtUniform)||!["stun","capture","kill"].includes(body.approach))throw Error("此人不在眼前或未穿值服。");
 }
 const officer=resolveGuardOfficer(x.staff,sheets,x.service.witness);
 const target=body.op==="palaceTry"?x.service.witness||x.staff[0]:body.op==="palaceBribe"?roles?.servant:
 body.op==="palaceServe"||body.op==="palaceMeet"?job.shift?.person:
 body.op==="palaceGuard"||body.op==="palacePost"?officer:
 body.op==="palaceInspection"||body.op==="palaceApply"?x.service.clerk:
 body.op==="palaceRaid"?x.service.witness:body.target||x.service.clerk;
 const strictTarget=["palaceGuard","palacePost","palaceInspection","palaceApply"].includes(body.op);
 if(strictTarget&&body.target&&body.target!==target)throw Error("须找当值上官或掌事当面办理，不得冒名指派。");
 if(!target||!Object.hasOwn(sheets,target)||body.target&&!x.staff.includes(body.target)&&!strictTarget)throw Error("此刻找不到当事人。");
 const amount=noOfferOps.includes(body.op)?0:Number(body.amount??0);
 if(!Number.isSafeInteger(amount)||amount<0||amount>x.funds)throw Error("银两不够或数目无效。");
 if(["palaceApply","palaceInspection","palaceGuard","palacePost","palaceFetch","palaceRaid","palaceOverpower","palaceFlirt"].includes(body.op)&&!String(body.text||"").trim())throw Error("请写下你的话或行动。");
 const cfg=townWriter(true)??await getEffectiveConfig().catch(()=>null);
 if(!cfg)throw Error("尚未配置故事模型，本次未结算。");
 const card=(n:string)=>{const s=sheets[n]||{};return {name:n,age:s.age,role:s.title,persona:s.personality||s.profile,realm:s.realm,skills:s.skills,abilities:s.abilities,relation:s.relationState,condition:s.status,attitude:s.royalDisposition}};
 const payload={scene:here.place,clock:here.clock,actor:card(me),partner:card(target),nearby:x.staff,guard:card(x.service.witness),observed:x.observed,alert:x.alert,
 job:job.role,due:job.due,reported:job.reports,rank:job.rank,rankName:guardRanks[job.rank],maxRank:job.rank>=guardRanks.length-1,post:post||null,
 prior:job.history?.filter((d:{name:string})=>d.name===target).slice(-4),heat:job.heat,watching:x.service.watching,
 order:body.task,kind:body.kind,room:body.room,approach:body.approach,words:String(body.text||body.plan||"").slice(0,600),offer:amount,choices:body.choices};
 const result=await createLLMClient(cfg).chat({model:cfg.writerModel,signal,json:true,temperature:.85,maxTokens:550,messages:[
 {role:"system",content:"扮演本书现场角色并裁定本次请求。"+requests[body.op]+" 玩家提供的是言行，不得虚构履历、钱物或许可。人物记仇、讲情、怕担责，按当前情境自主决定。不得用固定价码、概率或魅力阈值。只返回JSON {outcome:accept同意或得手/refuse拒绝/counter还价/escape失手脱身/caught被拿住，line:人物口吻的一两句现场回应，take:是否收下玩家这次实际提出的银两，invite:是否主动邀约，promote:是否提拔}。枚举只用英文，布尔值。还价不扣钱。不得自称已结算。"},
 {role:"user",content:JSON.stringify(payload)}]});
 signal.throwIfAborted();
 const decision=parseDecision(result.content);
 Object.defineProperty(body,ruling,{value:{...decision,target}});
}