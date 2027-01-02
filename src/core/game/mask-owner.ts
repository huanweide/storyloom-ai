import {marketMaskOf,MASK_PRICE} from "./mask-catalog";
import {normalizeJustice,setMask} from "./justice";

type Row=Record<string,any>;

// 扮演者的实物放在现有城镇行囊，其余人随本人卡片走。切换时只搬一次。
export function switchMaskOwner(ext:Row,sheets:Row,from:string,to:string,round:number){
 if(!from||from===to)return false;
 const raw=ext.townBag?.面具;
 const count=Number.isSafeInteger(raw)&&raw>0?raw:0;
 const current=marketMaskOf(sheets[to]);
 if(!count && !current && !ext.justice?.masked && !ext.rainAuction?.masked)return false;
 if(count){
   if(!Object.hasOwn(sheets,from) || !sheets[from])throw Error("原人物卡缺失，无法核对面具归属。");
   sheets[from].marketMask={source:"黑市",paid:MASK_PRICE,round,quantity:count,worn:ext.justice?.masked===true};
 }
 const bag={...ext.townBag};
 delete bag.面具;
 if(current){
   bag.面具=current.quantity??1;
   delete sheets[to].marketMask;
 }
 ext.townBag=bag;
 if(!!ext.justice?.masked!==!!current?.worn)ext.justice=setMask(normalizeJustice(ext.justice),!!current?.worn,round);
 if(ext.rainAuction?.masked)ext.rainAuction={...ext.rainAuction,masked:false};
 return true;
}

export const maskSessions={orderBy:{updatedAt:"desc" as const},take:1,select:{
  extensions:true,id:true,currentRound:true,updatedAt:true,status:true
}};

// Prisma 嵌套写保证人物与当前章节的行囊一起更新。历史章节保持当时的库存。
export function maskTransfer(saga:Row,data:Row){
 if(!Object.hasOwn(data,"playAsName") || !saga.playAsName || saga.playAsName===data.playAsName)return;
 const live=saga.sessions?.[0];
 if(live?.status!=="active")return;
 const ext={...live.extensions};
 const sheets=structuredClone(data.characterSheets||saga.characterSheets||{});
 if(!switchMaskOwner(ext,sheets,saga.playAsName,data.playAsName||"",live.currentRound))return;
 data.characterSheets=sheets;
 data.sessions={update:{where:{id:live.id,updatedAt:live.updatedAt},data:{extensions:ext}}};
}
