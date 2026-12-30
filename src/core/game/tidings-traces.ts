import type {CraftContext} from "./workshop";
import type {WorldEvent} from "./world-events";
import {workshopCity} from "./workshop-site";
import {cityOfStop, workshopLocal} from "./workshop-presence";
import {normalizeClock} from "./world-clock";
import {purse,pay} from "./trade-wallet";
import {arrival,faceName,heardHere,instant,ledger,matchWords,originate,speech,tell,type Word} from "./tidings-network";

function local(c:CraftContext,name:string,city:string){
  return workshopLocal(c,{city,keeper:"",kind:"sword"},name,normalizeClock(c.ext.clock).day);
}
const associated=(c:CraftContext,listener:string,who:string)=>{
  const relation=c.sheets[listener]?.relations?.[who];
  return Number(relation?.level??relation)||0;
};
const legal=(s:unknown):s is string=>typeof s==="string"&&!!s.trim()&&s.length<66&&!/wf:|field:|order:|[|<>\r\n]/i.test(s);

/** 只按听者能识别的来源估计可信程度。传播人数和后台实情均不参与。 */
export function credibility(c:CraftContext,r:Word,listener:string,from:string){
  const label=faceName(c,from);
  const familiarity=label===from?Math.max(-3,Math.min(3,associated(c,listener,from))):-1;
  const line=matchWords(speech(r,from,instant(c)));
  const sources=new Set(heardHere(c,listener).filter(x=>x!==r&&x.event&&matchWords(speech(x,listener,instant(c)))===line)
    .map(x=>arrival(x,listener,instant(c))?.voice||x.voice));
  const sign=/听人|据说|转告|不敢肯定/.test(speech(r,from,instant(c)))?-1:0;
  return Math.max(0,Math.min(6,3+familiarity+Math.min(2,sources.size)+sign));
}

function currentStatus(c:CraftContext,place:string){
  const events=(c.ext.worldEvents??[]) as WorldEvent[];
  for(let i=events.length-1;i>=0;i--){
    const event=events[i];
    if(!event||event.round>c.round||event.place!==place||event.authored)continue;
    const effect=event.effects?.find(e=>e.path==="place."+place+".status");
    if(effect&&typeof effect.value==="string")return {event,status:effect.value};
  }
}
const resource=(s:string)=>/矿脉|矿场|铜矿|铁矿|灵矿|银矿|金矿|矿洞|出矿/.test(s)&&
  !/耗尽|采尽|封死|封山|废弃|坍塌|没发现|未发现|传闻|谎|造假|疑似|假矿/.test(s);
const absent=(card:Record<string,any>)=>!!(card.missing||card.status?.missing||card.relationState?.missing);
const address=(s:Record<string,any>)=>s?.status?.location||s?.location||s?.city||s?.place||"";

