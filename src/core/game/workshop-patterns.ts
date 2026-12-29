import type { GameItem } from "./types";
import type { AttireSlot } from "./attire";
import type { Kind } from "./workshop-site";
import type { CraftContext, WorkshopBook } from "./workshop";
export type Produced = GameItem & {craft:NonNullable<GameItem["craft"]>};

export type Recipe = { privateTo?:{city:string;maker:string}; id:string; name:string; kind:Kind; slot:AttireSlot; needs:string[]; days:number; fee:number; atk:number; def:number; method:string };
function pattern(id:string,name:string,slot:AttireSlot,needs:string[],days:number,fee:number,atk:number,def:number,method:string):Recipe {
  return {id,name,kind:slot==="held"||slot==="armor"?"sword":"cloth",slot,needs,days,fee,atk,def,method};
}
export const patterns = [
  pattern("spring","寒泉剑","held",["断刃","泉水"],3,22,6,0,"看断口，叠锻旧刃，用泉水收锋。"),
  pattern("saber","雁翎刀","held",["断刃"],1,9,3,0,"截去裂口，锤出弧背，适合初学。"),
  pattern("scale","叠鳞护甲","armor",["断刃","净布"],2,17,0,5,"旧铁裁成小鳞，缝在布托上分散冲击。"),
  pattern("fan","藏刃折扇","held",["磨好的短刀","净布"],2,18,3,2,"以短刃为骨，蒙布护手。"),
  pattern("coat","听雪斗篷","outer",["净布"],1,9,0,2,"锁住肩线，错开两侧的风口。"),
  pattern("jacket","绗棉短褂","top",["样衣","棉絮"],2,14,0,4,"沿样衣留量，细绗棉絮作缓冲。"),
  pattern("shoes","踏云靴","shoes",["净布","皮革"],2,15,1,2,"叠皮纳底，收紧踝口，稳住发力。"),
  pattern("cuff","织锦护腕","accessory",["合身样衣"],1,11,1,1,"拆下绣片作贴衬，护住持剑的手腕。"),
  pattern("skirt","百褶行裙","bottom",["净布","丝线"],2,13,0,3,"暗缝裙褶，跨步时散开，收步时合拢。"),
];
export const stockList = {sword:[["断刃",3],["泉水",5],["净布",3],["玄铁",18],["精铁",7],["黄铜",5],["皮革",6],["木料",3]],cloth:[["净布",2],["棉絮",4],["皮革",6],["丝线",3],["绸缎",9],["毛毡",5],["油布",6],["纱罗",7]]} as const;

export function produce(c:CraftContext,book:WorkshopBook,r:Recipe,maker:string,work:number,day:number):Produced {
  const id="wf:"+ ++book.serial;
  const name=r.name;
  const effect={atk:r.atk? r.atk+work:0,def:r.def?r.def+work:0};
  const source=book.city+" · "+maker+"制于第"+day+"日";
  return {name,category:r.kind==="sword"&&r.slot==="accessory"?"other":r.slot==="held"?"weapon":r.slot==="armor"?"armor":"clothing",quantity:1,owner:c.me,
    effect,acquiredRound:c.round,source,description:r.method,price:r.fee+work*2,equipped:false,
    craft:{id,slot:r.slot,maker,city:book.city,recipe:r.id,day,durability:100,work,history:[source]}};
}
