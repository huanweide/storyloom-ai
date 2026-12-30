import { createHash, randomUUID } from "node:crypto";
import { attireOfSheetGendered, genderOfSheet } from "./attire";
import { victories, who, type Context, type Exchange } from "./battle-exchange";
import { dropPossessions, knownGoods, lootRows, surrender, takeLoot } from "./battle-spoils";
import { aftermathMemory } from "./aftermath-memory";
import { canPractice, practiceOffer, settlePractice, type PracticeReceipt } from "./aftermath-practice";
import { appendIntimacyRecord, buildIntimacyRecord } from "./intimacy-memory";
import { normalizeConsequenceState } from "./consequence-state";
import { createCustody } from "./custody";
import { registerImprisonment } from "./dungeon";
import { normalizeEconomy } from "./economy";
import { normalizeJustice, openCase, removeDeadWitnesses } from "./justice";
import { buildWantedMarks } from "./justice-marks";
import { adultCard } from "./practice";
import { applyRelationDelta, cleanRelationReply, imprisonRelation, normalizeRelationState, stockRelationReply } from "./relation-state";
import { applyDualRepute } from "./reputation";
import { walkTo } from "./town-visit";
import { normalizePartyMembers } from "./town-gameplay";
import { appendEvent } from "./world-memory";

type Card = Context["sheets"][string];
type Dialogue = {text:string; reply:string};
type Settlement = PracticeReceipt & {pendingFamily:boolean};
export type Disposition = {
  phase:"open"|"loot"|"closed";
  dialogue:Dialogue[];
  done:string[];
  revision:number;
  pressured?:boolean;
  practice?:Settlement;
};
export type AfterCommand = {
  battleId?:string; token:string; target?:string; op:string;
  text?:string; item?:string; amount?:number; loot?:string[]; essence?:boolean;
  discussion?:"invest"|"keep";
};
type Reply = {essence?:boolean; discuss?:boolean; choice?:string; agree?:boolean; line?:string; item?:string; stock?:boolean; decision?:string; pressured?:boolean};
export type AfterWriter = (prompt:string)=>Promise<Reply>;
const current = (c:Context):Exchange|undefined => c.ext.battleMemory?.current;
const fresh = ():Disposition => ({phase:"open",dialogue:[],done:[],revision:0});
const available = (s:Card) => s && !s.dead && !s.status?.dead && s.alive!==false && !s.relationState?.dead;
const publicStreet = (c:Context,b:Exchange) => /街|巷|市|广场|码头|驿道|城门|闹市|花厅|大堂/.test(b.place)
  || ["market","merchant-street","blackmarket"].includes(c.ext.townVisit?.venue);
const clean = (v:unknown,max=360) => typeof v==="string"?v.replace(/[\r\n|]/g," ").trim().slice(0,max):"";
const dropKey = (b:Exchange,id:string) => b.id+"/"+id;
function participants(c:Context,b:Exchange,id:string) {
  const hit=b.defeats!.find(d=>d.target===id)!;
  const attacker=b.fighters.find(f=>f.id===hit.by)!;
  const fallen=b.fighters.find(f=>f.id===id)!;
  const winner=who(c,attacker),loser=who(c,fallen);
  return {attacker,fallen,winner,loser,card:c.sheets[loser],actor:c.sheets[winner]};
}
type Pair = ReturnType<typeof participants>;

function options(p:Pair,d:Disposition,street:boolean) {
  if(d.phase==="loot")return ["take","bury","report","leave",...(street?["flee"]:[])];
  const adult=adultCard(p.card);
  const allowed=["kill","demand","humiliate","talk","release"];
  if(adult && genderOfSheet(p.card)==="male" && !p.card.eunuch)allowed.push("castrate");
  if(!p.card.battleCaptive && !p.card.relationState?.imprisoned)allowed.push("capture");
  if(adult && !p.card.serviceBond)allowed.push("contract");
  if([p.card,p.actor].every(s=>canPractice(s) && genderOfSheet(s)!=="unknown"))allowed.push("dual");
  return allowed.filter(k=>!d.done.includes(k));
}

