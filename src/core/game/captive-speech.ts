import type { RemoteThread } from "./world-inbox";

// 旧版将评估理由以空格接在完整台词后。不分割普通句子，也不改玩家消息。
const leakedAssessment=/([。！？…」])\s*(?=(?:对方(?:来意不明|意图不明|意图不清|在试探|试图|想要|尚未|没有给出)|玩家(?:意图|试图|想要|尚未)|(?:内部判断|拒绝原因|拒绝理由|分析|reason)\s*[:：]))[^「」]*$/u;
const leakedSummary=/([。！？…」])\s*(?:不拜师|不答应|不同意|不签|拒绝)[^「」]*对方[^「」]*$/u;
export function cleanCaptiveSpeech(text:string):string{
  return text.replace(leakedAssessment,"$1").replace(leakedSummary,"$1").trim();
}

// 经历里包含双方原话，只从 NPC 的答话片段中去掉误拼的旁白。
export function cleanCaptiveHistory(text:string):string{
  return text.replace(/(答「)([^「」]*)(」)/gu,(_,open,spoken,end)=>open+cleanCaptiveSpeech(spoken)+end);
}
export function displayCaptiveThread(thread:RemoteThread):RemoteThread{
  if(thread.kind!=="dm")return thread;
  return {...thread,messages:thread.messages.map(m=>m.by==="npc"?{...m,text:cleanCaptiveSpeech(m.text)}:m)};
}
