import {refreshPower} from "@/core/game/power-server"
// 请求不接收模型输出、剧情、角色卡或突破标记。只认当前存档。
export async function POST(req:Request,{params}:{params:Promise<{sagaId:string}>}){
 const {sagaId}=await params
 const b=await req.json().catch(()=>null)
 if(typeof b?.name!=="string"||!b.name.trim()||b.name.length>80||b.sessionId!=null&&typeof b.sessionId!=="string")return Response.json({error:"缺少角色或会话"},{status:400})
 const result=await refreshPower(sagaId,b.sessionId||"",[b.name],b.force===true)
 return result?Response.json(result):Response.json({error:"人物尚未入册或存档不匹配"},{status:404})
}
