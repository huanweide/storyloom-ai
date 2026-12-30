import type { publicVisit } from "@/core/game/night-story-server";
import type { SleepSceneView } from "@/core/game/sleep-scene";
import { innCard } from "@/core/game/inn-cast";
import { innGuestActs } from "@/core/game/inn-scene";

type Visit = ReturnType<typeof publicVisit>;
type Target = NonNullable<Visit["crime"]["target"]> & {
  visibleClothes?: {slot:string; name:string}[];
  canKiss?: boolean;
  canHug?: boolean;
};
export type RoomCue = {target:string; kind:string; id:string};
export type RoomView = Visit & {crime: {
  roomKey?:string;
  targets?:Target[];
  dialogue?:{target:string;speaker:string;line:string}[];
  lastCue?:RoomCue | null;
}};
export type RoomPick = {
  name:string;
  part:"person"|"head"|"hand"|"foot"|"torso"|"clothes"|"bed"|"chest"|"table";
  slot?:string;
};
export type RoomAct = (op:string, payload:Record<string,unknown>)=>Promise<boolean>;
export type RoomKind = "chat"|"inspect"|"wake"|"talk"|"kiss"|"hug"|"withdraw";

export function roomScene(x?:RoomView):SleepSceneView|null {
  const s=x?.sleepScene;
  if (!x || x.entry.outside || x.watch.guard || x.watch.held || x.v.night.scene ||
      !s?.active || s.mode!=="room_bed" || !s.actors.length) return null;
  if(x.v.venue==="brothel" && x.v.room!=="room") return null;
  if(x.v.venue==="inn" && ["","lobby","coffer"].includes(x.v.room)) return null;
  return s;
}

export function roomTarget(x:RoomView, name:string):Target|undefined {
  const targets:Target[]=x.crime.targets ?? (x.crime.target ? [x.crime.target] : []);
  return targets.find(t=>t.name===name);
}

export function canVisitAtNight(x:RoomView) {
  const e=x.entry;
  return !e.outside && (e.infiltrated || (e.privateDoor && !e.mine && !e.paid));
}

// 同客栈内原有客人动作的限制，唤醒统一走寝房动作。
export function guestActions(x:RoomView, name:string) {
  const t=x.tavern;
  if(x.v.venue!=="inn" || !t || t.hall) return [];
  const guest=t.cards.find(c=>c.name===name);
  if(!guest) return [];
  const clue=name+" · "+(innCard(name)?.sample || "一封发黄的家书");
  return innGuestActs(guest,{hall:false,infiltrated:x.entry.infiltrated,day:x.clock.day,canAct:t.guests.includes(name)})
    .filter(({op})=>{
      if(op==="rouse") return false;
      if(op==="reveal" || op==="studyRoom")
        return !x.entry.paid && x.entry.guest.name===name && (op!=="studyRoom" || !x.v.night.clues.includes(clue));
      return op!=="apologize" || !x.v.stolen.includes("客房/"+name);
    });
}
