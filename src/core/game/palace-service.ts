import {guardRanks,guardPosts} from "./palace-access";
import {generateSelectionBatch,selectionSchedule,SELECTION_RULES,type SelectionTrack} from "./palace-selection";
import {readDecision,readSelectionDecision} from "./palace-decision";
import {takeWorn} from "./palace-uniform";
import {arraign} from "./palace-law";
import type {Pass,Visit,palaceView} from "./palace";
import {chosenActs,privateChoices,type courtAccess} from "./palace-access";
import {issueUniform,restoreUniform,uniformNames,wearUniform,type UniformKind} from "./palace-uniform";
import {parseAge,ADULT_AGE,normalizeGender} from "./family-life";
import {applyFullbody,fullbodyActionOf} from "./fullbody";
import {seedRelationState,relationGate,persuadeRelation,deedRelationDelta,RELATION_AFFECTION_NEEDED,RELATION_TRUST_NEEDED} from "./relation-state";
import {stageAvailable} from "./duet-stage";
import {royalRoom} from "./royal-house";
import {openCase,setCaseStatus,normalizeJustice} from "./justice";
import {aliveHere} from "./justice-prison";
import {isDeepNight} from "./world-clock";
import {attireOfSheetGendered,ATTIRE_SLOT_IDS} from "./attire";
import type {GameItem} from "./types";

