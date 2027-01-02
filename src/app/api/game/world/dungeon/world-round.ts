import { markDead } from "@/core/game/character-admission";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { applyDungeonAction } from "@/core/game/dungeon";
import { disciplineId, disciplineSteps, DISCIPLINE_BUTTONS, type DisciplineAction } from "@/core/game/dungeon-discipline";
import { trailStatus } from "@/core/game/dungeon-trail";
import { eligible } from "@/core/game/wear-closet";
import { canParticipatePair, UNAVAILABLE_INTERACTION_MSG } from "@/core/game/participant-policy";
import { stageAvailable } from "@/core/game/duet-stage";
import { addAttireMark, resolveMark } from "@/core/game/mark-heal";
import { witnessView } from "@/core/game/night-identity";
import { formatCalendarClock, isDeepNight, normalizeClock } from "@/core/game/world-clock";
import { normalizePlaces, registerPlace, cleanPlaceName } from "@/core/game/place-ledger";
import { acceptPlaceName } from "@/core/game/map-place-admission";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeReputeBook } from "@/core/game/reputation";
import { streetSpot } from "@/core/game/town-residents";
import { cityLocation } from "@/core/game/city-life";
import { seedBeliefs, appendBeliefHistory } from "@/core/game/belief-propagation";
import { attireOfSheetGendered } from "@/core/game/attire";
import { normalizeTrainingGender } from "@/core/game/training-gender";
import { applyTrainingButton, normalizeTrainingState, TRAINING_BUTTONS } from "@/core/game/training-buttons";
import { buildInterrogationPrompt, applyInterrogation, parseInterrogationReply, INTERROGATION_METHODS,
  type IntelClue, type InterrogationProfile, type InterrogationMethod } from "@/core/game/dungeon-interrogation";
import {wearingMarketMask} from "@/core/game/market-mask";
import { COMA_HP, injury, recordFor, streetConsequences, answerText, type WorldRecord } from "@/core/game/dungeon-world";

type Row=Record<string,any>;
type Input={
  sessionId:string; sagaId:string; actor:string; name:string; action:string; body:Row;
  profile:(sheet:Row,name:string)=>InterrogationProfile;
  destination:(clue:IntelClue,places:ReturnType<typeof normalizePlaces>,sheets:Row)=>string;
  message:(e:unknown)=>string;
};
function timeLabel(ext:Row) {
  const clock=normalizeClock(ext.clock);
  return formatCalendarClock(clock);
}
function visibleRecord(rec:WorldRecord) {
  const {phase,place,turns,revision,seen}=rec;
  return {phase,place,turns,revision,seen};
}
export function worldView(sheets:Row,ext:Row,actor:string,session:string, locate:(clue:IntelClue)=>Row) {
  const book=normalizeReputeBook(ext.repute);
  const people=Object.entries(sheets).filter(([,s])=>s?.relationState?.imprisoned ||
    (s?.relationState?.dead && s?.dungeonWorld?.session===session)).map(([name,s])=>{
    const record=recordFor(s.dungeonWorld,session,!!s.relationState.dead);
    const clues=(normalizeTrainingState(s.trainingState).interrogation?.clues || []).map(c=>({
      id:c.id,claim:c.claim,topic:c.topic,verdict:c.verdict,...locate(c)
    }));
    return {name,...visibleRecord(record),standing:book.chars[name]?.standing??0,clues};
  });
  return {time:timeLabel(ext),masked:wearingMarketMask(ext,sheets,actor,actor),standing:book.chars[actor]?.standing??0,people};
}
export function worldAction(action:string,body:Row) {
  return action==="discipline" || !!disciplineId(action,body) ||
    ["interrogate","continue_punishment","treat_injury","street_next","street_end","remains_act","kill","whip"].includes(action) ||
    (action==="train" && TRAINING_BUTTONS.some(b=>b.id===String(body.buttonId||"").trim() && b.tab==="punish"));
}
export function activeStreet(sheets:Row,session:string) {
  return Object.keys(sheets).find(n=>{
    const p=sheets[n];
    return p?.dungeonWorld?.session===session && p.dungeonWorld.phase==="street" &&
      p.relationState?.imprisoned && !p.dead && !p.relationState.dead;
  });
}
function streetWitnesses(sheets:Row,ext:Row,actor:string,target:string,place:string) {
  const clock=normalizeClock(ext.clock);
  return Object.entries(sheets).filter(([n,p])=>n!==actor && n!==target && p && !p.dead && !p.relationState?.dead &&
    !p.relationState?.imprisoned && !p.trainingState?.fainted &&
    ((p.status?.location || p.location)===place ||
      (!p.location && !p.status?.location && !ext.partyMembers?.includes(n) &&
        (cityLocation(p,clock)?.[1]===place ||
        (Number.isInteger(p.streetSlot) && p.streetSlot>=-1 &&
          ["坊市街口","周伯茶摊","告示栏","商业街","巡街处"][streetSpot(p,clock.day,clock.period)]===place))))).map(([n])=>n).slice(0,10);
}
const bad=(error:string,status=400)=>({result:{ok:false,error,status}});