/** 以真实交割、同地朋友失联、已知地点效果为入口。永不把事件正文、幕后愿望或背包整段交给听者。 */
export function captureTraces(c:CraftContext){
  const before=c.ext.tidings?.serial||0;
  const city=workshopCity(c.ext),names=Object.keys(c.sheets);
  const seen=new Set<string>();
  const add=(r:Omit<Word,"key"|"edges"|"at"|"voice">)=>{
    if(!legal(r.actor)||!legal(r.place)||!legal(r.city)||!legal(r.target?.name))return;
    if(c.ext.tidings?.records?.some((x:Word)=>x.actor===r.actor&&x.event===r.event))return;
    const row=originate(c,{...r,voice:faceName(c,r.actor)});
    // 有直接来往的收信人，才会收到此人主动托带的消息。
    const to=Object.keys(c.sheets[r.actor]?.relations||{}).find(n=>n!==r.actor&&n!==c.me&&associated(c,r.actor,n)>0&&
      local(c,n,r.city)&&!absent(c.sheets[n]));
    if(to){
      const net=ledger(c),at=instant(c);
      if(net.jobs.length<80)net.jobs.push({kind:"carry",key:row.key,who:r.actor,to,city:r.city,at,due:at+2});
    }
  };
  for(const row of c.items.slice(-120)){
    if(row.craft||row.hidden||row.damaged||row.bound||row.manorTitle||row.residentId||row.category==="currency"||
       !Number.isSafeInteger(row.quantity)||row.quantity<2||!row.owner||!row.from||row.from===row.owner||
       !row.fromRound||row.fromRound>c.round||row.fromRound<c.round-1||!legal(row.name))continue;
    const shop=c.sheets[row.from];
    if(!shop||!/商|掌柜|药|店|行|货|铺/.test(shop.role||"")||!local(c,row.from,city)||
      !(row.owner===c.me||local(c,row.owner,city)))continue;
    const place=address(shop)||city;
    add({event:["lot",row.fromRound,row.from,row.name,row.owner].join("/"),actor:row.from,city,place,open:true,
      claim:"一口气售出好些「"+row.name+"」，这几日怕是难补货。",
      target:{kind:"goods",id:"lot/"+row.fromRound+"/"+row.from,name:row.name,keeper:row.from}});
  }
  for(const missing of names){
    const s=c.sheets[missing];
    if(missing===c.me||!s||!absent(s)||s.dead||cityOfStop(c,address(s))!==city)continue;
    const friend=names.find(n=>n!==c.me&&n!==missing&&associated(c,n,missing)>0&&local(c,n,city));
    if(!friend)continue;
    const who=faceName(c,missing);
    add({event:"absent/"+missing+"/"+(s.missingSince||s.status?.missingSince||city),actor:friend,city,place:city,open:true,
      claim:"这些天一直没见到"+who+"，托人寻过了。你可曾碰到？",target:{kind:"person",id:missing,name:who}});
  }
  const events=(c.ext.worldEvents??[]) as WorldEvent[];
  for(const ev of events.slice(-60).reverse()){
    if(!ev||!legal(ev.place)||seen.has(ev.place)||cityOfStop(c,ev.place)!==city)continue;
    seen.add(ev.place);
    const site=currentStatus(c,ev.place);
    if(!site||!resource(site.status)||!Array.isArray(site.event.knownBy))continue;
    const witness=site.event.knownBy.find(n=>n!==c.me&&local(c,n,city));
    if(!witness)continue;
    add({event:"site/"+site.event.id,actor:witness,city,place:ev.place,open:true,
      claim:ev.place+"有刚凿下的矿石，还沾着湿土。",target:{kind:"site",id:site.event.id,name:ev.place}});
  }
  return (c.ext.tidings?.serial||0)!==before;
}

export function watchAt(c:CraftContext,place:string,city=workshopCity(c.ext),at=instant(c)){
  const posts=ledgerIfAny(c);
  const guard=posts.find(p=>p.city===city&&p.place===place&&p.at<=at&&at<p.until&&local(c,p.guard,city));
  return guard?faceName(c,guard.guard)+"守在入口，脚边多了几根新钉的木桩。":"";
}
function ledgerIfAny(c:CraftContext){
  return (c.ext.tidings as ReturnType<typeof ledger>|undefined)?.posts??[];
}
export function siteFinding(c:CraftContext,r:Word){
  const site=currentStatus(c,r.place);
  if(!site||!resource(site.status))return "到了"+r.place+"，已经没见到能采的矿石。";
  return "在"+r.place+"找到裸露的矿层。"+watchAt(c,r.place,r.city);
}
/** 真有开采条件才肯派人；委托查证与自行占据是两件不同的事。 */
export function station(c:CraftContext,r:Word,who:string,at:number){
  if(r.target?.kind!=="site"||!local(c,who,r.city)||watchAt(c,r.place,r.city,at)||!resource(currentStatus(c,r.place)?.status||""))return;
  const roster=c.sheets[who],posts=ledgerIfAny(c).filter(p=>p.until>at);
  if(posts.length>=24||!/商|掌柜|家主|帮主|长老|宗主|掌门|管事|首领/.test(roster.role||""))return;
  const guard=Object.keys(roster.relations||{}).find(n=>n!==c.me&&n!==who&&associated(c,who,n)>0&&local(c,n,r.city)&&
    !posts.some(p=>p.guard===n)&&/护卫|镖|刀客|家丁|守卫|弟子|门人/.test(c.sheets[n]?.role||""));
  if(!guard||(purse(c,who)??0)<6||purse(c,guard)===null)return;
  pay(c,who,guard,6,"看守矿口");
  ledger(c).posts=[...posts,{city:r.city,place:r.place,guard,at,until:at+12}];
  const line="有人在"+r.place+"入口扎下木桩，开始轮班看守。";
  const wr=originate(c,{actor:guard,voice:faceName(c,guard),open:true,city:r.city,place:r.place,event:"guard/"+r.key+"/"+at,claim:line,at});
  tell(c,wr,guard,who,{kind:"report",at,open:true});
  return line;
}
