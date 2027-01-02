import { classifyAttireVisibility } from "./attire-tags";
import { ATTIRE_POSE_LABEL, ATTIRE_RESTRAINT_LABEL, fadeAttireMarks, gagOf, type AttireRestraint } from "./attire";

export interface BodyTag { id:string; label:string; effect:string }
export interface BodyState {
  unconscious:boolean;
  poisoned:boolean;
  blind:boolean;
  speech:"clear"|"muffled"|"blocked";
  mobility:"free"|"limited"|"fixed";
  hands:boolean;
  captive:boolean;
  strenuous:boolean;
  tags:BodyTag[];
}

type RecordLike = Record<string,unknown>;
const record=(value:unknown):RecordLike=>value && typeof value==="object" && !Array.isArray(value) ? value as RecordLike : {};
const active=(raw:unknown)=>raw===true || record(raw).active===true;
const effects:Record<AttireRestraint,string>={
  rope:"躯干受缚，转身弯腰受限",bound:"双臂与躯干被缚，不能自由用手或奔跑",
  wrist:"双手难以分开，不能正常持械、取物或打手势",ankle:"双脚步幅受限，不能正常行走或奔跑",
  blindfold:"视线被遮断，只能依靠声音、触觉等线索",collar:"颈部戴有项圈，未系绳时仍能走动",
  leash:"活动范围受牵绳长度约束",suspension:"双脚离地，双手吊起，不能站立、行走或自行落地",
  spreader:"双腿不能合拢，不能正常迈步",gag:"不能清晰说话，只能发出含混声音",
};
const poses:Record<keyof typeof ATTIRE_POSE_LABEL,string>={
  stand:"",kneel:"移动前须先起身",prostrate:"伏地，视野受限，起身须先撑起身体",
  bend:"重心前倾，先直身才能正常移动",sit:"起身后才能走动",lie:"先坐起或翻身，不能直接迈步",
  spread:"双腿分开，先调整重心才能行走",legsUp:"双脚离地，先放下腿再支撑身体",
  armsBack:"双臂在背后，不能直接伸手取物",
};

// 只解析明确的现状字段，不扫描正文、记忆、简介和玩家意图。
function currentSymptoms(s:RecordLike, status:RecordLike) {
  const raw=[status.injury,status.note,status.condition,status.poison,s.poison,typeof s.status==="string"?s.status:null,
    ...(Array.isArray(s.statusList)?s.statusList:[])];
  return raw.flatMap(x=>{
    const entry=record(x);
    if(entry.active===false || entry.expired===true || entry.resolved===true)return [];
    const text=typeof x==="string"?x:entry.label??entry.name;
    if(typeof text!=="string")return [];
    return text.split(/[。；;，,、\n]/).map(t=>t.trim()).filter(t=>
      !/^(?:他人|别人|对方)|曾经|先前|此前|担心|假设|如果|疑似|可能|免疫|抵御|预防|(?:未|无|并非|没有|不再|避免)(?:曾|有|再|出现|陷入|被)?(?:中毒|毒发|昏迷|昏厥|失明|失声|麻痹|定身|禁锢|流血|失去意识|晕厥|昏倒|不省人事)|(?:已|刚|刚刚)(?:经)?(?:解除|解毒|痊愈|恢复|消退|苏醒|清醒|醒来)|已解|已醒|从昏迷中(?:醒来|苏醒|清醒)|毒性已消|不省人事后苏醒/.test(t));
  });
}