export async function runWorldRound(input:Input):Promise<Row>{
  const {actor,name,body,sessionId,sagaId,action}=input;
  const request=String(body.requestId||"").slice(0,80);
  const discipline=action==="discipline" || !!disciplineId(action,body);
  const steps=disciplineSteps(action,body);
  if(discipline && [body.name,body.with,body.target].some(value=>value!==undefined && (typeof value!=="string" || value.trim()!==name)))
    return {ok:false,error:"操作对象不一致。",status:400};
  if(discipline && !steps)return {ok:false,error:"落点或次数无效。",status:400};
  if(discipline && (typeof body.requestId!=="string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.requestId) ||
    !Number.isSafeInteger(body.revision) || body.revision<0))
    return {ok:false,error:"缺少有效的操作编号或现场版本。",status:400};
  let text=String(discipline ? (action==="chat"||action==="free_chat"?body.text:"") : body.question||body.text||"").trim().slice(0,240);
  const out=await stateWriter.updateSession<Row>(sessionId,async({ext,round})=>{
    const snapshot=(await stateWriter.updateSheets<Row>(sagaId,({sheets})=>({result:sheets}))).result;
    const person=snapshot[name],me=snapshot[actor];
    if(!Object.hasOwn(snapshot,name)||!Object.hasOwn(snapshot,actor)||!me||!person||actor===name)return bad("无效角色。");
    const deceased=person.relationState?.dead===true;
    const rec=recordFor(person.dungeonWorld,sessionId,deceased);
    if(request && rec.requests.includes(request))return bad("本次操作已经记账。",409);
    if(body.revision!==undefined && body.revision!==rec.revision)return bad("现场已变化，请刷新。",409);
    if(deceased && (person.dungeonWorld?.session!==sessionId || action!=="remains_act" || rec.phase!=="remains"))
      return bad("角色已经死亡，不能继续互动。");
    if(!deceased && (person.dead || !person.relationState?.imprisoned || action==="remains_act"))return bad("不在当前地牢。");
    if(action!=="street_end" && (me.dead||me.pendingFinish||me.trainingState?.fainted||me.relationState?.dead))return bad("你目前不能行动。");
    const clock=normalizeClock(ext.clock);
    const now=new Date().toISOString();
    const time=timeLabel(ext);
    const places=normalizePlaces(ext.places);
    if(steps){
      if(Object.values(snapshot).some(p=>p?.dungeonWorld?.session===sessionId && p.dungeonWorld.requests?.includes(request)))
        return bad("本次操作已经记账。",409);
      if((person.dungeonWorld?.session && person.dungeonWorld.session!==sessionId) ||
        (person.dungeonWorld?.phase && person.dungeonWorld.phase!=="cell") || trailStatus(ext.journey,places.current).onRoad)
        return bad("请回到当前地牢。",409);
      if(me.relationState?.imprisoned || person.relationState?.imprisoned!==true || person.pendingFinish ||
        !stageAvailable(me) || !stageAvailable(person) || !canParticipatePair(me,person,{allowImprisoned:true}))
        return bad(UNAVAILABLE_INTERACTION_MSG,409);
    }
    const prior=normalizeTrainingState(person.trainingState,person.relationState?.axes);
    const button=action==="whip"?"flog":action==="train"?String(body.buttonId||"").trim():"";
    const def=TRAINING_BUTTONS.find(x=>x.id===button && x.tab==="punish");
    const street=action==="train" && button==="naked_walk";
    const existing=activeStreet(snapshot,sessionId);
    if(existing && existing!==name && action!=="street_end")
      return bad("请先结束"+existing+"的示众。");
    const onStreet=action==="street_next"||action==="street_end";
    if(onStreet!==(rec.phase==="street"))return bad("请按当前现场继续或结束示众。");
    if(action==="kill" && body.confirm!==true)return bad("需要先确认处置。");
    if((action==="street_next"||deceased) && !text)return bad("请先输入这一步行动。");
    if(deceased && /晚上|夜里|夜半|深夜|入夜|夜间/.test(text) && !isDeepNight(clock.period))
      return bad("现在是"+time+"。请在游戏里推进至夜间再行动。");
    const coma=prior.health<=COMA_HP;
    if(coma && !deceased && !["street_end","continue_punishment","treat_injury","kill"].includes(action))
      return bad("重伤昏迷，不能回答。");
    if(!coma && ["continue_punishment","treat_injury"].includes(action))return bad("当前没有重伤昏迷。");
    if(!deceased && prior.fainted && !coma && !["kill","street_end"].includes(action))return bad("已昏迷，请先休息。");
    const masked=wearingMarketMask(ext,snapshot,actor,actor);
    let cons=normalizeConsequenceState(ext.consequences);
    let sheets:Row={...snapshot};
    let state={...prior}, reply="", label=def?.label||"问话", pulse="none";
    const deltas:string[]=[];
    let dead=false;
    let clues:IntelClue|undefined;
    let event="",visibleActor=actor;
    let witnesses:string[]=[];
    const patch:Row={};
    let settlement:{actions:DisciplineAction[];replies:string[]}|undefined;
    const recent=rec.turns.slice(-6).map(t=>[t.time,t.action,t.question,t.reply].join(" ")).join("\n");
    let place=rec.place;
    try {
      if(steps){
        const identity=witnessView(actor,masked);
        visibleActor=identity.actor;
        text=identity.line(text);
        let acting=normalizeTrainingState(me.trainingState,me.relationState?.axes);
        const initialStamina=acting.stamina;
        let attire=attireOfSheetGendered(person);
        const actions:DisciplineAction[]=[],replies:string[]=[];
        const labels:string[]=[];
        // 为同批落点保留先后顺序，后续交谈才能说出最后一掌的位置。
        const firstAt=Math.max(Date.parse(now),...(attire.marks??[]).map(mark=>mark.at+1));
        for(const step of steps){
          const pose=step.id==="stand"||step.id==="kneel";
          if(pose && attire.restraints?.includes("suspension"))return bad("悬吊中不能变换站跪姿态。");
          const def=DISCIPLINE_BUTTONS.find(b=>b.id===step.id)!;
          let repeats=0;
          if(step.part){
            // 旧档和规范化后的单次掌印都可能省略 count。
            repeats=attire.marks?.map(resolveMark).find(m=>m.kind==="掌印"&&m.part===step.part)?.count??0;
          }else if(attire.pose===step.id){
            // 同一角色只回看两次即可分清三段回应。换动作、换姿势都从头起算。
            for(const turn of rec.turns.slice(-2).reverse()){
              if(turn.discipline?.[0]!==step.id)break;
              repeats++;
            }
          }
          const result=applyTrainingButton({state,actorState:acting,buttonId:step.id,actor,target:name,round,
            disciplineIndex:repeats,isSelf:false});
          if(!result.ok||!result.actorState)return bad(result.error||"该动作无法完成。");
          state=result.state;
          acting=result.actorState;
          pulse=result.pulse;
          if(step.part)attire=addAttireMark(attire,{kind:"掌印",part:step.part,point:step.point},firstAt+actions.length).attire;
          else if(step.id==="stand"||step.id==="kneel")attire={...attire,pose:step.id};
          labels.push(def.label);
          actions.push(step.id);
          replies.push(result.fixedReply);
        }
        settlement={actions,replies};
        label=[...new Set(labels)].map(x=>x+(labels.length===1?"":"×"+labels.filter(y=>y===x).length)).join("、");
        reply=replies.filter((line,i)=>!i||line!==replies[i-1]).join("\n");
        deltas.push("体力-"+(prior.stamina-state.stamina),"你的体力-"+(initialStamina-acting.stamina),
          "畏惧+"+(state.fear-prior.fear),"心境-"+(prior.mood-state.mood));
        sheets[actor]={...me,trainingState:acting,updatedAt:now};
        sheets[name]={...person,attire};
      } else if (action==="kill") {
        label="处决";dead=true;
      } else if (action==="treat_injury") {
        label="救治";
        state.health=Math.min(100,prior.health+12); state.fainted=state.health<=COMA_HP;
        if(!state.fainted)state.stamina=Math.max(15,state.stamina);
        reply=state.fainted?"伤势好转，尚未清醒。":"已恢复意识。";
        deltas.push("生命 +"+(state.health-prior.health));
      } else if(action==="continue_punishment") {
        const result=injury(prior,action); state=result.state;dead=result.dead;
        label="继续惩罚";reply="仍在昏迷，无法作答。";deltas.push("生命 -"+result.loss);
      } else if(action==="street_end") {
        label="结束示众";rec.phase="cell";rec.place="地牢";reply="已返回地牢。此前的目击和议论仍然有效。";
      } else {
        if(def && (action==="train"||action==="whip")) {
          const result=applyTrainingButton({state:prior,buttonId:button,actor,target:name,round,nowIso:now,
            ownedItems:Array.isArray(ext.townProps)?ext.townProps:[],actorGender:normalizeTrainingGender(me.gender,"female"),
            targetGender:normalizeTrainingGender(person.gender,"female"),isSelf:false,paceMode:true,
            actorState:normalizeTrainingState(me.trainingState,me.relationState?.axes)});
          if(!result.ok)return bad(result.error||"当前不可用。");
          state=result.state;reply=result.fixedReply;pulse=result.pulse;deltas.push(...result.deltas);
          if(result.actorState)sheets[actor]={...me,trainingState:result.actorState};
          if(result.markLabel) {
            const attire=attireOfSheetGendered(person);
            sheets[name]={...person,attire:{...attire,marks:[...(attire.marks||[]),{label:result.markLabel,at:Date.now()}].slice(-24)}};
          }
        }
        if(street || onStreet || deceased) {
          label=deceased?"遗体处置":street?"游街示众":"继续示众";
          if(street) {
            if(ext.journey && (ext.journey as Row).waypoint!==places.current)return bad("正在赶路，抵达后才能示众。");
            rec.phase="street";rec.place=place=places.current && places.current!=="地牢"?places.current:"坊市街口";
            rec.seen=[];rec.charged=[];
          }
          visibleActor=masked?"蒙面人":actor;
          const present=streetWitnesses(snapshot,ext,actor,name,place);
          const scene=deceased?"遗体仍在地牢，死者不能说话或复活。只裁定这一步是否完成转移。未明确完成则 moved=false，完成须给地点。":"正在当街示众。写当事人、旁观者的反应，停在下一次决定前，不替玩家擅自结束。";
          const system=scene+"只按给定时段、地点与人物知识推演这一回合。不要改变时间、钱物、生命和名声。不得泄露遮面者身份。只返回 JSON {\"reply\":\"现场叙事\",\"moved\":false,\"place\":\"\",\"seen\":false}。seen 表示有人目击。";
          const prompt=JSON.stringify({time,place,actor:visibleActor,target:name,health:state.health,present,action:text||label,
            identity:input.profile(person,name).identity, fear:state.fear, resistance:state.resistance,
            last:rec.turns.filter(t=>t.action===label||(!deceased&&t.action==="游街示众")).slice(-3),knownPlaces:places.known.slice(-20)});
          const result=answerText(await completeText(system,prompt,{temperature:0.65,maxTokens:700,json:true}));
          if(!result)return bad("现场回执无法识别，本轮未结算。",502);
          reply=result.reply;
          if(deceased && result.moved) {
            const dest=cleanPlaceName(result.place);
            if(!dest || dest==="地牢" || !acceptPlaceName(dest,new Set(Object.keys(snapshot))))return bad("未明确可登记的去向，遗体仍在地牢。");
            rec.phase="moved";rec.place=dest;patch.places=registerPlace(places,dest);
          }
          if(!deceased || result.seen) {
            if(deceased)rec.seen=[];
            witnesses=deceased && rec.phase==="moved"
              ? [...new Set([...present,...streetWitnesses(snapshot,ext,actor,name,rec.place)])]
              : present;
            if(!deceased) {
              const effects=streetConsequences({actor,target:name,masked,round,charged:rec.charged,repute:ext.repute});
              patch.repute=effects.book;rec.charged=effects.charged;deltas.push(...effects.deltas);
            }
            const fresh=witnesses.filter(n=>!rec.seen.includes(n+"|"+visibleActor));
            if(fresh.length) {
              const eventId="street-"+crypto.randomUUID();
              const seeded=seedBeliefs(cons.beliefs,{eventId,actor:visibleActor,target:name,
                kind:"violence",severity:2,label:deceased?"处理遗体":"当街示众",round},
                {sheets,witnesses:fresh,relayOrigins:fresh});
              // 一般事件默认当事人知情，死者不能接收后续见闻。
              if(deceased) {
                seeded.next.records=seeded.next.records.filter(x=>x.recipient!==name||x.event.eventId!==eventId);
                seeded.next.pending=seeded.next.pending.filter(x=>x.to!==name||x.event.eventId!==eventId);
              }
              cons.beliefs=seeded.next;
              sheets=appendBeliefHistory(sheets,seeded.newlyKnown.filter(x=>x.recipient!==name),now);
              rec.seen.push(...fresh.map(n=>n+"|"+visibleActor));
            }
            event=deceased ? visibleActor+"处理了"+name+"的遗体。" : visibleActor+"在"+place+"带"+name+"示众。";
          }
        } else {
          const asking=action==="interrogate";
          const method=(asking?String(body.method||"press"):["heavy_flog","flog"].includes(button)?"torture":"press") as InterrogationMethod;
          const methodDef=INTERROGATION_METHODS.find(m=>m.id===method);
          if(!methodDef)return bad("未知问话方式。");
          if(asking)label=methodDef.label;
          const hurt=injury(state,asking?method:button);
          state=hurt.state;dead=hurt.dead;
          if(hurt.loss && (!asking || state.fainted))deltas.push("生命 -"+hurt.loss);
          if(state.fainted)reply="已昏迷，无法回答。";
          else if(asking||text) {
            const prompt=buildInterrogationPrompt({actor,target:name,targetGender:normalizeTrainingGender(person.gender,"female"),
              round,method,question:text,state,profile:input.profile(person,name)});
            const raw=await completeText(prompt.system,prompt.user+"\n本轮实际动作："+label+"。本轮动作后的生命："+state.health+"。最近的问答记录：\n"+recent,
              {temperature:0.75,maxTokens:630,json:true});
            const utterance=parseInterrogationReply(raw), parsed=answerText(raw);
            if(!utterance||!parsed)return bad("问话回执无法识别，本轮未结算。",502);
            if(!parsed.knows && !parsed.lied){utterance.speaks=false;utterance.claim=undefined}
            if(parsed.lied)utterance.reality="【明确编造】"+(utterance.reality||"");
            const answer=applyInterrogation({state:asking ? prior : state,target:name,round,method,utterance,at:now,
              recordedAction:!asking});
            if(!answer.ok)return bad(answer.error||"无法回答。");
            state=answer.state;reply=utterance.reply;deltas.push(...answer.deltas);clues=answer.clue;
            const dest=clues?input.destination(clues,places,sheets):"";
            if(dest)patch.places=registerPlace(places,dest);
          }
        }
      }
    }catch(e){return bad(input.message(e),502)}
    if(dead) {
      const result=applyDungeonAction(cons,sheets,{actor,name,round,act:"kill",at:now,confirm:true});
      if(!result.ok)return bad(result.error||"死亡登记失败。");
      cons=result.consequences;sheets=result.sheets;
      sheets[name]=markDead(sheets[name],round);
      rec.phase="remains";rec.place="地牢";
      state={...state,health:0,fainted:true};reply=name+"已死亡。遗体暂留地牢，已获得的口供仍可查阅。";
    }
    rec.revision++;
    if(request)rec.requests=[...rec.requests,request].slice(-32);
    rec.turns=[...rec.turns,{action:label,question:text,reply,time,place,...(settlement?{discipline:settlement.actions}:{})}].slice(-20);
    const rs=sheets[name].relationState;
    const actionKey=steps?"discipline":action;
    const history=[...(rs.history||[]),{kind:"dungeon:"+actionKey,at:now,text:label+" · "+reply.slice(0,180),deltas:{}}].slice(-12);
    sheets[name]={...sheets[name],dungeonWorld:rec,trainingState:state,updatedAt:now,
      relationState:{...rs,history,axes:{...rs.axes,fear:state.fear,...(steps?{}:{trust:state.taming})}}};
    patch.consequences=cons;
    patch.npcEvents=appendEvent(ext.npcEvents,{round,kind:event?"witness":"deed",line:event||name+" · "+label+" · "+reply.slice(0,160),
      who:[event||steps?visibleActor:actor,name],knownBy:[actor,...(deceased?[]:[name]),...witnesses],source:"panel",
      action:"dungeon:"+actionKey,target:name,outcome:event||label,weight:"notable",turnId:null});
    // 模型等待期间不占数据库事务。迟到回应不得覆盖新的角色或世界状态。
    await stateWriter.updateSheets(sagaId,async({sheets:latest})=>{
      if(JSON.stringify(latest)!==JSON.stringify(snapshot))throw new StateWriteError("现场已变化，本轮未扣除数值。",409);
      await prisma.$transaction(async tx=>{
        const live=await tx.gameSession.findUniqueOrThrow({where:{id:sessionId},select:{extensions:true,currentRound:true,sagaId:true}});
        const saga=await tx.gameSaga.findUniqueOrThrow({where:{id:sagaId},select:{characterSheets:true,playAsName:true}});
        if(steps && String(saga.playAsName||"").trim()!==actor)throw new StateWriteError("当前操作者已变化。",409);
        if(live.sagaId!==sagaId || live.currentRound!==round || JSON.stringify(parseExtensions(live.extensions))!==JSON.stringify(ext)
          || JSON.stringify(saga.characterSheets)!==JSON.stringify(snapshot))throw new StateWriteError("进度已变化，请重新操作。",409);
        await tx.gameSaga.update({where:{id:sagaId},data:{characterSheets:sheets}});
        await tx.gameSession.update({where:{id:sessionId},data:{extensions:mergeExtensions(live.extensions,patch) as Row}});
      });
      return {};
    });
    return {result:{ok:true,reply,deltas,pulse,...(settlement?{discipline:settlement}:{}),fainted:state.fainted,dead,health:state.health,
      clue:clues?{id:clues.id,topic:clues.topic}:undefined,phase:rec.phase,place:rec.place,revision:rec.revision}};
  });
  return out.result;
}
