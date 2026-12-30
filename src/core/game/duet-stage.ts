import { ROOM_SKIN_PRESETS, type RoomSkinPresetId } from "./room-skin-kit";
import type { ActionPhase, ActionSlotKey } from "./action-model-registry";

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
const slots: Partial<Record<ActionSlotKey, number>> = {
  doggy_rear: 2, cowgirl: 4, titjob: 5, oral_deepthroat: 6, missionary_bed: 7,
  hand_foot_edge: 7, intercrural: 4, cunnilingus_rimming: 6,
  wall_press: 8, sleep_tease_wake: 9, shy_undress: 10, embrace_kiss: 11,
  brothel_tea: 12, brothel_qin: 12, brothel_dance: 12, brothel_games: 12,
  bath_care: 11, bound_struggle: 3,
};
const EXACT_DUET_SLOTS = new Set<ActionSlotKey>([
  "doggy_rear", "cowgirl", "titjob", "oral_deepthroat", "missionary_bed",
  "wall_press", "sleep_tease_wake", "shy_undress", "embrace_kiss", "brothel_tea",
]);
const moves = new Map<string, number>([
  ["carry",1],["vaginal",2],["anal",2],["hush",3],["cowgirl",4],["titjob",5],["oral",6],["deepthroat",6],
  ["cunnilingus",6],["rimming",6],["intercrural",4],["handjob",7],["footjob",7],
  ["edge_start",7],["edge_stroke",7],["edge_hold",7],["edge_abort",7],
  ["voluntary_sex",7],["wall_press",8],["mirror",8],["lean_wall",8],["wake",9],["shy_undress",10],
  ["embrace",11],["aftercare_hug",11],["soothe",11],["touch",11],["kiss",11],["sniff",11],["warm_bath",11],["bath",11],
  ["tea",12],["story",12],["tip",12],["show",12],["qin",12],["music",12],["dance",12],["perform",12],
]);

export function resolveDuetShotInfo(input: { action?: string; slot?: ActionSlotKey; initial?: number }) {
  const { action = "", slot, initial } = input;
  const fixed = DUET_SHOTS.find((x) => x.no === initial);
  if (fixed) return { ...fixed, exact: true };
  const fromMove = moves.get(action);
  if (fromMove) {
    const meta = DUET_SHOTS[fromMove - 1];
    return { ...meta, exact: !["cunnilingus","rimming","intercrural","handjob","footjob","edge_start","edge_stroke","edge_hold","edge_abort","touch","sniff","warm_bath","bath","story","tip","show","qin","music","dance","perform"].includes(action) };
  }
  if (slot && slots[slot]) {
    const meta = DUET_SHOTS[slots[slot]! - 1];
    return { ...meta, exact: EXACT_DUET_SLOTS.has(slot) };
  }
  return { ...DUET_SHOTS[7], exact: false };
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
  const x=person.age;
  if(typeof x!=="number" && (typeof x!=="string"||!/^\d+$/.test(x.trim())))return false;
  return Number.isSafeInteger(Number(x)) && Number(x)>=18 && stageAvailable(person);
}
export function canPlayDuet(input:DuetInput){
  return input.agreed===true && admitted(input.first) && admitted(input.second) &&
    input.first.name.trim()!==input.second.name.trim() &&
    !/^(?:rape|force_wake|fainted|punish_faint)(?:_|$)/.test(input.action??"");
}
export function describeDuet(input: DuetInput) {
  if(!canPlayDuet(input))return null;
  const {first,second,skinId,initial,slot,action=""}=input;
  const shot=DUET_SHOTS.find(x=>x.no===initial)?.no ?? moves.get(action) ?? (slot && slots[slot]) ?? 8;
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