type Row=Record<string,any>;
type Access=ReturnType<typeof courtAccess>;
type Clock={day:number;period:number};
const operations=["palaceSelectBatch","palaceSelection","palacePost","palaceGuard","palaceFetch","palaceRaid","palaceOverpower","palaceSearch","palaceUniform","palaceApply","palaceInspection","palaceShift","palaceLesson","palaceFlirt","palaceServe","palaceMeet","palaceInvite","palacePractice","palaceEnd"];
const choices=privateChoices.map(id=>({id,label:id==="stage"?"双人演出（仅预览）":fullbodyActionOf(id)!.label}));
export const isCourtAction=(op:string)=>operations.includes(op);
const adult=(s:Row|undefined)=>!!s&&!s.minor&&!s.isMinor&&(parseAge(s.age)??0)>=ADULT_AGE;
const eligible=(s:Row|undefined)=>adult(s)&&stageAvailable(s);
const clerkSeat="崔奉";
export function resolveGuardOfficer(staff:string[],sheets:Row,witness:string){
  return staff.find(n=>sheets[n]?.courtUniform==="guard"&&onFeet(sheets[n]))||witness||"";
}
const bribe=0;
const privateLine=(s:unknown)=>typeof s==="string"?s.trim().replace(/[\r\n|<>]/g," ").slice(0,120):"";
export function onFeet(sheet:Row|undefined){
  return !!sheet&&!sheet.fainted&&!sheet.unavailable&&!sheet.away&&!sheet.imprisoned&&aliveHere(sheet)&&!sheet.status?.dead&&!sheet.incapacitated&&!sheet.trainingState?.fainted&&
    !sheet.status?.unconscious&&!sheet.asleep&&!sheet.sedated&&sheet.status?.hp!==0&&sheet.hp!==0&&
    !/昏迷|不省人事|昏厥/.test(String(sheet.status?.injury||""));
}
export function willing(sheet:Row|undefined){
  if(!sheet||!eligible(sheet)||!onFeet(sheet)||sheet.relationState?.imprisoned||sheet.relationState?.dead||Number(sheet.relationState?.axes?.fear||0)>=55)return false;
  if(sheet.royalDisposition)return sheet.royalDisposition==="open";
  // 旧宫籍未记性情偏好，沿用角色卡已有的交往意愿。
  return sheet.relationState?.persuaded===true;
}
function mirrorActor(name:string,sheet:Row){
  const gender=normalizeGender(sheet?.gender);
  if(!eligible(sheet)||!["男","女"].includes(gender))return null;
  const {top,shoes}=attireOfSheetGendered(sheet).worn;
  const piece=(x:typeof top)=>x?{name:x.name,state:x.state}:undefined;
  return {name,gender:gender==="女"?"female" as const:"male" as const,attire:{worn:{top:piece(top),shoes:piece(shoes)}}};
}
// 仅在两人独处且同意之后将服装名与层次送到演出组件，实物号与人物私事留在本档。
function stageActor(actor:NonNullable<ReturnType<typeof mirrorActor>>,sheet:Row){
  const attire=attireOfSheetGendered(sheet);
  const worn=Object.fromEntries(ATTIRE_SLOT_IDS.map(slot=>{
    const p=attire.worn[slot];
    return [slot,{name:p?.name||"",state:p?.state||"off"}];
  }));
  return {...actor,age:parseAge(sheet.age)!,attire:{worn,sockLayers:attire.sockLayers?.map(w=>({name:w.name,state:w.state}))}};
}
export function courtView(p:Pass,access:Access,me:string,sheets:Row,staff:string[],clock:Clock,room:string,witness:string,watching:boolean,present:boolean){
  const job=p.service,hero=sheets[me],t=job.shift;
  const clerk=staff.find(n=>sheets[n]?.palaceSeat===clerkSeat)||"";
  const officer=resolveGuardOfficer(staff,sheets,witness);
  const guardRankName=guardRanks[job.rank]||guardRanks[0];
  const guardMaxRank=guardRanks.length-1;
  const guardWage=16+job.rank*6;
  const canPost=job.role==="guard"&&access.uniform==="guard"&&job.lastDay!==clock.day;
  const maid=t&&staff.includes(t.maid)&&sheets[t.maid]?.maidRoom===t.room?t.maid:"";
  const partner=t&&staff.includes(t.person)&&sheets[t.person]?.royalSeat===t.room?t.person:"";
  const available=present&&onFeet(hero)&&!!t&&t.day===clock.day&&access.servant&&!p.covert.includes(room);
  const errand=available&&room==="harem"&&t?.phase==="ready"&&!!maid;
  const inRoom=available&&room===t?.room&&!!partner;
  const invited=!!(inRoom&&t?.phase==="served"&&t.invited&&eligible(hero)&&eligible(sheets[partner])&&onFeet(sheets[partner]));
  const privateVisit=inRoom&&t?.phase==="alone";
  const risk=!!witness;
  const wage=12+Math.min(3,Math.floor(job.merit/3))*4;
  const inTea=available&&room==="teaNook"&&!!maid&&t?.accord?.name===maid;
  const companion=errand||inTea?maid:inRoom?partner:"";
  const person=companion?sheets[companion]:null;
  const rel=person?seedRelationState({existing:person.relationState,tendency:person.tendency}):null;
  const intimate=!!(person&&eligible(hero)&&eligible(person)&&(privateVisit||inTea||errand&&t?.lookout));
  // 只在这次约定中用临时意愿核验关系。人物卡上的长期状态保持原值。
  const agreement=!!(intimate&&t?.accord?.choices.length&&!t.accord.closed&&t.accord.name===companion&&t.accord.room===room);
  const training=!!(agreement&&rel&&onFeet(person)&&person?.royalDisposition!=="refuse");
  if(t?.accord&&!training)t.accord.closed=true;
  const propose=!!(intimate&&!t?.accord&&!t?.ended.includes(companion)&&person?.royalDisposition!=="refuse");
  const need="";
  const acts=training?choices.filter(a=>a.id!=="stage"&&t!.accord!.choices.includes(a.id))
    .map(a=>({...a,used:t!.accord!.acts.includes(a.id)})):[];
  const prompt=[
    access.employed?"在籍内侍，依簿领差。不得替人物认定私密身份。":"",
    errand?"本班与"+maid+"一同备茶，去"+royalRoom(t!.room)?.name+"。":"",
    invited?partner+"主动相邀，是否应约仍由本人决定。":"",
    privateVisit?"与"+partner+"私会，只有当事人知情。只按双方言行推进，不预判怀孕或血统。":"",
    agreement&&training?"双方私下约定（仅本次，原话作为引文）："+JSON.stringify(t!.accord!.terms)+"。本次已发生："+acts.filter(x=>x.used).map(x=>x.label).join("、")+"。任一人说停就结束，不外传。":"",
    companion&&job.last?"本班经过（引文）："+JSON.stringify(job.last):"",
  ].filter(Boolean).join("");
  const first=mirrorActor(me,hero),second=person?mirrorActor(companion,person):null;
  const duet=first&&second?{first,second}:null;
  const privatePair=duet&&training&&t?.accord?.choices.includes("stage")&&person?{first:stageActor(duet.first,hero),second:stageActor(duet.second,person)}:null;
  const schedules={guard:selectionSchedule("guard",clock),eunuch:selectionSchedule("eunuch",clock)};
  return {clerk,officer,guardRankName,guardMaxRank,guardWage,canPost,guardPosts,schedules,witness,watching,present,duet,privatePair,choices,propose,need,acts,inTea,profile:privateLine(person?.profile),portrait:privateLine(person?.portrait),
    alreadySworn:!!hero?.eunuch,adult:adult(hero),canSwear:adult(hero)&&(normalizeGender(hero?.gender)==="男"||!!hero?.eunuch),
    bribe,risk,wage,errand,invited,inRoom,privateVisit,companion,training,prompt,canFlirt:!!maid&&eligible(hero)&&eligible(sheets[maid]),
    designation:job.merit>=9?"掌茶":job.merit>=6?"领班":job.merit>=3?"值事":"随侍"};
}

