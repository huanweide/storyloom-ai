import {rememberedBook} from "@/core/dissect/shared";
import {sourcePreview} from "@/core/dissect/preview";
import {textToChapters} from "@/core/parsing/unified";

// 只读。没找到同一版正文也不触发 AI 拆书。
export async function POST(request:Request){
 const body=await request.json().catch(()=>null);
 const text=typeof body?.text==="string"?body.text.trim():"";
 if(text.length<12||text.length>8_000_000)return Response.json({error:"原作长度应为 12 至 800 万字符"},{status:400});
 const chapters=textToChapters(text);
 const until=body.until??chapters.length;
 if(!Number.isInteger(until)||until<1||until>chapters.length)return Response.json({error:"请选择有效章节"},{status:400});
 const cached=await rememberedBook(chapters.slice(0,until));
 const name=typeof body.book==="string"?body.book.trim().slice(0,100):"";
 return Response.json(sourcePreview(name||cached?.book||"我的原作",chapters,cached?.notes||[],until));
}
