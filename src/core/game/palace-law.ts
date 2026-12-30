import {normalizeJustice, openCase, setCaseStatus, type CrimeKind, type Evidence} from "./justice";
import {emptyLitigation,ensurePlayerCriminalTrial} from "./justice-trial";
import type {Visit} from "./palace";
type Row=Record<string,any>;

// 入狱与提堂共用一张案卷。被押上堂只是涉嫌重罪，仍可辩护、翻案。
export function arraign(v:Visit,ext:Row,me:string,round:number,day:number,charge?:{crime:CrimeKind;witness:string;line:string}){
  let law=normalizeJustice(ext.justice);
  const confirmedActive=(statuses:string[])=>law.cases.find(c=>c.identityConfirmed!==false&&statuses.includes(c.status))?.id;
  // 重复押解或重载时，先复用通缉/脱逃原案，再复用已在押/在审原案，绝不另开新案。
  let id=confirmedActive(["wanted","escaped"])??(charge?undefined:confirmedActive(["custody","trial"]));
  if(charge||!id){
    const w=String(charge?.witness??"").trim();
    const ev:Evidence[]=charge
      ? [{kind:"witness",...(w?{witnessName:w}:{}),text:charge.line,weight:3},{kind:"paper",weight:1,text:"宫门值簿记有本次拘提的地点与时辰。"}]
      : [{kind:"paper",text:"旧档海捕文书，原案待核。",weight:1}];
    const opened=openCase(law,{crime:charge?.crime??"defiance",round,masked:false,identityConfirmed:true,evidence:ev});
    law=opened.state;id=opened.case.id;
  }
  const existingCase=law.cases.find(c=>c.id===id);
  if(existingCase&&existingCase.status!=="trial"){
    law=setCaseStatus(law,id,"custody",round);
  }
  law.masked=false;
  const c=law.cases.find(c=>c.id===id)!;
  const {litigation,trial}=ensurePlayerCriminalTrial(law.litigation||emptyLitigation(),c,{me,day,round});
  law.litigation={...litigation,trials:[...litigation.trials.filter(t=>t.id!==trial.id),trial]};
  v.venue="justice";v.room="court";v.zone="";v.night.scene=null;v.night.access="";v.night.patrol=null;
  const p=v.palace;p.grants=[];p.covert=[];p.allowed=[];p.vouched=false;p.service.shift=null;
  v.last="金吾卫将你拿下，押往公堂。"+c.label+"案已提审。";
  return law;
}
export function forbiddenOrder(name:string){
  return /(?:内侍|太监|宫廷|金吾|御前|宫中|禁军|亲卫|宫门侍卫).{0,12}(?:服|衣|袍|甲|盔|帽|靴|裤|套|腰牌|刀)|绛色团花束带袍|玄青束带战袍/.test(name.normalize("NFKC").replace(/\s/g,""));
}
/** 涉宫禁重罪时判断对方是否去举报：零随机、无固定概率，优先采纳显式/LLM裁决，否则按角色阵营与信任判断。 */
export function shouldReportCourtGear(sheet:Row|undefined,explicitReport?:boolean):boolean{
  if(typeof explicitReport==="boolean")return explicitReport;
  if(!sheet)return true;
  const role=[sheet.faction,sheet.role,sheet.title,sheet.occupation,sheet.palaceSeat].filter(Boolean).join(" ");
  if(/朝廷|官府|捕快|卫所|金吾|禁军|典狱|巡街|衙役|通政|统领|校尉|都督|侍读/.test(role))return true;
  const rel=sheet.relationState||{};
  const fear=Number(rel.axes?.fear||0);
  const trust=Number(rel.axes?.trust||0);
  if(fear>=55||sheet.royalDisposition==="reserved")return true;
  if(rel.persuaded===true||trust>=40||sheet.royalDisposition==="open")return false;
  return true;
}
/** 写入宫服重罪举报案（同罪名+同证人+同物去重，不重复立案）。 */
export function reportCourtGear(
  rawJustice:unknown,
  input:{me:string;witness:string;itemName:string;itemId?:string;action:string;round:number},
){
  const law=normalizeJustice(rawJustice);
  const tag=input.itemId?input.itemName+"〔"+input.itemId+"〕":input.itemName;
  const exists=law.cases.find(x=>x.crime==="palace_tailoring"&&x.identityConfirmed!==false&&["wanted","custody","trial"].includes(x.status)&&
    x.evidence.some(e=>e.witnessName===input.witness&&e.text.includes(tag)));
  if(exists)return law;
  const w=String(input.witness??"").trim();
  return openCase(law,{
    crime:"palace_tailoring",
    round:input.round,
    masked:false,
    identityConfirmed:true,
    evidence:[
      {kind:"witness",...(w?{witnessName:w}:{}),text:input.witness+"举报"+input.me+input.action+"「"+tag+"」",weight:3},
      {kind:"paper",text:"涉宫禁重罪记录："+input.action+" "+tag,weight:1},
    ],
  }).state;
}
