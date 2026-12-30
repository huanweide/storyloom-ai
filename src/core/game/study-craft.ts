import type { StudyContext, StudyItem } from "./study";
import { hasArt, studySeed } from "./study-catalog";
import { syncWalletToCurrencyItem } from "./unified-inventory";
import { normalizeEconomy } from "./economy";
import { applyMoneyChanges } from "./currency";
import { releaseCraft, setCraftWorn } from "./workshop-gear";
import type { GameItem } from "./types";
import { personalPieces, selectedPiece } from "./item-reference";
import { word } from "./power-panel";

const recipes = {
  dish: { skill:/烹饪|厨|做菜/, material:/菜|米|鱼|豆|面粉|鸡蛋|肉/, need:"食材", site:/灶房|厨房|宴席|花厅/, title:"灶房", base:"清炒时蔬" },
  cloth:{ skill:/裁|制衣|针线|织|绣/, material:/布|绸|纱|丝线/, need:"布料", site:/布庄|裁衣|绣坊|制衣/, title:"布庄", base:"白青薄纱外袍" },
  metal:{ skill:/打铁|锻|铸/, material:/铁料|铁锭|精铁|钢坯|矿石/, need:"铁料", site:/铁匠|锻造|炉房/, title:"铁匠铺", base:"柳叶飞刀" },
};
export type WorkKind = keyof typeof recipes;
export type WorkOrder = { id?:string; name: string; action: "make" | "pawn" | "redeem" | "auction" | "gift" | "dose" | "eat" | "wear" | "value" | "deliver"; kind?:WorkKind; target?:string };
export function ownItem(i:StudyItem,me:string) {
  return (!i.owner || [me,"主角","玩家","你","player"].includes(i.owner)) && !i.residentId &&
    i.quantity>=1 && !i.equipped && !i.bound && !i.damaged && !i.hidden && !i.manorTitle && !("sceneKey" in i);
}
export function take(c:StudyContext, i:StudyItem) {
  if (i.quantity===1) c.items.splice(c.items.indexOf(i),1);
  else i.quantity--;
}
export function workOrder(c:StudyContext,text:string):WorkOrder | undefined {
  const id=text.match(/〔([^〕]+)〕/u)?.[1];
  if (/请教|喂招|学习|^学|跟.+学|练习|修习|温习|研读|参悟|教我|传授|^教|换.+指点/.test(text)) return;
  const name=text.match(/[「《“]([^」》”]{1,36})/u)?.[1];
  const verbs = {redeem:/赎回|赎当/,pawn:/抵押|典当/,auction:/拍卖|竞卖/,gift:/送给|赠给|赠予|请客/,dose:/下药|下毒/,eat:/吃下|吃掉|品尝/,wear:/穿上|装备|换上/,value:/估价|鉴宝/,deliver:/交付任务|交差/};
  const actor=c.sheets[c.me];
  const owned=personalPieces(c.items,c.me);
  const tickets:StudyItem[]=Array.isArray(actor?.study?.pledges)?actor.study.pledges.map((p:any)=>p.item):[];
  const target=Object.keys(c.sheets).find(n=>n!==c.me && text.includes(n));
  for (const [action, pattern] of Object.entries(verbs)) {
    if (!pattern.test(text)) continue;
    const list=action==="redeem"?tickets:owned;
    const item=list.find(i=>name?i.name===name:text.includes(i.name));
    if (item) return {id:selectedPiece(list,item.name,id),name:item.name,action:action as WorkOrder["action"],target};
  }
  if (/请.*师傅|委托|下单|托人|让.*打铁|看.*打铁|观摩|自悟/.test(text)) return;
  const kind=/做(?:一?道|一份)?菜|烹饪|下厨|炒一道|掌勺/.test(text)?"dish":
    /裁(?:一?件|衣|制|剪)|制衣|缝(?:制|件)|做(?:件|一件).*(衣|袍|肚兜|腰饰|脚铃|面具|束缚带)/.test(text)?"cloth":
    /打铁|锻造|锻打|铸剑|打造.*(?:刀|机关|暗器|剑)/.test(text)?"metal":undefined;
  if (!kind) return;
  const brief=text.match(/白青薄纱外袍|薄纱外袍|肚兜|红绳腰饰|脚铃|面具|束缚带|飞刀|短剑|机关|暗器|长刀/)?.[0];
  return {name:word(name || brief || recipes[kind].base,24),action:"make",kind};
}
function make(c:StudyContext, order:WorkOrder, prose:string) {
  const kind=order.kind!;
  const recipe=recipes[kind];
  const me=c.sheets[c.me];
  const site=recipe.site.test(c.place);
  const material=c.items.find(i=>ownItem(i,c.me) && !i.craft && !i.studyPiece && recipe.material.test(i.name));
  if (!material) return {outcome:"missing",line:recipe.title+"的师傅摊了摊手，缺一份"+recipe.need+"。"};
  if (!site && !c.items.some(i=>ownItem(i,c.me) && (kind==="cloth"?/针线包/:kind==="dish"?/锅|炊具/:/锻炉/).test(i.name))) {
    return {outcome:"missing",line:"手边缺趁手的家什，要去"+recipe.title+"借一处地方。"};
  }
  const skilled=hasArt(me,"craft",recipe.skill);
  const failed=!skilled && studySeed(c.session,c.round,kind)%3===0;
  const made=prose.match(/(?:题名|取名|名为)「([^」]{2,18})」/u)?.[1];
  const name=(failed?kind==="dish"?"焦糊的":"粗制的":"")+
    (made && !/[无敌神器仙]/.test(made) ? word(made,18) : order.name);
  const id="wf:study:"+c.session+":"+c.round;
  const grade=failed?"失手":skilled?"精制":"家常";
  const detail=kind==="cloth"?(/肚兜/.test(name)?"白青里绸 · 贴身":/面具/.test(name)?"掩容 · 伪装":"轻纱 · 半透"):
    kind==="metal"?(skilled?"薄刃 · 快而易折":"厚背 · 重而有力"):failed?"锅底发苦，食客搁下了筷子。":"热气掀开葱香，食客又添了一碗。";
  const description=word(prose.match(/式样「([^」]{1,45})」/u)?.[1],45) || detail;
  const product:StudyItem={
    name,quantity:1,source:c.me+"亲制",acquiredRound:c.round,owner:c.me,
    category:kind==="dish"?"consumable":"equipment",description,price:failed?3:kind==="dish"?16:skilled?96:38,
    studyPiece:{id,kind,grade,detail},
  };
  if (kind!=="dish") {
    const slot=kind==="metal"?"held":/肚兜/.test(name)?"intimate":/腰饰|脚铃|面具|束缚带/.test(name)?"accessory":"outer";
    product.craft={ id, maker:c.me, recipe:"design:study:"+kind, day:c.ext?.clock?.day||1,history:[material.name+"制成"],
      work:1,durability:failed?20:kind==="metal"&&skilled?60:90,slot,city:c.place };
    product.effect=kind==="metal"?{atk:skilled?5:2}:{def:skilled?3:1};
  }
  take(c,material);
  c.items.push(product);
  return {outcome:failed?"flawed":"made",line:c.me+"用"+material.name+"制成「"+name+"」。"+detail};
}

