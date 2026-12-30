import { portraitOrSilhouette } from "./portrait-library";
import { shouldAdmitCard } from "./character-admission";
import { memoryPolicyFor } from "./npc-profile-seed";
import { noteMention } from "./world-heard";
import { appendEvent } from "./world-memory";
import { clockIndex, formatCalendarClock, normalizeClock } from "./world-clock";
import { advanceFieldStories, alive, cooperationAt, present, rememberPerson, sendPerson, storiesOf, type LifeWorld, type Thread } from "./field-stories";
import type { Episode, LifeRequest } from "./field-generation";
import type { NarrativeLedger } from "./narrative/types";
import type { RelationMap } from "./relation-ledger";
import { nextPosition } from "./narrative/storyline";
import { tickAway, type Field, type Context } from "./field-story";
import { cleanPlaceName, registerPlace } from "./place-ledger";
import { knownDestinations } from "./travel-knowledge";
import { materializeCharacterPower, materializeFieldItem, validateRumorSubstance } from "./world-substance";
import { noteRumor, normalizeRumors } from "./world-rumor";
import { appendEvents, normalizeWorldEvents } from "./world-events";
import { noteIntel, readIntel } from "./world-intelligence";
import { guardianToCharacterSheet, normalizeWorldAutoState } from "./world-auto-events";

export type LifeLog = { ledger:NarrativeLedger; relations:RelationMap; prose:string[] };
const id = () => crypto.randomUUID();

export function waitingGround(here:string, region:string, ground:Episode["ground"]):Field {
  if (!ground || new Set([here,ground.near,ground.hidden]).size!==3 ||
      [ground.near,ground.hidden].some(n => cleanPlaceName(n)!==n || n in Object.prototype)) {
    throw Error("附近场景不完整，未扣时。");
  }
  const places=[here,ground.near,ground.hidden].map((name,i)=>({name,art:ground.art,intro:i?name:ground.intro}));
  return {
    id:id(),region,w:{title:here,places,people:[],things:[]},site:"p0",rev:1,tick:0,lastRound:0,
    echo:"",discovered:false,nearbyKnown:false,log:[],heard:[],notes:[],witnessed:{},actors:[],objects:[],
  };
}

function addToLine(log:LifeLog,t:Thread,round:number,ref:string,text:string,tag:string) {
  const ledger=log.ledger;
  let line=ledger.storylines.find(l=>l.id===t.id);
  if (!line && t.ongoing) {
    line={id:t.id,title:t.title,type:"side",origin:"npc",priority:"normal",visibility:"open",
      order:ledger.storylines.length,description:t.hook,hook:t.hook,cast:[],events:[],sevenElements:{},
      createdRound:round,updatedRound:round,status:"active",arcStage:"seed"};
    ledger.storylines.push(line);
  }
  if (!line || line.events.some(e=>e.sourceRefs.some(r=>r.type==="field"&&r.ref===ref))) return;
  line.events.push({id:"ev_"+id(),kind:"EVENT",title:tag,tag,content:text,position:nextPosition(line.events),
    round,role:"advance",sourceRefs:[{type:"field",ref}]});
  line.cast=[...new Set([...(line.cast||[]),...t.cast])].slice(0,8);
  line.updatedRound=round;
  line.hook=t.hook;
  if (t.closed) { line.status="completed";line.arcStage="resolved"; }
  else if (line.events.length>1 && line.arcStage==="seed") line.arcStage="rising";
  ledger.updatedRound=round;
}

function publish(w:LifeWorld,s:Field,log:LifeLog,t:Thread,ref:string,line:string,names:string[]) {
  const stamp=formatCalendarClock(normalizeClock(w.ext.clock),{compact:true});
  s.echo="";
  s.log.push({site:s.site,who:"",to:"",line:stamp+"　"+line});
  s.log=s.log.slice(-60);
  log.prose.push(line);
  t.history=[...t.history,line].slice(-16);
  addToLine(log,t,w.round,ref,line,t.title);
  // 离场行动在世界时钟结算时已经按各人视角写入。
  if (ref.startsWith("travel:") || ref.startsWith("death:")) return;
  w.ext.npcEvents=appendEvent(w.ext.npcEvents,{kind:"witness",knownBy:[w.me,...names],
    who:[w.me,...names],line,source:"panel",round:w.round,turnId:null,weight:"notable",seed:s.tick});
}

