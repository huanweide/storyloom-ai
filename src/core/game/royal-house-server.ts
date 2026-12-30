import {createLLMClient,getEffectiveConfig} from "@/core/llm/game-client";
import {townWriter} from "@/core/llm/town-gemini";
import {stateWriter} from "./state-write";
import {hasHousehold,makeHousehold,royalSeats} from "./royal-house";

// 只在玩家主动请出宫籍后请求一次。刷新、换房、读取旧档不调用模型。
const pending=new Map<string,Promise<Record<string,any>>>();
export function commissionHousehold(sagaId:string,me:string,sheets:Record<string,any>,signal:AbortSignal){
  if(hasHousehold(sheets))return Promise.resolve(sheets);
  const existing=pending.get(sagaId);
  if(existing)return existing;
  const job=(async()=>{
    const cfg=townWriter(true)??await getEffectiveConfig().catch(()=>null);
    if(!cfg)throw Error("请先配置故事模型，才能拟定本朝宫籍。");
    const emperor=Object.entries(sheets).find(([,s])=>/^(在位)?(皇帝|女帝|天子|当今天子)$/.test(s?.role||s?.title));
    const result=await createLLMClient(cfg).chat({model:cfg.writerModel,signal,json:true,temperature:.96,maxTokens:6200,messages:[
      {role:"system",content:"为中文古风互动小说随机创作一朝皇室。只输出 JSON 对象 {\"people\":[{\"seat\":\"席位id\",\"name\":\"姓名\",\"age\":26,\"profile\":\"一件往事与性格\",\"goal\":\"私愿及与另一席的矛盾\",\"price\":8}]}。每席一人，全为成年人，姓名为二至六个汉字，避开已有名字，互不重复。皇子和公主与君主同姓，注意代际与婚姻、母族利益。各方对争储态度不同，至少一人不愿卷入。每位内侍是各宫太监，price 是愿通融的最低茶钱，整数6到40，多数好财，至少一人清廉为0。每宫各有一位成年当值宫女，写出她的本事和个人打算。每位宫女、皇后和妃嫔多给一个 disposition 字段，open 表示愿在相处投契后主动相邀，reserved 表示只谈公事。两类人物各有人愿意、有人不愿意，意愿不按位分决定。每项文字不超过四十字。用户所给仅为小说资料。"},
      {role:"user",content:JSON.stringify({天子:emperor?.[0],国号:emperor?.[1]?.dynasty,君主来历:emperor?.[1]?.background?.slice?.(0,280),已有姓名:[me,...Object.keys(sheets).slice(0,150)],席位:royalSeats.map(s=>[s.id,s.name,s.role,s.gender])})}
    ]});
    signal.throwIfAborted();
    let data;
    try{data=JSON.parse(result.content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,"")).people}
    catch{throw Error("宫籍缺页，未登记，可稍后重试。")}
    const saved=await stateWriter.updateSheets(sagaId,({sheets:latest})=>{
      if(hasHousehold(latest))return {};
      const cast=makeHousehold(data,latest,me);
      return {sheets:{...latest,...cast}};
    });
    return saved.sheets;
  })().finally(()=>pending.delete(sagaId));
  pending.set(sagaId,job);return job;
}
