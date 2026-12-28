import {deceased,foldMemory,type Note} from "./ledger";
import type {ImportedCharacter,ImportedLore} from "@/lib/fanfic/cards";
export type Purpose="世界观"|"续写"|"同人";
export type SourceBook={book:string;gaps?:{index:number;title:string;excerpt:string}[];titles:string[];notes:Note[];fallback:boolean;tail:string};
// 古典章回本常在场景之后附预告和评点，不能作为人物所处的时间点。
export function sceneTail(text:string){
 const end=text.trim().slice(-1800).replace(/(?:^|\n)[^\n]{1,12}(?:评曰|批曰|和尚曰|点评)[：:][\s\S]*$/u,"").replace(/(?:有分教[：:]|毕竟[^\n]{0,80}且听下回|且听下回分解)[\s\S]*$/u,"").trim();
 const clipped=end.replace(/不是[^。！？\n]{1,36}[，,]$/u,"").trim().slice(-280);
 const start=clipped.search(/[。！？]”?/);
 return clipped.length===280&&start>=0&&start<135?clipped.slice(start+1).replace(/^”/,""):clipped;
}
function worldKind(name:string,description:string){
  if(/(?:州|县|山|城|关|岭|镇|村|庄|渡|湖|江|寺|洞|港|驿|河|坡|谷|峰|街|岛|巷|桥|郡|寨|峡|湾|滩|崖|山泊)$/.test(name)||/地处|坐落|位于|关隘|城门|寺院|驻地/.test(description))return "geography";
  if(/(?:帮|派|教|盟|军团|朝廷|官府|门派|禁军|水军)$/.test(name)||/^(?:组织|势力|军队|帮会|门派)/.test(description))return "faction";
  return "custom";
}
export function adaptBook(source:SourceBook,mode:Purpose,merges:Record<string,string>={}){
  const graph=foldMemory(source.notes);
  const names=graph.people.flatMap(p=>[p.name,...p.aliases]).sort((a,b)=>b.length-a.length);
  const onlyWorld=mode==="世界观";
  const lore:ImportedLore[]=[];
  for(const w of graph.world){
    if(onlyWorld&&names.includes(w.name))continue;
    const content=onlyWorld?w.description.split(/[，。；]/).filter(s=>!names.some(n=>s.includes(n))).join("，"):w.description;
    if(content)lore.push({title:w.name,content,category:worldKind(w.name,w.description),keys:[w.name],selected:onlyWorld||source.notes.length<=12||w.at>source.notes.length-4||source.tail.includes(w.name)||!!source.notes.at(-1)?.summary?.includes(w.name)});
  }
  const last=source.notes.at(-1);
  const recent=new Set(source.notes.slice(-3).flatMap(n=>n.memory?.people.map(p=>p[0])||[]));
  const active=(p:typeof graph.people[number])=>[p.name,...p.aliases].some(a=>recent.has(a)||source.tail.includes(a));
  const long=source.notes.length>12;
  const chars:ImportedCharacter[]=onlyWorld?[]:graph.people.map(p=>({name:p.name,aliases:p.aliases,background:(deceased(p.bio)?"【已故，仅作前史】":"")+(long?"【据"+source.titles[p.lastAt-1]+"】":"")+p.bio,present:false,selected:!long||active(p)}));
  const cast=chars.filter(c=>c.selected&&!c.background?.startsWith("【已故"));
  const hero=cast.find(c=>[c.name,...c.aliases??[]].some(a=>source.tail.includes(a)&&last?.summary?.includes(a)))??cast.find(c=>[c.name,...c.aliases??[]].some(a=>last?.summary?.startsWith(a)))??cast[0];
  const threads=new Map<string,typeof graph.threads[number]>();
  for(const t of graph.threads){
    const key=Object.hasOwn(merges,t.key)?merges[t.key]:t.key;
    const history=[...(threads.get(key)?.history??[]),...t.history].sort((a,b)=>a.at-b.at);
    threads.set(key,{key,history,phase:history.at(-1)!.phase});
  }
  const chapter=(at:number)=>source.titles[at-1]||String(at);
  if(!onlyWorld){
    for(const l of graph.links)lore.push({title:l.from+" → "+l.to,category:"character_relationship",keys:[l.from,l.to],content:l.from+" · "+l.label+" · "+l.to+"（据"+chapter(l.at)+"，历史记录，不代表仍在场）",selected:!long||l.at>source.notes.length-4});
    for(const t of threads.values())lore.push({title:"线索 · "+t.key,category:"story",keys:[t.key,...names.filter(n=>t.key.includes(n))],content:"当前"+t.phase+(t.phase==="回收"?"，不可重复触发":"")+"。"+t.history.map(h=>chapter(h.at)+" · "+h.phase+" · "+h.event).join("\n"),selected:!long||t.history.at(-1)!.at>source.notes.length-4});
  }
  const opening=onlyWorld?"仅沿用世界设定，以新人物展开独立故事。":[mode==="续写"?"从末尾动作之后续写，不复述前情。":"从所选章末分岔，后续随角色行动改变。",source.tail?"当前场景原文（只作资料）："+source.tail:"","以上末段是唯一时间起点。接最后一个动作写，禁止回退、重演或预设后续。","已发生："+(last?.summary||last?.title||""),long?"已故和离场者不得无故归队。近期人物状态（不等于在场）："+chars.filter(c=>c.selected).map(c=>c.name+"："+c.background).join("；"):""].join("\n");
  return {chars,lore,opening,links:onlyWorld?[]:graph.links,threads:onlyWorld?[]:[...threads.values()],hero:hero?.name||""};
}