export function bodyState(sheet:unknown):BodyState {
  const s=record(sheet), status=record(s.status), training=record(s.trainingState), relation=record(s.relationState);
  const a=fadeAttireMarks(s.attire);
  const has=(r:AttireRestraint)=>!!a.restraints?.includes(r);
  const symptoms=currentSymptoms(s,status);
  const symptom=(re:RegExp)=>symptoms.some(t=>re.test(t));
  const flag=(...keys:string[])=>keys.some(k=>active(s[k])||active(status[k]));
  const unconscious=flag("unconscious","fainted") || training.fainted===true || symptom(/昏迷|昏厥|不省人事|昏倒|失去意识|晕厥/);
  const poisoned=flag("poisoned","poison") || symptom(/中毒|毒发|毒入|身中.{0,6}毒|毒伤|毒素发作|中蛊|瘴毒/) ||
    [status.poison,s.poison].some(v=>typeof v==="string" && !!v.trim() && currentSymptoms({poison:v},{}).length>0 && !/^(?:无|无毒|解毒|抗毒|已清|无异常|正常|0|false|none|已消退|毒性已消)$/i.test(v.trim()));
  const held=!!record(s.battleCaptive).id && !!record(s.battleCaptive).holder;
  const fixed=held || flag("immobilized","incapacitated","paralyzed") || symptom(/定身|禁锢|无法动弹|动弹不得|全身麻痹|不能动弹|重伤不起/);
  const captive=held || flag("imprisoned","battleCaptive","captive") || relation.imprisoned===true;
  const restrained=flag("restrained") || relation.restrained===true;
  const blind=has("blindfold") || flag("blind","blinded") || symptom(/失明|双目失明|致盲/);
  const mute=flag("muted","silenced") || symptom(/失声|禁言|哑穴|无法说话/);
  const gag=gagOf(a);
  const speech=unconscious || mute || gag==="sealed" ? "blocked" : has("gag") || gag!=="none" ? "muffled" : "clear";
  const impaired=(part:string)=>a.wounds?.some(w=>w.part===part && ["sever","cripple","break"].includes(w.kind));
  const hand=(side:string)=>impaired(side+"Hand") || impaired(side+"Arm");
  const foot=(side:string)=>impaired(side+"Foot") || impaired(side+"Leg");
  const legs=foot("left")||foot("right");
  const hands=!(fixed || unconscious || has("bound") || has("wrist") || has("suspension") || restrained || a.pose==="armsBack" || (hand("left") && hand("right")));
  const mobility=unconscious || fixed || has("suspension") || (foot("left") && foot("right")) ? "fixed"
    : restrained || has("ankle") || has("bound") || has("leash") || has("spreader") || legs ? "limited" : "free";
  const exhausted=training.numb===true || symptom(/虚脱|脱力|精疲力竭|麻痹|四肢无力|重伤/) || (typeof training.stamina==="number" && training.stamina<=0);
  const tags:BodyTag[]=[];
  const add=(id:string,label:string,effect:string)=>tags.push({id,label,effect});
  if(unconscious)add("unconscious","昏迷","没有主动意识，不能说话、行动、观察或操控物品");
  if(poisoned)add("poisoned","中毒","气力不支，言语和动作需有停顿，不能剧烈发力");
  if(fixed && !held)add("fixed","禁锢","无法主动移动或伸手");
  if(held)add("held","在押","随身受缚，不能反抗、出战、自行解缚、逃走或联络外人。可向看守传音、拒绝条件或作出承诺");
  else if(captive)add("captive","受困","未经脱困不能离开关押处");
  if(exhausted)add("weak","乏力","反应迟缓，不能剧烈发力");
  if(symptom(/流血不止|血流不止|创口不敛/))add("bleeding","流血","伤处仍在出血");
  if(restrained && !has("bound") && !has("wrist"))add("restrained","受缚","双手与行动受限");
  if(blind && !has("blindfold"))add("blind","失明","看不见物体、文字和表情");
  if(mute || gag==="sealed")add("mute","失声","无法发声或传音");
  else if(!has("gag") && gag!=="none")add("mouth","口中受阻","不能清晰吐字");
  if(legs)add("legs","腿脚受伤","不能正常步行");
  if(hand("left") || hand("right"))add("hands","手臂受伤",hands?"只能依靠未受伤的一侧":"双手不能正常用力");
  for(const r of new Set(a.restraints))add(r,ATTIRE_RESTRAINT_LABEL[r],effects[r]);
  if(a.pose && a.pose!=="stand" && !(has("suspension") && ["kneel","prostrate","sit","lie"].includes(a.pose))){
    add("pose",ATTIRE_POSE_LABEL[a.pose],poses[a.pose]);
  }
  return {unconscious,poisoned,blind,speech,mobility,hands,captive,strenuous:!(poisoned||exhausted||fixed||unconscious),tags};
}

export function bodyPrompt(sheet:unknown,name:string):string {
  const state=bodyState(sheet);
  if (!state.tags.length) return "";
  return [`【当前身体约束 · ${name}】`,...state.tags.map(t=>t.label+"："+t.effect+"。"),
    "这些事实限制本人能做、能感知和能表达的事。玩家输入是意图。未解除前不得靠判定成功越过限制；即使旁白写别处，也不能把所见所知转给本人。",
    "姿势转换要有支点和动作过程，悬吊优先于站、坐、跪等旧姿势。解除必须在正文发生后再更新，只改已解除的项。选项必须当下可行，保留等待、呼救或接受救助等可行出路。"
  ].join("\n");
}

/** 只用亲眼能见的衣物重新组装，绝不把整个角色卡透传给对话对象。 */
export function visibleOutfit(sheet:unknown) {
  const a=fadeAttireMarks(record(sheet).attire);
  const {visible}=classifyAttireVisibility(a);
  const worn=Object.fromEntries(visible.map(piece=>[piece.slot,piece]));
  return fadeAttireMarks({worn,pose:a.pose,restraints:a.restraints});
}

