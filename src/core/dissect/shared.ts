import {sourceKey} from "./source-key";
import type {Note} from "./ledger";
import {adaptBook,sceneTail,type SourceBook} from "./adapt";
import {extractAssets,type ExtractOptions,type ExtractedAssets} from "@/lib/import/extract-assets";
import type {ParsedChapter} from "@/lib/import/types";
import {buildParsedBundle,textToChapters,type ParsedBundle} from "@/core/parsing/unified";

// 只复用同一任务内顺序一致的原文章节，不能把未导入章节的状态折进去。
export function matchNotes(chapters:ParsedChapter[],notes:Note[]){
 const found:Note[]=[];
 let start=0;
 for(const c of chapters){
  const key=sourceKey(c.title+"\n"+c.content);
  const i=notes.findIndex((n,j)=>j>=start&&n.sourceKey===key);
  if(i<0)return null;
  found.push({...notes[i],index:found.length+1});start=i+1;
 }
 return found.some(n=>n.memory)?found:null;
}
export async function rememberedBook(chapters:ParsedChapter[]):Promise<SourceBook|null>{
 if(!chapters.length)return null;
 const {prisma}=await import("@/lib/prisma");
 if(!prisma.dissectionTask?.findMany)return null;
 const tasks=await prisma.dissectionTask.findMany({
  where:{status:{in:["completed","failed"]},extractChapterSummaries:true,totalChapters:{gte:chapters.length}},
  select:{bookName:true,chapterList:true},orderBy:{updatedAt:"desc"},take:12
 });
 let best:SourceBook|null=null;
 for(const task of tasks){
  if(!Array.isArray(task.chapterList))continue;
  const notes=matchNotes(chapters,task.chapterList as unknown as Note[]);
  if(notes&&(!best||notes.filter(n=>n.memory).length>best.notes.filter(n=>n.memory).length)){
    best={book:task.bookName||"",notes:notes.map(n=>n.memory?n:{...n,summary:undefined}),titles:notes.map(n=>n.title),fallback:notes.some(n=>!n.memory),tail:sceneTail(chapters.at(-1)!.content)};
    if(!best.fallback)break;
  }
 }
 return best;
}
export async function sharedAssets(chapters:ParsedChapter[],opts:ExtractOptions):Promise<ExtractedAssets>{
 const book=await rememberedBook(chapters);
 const assets=extractAssets(chapters,opts);
 if(!book)return assets;
 const pack=adaptBook(book,"续写");
 const people=pack.chars.map(c=>{
  const aliases=c.aliases??[];
  const mentions=book.notes.filter(n=>n.memory?.people.some(([k])=>k===c.name||aliases.includes(k)));
  return {name:c.name,aliases,bio:c.background,mentions:mentions.length,firstChapter:mentions[0]?.index||1,confidence:1,evidence:[]};
 });
 return {...assets,source:"chapter-memory",characters:people,
  lore:pack.lore.map(l=>({name:l.title,content:l.content||"",keys:l.keys,type:l.category==="geography"?"location":l.category||"custom",mentions:1,confidence:1})),
  timelineDigest:book.notes.map(n=>n.title+" "+(n.summary??"")).join("\n"),
  storylineDigest:pack.opening,commitments:assets.commitments.filter(c=>!pack.threads.some(t=>t.phase==="回收"&&c.description.includes(t.key))),
  sampledChapters:chapters.length,sampledWords:chapters.reduce((n,c)=>n+c.content.length,0)};
}
export function memoryBundle(book:SourceBook):ParsedBundle{
 const pack=adaptBook(book,"续写");
 const names=new Set(pack.chars.map(c=>c.name));
 return {characters:pack.chars.map(c=>({name:c.name,aliases:c.aliases||[],background:c.background||"",age:"",gender:"",role:c.name===pack.hero?"protagonist":"supporting",
   appearance:{hair:"",eyes:"",height:"",build:"",features:"",attire:""},personality:[],dialogueDescription:"",dialogueExamples:[],hiddenMotives:[],
   relations:pack.links.filter(l=>l.from===c.name&&names.has(l.to)).map(l=>({target:l.to,relation:l.label}))})),
   loreEntries:pack.lore.map((l,i)=>({title:l.title,category:l.category==="character_relationship"||l.category==="geography"||l.category==="faction"?l.category:l.category==="story"?"history":"custom",content:l.content||"",keys:l.keys||[],insertionOrder:i+50})),
   timeline:book.notes.map(n=>({kind:"chapter",chapter:n.index,title:n.title,summary:n.summary||""})),
   geoChain:"",storylines:[],reveal:{},hooks:pack.threads.filter(t=>t.phase==="推进"||t.phase==="埋下").map(t=>t.key),
   digest:{timeline:pack.opening,storyline:pack.opening},meta:{source:"chapter-memory",missing:book.notes.filter(n=>!n.memory).map(n=>n.index),chapters:book.notes.length,words:0,elapsedMs:0}};
}
export async function sharedParse(text:string,opts:{openingText?:string}={}){
 const start=Date.now();
 const book=await rememberedBook(textToChapters(text));
 if(!book)return buildParsedBundle(text,opts);
 const bundle=memoryBundle(book);
 bundle.meta.words=text.length;bundle.meta.elapsedMs=Date.now()-start;
 return bundle;
}
