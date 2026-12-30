const labels = {
  mask:"蒙面", unmask:"摘面", cash:"摸取钱袋", item:"偷取随身物",
  strike:"默袭", challenge:"喝阵", scout:"踩点", return:"交还失物",
};
export type ShadowOp = keyof typeof labels;
export type ShadowPlan = {op:ShadowOp; maskFirst:boolean; targetItem?:string; label:string};

export function shadowPlan(op:ShadowOp, maskFirst=false, targetItem=""): ShadowPlan {
  const item = op === "item" ? targetItem.trim().slice(0,40) : "";
  const first = maskFirst && ["cash","item","strike","challenge"].includes(op);
  return {op, maskFirst:first, ...(item ? {targetItem:item} : {}),
    label:(first ? "蒙面后" : "") + (item ? "偷取「"+item+"」" : labels[op])};
}

// 只给动作判定用。引语和报失不代表玩家出手，原话仍交给正文。
export function withoutTheftReports(text: string): string {
  if (!/偷|盗|窃|摸走|顺走|扒走/.test(text)) return text;
  const unquoted = text.replace(/[“「"][^”」"\n]*[”」"]/g, quote =>
    /偷|盗|窃|摸走|顺走|扒走/.test(quote) ? "" : quote,
  );
  return unquoted.replace(/[^，,。；;！!？?\n]+[？?]?/g, clause => {
    const verb = /偷|盗|窃|摸走|顺走|扒走/.exec(clause);
    if (!verb) return clause;
    const before = clause.slice(0, verb.index);
    const report = /是不是|难道|听说|据说|质问|追问|谁|被|遭|失窃|报失/.test(before)
      || /(?:你|他|她|有人|没有|没|不|别|未)(?:们|又|也|竟然|敢|要|去|想|曾经|刚才)*$/.test(before)
      || /[？?]$|失窃|(?:偷|盗|窃|摸走|顺走|扒走)(?:走|取|了|的)*我/.test(clause);
    return report ? "" : clause;
  });
}

// “偷偷”是状语，真正摸走钱袋仍由后面的动作命中。
export const theftVerb = /(?<!偷)偷(?!偷|听|看|笑|袭|学|师|练|窥|瞄|懒)|盗取|窃取|盗窃|行窃|摸走|顺走|扒走/;

const unrelated = /下药|投毒|下毒|借刀|挑拨|悬赏|做局|恐吓|吓唬|挑衅|嫁祸|不在场|传闻|听说|打听|是否|有没有|看看|如果|假如|取消|收手|(?:不想|不再|别|不|没|莫)(?:要|去|想|敢)?(?:蒙|戴|摘|偷|摸|刺|杀|行刺|喝阵)/;
const cover = /蒙(?:上|住|起|好)?(?:了)?(?:脸|面)|(?:戴|罩|覆)(?:上|好|起)?(?:了)?(?:这张|那张)?面具|遮住脸/;
const uncover = /摘(?:掉|下|去)?(?:了)?面|解下(?:面巾|面具)|取下(?:面巾|面具)|露出真容/;

export function stockShadowPlan(text:string,targetName=""): ShadowPlan|null {
  const t = withoutTheftReports(text).trim().replace(/\s/g,"");
  if (!t || unrelated.test(t)) return null;
  const first = cover.test(t) && !uncover.test(t);
  if (/喝(?:他|她|对方|一声|叫|骂|道|向.{1,12}?)?阵|叫阵|喝道.{0,8}看招/.test(t)) return shadowPlan("challenge",first);
  if (/行刺|刺杀|暗杀|默袭|暗袭|突刺|偷袭|(?:拔|抽|举|挥|提|持).{0,8}(?:刀|剑).{0,5}刺|刺向/.test(t))
    return shadowPlan("strike",first);
  if (/踩点|察看架势|观察.{0,12}架势/.test(t)) return shadowPlan("scout");
  if (/归还失物|交还失物/.test(t)) return shadowPlan("return");
  const match = /(?:偷走|偷取|窃取|顺走|摸走|摸取|扒走|(?<!偷)偷(?!偷|听|看|笑|袭|学|师|练|窥|瞄|懒)|摸(?=.{0,14}(?:钱袋|钱囊|荷包|银子|灵石)))(.*)/.exec(t);
  if (match) {
    const tail = match[1].replace(targetName,"").replace(/^(?:窃|他|她|对方|身上|腰间|腰上|怀里|袖中|口袋里|的|那块|那件|那枚|一块|一件|一枚|一个|「|“)+/g,"")
      .split(/[，。！？、」”\s]/)[0];
    if (/钱袋|钱囊|银子|银两|碎银|荷包|灵石|铜钱|钱$/.test(tail)) return shadowPlan("cash",first);
    return shadowPlan("item",first,/^(?:随身物|东西|点东西|物品|一件东西)?$/.test(tail) ? "" : tail);
  }
  if (uncover.test(t)) return shadowPlan("unmask");
  if (first) return shadowPlan("mask");
  return null;
}

type Writer = (text:string,targetName:string)=>Promise<unknown>;
export async function resolveShadowPlan(text:string,targetName:string,writer?:Writer) {
  const fallback = stockShadowPlan(text,targetName);
  const stock = {plan:fallback, stock:true};
  if (!writer || withoutTheftReports(text) !== text || !text.trim() || unrelated.test(text)) return stock;
  try {
    const data = await writer(text,targetName);
    if (!data || typeof data !== "object" || !("op" in data) ||
        typeof data.op !== "string" || !Object.hasOwn(labels,data.op)) return stock;
    const op = data.op as ShadowOp;
    if (fallback && op !== fallback.op) return stock;
    const item = "targetItem" in data && typeof data.targetItem === "string" && text.includes(data.targetItem)
      ? data.targetItem : fallback?.targetItem;
    const first = fallback?.maskFirst ?? ("maskFirst" in data && data.maskFirst === true && cover.test(text));
    return {plan:shadowPlan(op,first,item), stock:false};
  } catch {
    return stock;
  }
}