function connections(c:Context) {
  const captives:{id:string; name:string}[]=[],summons:{id:string;name:string}[]=[];
  for(const [name,sheet] of Object.entries(c.sheets)){
    if(!available(sheet) || name===c.me)continue;
    const capture=sheet.battleCaptive;
    if(capture?.holder===c.me && capture.id && c.items.some(i=>i.captiveId===capture.id && i.owner===c.me && i.quantity===1))
      captives.push({id:capture.id,name:capture.alias});
    const bond=sheet.serviceBond;
    if(bond?.holder===c.me && bond.id && !capture && !sheet.relationState?.imprisoned && !sheet.imprisoned &&
      !sheet.missing && !c.ext.partyMembers?.includes(name))summons.push({id:bond.id,name:bond.alias});
  }
  return {captives,summons};
}

export function afterView(c:Context) {
  const b=current(c);
  const choices=(b?victories(c,b):[]).flatMap(row=>{
    const p=participants(c,b!,row.id);
    const d=b!.dispositions?.[row.id] || fresh();
    if(!p.loser || !p.winner || p.card.battleCaptive || p.card.relationState?.imprisoned ||
      (d.phase==="loot" && !p.card.dead)) return [];
    const key=dropKey(b!,row.id);
    const loot=d.phase==="loot"?lootRows(c,key).map(i=>({id:String(i.dropId),name:String(i.name),quantity:Number(i.quantity)})):[];
    const actions=row.mine ? options(p,d,publicStreet(c,b!)).filter(op=>op!=="take"||loot.length) : ["advise"];
    const known=d.phase==="open" && row.mine ? [...new Set(knownGoods(c,p.loser).map(i=>String(i.name)))] : [];
    const practice=actions.includes("dual") ? {...practiceOffer(p.actor),familyEligible:!!familyPair(p)} : undefined;
    return [{...row,phase:d.phase,actions,known,loot,dialogue:d.dialogue,practice}];
  });
  const links=connections(c);
  const settlements=b?.sessionId===c.sessionId && b.triggerRound===c.round
    ? Object.entries(b.dispositions || {}).flatMap(([id,d])=>
        d.practice?[{...d.practice,id,dialogue:d.dialogue}]:[])
    : [];
  const token=createHash("sha256").update(JSON.stringify([
    c.sessionId,c.sagaId,c.round,c.me,b?.id,b?.revision,b?.dispositions,c.ext.places?.current,c.ext.townVisit?.revision,
    c.ext.partyMembers,c.ext.justice,c.ext.economy,c.items,c.sheets,
    c.ext.npcEvents,c.ext.chatMemos,c.ext.chatMemory,c.ext.moods,c.ext.promises,c.ext.clock,c.ext.intimacy,
  ])).digest("hex");
  return {token,battleId:b?.id,choices,settlements,...links};
}

function check(c:Context,cmd:AfterCommand) {
  const view=afterView(c);
  if(!cmd.token || cmd.token!==view.token)throw Error("战局已变，请重看。");
  if(cmd.op==="jail" || cmd.op==="summon") {
    if(current(c) && !current(c)?.result)throw Error("交战未了。");
    const list=cmd.op==="jail"?view.captives:view.summons;
    if(!cmd.target || !list.some(i=>i.id===cmd.target))throw Error("此人已不在你手中。");
    return;
  }
  const row=view.choices.find(i=>i.id===cmd.target);
  if(!row || !cmd.battleId || cmd.battleId!==view.battleId || !row.actions.includes(cmd.op))
    throw Error("此人不由你处置。");
  if(cmd.discussion && (cmd.op!=="talk" || !row.practice))throw Error("请重新核对所议之事。");
  if(cmd.op==="dual" && cmd.essence===true && !row.practice?.canInvest)throw Error("灵力不足。");
  if(cmd.op==="talk" && !clean(cmd.text))throw Error("你想说什么？");
  if(cmd.op==="demand"){
    if(cmd.item && !row.known.includes(cmd.item))throw Error("你未见过此物。");
    if((cmd.amount!==undefined && (!Number.isSafeInteger(cmd.amount)||cmd.amount<=0||cmd.item)) ||
      (!cmd.item && !cmd.amount && !clean(cmd.text)))throw Error("请说清索要什么。");
  }
  return row;
}

