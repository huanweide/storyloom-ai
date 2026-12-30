import { tokenUsage } from "@/core/llm/usage";
import { recordLlmCall } from "@/lib/llm";
import { models } from "@/core/novel-gemini/compose";

function local(req:Request){
  const host=req.headers.get("host")??"";
  if(!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host))return false;
  return req.headers.get("origin")==="http://"+host || req.headers.get("origin")==="https://"+host;
}
const fail=(error:string,status:number)=>Response.json({error},{status});
export async function POST(req:Request){
  if(!local(req)||!req.headers.get("content-type")?.startsWith("application/json"))return fail("仅限本机同源请求",403);
  if(Number(req.headers.get("content-length"))>400000)return fail("输入过长",413);
  const data=await req.json().catch(()=>null);
  if(!data||!models.includes(data.model)||typeof data.instruction!=="string"||typeof data.body!=="string"||!data.body.trim())return fail("检查模型和写作任务",400);
  if(data.instruction.length+data.body.length>90000)return fail("资料超过 90000 字符，请缩短正文或样文",413);
  const key=process.env.GEMINI_API_KEY;
  if(!key)return fail("未配置 GEMINI_API_KEY。请用网页模式，或设置 Windows 用户环境变量后重启服务。",503);
  try{
    const res=await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",{
      method:"POST",redirect:"error",cache:"no-store",
      signal:AbortSignal.any([req.signal,AbortSignal.timeout(120000)]),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
      body:JSON.stringify({model:data.model,messages:[{role:"system",content:data.instruction},{role:"user",content:data.body}]})
    });
    if(!res.ok)return fail(res.status===429?"Gemini 额度或频率受限，请稍后再试": "Gemini 返回 "+res.status+"，请核对模型权限与 API 配置",res.status===429?429:502);
    const reply = await res.json();
    recordLlmCall({ model: data.model, role: "novel", ...tokenUsage(reply?.usage) });
    const result = reply?.choices?.[0];
    if(result?.finish_reason!=="stop"||typeof result.message?.content!=="string"||!result.message.content.trim())return fail("未收到完整文本，候选稿保持原样",502);
    return Response.json({text:result.message.content});
  }catch{return fail("Gemini 网络异常或超时，候选稿保持原样",502)}
}
