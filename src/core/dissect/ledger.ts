import {isGenericName} from "../game/person-name";
export type ThreadPhase="埋下"|"推进"|"回收"|"搁置";
type Triple=[string,string,string];
export interface ChapterMemory {
  people: Triple[];
  links: Triple[];
  clues: Triple[];
  world: [string,string][];
}
export type Note={index:number;title:string;summary?:string;memory?:ChapterMemory;sourceKey?:string;fingerprint?:string;reused?:boolean};

const tidy=(x:unknown,n:number)=>typeof x==="string"?x.trim().slice(0,n):"";
export function readMemory(raw:Record<string,unknown>,body:string):ChapterMemory {
  function rows(k:string):unknown[][]{
    const v=raw[k];
    return Array.isArray(v)?v.filter(Array.isArray).slice(0,12):[];
  }
  const present=(s:string)=>s.length>=2 && body.includes(s);
  const people:Triple[]=[];
  for(const [n,a,b] of rows("people")){
    const name=tidy(n,22);
    if(!present(name))continue;
    const aliases=tidy(a,70).split(/[、，,|]/).map(v=>v.trim()).filter(v=>present(v)&&v!==name);
    people.push([name,aliases.join("、"),tidy(b,150)]);
  }
  const links:Triple[]=[];
  for(const [a,r,b] of rows("links")){
    const from=tidy(a,28),to=tidy(b,28),rel=tidy(r,18);
    if(present(from)&&present(to)&&from!==to&&rel) links.push([from,rel,to]);
  }
  const clues:Triple[]=[];
  for(const [k,p,e] of rows("clues")){
    const key=tidy(k,40),phase=tidy(p,6),event=tidy(e,140);
    if(key && event && ["埋下","推进","回收","搁置"].includes(phase))clues.push([key,phase,event]);
  }
  const world:[string,string][]=[];
  for(const [k,v] of rows("world")){
    const name=tidy(k,36),value=tidy(v,170);
    if(present(name)&&value)world.push([name,value]);
  }
  return {people,links,clues,world};
}

// 一章一份独立笔记。每次只折叠指定节点以前的记录，未来身份、关系与结局不会回流。
const generic=/^(?:知县|太守|县令|长老|大将|将军|皇帝|天子|官人|东家|哥哥|兄长|先生|军师|教授|贫道|小人|大人|掌柜|店家|小二|提辖|经略|太公|和尚|小娘子|娘子|妇人|大汉|老汉|众人|老爷|主人|夫人|老丈|官军|军士|差人|喽啰|公人|头领|小哥|道士|大哥|汉子|道人|大王|使者|老人|女子|男子|少年|客人|小官人|庄客|虞候|押司)$/;
export function deceased(bio:string){
 return /(?:^|[，。；、])(?:已死|已故|已身亡|已阵亡)|(?:坐化圆寂|圆寂|病故|身亡|阵亡|自缢身死|而亡|已死|去世|战死)(?:[，。；、]|$)/.test(bio)&&!/(?:假死|诈死|误传|传闻|未死|死而复生|以为.{0,8}已死)/.test(bio);
}
export function foldMemory(notes:Note[]){
  notes=[...notes].sort((a,b)=>a.index-b.index);
  const groups=new Map<string,{name:string;names:Set<string>;bio:string;at:number;lastAt:number}>();
  const owners=new Map<string,Set<string>>();
  for(const n of notes) for(const [name,aliases] of n.memory?.people??[]){
    for(const alias of aliases.split("、").filter(Boolean)){
      if(!alias||alias===name)continue;
      if(!owners.has(alias))owners.set(alias,new Set());
      owners.get(alias)!.add(name);
    }
  }
  for(const n of notes) for(const [name,aliases,bio] of n.memory?.people??[]){
    if(!name||generic.test(name)||isGenericName(name))continue;
    const names=[name,...aliases.split("、").filter(a=>a&&!isGenericName(a)&&!generic.test(a)&&owners.get(a)?.size===1)];
    const hits=[...new Set(names.map(k=>groups.get(k)).filter(x=>x!==undefined))];
    const item=hits[0]??{name,names:new Set<string>(),bio,at:n.index,lastAt:n.index};
    for(const h of hits)for(const a of h.names)item.names.add(a);
    for(const a of names)item.names.add(a);
    item.at=Math.min(n.index,item.at,...hits.map(h=>h.at));
    if(bio&&(!deceased(item.bio)||deceased(bio)||/复生|复活|假死|诈死/.test(bio))){item.bio=bio;item.lastAt=n.index;}
    for(const a of item.names)groups.set(a,item);
  }
  const people=[...new Set(groups.values())].map(p=>({name:p.name,aliases:[...p.names].filter(n=>n!==p.name),bio:p.bio,at:p.at,lastAt:p.lastAt}));
  const links=new Map<string,{from:string;to:string;label:string;at:number}>();
  const threads=new Map<string,{key:string;phase:string;history:{at:number;phase:string;event:string}[]}>();
  const world=new Map<string,{name:string;description:string;at:number}>();
  const labels=[...groups.keys()].filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const n of notes){
    for(const [a,label,b] of n.memory?.links??[]){
      const from=groups.get(a)?.name??a,to=groups.get(b)?.name??b;
      if(!isGenericName(from)&&!isGenericName(to)&&from!==to&&!generic.test(from)&&!generic.test(to))links.set(JSON.stringify([from,to]),{from,to,label,at:n.index});
    }
    for(const [raw,phase,event] of n.memory?.clues??[]){
      let key=raw;
      // 最长名字优先，一次扫过，避免“智真”经短别名替换成“智智真”。

      key="";
      for(let i=0;i<raw.length;){
        const hit=labels.find(name=>name&&raw.startsWith(name,i));
        if(hit){key+=groups.get(hit)!.name;i+=hit.length}
        else key+=raw[i++];
      }
      const id=key.replace(/[\s，。！？、·]/g,"");
      // 两个相同主体与同一事件才跨措辞合并，保留每一章的原始记录。
      const subject=(text:string)=>people.map(p=>p.name).filter(name=>text.includes(name)).sort();
      const action=(text:string)=>/被囚|被困|困于|陷于|被捕|被擒|入狱|下狱|囚禁|陷.{1,3}(?:城|京)$/.test(text)?"被困":/赚|诱骗|诱上/.test(text)?"诱骗":"";
      let match=threads.get(id);
      if(!match&&action(id)){
        const who=subject(id);
        const candidates=who.length<2?[]:[...threads.values()].filter(t=>t.phase!=="回收"&&action(t.key)===action(id)&&subject(t.key).join("|")===who.join("|"));
        if(candidates.length===1)match=candidates[0];
      }
      const t=match??{key,phase,history:[] as {at:number;phase:string;event:string}[]};
      t.history.push({at:n.index,phase,event});
      t.phase=phase;
      if(!match)threads.set(id,t);
    }
    for(const [name,description] of n.memory?.world??[])world.set(name,{name,description,at:n.index});
  }
  return {people,links:[...links.values()],threads:[...threads.values()],world:[...world.values()]};
}
export type Ledger=ReturnType<typeof foldMemory>;