type CourtContext={v:Visit;x:ReturnType<typeof palaceView>;ext:Row;me:string;sheets:Row;clock:Clock;round:number;items:readonly unknown[];body:Row;die:number};
export function courtAction({v,x,ext,me,sheets,clock,round,items,body,die}:CourtContext){
  const p=v.palace,job=p.service,t=job.shift,here=v.room;
  const {access,service}=x;
  const office=(here==="court"||here==="training")&&!!(service.clerk||service.officer);
  if(x.hidden||v.venue!=="palace")throw Error("先到明处，再办宫里的差事。");
  const hero=sheets[me]||{name:me};
  if(body.op!=="palaceEnd"&&(!service.present||!onFeet(hero)))throw Error("此刻无法办理宫中差事。");
  const bag=items as GameItem[];
  let msg="",cost=0;
  const patch:Row={};
  // 只在本次结算内携带角色和物品，外层统一验证余额并在原事务中写回。
  const change:Row=patch.__court={};
  const duty=()=>{if(!access.servant)throw Error("内侍值班须在籍或穿齐内侍服。")};
  function dress(kind:UniformKind,issue:boolean){
    const list=issue?issueUniform(kind,me,bag,clock.day,round,v.revision||0):bag;
    const dressed=wearUniform(kind,me,hero,list);
    job.previous??=dressed.previous;
    change.items=dressed.items;change.hero=dressed.sheet;v.room="garden";v.zone="";
  }
  function answer(name:string,offer=false){
    const d=readDecision(body);
    const amount=body.amount??0;
    if(!offer&&body.amount!=null&&Number(body.amount)!==0)throw Error("应募与当值凭本事或口才，不收银封。");
    if(offer&&(!Number.isSafeInteger(amount)||amount<0||amount>x.funds))throw Error("封套里没有这么多银两。");
    if(!name)throw Error("当值者已经离开。");
    if(d.target&&d.target!==name)throw Error("当面答复与当前办理人不一致，请重试。");
    msg=d.line;change.target=name;cost=1;
    if(offer&&d.outcome==="accept"&&d.take&&amount){change.money=-amount;change.reason="与"+name+"商议";msg+=" 交付 "+amount+"。"}
    job.history=[...job.history,{name,line:privateLine(body.text||body.plan)+" · "+(offer?amount:0)+" · "+msg}].slice(-12);
    return d;
  }
  function catchAtGate(crime:import("./justice").CrimeKind,witness:string){
    patch.justice=arraign(v,ext,me,round,clock.day,{crime,witness,line:msg});
    if(access.onRoll){job.role="";job.merit=0;job.rank=0;job.due=0;change.hero={...hero};delete change.hero.courtPost}
    msg+=" "+v.last;
  }
  switch(body.op){
    case "palaceUniform":{
      if(body.action==="restore"){
        if(!job.previous)throw Error("没有寄存的常服。");
        const back=restoreUniform(me,hero,bag,job.previous);
        job.previous=null;change.items=back.items;change.hero=back.sheet;
        msg="换回寄存的衣物，值服已收回行囊。";break;
      }
      if(access.wanted){
        patch.justice=arraign(v,ext,me,round,clock.day);
        msg=v.last||"";break;
      }
      if(!["","court","garden"].includes(here))throw Error("请到承明门、外朝或内苑的衣房换装。");
      if(body.kind!=="eunuch"&&body.kind!=="guard")throw Error("尚衣局没有这种制式。");
      const kind=body.kind as UniformKind;
      const set=access.sets[kind];
      if(body.action==="buy")throw Error("宫服禁止购买，须取得尚衣局的实物。");
      if(body.action!=="wear"||!set.complete||set.active)throw Error("请检查是否已经穿齐，或缺少原件。");
      dress(kind,false);
      msg=kind==="guard"?"你扶住雁翎刀，随换防的亲卫直入内苑。御前殿的侧门也开着。":"你理好折角帽，提灯跟着内侍穿过夹道。前面就是内苑。";
      break;
    }
    case "palaceSelectBatch":{
      const track=body.track as SelectionTrack;
      if(track!=="guard"&&track!=="eunuch")throw Error("请选择侍卫或内侍选拔。");
      const sch=selectionSchedule(track,clock);
      if(!sch.open)throw Error(`当前非${sch.label}开放时间，下次在第 ${sch.nextDay} 日白日。`);
      if(!office||access.wanted||!service.adult||job.role)throw Error("须成年、未通缉、未在籍，并在白日到场参选。");
      if(track==="eunuch"&&!service.canSwear)throw Error("不符合内侍报名条件。");
      if(track==="guard"&&!x.staff.some(n=>sheets[n]?.courtUniform==="guard"))throw Error("当值将领不在。");
      if(track==="eunuch"&&!service.clerk)throw Error("内侍监掌事不在。");
      if(!job.selection||job.selection.track!==track||job.selection.day!==clock.day){
        const rule=SELECTION_RULES[track];
        const candidates=generateSelectionBatch(track,clock.day,me,sheets);
        job.selection={track,day:clock.day,status:"open",quota:rule.quota,candidates,summary:"",results:[]};
      }
      const list=job.selection.candidates.map(c=>c.isPlayer?c.name+"（你）":c.name).join("、");
      msg=`第 ${clock.day} 日${sch.label}（${sch.venueName}，${job.selection.candidates.length} 进 ${job.selection.quota}）本批同场名单：${list}。`;
      break;
    }
    case "palaceSelection":{
      const track=body.track as SelectionTrack;
      if(track!=="guard"&&track!=="eunuch")throw Error("请选择侍卫或内侍选拔。");
      const sch=selectionSchedule(track,clock);
      if(!sch.open)throw Error(`当前非${sch.label}开放时间，下次在第 ${sch.nextDay} 日白日。`);
      if(!office||access.wanted||!service.adult||job.role)throw Error("须成年、未通缉、未在籍，并在白日到场参选。");
      if(track==="eunuch"&&!service.canSwear)throw Error("不符合内侍报名条件。");
      if(body.amount!=null&&Number(body.amount)!==0)throw Error("集体选拔不收银封。");
      const sel=job.selection;
      if(!sel||sel.track!==track||sel.day!==clock.day||sel.status!=="open")throw Error("请先生成或查看本批选拔名单。");
      const d=readSelectionDecision(body);
      const examiner=track==="guard"?service.officer:service.clerk;
      if(d.target&&d.target!==examiner)throw Error("集体考核裁决与主考官不一致，请重试。");
      // 完整分派验证通过后一次性落盘
      sel.status="done";
      sel.summary=d.summary;
      sel.results=d.results;
      const peers:Record<string,any>={};
      for(const r of d.results){
        if(r.name===me||r.status!=="admitted")continue;
        const info=sel.candidates.find(c=>c.name===r.name);
        if(!info||Object.hasOwn(sheets,r.name))continue;
        peers[r.name]={
          name:r.name,age:info.age,gender:info.gender,profile:info.background,background:info.background,
          role:track==="guard"?guardRanks[0]:"内侍",title:track==="guard"?guardRanks[0]:"内侍",
          courtPost:track==="guard"?guardRanks[0]:"内侍",courtUniform:track==="guard"?"guard":"eunuch",
          ...(track==="eunuch"?{eunuch:false}:{}),
          palaceStation:track==="guard"?"training":"court",faction:"朝廷",isTownNpc:true,
          ...(info.realm?{realm:info.realm}:{}),
        };
      }
      if(Object.keys(peers).length)change.peers=peers;
      const mine=d.results.find(r=>r.name===me)!;
      const admittedNames=d.results.filter(r=>r.status==="admitted").map(r=>r.name).join("、")||"无人";
      if(mine.status==="admitted"){
        job.role=track==="guard"?"guard":hero.eunuch?"sworn":"pending";
        job.due=job.role==="pending"?clock.day+3:0;
        dress(track==="guard"?"guard":"eunuch",true);
        change.hero.courtPost=track==="guard"?guardRanks[0]:"内侍";
        msg=`${sch.label}发榜（录取：${admittedNames}）。${d.summary} 你已获录用：${mine.comment}`+
          (track==="guard"?" 已发放全套亲卫值服并记入亲卫籍，官阶"+guardRanks[0]+"，即日当值。":
            job.due?" 已发放内侍值服入候验簿，第 "+job.due+" 日（报名后第 3 日）验身到期，逾期未谈妥免验将不可逆净身（生命值 -10，名声加「阉人」）。":" 已照实入籍，即日当值。");
      }else{
        msg=`${sch.label}发榜（录取：${admittedNames}）。${d.summary} 本次你${mine.status==="waitlist"?"列候补":"未中选"}：${mine.comment} 未发放值服与编制，可于下次选拔日再试。`;
      }
      cost=1;change.target=examiner;
      job.history=[...job.history,{name:examiner,line:sch.label+" · "+privateLine(body.text)+" · "+mine.status+" · "+mine.comment}].slice(-12);
      break;
    }
    case "palaceGuard":
    case "palaceApply":{
      if(!office||isDeepNight(clock.period)||access.wanted||!service.adult||job.role)throw Error("白日到外朝应募，须成年、未通缉、未在籍。");
      if(body.amount!=null&&Number(body.amount)!==0)throw Error("应募凭本事或口才，不收银封。");
      const guard=body.op==="palaceGuard";
      if(!guard&&!service.canSwear)throw Error("不符合内侍报名条件。");
      if(guard&&!x.staff.some(n=>sheets[n]?.courtUniform==="guard"))throw Error("当值将领不在。");
      const d=answer(guard?service.officer:service.clerk);
      if(d.outcome!=="accept")break;
      job.role=guard?"guard":hero.eunuch?"sworn":"pending";
      job.due=job.role==="pending"?clock.day+3:0;
      dress(guard?"guard":"eunuch",true);
      change.hero.courtPost=guard?guardRanks[0]:"内侍";
      msg+=guard?" 记入亲卫籍，官阶"+guardRanks[0]+"，先从宫门值守做起。":job.due?" 当前设定第 "+job.due+" 日（报名后第 3 日）验身到期，须在此之前找掌事谈妥免验，逾期将不可逆净身入籍（生命值减 10，名声加「阉人」）。":" 已照实登记。";
      break;
    }
    case "palaceInspection":{
      if(!office||access.wanted||isDeepNight(clock.period)||!["pending","applicant"].includes(job.role))throw Error("白天回外朝找掌事，须已报名且未到验身日。");
      if(body.choice==="cancel"){
        if(job.role!=="applicant")throw Error("已领衣入候验簿，到期前须找掌事交涉免验。");
        job.role="";msg="你取回旧报名单。";break;
      }
      if(body.choice!=="bargain"||hero.eunuch||job.due&&clock.day>=job.due)throw Error("请在验身日前亲自商量。");
      const d=answer(service.clerk,true);
      if(d.outcome==="caught"){catchAtGate("defiance",service.witness||service.clerk);break}
      if(d.outcome==="accept"){
        job.role="false";job.due=0;
        if(access.uniform!=="eunuch")dress("eunuch",!access.sets.eunuch.complete);
        else change.hero={...hero};
        change.hero.courtPost="内侍";
        msg+=" 验身簿已盖假印，免去本次验身。";
      }
      break;
    }
    case "palacePost":{
      const post=guardPosts.find(t=>t.id===body.task);
      if(!post||job.role!=="guard"||access.uniform!=="guard"||job.lastDay===clock.day||here!==post.room||job.rank<post.rank)throw Error("亲卫须穿齐值服到当值地点，每日一差。");
      const officer=service.officer||service.witness;
      const d=answer(officer);
      job.lastDay=clock.day;
      job.reports=[...job.reports,("第"+clock.day+"日 · "+post.title+" · "+officer+" · "+privateLine(body.text)+" · "+msg).slice(0,250)].slice(-8);
      if(d.outcome==="accept"){
        change.money=16+job.rank*6;change.reason="亲卫当值俸钱";job.merit++;
        if(d.promote&&job.rank<guardRanks.length-1){job.rank++;msg+=" 擢为"+guardRanks[job.rank]+"。";change.hero={...hero,courtPost:guardRanks[job.rank]}}
        msg+=" 本班领俸 "+change.money+"。";
      }else if(d.outcome==="caught")catchAtGate("defiance",officer);
      break;
    }
    case "palaceFetch":
    case "palaceRaid":{
      const kind:UniformKind=body.kind;
      if(kind!=="guard"&&kind!=="eunuch")throw Error("先选制式。");
      const byHand=body.op==="palaceRaid";
      const actor=byHand?service.witness:body.target;
      if(!["court","garden","harem"].includes(here)||!actor||!byHand&&(!x.staff.includes(actor)||!sheets[actor].eunuch))throw Error("须找眼前的内侍，或在外朝寻找尚衣局入口。");
      if(access.sets[kind].complete)throw Error("已经备齐，无须重复取衣。");
      const d=answer(actor,!byHand);
      if(d.outcome==="caught"){catchAtGate(byHand?"palace_intrusion":"theft",service.witness);break}
      if(d.outcome==="accept"){
        change.items=issueUniform(kind,me,bag,clock.day,round,v.revision||0);
        msg+=" 已将尚衣局的"+uniformNames[kind]+"制衣收进行囊，换上后才能通行。";
      }
      break;
    }
    case "palaceOverpower":{
      const n=body.target,mode=body.approach;
      if(!x.staff.includes(n)||!["guard","eunuch"].includes(sheets[n]?.courtUniform)||!["stun","capture","kill"].includes(mode))throw Error("此人不在眼前或未穿值服。");
      const d=answer(n);
      if(d.outcome==="caught"){catchAtGate(mode==="kill"?"homicide":"assault",service.witness||n);break}
      if(d.outcome!=="accept")break;
      const person={...sheets[n],searchAt:here,searchBy:me};
      if(mode==="kill"){person.dead=true;person.alive=false;person.status={...person.status,dead:true,hp:0};patch.deaths={...ext.deaths,[n]:round||1}}
      else if(mode==="capture")person.imprisoned=true;
      else person.fainted=true;
      change.person=person;msg+=" 可以搜身。";break;
    }
    case "palaceSearch":{
      const n=body.target;
      if(!x.searchable.includes(n))throw Error("只能搜查此处已被制服、昏迷或身亡且仍有值服的人。");
      const found=takeWorn(n,sheets[n],me,bag,clock.day,round,v.revision||0);
      change.target=n;change.person=found.sheet;change.items=found.items;
      msg="从"+n+"身上搜得"+found.names.join("、")+"，已收入行囊。";cost=1;break;
    }
    case "palaceShift":{
      duty();
      if(t)throw Error("今天的班次已定，明日换签再来。");
      if(x.closing)throw Error("这班就要交签，明日再来。");
      const card=x.family.find(c=>c.id===body.room&&c.wing==="harem"&&c.active);
      if(here!=="harem"||!card?.maid||!x.staff.includes(card.maid))throw Error("请到后宫值房，挑一处有人当差的寝殿。");
      job.shift={accord:null,ended:[],day:clock.day,room:card.id,person:card.name,maid:card.maid,phase:"ready",practised:false,flirted:false,lookout:false};
      change.target=card.maid;
      msg=card.maid+"把"+card.room+"的茶签递给你。「我管水，你掌盏。先试一遍，还是直接送去？」";
      break;
    }
    case "palaceLesson":
    case "palaceFlirt":{
      duty();
      if(!t||!service.errand||t.maid!==body.target)throw Error("此人不与你同班，先去值房接差。");
      if(x.closing)throw Error("快到换班的时辰了。");
      const line=privateLine(body.text);
      const lead=line?"你对"+t.maid+"说「"+line+"」。":"";
      change.target=t.maid;cost=1;
      if(body.op==="palaceLesson"){
        if(t.practised)throw Error("这班已经试过茶礼了。");
        t.practised=true;
        msg=lead+t.maid+"接住杯托，照着你的手势转了半圈。「这样看得见门外，也不烫手。」";
        change.delta={trust:5,affection:2};
      }else{
        if(!service.canFlirt)throw Error("双方都须是年龄明确的成年人。");
        if(t.flirted)throw Error("她已经给了答复，别再催了。");
        if(!line)throw Error("想和她说什么？亲口说一句。");
        t.flirted=true;
        const d=answer(t.maid);msg=lead+msg;
        if(d.outcome==="accept"){t.lookout=true;change.delta={trust:3,affection:6}}
      }
      break;
    }
    case "palaceInvite":{
      duty();
      if(!t||!service.propose||!service.duet||service.need||service.companion!==body.target||x.closing)throw Error("须在同处，双方有足够信任并当面同意。");
      const target=service.companion,npc=sheets[target];
      const selected=chosenActs(body.choices);
      if(!selected.length||body.text!=null)throw Error("请当面逐项商量，未选的事不做。");
      const terms="只限这次，"+choices.filter(c=>selected.includes(c.id)).map(c=>c.label).join("、")+"。谁说停就停。";
      const response=answer(target);if(response.outcome!=="accept")break;
      change.target=target;
      if(service.errand){v.room="teaNook";v.zone=""}
      t.accord={room:v.room,name:target,terms,choices:selected,closed:false,acts:[]};
      msg=response.line;break;
    }
    case "palacePractice":{
      if(!t?.accord||t.accord.name!==body.target||!service.training)throw Error("须先征得眼前人的同意。");
      const act=service.acts.find(a=>a.id===body.act&&!a.used);
      if(!act)throw Error("这次未约定此项，或已做过。");
      const target=t.accord.name,npc=sheets[target];
      const update=applyFullbody(attireOfSheetGendered(npc),act.id,privateLine(body.text));
      if(!update.ok)throw Error(update.error||"这次无法继续。");
      const rel=seedRelationState({existing:npc.relationState,tendency:npc.tendency});
      const reply=deedRelationDelta({...rel,persuaded:true},"deed",act.id);
      change.target=target;change.person={...npc,attire:update.attire};change.delta=reply.delta;
      t.accord.acts.push(act.id);
      if(t.accord.acts.length===3)job.heat=Math.min(6,job.heat+1);
      msg=target+" · "+update.line+"。"+reply.note;
      break;
    }
    case "palaceEnd":{
      if(!t?.accord)throw Error("本次约定已经结束。");
      change.target=t.accord.name;t.ended.push(t.accord.name);t.accord=null;
      if(here!=="teaNook")t.phase="done";
      v.room="harem";v.zone="";
      msg="你们依约停下，各自理好衣襟。";break;
    }
    case "palaceServe":{
      duty();
      if(x.closing)throw Error("已到交班时分。");
      if(!t||!service.errand)throw Error("尚未领到今日的茶签，或已送过茶。");
      const card=x.family.find(c=>c.id===t.room&&c.active&&c.name===t.person&&c.maid===t.maid);
      if(!card)throw Error("寝殿已经换了人，这盏茶先别送。");
      if(!p.grants.includes(t.room))p.grants.push(t.room);
      p.accompanied="";v.room=t.room;v.zone="";t.phase="served";
      change.target=t.person;change.delta={trust:t.practised?4:1};
      if(access.employed){change.money=service.wage;change.reason="内侍当值俸钱";job.merit++}
      const reply=readDecision(body);t.invited=reply.invite&&eligible(hero)&&eligible(sheets[t.person])&&onFeet(sheets[t.person]);
      msg="你把茶送进"+card.room+"。"+(access.employed?"本班得俸 "+service.wage+"。":"你避开签收簿，没留下真名。")+
        reply.line;
      cost=1;break;
    }
    case "palaceMeet":{
      duty();
      if(!t||!service.inRoom||t.phase!=="served")throw Error("这次相邀已经作罢。");
      if(body.choice==="leave"){
        t.phase="done";job.heat=Math.max(0,job.heat-1);v.room="harem";v.zone="";
        msg="你收好茶具，照常回到值房，没人多问一句。";break;
      }
      if(body.choice!=="meet"||!service.invited)throw Error("这次没有收到本人的邀约。");
      if(!isDeepNight(clock.period)||x.closing)throw Error("须在夜间、交更之前应约。");
      const witness=service.witness;
      cost=1;
      const reply=answer(t.person);
      if(reply.outcome==="caught"){
        catchAtGate("palace_affair",witness||t.person);
      }else if(reply.outcome!=="accept"){
        t.phase="done";v.room="harem";v.zone="";
      }else{
        t.phase="alone";job.secret=t.person;job.heat=Math.min(6,job.heat+2);
        change.target=t.person;change.delta={trust:5,affection:8};
        msg=reply.line;
      }
      break;
    }
    default: throw Error("没有这项内廷差事。");
  }
  job.last=msg;
  return {patch,cost,msg};
}