export function settleStories(w:LifeWorld,s:Field,log:LifeLog) {
  const stories=w.ext.fieldStories;
  if (!stories) return;
  advanceFieldStories(w);
  for (const receipt of stories.receipts.splice(0)) {
    const t=stories.threads.find(t=>t.id===receipt.story);
    if (!t) continue;
    if (log.ledger.storylines.find(l=>l.id===t.id)?.events.some(e=>e.sourceRefs.some(r=>r.ref===receipt.ref))) continue;
    for (const n of receipt.helped) {
      const before=log.relations[n]?.level || 0;
      log.relations[n]={level:Math.min(100,before+6),reason:receipt.line};
    }
    publish(w,s,log,t,receipt.ref,receipt.line,receipt.who);
  }
}

function createPerson(w:LifeWorld, request:LifeRequest, p:Episode["people"][number], taken:Set<string>) {
  const state=storiesOf(w.ext);
  if (p.name===w.me || taken.has(p.name) || Object.hasOwn(w.sheets,p.name) ||
      !shouldAdmitCard(p.name,{hasBrief:true})) throw Error("来人身份不明或与原档重名。");
  const leads=state.leads.filter(l=>l.name===p.name);
  if (leads.length) {
    const match=leads.find(l=>(!l.skill||p.skill.includes(l.skill)) && (!l.item||p.item===l.item) &&
      (p.background+p.memory).includes(l.from));
    if (!match || !p.arrival) throw Error("来人的身世、本领或来路与旧闻不符。");
  }
  const number=id();
  const history=[p.memory,...(p.arrival?[p.arrival]:[])];
  state.people.push({name:p.name,id:number,goal:p.goal,memories:history});
  const itemId="field-item:"+id();
  const item=materializeFieldItem({
    name:p.item,
    desc:p.use,
    owner:p.name,
    round:w.round,
    fieldItemId:itemId,
    kind:p.itemKind,
    rarity:p.itemRarity,
    source:p.use,
  });
  const card:Record<string,any>={
    name:p.name, actorId:"life:"+number,role:p.role,age:p.age,gender:p.gender,appearance:p.look,
    background:p.background,personality:p.personality,realm:p.realm||"",faction:p.faction||"",
    abilities:[p.skill],abilityLimits:{[p.skill]:p.limit},traits:[p.limit],importance:"core",
    location:request.place,status:{location:request.place},memoryPolicy:memoryPolicyFor("core"),
    experiences:history.map(text=>({chapter:request.chapter,title:p.role,text,round:w.round})),
    attire:{worn:{outer:{name:p.wear,slot:"outer",state:"worn"}},off:{},insertables:[]},
  };
  materializeCharacterPower(card,{
    realm:p.realm,
    arts:[{name:p.skill,limit:p.limit,grade:p.artGrade,mastery:p.artMastery,source:p.faction||p.role}],
    wear:p.wear,
    item,
    event:`现身${request.place}`,
  });
  w.sheets[p.name]=card;
  w.items.push(item);
  for (const other of [w.me,...new Set(leads.map(l=>l.from))]) {
    const [a,b]=[other,p.name].sort();
    if (!(w.ext.acquaintances??=[]).some(edge=>edge.a===a&&edge.b===b))
      w.ext.acquaintances.push({a,b,round:w.round,from:other===w.me?"seen":"event"});
  }
}

