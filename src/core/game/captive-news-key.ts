import { createHash } from "node:crypto";

// 发起战斗的存档和正文读取的来袭状态共用同一编号，只有正式开战才消费。
export const battleKey = (...parts:string[])=>createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export const rescueHookId = (id:string,actor:string)=>battleKey("rescue",id,actor);
