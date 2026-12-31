import { dressCard } from "./npc-profile-seed";
import { advanceLinks, publicBond, voiceKind } from "./companions";
import { courtContext } from "./cast-world";
import { createGrantItem } from "./boon-inventory";
import { materializeCharacterPower } from "./world-substance";
import { CULTIVATION_REALMS, cultivationRealmOf } from "./seclusion";
import { parseGrant, parseReceipts, type Grant } from "./boon-receipt";
import { companionVoice, linkedVoice } from "./boon-presence";
import type { GameItem } from "./types";

type Card = Record<string,any>;
type Sheets = Record<string,Card>;
type Setup = {characters?: Card[]; synopsis?:string; lore?:Card[]; chapters?:Card[]};
type Receipt = ReturnType<typeof readBoons>;
const safeName = (name:string) => /^[\p{L}\d· _-]{1,32}$/u.test(name) && !(name in Object.prototype);
const label = (s:string,key:string) => s.match(new RegExp("(?:^|[【。；;，,\\n\\s])(?:"+key+")[】\\s]*[：:]\\s*([^，,。；;！\\n【]{1,160})"))?.[1]?.trim();
const links = (sheets:Sheets,hero:string) => Object.keys(sheets).filter(n=>linkedVoice(sheets[n],hero));
const guide = /随身老爷爷|戒中老者|戒灵|器灵|随身灵识|系统精灵|随身导师|随身残魂|金手指系统/;

function bind(sheets:Sheets,hero:string,name:string,description:string,role="随身灵识") {
  if (!safeName(name) || name===hero || sheets[name]?.companion) return;
  const background=description.trim().slice(0,5000);
  sheets[name]={
    ...sheets[name], name, role, background,
    personality:label(background,"性格|人设|口吻") || background.slice(0,100),
    relations:[{name:hero,relation:"与宿主心念相通"}],
    companion:{host:hero,kind:voiceKind(role),public:publicBond(background),embodied:false,memory:[],milestones:[]},
  };
}

function binding(text:string,hero:string) {
  for (const sentence of text.split(/[。！；\n]/)) {
    if (/尚未|并未|没有|从未|解除|如果|将会|即将|准备|计划|假如|可能|预计|有望|绑定失败|别人|听说|梦见|[？?“”]/.test(sentence)) continue;
    const who = [hero,"主角","你","宿主"].find(n=>sentence.trim().startsWith(n));
    const body=who ? sentence.trim().slice(who.length) : sentence.trim();
    const m=body.match(/^(?:已|成功|意外|终于|正式|刚刚|觉醒了?)?(?:绑定|觉醒|激活|唤醒)(?:了|成功)?[：:「【《\s]*([\p{L}\d·_-]{1,20})(?:[」】》]|[，,]|$)/u)
      || body.match(/^[「【《]?([\p{L}\d·_-]{1,20}系统)[」】》]?(?:已|正式)?绑定成功/u);
    if (m && (/(?:系统|器灵|戒灵|助手)$/.test(m[1]) || /宿主|传音|系统|灵识|心念/.test(sentence))) return m[1];
  }
}

function applyPower(card:Card,grant:Grant) {
  const {kind,name,amount,source}=grant;
  if (kind==="art") {
    const lesson=card.study?.lessons?.find((l:Card)=>l.name===name);
    if (lesson && lesson.xp<lesson.need) {
      lesson.xp=lesson.need;
      lesson.stage="登堂";
      lesson.teacher=source;
    }
    materializeCharacterPower(card,{arts:[{name,source,mastery:"登堂"}],event:"传承"});
  }
  if (kind==="realm" || kind==="points") {
    const current=String(card.realm || card.cultivation?.realm || "");
    const standard=CULTIVATION_REALMS.find(r=>current.startsWith(r.name));
    const previous=Math.max(Number(card.cultivation?.points || card.cultivationPoints)||0,standard?.min||0);
    const threshold=CULTIVATION_REALMS.find(r=>name.startsWith(r.name));
    const points=kind==="points" ? previous+amount : Math.max(previous,threshold?.min||0);
    const reached=cultivationRealmOf(points);
    let realm=current;
    if (kind==="realm" && (!threshold || threshold.min>=previous || !standard)) realm=name;
    if (kind==="points" && ((!current && reached.index>0) || (standard && reached.min>standard.min))) realm=reached.realm;
    card.cultivation={...card.cultivation,points,realm:realm||reached.realm};
    if (realm) {
      card.realm=realm;
      card.powerPanel={...card.powerPanel,realm};
    }
  }
  if (kind==="buff") {
    const effects:Grant[]=card.boonEffects || [];
    card.boonEffects=[...effects.filter(e=>e.source!==source || e.name!==name || e.stat!==grant.stat),grant].slice(-48);
  }
}

