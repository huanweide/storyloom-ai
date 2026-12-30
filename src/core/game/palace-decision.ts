import type {SelectionDecision} from "./palace-selection";
type Row=Record<string,any>;
export const order=["accept","refuse","caught","counter","escape"] as const;
export type Decision={outcome:typeof order[number];line:string;take:boolean;invite:boolean;promote:boolean;target?:string};
export const ruling=Symbol("宫中当面答复");
export const selectionRuling=Symbol("集体选拔裁决");
export function readSelectionDecision(body:Row):SelectionDecision{
  const d=Reflect.get(body,selectionRuling) as SelectionDecision|undefined;
  if(!d)throw Error("须先完成集体考核并分派全部候选人，才能入籍领物。");
  return d;
}
export function readDecision(body:Row):Decision{
  const d=Reflect.get(body,ruling) as Decision|undefined;
  if(!d)throw Error("须先听当事人答复，不能自行决定结果。");
  return d;
}
export function parseDecision(raw:string):Decision{
  const data=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,""));
  if(!data||!order.includes(data.outcome)||typeof data.line!=="string"||!data.line.trim())throw Error("答复不完整，本次未结算。");
  return {outcome:data.outcome,line:data.line.trim().slice(0,300),take:data.take===true,invite:data.invite===true,promote:data.promote===true};
}
export const requests:Record<string,string>={
 palaceApply:"报名内侍。成年且符合条件可入宫候验（当前开发设定为报名后第 3 日验身到期，到期未谈妥免验将不可逆净身入籍，生命值减 10，名声加『阉人』）。不在这里决定免验，不收银封。",
 palaceInspection:"与验身掌事当面商量免验，可零银说服也可自愿附银封，可拒绝、还价或同意。还价与拒绝不扣钱，同意则登记假籍。",
 palaceGuard:"侍卫招募。按实有武艺、战绩、临场表现和说辞判断，真正有本事或口才能取信均可。不得用固定价码、概率或心动率，不收银封。",
 palacePost:"侍卫执行指定差遣。根据历次记录、行动内容和表现决定功过及是否够格升一级（每次最多升一级，满级禁军都督不再升）。敷衍和重复邀功不能升。不要直接宣布最终官阶。",
 palaceFetch:"请当面内侍潜入尚衣局代取指定整套制衣。可能不肯、谈条件、得手或被查获。钱不等于同意。",
 palaceRaid:"玩家亲自潜入尚衣局寻找指定整套衣物。看巡防、时间、掩护、行动方案，可能空手撤离或被抓。",
 palaceOverpower:"尝试制伏、击昏或杀死眼前值守。结合双方武艺、现场和目击者，已被识破就当场拘拿。只有得手且未被发现才可搜身。",
 palaceTry:"尝试穿越宫门。按实际理由、证据、换防、技能、说辞及守卫反应；无故不准。拒绝与当场抓获分开。",
 palaceBribe:"请求值守内侍暂离，听其开价、意愿和风险。拒绝或翻脸都可能。",
 palaceFlirt:"宫女回应玩家的话，是否愿意望风由她判断。接受指愿意帮忙。",
 palaceInvite:"仅判断本次具体约定。独立自愿，受威胁、缺乏信任或不愿均拒绝。绝不可用钱代替同意。",
 palaceServe:"茶已送到。根据主人意愿和交往判断是否主动邀请夜谈，invite 表示明确邀请。",
 palaceMeet:"赴夜约。根据巡防、时辰、望风人、风声和身份判断是否被撞见，或对方反悔。"
};
export function needsDecision(b:Row){
  return (Object.hasOwn(requests,b.op)||b.op==="palaceSelection")&&!(b.op==="palaceMeet"&&b.choice==="leave")&&!(b.op==="palaceInspection"&&b.choice==="cancel");
}
