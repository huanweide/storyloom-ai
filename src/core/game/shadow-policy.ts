/** 中文地点和楼内房间编号共用。守卫反应不能充当身份指认。 */
export function maskAt(place: string, masked: boolean) {
  if (masked) {
    if (/顶层|楼顶|密层|tower|upper|topfloor/i.test(place))
      return {blocked:true, alert:3, warning:"守卫拦下去路。「先摘面，再验凭据。」"};
    if (/雅间|浴房|花阁|浴池|chamber|pavilion|bath|private|loft/i.test(place))
      return {blocked:true, alert:2, warning:"护院横臂挡门。「里间须露面。」"};
    if (/暗巷|后巷|巷口|alley|lane/i.test(place))
      return {blocked:false, alert:2, warning:"巷口有人盘问来路，盯紧了你的手。"};
    if (/花厅|听雨楼|hall/i.test(place))
      return {blocked:false, alert:1, warning:"九娘点头放行，护院仍看着这边。"};
  }
  return {blocked:false, alert:0, warning:""};
}

export type StolenOrigin = {kind:"stolen"; owner:string; place:string; day:number; round:number};
export type GoodsChannel = "pawn" | "auction" | "blackmarket";

const checks = {
  pawn:{risk:0.32, priceRate:0.65, warning:"当柜要验来路，只肯低押。"},
  auction:{risk:0.45, priceRate:0.75, warning:"上拍要过掌眼，失主可能认出此物。"},
  blackmarket:{risk:0.12, priceRate:0.5, warning:"暗铺只出半价，也防着有人寻货。"},
};

export function stolenRisk(item:{source?:string; origin?:unknown}, channel:GoodsChannel) {
  const origin = item.origin;
  const stolen = item.source === "stolen" || item.source?.startsWith("窃自")
    || (origin && typeof origin === "object" && "kind" in origin && origin.kind === "stolen");
  return stolen ? {...checks[channel]} : {risk:0, priceRate:1, warning:""};
}
