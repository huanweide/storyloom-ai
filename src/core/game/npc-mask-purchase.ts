import { bodyState } from "./body-state";
import { cityLocation, isCitizen } from "./city-life";
import { normalizeEconomy } from "./economy";
import { marketMaskOf, MASK_PRICE } from "./mask-catalog";
import { isShut } from "./town-visit";
import { streetAlive } from "./town-residents";
import { isSelfOwner } from "./trade-bag";
import { purse, setPurse } from "./trade-wallet";
import { normalizeClock, type WorldClock } from "./world-clock";
import type { CraftContext } from "./workshop";

type Market = CraftContext & {session:string;place:string;present:string[]};
type Person = Record<string,any>;
const marketSite = /^(?:黑市(?:巷口|暗巷|巷尾暗铺|[·/](?:巷口|黑门暗铺|牙行))?|黑门暗铺|黑门暗巷|blackmarket(?:\/lane)?)$/;
function atMarket(place:unknown) {
  const leaf = typeof place==="string" ? place.split(/[›>→／]/).at(-1) : "";
  return marketSite.test(leaf?.replace(/\s+/g,"") || "");
}

// 只接受本人作主语的行动句或省略主语的明确打算，不从词语命中推断购买。
const refusal=/(?:拒绝|放弃|取消|绝不|从不|不(?:再|会|要|想|愿|肯|能|用|必|打算|需要)?|无意|无需|无须|别).{0,8}(?:面具|蒙面|遮面|隐匿身份|隐瞒身份|隐藏身份|伪装身份)/;
const indirect=/[“”「」‘’：:？?]|转述|说过|听说|听闻|传闻|问过|告诉|嘱咐|听见|据说|代购|代买|帮忙|送给|转交|交给|捎给|带给|回忆|曾经|昨天|已经|如果|假如|一旦|要不要|是否/;
const buying=/^(?:购买|购置|买下|买|购入|置办|需要|戴上|戴|弄到|重买|补买)(?:一?[张副个只具])?(?:覆面|遮脸|遮面|黑市)?面具(?:自用|自己用|遮脸|遮面|隐匿身份)?$/;
const covering=/^(?:蒙面|遮面|掩人耳目|隐匿身份|隐瞒身份|隐藏身份|伪装身份|不露真容|不想被认出|不愿被认出|躲避追捕)(?:来|去|行事|出门|进城|赶路|赴约|脱身)?$/;
function ownAction(clause:string,name:string) {
  const line=clause.startsWith(name)?clause.slice(name.length):clause;
  const action=line.replace(/^(?:我自己|我|本人|自己|在下)?(?:今晚|今天|现在|此刻)?(?:决定|准备|打算|想要|正想|想|需要|要|得|亲自|必须|务必|计划)?(?:先|亲自)?(?:前往|去|到|在|来)?(?:黑市(?:巷口)?)?/,"");
  if(buying.test(action)||covering.test(action))return true;
  // 拦截案件、他人的任务和转述，避免把“刺杀案”“蒙面人”误解为本人出手。
  return /^(?:蒙面|遮面)?(?:潜入|夜探|伏击|刺杀|行刺)(?:[\u4e00-\u9fff]{1,10})?$/.test(action)
    && !/案|消息|计划|任务|调查|被|卷宗|幕后|线索|事件|行动|经过|嫌疑|传闻|之事|者|的人/.test(action);
}
function wantsMask(s:Person,purpose:string,name:string) {
  const motives=[purpose,s.intent,s.currentGoal,s.goal,s.desire,s.wish,s.plan,s.cares]
    .filter((v):v is string=>typeof v==="string" && v.length<=240).map(v=>v.replace(/\s+/g,""));
  if(motives.some(line=>refusal.test(line)))return false;
  return motives.some(line=>!indirect.test(line) && line.split(/[，,。！；;]/).some(t=>ownAction(t,name)));
}

function explicitReplacement(s:Person,name:string){
  return [s.intent,s.currentGoal,s.goal].some(v=>typeof v==="string" && /补买|重买/.test(v) && ownAction(v.trim(),name));
}
function marketVisit(c:Market,name:string,s:Person,clock:WorldClock) {
  const where=s.status?.location || s.location || s.currentPlace || s.place;
  const city=isCitizen(s) && s.streetSlot===-2 ? cityLocation(s,clock) : null;
  const stay=c.ext.townVisit?.inn?.people?.[name];
  const reserved=city && (stay?.date===clock.day || stay?.stay===clock.day);
  const present=c.present.includes(name);
  const absent=(where && !atMarket(where)) || (city && city[0]!=="blackmarket") || reserved;
  const here=!absent && (!!where || !!city || present && atMarket(c.place));
  // 仅在有离店证据时解除本次购买限制。摘下、破碎或临时失去视线均不算离店。
  const last=s.maskPurchase;
  const known=(p:unknown)=>typeof p==="string" && p.trim() && !/^(未知|未详|行踪不明)$/.test(p.trim());
  const gone=reserved || (city && city[0]!=="blackmarket") || (known(where)&&!atMarket(where)) || (present&&known(c.place)&&!atMarket(c.place));
  if(last && !here && !last.left && gone)last.left=true;
  if(!here || last && last.session===c.session && last.round===c.round)return false;
  if(last && !last.left && (last.replacement || !explicitReplacement(s,name)))return false;
  return wantsMask(s,city?.[2] || "",name);
}

/** 只结算 NPC 自己有凭据的消费，不在玩家的 townBag、公共见闻或公开卡片中登记。 */
export function buyNpcMasks(c:Market):void {
  const {ext,sheets,me,round,session}=c;
  const clock=normalizeClock(ext.clock);
  if (isShut("blackmarket",clock.period)) return;
  const currency=normalizeEconomy(ext.economy).wallet.currency;
  for (const [name,s] of Object.entries(sheets)) {
    if (!s || isSelfOwner(name,[me]) || !streetAlive(s) || s.status?.dead || s.status==="死亡" ||
      s.forSale || s.absent || s.away || s.missing || s.travelling || s.sleeping || s.status?.sleeping ||
      s.status?.away || s.status?.missing || s.battleCaptive || s.captive || s.status?.imprisoned ||
      s.companion && !s.companion.embodied ||
      ext.partyMembers?.includes(name) || ext.deaths?.includes?.(name) || ext.deaths?.[name] ||
      !marketVisit(c,name,s,clock) || marketMaskOf(s)) continue;
    const body=bodyState(s);
    if (body.unconscious || body.captive || !body.hands || body.mobility!=="free") continue;
    // 通用交易在缺账时允许估算起始金，此处只认已有货币行或已入档的钱袋。
    if (s.money==null && s.spiritStones==null && !c.items.some(i=>i.owner===name && i.name===currency)) continue;
    const cash=purse(c,name);
    if (cash===null || cash<MASK_PRICE) continue;
    const purchase={...c};
    setPurse(purchase,name,cash-MASK_PRICE,"黑市购入面具");
    c.items.splice(0,c.items.length,...purchase.items);
    s.marketMask={source:"黑市",paid:MASK_PRICE,worn:true,round};
    s.maskPurchase={session,round,day:clock.day,replacement:explicitReplacement(s,name),line:"我在黑市花了"+MASK_PRICE+currency+"买下面具。"};
  }
}
