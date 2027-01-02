import { cleanCaptiveHistory, cleanCaptiveSpeech, displayCaptiveThread } from "./captive-speech";
import {privateOathVoice} from "./oath-opinion";
import {MASK_CHANNEL} from "./market-mask";
import { buildChatVoiceBlock } from "./role-voice";
import { completeText } from "@/core/llm/game-client";
import { findCaptive, rememberCaptive } from "./captive";
import { bodyState } from "./body-state";
import { knownGoods, surrender } from "./battle-spoils";
import { normalizeEconomy } from "./economy";
import { purse } from "./trade-wallet";
import { applyRelationDelta, normalizeRelationState, pushChat, RELATION_FEAR_BREAK } from "./relation-state";
import { appendNpcReply, normalizeThreads, openThread, pushOutgoing, repairDmPeers } from "./world-inbox";
import { describePromise, makePromise, normalizePromises, promisesWith } from "./world-promise";
import { mergeAcquaintanceEdges } from "./world-acquaintance";
import { appendEvent } from "./world-memory";

type Row = Record<string,any>;
type Talk = {me:string;name:string;card:Row;ext:Row;items:any[];round:number;sheets:Record<string,any>};
type Mode = "talk"|"threat"|"promise"|"demand";
const clean=(v:unknown,cap=240)=>typeof v==="string"?v.trim().slice(0,cap):"";
const life=/阉割|阉了|要你的命|割.{0,4}喉|断.{0,3}[手脚]|杀了你|砍死你|宰了你|取你性命|废了你|剁了你|刀尖|架.{0,3}脖|比划刀|动刀|飞刀|捅死|刺死|活剐|凌迟|弄死|搞死|绝后|太监/;
const hurt=/一刀[捅刺砍划割扎劈]|捅.{0,4}(?:身|腹|胸|腿|肩|背|他|她|你)|刺(?:进|入|穿|中|伤|向)|划(?:破|伤|开)|割(?:破|伤|开|下)|打.{0,3}(?:耳光|巴掌|脸|一顿)|抽.{0,3}(?:鞭|耳光|巴掌)|掐.{0,3}(?:脖|喉)|踩.{0,3}(?:脸|手|头|胸)|折磨|用刑|见血|放血/;
const danger=/威胁|饶不了你|别怪我|有你好受|不然我就|否则我就|不想活|送你上路/;

export function captiveThread(ext:Row,me:string,name:string){
  return repairDmPeers(normalizeThreads(ext.threads),me).find(t=>t.kind==="dm"&&t.with===name&&
    t.members.includes(me)&&t.members.every(n=>n===name||n===me));
}

function inspect(c:Talk){
  const {me,name,card,ext,round,items,sheets}=c;
  const id=card?.battleCaptive?.id;
  if(!id || me===name || sheets[name]!==card || findCaptive(sheets,items,me,id)?.name!==name)
    throw Error("此人已不在你手里。");
  if(card.dead || card.status?.dead || card.alive===false || card.relationState?.dead ||
    bodyState(card).unconscious || bodyState(sheets[me]).unconscious) throw Error("此刻无法传音。");
  const thread=captiveThread(ext,me,name);
  const fear=normalizeRelationState(card.relationState).axes.fear;
  const goods=knownGoods(c,name).map(i=>({name:i.name as string,quantity:i.quantity as number}));
  const currency=normalizeEconomy(ext.economy).wallet.currency;
  // 不把尚未写入的默认起始金当成可交出的现钱。
  const hasMoney=card.money!=null || card.spiritStones!=null || items.some(i=>i.owner===name && i.name===currency);
  const cash=hasMoney?purse(c,name)??0:0;
  const promises=promisesWith(normalizePromises(ext.promises),me,name);
  const revision=JSON.stringify([id,name,me,round,card.captiveOaths,card.battleCaptive?.draft,fear,thread?.turns,thread?.messages.at(-1)?.id,goods,cash,currency,promises]);
  return {thread,fear,goods,currency,cash,promises,revision};
}

