import {sourcePreview} from "@/core/dissect/preview";
import {prisma} from "@/lib/prisma";
import {preprocessText,detectChapters} from "@/core/dissect/engine";

import type {Note} from "@/core/dissect/ledger";
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const task=await prisma.dissectionTask.findUnique({where:{id:(await params).id}});
 if(!task||(task.status!=="completed"&&!(task.status==="failed"&&task.completedChapters>0)))return Response.json({error:"请先完成拆书"},{status:404});
 const text=preprocessText(task.originalText);
 const chapters=detectChapters(text);
 const until=Number(new URL(req.url).searchParams.get("until")??chapters.length);
 if(!Number.isInteger(until)||until<1||until>chapters.length)return Response.json({error:"请选择有效章节"},{status:400});
 const stored=Array.isArray(task.chapterList)?task.chapterList as unknown as Note[]:[];
 const parts=chapters.map(c=>{
   const body=text.slice(c.startPos,c.endPos).trim();
   const content=body.startsWith(c.title)?body.slice(c.title.length).trim():body;
   return {index:c.index,title:c.title,content,wordCount:content.length};
 });
 return Response.json(sourcePreview(task.bookName||task.taskName,parts,stored,until));
}