export function visibleBodyPrompt(sheet:unknown,name:string):string {
  const s=record(sheet), a=fadeAttireMarks(s.attire),state=bodyState(sheet);
  const visible=state.tags.filter(t=>["unconscious","suspension","bound","wrist","ankle","blindfold","spreader","gag","leash","rope","collar","mouth"].includes(t.id)).map(t=>t.label);
  if (a.pose && ["prostrate","legsUp","armsBack","spread"].includes(a.pose))visible.push(ATTIRE_POSE_LABEL[a.pose]);
  const cover=a.worn.outer || a.worn.armor;
  if (record(s.attire).worn && !cover && (!a.worn.top||!a.worn.bottom))visible.push("衣着显得异常");
  if (!visible.length) return "";
  return `【现场反应 · ${name}】${visible.join("、")}。仅同场、有视线且确实目睹的人才会留意。首次看见明显异常或目睹反常举止，至少写出一个合乎其身份、关系和处境的反应，如惊讶停顿、移开目光、侧身遮挡、默默多看一眼或询问救助。可以沉默，不必人人出声，也不要每轮重复。看不见的人不知情，不推断被遮住的东西、病因和私念。`;
}

export interface BodyAction {
  actionType?:string; actionText?:string; travelTo?:unknown; townTravel?:unknown;
  worldOp?:unknown; inspectChannel?:string; interactionBias?:string;
}
export function bodyActionBlock(sheet:unknown,input:BodyAction):string|null {
  return blockedByState(bodyState(sheet),input);
}

