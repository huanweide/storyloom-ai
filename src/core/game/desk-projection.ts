import type { RelationState } from "./relation-state";
import type { AttireState } from "./attire";

export interface DeskPerson extends Pick<RelationState, "axes" | "pressure" | "imprisoned" | "persuaded"> {
  name: string;
  saved?: boolean;
  established?: boolean;
  gender?: string;
  mood?: string;
  role?: string;
  realm?: string;
  avatarVersion?: number;
  drawKeys?: { art:string; real:string };
  latestOutfitShot?: { key:string; url:string };
  attire?: Pick<AttireState,"worn"> & Partial<AttireState>;
  body?: import("./body-state").BodyState;
  arousal?: { value:number; label:string; noticeable:boolean; hint:string };
}

export function deskOrder(names: readonly string[], me: string, people: Record<string, {saved?:boolean;axes:{affection:number}}>) {
  const added = Object.keys(people).filter(name=>people[name].saved);
  return Array.from(new Set([...names,...added]))
    .filter(n=>n && n!==me && Object.hasOwn(people,n))
    .sort((a,b)=>people[b].axes.affection-people[a].axes.affection);
}

export function deskFocusFor(names: string[], selected: string | null) {
  return selected && names.includes(selected) ? selected : names[0] || "";
}

export function deskAvatar(sagaId: string, name: string, person?: DeskPerson) {
  if (!name) return undefined;
  return person?.latestOutfitShot?.url ||
    `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}${person?.avatarVersion ? "&v="+person.avatarVersion : ""}`;
}
