import type { CraftContext, Shop } from "./workshop";
import { streetAlive } from "./town-residents";
import { isSelfOwner } from "./trade-bag";
import { confined } from "./justice-prison";

export function travellingArtisans(c:CraftContext){
  // 赴约者抵达前，人物卡仍记出发地。只认尚未结案且确有余程的行程。
  const inTransit=new Set<string>();
  const jobs=c.ext.pacts?.jobs;
  if (Array.isArray(jobs)) for (const job of jobs) {
    if (job?.terms?.holder && ["active","proved"].includes(job.stage) && c.ext.pactNews?.roads?.[job.id]?.left>0) {
      inTransit.add(job.terms.holder);
    }
  }
  return inTransit;
}

/** 别处的同名房间不能作本地证据。楼内旧档只存「听雨楼·花厅」，归属沿实际在职门牌。 */
export function cityOfStop(c:Pick<CraftContext,"ext">,raw:string) {
  let place=String(raw||"").trim();
  const seen=new Set<string>();
  while(place&&!seen.has(place)&&seen.size<12){
    seen.add(place);
    const parent=c.ext.places?.parents?.[place];
    if(typeof parent==="string"&&parent.trim()){place=parent.trim();continue}
    const top=place.split(/[·/]/,1)[0].trim();
    if(top!==place){place=top;continue}
    return place;
  }
  return "";
}
export function rainPost(c:Pick<CraftContext,"ext"|"sheets">,name:string,city:string) {
  const a=Object.hasOwn(c.sheets,name)&&c.sheets[name];
  if(!a||a.townVenue&&a.townVenue!=="brothel"||a.relationState?.townVenue&&a.relationState.townVenue!=="brothel")return false;
  const home=a.origin==="brothel-seed"?"落石镇":String(a.city||a.location||"");
  if(a.origin!=="brothel-seed"&&a.townVenue!=="brothel"&&a.relationState?.townVenue!=="brothel")return false;
  const stops=[a.status?.location,a.location,a.city,a.place].filter(Boolean);
  return stops.length>0&&stops.every(p=>{
    const root=cityOfStop(c,p);
    return (root==="听雨楼"||root==="青楼"?home:root)===city;
  });
}
export function workshopLocal(c:CraftContext,shop:Pick<Shop,"keeper"|"city"|"kind">,name:string,day:number,inTransit=travellingArtisans(c)) {
  if (inTransit.has(name)||!Object.hasOwn(c.sheets,name) || isSelfOwner(name,[c.me])) return false;
  const s=c.sheets[name];
  if (!streetAlive(s) || s.isPlayer || s.isSelf || s.status?.dead || s.status?.alive===false || s.unavailable || s.trainingState?.fainted ||
      s.missing || s.status?.missing || s.absent || s.away || s.status?.away || s.travelling ||
      s.relationState?.missing || s.status?.imprisoned || s.arrival>day ||
      c.ext.partyMembers?.includes(name) || confined(c.ext.justice,name,day)) return false;
  // 过客到期便离城，已有长期来往的沿用居民规则。
  if (s.arrival && day-s.arrival>=6 && !s.cityStory && !(c.ext.townVisit?.city?.people?.[name]?.trust>0)
      && !(c.ext.townVisit?.inn?.people?.[name]?.trust>0)) return false;
  if (s.craftPost && (name===shop.keeper ? s.craftPost!==shop.city+"/"+shop.kind :
    !String(s.craftPost).startsWith(shop.city+"/"))) return false;
  if (s.origin==="brothel-seed"||s.townVenue==="brothel"){
    if(rainPost(c,name,shop.city))return true;
    if([s.status?.location,s.location,s.city,s.place].some(p=>p&&cityOfStop(c,p)!==shop.city))return false;
  }
  // 明确去向优先。无法解释的地点不按玩家所在城市兜底。
  let place=String(s.status?.location || s.location || s.place || s.city || "").trim();
  if (place) {
    if(name===shop.keeper && ((shop.kind==="sword" && /^(青砚剑斋|锻造坊)/.test(place)) ||
        (shop.kind==="cloth" && /^(霓裳阁|制衣坊|衣服坊)/.test(place))))return true;
    const seen=new Set<string>();
    while (place && !seen.has(place) && seen.size<12) {
      if (place===shop.city || place.split(/[·/]/,1)[0].trim()===shop.city) return true;
      seen.add(place);
      place=String(c.ext.places?.parents?.[place] || "").trim();
    }
    return false;
  }
  if (name===shop.keeper || s.craftPost) return true;
  // 老档的无地址常住民属于初始城，不复制到帝都或新据点。
  return shop.city==="落石镇" && (s.isTownNpc || s.origin==="town-resident" && s.streetSlot!==-1);
}