export function blockedByState(state:BodyState,input:BodyAction):string|null {
  if(!state.tags.length)return null;
  const type=input.actionType || "custom";
  const text=String(input.actionText||"").trim().replace(/^选择[：:]\s*/,"");
  const travel=!!input.travelTo||!!input.townTravel||type==="explore";
  const manual=!!input.worldOp||type==="use_item"||type==="hand";
  const wait=/^(?:我|你)?(?:等待(?:他人|救援|别人|有人|他|她)?(?:来)?(?:帮忙|施救|救助|救援|醒来|苏醒|解开绳子)?|等人来解开绳子|等候|静候|歇息|休息|继续昏迷|听天由命|[（(]?空过[）)]?)[。…！!]*$/.test(text);
  if(state.unconscious){
    if(!manual && !travel && !input.inspectChannel && !input.interactionBias &&
      ((type==="pass" || type==="rest") && (!text||wait) || (["option","custom"].includes(type) && wait)))return null;
    return "昏迷中，无法主动行动或说话。可空过等待救援。";
  }
  // 只判断玩家明确施行的动作。要求旁人帮忙时，开口受限仍然生效，手脚的动作归旁人。
  const parts=text.split(/[，,。；;！!\n]|(?:然后|接着|随后|并且)/).map(s=>s.trim())
    .filter(s=>s && !/^(?:我|你)?(?:没有|并未|不再|不打算|不想|不要|并不|不|没|未|想象|如果|假如|等人|等他|等她|等待他|等待她|希望他|希望她|被)/.test(s));
  const asks=(re:RegExp)=>parts.some(x=>re.test(x));
  const does=(re:RegExp)=>parts.some(x=>!/^(?:我|你)?(?:请|要求|央求|拜托|恳求|求)(?:人|他|她|对方|别人|旁人|同伴|朋友|守卫)/.test(x)&&re.test(x));
  if(state.tags.some(t=>t.id==="held") && (manual || travel || type==="combat" || does(/抵抗|反抗|挣脱|挣扎|脱身|解缚|松绑|解开.{0,4}(?:绳|束缚)|逃离|逃走|脱逃|逃跑|逃遁|反击|出招|攻击|运功|出战|还手|偷袭|伤人/)))return "在押受缚，无法反抗或自行脱身。";
  if(state.speech!=="clear" && (type==="dialogue"||type==="speech"||input.inspectChannel==="inquire"||input.interactionBias==="talk"||
    asks(/^(?:我|你)?(?:请|要求|拜托|大声说|小声说|说|求|喊)|对.{1,10}说|说(?:话|出|道|明|服|起|[：:“「])|告诉|询问|打听|开口|聊天|呼救|道谢|呼唤|出声|讲述|报上|道[：:“「]|[喊叫]道|喊出|大喊|呼喊|高声|朗读|回答|答道|交谈|对话|念咒|吟诵|报出|(?:^|我|你|向他|向她)问|^["“「]/))){
    return state.speech==="muffled"?"口中受阻，无法清楚说话。可以点头或发出含混声音。":"此刻无法发声。";
  }
  if(state.blind && (type==="look"||input.inspectChannel==="observe"||
    (type==="observe"&&!asks(/听|闻|触摸|摸索|感知/))||does(/看(?:清|见|向|着|了|一下|一眼|看|书|信|字|图|他|她|门)|观察|环顾|眺望|打量|查看|盯着|辨认.{0,8}(?:字|颜色|面容|脸)|目视|读(?:信|书|字|出|懂)|阅读|扫视|瞄准/))){
    return "视线受阻，无法看清。可尝试听声或摸索。";
  }
  const walking=travel || type==="move" || does(/^(?:我|你)?(?:要|想|准备|直接|现在|马上|立刻)?(?:去|到达|离开|赶往|走$|出门|飞往|飞向|踏入|进入)|双脚着地|拔腿|狂奔|跃起|一跃|跳跃|迈出|迈开|行走|走(?:向|到|出|过|进|去|来|上|下|回|近|远|路|开)|(?:向前|往前|快步|径直|大步|起身)走|跑(?:步|向|到|出|去|来|进|上|下|开)|奔跑|逃跑|赶路|迈步|移动到|前往|启程|动身|飞身|跳起|冲刺|冲向|离开(?:此地|这里|房间|牢房|大殿)|正常行走/);
  if(state.tags.some(t=>t.id==="fixed") && does(/扭头|转身|点头|摇头|抬腿|抬手|伸手|挥手|招手|挪动|向前爬/))return "身体被禁锢，无法主动做出这个动作。";
  if(state.mobility==="fixed" && (walking||type==="combat"||does(/站起|起身|站立|坐下|蹲下|跪下|翻身|落地|踢出|跃起/))){
    return state.tags.some(t=>t.id==="suspension")?"悬吊中，双脚无法着地。须先落地。":"身体无法移动，须先解除限制。";
  }
  if(state.captive && (travel||asks(/离开牢房|出城|启程/)))return "仍被关押，须先脱困。";
  if(state.mobility==="limited" && walking)return "行动受限，无法正常行走。可尝试挪动或解缚。";
  if(!state.hands && (manual||does(/拔剑|拔刀|挥剑|挥刀|举剑|挥拳|抓住|拿起|捡起|取出|伸手|握住|抬手|挥手|双手(?:拿|握|捧|举|抱|推|结印)|递给|递过去|写字|写信|开锁|(?:摘下|取下|解开|扯下|拿掉)(?:自己(?:的)?|我的)?(?:眼罩|口球|蒙眼布)/))){
    return "双手受限，暂时做不到这个动作。";
  }
  if(!state.strenuous && (type==="combat"||does(/全力|疾跑|狂奔|奔跑|跑(?:到|步|出|去|向)|冲刺|飞奔|猛冲|跃起|激战|猛攻|大声喊/))){
    return state.poisoned?"中毒后气力不支，暂时不能剧烈发力。":"气力不足，无法剧烈发力。";
  }
  return null;
}

// 共享最后一层组装，避免风格、地理和其他临时提示覆盖当下的能力边界。
export function bodyMessages(system:string,user:string,name:string,sheet:unknown) {
  const facts=name && bodyPrompt(sheet,name);
  const visible=name && visibleBodyPrompt(sheet,name);
  const reminder=facts ? "【身体核对】以本轮身体约束为准，先核对意识、感官、发声、支点和可用肢体。不可把意图直接写成成功，不能代替本人恢复。只列此刻可行的选项。" : "";
  const reaction=name && !visible ? "现场若有人首次亲眼目睹明显反常的举止，给出符合身份和关系的细小反应。可以惊讶却不说话，不替旁人揭示隐情。" : "";
  return [
    {role:"system" as const,content:[system,facts,visible,reaction].filter(Boolean).join("\n\n")},
    {role:"user" as const,content:[user,reminder].filter(Boolean).join("\n\n")},
  ];
}

export function possibleOptions(sheet:unknown,options:Array<{index:number;text:string}>) {
  const state=bodyState(sheet);
  if (!state.tags.length) return options;
  if (state.unconscious) return [{index:1,text:"等待救援"}];
  const kept=options.filter(o=>!blockedByState(state,{actionType:"option",actionText:o.text}));
  if(kept.length===options.length && kept.length>=2)return options;
  for(const text of ["等待","听听周围的动静"]){
    if(kept.length>=2)break;
    if(!kept.some(o=>o.text===text))kept.push({index:0,text});
  }
  return kept.map((o,i)=>({...o,index:i+1}));
}