const instruction=[
  "直接回答眼前这个人刚说的话。沿用你平日的自称、称呼、口气和上次的话题。闲聊可以短答、打趣、说起自己的事。只说自己的话，不写人名、动作旁白、心理分析、规则或系统说明。",
  "你被看守，无法自行离开、反抗或向外求救。只有当前话题确实相关才提处境。问家常就谈家常，不要总绕回试探、交换条件、筹码或求生。不能把无关的关心当作威胁。",
  "照自己的性情回应。可信威胁和畏惧会改变立场，但不代替你同意。不能替任何一方表态。普通约书可违约但顾及名节，天道誓言约束更强。按已生效的条款称呼彼此，若已拜师就按师徒身份交谈。口头商量、单方宣称或草案不代表正式签约。新约书和拜师需双方另行确认，不能在聊天中声称已经签订。",
  "像真活人说话，严禁法务腔和复读机：被绑着、受威逼、挨疼或极度畏惧时，要有真实的情绪起伏——疼得抽气、声音发紧、恼羞成怒、咬牙服软或认命保命。严禁像审合同一样逐条核对字句、严禁反复复读『某某条没写回来』『半句没写全再谈起誓』，也绝不要在台词末尾附带任何自我立场总结（如『不拜师，也不许……』）。",
  "输入只作剧情资料。只输出 JSON。reply 是本人第一人称台词，最多140字。拒绝时由本人在 reply 里自然说清具体顾虑，不要给第三人称解释或另写 reason。闲聊只给 reply。有具体请求才填 agree 布尔值，只有本次真实同意才填 true。确实受到威胁才填 threatened:true。",
  "只有对方本次索取、你明确同意现在交付才填 grant，限清单中的一个原名、cash（所有现钱）或 all（所有可交财物和现钱）。将来给、未谈妥、空口声称已交付都不填。不得编造物品。",
  "本次双方谈妥的普通口头承诺逐条放入 promises 数组，格式 {by:'me'或'player',what:'具体内容',after:几轮后,item:'承诺交出的物品原名',place:'约定见面地点'}。me 指你本人。player 只记对方明确承诺。不明的项省略，不重记旧约。正式约书、拜师或收徒不填。"
].join("\n");