function disguise(text:string,p:Pair) {
  for(const [f,name] of [[p.attacker,p.winner],[p.fallen,p.loser]] as const)
    if(f.masked)text=text.replaceAll(name,f.name);
  return text;
}

function stockChoice(p:Pair) {
  const trait=String(p.actor.personality||"");
  if(/冷酷|嗜杀|残忍/.test(trait))return "kill";
  if(/好财|逐利/.test(trait))return "demand";
  if(/谨慎|严厉/.test(trait))return "capture";
  return "release";
}

async function ask(writer:AfterWriter|undefined,prompt:string) {
  if(!writer)return;
  try {
    const result=await writer(prompt);
    if(result && typeof result==="object" && !Array.isArray(result))return result;
  }catch { /* 模型断线时按角色已有状态回应。 */ }
}

function practiceTerms(p: Pair, invest: boolean) {
  return {
    方式:invest ? "亲密双修，注入精元" : "亲密双修，不注入精元",
    孕育:invest && familyPair(p) ? "有受孕可能" : "本次无受孕判定",
  };
}

// 意愿由角色给出，模型的结构化答复与本人台词自相矛盾时保持商议。
function acceptsTerms(answer: Reply | undefined, invest: boolean) {
  const line = clean(answer?.line,160);
  if (!line || answer?.agree!==true) return false;
  if (answer.essence!==invest || answer.discuss===true) return false;
  if (/(?:不愿|不行|不想|不答应|不同意|不接受|免了|算了|先等等|改天再说|再想想|改主意|别碰)/.test(line)) return false;
  if (/(?:^|[，。！？、])(?:我|恕我|在下|但我)?(?:拒绝|只能勉强)/.test(line)) return false;
  return !invest || !/(?:不|别|莫|不要|不必|不许|不能|不可)(?:再|向我)?注入/.test(line);
}

