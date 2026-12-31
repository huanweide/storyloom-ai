import type {Grant} from "./boon-receipt";
export type Person={name:string;gender?:string;outfit?:unknown;initialPack?:string[];role?:string;background:string;faction?:string;abilities?:string[];realm?:string;
  relationNote?:string;publicFame?:number;possessions?:Grant[]};
export type WishUndo={id:string;cursor:number;delay:number;last?:string;created?:string;seed?:string;fact?:string};
export type WorldWish={id:string;hook:string;people:Person[];cursor:number;delay:number;last?:string;done?:boolean};
export const wishAcknowledgment="你的愿望，上天已经知晓，会按照节奏进行还愿。";
export function normalizeWorldWishes(raw:unknown):WorldWish[]{
  if(!Array.isArray(raw)) return [];
  return raw.filter(w=>w && typeof w.id==="string" && typeof w.hook==="string" &&
    Array.isArray(w.people) && Number.isInteger(w.cursor) && w.cursor>=0 && Number.isInteger(w.delay)).slice(-36);
}
