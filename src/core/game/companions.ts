type Card=Record<string,any>;
type Cast=Record<string,Card>;
export type LinkRow={name:string;kind:string;phase:string;direct:boolean;host:string;owner:boolean};

export function knowsVoice(card:Card|undefined,viewer:string):boolean {
  const link=card?.companion;
  return !link || link.host===viewer || link.public===true || link.knownBy?.includes(viewer)===true ||
    link.channels?.includes(viewer)===true;
}
export function canWhisper(card:Card|undefined,viewer:string):boolean {
  const link=card?.companion;
  return !!link && !!viewer && (link.host===viewer || link.channels?.includes(viewer)===true);
}
export function voiceKind(role:string){
  if(/灵宠|宠物|契约兽/.test(role)) return "灵宠";
  if(/器灵|戒灵/.test(role))return "器灵";
  if(/导师|老爷爷|老者|残魂/.test(role))return "随身导师";
  return /系统/.test(role)?"系统":"随身灵";
}
export function publicBond(text:string){
  return !/秘密|仅.*知|只有|无人知|不公开|隐瞒/.test(text) &&
    /公开身份|绑定公开|公开绑定|人尽皆知|天下皆知|众所周知|公开随行/.test(text);
}
export function linkRows(sheets:Cast,host:string,viewer:string):LinkRow[]{
  return Object.entries(sheets).flatMap(([name,card])=>{
    const link=card?.companion;
    if(!link || link.host!==host || !knowsVoice(card,viewer))return [];
    const phase=link.embodied?(link.beside?"实体在侧":"已有肉身"):
      link.shownTo?.includes(viewer)?"显影":link.public?"公开":link.host===viewer?"心念相通":"已知";
    return [{name,kind:link.kind||voiceKind(card.role||""),host,phase,direct:canWhisper(card,viewer),owner:host===viewer}];
  });
}

// 他人看得到的灵识不携带宿主私语、奖励条件、未公开的人设或旁人的授权名单。
export function spiritView(card:Card,viewer:string):Card{
  const link=card.companion;
  if(!link || link.host===viewer) return card;
  if(!knowsVoice(card,viewer))return {};
  const visible={name:card.name,role:link.kind||voiceKind(card.role||""),companion:{
    host:link.host,embodied:!!link.embodied,beside:!!link.beside,public:!!link.public,
    direct:canWhisper(card,viewer),memory:[],milestones:[],
  }};
  return link.embodied?{...visible,appearance:card.appearance,avatarVersion:card.avatarVersion}:visible;
}

function notice(link:Card,name:string) {
  link.knownBy=[...new Set([...(link.knownBy||[]),name])].slice(-128);
}
const uncertain=/没(?:有)?|并未|不曾|拒绝|不肯|无法|未能|尚未|失败|想象|假如|如果|似乎|打算|将来|希望|能否|可否|传闻|梦中|回忆|曾经|[？?]/;
function expose(card:Card,viewer:string,sentence:string,present:string[]){
  const link=card.companion;
  const host=link.host;
  const name=card.name;
  if(!sentence.includes(name)||uncertain.test(sentence))return;
  const actor=host===viewer?"你":host;
  const subjects=sentence.split(/[，,]/);
  const line=sentence.slice(sentence.indexOf(name)+name.length);
  const told=sentence.includes(actor) && /告诉|坦白|透露|承认|介绍|公开宣布|告知/.test(sentence);
  if(told){
    if (/天下|公之于众|向世人|公开宣布/.test(sentence))link.public=true;
    if (host!==viewer && /告诉你|向你|对你|告知你|给你介绍/.test(sentence)) notice(link,viewer);
    for(const n of present) if(n!==host && (sentence.includes("告诉"+n)||sentence.includes("向"+n)||/当众|在众人面前/.test(sentence)))notice(link,n);
    if(/当众|在众人面前/.test(sentence))notice(link,viewer);
  }
  if (subjects.some(s=>s.startsWith(name)) && /^(?:终于|已经|成功|已)?(?:获得了?(?:真实)?(?:肉身|身体|实体)|重塑了?肉身|化为实体|重获肉身)/.test(line))link.embodied=true;
  if(link.embodied && /来到你身旁|站到你身旁|站在你身边|出现在你面前|走到你面前|与你会合/.test(line))link.beside=true;
  if(/失去肉身|肉身(?:被毁|消散)|退回戒中/.test(line))link.embodied=false;
  if(!link.embodied||/远在|被困|离开|远去|消散|退回|别过/.test(line))link.beside=false;
  const here=host===viewer || present.includes(host)||sentence.includes(host)||/眼前|你面前|你身旁|你身边/.test(line);
  if(!here || /识海里|识海中|心底|暗自|只有.*能看|私下/.test(sentence))return;
  if(/显形|显出身形|现出投影|投影浮现|当众现身|向众人开口/.test(line) || link.beside && /你身旁|你身边|你面前/.test(line)){
    link.shownTo=[...new Set([viewer,host,...present])];
    for(const witness of link.shownTo) notice(link,witness);
  }
  if(/收起投影|敛去身形|隐去身形|收回投影|消散/.test(line))link.shownTo=[];
  if(/^(?:答应|允许|准许|同意)(?:了)?(?:你|与你)(?:直接|互通)?传音/.test(line)){
    notice(link,viewer);
    link.channels=[...new Set([...(link.channels||[]),viewer])];
  }
  if(/^(?:切断|收回|断开).*你.*传音/.test(line))link.channels=(link.channels||[]).filter((n:string)=>n!==viewer);
}

