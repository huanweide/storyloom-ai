import {spawn} from "node:child_process";
import path from "node:path";
import {isLocalWriter} from "@/lib/local-writer";
export const runtime="nodejs";
export const maxDuration=300;
const state=globalThis as typeof globalThis & {storyloomGeminiBusy?:boolean};
const fail=(error:string,status:number)=>Response.json({error},{status});

export async function POST(req:Request){
 if(!isLocalWriter(req))return fail("仅限本机写作台",403);
 if(Number(req.headers.get("content-length"))>400000)return fail("输入过长",413);
 const data=await req.json().catch(()=>null);
 if(!data||typeof data.body!=="string"||typeof data.instruction!=="string"||!data.body.trim()||typeof data.guest!=="boolean")return fail("缺少写作任务",400);
 const prompt=data.instruction+"\n\n"+data.body;
 if(prompt.length>90000||prompt.trimStart().startsWith("@"))return fail("请缩短资料，且不要在开头调用外部工具",400);
 if(state.storyloomGeminiBusy)return fail("GemBridge 正在处理另一份稿件，请稍后再试",409);
 if(req.signal.aborted)return fail("已取消",499);
 state.storyloomGeminiBusy=true;
 try{
  // 只调用本机已有的网页桥。正文走管道，不写命令行、不记录网页地址。
  const cli=path.resolve(process.cwd(),"..","tools","gemini-ask.mjs");
  return await new Promise<Response>((resolve)=>{
   const child=spawn(process.execPath,[cli,"--stdin","--json","--timeout-sec","210",data.guest?"--guest":"--require-login"],{windowsHide:true,shell:false,stdio:"pipe"});
   let out="",reason="",ended=false;
   const stop=()=>{child.kill();done(fail("网页请求已取消",499))};
   const timer=setTimeout(()=>{child.kill();done(fail("网页回复超时，候选稿已保留",504))},270000);
   function done(res:Response){
     if(ended)return;
     ended=true;clearTimeout(timer);req.signal.removeEventListener("abort",stop);resolve(res);
   }
   req.signal.addEventListener("abort",stop,{once:true});
   child.on("error",()=>done(fail("不能启动本机 GemBridge",503)));
   child.stdout.setEncoding("utf8").on("data",s=>{out+=s;if(out.length>600000)stop()});
   child.stderr.setEncoding("utf8").on("data",s=>{reason=(reason+s).slice(-4000)});
   child.stdin.on("error",()=>{});
   child.on("close",code=>{
     if(code===2||reason.includes("NOT_SIGNED_IN"))return done(fail("GemBridge 未登录。请登录专用 Edge，或明确选择访客试写。",401));
     if(code!==0)return done(fail(reason.includes("PENDING_APPROVAL")?"网页要求工具确认，已停止。":/Timeout|Timed out/.test(reason)?"网页回复超时，请检查 Edge 连接。":"网页桥无法运行，请检查 gemini-ask.mjs、Edge 和专用窗口占用情况。",502));
     try{
       const r=JSON.parse(out);
       if(!r.ok||typeof r.response!=="string"||!r.response.trim()||(!data.guest&&!r.signedIn))throw Error();
       done(Response.json({text:r.response,signedIn:!!r.signedIn,elapsedMs:r.elapsedMs}));
     }catch{done(fail("未取得有效网页回复，原稿已保留",502))}
   });
   child.stdin.end(prompt,"utf8");
  });
 }finally{state.storyloomGeminiBusy=false}
}