export async function planAfter(c:Context,cmd:AfterCommand,writer?:AfterWriter):Promise<Reply> {
  const row=check(c,cmd);
  if(!row)return {};
  const b=current(c)!;
  const p=participants(c,b,row.id);
  const goods=knownGoods(c,p.loser).map(i=>String(i.name));
  const role=(s:Card,masked:boolean)=>masked?"身份未明":clean(s.personality||s.role,100);
  const fact={胜者:row.winner,败者:row.name,场所:b.place,已知物品:goods,前文:row.dialogue.slice(-8).map(t=>[t.text.slice(0,95),t.reply.slice(0,100)]),原话:clean(cmd.text)};
  const prompt=(data:Card)=>disguise(JSON.stringify({...fact,...data}),p);
  let op=cmd.op;
  const response:Reply={};
  if(op==="advise"){
    const possible=options(p,b.dispositions?.[row.id]||fresh(),publicStreet(c,b)).filter(s=>s!=="talk" && s!=="dual");
    const decision=await ask(writer,prompt({身份:"胜者",性情:role(p.actor,p.attacker.masked),可选:possible,
      任务:"自主选择一项。原话只是旁人建议，可拒绝。返回 choice 和本人一句 line。"}));
    op=decision?.choice && possible.includes(decision.choice)?decision.choice:stockChoice(p);
    if(!possible.includes(op))op="release";
    response.choice=op;
    response.decision=clean(decision?.line,140);
    response.stock=!decision?.choice || !possible.includes(decision.choice);
  }
  if(!["talk","humiliate","demand","contract","dual"].includes(op))return response;
  const relation=normalizeRelationState(p.card.relationState);
  const offer = op === "dual";
  const present = b.fighters.filter(f=>!f.out).map(f=>f.name);
  const memory = aftermathMemory(c,p.loser,p.winner,row.name,p.attacker.masked,present);
  const proposal = offer ? {
    ...practiceTerms(p,cmd.essence===true),
  } : undefined;
  let instruction = "只说本人此刻会说的一句话。普通对话只交谈，要求物品时才考虑是否交付。";
  if (cmd.discussion) {
    instruction = "对方正在和你商议，按原话回答问题。若问这种方式，你就谈对本次精元方式的意愿或顾虑。对方改了条件，就谈新的条件。";
  }
  if (offer) {
    instruction = "按性格和经历直接说你是否愿意按本次方式双修。台词和决定必须一致。返回 line、agree、essence 三项。全部愿意才给 agree:true，essence 用布尔值表达你是否同意注入精元。仍有疑虑或想改条件用 discuss:true、agree:false。";
  }
  const target = {
    ...memory, 身份:"当事人", 行动:op, 邀约:proposal,
    商议:cmd.discussion ? practiceTerms(p,cmd.discussion==="invest") : undefined,
    索取:row.mine ? cmd.item||cmd.amount : undefined, 胜者决定:response.decision,
    任务:instruction,
  };
  const answer=await ask(writer,prompt(target));
  response.stock=!!response.stock || !clean(answer?.line);
  response.line=clean(answer?.line,160);
  response.agree=answer?.agree===true;
  if(offer){
    response.agree = acceptsTerms(answer,cmd.essence===true);
    response.discuss = answer?.discuss===true || (answer?.agree===true && !response.agree);
  }else if(!answer){
    response.agree=op==="demand" && relation.axes.fear>=50 ||
      op==="contract" && relation.axes.trust>=70;
  }
  response.item=goods.includes(clean(answer?.item)) ? clean(answer?.item) :
    goods.find(i=>clean(cmd.text).includes(i)) || (!row.mine?goods[0]:undefined);
  return response;
}

function event(c:Context,action:string,target:string,line:string,people:string[],outcome:string) {
  // 角色卡和实物账保留归属，公开证词只记录当场可辨认的称呼。
  const masks=(current(c)?.fighters||[]).filter(f=>f.masked).map(f=>[who(c,f),f.name] as const)
    .filter(([raw,visible])=>raw && raw!==visible).sort(([a],[b])=>b.length-a.length);
  const visible=(s:string)=>masks.reduce((v,[raw,label])=>v.replaceAll(raw,label),s);
  people=people.map(visible);line=visible(line);target=visible(target);
  c.ext.npcEvents=appendEvent(c.ext.npcEvents,{source:"panel",turnId:null,round:c.round,kind:"deed",
    weight:"notable",who:people,knownBy:people,action,target,line,outcome,seed:c.ext.npcEvents?.length||0,
    effects:{stateNote:outcome}});
}

function companion(c:Context,cmd:AfterCommand) {
  const jail=cmd.op==="jail";
  const key=jail?"battleCaptive":"serviceBond";
  const name=Object.keys(c.sheets).find(n=>cmd.target===c.sheets[n]?.[key]?.id && c.sheets[n][key].holder===c.me)!;
  const s=c.sheets[name],alias=s[key].alias;
  if(jail){
    const now=new Date().toISOString();
    s.relationState=imprisonRelation(normalizeRelationState(s.relationState),"地牢",now);
    const cons=normalizeConsequenceState(c.ext.consequences);
    cons.dungeon=registerImprisonment(cons.dungeon,name,c.round,now);
    c.ext.consequences=cons;
    c.ext.custody={...c.ext.custody,[name]:createCustody({entry:"knockout",round:c.round})};
    c.items=c.items.filter(i=>i.captiveId!==cmd.target);
    delete s.battleCaptive;
  } else {
    const party=normalizePartyMembers(c.ext.partyMembers);
    if(party.length>=4)throw Error("同行已满。");
    c.ext.partyMembers=[...party,name];
    s.location=c.ext.places?.current || c.sheets[c.me]?.location || "随行";
    s.serviceBond.calls=(s.serviceBond.calls||0)+1;
  }
  const line=jail?alias+"已押入地牢。":alias+"应契赶来，与你同行。";
  event(c,jail?"入牢":"召回",alias,line,[c.me,name],jail?"在押":"随行");
  return {line,stock:false,op:cmd.op};
}

