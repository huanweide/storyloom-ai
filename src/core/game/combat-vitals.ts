type Card=Record<string,any>;
const percent=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):undefined;
const values=(s?:Card)=>[s?.status?.hp,s?.trainingState?.stamina,s?.status?.stamina,s?.trainingState?.health].map(percent);

// 旧档有多栏时先认角色卡气血，缺失再取体力。只在数值真的变动时同步，不批量改老档。
export function vitality(s?:Card) {
  return values(s).find(n=>n!==undefined);
}
export function startingHp(s:Card,max:number) {
  return Math.max(1, Math.round(max*(vitality(s)??100)/100));
}
export function setVitality(s:Card,n:number) {
  const hp=percent(n);
  if(hp===undefined)return;
  if(!s.status||typeof s.status==="object")s.status={...s.status,hp,stamina:hp};
  if(s.trainingState||typeof s.status!=="object")s.trainingState={...s.trainingState,stamina:hp,health:hp};
}
export function trackVitals(sheets:Record<string,Card>){
  const before=new Map(Object.entries(sheets).map(([name,s])=>[name,values(s)]));
  return (latest:Record<string,Card>)=>{
    for(const [name,s] of Object.entries(latest)){
      const old=before.get(name);
      if(!old||!s||typeof s!=="object")continue;
      const change=values(s).find((n,i)=>n!==undefined&&n!==old[i]);
      if(change!==undefined)setVitality(s,change);
    }
  };
}

export function trainingLevel(s:Card){
  const xp=s.study?.conditioning;
  return Number.isSafeInteger(xp)?Math.max(0,Math.min(10,Math.floor(xp/2))):0;
}
export function conditionBody(s:Card){
  const xp=s.study?.conditioning;
  s.study={...s.study,conditioning:Math.min(20,1+(Number.isSafeInteger(xp)?Math.max(0,xp):0))};
}
export function finishBout(s:Card,hp:number,max:number,id:string) {
  if(!s||s.study?.lastBout===id||!Number.isFinite(hp)||!(max>0))return;
  conditionBody(s);
  s.study.lastBout=id;
  // 退场保留一线气血。生死仍由原来的战后规则决定。
  setVitality(s,Math.max(1,Math.round(100*hp/max)));
}