export function recordMentions(w:LifeWorld,story:string,line:string,cast:string[],mentions:Episode["mentions"]) {
  if (!mentions.length) return;
  const state=storiesOf(w.ext);
  const now=clockIndex(normalizeClock(w.ext.clock));
  for (const m of mentions) {
    if (m.name===w.me || !cast.includes(m.from) || !line.includes(m.quote) || !m.quote.includes(m.name) ||
        m.skill&&!m.quote.includes(m.skill) || m.item&&!m.quote.includes(m.item)) continue;
    if (state.leads.some(l=>l.name===m.name&&l.from===m.from&&l.quote===m.quote)) continue;
    state.leads.push({...m,heardBy:[...new Set([w.me,...cast])],story,at:now});
    w.ext.heard=noteMention(w.ext.heard,{name:m.name,from:m.from,round:w.round,desc:m.quote,role:m.relation}).list;
    if (m.item) {
      w.ext.itemRumors=noteRumor(normalizeRumors(w.ext.itemRumors),{
        item:m.item,
        what:`${m.from}提起${m.name}常携此物`,
        from:m.from,
        round:w.round,
        credence:"mid",
      }).list;
    }
  }
}

function relic(w:LifeWorld,place:string) {
  return w.items.find(i=>i.owner==="场景" && "fieldItemId" in i && "place" in i && i.place===place &&
    i.quantity===1 && i.from && w.sheets[i.from]?.dead && !i.hidden && !i.bound);
}

export function intervene(w:LifeWorld,s:Field,log:LifeLog,op:"recover"|"tend") {
  const state=storiesOf(w.ext);
  const place=w.ext.places?.current;
  if(!place || s.w.places[Number(s.site.slice(1))]?.name!==place) throw Error("此处已变。");
  if(op==="recover") {
    const item=relic(w,place);
    const t=state.threads.slice().reverse().find(t=>t.cast.includes(item?.from||""));
    if(!item || !t) throw Error("此处已无遗物。");
    Object.assign(item,{owner:w.me,place:undefined,acquiredRound:w.round});
    publish(w,s,log,t,id(),w.me+"收起了"+item.from+"留下的"+item.name+"。",[]);
    return;
  }
  const crisis=state.critical.find(q=>q.place===place && present(w,q.name,place));
  const t=state.threads.find(t=>t.id===crisis?.story);
  if(!crisis || !t) throw Error("此处无人待救。");
  const medicine=w.items.find(i=>!i.residentId && (i.owner||w.me)===w.me && i.quantity>0 &&
    (i.usable?.kind==="heal" || (i.category==="consumable" && /止血|金创药|金疮药|伤药|绷带|急救包|疗伤/.test(i.name))));
  if(!medicine) throw Error("身上缺少伤药。");
  if(--medicine.quantity===0) w.items.splice(w.items.indexOf(medicine),1);
  state.critical.splice(state.critical.indexOf(crisis),1);
  const person=w.sheets[crisis.name];
  person.status={...person.status,health:"伤势暂稳"};
  const line=w.me+"用"+medicine.name+"救下了"+crisis.name+"。";
  rememberPerson(state,crisis.name,line);
  publish(w,s,log,t,id(),line,[crisis.name]);
}

