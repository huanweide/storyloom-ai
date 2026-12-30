import { canDisclose, matchesQuestion, sensitivity } from "./tidings-discretion";
import { appendEvent } from "./world-memory";
import { normalizeEconomy } from "./economy";
import { towerView } from "./rain-tower";
import { visitView } from "./town-visit";
import { streetAlive } from "./town-residents";
import { advanceClock, normalizeClock } from "./world-clock";
import { rainPost, workshopLocal } from "./workshop-presence";
import { workshopCity } from "./workshop-site";
import { isSelfOwner } from "./trade-bag";
import { profile, actOnNews, advanceTidings, investigate, sendOn as sendByWord } from "./tidings-moves";
import { arrival, canRetell, cleanWord, matchWords, faceName, heard, heardHere, hearsay, instant, originate, reach,
  recordWords, reveal, speech, tell, type Word } from "./tidings-network";
import { credibility } from "./tidings-traces";
import { pay,purse } from "./trade-wallet";
import type { CraftContext } from "./workshop";

export type NewsContext = CraftContext & {session:string;relations?:Record<string,unknown>};
export type NewsMode="room"|"broker"|"host"|"book";
export type NewsAction={op:string;person?:string;key?:string;text?:string};
export function availableSpeakers(c:NewsContext,mode:NewsMode) {
  const v=visitView(c.ext,c.me,c.sheets);
  const city=workshopCity(c.ext);
  const tower=v.v.venue==="brothel"?towerView(c):undefined;
  const gate=mode==="broker"||mode==="host";
  if(gate&&(!tower?.upper||mode==="host"&&!tower.upper.audience))throw Error("帘子还没掀开。");
  const closed=v.closed||v.entry.outside||v.entry.infiltrated||!!v.v.night.scene||v.watch.held||v.watch.guard||!!c.ext.journey;
  const allowed=(n:string)=>{
    const a=Object.hasOwn(c.sheets,n)&&c.sheets[n];
    const located=a&&(a.status?.location||a.location||a.city||a.place);
    const post=a?.craftPost?.endsWith?.("/cloth")?"cloth":"sword";
    const keeper=a?.craftPost||c.ext.workshops?.shops?.some((s:{keeper:string})=>s.keeper===n);
    const here=!located||c.ext.partyMembers?.includes(n)||workshopLocal(c,{city,kind:post,keeper:keeper?n:""},n,v.clock.day);
    return !closed&&here&&a&&streetAlive(a)&&!a.missing&&!a.status?.missing&&!a.away&&!a.unavailable&&!a.travelling&&!a.status?.dead&&!a.status?.imprisoned&&!a.imprisoned&&!a.status?.away&&!a.absent&&
      !isSelfOwner(n,[c.me])&&!a.trainingState?.fainted&&!v.sleeping.includes(n)&&!a.rainCareer?.seat;
  };
  // 上层验当前这一次准入，只有实际在职且可以接洽的人出现。
  if(gate){
    const permitted=Object.keys(c.sheets).filter(n=>{
      const a=c.sheets[n];
      const role=String(a?.role||"");
      return allowed(n)&&rainPost(c,n,city)&&workshopLocal(c,{city,kind:"sword",keeper:""},n,v.clock.day)&&
        (mode==="host"?a.origin==="rain-inner" && a.rainIdentity==="shenzhaowei" &&
          /^(?:听雨楼[ ·]*)?楼主$/.test(role):/^(?:听雨楼[ ·]*)?(账房|掮客|掌事)$/.test(role));
    });
    return {city,place:mode==="broker"?"情报阁":"楼主内室",names:permitted};
  }
  const place=v.v.venue==="merchant-street"&&v.v.room==="sword"?"锻造坊":
    v.v.venue==="merchant-street"&&v.v.room==="cloth"?"制衣坊":v.place||city;
  const names=(!c.ext.townVisit||tower&&tower.place!=="floor")?[]:v.people.filter(n=>(!tower||tower.roster.includes(n))&&allowed(n)&&
    !(v.v.venue==="brothel"&&(/楼主|账房/.test(c.sheets[n]?.role||"") || c.sheets[n]?.origin==="rain-inner")));
  return {city,place,names};
}
function valuable(c:NewsContext,r:Word,who:string){
  const p=profile(c,who);
  const word=speech(r,c.me,instant(c));
  const detail=word.replace(/[。，？？！\s]/g,"").length;
  if(detail<5||matchWords(word).length<4||/[吗呢？?]$/.test(word)&&!r.event||heard(r,who)||arrival(r,c.me,instant(c))?.partial)return 0;
  if(!p.trade&&p.appetite<2&&!p.artisan)return 0;
  if(r.actor===c.me&&!/货|药|矿|剑|刀|人|城|渡|追|山|宝|秘|令|宗|门|商|失踪|去向|发现|买|求|收|卖|招|山洞|灵|埋|会|钱|租/.test(word))return 0;
  if(hearsay(c.ext,who).some(x=>x.event&&x.event===r.event||matchWords(speech(x,who))===matchWords(word)))return 0;
  const trust=credibility(c,r,who,c.me);
  if(reach(r)>12||trust<1)return 0;
  const value=Math.max(1,Math.floor((p.appetite*4+Math.min(6,detail/8)+trust-3)/(1+reach(r)/4)));
  return (purse(c,who)??0)>=value?value:0;
}
function privateView(c:NewsContext,mode:NewsMode) {
  const {names,place,city}=availableSpeakers(c,mode);
  const notes=heardHere(c,c.me).slice(-120).reverse();
  const goods=c.items.filter(i=>isSelfOwner(i.owner,[c.me])&&i.quantity===1&&!i.hidden&&i.craft&&
    !["intimate","underwear","hosiery"].includes(i.craft.slot)&&!i.damaged&&i.craft.durability>0&&
    c.items.filter(x=>x.craft?.id===i.craft!.id).length===1);
  const people=names.map((name,i)=>{
    const card=c.sheets[name];
    const p=profile(c,name);
    const role=cleanWord(String(card.role||"")).slice(0,22);
    const words=hearsay(c.ext,name).filter(r=>!heard(r,c.me)&&canDisclose(c,name,r,mode==="broker"||mode==="host"?mode:"talk")&&
      !notes.some(m=>m.event&&m.event===r.event&&m.actor===r.actor||matchWords(speech(r,name))===matchWords(speech(m,c.me,instant(c))))).slice(-8).reverse();
    const offers=words.map((r,k)=>({word:r,key:"o"+i+"-"+k,price:Math.max(2,Math.ceil(12/reach(r))+(p.trade?2:0)),
      lead:reach(r)>2?"辗转听来的一句话":r.actor===name?"亲口说的一桩见闻":"才送到的一句话"}));
    const bids=notes.flatMap((r,k)=>{const price=valuable(c,r,name);return price?[{key:"n"+k,price}]:[]});
    return {name,id:"p"+i,role,offers,bids,hirePrice:p.dispatch?6:undefined};
  });
  return {city,place,notes,goods,people};
}
export function projectNews(c:NewsContext,mode:NewsMode) {
  const {place,notes,goods,people}=privateView(c,mode);
  const {currency,amount:balance}=normalizeEconomy(c.ext.economy).wallet;
  return {place,currency,balance,
    people:people.map(p=>({id:p.id,name:faceName(c,p.name),role:faceName(c,p.name)===p.name?p.role:"过客",hirePrice:p.hirePrice,bids:p.bids,
      offers:p.offers.map(x=>({key:x.key,lead:x.lead,price:x.price}))})),
    notes:notes.map((r,i)=>{
      const claim=speech(r,c.me,instant(c)),edge=arrival(r,c.me,instant(c));
      const via=[...new Set(r.edges.filter(e=>e.to===c.me&&e.at<=instant(c)&&e.via).map(e=>e.via!))];
      return {key:"n"+i,claim,source:edge?.voice??"自己说过",via,place:claim.includes(r.place)?r.place:""};
    }),
    goods:goods.map((g,i)=>({key:"g"+i,name:g.name}))};
}
function freshBid(c:NewsContext,r:Word,who:string,n:number){
  if(!n||!Number.isSafeInteger(n)||valuable(c,r,who)!==n)throw Error("对方不愿再出价。");
  pay(c,who,c.me,n,"买去一条消息");
  tell(c,r,c.me,who,{kind:"sell",cost:n,open:true});
  actOnNews(c,r,who,"seek");
  return faceName(c,who)+"把"+n+normalizeEconomy(c.ext.economy).wallet.currency+"放在桌上，记下了你的话。";
}
function action(c:NewsContext,b:NewsAction,mode:NewsMode){
  const v=privateView(c,mode);
  const person=v.people.find(p=>p.id===b.person);
  const note=v.notes.find((_,i)=>"n"+i===b.key);
  if(b.op==="investigate"&&note){
    const room=visitView(c.ext,c.me,c.sheets);
    if(c.ext.journey||room.closed||room.entry.outside||room.entry.infiltrated||room.v.night.scene)throw Error("眼下不能在这里细查。");
    return investigate(c,note,v.place);
  }
  if(!person)throw Error("说话的人已经离开。");
  const {name:who}=person;
  const label=faceName(c,who);
  const text=cleanWord(b.text||"");
  const personProfile=profile(c,who);
  const offer=person.offers.find(o=>o.key===(b.op==="exchange"?b.text:b.key));
  if(b.op==="ask"||b.op==="tell"){
    if(!matchWords(text)||!b.text||b.text.length>160||/wf:|field:|\|/i.test(b.text))throw Error("换句话说吧。");
    const matching=person.offers.find(o=>matchesQuestion(text,o.word,who,instant(c)));
    const secret=/保密|单独|别外传|私下/.test(text)||mode==="host";
    // 问题可以被对方记住，但不能变成玩家自己的情报或可出售的事实。
    const sent=b.op==="tell"?recordWords(c,c.me,who,text,v.place,!secret):
      originate(c,{actor:c.me,voice:faceName(c,c.me),claim:text,city:v.city,place:v.place,open:false,event:"question:"+instant(c)+":"+who+":"+matchWords(text).slice(0,40)});
    if (b.op==="ask" && sent) tell(c,sent,c.me,who,{kind:"ask",open:false,voice:faceName(c,c.me)});
    if(!sent)throw Error("这句话没说清。");
    if(b.op==="tell"){
      if(!secret){
        const next=personProfile.contacts.find(n=>!heard(sent,n)&&n!==c.me);
        if(next)sendByWord(c,sent,who,next);
        if(personProfile.appetite>1)actOnNews(c,sent,who,"seek");
      }
      return label+"听完，把你最后一句又念了一遍。";
    }
    const choice=matching;
    if (!choice && sensitivity(text)) return label+"搁下茶盏：“这话，可不能逢人便说。”";
    if(!choice)return label+"摇头道：“这事我说不准。”";
    if(personProfile.trade&&!personProfile.artisan&&mode!=="host")return label+"压低声音：“要听原话，咱们先谈价。”";
    const r=choice.word;
    tell(c,r,who,c.me,{kind:"ask",voice:label,open:true});
    return label+"说：“"+speech(r,who)+"”";
  }
  if(b.op==="show"){
    const item=v.goods.find((_,i)=>"g"+i===b.key);
    if(!item?.craft)throw Error("你没有这件可展示的实物。");
    const r=originate(c,{event:"shown:"+item.craft.id+":"+who+":"+instant(c),actor:who,voice:label,
      city:v.city,place:v.place,open:false,claim:faceName(c,c.me)+"拿来一件「"+item.name+"」请我看过。",target:{kind:"held",id:item.craft.id,name:item.name}});
    if(personProfile.trade)actOnNews(c,r,who,"seek");
    const maker=item.craft.maker===who;
    if(maker)return label+"翻过来指着收口：“这道收口是我做的。”";
    if(personProfile.artisan&&personProfile.judge>=2){
      const worn=item.craft.durability<35;
      return label+(worn?"摸到一道裂痕：“已经吃不住力了。”":"抚过接缝：“还经得住用。谁经的手，我不敢认。”");
    }
    const trace=hearsay(c.ext,who).find(x=>x!==r&&x.target?.id===item.craft!.id&&canDisclose(c,who,x));
    if(trace){tell(c,trace,who,c.me,{kind:"talk",voice:label});return speech(trace,who)}
    return label+"端详了一会儿：“我看不出来。”";
  }
  if(b.op==="buy"&&offer){
    pay(c,c.me,who,offer.price,"买一段口信");
    tell(c,offer.word,who,c.me,{kind:"buy",cost:offer.price,voice:label});
    return label+"收了钱，轻声说：“"+speech(offer.word,who)+"”";
  }
  if(!note)throw Error("手里的消息对不上。");
  if(b.op==="sell")return freshBid(c,note,who,person.bids.find(bid=>bid.key===b.key)?.price??0);
  if(b.op==="exchange"&&offer&&!heard(note,who)&&!arrival(note,c.me,instant(c))?.partial&&speech(note,c.me).length>=5){
    tell(c,note,c.me,who,{kind:"exchange",open:true});tell(c,offer.word,who,c.me,{kind:"exchange",voice:label});
    actOnNews(c,note,who,"seek");return label+"回敬了一句话：“"+speech(offer.word,who)+"”";
  }
  if(b.op==="share"){
    if(!tell(c,note,c.me,who,{kind:"talk",open:true}))throw Error("对方已经听过了。");
    if(personProfile.appetite>1)actOnNews(c,note,who,"seek");
    return label+"点点头，记住了这句话。";
  }
  if(b.op==="trace"){
    const via=reveal(note,who,c.me,instant(c));
    if(!via&&!heard(note,who))tell(c,note,c.me,who,{kind:"ask",open:false});
    return via?label+"道：“最初是"+via+"告诉我的。”":label+"道：“这一层，我也说不明白。”";
  }
  if(b.op==="hire"&&person.hirePrice){
    if(!heard(note,who))tell(c,note,c.me,who,{kind:"ask",open:false});
    if(!actOnNews(c,note,who,"check"))throw Error("对方抽不开身。");
    pay(c,c.me,who,person.hirePrice,"托人打听");
    return label+"收起脚钱：“等我探过，再给你带话。”";
  }
  throw Error("这笔买卖谈不拢。");
}
export function deal(c:NewsContext,b:NewsAction,mode:NewsMode,advance=true){
  const copy=structuredClone(c);
  const who=b.person?privateView(copy,mode).people.find(p=>p.id===b.person)?.name:undefined;
  const msg=action(copy,b,mode);
  const participants=who?[copy.me,who]:[copy.me];
  const subject=faceName(copy,copy.me);
  const actions:Record<string,string>={tell:"传了口信",investigate:"查了一条消息",share:"说了一桩见闻",trace:"追问了消息来处",hire:"托人寻访",show:"出示了随身物件",sell:"卖了消息",buy:"买了消息",exchange:"交换了消息"};
  const line=(b.op==="ask"&&who?subject+"向"+faceName(copy,who)+"问起「"+cleanWord(b.text||"")+"」。":subject+(actions[b.op]||"问过一桩消息")+"。")+msg;
  copy.ext.npcEvents=appendEvent(copy.ext.npcEvents,{line,kind:"panel",weight:"minor",round:copy.round,who:participants,knownBy:participants});
  if(advance){copy.ext.clock=advanceClock(normalizeClock(copy.ext.clock),1);advanceTidings(copy)}
  Object.assign(c,{sheets:copy.sheets,ext:copy.ext,items:copy.items});
  return msg;
}
