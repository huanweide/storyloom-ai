import { markPoint, type MarkPoint } from "./attire";
import { sceneCue } from "./scene-cue";
import type { TrainingButtonDef, TrainingOutcome, TrainingState } from "./training-buttons";

export const DISCIPLINE_BUTTONS = [
  {id:"slap", tab:"punish", label:"耳光", hint:"头面留印", pulse:"hit"},
  {id:"spank", tab:"punish", label:"掌责", hint:"落掌留印", pulse:"spank"},
  {id:"stand", tab:"punish", label:"罚站", hint:"靠墙站好", pulse:"none"},
  {id:"kneel", tab:"punish", label:"罚跪", hint:"双膝跪地", pulse:"none"},
] as const satisfies readonly TrainingButtonDef[];
export type DisciplineAction = typeof DISCIPLINE_BUTTONS[number]["id"];
export function isDisciplineAction(id:string):id is DisciplineAction {
  return DISCIPLINE_BUTTONS.some(b=>b.id===id);
}

const parts:Record<string,string>={
  head:"头面",neck:"颈部",back:"背",belly:"腹",armL:"左臂",armR:"右臂",handL:"左手",handR:"右手",
  butt:"臀",buttL:"左臀",buttR:"右臀",thighL:"左腿",thighR:"右腿",calfL:"左小腿",calfR:"右小腿",footL:"左足",footR:"右足",
};
export function isDisciplineSpot(spot:string):boolean {
  return typeof spot==="string" && Object.hasOwn(parts,spot);
}

export function disciplineCue(text:string):DisciplineAction|null {
  const cue=sceneCue(text,"discipline");
  return cue && isDisciplineAction(cue) ? cue : null;
}

type Body=Record<string,unknown>;
export function disciplineId(action:string,body:Body):DisciplineAction|null {
  if(action==="chat"||action==="free_chat")return typeof body.text==="string"?disciplineCue(body.text):null;
  const id=action==="train"?String(body.buttonId??"").trim():action;
  return isDisciplineAction(id)?id:null;
}

export type DisciplineStep={id:DisciplineAction;part?:string;point?:MarkPoint};
export function disciplineSteps(action:string,body:Body):DisciplineStep[]|null {
  if(action!=="discipline"){
    const id=disciplineId(action,body);
    if(!id)return null;
    return [{id,part:id==="slap"?"头面":id==="spank"?"臀":undefined}];
  }
  const hits=body.impacts;
  if(!Array.isArray(hits)||!hits.length||hits.length>12)return null;
  const result:DisciplineStep[]=[];
  for(const hit of hits){
    if(!hit||!isDisciplineSpot(hit.spot))return null;
    const point=markPoint(hit.point);
    if(hit.point!==undefined&&!point)return null;
    result.push({id:hit.spot==="head"?"slap":"spank",part:parts[hit.spot],point});
  }
  return result;
}

const effects={
  slap:{cost:3,fear:3,mood:4,lines:["偏过脸，抿住嘴。","抬眼道：“我听清了。”","退了半步，没再开口。"]},
  spank:{cost:2,fear:2,mood:2,lines:["往旁边避了一下。","皱眉道：“够了。”","不再答话，朝门口看去。"]},
  stand:{cost:4,fear:1,mood:1,lines:["走到墙边，站直了。","换了换重心，又站稳了。","低声问：“还要站多久？”"]},
  kneel:{cost:5,fear:2,mood:3,lines:["屈膝跪下，背挺得笔直。","直起腰，轻声道：“我还跪着。”","沉默片刻，抬头望向门外。"]},
};

// 一次动作只改双方体力与受管者的畏惧、心境。独立于亲密互动和额外伤势结算。
export function settleDiscipline(input:{
  actor:string;target:string;state:TrainingState;actorState?:TrainingState;isSelf?:boolean;disciplineIndex?:number;
},id:DisciplineAction):TrainingOutcome {
  const {actorState,state,target}=input;
  const {cost,fear,mood,lines}=effects[id];
  const fail=(error:string):TrainingOutcome=>({ok:false,error,state,fixedReply:"",deltas:[],climax:false,pulse:"none",capsuleLine:""});
  if(!actorState||input.isSelf||input.actor===target)return fail("请先选择在押角色。");
  if(actorState.fainted||state.fainted||actorState.health<=30||state.health<=30)return fail("双方需保持清醒。");
  if(actorState.stamina<=1||state.stamina<=cost)return fail("体力不足，先休息。");
  const next={...state,stamina:state.stamina-cost,fear:Math.min(100,state.fear+fear),mood:Math.max(0,state.mood-mood)};
  const def=DISCIPLINE_BUTTONS.find(b=>b.id===id)!;
  const fixedReply=target+lines[Math.min(2,input.disciplineIndex??0)];
  return {ok:true,state:next,actorState:{...actorState,stamina:actorState.stamina-1},fixedReply,
    deltas:["体力-"+cost,"畏惧+"+(next.fear-state.fear),"心境-"+(state.mood-next.mood)],actorDeltas:["你的体力-1"],
    pulse:def.pulse,climax:false,capsuleLine:def.label+" · "+fixedReply};
}