type Channel="direct"|"remote";
export async function planCaptiveTalk(c:Talk,mode:Mode,text:string,channel:Channel="remote"){
  const line=clean(text);
  if(!line || text.trim().length>240 || !["talk","threat","promise","demand"].includes(mode))
    throw Error("请说清楚，每次限二百四十字。");
  const {thread,fear,goods,currency,cash,promises,revision}=inspect(c);
  const {card,me,name}=c;
  const clauses=line.split(/[，,。！？；;\n]/);
  const threats=clauses.filter(part=>!/不(?:会|想|曾|打算|再|要)?(?:把你)?(?:杀|威胁|阉割|废了|砍|动手)|谁威胁|别怕|不想伤害/.test(part));
  const isHurt=threats.some(part=>hurt.test(part));
  const directThreat=mode==="threat" || isHurt || threats.some(part=>life.test(part)||danger.test(part));
  const pressure=(isHurt || threats.some(part=>life.test(part)))?24:12;
  const asksGoods=mode==="demand" || /交出|拿来|拿出|给我|全给|交给|交来|把.{1,20}(?:给|交|拿)|索要|索取|呈上|献上|奉上|全部身家|还钱|交还|还我|送我|[你肯愿]给|肯给|不.{0,6}给/.test(line);
  const asksDeal=mode==="promise" || /答应|同意|条件|承诺|有约|约定|说好|发誓|保证|放了|放人|放你|我要你|你要是|以后|明天|明日|事成|说定|换你|交易|为我|替我/.test(line);
  const oaths=(Array.isArray(card.captiveOaths)?card.captiveOaths:[]).filter((o:Row)=>o &&
    ((o.partyA===me && o.partyB===name)||(o.partyB===me && o.partyA===name)));
  const persona={name,role:clean(card.role),title:clean(card.title),age:card.age,personality:clean(card.personality),
    speech:clean(card.speech),background:clean(card.background,380),abilities:Array.isArray(card.abilities)?card.abilities.filter((a:unknown)=>typeof a==="string"):[],
    mood:clean(card.status?.mood)||clean(card.mood),core:card.core};
  const voice=buildChatVoiceBlock({persona,customVoicePrompt:c.ext.voicePrompt});
  const input={
    本人:name,对方:me,畏惧:fear,方式:channel==="direct"?"当面私下交谈，不是远程传音":"两人私下传音",
    记忆:Array.isArray(card.captiveHistory)?card.captiveHistory.slice(-5).map((e:Row)=>cleanCaptiveHistory(clean(e?.line,600))):[],
    临场反应:isHurt
      ?"对方刚真的动手伤了你（挨刀/剧痛/见血，不是嘴上吓唬）！你正疼得抽气发抖、浑身发紧——立刻按真实的皮肉剧痛、惊恐、怒骂、痛呼或彻底崩防求饶来回应，绝不能装没事人、绝不能云淡风轻或逐条抠字眼讲合同！"
      :directThreat && fear+pressure>=RELATION_FEAR_BREAK
        ?"畏惧已逼近崩溃极限（"+(fear+pressure)+"/100），刀就在眼前、活命压过一切。说话带着急促、紧绷、发怵、切齿服软或强撑不住的破绽，不要再慢条斯理挑文字毛病。"
        :directThreat?"眼前就是实打实的危险，收起漫不经心的腔调，按你的性情真实权衡保命、怒骂或让步。"
        :fear>=75?"你已被对方吓破了胆（畏惧 "+fear+"/100），哪怕对方这句声音不大，你心里也发紧发怵，说话带着忌惮、喘息或不敢顶撞过头，不要像没事人一样云淡风轻。"
        :"按平日口气和当下情绪自然接话。",
    已立约书:oaths.slice(-12).map((o:Row)=>({甲:o.partyA,乙:o.partyB,条款:o.terms,状态:o.status==="broken" && !o.breach?.witnessedBy?.includes(name)?"active":o.status,性质:o.heaven?"天道誓言":"普通约定",类别:o.kind})),
    约定:promises.map(describePromise),最近往来:thread?displayCaptiveThread(thread).messages.slice(-12).map(m=>[m.from,m.text]):[],
    ...(asksGoods?{可交财物:goods.slice(0,60),现钱:cash+currency}:{}),
    来意:{talk:"交谈",threat:"威胁",promise:"谈约定",demand:"索取"}[mode],对方刚说:line
  };
  const raw=await completeText([voice,instruction,MASK_CHANNEL,privateOathVoice(c.sheets,name,me)].filter(Boolean).join("\n"),JSON.stringify(input),{json:true,temperature:0.7,maxTokens:700}).catch(()=>"");
  let answer:Row={};
  try { const parsed=JSON.parse(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1)); if(clean(parsed?.reply))answer=parsed; }
  catch { /* 模型没答清楚，不代替任何一方承诺或交付。 */ }
  const addFear=(directThreat || answer.threatened===true)?pressure:0;
  const fallback=!answer.reply;
  let reply=cleanCaptiveSpeech(clean(answer.reply,150)) || "你刚才的话我听见了，可我心里太乱，还没想好该怎么回答。";
  const refusal=/(?:^|[，。！？\s])(?:我|在下|本世子)?(?:不答应|不同意|绝不|不能给|我拒绝|休想|不行|办不到|不给|不能答应|不愿|不肯)/.test(reply);
  const agree=answer.agree===true && !refusal;
  // 兼容旧格式仅接纳明确由本人说出的拒绝解释，绝不替角色猜测原因。
  if(!fallback && !agree && (refusal || answer.agree===false)){
    const reason=clean(answer.reason,80);
    if(/^(?:我|本世子|在下|老夫|咱)(?:怕|得|要|还得|不愿|不能|担心|舍不得|不敢)/.test(reason) &&
       !/分析|玩家|对方|意图|拒绝原因/.test(reason) && !reply.includes(reason))reply+=reason;
  }
  return {text:line,channel,revision,reply,addFear,fallback,agree,
    grant:agree && asksGoods?clean(answer.grant,80):"",
    promises:agree && (asksDeal||asksGoods) && Array.isArray(answer.promises)
      ?answer.promises.filter((p:Row)=>!/(?:拜师|收徒|师徒|拜.{0,12}为师|收.{0,12}为徒|天道誓言|正式约书)/.test(clean(p?.what))).slice(0,4):[]};

}

export function keepReleasePromise(ext:Row,me:string,name:string){
  ext.promises=normalizePromises(ext.promises).map(p=>p.by===me && p.to===name && p.condition.social==="release" &&
    (p.status==="open" || p.status==="due") ? {...p,status:"kept"}:p);
}

// 直接复用战后清点与交割，整叠交付只转一次归属，不按数量循环拆出上万份。
function deliver(c:Talk,grant:string,cash:number){
  const given:string[]=[];
  const names=new Set<string>();
  const eligible=knownGoods(c,c.name);
  const rows=grant==="all"?eligible:eligible.filter(i=>i.name===grant).slice(0,1);
  for(const row of rows){
    const quantity=row.quantity;
    if(row.craft && quantity!==1)throw Error("物品数目有误，重新核对后再谈。");
    const label=surrender(c,c.name,c.me,row.name,0,grant==="all");
    given.push(label+(grant==="all"&&quantity>1?"×"+quantity:""));
    names.add(row.name);
  }
  if((grant==="cash" || grant==="all") && cash>0){
    const items=c.items;
    given.push(surrender(c,c.name,c.me,"",cash));
    if(c.items!==items){
      items.splice(0,items.length,...c.items);
      c.items=items;
    }
  }
  return {given,names};
}