function initialGrants(background:string) {
  const grants:Grant[]=[];
  for (const field of background.split(/[。！；;，,\n]/)) {
    const m=field.trim().match(/^(?:主角|你)?(?:已)?(随身物品|初始物品|持有物品|随身携带|携带|拥有|背包|持有|装备|物品|掌握|练成|学会|精通|功法|武学|技能|修为|境界|秘籍|增益)[：:\s]*(.+)$/);
    if (!m || /将来|有望|尚未|尚无|未知|未详|待定|打算|想要|无$/.test(m[2])) continue;
    const prefix=/掌握|练成|学会|精通|功法|武学|技能/.test(m[1])?"掌握":/境界|修为|秘籍|增益/.test(m[1])?m[1]:"";
    for (const part of m[2].split("、")) {
      const g=parseGrant(prefix+part,"开局自带");
      if (g && !grants.some(a=>a.kind===g.kind && a.name===g.name)) grants.push(g);
    }
  }
  return grants;
}

// 两种建本共用。只采纳角色当前持有的东西，原作历史奖励不逐章重发。
export function seedBoons(snapshot:Setup,hero:string):Sheets {
  const sheets:Sheets={};
  if (!hero || hero in Object.prototype) return sheets;
  const characters=snapshot.characters ||= [];
  const actor=characters.find(c=>c.name===hero);
  const background=String(actor?.background||"");
  const history=(snapshot.chapters||[]).slice(-3).map(c=>String(c.content||"").slice(-1800)).join("\n");
  const facts=[background,...String(snapshot.synopsis||"").split(/[。\n]/).filter(x=>x.startsWith(hero)||x.startsWith("主角")).map(x=>x.replace(hero,"主角"))].join("\n");
  const grants=initialGrants(facts);
  for (const ability of Array.isArray(actor?.abilities) ? actor.abilities : []) {
    const name=String(typeof ability==="string" ? ability : ability?.name || "").trim();
    if (ability?.learned===false || /未学|未掌握|待学|封印|已失去/.test(name+String(ability?.status||""))) continue;
    const grant=parseGrant("掌握"+name,"旧学");
    if (grant && grant.kind==="art" && !grants.some(g=>g.kind==="art" && g.name===grant.name)) grants.push(grant);
  }
  const faction=label(background,"所属势力|所属门派|势力|门派|宗门");
  const role=label(background,"身份|职务");
  if (grants.length || faction || role || actor?.castIndexPending || actor?.dynasty || actor?.office || actor?.publicFame || characters.some(c=>c.startBag?.length)) {
    const card:Card={...actor,abilities:[],name:hero,background};
    if (role && !card.office && !["前帝","前楼主"].includes(card.role)) card.role=role;
    if(actor?.realm) applyPower(card,{kind:"realm",name:actor.realm,source:"旧学",amount:1});
    if (!card.office && faction && !/^(?:无|散修|未知|未详)$/.test(faction)) card.faction=faction;
    for (const g of grants) applyPower(card,g);
    card.boonStart=grants.filter(g=>g.kind==="item"||g.kind==="manual");
    sheets[hero]=card;
  }
  for (const c of characters) {
    const role=String(c.role||"");
    const spirit=guide.test(role) || /^(?:系统|随身系统)$/.test(role) ||
      guide.test(String(c.background||"").slice(0,24)) && String(c.background).includes(hero);
    const known=c.name===hero || spirit ? []:initialGrants(String(c.background||""));
    if (known.length) {
      const holder=sheets[hero] ||= {...actor,name:hero,boonStart:[]};
      for (const g of known.filter(g=>g.kind==="item"||g.kind==="manual")) holder.boonStart.push({...g,owner:c.name});
    }
    if (c.name!==hero && safeName(String(c.name)) && (known.length || c.authored || c.background || c.castOrigin || c.office || c.relationNote || c.publicFame || c.appearance || c.personality || c.realm || c.abilities?.length || c.role==="前帝" || c.role==="前楼主")) {
      const npc:Card={...c,castMember:true,abilities:[]};
      const arts=(Array.isArray(c.abilities)?c.abilities:[]).map((a:any)=>typeof a==="string"?a:a?.name).filter((n:any)=>typeof n==="string" && safeName(n));
      if(arts.length) materializeCharacterPower(npc,{realm:c.realm,arts:arts.map((name:string)=>({name,source:"旧学"}))});
      for (const g of known) applyPower(npc,g);
      sheets[c.name]=npc;
    }
    if (spirit) {
      const own=String(c.background||"").match(/^# .*?[（(]([\p{L}\d]{1,16})专属/mu);
      const host=label(String(c.background||""),"宿主|绑定者")||own?.[1]||hero;
      if (host===hero || characters.some(p=>p.name===host)) {
        bind(sheets,host,String(c.name),String(c.background||role),role);
        if (sheets[c.name]?.companion && c.rewardRules) {
          sheets[c.name].rewardRules = c.rewardRules;
          if (sheets[c.name].companion.kind === "随身灵" && /系统/.test(c.background || "")) {
            sheets[c.name].companion.kind = "系统";
          }
        }
        if(sheets[c.name]?.companion && c.personality) sheets[c.name].personality=c.personality;
      }
    }
    const home=label(String(c.background||""),"受困地点|被困于|当前地点|所在位置") ||
      String(c.background||"").match(/(?:被困|受困|囚禁|关押)[于在]([^，。；\n]{1,16})/)?.[1];
    const group=label(String(c.background||""),"所属势力|门派|势力");
    if (c.name!==hero && safeName(String(c.name)) && (home||group)) {
      sheets[c.name]={...c,...sheets[c.name],...(home?{status:{location:home}}:{}),...(!sheets[c.name]?.faction && group?{faction:group}:{})};
    }
  }
  for (const l of snapshot.lore||[]) {
    const title=String(l.title||"").replace(/^(?:你的依仗|金手指|随身灵识|系统) ?[·:：] ?/,"");
    const info=String(l.content||"");
    const explicit=label(info,"随身灵识|随身老爷爷|戒灵|系统名|器灵|随身导师") || (/你的依仗|金手指/.test(l.title) ? label(info,"系统|名字"):undefined);
    const name=explicit || binding(info,hero) || (/你的依仗|金手指/.test(l.title) && (/系统$/.test(title)||guide.test(info)||/宿主|传音/.test(info)) ? title:"");
    if (name) bind(sheets,hero,name,info);
  }
  for (const text of [background,String(snapshot.synopsis||""),history]) {
    const name=binding(text,hero) || label(text,"随身灵识|系统名|随身老爷爷|戒灵|器灵");
    if (name) bind(sheets,hero,name,text.split(/[。\n]/).find(s=>s.includes(name))||name);
  }
  if (sheets[hero]) {
    for (const c of characters) {
      if(!Array.isArray(c.startBag)) continue;
      for(const entry of c.startBag){
        const source=entry.fromSystem? links(sheets,hero)[0]||"随身灵识":"开局自带";
        if (sheets[hero].boonStart.some((g:Grant)=>g.name===entry.name && (g.owner||hero)===c.name)) continue;
        sheets[hero].boonStart.push({kind:"item",name:entry.name,description:entry.description,amount:1,source,owner:c.name});
      }
      delete sheets[c.name]?.startBag;
    }
  }
  for (const name of Object.keys(sheets).filter(n=>sheets[n]?.companion)) {
    const card=sheets[name];
    if (history && card.companion.host===hero) card.companion.memory=history.split("\n").filter(Boolean).slice(-4).map(s=>s.slice(-160));
    const entry=characters.find(c=>c.name===name);
    if (entry) entry.relations=[...(Array.isArray(entry.relations)?entry.relations:[]),...card.relations];
    else characters.push({name,role:card.role,background:card.background,relations:card.relations,currentStatus:"alive"});
  }
  for (const [name, card] of Object.entries(sheets)) sheets[name] = dressCard(card);
  return sheets;
}

export function readBoons(sheets:Sheets,hero:string,text:string) {
  const names=links(sheets,hero);
  const joined=hero && binding(text,hero);
  if (joined && safeName(joined) && !sheets[joined]) names.push(joined);
  return {...parseReceipts(text,names,hero),joined,names};
}

export function coversGain(receipt:Receipt,hero:string,name:string,owner?:string) {
  if (!receipt.names.length || (owner && ![hero,"主角","你","玩家"].includes(owner))) return false;
  const key=name.replace(/[《》「」]/g,"").trim();
  return receipt.grants.some(g=>g.name===key) || receipt.mentions.some(s=>s.includes(key) && !receipt.grants.some(g=>g.name.includes(key) && g.name!==key));
}

function deliver(items:GameItem[],grant:Grant,hero:string,round:number) {
  const item=createGrantItem(grant,grant.owner||hero,round);
  const stack=items.find(i=>i.owner===item.owner && i.name===item.name && i.category===item.category && i.source===item.source && !i.equipped && !i.tradeLot && !i.craft);
  if (stack && item.category!=="equipment") stack.quantity+=item.quantity;
  else items.push(item);
  return {...item};
}

export function settleBoons(input:{sheets:Sheets;hero:string;items:GameItem[];receipt:Receipt;round:number;session:string;blocked?:boolean;text:string;day?:number;present?:string[];voices?:unknown}) {
  const {sheets,hero,items,receipt,round,session,blocked,text}=input;
  if(hero && !blocked) advanceLinks(sheets,hero,text,input.present||[],input.day??round,input.voices);
  if (!hero || hero in Object.prototype || (!receipt.names.length && !sheets[hero]?.boonStart && !sheets[hero]?.boonEffects?.length)) return;
  const card=sheets[hero] ||= {name:hero};
  const awards:GameItem[]=[];
  const ledger=card.boonLedger ||= {sessions:[],once:[]};
  const seen=ledger.sessions.find((s:Card)=>s.id===session);
  if (seen && seen.round>=round) return;
  if (seen) seen.round=round;
  else ledger.sessions.push({id:session,round});
  if (card.boonEffects?.length) {
    card.boonEffects=card.boonEffects.filter((g:Grant)=>g.duration===undefined || --g.duration>0);
  }
  for (const g of card.boonStart||[]) awards.push(deliver(items,g,hero,round));
  delete card.boonStart;
  const joined=receipt.joined;
  if (!blocked && joined && !sheets[joined]) {
    bind(sheets,hero,joined,text.split(/[。\n]/).find(x=>x.includes(joined))||"");
  }
  for (const name of links(sheets,hero)) {
    const link=sheets[name].companion;
    const lines=text.split(/[。\n]/).filter(Boolean);
    const anchor=lines.find(x=>x.includes(name)||x.includes(hero)||/你|宿主/.test(x))||lines[0]||"";
    link.memory.push((anchor.slice(0,95)+(lines.length>1 && anchor!==lines.at(-1)?"…"+lines.at(-1)!.slice(-65):"")).trim());
    link.memory=link.memory.slice(-12);
    if (/身亡|立誓|破境|结仇|拜师|救命|叛变|重塑肉身|获得实体/.test(text)) {
      link.milestones.push(lines.find(x=>/身亡|立誓|破境|结仇|拜师|救命|叛变|重塑肉身|获得实体/.test(x))!.slice(0,120));
    }
    if (!blocked) for (const grant of receipt.grants.filter(g=>g.source===name)) {
      if (grant.once && ledger.once.includes(grant.once)) continue;
      if (grant.kind==="item" || grant.kind==="manual") awards.push(deliver(items,grant,hero,round));
      else applyPower(card,grant);
      if (grant.once) ledger.once.push(grant.once);
      link.milestones.push("已发给"+hero+"："+grant.name+" ×"+grant.amount);
    }
    link.milestones=link.milestones.slice(-64);
  }
  return awards;
}

export function boonContext(sheets:Sheets,hero:string) {
  const names=links(sheets,hero);
  const card=sheets[hero];
  const world=courtContext(sheets);
  const active=Object.values(sheets).filter(c=>c?.relicState).map(c=>c.name+"："+c.relicState.effect).join("；");
  const context=world+(active?"\n【仍在生效】"+active+"\n":"");
  if (!hero || (!names.length && !card?.boonEffects?.length && !card?.boonStart?.length)) return context;
  const inventory=(card?.boonStart||[]).filter((g:Grant)=>!g.owner || g.owner===hero).map((g:Grant)=>g.name+"×"+g.amount).join("、");
  return context+"\n【宿主 "+hero+"】"+(inventory?"随身已有"+inventory+"。":"")+
    (card?.boonEffects||[]).map((g:Grant)=>g.name+"（"+(g.duration?g.duration+"回合":"常驻")+"）").join("、")+
    names.slice(0,5).map(n=>"\n"+companionVoice(sheets[n],hero)).join("")+
    "\n按各自人设与条件提醒、传音。只在本次确实达成条件且奖励已交付时，在正文另起一行写【实际名字·发放】后跟实际奖励，用分号分隔。格式可用物品「名称」×数量（原始说明、作用及限制）、秘籍《名称》、掌握《名称》、修为+点数、境界提升至名称、增益「名称」气血+数值持续若干回合（也支持内力、攻击、防御、速度，省去时限为常驻）。一次性奖在行首加首次事件名及冒号。名字和奖励自由创作。不要重复写入物品变动。预告、对话、回忆和未达成的请求不可结算。\n";
}
