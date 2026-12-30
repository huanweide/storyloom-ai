import {buildParsedBundle} from "@/core/parsing/unified";
import type {ParsedChapter} from "@/lib/import/types";
import {sceneTail,type SourceBook} from "./adapt";
import type {Note} from "./ledger";

// 此函数不访问模型、数据库或文件。调用者只能传入已选范围内的记忆。
export function sourcePreview(book:string,chapters:ParsedChapter[],stored:Note[],until:number):SourceBook{
 if(!Number.isInteger(until)||until<1||until>chapters.length)throw new RangeError("请选择有效章节");
 const selected=chapters.slice(0,until);
 const notes=selected.map((c,i):Note=>{
  const n=stored[i]?.title===c.title?stored[i]:undefined;
  return {index:i+1,title:c.title,summary:n?.memory?n.summary:undefined,memory:n?.memory,reused:n?.reused};
 });
 const fallback=!notes.some(n=>n.memory);
 const gaps=notes.flatMap((n,i)=>n.memory?[]:[{index:i+1,title:n.title,excerpt:sceneTail(selected[i].content)}]);
 if(fallback){
  const raw=buildParsedBundle(selected.map(c=>c.title+"\n"+c.content).join("\n\n"));
  // 规则候选只记录在所选范围末尾，不伪造首次出场位置。
  notes[until-1].memory={
   people:raw.characters.map(c=>[c.name,c.aliases.join("、"),c.background||""]),
   world:raw.loreEntries.filter(l=>l.category!=="history"&&l.category!=="character_relationship").map(l=>[l.title,l.content]),
   links:[],clues:[],
  };
 }
 return {book,notes,fallback,gaps,tail:sceneTail(selected[until-1].content),titles:chapters.map((c,i)=>i<until?c.title:(c.title.match(/^第\S+?[回章节]/)?.[0]||("第"+(i+1)+"节"))+"（未读）")};
}
