import {visiblePower} from "@/core/game/battle-formation";
import {lockedFor,observerSessions,observedJson} from "@/core/game/battle-observer";
import {prisma} from "@/lib/prisma"
import {refreshPower} from "@/core/game/power-server"
// 请求不接收模型输出、剧情、角色卡或突破标记。只认当前存档。
export async function POST(req:Request,{params}:{params:Promise<{sagaId:string}>}){
 const {sagaId}=await params
 const b=await req.json().catch(()=>null)
 if(typeof b?.name!=="string"||!b.name.trim()||b.name.length>80||b.sessionId!=null&&typeof b.sessionId!=="string")return Response.json({error:"缺少角色或会话"},{status:400})
 const saga=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{characterSheets:true,playAsName:true,sessions:observerSessions}})
 const locked=saga?lockedFor(sagaId,saga):new Set<string>()
 if(locked.has(b.name.trim()))return Response.json({error:"人物尚未入册或存档不匹配"},{status:404})
 const result=await refreshPower(sagaId,b.sessionId||"",[b.name],b.force===true)
 const card=(saga?.characterSheets as Record<string,{ultimate?:unknown}>|null)?.[b.name.trim()]
 const shown=result && saga?.playAsName!==b.name.trim()?{...result,panel:visiblePower(result.panel,card?.ultimate)}:result
 return shown?Response.json(observedJson(shown,locked)):Response.json({error:"人物尚未入册或存档不匹配"},{status:404})
}
