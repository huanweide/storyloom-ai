// 录音是独立演绎，编号和裁切区间见 public/audio/sfx/wardrobe/CREDITS.md。
export type VoiceGender = "female" | "male";
export type VoiceMood = "soft" | "gasp" | "moan" | "sigh" | "climax" |
  "hum" | "question" | "ah" | "laugh" | "ya" | "pout" | "shy" | "greeting" | "wink" | "delight";
// 每套只允许一个录音文件。每个切点是起始毫秒和持续毫秒，含首尾短淡化。
export const voiceBanks = {
  female: {
    file:"f-mv-238641",
    cues:{
      hum:[0,412],
      wonder:[507,545],
      oh:[1147,478],
      ah:[1720,310],
      laugh:[2125,643],
      giggle:[2863,323],
      ya:[3281,427],
      yip:[3803,267],
      eh:[4165,260],
      mhm:[4520,343],
    },
  },
  male: {
    file:"m-lucky-252046",
    cues:{
      hum:[0,779],
      mhm:[874,874],
      oh:[1843,630],
      ah:[2568,763],
      laugh:[3426,945],
      ha:[4466,664],
      ya:[5225,718],
      yip:[6038,446],
      wonder:[6579,686],
      ok:[7360,626],
      pout:[8081,718],
      delight:[8894,764],
    },
  },
} as const;

export type Take<Cue extends string=string>={clips:[Cue,...Cue[]];gain:number};
type Bank<G extends VoiceGender> = Record<VoiceMood,Take<keyof typeof voiceBanks[G]["cues"] & string>>;

export const buttons = [
  {label:"嗯",mood:"hum"}, {label:"啊",mood:"ah"},
  {label:"哈",mood:"laugh"}, {label:"呀",mood:"ya"},
] as const;

export const voiceTakes:{[G in VoiceGender]:Bank<G>}={
  female: {
    soft: {clips:["hum","mhm"],gain:.55},
    gasp: {clips:["oh","eh"],gain:.76},
    moan: {clips:["hum","ah"],gain:.65},
    sigh: {clips:["oh","mhm"],gain:.58},
    climax: {clips:["ya","oh"],gain:.79},
    hum: {clips:["hum","wonder"],gain:.81},
    question: {clips:["wonder","eh"],gain:.78},
    ah: {clips:["oh","ah"],gain:.79},
    laugh: {clips:["laugh","giggle"],gain:.74},
    ya: {clips:["ya","yip"],gain:.73},
    pout: {clips:["hum","eh"],gain:.70},
    shy: {clips:["mhm","hum"],gain:.61},
    greeting: {clips:["wonder","ya"],gain:.74},
    wink: {clips:["giggle","eh"],gain:.74},
    delight: {clips:["laugh","ya"],gain:.77},
  },
  male: {
    soft: {clips:["ok","hum"],gain:.56},
    gasp: {clips:["oh","ha"],gain:.71},
    moan: {clips:["hum","ah"],gain:.65},
    sigh: {clips:["ah","ok"],gain:.59},
    climax: {clips:["ya","oh"],gain:.78},
    hum: {clips:["mhm","hum"],gain:.74},
    question: {clips:["wonder","mhm"],gain:.75},
    ah: {clips:["oh","ah"],gain:.76},
    laugh: {clips:["ha","laugh"],gain:.75},
    ya: {clips:["ya","yip"],gain:.72},
    pout: {clips:["pout","hum"],gain:.70},
    shy: {clips:["ok","hum"],gain:.64},
    greeting: {clips:["mhm","ok"],gain:.73},
    wink: {clips:["laugh","ha"],gain:.71},
    delight: {clips:["delight","ya"],gain:.71},
  },
};

// 只从主动操作入口调用。自动眨眼、待机、镜头、复位以及重复点选不触发。
const cues:Record<string,VoiceMood>={
  happy:"laugh",wink:"wink",curious:"question",pout:"pout",shy:"shy",glance:"greeting",
  Idle_Talking_Loop:"greeting",Walk_Loop:"hum",Dance_Loop:"ya",Sitting_Idle_Loop:"ah",
  sit_side:"hum",kneel_seiza:"shy",lean_wall:"ah",bow_low:"question",lie_side:"shy",
  sit_lounge:"hum",stand_arch:"delight",
};

export function voiceForAction(previous:string,next:string):VoiceMood|undefined {
  return previous!==next && Object.hasOwn(cues,next) ? cues[next] : undefined;
}
