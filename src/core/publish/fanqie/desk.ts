import { countWords } from "../pipeline";

export type SourceNode = { id:string; title:string; order:number; content?:string|null; type?:string; importKind?:string|null; deletedAt?:unknown };
export type Draft = { id:string; n:number; title:string; body:string; review:boolean; sent:boolean; sourceTitle:string; sourceBody:string };
export function prepareChapters(nodes:SourceNode[],old:Draft[]=[]){
  const prev=new Map(old.map(d=>[d.id,d]));
  const chapters=nodes.filter(n=>!n.deletedAt && n.type!=="volume" && n.importKind!=="frontmatter" && n.content?.trim()).sort((a,b)=>a.order-b.order);
  return chapters.map((node,i):Draft=>{
    const sourceTitle=node.title||"",sourceBody=node.content!,n=i+1;
    const d=prev.get(node.id);
    if(d && d.sourceTitle===sourceTitle && d.sourceBody===sourceBody && typeof d.body==="string" && typeof d.title==="string")
      return {...d,n,review:d.n===n&&!!d.review,sent:d.n===n&&!!d.review&&!!d.sent};
    return {id:node.id,n,title:sourceTitle.replace(/^\s*第\s*[0-9０-９零〇一二三四五六七八九十百千两]+\s*章[\s:：、.\-]*/,"").trim(),body:sourceBody,review:false,sent:false,sourceTitle,sourceBody};
  });
}
export function inspectDrafts(rows:Draft[]){
  const seen=new Map<string,number>();
  for(const d of rows)seen.set(d.body.trim(),(seen.get(d.body.trim())||0)+1);
  return rows.map(d=>{
    const num=d.sourceTitle.match(/^\s*第\s*(\d+)\s*章/);
    return {size:countWords(d.body),error:!d.body.trim()?"空正文":!d.title.trim()?"补充标题":seen.get(d.body.trim())!>1?"正文重复":"",
      warning:num&&Number(num[1])!==d.n?"原章号与正文顺序不同，请核对卷和章号":""};
  });
}
export function ticket(name:string,d:Draft){
  return JSON.stringify({kind:"fq1",book:name,n:d.n,title:d.title,body:d.body});
}