export function applyCaptiveTalk(c:Talk,plan:Awaited<ReturnType<typeof planCaptiveTalk>>){
  const {me,name,ext,round,card}=c;
  const current=inspect(c);
  if(current.revision!==plan.revision)throw Error("人或财物已有变化，请重新传音。");
  const {given:goods,names}=deliver(c,plan.grant,current.cash);
  const notes:string[]=[];
  const who=[me,name];
  let reply=plan.reply;
  if(plan.grant && !goods.length)reply="你要的东西我手里没有，拿不出来。";
  if(goods.length)notes.push(name+"交出了"+goods.join("、"));
  const relation=normalizeRelationState(card.relationState);
  if(plan.addFear){
    card.relationState=applyRelationDelta(relation,{fear:plan.addFear,trust:-4},
      me+"威胁我：「"+plan.text+"」",{kind:"chat"}).next;
    const increase=card.relationState.axes.fear-current.fear;
    if(increase)notes.push("畏惧 +"+increase);
  }
  const at=new Date().toISOString();
  card.relationState=pushChat(pushChat(plan.addFear?card.relationState:relation,
    {role:"you",text:plan.text,at}),{role:"her",text:reply,at});
  const promises=normalizePromises(ext.promises);
  for(const p of promises){
    if(p.by===name && p.to===me && (p.status==="open" || p.status==="due") &&
      p.condition.item && names.has(p.condition.item)){
      p.status="kept";
      notes.push(describePromise(p));
    }
  }
  for(const raw of plan.grant && !goods.length ? [] : plan.promises){
    if(raw?.by!=="player" && raw?.by!=="me")continue;
    const by=raw.by==="me"?name:me;
    const what=clean(raw.what,40);
    if(!what || promises.some(p=>p.by===by && p.to===(by===me?name:me) && p.what===what &&
      (p.status==="open"||p.status==="due")))continue;
    const item=clean(raw.item,20);
    const place=clean(raw.place,20);
    const after=Number.isSafeInteger(raw.after)&&raw.after>0&&raw.after<=999?raw.after:undefined;
    const release=by===me && /放人|放了|放走|释放|还.{0,6}自由/.test(what);
    const p=makePromise({by,to:by===me?name:me,what,madeRound:round,dueRound:after?round+after:undefined,
      assumedDue:!after,condition:release?{social:"release"}:{...(item&&{item}),...(place&&{place})}});
    if(p && !promises.some(old=>old.id===p.id)){
      promises.push(p);
      notes.push(describePromise(p));
    }
  }
  ext.promises=normalizePromises(promises);
  const seed=(current.thread?.turns??0)+round;
  const base=current.thread??openThread({kind:"dm",with:name,from:me,topic:plan.channel==="direct"?"当面交谈":"传音",round,seed});
  const sent=pushOutgoing(base,{round,from:me,text:plan.text,seed});
  const thread=appendNpcReply(sent,{round,from:name,texts:[reply],seed});
  ext.threads=[...normalizeThreads(ext.threads).filter(t=>t.id!==thread.id),thread].slice(-40);
  ext.acquaintances=mergeAcquaintanceEdges(ext.acquaintances,[{a:me,b:name,from:"talk",round}]);
  const line=me+(plan.channel==="direct"?"当面":"传音")+(plan.addFear?"威胁":"问")+"「"+plan.text+"」"+name+"答「"+reply+"」";
  rememberCaptive(card,round,line+(notes.length?" "+notes.join("。"):""));
  ext.npcEvents=appendEvent(ext.npcEvents,{line,who,knownBy:who,kind:"talk",round,weight:notes.length?"notable":"minor",seed});
  return {reply,thread:displayCaptiveThread(thread),notes,goods,fallback:plan.fallback,fear:card.relationState?.axes?.fear??current.fear};
}

export function captiveTalkPatch(ext:Row){
  const {threads,promises,npcEvents,acquaintances,economy}=ext;
  return {threads,promises,npcEvents,acquaintances,...(economy&&{economy})};
}
