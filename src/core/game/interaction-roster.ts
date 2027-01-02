import { playerRelationships } from "./bond-stage";
import type { ContactLink } from "./world-contacts";
import type { NpcEvent } from "./world-memory";
import { cardGender } from "./character-gender";

const namedTies = new Set(["kin","master","disciple","sworn","lover","spouse","friend","ally"]);
const familiarStages = new Set(["familiar","close","vow"]);

export function interactionRoster(input: {
  player:string; sheets:Record<string,unknown>; links:ContactLink[]; events?:NpcEvent[];
  relMap: Record<string,{level?:number}>; present:string[]; target?:string;
  visible:(name:string)=>boolean;
}) {
  const {player,sheets,present,relMap,target}=input;
  const rows=playerRelationships({playerName:player,links:input.links,events:input.events,includeUnlinked:true});
  const familiar=new Set<string>();
  const severed=new Set<string>();
  for(const link of input.links) if(link.status==="severed" && (link.a===player||link.b===player))
    severed.add(link.a===player?link.b:link.a);
  for(const row of rows) if(familiarStages.has(row.stage) || namedTies.has(row.bond||"")) familiar.add(row.name);
  for(const [name,rel] of Object.entries(relMap)) if(Number(rel?.level)>=20) familiar.add(name);
  const card=(n:string)=>Object.hasOwn(sheets,n) ? sheets[n] as Record<string,any> | undefined : undefined;
  const quick=[...familiar].filter(n=>{
    const s=card(n);
    return n!==player && !severed.has(n) && !!s && !s.dead && s.alive!==false && input.visible(n);
  });
  // 快捷名单只带卡片摘要。单独点名的角色不需要进入快捷名单。
  const summaries:Record<string,unknown>=Object.create(null);
  const names=target ? [target] : [player,...quick];
  for(const n of names){
    const s=card(n);
    if(!s || (n!==player && !input.visible(n))) continue;
    const {age,role,title}=s;
    summaries[n]={name:n,age,role,title,gender:cardGender(s),...(target && (n===player || present.includes(n)) ?
      {attire:s.attire,appearance3D:s.appearance3D,alive:s.alive,dead:s.dead,bodyInteractions:s.bodyInteractions,
       isMinor:s.isMinor,minor:s.minor,consent:s.consent,fainted:s.fainted,canStage:s.canStage,relationState:s.relationState} : {})};
  }
  return {ok:true,me:player,quick,present:present.filter(n=>{const s=card(n);return !!s && !s.dead && s.alive!==false && input.visible(n)}),sheets:summaries};
}