export function workStep(c:StudyContext, order:WorkOrder, prose:string, witnesses:string[]) {
  if (order.action==="make") return make(c,order,prose);
  const {action,name,target}=order;
  const me=c.sheets[c.me];
  const ext=c.ext || (c.ext={});
  const ledger=normalizeEconomy(ext.economy);
  // 旧档仍允许赎回原来的当票，新订单一律经城中柜台确认。
  const missing={outcome:"missing",line:"这件东西不在手边，或还穿在身上。"};
  function pay(delta:number) {
    const change=applyMoneyChanges(ledger.wallet,[{who:"主角",delta,reason:"手作 · "+name}]);
    if (!change.accepted.length || change.next.amount!==ledger.wallet.amount+delta) return false;
    ext.economy={...ledger,wallet:change.next};
    return true;
  }
  const pledges:{item:StudyItem;redeem:number}[]=me.study?.pledges || [];
  if (action==="redeem") {
    const tickets=pledges.filter(p=>p.item.name===name && (!order.id || p.item.studyPiece?.id===order.id));
    if (tickets.length>1) return {outcome:"clarify",line:"柜上有同名当票。要赎哪件？"};
    const ticket=tickets[0];
    if (!ticket || c.items.some(i=>i.studyPiece?.id===ticket.item.studyPiece?.id)) return missing;
    if (!pay(-ticket.redeem)) return {outcome:"short",line:"赎金还差一些，当票仍在你手里。"};
    const next=syncWalletToCurrencyItem(c.items as GameItem[],c.me,ext.economy.wallet.currency,ext.economy.wallet.amount,c.round);
    c.items.splice(0,c.items.length,...next,ticket.item);
    if(me.money!=null)me.money=ext.economy.wallet.amount;
    if(me.spiritStones!=null)me.spiritStones=ext.economy.wallet.amount;
    me.study.pledges=pledges.filter(p=>p!==ticket);
    return {outcome:"redeemed",line:"当铺核过印记，将原物「"+name+"」交还。"};
  }
  const matches=c.items.filter(i=>i.studyPiece && i.name===name && ownItem(i,c.me) &&
    (!order.id || i.studyPiece.id===order.id));
  if (matches.length>1) return {outcome:"clarify",line:"同名的物件有好几件。要取哪件？"};
  if (!matches.length) return missing;
  const i=matches[0], piece=i.studyPiece!;
  const appraised=hasArt(me,"intellect",/鉴宝|估价|谈判|账/);
  if (action==="value") return {outcome:"valued",line:appraised?"你看清用料和暗记，能在拍场多争一口价。":"看着像好货，底价还摸不准。"};
  if (action==="wear") {
    if (!i.craft) return missing;
    c.sheets[c.me]=setCraftWorn(me,i as GameItem,true);
    for (const other of c.items) if (other.owner===c.me && other.craft?.slot===i.craft.slot) other.equipped=other===i;
    return {outcome:"worn",line:c.me+"换上「"+name+"」。"};
  }
  if (action==="dose" || action==="eat") {
    if (piece.kind!=="dish") return missing;
    if (action==="dose") {
      const herb=c.items.find(x=>ownItem(x,c.me) && /药草|药散|毒药/.test(x.name));
      if (!herb || piece.dosed) return {outcome:"missing",line:"这盘菜没法再添药了。"};
      take(c,herb);
      piece.dosed=true;
      i.description="有异味 · "+piece.detail;
      return {outcome:"dosed",line:"菜里多了一丝异味，端错席便会殃及旁人。"};
    }
    take(c,i);
    me.status={...me.status,spirit:Math.min(100,Math.max(0,(me.status?.spirit??50)+(piece.dosed?-10:piece.grade==="失手"?0:8)))};
    return {outcome:"ate",line:piece.dosed?"药味冲喉，眼前一阵晕眩。":piece.detail};
  }
  if (action==="gift" || action==="deliver") {
    if (!target || !witnesses.includes(target) || c.sheets[target]?.refuseGifts) return {outcome:"refused",line:"这份礼还留在手里。"};
    const job=c.sheets[target].commission;
    if (action==="deliver" && (job?.requested!==name || job?.fulfilled)) return {outcome:"missing",line:"对方没托你办这件差事。"};
    if (action==="deliver") job.fulfilled=true;
    if (i.craft) c.sheets[c.me]=releaseCraft(me,i as GameItem);
    i.owner=target;
    i.to=target;
    i.from=c.me;
    return {outcome:"given",line:target+"收下了"+c.me+"亲手做的「"+name+"」。"};
  }
  if (piece.dosed) return {outcome:"refused",line:"掌柜闻出异味，退回了这盘菜。"};
  return {outcome:"market",line:"「"+name+"」还在手里。须先到市集找掌柜估价，或到情报阁寄拍。"};
}
