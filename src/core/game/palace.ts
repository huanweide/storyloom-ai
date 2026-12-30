import {arraign} from "./palace-law";
import {readDecision} from "./palace-decision";
import {courtAction,courtView,isCourtAction,onFeet} from "./palace-service";
import {claimedUniform,courtAccess,courtService} from "./palace-access";
import {hasWornUniform,uniformAttire,uniformNames} from "./palace-uniform";
import {hasHousehold,palaceMaids,royalDirectory,royalRoom,royalRooms,royalWings} from "./royal-house";
import {confined,prisonView,visitPrisoner} from "./justice-prison";
import {normalizeJustice,openCase,setCaseStatus} from "./justice";
import {palaceCheck,type PalaceApproach} from "./palace-check";
import {normalizeEconomy} from "./economy";
import {manuscriptCitation} from "./manuscript";
import {isDeepNight} from "./world-clock";

type Row=Record<string,any>;
type Clock={day:number;period:number};
export const palaceMainDoors=[
  {id:"court",name:"外朝",hint:"金吾卫分立丹墀两侧。东廊挂着通政司的木牌，西廊尽头有人验牒。"},
  {id:"archive",name:"通政司",hint:"案头一排探视牒，朱印旁压着诏狱今早送来的监簿。"},
  {id:"training",name:"练武场",hint:"青石演武坪宽阔空明，东侧连着卸甲歇宿的侍卫营房。"},
  {id:"garden",name:"内苑",hint:"水榭左右各有一条夹廊，檐下悬着巡夜用的铜铃。"},
  {id:"throne",name:"御前殿",hint:"漏刻滴答作响。御案上，几封写满朱批的折子还摊着。"},
  {id:"gaol",name:"诏狱",hint:"铁门旁悬着一本厚监簿，朱笔圈出的几页都牵涉人命。"},
 ];
// 门口只挂常设衙署。内廷的去处要先有本书宫籍，再按实际获准的房门列出。
export const palaceDoors=[...palaceMainDoors,{id:"teaNook",name:"茶房里间",hint:"门闩合上，外头的脚步声隔了一层。"},...royalWings,...royalRooms.map(({id,name,hint})=>({id,name,hint})),
];
export const palaceTitle=(room:string)=>palaceDoors.find(d=>d.id===room)?.name||"承明门";
const limit=(s:unknown,n:number)=>typeof s==="string"?s.trim().slice(0,n):"";
// 门状与探视缘由只核实字，宫禁不收私人诗稿。
const words=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const hasWords=(s:string)=>new Set(words(s)).size>=2;
const roles=[
  ["gate","沈执衡","金吾卫统领","男",41,"general","守过北关，肯听有凭据的话。最厌有人拿圣意压人。"],
  ["gate","陆闻霜","宫门校尉","女",28,"red-heroine","负责勘验门籍，每过一更便亲手换一次签。"],
  ["court","裴鹤年","殿前都督","男",36,"cold-swordsman","熟知朝仪，也记得每一个敢在阶下谏言的人。"],
  ["court","崔奉","内侍监掌事","男",47,"old-doctor","兼管内侍入籍和当差的花名册。若有人问起旧账，他就先把门掩上。"],
  ["archive","闻简","通政使","男",53,"old-doctor","接收各地案卷，给探视的人核押用印。"],
  ["garden","谢含章","御前侍读","女",27,"white-swordswoman","替天子查对宫内来往的腰牌，认得禁军各队的签押。"],
  ["throne","萧景曜","天子","男",44,"emperor","微服走过河堤，问起民情常要听一件确实的小事。"],
  ["throne","顾照夜","御前剑侍","男",29,"young-swordsman","立在御案三步之外。手不离剑，眼不离客。"],
  ["gaol","韩肃","典狱使","男",38,"assassin","认牒也认人，记得每一个走出诏狱的名字。"],
] as const;

