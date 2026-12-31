type Sheets=Record<string,Record<string,any>>;
const keys=["boonStart","boonEffects","boonLedger","abilities","abilityLimits","study","powerPanel",
  "cultivation","realm","relicState","recordings","companion","attire","autoOutfit"] as const;

export type BoonUndo={name:string;key:typeof keys[number];old:unknown}[];

// 只在本轮结算的前后比对。记录变化字段，避免把整份人物档案存进每一轮。
export function beforeBoon(sheets:Sheets,hero:string,joined?:string,target?:string,wearers:string[]=[]) {
  const names=new Set([hero,joined,target,...wearers,...Object.keys(sheets).filter(n=>sheets[n]?.companion || sheets[n]?.relicState)]
    .filter((n):n is string=>!!n && !(n in Object.prototype)));
  const rows=[...names].flatMap(name=>keys.filter(key => !["attire","autoOutfit"].includes(key) || wearers.includes(name)).map(key=>({name,key,raw:JSON.stringify(sheets[name]?.[key]??null)})));
  return ()=>{
    const undo:BoonUndo=[];
    for(const {name,key,raw} of rows){
      if(raw!==JSON.stringify(sheets[name]?.[key]??null)) undo.push({name,key,old:JSON.parse(raw)});
    }
    return undo;
  };
}

export function undoBoons(sheets:Sheets,rows:BoonUndo) {
  for (const {name,key,old} of rows){
    if(!keys.includes(key) || !Object.hasOwn(sheets,name)) continue;
    const card=sheets[name];
    if(key==="companion" && old===null && card.companion){
      delete sheets[name];
      continue;
    }
    if(old===null) delete card[key];
    else card[key]=old;
  }
}