function prosecute(c:Context,b:Exchange,p:Pair,homicide:boolean) {
  const law=normalizeJustice(c.ext.justice);
  const base=homicide?removeDeadWitnesses(law,[p.loser],c.round).state:law;
  if(p.winner!==c.me) {
    c.ext.justice=base;
  } else {
    const witnesses=b.fighters.filter(f=>f!==p.attacker && !f.out && (!homicide || f!==p.fallen) &&
      available(c.sheets[who(c,f)])).map(f=>f.name);
    for(const name of b.bystanders||[]){
      if(name!==p.loser && name!==p.winner && !witnesses.includes(name) && available(c.sheets[name]))witnesses.push(name);
    }
    const masked=p.attacker.masked;
    const seen=witnesses.length>0 || publicStreet(c,b);
    const evidence=witnesses.map(name=>({kind:"witness" as const,witnessName:name,weight:2,
      text:name+"亲眼看见"+p.attacker.name+"在"+b.place+(homicide?"杀死":"重伤")+p.fallen.name+"。"}));
    c.ext.justice=openCase(base,{crime:homicide?"homicide":"assault",round:c.round,location:b.place,
      masked,identityConfirmed:seen && !masked,suspectAlias:masked?"蒙面刺客":seen?undefined:"无名凶手",
      evidence:[...evidence,{kind:"physical",weight:2,text:b.place+"留下了"+p.fallen.name+"的血迹。"}]}).state;
  }
  c.ext.worldMarks=buildWantedMarks(c.ext.worldMarks,c.ext.justice,c.me,c.round,normalizeEconomy(c.ext.economy).wallet.currency);
}

function familyPair(p: Pair): {mother:string; parents:[string,string]} | undefined {
  const a = genderOfSheet(p.actor);
  const b = genderOfSheet(p.card);
  if (p.actor.eunuch || p.card.eunuch || p.actor.infertile || p.card.infertile) return;
  if (a==="female" && b==="male") return { mother:p.winner, parents:[p.winner,p.loser] };
  if (a==="male" && b==="female") return { mother:p.loser, parents:[p.loser,p.winner] };
}

function dual(c: Context, p: Pair, key: string, invest: boolean) {
  const names=[p.winner,p.loser];
  const settled=settlePractice(c,[
    {name:p.winner,alias:p.attacker.name},
    {name:p.loser,alias:p.fallen.name},
  ],key,invest);
  const isFemale=(name:string)=>genderOfSheet(c.sheets[name])==="female";
  const book=applyDualRepute(c.ext.repute,{a:p.winner,b:p.loser,round:c.round,isFemale}).book;
  const mark=isFemale(p.winner)===isFemale(p.loser)?isFemale(p.winner)?"磨镜之好":"龙阳之好":"";
  if(mark){
    for(const name of names){
      const entry=book.chars[name]??={name,fame:0};
      entry.marks=[...new Set([mark,...(entry.marks||[])])].slice(0,6);
    }
  }
  c.ext.repute=book;
  const family = invest ? familyPair(p) : undefined;
  const line = settled.people.map(person=>{
    const xp=person.after.experience-person.before.experience;
    const gain=person.after.points-person.before.points;
    return person.name+"心法+"+xp+(gain?"、修为+"+gain:"")+(person.breakthrough?"，突破至"+person.after.realm:"");
  }).join("；");
  const summary="合欢双修一周天，"+(invest?"注入精元。":"未注入精元。")+line+"。";
  const record=buildIntimacyRecord({
    round:c.round, partners:[p.fallen.name], acts:["dual"], protection:"none",
    ejaculation: family?"inside":"none", climax:true, exposure:"secret", summary,
  });
  if(record){
    record.id="dual-"+key;
    record.pregnancyRisk=family?"high":"none";
    c.ext.intimacy=appendIntimacyRecord(c.ext.intimacy,record);
  }
  return {settled:{...settled,pendingFamily:!!family},family,summary};
}