export function advanceLinks(sheets:Cast,viewer:string,text:string,present:string[],day:number,voices:unknown=[]){
  const sentences=text.split(/[。！？\n]/).filter(Boolean);
  for (const card of Object.values(sheets)){
    const link=card?.companion;
    if(!link) continue;
    link.shownTo=[];
    for(const sentence of sentences)expose(card,viewer,sentence,present);
    const host=sheets[link.host];
    if(link.host===viewer || !host || host.dead || host.status?.dead || card.dead)continue;
    const cue=Array.isArray(voices)?voices.find(v=>v?.name===card.name && v?.host===link.host):null;
    const own=sentences.find(s=>s.includes(link.host));
    const privateLine=typeof cue?.thought==="string" && own ? cue.thought.trim().slice(0,90):"";
    if(link.lastDay===day && !privateLine)continue;
    const reminder=host.injured || host.status?.injured ? "先顾好伤势，别急着动手。" :
      host.status?.location ? "我记住了"+String(host.status.location).slice(0,24)+"的路。":
      day%2?"今日出门，留意身后。":"有话在心里说，我听得见。";
    const line=privateLine || reminder;
    link.lastDay=day;
    link.memory=[...(link.memory||[]),"第"+day+"日 · "+link.host+"与"+card.name+"传音 · "+line].slice(-12);
  }
}

export function voicePrompt(sheets:Cast,speaker:string) {
  return Object.values(sheets).filter(c=>c?.companion?.host===speaker).map(card=>{
    const link=card.companion;
    return "【仅本人知晓】"+card.name+"能与你私下传音。"+(link.memory?.at(-1)||"")+" 旁人听不见。是否介绍给他人依你的意愿和关系决定。";
  }).join("\n");
}

export function linkContext(sheets:Cast,viewer:string,present:string[],action:string) {
  const links=Object.values(sheets).filter(c=>c?.companion);
  if(!links.length)return "";
  const relevant=links.filter(c=>c.companion.host===viewer || present.includes(c.companion.host) || action.includes(c.companion.host));
  const cues=relevant.slice(0,8).map(c=>{
    const link=c.companion;
    return [link.host,c.name,knowsVoice(c,viewer)?"玩家已知":"玩家不知",link.embodied?"已有实体":"无实体",
      canWhisper(c,viewer)?"可传音":"需宿主转达",String(c.personality||"").slice(0,60),link.memory?.at(-1)?.slice(0,90)].join("·");
  });
  return "\n【叙事者掌握的私密关系】"+cues.join("；")+
    "。他人的心念交流不进玩家正文，至多写可见反应。旁人只凭当面相告、看见显影或公开背景知道。投影能说话，不能触物。"+
    "若在场宿主和随身者私下交谈，可在本次 world_patch 的 voices 数组写 {host,name,thought}，只记录一句私语。不得替玩家公开秘密。\n";
}
