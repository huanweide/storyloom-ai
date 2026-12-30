import {readProfile} from "./cast-source";
import {normalizeReputeBook} from "./reputation";

type Row=Record<string,any>;
export interface Offices {emperor?:string;owner?:string}
type Snapshot={characters?:Row[];lore?:Row[];synopsis?:string};
const permitted=(name:string)=>!!name && !(name in Object.prototype);
const bonds=/结义兄弟|亲兄弟|兄弟|姐妹|挚友|师徒|妻子|丈夫|恋人|女友|男友|道侣|夫妻|旧爱|死敌|父子|母女/;
function tie(card:Row,hero:string,kind:string) {
  const relations=Array.isArray(card.relations)?card.relations:[];
  card.relationNote=hero+"的"+kind;
  card.relations=[...relations.filter((r:Row)=>r?.name!==hero),{name:hero,relation:kind}];
}

// 任命只选本次建档的真人。空选沿用卡上身份，多份在位设定只取一个。
export function prepareCast(snapshot:Snapshot,hero:string,choice:Offices={}) {
  const cast=(snapshot.characters||[]).filter(c=>typeof c.name==="string" && permitted(c.name));
  const people=cast.map(card=>({card,profile:readProfile(String(card.background||""),String(card.role||""))}));
  const find=(n?:string)=>n && people.find(x=>x.card.name===n && !/随身灵识|戒灵|器灵|随身老爷爷/.test(x.card.role));
  const ruler=find(choice.emperor)||people.find(x=>x.profile.sovereign);
  const keeper=find(choice.owner)||people.find(x=>x.profile.owner);
  const dynasty=ruler?.profile.dynasty;
  for(const person of people){
    const {card,profile:p}=person;
    const appointed=person===ruler || person===keeper;
    if (card.background || p.group || p.famous || appointed) card.castOrigin=true;
    if (appointed) {
      card.office={emperor:person===ruler,owner:person===keeper};
      if (person===keeper && person===ruler) card.title="听雨楼楼主";
      card.role=person===ruler?"皇帝":"听雨楼楼主";
      card.faction=person===ruler?dynasty||"朝廷":"听雨楼";
    } else if (p.sovereign || p.owner) card.role=p.sovereign?"前帝":"前楼主";
    if (dynasty && (person===ruler || card.name===hero)) card.dynasty=dynasty;
    if (p.famous || appointed) card.publicFame=person===ruler?96:p.famous?90:78;
    if (p.alias && p.alias!==card.name) card.aliases=[p.alias];
    if (person===ruler && dynasty) card.title=card.title||dynasty+"皇帝";
    if (p.group && !card.faction) card.faction=p.group;
    if (p.appearance) card.appearance=p.appearance;
    if (p.personality) card.personality=p.personality;
    if (p.terms) card.rewardRules=p.terms;
    if (p.realm) card.realm=p.realm;
    if (p.arts.length) card.abilities=[...new Set([...(card.abilities||[]),...p.arts])];
    if (p.bag.length) card.startBag=p.bag;
    if (card.name!==hero && hero) {
      const text=String(card.background||"");
      const subject=text.split(/[。\n；，]/).find(s=>
        (s.includes(hero)||s.includes("主角")||s.includes("玩家")) && bonds.test(s) && !/不是|并非|冒充|假装|想成为/.test(s));
      const kind=subject?.match(bonds)?.[0];
      if (kind) tie(card,hero,kind);
    }
  }
  const player=cast.find(c=>c.name===hero);
  for (const other of cast) {
    if(!player || other.name===hero || other.relationNote) continue;
    const phrase=String(player.background||"").split(/[。；，\n]/).find(s=>s.includes(other.name)&&bonds.test(s)&&!/并非|不是|冒充|想成为/.test(s));
    const bond=phrase?.match(bonds)?.[0];
    if(bond) tie(other,hero,bond);
  }
  if(player && cast.some(c=>c.background)) player.castIndexPending=true;
  if (ruler || keeper) {
    const line=[dynasty && "国号为"+dynasty,ruler && "在位皇帝为"+ruler.card.name,keeper && "听雨楼主为"+keeper.card.name].filter(Boolean).join("，");
    snapshot.synopsis=line+"。\n"+(snapshot.synopsis||"");
    (snapshot.lore ||= []).unshift({title:"当世人物",content:line,category:"faction",keys:["朝廷","听雨楼","皇帝","楼主"]});
  }
}

export function castRepute(sheets:Row,previous?:unknown){
  const book=normalizeReputeBook(previous);
  for (const [name,card] of Object.entries(sheets)) {
    if (card?.publicFame && !book.chars[name]) book.chars[name]={name,fame:card.publicFame};
  }
  return book;
}

export function courtContext(sheets:Row){
  const roster=Object.values(sheets).filter(c=>c?.office || c?.publicFame || c?.relationNote && c?.castMember);
  if (!roster.length) return "";
  return "\n【当世身份】"+roster.slice(0,24).map(c=>[c.name,c.aliases?.[0],c.dynasty,c.role,c.relationNote].filter(Boolean).join("·")).join("；")+
    "。名满天下者，常人也可知其名号和公开身份。私交、隐情以本人亲历为准。已定关系和人设优先，名号与本名指同一人。帝王与楼主可外出，须依实际所在相见。\n";
}

// 同一时段反复进出，行踪保持一致。明确外派、关押等状态优先于轮值。
export function awayOnVisit(card:Row,clock:Row={}){
  if (!card?.office && card?.rainIdentity!=="shenzhaowei" && card?.role!=="天子") return false;
  if(card.away || card.travelling || card.missing || card.imprisoned || card.status?.away) return true;
  return Number(clock.day)%5===0 && Number(clock.period)===(card.office?.owner || card.rainIdentity?2:3);
}

// 出宫与离楼共用游戏时钟。同一地点再次读取，不重新抽人。
export function visitingCast(sheets:Row,clock:Row|undefined,place:string,hero:string) {
  return Object.keys(sheets).filter(name=>{
    const c=sheets[name];
    if(name===hero || !c?.office || c.dead || c.status?.dead || c.away || c.missing || c.imprisoned ||
      c.status?.away || c.status?.imprisoned || c.travelling || !awayOnVisit(c,clock)) return false;
    if(c.status?.location && !/听雨楼·楼主内室|御前殿/.test(c.status.location)) return c.status.location===place;
    return c.office.owner ? /茶楼|茶馆|茶肆/.test(place) : /长街|市集|集市|闹市/.test(place);
  });
}