const labels:Record<string,string>={kill:"击杀",take:"拾取",bury:"安葬",report:"交官",leave:"离开",flee:"逃离",
  talk:"对话",demand:"索要",humiliate:"羞辱",castrate:"阉割",contract:"奴隶契",dual:"双修",capture:"抓住",release:"放行"};

type AfterResult = {
  op: string;
  line: string;
  stock: boolean;
  family?: ReturnType<typeof familyPair>;
  settlement?: Settlement;
};
export function actAfter(c:Context,cmd:AfterCommand,reply:Reply):AfterResult {
  const row=check(c,cmd);
  if(!row)return companion(c,cmd);
  const b=current(c)!;
  const p=participants(c,b,row.id);
  const state=b.dispositions?.[row.id]||fresh();
  const op=row.mine?cmd.op:reply.choice||"release";
  if(!options(p,state,publicStreet(c,b)).includes(op))throw Error("当前不能这样处置。");
  const key=dropKey(b,row.id);
  const relation=normalizeRelationState(p.card.relationState);
  const topic=cmd.discussion ? (cmd.discussion==="invest" ? "（商议注入精元）" : "（商议不注入精元）") : "";
  const words=topic+disguise(clean(cmd.text),p);
  const answer=disguise(cleanRelationReply(clean(reply.line),220),p);
  let line="",outcome="已结";
  let family:ReturnType<typeof familyPair>;
  const speaker=row.winner, name=row.name;
  if(op==="talk"){
    const previous=state.dialogue.at(-1);
    const local=()=>{
      if(previous?.text===words)return previous.reply.includes("问过")?"这话已经说过了，我没别的可添。":"刚才问过了。要问别的，就直说。";
      if(/从哪|哪里来|何处来|来路|去处/.test(words))return "来处我不想说。你拦我，究竟为谁？";
      if(/同行|谁|何人|名字/.test(words))return "你问的是人。我不愿把旁人也牵进来。";
      const plain=stockRelationReply(relation,name,words);
      return previous?.reply===plain?"你刚才说的我都听见了。先把兵刃收起来。":plain;
    };
    const response=answer || local();
    state.dialogue=[...state.dialogue,{text:words,reply:response}].slice(-20);
    line=speaker+"：「"+words+"」"+name+"：「"+response+"」";
    outcome="交谈";
  } else if(op==="kill"){
    dropPossessions(c,p.loser,key,b.place);
    prosecute(c,b,p,true);
    state.phase=row.mine?"loot":"closed";
    line=speaker+"击杀了"+name+"，遗物散落在"+b.place+"。";
    if(!row.mine){
      const all=lootRows(c,key).map(i=>i.dropId);
      if(all.length)takeLoot(c,key,all,p.winner,p.loser);
      line+=speaker+"收走了遗物。";
    }
  } else if(op==="take"){
    const picked=takeLoot(c,key,cmd.loot||[],p.winner,p.loser);
    line=speaker+"取走了"+picked+"。";
  } else if(["bury","report","leave","flee"].includes(op)){
    state.phase="closed";
    p.card.corpse.disposition=op;
    if(op==="flee"){
      b.departed=true;
      if(c.ext.townVisit) {
        const dest=c.ext.townVisit.venue==="market"?"merchant-street":"market";
        const moved=walkTo(c.ext,{venue:dest,room:"",outside:true},c.me,c.sheets,c.items);
        c.ext.townVisit=moved.townVisit;
      }else c.ext.places={...c.ext.places,current:"街口"};
    }
    line=({bury:"已安葬"+name+"。",report:"尸身已交给官差。",leave:"你留下尸身，转身离开。",flee:"你逃离现场，命案仍在追查。"} as Record<string,string>)[op];
  } else if(op==="humiliate"){
    p.card.relationState=applyRelationDelta(relation,{trust:-8,affection:-6},"战败受辱").next;
    line=speaker+"当面奚落"+name+(words?"：「"+words+"」":"。")+name+"：「"+(answer||"此辱我记下了。")+"」";
    state.done.push(op);
  } else if(op==="castrate"){
    p.card.eunuch=true;
    p.card.relationState=applyRelationDelta(relation,{fear:20,trust:-30,affection:-30},"战败后遭阉割").next;
    prosecute(c,b,p,false);
    line=name+"遭到阉割，身受重伤。";
    state.done.push(op);
  } else if(op==="capture"){
    const id=randomUUID();
    const attire=attireOfSheetGendered(p.card);
    if(!attire.restraints?.includes("rope"))attire.restraints=[...(attire.restraints||[]),"rope"];
    p.card.attire=attire;
    p.card.battleCaptive={id,holder:p.winner,alias:name};
    c.items.push({name:"龟甲缚 · "+name,captiveId:id,owner:p.winner,bound:p.winner,quantity:1,
      category:"quest",source:"战后擒获",acquiredRound:c.round});
    state.phase="closed";
    line=speaker+"以龟甲缚擒住"+name+"，带在身边。";
  } else if(op==="release"){
    line=speaker+"放走了"+name+"。";
    state.phase="closed";
  } else if(op==="dual"){
    const accepted=reply.agree===true && !!answer;
    const option=cmd.essence?"注入精元":"不注入精元";
    const proposal=(words || "愿意和我双修一周天吗？")+"（"+option+"）";
    const response=answer || "我还没有答复。";
    state.dialogue=[...state.dialogue,{text:proposal,reply:response}].slice(-20);
    line=speaker+"：「"+proposal+"」"+name+"：「"+response+"」";
    if(accepted){
      const result=dual(c,p,key,cmd.essence===true);
      state.practice=result.settled;
      family=result.family;
      line+=" "+result.summary;
      state.phase="closed";
      outcome="已结";
    }else if(reply.discuss && answer){
      outcome="商议";
      line+=" 双方仍在商量。";
    }else{
      outcome=answer?"拒绝":"未答复";
      line+=" "+name+(answer?"拒绝了这次邀约。":"尚未应允。");
    }
  } else if(reply.agree!==true){
    line=name+"拒绝了"+labels[op]+"。「"+(answer||"我不答应。")+"」";
    outcome="拒绝";
  } else if(op==="demand"){
    const item=row.mine?cmd.item||reply.item:reply.item;
    const amount=row.mine?cmd.amount||0:0;
    if(!item && !amount)throw Error("没有谈妥要交出的财物。");
    const goods=surrender(c,p.loser,p.winner,item||"",amount);
    line=name+"把"+goods+"交给了"+speaker+"。"+answer;
    state.done.push(op);
  } else if(op==="contract"){
    p.card.serviceBond={id:randomUUID(),holder:p.winner,alias:name,round:c.round,calls:0};
    state.phase="closed";
    line=name+"与"+speaker+"签下奴隶契，约定应召随行。"+answer;
  }
  if(!row.mine) {
    state.phase="closed";
    line=(words?"你向"+speaker+"提议：「"+words+"」":"")+disguise(clean(reply.decision),p)+line;
  }
  state.revision++;
  (b.dispositions??={})[row.id]=state;
  const participantsHere=b.fighters.filter(f=>!f.out).map(f=>who(c,f)).filter(Boolean);
  if(op==="kill" || op==="castrate")participantsHere.push(...(b.bystanders||[]).filter(n=>available(c.sheets[n])));
  const people=op==="talk"||op==="dual"?[p.winner,p.loser]:participantsHere;
  const action=op==="dual" && !state.practice?"邀约":labels[op];
  event(c,action,name,line,people,outcome);
  return {line,stock:!!reply.stock,op,...(family?{family}:{}),...(state.practice?{settlement:state.practice}:{})};
}