export function applyEpisode(w:LifeWorld,s:Field,request:LifeRequest,episode:Episode,log:LifeLog,taken:Set<string>) {
  const state=storiesOf(w.ext);
  const now=clockIndex(normalizeClock(w.ext.clock));
  const {title,focus,cast,line}=episode;
  const related=(t:Thread)=>cast.some(name=>t.cast.includes(name) ||
    state.leads.some(l=>l.name===name && l.story===t.id));
  const old=state.threads.slice().reverse().find(t=>!t.closed && related(t) &&
    (episode.thread?t.id===episode.thread:t.title===title));
  if (episode.thread&&!old) throw Error("旧事已变，请重新推演。");
  if (request.target && !cast.includes(request.target)) throw Error("说话的人不在场。");
  if (request.operation==="investigate" && !request.legacyClue && (!old?.follow || old.place!==request.place)) throw Error("线索已经变化。");
  if (old?.enemies.length && !episode.enemies.length && request.operation==="say" && !episode.orders.length)
    throw Error("交锋尚未解决。");
  const pending=state.leads.filter(l=>l.story===old?.id && !Object.hasOwn(w.sheets,l.name));
  const reinforcements=episode.people.filter(p=>episode.allies.includes(p.name));
  if (pending.length && reinforcements.length && !reinforcements.some(p=>pending.some(l=>l.name===p.name)))
    throw Error("援手未承接已经提到的故人。");
  for(const p of episode.people) createPerson(w,request,p,taken);
  for(const n of cast) {
    if(n===w.me || !present(w,n,request.place) || !line.includes(n)) throw Error("来人未到此地或事迹不明。");
    if(!state.people.some(p=>p.name===n)) state.people.push({name:n,id:id(),goal:"",memories:[]});
    if(request.text && request.target===n) rememberPerson(state,n,w.me+"："+request.text);
    rememberPerson(state,n,line);
  }
  const t:Thread=old || {id:"field_"+id(),title,focus,cast:[],place:request.place,hook:"",follow:"",
    updated:now,ongoing:episode.ongoing,closed:false,history:[],allies:[],enemies:[]};
  if (old) state.threads.splice(state.threads.indexOf(old),1);
  t.cast=[...new Set([...t.cast,...cast])];
  t.updated=now;
  t.focus=focus;
  t.place=request.place;
  t.hook=episode.hook||t.hook;
  t.follow=episode.follow||"";
  t.mortal=episode.mortal;
  t.allies=episode.allies;
  t.enemies=episode.enemies;
  t.closed=!episode.ongoing&&!t.enemies.length&&!t.follow&&!episode.orders.length;
  t.ongoing=!t.closed;
  state.threads.push(t);
  recordMentions(w,t.id,line,cast,episode.mentions);
  if (episode.revealed) {
    const name=episode.revealed;
    if (cleanPlaceName(name)!==name || !line.includes(name)) throw Error("没听清去处。");
    if (name===s.w.places[1].name) s.nearbyKnown=true;
    if (name===s.w.places[2].name) s.discovered=true;
    w.ext.places=registerPlace(w.ext.places!,name);
    w.ext.worldIntel=noteIntel(readIntel(w.ext.worldIntel),{
      claim:`在${request.place}听闻「${name}」的消息`,
      source:cast[0]||"过客",
      destination:name,
      value:25,
    });
  }
  if (episode.worldNews && validateRumorSubstance(`${episode.worldNews.title}：${episode.worldNews.line}`).ok) {
    const scope=episode.worldNews.scope||"local";
    w.ext.worldEvents=appendEvents(normalizeWorldEvents(w.ext.worldEvents),[{
      id:`we-field-${id()}`,
      tick:0,
      round:w.round,
      scope,
      place:request.place,
      text:`${episode.worldNews.title}：${episode.worldNews.line}`,
      importance:scope==="global"?"major":"notable",
      knownBy:[w.me,...cast],
      source:"field:episode",
    }]);
  }
  if(episode.give) {
    const {from,item}=episode.give;
    const matches=w.items.filter(x=>x.owner===from&&x.name===item&&x.quantity===1&&"fieldItemId" in x);
    if (!cast.includes(from)||matches.length!==1||!line.includes(item)||matches[0].equipped) throw Error("交付的原物不在手中。");
    Object.assign(matches[0],{owner:w.me,from});
  }
  for(const o of episode.orders) {
    if(!cast.includes(o.who)||!line.includes(o.to)||!knownDestinations(w.ext,w.me).has(o.to))
      throw Error("去向不明确。");
    sendPerson(w,t,o.who,o.to,o.purpose);
  }
  tickAway(s,w);
  s.rev++;
  publish(w,s,log,t,id(),line,cast);
}

