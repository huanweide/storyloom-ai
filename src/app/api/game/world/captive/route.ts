import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {prisma} from "@/lib/prisma";
import {stateWriter,StateWriteError} from "@/core/game/state-write";
import {parseExtensions} from "@/core/game/session-extensions";
import {normalizeEconomy} from "@/core/game/economy";
import {findCaptive,releaseCaptive,shownInPerson} from "@/core/game/captive";
import {applyCaptiveTalk,captiveTalkPatch,captiveThread,keepReleasePromise,planCaptiveTalk} from "@/core/game/captive-talk";
import {captiveKnownBy,rememberSource} from "@/core/game/captive-news";
import {captivePrice,captiveQuotes,settleCaptiveSale} from "@/core/game/captive-market";
import {normalizeRelationState} from "@/core/game/relation-state";
import {promisesWith} from "@/core/game/world-promise";
import {appendEvent} from "@/core/game/world-memory";
import {applyProposal,planProposal,signOath,withdrawProposal,pendingOath,oathList} from "@/core/game/captive-oath";
import {captiveActions} from "@/core/game/captive-actions";
import {cleanCaptiveSpeech,cleanCaptiveHistory} from "@/core/game/captive-speech";
import {bodyState} from "@/core/game/body-state";

export const dynamic="force-dynamic";
type Row=Record<string,any>;
const str=(s:unknown)=>typeof s==="string"?s.trim():"";
function fail(message:string,status=400):never {throw new StateWriteError(message,status)}
function failure(e:unknown){
  if(e instanceof StateWriteError)return NextResponse.json({ok:false,error:e.message},{status:e.status});
  console.error("[captive]",e instanceof Error?e.name:"unknown");
  return NextResponse.json({ok:false,error:"暂时无法核对在押记录。"},{status:500});
}
function context(sheets:Row,items:any[],me:string,id:string,round:number,ext:Row,session:string){
  const hit=findCaptive(sheets,items,me,id);
  if(!hit)fail("此人已不在你手里。",409);
  const {name,card,item}=hit;
  const revision=createHash("sha256").update(JSON.stringify([id,round,me,name,card.battleCaptive,card.captiveHistory,card.captiveOaths,
    card.relationState,items,captiveThread(ext,me,name),promisesWith(ext.promises,me,name),ext.economy])).digest("hex");
  return {sheets,items,me,id,name,card,item,round,ext,revision,session};
}
async function roster(sessionId:string){
  if(!sessionId)fail("缺少当前章节。");
  const s=await prisma.gameSession.findUnique({where:{id:sessionId},select:{
    status:true,currentRound:true,extensions:true,
    saga:{select:{id:true,playAsName:true,characterSheets:true,sourceSnapshot:true}},
    states:{orderBy:{round:"desc"},take:1,select:{id:true,items:true}}
  }});
  if(!s?.saga || s.status!=="active" || !s.states[0])fail("此章节未在进行。",409);
  const me=s.saga.playAsName?.trim() || "主角";
  const ext=parseExtensions(s.extensions);
  const currency=normalizeEconomy(ext.economy,str(s.saga.sourceSnapshot)).wallet.currency;
  const items=Array.isArray(s.states[0].items)?s.states[0].items:[];
  return {currency,sagaId:s.saga.id,world:str(s.saga.sourceSnapshot),stateId:s.states[0].id,
    sheets:(s.saga.characterSheets||{}) as Row,items,me,ext,round:s.currentRound};
}
function summary(name:string,card:Row,sagaId:string,currency:string){
  const avatarUrl=card.avatarVersion?
    "/api/game/saga/"+encodeURIComponent(sagaId)+"/characters/avatar?"+new URLSearchParams({name,v:String(card.avatarVersion)}):
    [str(card.portrait),str(card.latestOutfitShot?.url)].find(path=>
      /^\/(?:api\/game\/|portraits\/|weaver\/)/.test(path) && !/[\\\r\n]|(?:^|\/)\.\.(?:\/|$)/.test(path))||"";
  return {id:card.battleCaptive.id,name,avatarUrl,role:str(card.role),realm:str(card.realm),price:captivePrice(card),currency};
}
function view(c:ReturnType<typeof context>,currency:string,sagaId:string){
  const {name,card,me,ext,revision,item}=c;
  const messages=captiveThread(ext,me,name)?.messages || [];
  // 只指明能去哪里。向掌柜实际问价前不展示其态度，也不写目击。
  const markets=captiveQuotes(c,c.id).map(q=>({venue:q.venue,here:!!q.buyer,
    buyer:q.buyer,reason:q.buyer?"":q.reason}));
  return {...summary(name,card,sagaId,currency),me,revision,item:item.name,markets,faction:str(card.faction),
    description:str(card.background).slice(0,450),personality:str(card.personality).slice(0,240),
    abilities:Array.isArray(card.abilities)?card.abilities.map((a:unknown)=>str(a)||str((a as Row)?.name)).filter(Boolean).slice(0,20):[],
    fear:normalizeRelationState(card.relationState).axes.fear,shown:shownInPerson(card,ext.npcEvents),
    actions:captiveActions(card),draft:pendingOath(c),oaths:oathList(c.sheets,me).filter(o=>o.partyB===name),
    messages:messages.slice(-60).map(m=>({id:m.id,by:m.by,text:m.by==="npc"?cleanCaptiveSpeech(m.text):m.text,round:m.round})),
    promises:promisesWith(ext.promises,me,name,8).map(({by,what,status,dueRound})=>({by,what,status,dueRound})),
    history:(Array.isArray(card.captiveHistory)?card.captiveHistory:[]).slice(-10).map((m:Row)=>cleanCaptiveHistory(str(m.line))).filter(Boolean)};
}
export async function GET(req:Request){
  try{
    const q=new URL(req.url).searchParams;
    const sessionId=str(q.get("sessionId"));
    const {me,sheets,items,round,ext,currency,sagaId}=await roster(sessionId);
    if(!q.has("id")){
      const captives=items.flatMap(i=>{
        const id=(i as Row)?.captiveId;
        const hit=id && findCaptive(sheets,items as any[],me,id);
        return hit?[summary(hit.name,hit.card,sagaId,currency)]:[];
      });
      return NextResponse.json({ok:true,captives,me});
    }
    const c=context(sheets,items,me,str(q.get("id")),round,ext,sessionId);
    return NextResponse.json({ok:true,card:view(c,currency,sagaId)});
  }catch(e){return failure(e)}
}
export async function POST(req:Request){
  try{
    const body=await req.json().catch(()=>null);
    const sessionId=str(body?.sessionId), id=str(body?.id), mode=str(body?.mode), text=str(body?.text);
    const dealing=mode==="propose"||mode==="sign"||mode==="withdraw";
    const trading=mode==="quote"||mode==="sell",venue=str(body?.venue);
    if(!id)fail("缺少在押凭据。");
    if(trading && !["blackmarket","brothel","rain"].includes(venue))fail("请选择交易地点。");
    if(!dealing && !trading && mode!=="release" && mode!=="talk" && mode!=="promise" && mode!=="threat" && mode!=="demand")fail("未知操作。");
    if(!dealing && !trading && mode!=="release" && (!text || text.length>240))fail("传音限一至二百四十字。");
    const {sagaId,stateId,currency,world,...data}=await roster(sessionId);
    const c=context(data.sheets,data.items,data.me,id,data.round,data.ext,sessionId);
    const stale=()=>fail("在押记录已有变化，请重新打开人物卡。",409);
    if(c.revision!==body.revision)stale();
    const canAct=(s:Row)=>!s?.battleCaptive && !bodyState(s).unconscious && (mode==="release" || bodyState(s).speech==="clear");
    if(!canAct(c.sheets[c.me]))fail("此刻无法行动或传音。");
    // 推演放在写锁之外。提交时重新查验本人、持有人、回合和谈妥的财物。
    const proposal=mode==="propose"?await planProposal(c,body):undefined;
    const plan=mode==="talk"||mode==="promise"||mode==="threat"||mode==="demand"
      ?await planCaptiveTalk(c,mode,text,"direct").catch(e=>fail(e.message||"传音失败。",409)):null;
    const result:Row={ok:true};
    let changed:ReturnType<typeof context> | undefined;
    const saved=await stateWriter.updateSession(sessionId,latest=>({
      withSheets:{sagaId,settle(sheets){
        if(latest.status!=="active" || latest.stateId!==stateId || latest.player!==c.me || !canAct(sheets[c.me]))stale();
        const now=context(sheets,latest.items,c.me,id,latest.round,latest.ext,sessionId);
        if(now.revision!==c.revision)stale();
        if(dealing){
          if(proposal)applyProposal(now,proposal);
          else if(mode==="sign")signOath(now,str(body.draftId));
          else withdrawProposal(now,str(body.draftId));
          changed=now;
          const {threads,npcEvents,links}=now.ext;
          return {saveSheets:true,patch:{threads,npcEvents,links}};
        }
        if(trading){
          const {card,ext,round,name,me}=now;
          const cap=card.battleCaptive;
          const quote=captiveQuotes(now,id).find(q=>q.venue===venue);
          if(!quote?.buyer)fail(quote?.reason||"掌柜不在此处。",409);
          const {buyer,price,available}=quote;
          if(mode==="sell"){
            const receipt=cap.quote;
            if(!available || !receipt || receipt.sessionId!==sessionId || receipt.round!==round ||
               receipt.venue!==venue || receipt.price!==price || receipt.buyer!==buyer ||
               body.price!==price || body.buyer!==buyer)fail("买家或出价已变，请重新问价。",409);
            const sale=settleCaptiveSale(now,{id,venue,buyer,price},round,world);
            result.sold=true;result.message=sale.msg;
            return {saveSheets:true,patch:sale.patch,stateWrites:[{id:stateId,items:sale.items}]};
          }
          const who=[me,name,buyer];
          cap.witnesses=[...new Set([...captiveKnownBy(card,ext.npcEvents),...who])];
          cap.quote=available?{sessionId,round,venue,buyer,price}:null;
          const line=me+"带着抓获的"+name+"向"+buyer+"问价，"+buyer+(available?"愿出"+price+currency+"接手。":"拒收。");
          ext.npcEvents=appendEvent(ext.npcEvents,{kind:"witness",who,knownBy:who,line,round,weight:"notable",seed:ext.npcEvents?.length||0});
          rememberSource(card,ext.npcEvents.at(-1));
          result.quote=quote;
          changed=now;
          return {saveSheets:true,patch:{npcEvents:ext.npcEvents}};
        }
        if(!plan){
          const {me,name,round,ext}=now;
          releaseCaptive(sheets,now.items,me,id,round,me+"解缚放人。");
          keepReleasePromise(ext,me,name);
          ext.npcEvents=appendEvent(ext.npcEvents,{kind:"deed",line:me+"放走了"+name+"。",who:[me,name],knownBy:[me,name],weight:"notable",round});
          result.released=true;
        }else{
          const out=applyCaptiveTalk(now,plan);
          changed=now;
          result.notes=out.notes;
          result.fallback=out.fallback;
        }
        return {saveSheets:true,patch:captiveTalkPatch(now.ext),stateWrites:[{id:stateId,items:now.items}]};
      }}
    }));
    // 交互和问价都会改变版本。复用事务提交后的标准化账本，连续操作无需重新开卡。
    if(changed){
      const updated=context(changed.sheets,changed.items,c.me,id,changed.round,saved.ext,sessionId);
      result.card=view(updated,currency,sagaId);
    }
    return NextResponse.json(result);
  }catch(e){return failure(e)}
}
