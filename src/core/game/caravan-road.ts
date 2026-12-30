import type { Book } from "./field-district";
import type { Field } from "./field-story";
import type { CraftContext } from "./workshop";
import { normalizeClock } from "./world-clock";
import { workshopCity } from "./workshop-site";
import { visitView } from "./town-visit";
import { workshopLocal } from "./workshop-presence";
import { instant } from "./tidings-network";
import { citizen, traveler, exchange, money, quote, tag, forSale, wants, vendor, type Dealer, type Stall } from "./caravan-exchange";
import { ledgerOf,recallMerchants,type Road } from "./caravan-ledger";

function available(c:CraftContext,who:string){
  const a=c.sheets[who];
  return a&&!a.dead&&!a.status?.dead&&!a.imprisoned&&!a.relationState?.imprisoned&&!a.missing&&!a.travelling&&!a.trainingState?.fainted;
}
/** 每一处地点用同一个在场名单，原籍与外来角色不按姓名合并。 */
export function dealersAt(b:Book,c:CraftContext,f:Field,at:number){
  const rows:Dealer[]=[];
  for(const a of b.areas)for(const home of a.fields)for(const [i,person] of home.actors.entries()){
    const life=person.life;
    if(!life||Object.hasOwn(c.sheets,life.id)||life.id!=="field:"+home.id+":n"+i)continue;
    const dest=life.stop;
    if(dest?person.at===-1&&"field" in dest&&dest.city===f.region&&dest.field===f.id&&dest.at===at:home===f&&person.at===at)
      rows.push(traveler(home,i));
  }
  if(at===0)for(const road of (c.ext.caravan?.roads??[]) as Road[]){
    if(road.city!==f.region||road.field!==f.id||f.tick<=road.start||f.tick-road.start>=5||instant(c)>=road.until||
      !available(c,road.who)||c.sheets[road.who].caravanTrip!==f.id||c.sheets[road.who].away!=="走商")continue;
    rows.push(citizen(c,road.who));
  }
  return rows;
}
export function atCounter(b:Book,c:CraftContext,city:string,kind:string){
  const rows:Dealer[]=[];
  for(const a of b.areas)for(const f of a.fields)for(const [i,person] of f.actors.entries()){
    const life=person.life,stop=life?.stop;
    if(person.at===-1&&life&&stop&&"shop" in stop&&stop.city===city&&stop.shop===kind&&!Object.hasOwn(c.sheets,life.id))rows.push(traveler(f,i));
  }
  return rows;
}
const interest=(p:Dealer)=>/商人|行商|掌柜|货郎/.test(p.role)?1:/护卫|镖师|猎|旅客|巡|侠|捕快|武者|剑客/.test(p.role)?3:0;
function fair(b:Book,c:CraftContext,stall:Stall,seller:Dealer,buyers:Dealer[],focus?:string){
  const held=c.items.filter(i=>i.owner===seller.id&&(!focus||tag(i)===focus)&&forSale(b,c,seller,i));
  for(const i of held){
    const cost=quote(b,i,false);
    if(!cost||money(c,seller)==null)continue;
    const recent=(c.ext.caravan?.trades??[]).filter((r:{item:string})=>r.item===tag(i)).slice(-4);
    // 不回卖给刚脱手的人。同一件货优先卖给有用途的人，禁止两名货郎原地倒手刷账。
    const candidates=buyers.filter(p=>p.id!==seller.id&&p.id!==c.me&&interest(p)>0&&wants(c,p,i)&&
      i.craft?.maker!==p.id&&(money(c,p)??-1)>=cost&&!recent.some((r:{from:string;to:string})=>r.from===p.id||r.to===p.id))
      .sort((a,b)=>interest(b)-interest(a));
    const buyer=candidates[0];
    if(!buyer)continue;
    const line=exchange(b,c,stall,seller,buyer,i,cost);
    return {line,buyer};
  }
}