export function waitingView(s:Field,c:Context) {
  const place=s.w.places[Number(s.site.slice(1))]?.name;
  const state=c.ext.fieldStories;
  const ongoing=state?.threads.slice().reverse().find(t=>t.place===place&&!t.closed);
  const actors=(state?.people??[]).flatMap(p=>{
    const card=(c.sheets as LifeWorld["sheets"])[p.name];
    if(!place || !present(c,p.name,place) || !alive(card)) return [];
    return [{name:p.name,actorId:"life:"+p.id,key:"life:"+p.id,role:String(card.role||"过客"),
      gender:card.gender==="女"?"女" as const:"男" as const,age:Number(card.age)||0,
      features:String(card.appearance||""),look:String(card.appearance||""),loadout:undefined,
      portrait:portraitOrSilhouette(p.name,card)}];
  });
  const legacy=(s as Field & {waiting?:{clue?:{site:string}}}).waiting;
  return {
    clockLabel:formatCalendarClock(normalizeClock(c.ext.clock),{compact:true}),
    followUp:ongoing?.follow || (legacy?.clue?.site===s.site?"追查":undefined),
    guestKey:actors.find(a=>a.name===ongoing?.focus)?.key,
    cooperation:place?cooperationAt(c,place):undefined,
    emergency:state?.critical.find(q=>q.place===place && present(c,q.name,place))?.name,
    relic:place?relic(c,place)?.name:undefined,
    actors,
  };
}

/** 游历中直接使用回血/回气/解毒道具，扣减数量或充能并落日志 */
export function useFieldItem(w:LifeWorld,s:Field,log:LifeLog,itemName:string) {
  const name=String(itemName||"").trim();
  const item=w.items.find(i=>!i.residentId && (i.owner||w.me)===w.me && i.name===name && i.quantity>0 && i.usable && i.usable.kind!=="manual");
  if(!item || !item.usable) throw Error("手边没有可用此物。");
  if(item.usable.kind==="damage" || item.usable.kind==="break" || item.usable.kind==="shield")
    throw Error("此物须在交锋中催动。");
  if(typeof item.usable.charges==="number") {
    if(item.usable.charges<=0) throw Error("此物灵韵已耗尽。");
    item.usable.charges-=1;
  } else {
    item.quantity-=1;
    if(item.quantity===0) w.items.splice(w.items.indexOf(item),1);
  }
  const line=w.me+"使用「"+item.name+"」，"+(item.usable.kind==="qi"?"气息充盈":item.usable.kind==="dispel"?"浊气渐散":"伤势缓和")+"。";
  const stamp=formatCalendarClock(normalizeClock(w.ext.clock),{compact:true});
  s.log.push({site:s.site,who:w.me,to:"",line:stamp+"　"+line});
  s.log=s.log.slice(-60);
  log.prose.push(line);
  return line;
}

/** 玩家抵达已知世界大事所在地时，确保守关活人以完整角色卡与实物落地现场 */
export function syncAutoEventAtPlace(w:LifeWorld,place:string) {
  if(!place) return false;
  const state=normalizeWorldAutoState(w.ext.worldAutoEvents);
  const matching=state.events.filter(ev=>ev.knownByPlayer && ev.status==="active" && ev.place===place && ev.guardian && ev.guardian.state==="guarding");
  if(!matching.length) return false;
  const fState=storiesOf(w.ext);
  let changed=false;
  for(const ev of matching) {
    const g=ev.guardian!;
    if(!Object.hasOwn(w.sheets,g.name)) {
      const built=guardianToCharacterSheet(g,place,w.round);
      built.sheet.actorId="life:"+g.id;
      w.sheets[g.name]=built.sheet;
      if(built.item && !w.items.some(i=>i.fieldItemId===built.item!.fieldItemId)) w.items.push(built.item);
      changed=true;
    }
    if(!fState.people.some(p=>p.name===g.name)) {
      fState.people.push({name:g.name,id:g.id,goal:g.negotiationHint||"守住此处",memories:[ev.detailLine]});
      changed=true;
    }
  }
  return changed;
}