// 仅补空缺。既有角色的姓名、死亡、去留及玩家改写均优先。
export function palaceCast(sheets:Row,me:string){
  const extra:Row=palaceMaids(sheets,me);
  for(const [station,base,role,gender,age,face,profile] of roles){
    if(Object.values(sheets).some(s=>s?.palaceSeat===base))continue;
    if(role==="天子"&&Object.values(sheets).some(s=>isSovereign(s)))continue;
    let name:string=base;
    for(let i=2;name===me||Object.hasOwn(sheets,name)||Object.hasOwn(extra,name);i++)name=base+"·"+i;
    extra[name]={name,age,gender,profile,role,title:role,background:profile,occupation:role,origin:"palace",
      ...(/卫|都督|剑侍|校尉/.test(role)?{attire:uniformAttire("guard",gender),courtUniform:"guard"}:{}),
      ...(base==="崔奉"?{eunuch:true,courtUniform:"eunuch",attire:uniformAttire("eunuch",gender)}:{}),
      palaceSeat:base,palaceStation:station,faction:"朝廷",isTownNpc:true,portrait:"/portraits/ancient/spare-"+face+".webp",
      ...(/卫|都督|剑侍|校尉|典狱/.test(role)?{realm:role==="御前剑侍"?"元婴":role==="宫门校尉"?"筑基":"金丹",weapon:"御制长刀"}:{}),
      skills:/卫|都督|剑侍|校尉|典狱/.test(role)?["御前剑术","金钟护体","踏雪无痕"]:["经义","辨伪"]};
  }
  return extra;
}
function isSovereign(s:Row){return [s?.title,s?.role,s?.occupation].some(x=>typeof x==="string"&&/^(在位)?(皇帝|女帝|天子|当今天子)$/.test(x.trim()))}
export function palaceState(raw:unknown){
  const o=(raw||{}) as Row;
  const list=(x:unknown):string[]=>Array.isArray(x)?[...new Set(x.filter(id=>palaceDoors.some(d=>d.id===id)))]:[];
  return {day:Math.max(0,Math.floor(Number(o.day)||0)),holder:limit(o.holder,80),allowed:list(o.allowed),grants:list(o.grants??o.allowed),service:courtService(o.service),warrant:limit(o.warrant,4096),covert:list(o.covert),
    observed:!!o.observed,vouched:!!o.vouched,alert:Math.max(0,Math.min(5,Math.trunc(Number(o.alert)||0))),
    ruling:limit(o.ruling,380),duty:["patrol","found","paid"].includes(o.duty)?String(o.duty):"",
    accompanied:limit(o.accompanied,40),
    checked:o.checked==="east"||o.checked==="west"?String(o.checked):"",
    statement:limit(o.statement,600),record:limit(o.record,350),edict:limit(o.edict,120),lastPlan:limit(o.lastPlan,600)};
}
export type Pass=ReturnType<typeof palaceState>;
export type Visit={last?:string;step:number;revision?:number;palace:Pass;venue:string;room:string;zone:string;night:Row};
export function refreshPalace(v:Visit,day:number,me?:string){
  const p=v.palace;
  const same=!me||!p.holder||p.holder===me;
  if(!same&&v.venue==="palace"){
    v.last="";
    v.night={...v.night,scene:null,access:""};
  }
  if(p.day!==day||!same) v.palace=palaceState({day,holder:me||p.holder,service:same?p.service:undefined,record:same?p.record:"",edict:same?p.edict:""});
  const service=v.palace.service;
  if(service.shift&&service.shift.day!==day)service.shift=null;
  const t=service.shift;
  if(t?.accord&&(v.venue!=="palace"||v.room!==t.accord.room)){
    t.ended.push(t.accord.name);t.accord=null;service.last="";
  }
  if(service.shift&&["served","alone"].includes(service.shift.phase)&&(v.venue!=="palace"||v.room!==service.shift.room))service.shift.phase="done";
  // 私室的准入只对本次停留有效，出门即销签。
  if(!royalRoom(v.room))v.palace.accompanied="";
  v.palace.grants=v.palace.grants.filter(r=>!royalRoom(r)||v.room===r);
  v.palace.covert=v.palace.covert.filter(r=>v.palace.grants.includes(r));
}
export function checkPalace(v:Visit,ext:Row,me:string,sheets:Row,items:readonly unknown[]){
  const p=v.palace;
  if(me)p.holder=me;
  const access=courtAccess(p,ext,me,sheets,items);
  if(v.venue==="palace"&&v.room&&!p.allowed.includes(v.room)){
    v.room=p.allowed.includes("court")?"court":"";
    v.zone="";p.accompanied="";
  }
  return access;
}
// 双坊和人物衣橱写入时同步销去失效签，不能靠重新戴帽复活刚离开的私室。
export function onPalaceWardrobe(ext:Row,me:string,sheets:Row,items:readonly unknown[]){
  if(ext.townVisit?.venue!=="palace")return;
  const old=ext.townVisit;
  const v={...old,palace:palaceState(old.palace),revision:(old.revision||0)+1};
  refreshPalace(v,ext.clock?.day||old.day||1,me);
  checkPalace(v,ext,me,sheets,items);
  if(old.room!==v.room){
    v.night={...old.night,scene:null,access:""};
    v.last=v.room?"衣装已换，你退出值守处，回到外朝。":"失去通行身份，你退回承明门外。";
  }
  return v;
}
export function departPalace(v:Visit){
  const p=v.palace;
  p.grants=p.warrant||p.covert.includes("court")?[]:p.grants.filter(r=>!p.covert.includes(r)&&!royalRoom(r));
  p.allowed=p.grants.slice();p.covert=[];p.accompanied="";
}
function grant(p:Pass,room:string,covert=false){
  for(const r of room==="court"?["court","archive"]:[room]){
    if(!p.grants.includes(r))p.grants.push(r);
    if(!p.allowed.includes(r)){
      p.allowed.push(r);if(covert)p.covert.push(r);
    }
    if(!covert)p.covert=p.covert.filter(id=>id!==r);
  }
}
function badge(ext:Row,items:readonly unknown[],me:string){
  return !!ext.commissions?.seals?.some((s:Row)=>s.owner===me&&s.forged===false&&!s.exposed&&
    /^(朝廷|皇室|皇城|金吾卫|禁军|内廷|通政司)$/.test(s.faction)&&
    items.some((x:any)=>x?.name===s.item&&x.owner===me&&x.quantity===1&&x.source===s.issuer+"所赠 · "+s.id));
}
function station(s:Row){return s.palaceStation||(isSovereign(s)?"throne":"")}
import { awayOnVisit } from "./cast-world";
function staffAt(room:string,sheets:Row,ext:Row,me:string,day:number){
  return Object.keys(sheets).filter(n=>n!==me&&!ext.deaths?.[n]&&onFeet(sheets[n])&&!ext.townVisit?.night?.sedated?.includes(n)&&!confined(ext.justice,n,day)&&
    !awayOnVisit(sheets[n],ext.clock) && station(sheets[n])===(room||"gate")&&!ext.partyMembers?.includes(n)&&(!sheets[n].townVenue||sheets[n].townVenue==="palace"));
}
export function palaceView(v:Visit,ext:Row,me:string,sheets:Row,clock:Clock,items:readonly unknown[]=[]){
  const access=checkPalace(v,ext,me,sheets,items);
  const p=v.palace;
  const staff=v.room==="training"
    ?Object.keys(sheets).filter(n=>n!==me&&!ext.deaths?.[n]&&onFeet(sheets[n])&&!ext.townVisit?.night?.sedated?.includes(n)&&!confined(ext.justice,n,clock.day)&&
      sheets[n]?.courtUniform==="guard"&&!ext.partyMembers?.includes(n)&&(!sheets[n].townVenue||sheets[n].townVenue==="palace"))
    :staffAt(v.room,sheets,ext,me,clock.day);
  const searchable=Object.keys(sheets).filter(n=>{
    const person=sheets[n];
    const located=typeof person?.searchAt==="string"?person.searchAt===v.room:station(person)===(v.room||"gate");
    return n!==me&&hasWornUniform(person)&&located&&
      (!person.townVenue||person.townVenue==="palace")&&!ext.partyMembers?.includes(n)&&
      (person.dead||person.status?.dead||person.fainted||person.status?.unconscious||person.imprisoned||person.trainingState?.fainted||ext.deaths?.[n]||ext.townVisit?.night?.sedated?.includes(n));
  });
  const hidden=p.covert.includes(v.room);
  const side=p.service.shift?.accord;
  if(v.room==="teaNook"&&side&&staffAt("harem",sheets,ext,me,clock.day).includes(side.name))staff.push(side.name);
  if(royalRoom(v.room)&&p.accompanied&&sheets[p.accompanied]?.servesRoom===v.room&&
    staffAt("harem",sheets,ext,me,clock.day).includes(p.accompanied))staff.push(p.accompanied);
  const law=v.room==="gaol"?normalizeJustice(ext.justice):null;
  const cells=law?prisonView(law,sheets,clock,undefined,"palace").cells.map(c=>({id:c.id,name:c.name,charge:c.charge,until:c.until,heard:c.heard,fed:c.fed,review:!!c.heldForReview,visits:c.visits})):[];
  const onDuty=Object.entries(ext.justice?.career?.seats||{}).some(([k,n])=>n===me&&["judge","commander","vice_judge"].includes(k));
  const sovereign=isSovereign(sheets[me]);
  const closing=isDeepNight(clock.period)&&v.step===2;
  const patrolHint=p.duty==="patrol"?(p.observed?(clock.day%2?"东":"西")+"廊交班稍迟，角门旁还挂着一盏灯。":"巡签上写着「查验两廊角门」。"):
    p.duty==="found"?"你袖里收着断成两截的铅封，须去御前复命。":"";
  const registered=hasHousehold(sheets);
  const family=royalDirectory(sheets,v.room,staff,n=>staffAt(sheets[n].palaceStation,sheets,ext,me,clock.day).includes(n));
  const witness=["court","throne",""].flatMap(room=>staffAt(room,sheets,ext,me,clock.day))
    .find(n=>/都督|校尉|剑侍|卫统领/.test(sheets[n].title||""))||"";
  const look=p.service.shift;
  const watching=!!look?.lookout&&sheets[look.maid]?.maidRoom===look.room&&staffAt("harem",sheets,ext,me,clock.day).includes(look.maid);
  const present=!ext.deaths?.[me]&&!ext.townVisit?.night?.sedated?.includes(me);
  const service=courtView(p,access,me,sheets,staff,clock,v.room,witness,watching,present);
  const awake=v.room==="training"&&isDeepNight(clock.period)
    ?staff.filter(n=>sheets[n]?.palaceSeat==="沈执衡"||n===witness)
    :staff.filter(n=>!royalRoom(v.room)||n===p.accompanied||service.inRoom&&service.companion===n);
  const funds=normalizeEconomy(ext.economy).wallet.amount;
  return {awake,searchable,access,service,funds,registered,family,staff,hidden,onDuty,sovereign,closing,allowed:p.allowed,cells,observed:p.observed,vouched:p.vouched,alert:p.alert,record:p.record,edict:p.edict,
    hint:hidden?"你藏在暗处。可以观察或撤离，公开办事前得先露面过关。":
      service.privateVisit?"西窗前只剩两个人。廊外的脚步渐渐远了。":
      service.invited?"西窗还留着一盏灯。可以留到入夜，也可以带上茶盘告退。":
      service.errand?service.companion+"已备好茶具，等你一起送去"+palaceTitle(p.service.shift!.room)+"。":
      v.room==="garden"&&access.servant?"内侍的班簿在后宫值房。每日一班，领签后找当值宫女备茶。":
      patrolHint||(!v.room?p.allowed.includes("court")?"宫门敞着，行人可直达外朝与通政司。":"宫门贴着你的海捕文书。守卫正逐个认人，禁中值服不许私售。":
      palaceDoors.find(d=>d.id===v.room)!.hint)};
}
export function palacePrompt(x:ReturnType<typeof palaceView>,p:Pass,target?:string){
  const personal=!!target&&target===x.service.companion;
  return ["值守所见："+x.access.title+"。"+(x.access.wanted?"本人通缉在案，立刻拘提。":"并无本人通缉，进外朝不盘问。"),"宫禁以这里的记录为准。不得将检定数值写入正文。今日准入："+(x.allowed.map(palaceTitle).join("、")||"仅宫门外")+"。"+(personal||!x.service.companion?x.hint:""),
    "不得凭口述发放凭信、放人、代写手稿或改判。未放行前写守卫的反应，不写已经过关。",
    personal&&x.service.prompt,
    p.duty&&"巡禁记录："+p.record,
    p.statement&&"来意",p.statement&&JSON.stringify(p.statement),p.lastPlan&&"上次尝试的原话（引文）"+JSON.stringify(p.lastPlan),!p.duty&&p.record,p.edict].filter(Boolean).join(" ");
}
export function palaceAct(v:Visit,ext:Row,me:string,sheets:Row,clock:Clock,body:Row,die:number,round:number,items:readonly unknown[],entry:{skill:number;luck:number}){
  if(v.venue!=="palace")throw Error("请先到皇城。");
  const x=palaceView(v,ext,me,sheets,clock,items),p=v.palace,here=v.room;
  p.holder=me;
  let msg="",cost=1;
  const patch:Row={};
  const line=limit(body.text,600);
  const clerk=x.staff[0];
  function requireOffice(room:string){
    if(here!==room||!clerk||x.hidden)throw Error("须在"+palaceTitle(room)+"当面办妥。");
  }
  // 最后一步不能签发当日失效的门籍或巡签。
  if(x.closing&&["palaceWrit","palaceDuty","palaceInspect","palaceSeal"].includes(body.op))
    throw Error("天明就要换簿，今日的印已封存。请明早再来。");
  if(isCourtAction(body.op))return courtAction({v,x,me,sheets,clock,body,die,round,items,ext});
  switch(body.op){
    case "palaceRoster":{
      if(here!=="court"||!x.allowed.includes("court")||x.hidden)throw Error("请先正大光明进入外朝。");
      if(!x.registered)throw Error("六宫名册还未拟定。");
      if(!x.access.inner&&!x.onDuty&&!x.sovereign&&!p.edict&&!p.allowed.includes("garden")){
        msg="宫籍已经誊好。内门只认当差名册、宫中差遣和核过的凭信。";cost=0;break
      }
      grant(p,"west");if(x.access.servant||x.sovereign||p.edict)grant(p,"harem");v.room="west";v.zone="";
      cost=0;msg="内侍领你穿过月洞门。西殿可投帖拜访宗室，沿着长廊再往北便是后宫的值房。";break;
    }
    case "palaceAudience":
    case "palaceBribe":{
      const card=x.family.find(c=>c.id===body.room&&c.wing===here);
      if(!card?.active||x.hidden||!p.allowed.includes(here))throw Error("须到本殿递帖，且主人在场。");
      if(x.closing)throw Error("宫中就要换更，明日再来。");
      if(body.op==="palaceBribe"){
        if(here!=="harem"||!card.servant)throw Error("本宫内侍不在值房。");
        if(!Number.isSafeInteger(body.amount)||body.amount<0||body.amount>x.funds)throw Error("请核对银两。");
        const d=readDecision(body);msg=d.line;
        if(d.outcome==="caught"){patch.justice=arraign(v,ext,me,round,clock.day,{crime:"palace_intrusion",witness:card.servant,line:msg});msg+=" "+v.last;break}
        if(d.outcome!=="accept")break;
        if(d.take)patch.__paid=body.amount;
      }else{
        if(here==="harem"&&!x.sovereign&&(!card.servant||isDeepNight(clock.period)))throw Error("此刻无人通报，请白日再来。");
        msg=(card.servant||"内官")+"先行通报。你走进"+card.room+"，见到了"+card.name+"。";
      }
      p.accompanied=body.op==="palaceAudience"?card.servant:"";
      grant(p,card.id);v.room=card.id;v.zone="";p.record=msg;break;
    }
    case "palaceReveal":{
      if(!x.hidden||!royalRoom(here)||!clerk)throw Error("你并未藏身在这座寝殿。");
      p.covert=p.covert.filter(d=>d!==here);p.alert=Math.min(5,p.alert+1);
      msg="你从屏风后走出，"+clerk+"看见了你。宫门外还有人巡夜。";
      p.record=msg;break;
    }
    case "palaceObserve":{
      if(p.observed)throw Error("今日换防的时辰已记下。");
      p.observed=true;
      msg=clock.day%2?"西廊先交牌，东廊后点卯。东边的角门还未落锁。":"东廊先交牌，西廊后点卯。西边的角门还未落锁。";break;
    }
    case "palaceReport":{
      if(here!=="court")requireOffice("");
      if(x.access.wanted)throw Error("通缉在案，不能具名通报。");
      if(isDeepNight(clock.period))throw Error("夜间不收门状，天亮再来。");
      if(!hasWords(line))throw Error("请写明来意，至少两个不同的字。");
      if(ext.justice?.masked)throw Error("遮面不能署名通报。");
      if(p.vouched)throw Error("今日已递过门状。");
      p.statement=line;p.vouched=true;grant(p,"court");
      msg=clerk+"复述了「"+line.slice(0,40)+"」，在门籍上写下你的名字。今日可去外朝、通政司。";break;
    }
    case "palaceSeal":{
      if(here!=="court")requireOffice("");
      if(x.access.wanted)throw Error("通缉在案，旧凭信不能销案。");
      if(!x.sovereign&&!x.onDuty&&!p.edict&&!badge(ext,items,me))throw Error("未核到本人朝廷凭信或任职底册。");
      grant(p,"court");if(x.onDuty||x.sovereign)grant(p,"gaol");
      if(x.sovereign||p.edict){grant(p,"garden");grant(p,"throne")}
      msg=clerk+"查验放行。今日可往"+p.allowed.map(palaceTitle).join("、")+"。";break;
    }
    case "palaceWrit":{
      requireOffice("archive");
      if(p.allowed.includes("gaol"))throw Error("今日已经领过探视牒。");
      if(!prisonView(normalizeJustice(ext.justice),sheets,clock,undefined,"palace").cells.length)
        throw Error(clerk+"查过监簿，今日诏狱无人在押。");
      if(!hasWords(line))throw Error("请在探视牒上写明探视缘由，至少两个不同的字。");
      grant(p,"gaol");msg=clerk+"把「"+line.slice(0,38)+"」录在牒背，钤了印。「拿好，西廊尽头交给典狱。」";p.record=msg;break;
    }
    case "palaceDuty":{
      requireOffice("court");
      if(!x.onDuty&&!x.sovereign&&!p.edict&&!x.access.inner)throw Error("没有差遣，不能领宫中巡签。");
      if(p.duty)throw Error("今日已经领过巡签。");
      if(x.access.wanted||ext.justice?.masked)throw Error("须露面核查身份，身负通缉不能领差。");
      grant(p,"garden");
      p.duty="patrol";
      msg=clerk+"递给你一支巡签。「内苑两廊交班，总有一道角门迟迟不上锁。去看看，别惊动门房。」";
      p.record=msg;break;
    }
    case "palaceInspect":{
      requireOffice("garden");
      if(p.duty!=="patrol")throw Error("先在外朝领巡签。");
      if(!["east","west"].includes(body.side))throw Error("选一处角门查验。");
      if(p.checked===body.side)throw Error("这处已经查过。");
      p.checked=body.side;
      const which=body.side==="east"?"东廊":"西廊";
      if(body.side!==(clock.day%2?"east":"west")){
        msg=which+"的封泥还完整。另一头传来一声门轴响。";
      }else{
        p.duty="found";grant(p,"throne");
        msg=which+"的角门一推便开。"+clerk+"拾起半截铅封，与你手中那截一合。「印纹对上了，随我去御前。」";
      }
      p.record=msg;break;
    }
    case "palaceDebrief":{
      requireOffice("throne");
      const emperor=x.staff.find(n=>isSovereign(sheets[n]));
      if(!emperor)throw Error("天子此刻不在殿上。");
      if(p.duty!=="found")throw Error("眼下没有待呈的巡禁凭证。");
      p.duty="paid";
      msg=emperor+"对过"+(p.checked==="east"?"东廊":"西廊")+"的断封，下旨重排两班值守，赏你 20 "+(ext.economy?.wallet?.currency||"灵石")+"。";
      p.record=msg;break;
    }
    case "palaceVisit":{
      requireOffice("gaol");
      const cell=x.cells.find(c=>c.id===body.id);
      if(!cell)throw Error("此卷不在诏狱。");
      const law=normalizeJustice(ext.justice);
      msg=visitPrisoner(law,sheets,clock,cell.id,body.food===true?"food":"talk",line,"palace");
      patch.justice=law;patch.__reader=cell.name;break;
    }
    case "palaceTry":{
      const dest=palaceDoors.find(d=>d.id===body.room);
      if(!dest||dest.id==="teaNook"||(!here&&dest.id!=="court"))throw Error("先过宫门，再选内城的去处。");
      
      const privateRoom=royalRoom(dest.id);
      if(royalWings.some(w=>w.id===dest.id))throw Error("请先到外朝查阅宫籍。");
      if(privateRoom){
        if(here!==privateRoom.wing||!x.family.some(c=>c.id===dest.id&&c.active))throw Error("须先到本殿查清住处。");
        if(body.approach==="sneak"&&!isDeepNight(clock.period))throw Error("夜里才有潜入寝殿的机会。");
        if(x.closing)throw Error("天色将明，不能趁夜入殿。");
      }
      const a=body.approach as PalaceApproach;
      if(!["persuade","scheme","sneak","force"].includes(a))throw Error("请选择过关方式。");
      const plan=limit(body.plan,600);
      const claim=claimedUniform(plan);
      if(claim&&claim!==x.access.uniform)throw Error("请先穿齐"+uniformNames[claim]+"的全套制式衣物。");
      if(p.allowed.includes(dest.id)&&!p.covert.includes(dest.id))throw Error("已准入，可直接前往。");
      if(!hasWords(plan)&&["persuade","scheme"].includes(a))throw Error("写下你的说辞或计策。");
      // 每道关的守军按职守集结，不能换个文官当值的起点就绕过殿前守卫。
      const posts=privateRoom?["court","throne"]:dest.id==="court"?["","court"]:dest.id==="garden"?["court","throne"]:["court",dest.id];
      const guards=[...new Set(posts.flatMap(post=>staffAt(post,sheets,ext,me,clock.day)))]
        .filter(n=>/卫|都督|剑侍|校尉|典狱/.test(sheets[n].title));
      const witness=guards[0]||x.staff[0];
      if(!witness&&a==="persuade")throw Error("此处无人可以通报。");
      const decision=readDecision(body);
      const result={ok:decision.outcome==="accept",line:decision.line};
      p.lastPlan=plan;
      p.ruling=dest.name+" · "+result.line;
      const sentry=witness||"值房里的人";
      const excerpt=manuscriptCitation(plan,60);
      const quote=excerpt.length>28?excerpt.slice(0,27)+"…":excerpt;
      const response= a==="persuade"?(quote?sentry+"听到「"+quote+"」，":sentry+"听罢，"):
        a==="scheme"?"你按计行事，":a==="sneak"?"你压低脚步，":"你迎着刀阵闯去，";
      msg=result.line;
      if(result.ok){
        grant(p,dest.id,a==="sneak");
        if(privateRoom)p.record=dest.name+" · "+(a==="sneak"?"趁夜潜入，尚未现身":"通过值守盘查入内");
        v.room=dest.id;v.zone="";
        msg+=a==="sneak"?"趁灯影移开，潜入"+dest.name+"。":
          a==="scheme"?"借守军错身的空隙，穿过了通往"+dest.name+"的门。":
          a==="force"?"冲开了通往"+dest.name+"的最后一道防线。":"收起横在阶前的刀。「去"+dest.name+"吧，我替你回话。」";
      }else{
        p.alert=Math.min(5,p.alert+1);
        if(decision.outcome==="caught"&&witness){
          patch.justice=arraign(v,ext,me,round,clock.day,{crime:"palace_intrusion",witness,line:witness+"亲见"+me+"擅闯"+dest.name});
          msg+=v.last;
        }
      }
      break;
    }
    default: throw Error("没有这项宫中行动。");
  }
  return {msg,cost,patch};
}
