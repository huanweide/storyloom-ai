import {prisma} from "@/lib/prisma";
import {isLocalWriter} from "@/lib/local-writer";
import {modes,rules} from "@/core/novel-gemini/compose";

let ready:Promise<unknown>|undefined;
const fail=(error:string,status:number)=>Response.json({error},{status});
type Row={scope:string;payload:string;revision:bigint|number};
function valid(kind:string,value:unknown){
 if(!value||typeof value!=="object")return false;
 const x=value as Record<string,unknown>;
 if(kind==="book"){
   const p=x.profile as Record<string,unknown>|undefined;
   return !!p&&["sample","canon","voice"].every(k=>typeof p[k]==="string")
    &&Array.isArray(p.enabled)&&p.enabled.every(k=>Object.hasOwn(rules,k))
    &&Array.isArray(x.entries)&&x.entries.every(e=>e&&["id","stamp","note"].every(k=>typeof e[k]==="string"));
 }
 const outputs=x.outputs as Record<string,unknown>|undefined;
 return typeof x.keys==="string"&&typeof x.goal==="string"&&!!outputs&&modes.every(m=>typeof outputs[m]==="string")&&!!x.base&&typeof x.base==="object";
}
export async function POST(req:Request){
 if(!isLocalWriter(req))return fail("仅限本机写作台",403);
 if(Number(req.headers.get("content-length"))>6000000)return fail("记录过大，请缩短资料",413);
 const data=await req.json().catch(()=>null);
 if(!data||typeof data.projectId!=="string"||typeof data.nodeId!=="string"||!data.nodeId||!data.projectId)return fail("作品或章节缺失",400);
 const {projectId,nodeId,kind,revision,value}=data;
 const scope="chapter:"+nodeId;
 try{
  const exists=await prisma.storyNode.findFirst({where:{id:nodeId,projectId,deletedAt:null,project:{deletedAt:null}},select:{id:true}});
  if(!exists)return fail("章节不属于当前作品或已删除",404);
  // 旧版本机库升级只创建独立表。使用同一 Prisma 连接及参数绑定。
  await (ready??=prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "GeminiWritingMemory" (
    "projectId" TEXT NOT NULL, "scope" TEXT NOT NULL, "payload" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1, PRIMARY KEY ("projectId","scope"),
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`.catch(e=>{ready=undefined;throw e}));
  if(kind==="read"){
    const rows=await prisma.$queryRaw<Row[]>`SELECT scope,payload,revision FROM "GeminiWritingMemory" WHERE projectId=${projectId} AND scope IN ('book',${scope})`;
    return Response.json(Object.fromEntries(rows.map(r=>[r.scope==="book"?"book":"draft",{revision:Number(r.revision),value:JSON.parse(r.payload)}])));
  }
  if(!["book","draft"].includes(kind)||!Number.isSafeInteger(revision)||revision<0||!valid(kind,value))return fail("记忆格式错误",400);
  const slot=kind==="book"?"book":scope;
  const payload=JSON.stringify(value);
  const changed=revision===0?
   await prisma.$executeRaw`INSERT INTO "GeminiWritingMemory" (projectId,scope,payload,revision) VALUES (${projectId},${slot},${payload},1) ON CONFLICT(projectId,scope) DO NOTHING`:
   await prisma.$executeRaw`UPDATE "GeminiWritingMemory" SET payload=${payload},revision=revision+1 WHERE projectId=${projectId} AND scope=${slot} AND revision=${revision}`;
  return changed===1?Response.json({revision:revision+1}):fail("另一个窗口已更新记录，请先复制改动，再重新打开",409);
 }catch{return fail("项目数据库暂不可用，尚未同步",503)}
}