/** 走商人带原件过境。抵达后先留一步看货，成交或无人问津都只试一次。 */
export function marketAlongRoad(b:Book,c:CraftContext){
  recallMerchants(c);
  for(const a of b.areas)for(const f of a.fields){
    for(const [i,person] of f.actors.entries()){
      const life=person.life,dest=life?.stop;
      if(!life||!dest||person.at!==-1||Object.hasOwn(c.sheets,life.id))continue;
      const seller=traveler(f,i);
      if(!vendor(seller))continue;
      if("field" in dest){
        const place=b.areas.find(x=>x.key===dest.city)?.fields.find(x=>x.id===dest.field);
        if(!place||!place.w.places[dest.at]||dest.at===2&&!place.discovered)continue;
        const since=life.haltAt;
        if(since===undefined||f.tick<=since||life.triedAt===since)continue;
        life.triedAt=since;
        fair(b,c,{city:dest.city,place:place.w.places[dest.at].name,field:place,at:dest.at},seller,dealersAt(b,c,place,dest.at));
      }else if(life.visits>0&&!life.waited&&life.next>f.tick&&life.triedAt!==life.next){
        const room=dest.city===workshopCity(c.ext)&&c.ext.townVisit?.venue==="merchant-street"&&
          c.ext.townVisit.room===dest.shop?visitView(c.ext,c.me,c.sheets):undefined;
        const label=dest.shop==="sword"?/^(锻造坊|青砚剑斋)$/:/^(制衣坊|衣服坊|霓裳阁)$/;
        const rows=Object.keys(c.sheets).filter(n=>{
          const s=c.sheets[n];
          if(n===c.me||!available(c,n)||!workshopLocal(c,{city:dest.city,kind:dest.shop,keeper:""},n,normalizeClock(c.ext.clock).day))return false;
          const place=String(s.status?.location||s.location||s.place||"").split(/[·/]/).at(-1)?.trim()||"";
          if(s.craftPost&&s.craftPost!==dest.city+"/"+dest.shop)return false;
          if(place&&place!==dest.city)return label.test(place);
          return !!s.craftPost||!!room&&!room.closed&&room.people.includes(n)&&!room.sleeping.includes(n);
        }).map(n=>citizen(c,n)).filter(p=>vendor(p));
        life.triedAt=life.next;
        fair(b,c,{city:dest.city,place:dest.shop==="sword"?"锻造坊":"制衣坊"},seller,rows);
      }
    }
  }
  for(const road of (c.ext.caravan?.roads??[]) as Road[]){
    const f=b.areas.find(a=>a.key===road.city)?.fields.find(f=>f.id===road.field);
    if(!f||f.tick-road.start>=5||!available(c,road.who)){road.until=instant(c);continue}
    if(road.tried||f.tick-road.start<2)continue;
    const pool=dealersAt(b,c,f,0);
    const seller=pool.find(p=>p.id===road.who);
    if(!seller)continue;
    road.tried=true;
    const ground={city:road.city,field:f,place:f.w.places[0].name,at:0};
    const done=fair(b,c,ground,seller,pool.filter(p=>p.life),road.item);
    if(done)road.sold=true;
  }
  recallMerchants(c);
}
/** 城镇行商必须已有可出售的实物，且当地确有需要它的人；留守掌柜不会弃店出发。 */
export function launchMerchants(b:Book,c:CraftContext){
  const when=instant(c);
  if(!b.areas.length||c.ext.caravan?.last===when)return;
  const day=normalizeClock(c.ext.clock).day;
  for(const a of b.areas){
    if(!a.fields.some(f=>f.tick>0)||c.ext.caravan?.roads?.some((r:Road)=>r.city===a.key))continue;
    const candidates=Object.keys(c.sheets).filter(n=>{
      const s=c.sheets[n];
      return n!==c.me&&s&&!s.craftPost&&!s.townVenue&&!s.caravanTrip&&!s.careerPost&&/行商|客商|货郎|商贩|商队/.test(s.role||"")&&
        workshopLocal(c,{keeper:"",kind:"sword",city:a.key},n,day);
    });
    for(const who of candidates){
      const p=citizen(c,who);
      if(money(c,p)==null)continue;
      const item=c.items.find(x=>x.craft&&x.owner===who&&forSale(b,c,p,x));
      if(!item)continue;
      const dest=a.fields.find(f=>dealersAt(b,c,f,0).some(d=>d.life&&interest(d)>0&&wants(c,d,item)&&(money(c,d)??0)>=quote(b,item,false)));
      if(!dest)continue;
      const net=ledgerOf(c);
      if(net.roads.length>=16)return;
      net.last=when;
      net.roads.push({who,field:dest.id,city:a.key,item:tag(item),start:dest.tick,until:when+4});
      c.sheets[who]={...c.sheets[who],away:"走商",caravanTrip:dest.id};
      return;
    }
  }
}
