import { ROOM_SKIN_PRESETS, type RoomSkinPresetId } from "./room-skin-kit";
import type { ActionPhase, ActionSlotKey } from "./action-model-registry";
import { isExplicitAdultOrUnset } from "./participant-policy";

export const DUET_SHOTS = [
  { no: 1, title: "横抱落榻" },
  { no: 2, title: "榻上相合" },
  { no: 3, title: "掩唇轻颤" },
  { no: 4, title: "回身反骑" },
  { no: 5, title: "雪拥双峰" },
  { no: 6, title: "含吻停顿" },
  { no: 7, title: "枕畔耳语" },
  { no: 8, title: "镜前悬抱" },
  { no: 9, title: "梦醒回枕" },
  { no: 10, title: "自解衣带" },
  { no: 11, title: "相拥余温" },
  { no: 12, title: "奉茶辞履" },
] as const;
// 旧双人舞台只自动选确有对应内容的场次。其余动作由独立播放器承担。
const slots:Partial<Record<ActionSlotKey,number>>={
  doggy_rear:2,cowgirl:4,titjob:5,oral_deepthroat:6,wall_press:8,
  sleep_tease_wake:9,shy_undress:10,embrace_kiss:11,brothel_tea:12,
};
const moves=new Map<string,number>([
  ["carry",1],["vaginal",2],["anal",2],["hush",3],["cowgirl",4],["titjob",5],
  ["oral",6],["deepthroat",6],["wall_press",8],["mirror",8],["lean_wall",8],
  ["wake",9],["shy_undress",10],["embrace",11],["aftercare_hug",11],["tea",12],
]);

export function resolveDuetShotInfo(input:{action?:string;slot?:ActionSlotKey;initial?:number}){
  const chosen=DUET_SHOTS.find(x=>x.no===input.initial);
  const match=chosen?.no??(input.action?moves.get(input.action):input.slot?slots[input.slot]:8);
  if(!match)return {no:0,title:"另选双人场次",exact:false};
  return {...DUET_SHOTS[match-1],exact:true};
}

type Gender = "male" | "female";
type Item = {name:string;state:string};
type Wear = {worn?:Partial<Record<string,Item>>;sockLayers?:Item[]};
type StageFlags = {
  canStage?: boolean;
  away?: boolean;
  unavailable?: boolean;
  consent?: boolean;
  relationState?: {consent?:boolean;dead?:boolean};
  trainingState?: {fainted?:boolean};
  minor?: boolean;
  isMinor?: boolean;
  canParticipate?: boolean;
  fainted?: boolean;
};
export type DuetRole = StageFlags & {
  name:string;
  gender: Gender;
  age?: number | string | null;
  attire?: Wear | null;
};
export type DuetInput = {
  first:DuetRole;
  second:DuetRole;
  agreed:boolean;
  initial?:number;
  phase?:ActionPhase;
  skinId?:RoomSkinPresetId;
  action?:string;
  slot?:ActionSlotKey;
};
const parts=["armor","outer","top","bottom","intimate","underwear","hosiery","shoes","accessory","held"];
function piece(raw?:Item){
  if(!raw || typeof raw.name!=="string" || !raw.name.trim())return;
  const name=raw.name.trim().slice(0,80);
  const state=["worn","loose","half","off"].includes(raw.state)?raw.state:"worn";
  return {name,state};
}
// 明确区分未传穿搭与明确空穿搭。只读当前层，不序列化背包、标记或人物档案。
export function previewWear(src?:Wear|null){
  if(!src?.worn || typeof src.worn!=="object" || Array.isArray(src.worn))return;
  const worn:Record<string,Item>={};
  for(const key of parts){
    const item=piece(src.worn[key]);
    if(item)worn[key]=item;
  }
  const sockLayers=Array.isArray(src.sockLayers)?src.sockLayers.map(piece).filter(Boolean):[];
  return sockLayers.length?{worn,sockLayers}:{worn};
}
// 在数据投影前检查明确的否决标记。此函数不授予进入资格，仍需年龄、双方同意和席位判定。
export function stageAvailable(person:StageFlags|null|undefined){
  return !!person && person.canStage!==false && person.canParticipate!==false &&
    !person.minor && !person.isMinor && !person.away && !person.unavailable &&
    !person.fainted && !person.trainingState?.fainted && !person.relationState?.dead &&
    person.consent!==false && person.relationState?.consent!==false;
}
function admitted(person:DuetRole){
  if(!person || typeof person.name!=="string" || !person.name.trim())return false;
  if(person.gender!=="female" && person.gender!=="male")return false;
  if(!isExplicitAdultOrUnset(person.age,true))return false;
  return stageAvailable(person);
}
export function canPlayDuet(input:DuetInput){
  return input.agreed===true && admitted(input.first) && admitted(input.second) &&
    input.first.name.trim()!==input.second.name.trim() &&
    !/^(?:rape|force_wake|fainted|punish_faint)(?:_|$)/.test(input.action??"");
}
export function describeDuet(input: DuetInput) {
  if(!canPlayDuet(input))return null;
  const {first,second,skinId,initial,slot,action=""}=input;
  const shot=resolveDuetShotInfo({initial,action,slot}).no;
  const cast=first.gender[0]+second.gender[0];
  const variant=shot===2 ? (action==="anal"||cast==="mm"?"anal":"vaginal")
    :shot===6 ? (action==="deepthroat"?"deepthroat":"oral") : "";
  const phase=input.phase==="fast"||input.phase==="climax"?input.phase:"slow";
  const room=ROOM_SKIN_PRESETS.findIndex(x=>x.id===skinId)+1||2;
  const query=new URLSearchParams({embedded:"1",shot:String(shot),cast,room:String(room),phase});
  if(variant)query.set("action",variant);
  const role=({gender,attire}:DuetRole)=>{
    const wear=previewWear(attire);
    return wear?{gender,attire:wear}:{gender};
  };
  return {
    shot,
    src:"/dolls/actions/duet-v47.html?"+query.toString(),
    init:{type:"duet-v47:init",first:role(first),second:role(second),action:variant},
  };
}