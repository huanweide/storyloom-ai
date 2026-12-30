import {advanceTidings,captureShelf} from "./tidings-moves";
import {researchDay} from "./workshop-research";
import {tickMarket} from "./workshop-market";
import {workshopLocal} from "./workshop-presence";
import {produce,stockList} from "./workshop-patterns";
import type {CraftContext,Shop,WorkshopBook} from "./workshop";

/** 每次真实写账之前先走完旧日。只读预览不能把进度提前到今天。 */
export function settleDays(c:CraftContext,book:WorkshopBook,shop:Shop,day:number){
  if(day<=shop.day)return false;
  const first=Math.max(shop.day,day-60)+1;
  const news:string[]=[];
  for(let d=first;d<=day;d++){
    if(!workshopLocal(c,shop,shop.keeper,d))continue;
    for(const [n] of stockList[shop.kind])shop.stock[n]=Math.min(3,(shop.stock[n]??2)+1);
    shop.ready=Math.min(3,shop.ready+1);
    const discovery=researchDay(c,shop,d,book);
    if(discovery)news.push(discovery);
    advanceTidings(c,(d-1)*4);
    news.push(...tickMarket(c,book,shop,d-1,d));
    captureShelf(c,shop,d);
    for(const order of shop.orders){
      if(!order.managed||order.finished||order.due>d||order.maker!==shop.keeper)continue;
      const r=book.designs?.find(d=>d.id===order.recipe);
      if(!r)continue;
      const local={...book,city:shop.city};
      const item=produce(c,local,r,order.maker,1,Math.min(d,Math.max(order.due,shop.day+1)));
      book.serial=local.serial;
      item.owner=order.maker;
      item.craft.history.push("铺内备料："+order.used.join("、")+"。按约留存，不上架。");
      order.finished=item;
      news.push(order.maker+"制好「"+r.name+"」，留待交付。");
    }
  }
  if(!workshopLocal(c,shop,shop.keeper,day))news.push("师傅不在，暂时停工。");
  if(news.length)shop.news=news.slice(-2).join(" ");
  shop.day=day;
  return true;
}
